import {isIP} from 'node:net';
import {venturePrompt, ventureResearchInstruction, type VentureTurnPhase} from './venture-prompts';
import type {
  VentureAssignment, VentureIdea, VentureMeeting, VenturePerson, VenturePhase, VenturePrinciple,
  VentureSignal, VentureSource,
} from './venture-types';

type JsonRecord = Record<string, unknown>;
type TurnResult = {text: string; opened: ReadonlySet<string>};
interface WorkflowRuntime {
  execute(person: VenturePerson, phase: VentureTurnPhase, prompt: string, signal: AbortSignal): Promise<TurnResult>;
  publish(): void;
}
type Direction = {person: VenturePerson; principle: VenturePrinciple; instruction: string};
type Ideation = Direction & {assignment: VentureAssignment; signal: VentureSignal; lane: 'experience' | 'business'};

function record(value: unknown): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('JSON 객체가 필요합니다.');
  return value as JsonRecord;
}

function list(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) throw new Error(`최대 ${max}개인 배열이 필요합니다.`);
  return value;
}

function field(value: JsonRecord, key: string, max: number, optional = false): string {
  const item = value[key];
  if (typeof item !== 'string' || (!optional && !item.trim()) || item.trim().length > max)
    throw new Error(`${key}에 ${max}자 이하의 텍스트가 필요합니다.`);
  return item.trim();
}

export function sourcePage(value: string): string {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !url.hostname.includes('.')
    || isIP(url.hostname) || /\.(?:localhost|local|internal)$/i.test(url.hostname))
    throw new Error('공개 HTTP(S) 출처 URL이 필요합니다.');
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) if (/^(utm_|ref$|trk$)/i.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  return url.hostname.replace(/^www\./, '') + url.pathname.replace(/\/$/, '') + url.search;
}

function source(value: unknown, opened: ReadonlySet<string>): VentureSource {
  const item = record(value);
  const url = field(item, 'url', 1200);
  const page = sourcePage(url);
  const side = item.side;
  if (side !== 'support' && side !== 'counter') throw new Error('출처의 근거 방향이 올바르지 않습니다.');
  return {
    title: field(item, 'title', 160), publisher: field(item, 'publisher', 120),
    date: field(item, 'date', 60), evidence: field(item, 'evidence', 380),
    url, side, opened: opened.has(page),
  };
}

function parseSignal(value: unknown, opened: ReadonlySet<string>): Omit<VentureSignal, 'id' | 'memberId'> {
  const item = record(value);
  const sources = list(item.sources, 4).map(entry => source(entry, opened));
  const domains = new Set<string>(), publishers = new Set<string>();
  for (const entry of sources.filter(entry => entry.opened && entry.side === 'support')) {
    const domain = new URL(entry.url).hostname.replace(/^www\./, '');
    const publisher = entry.publisher.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (domains.has(domain) || publishers.has(publisher)) continue;
    domains.add(domain);
    publishers.add(publisher);
  }
  return {
    observation: field(item, 'observation', 480), market: field(item, 'market', 180),
    inference: field(item, 'inference', 380), limitation: field(item, 'limitation', 380),
    sources, strength: domains.size >= 2 ? 'corroborated' : domains.size === 1 ? 'single' : 'exploratory',
  };
}

function json(text: string): JsonRecord {
  const trimmed = text.trim();
  const fenced = /^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i.exec(trimmed);
  return record(JSON.parse(fenced?.[1] ?? trimmed));
}

function ideaFingerprint(idea: VentureIdea) {
  return [idea.summary, idea.buyer, idea.reason].map(value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).join('|');
}

export class VentureWorkflow {
  private readonly controller = new AbortController();

  constructor(readonly meeting: VentureMeeting, private readonly runtime: WorkflowRuntime) {}

  stop(notice = '대표가 회의를 중지했습니다.') {
    if (this.meeting.status !== 'running') return;
    this.meeting.status = 'stopping';
    this.meeting.notice = notice;
    this.controller.abort(new Error(notice));
    this.runtime.publish();
  }

  private async answer<T>(person: VenturePerson, phase: VentureTurnPhase, context: unknown, parse: (data: JsonRecord, opened: ReadonlySet<string>) => T): Promise<T> {
    const signal = this.controller.signal;
    const prompt = venturePrompt(phase, context);
    const opened = new Set<string>();
    let correction = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      signal.throwIfAborted();
      const result = await this.runtime.execute(person, phase, prompt + correction, signal);
      signal.throwIfAborted();
      for (const url of result.opened) opened.add(url);
      try {
        return parse(json(result.text), opened);
      } catch (error) {
        if (attempt === 1) throw new Error(`회의 응답 형식을 확인할 수 없습니다. ${(error as Error).message}`);
        correction = '\n\n이전 답은 형식 또는 ID 제약을 충족하지 않았습니다. 오류: ' + (error as Error).message
          + '\n같은 지시와 제공된 ID만 사용하여 완전한 JSON 객체를 다시 작성하세요.';
      }
    }
    throw new Error('회의 응답을 받지 못했습니다.');
  }

  private phase(phase: VenturePhase) {
    this.controller.signal.throwIfAborted();
    this.meeting.phase = phase;
    this.runtime.publish();
  }

  private async parallel<T>(items: readonly T[], task: (item: T) => Promise<void>) {
    let next = 0;
    const worker = async () => {
      try {
        while (!this.controller.signal.aborted && next < items.length) await task(items[next++]);
      } catch (error) {
        this.controller.abort(error);
      }
    };
    // Keep same-member work grouped by the caller. Limit simultaneous model turns.
    await Promise.all(Array.from({length: Math.min(5, items.length)}, worker));
    this.controller.signal.throwIfAborted();
  }

  private async assigned(assignments: VentureAssignment[], work: () => Promise<void>) {
    for (const assignment of assignments) assignment.status = 'running';
    this.runtime.publish();
    try {
      await work();
      this.controller.signal.throwIfAborted();
      for (const assignment of assignments) assignment.status = 'completed';
    } catch (error) {
      for (const assignment of assignments) {
        assignment.status = this.controller.signal.aborted ? 'stopped' : 'failed';
        assignment.detail = (error as Error).message.slice(0, 360);
      }
    }
    this.runtime.publish();
  }

  async run(): Promise<VentureIdea[]> {
    const {meeting} = this;
    const roster = new Map(meeting.members.map(person => [person.id, person]));
    const asOf = new Date(meeting.startedAt).toLocaleDateString('sv-SE', {timeZone: 'Asia/Seoul'});
    const common = {topic: meeting.topic, asOf, members: meeting.members};
    const research = meeting.members.map((person, index): VentureAssignment => ({
      id: `research-${index + 1}`, phase: 'research', memberId: person.id,
      instruction: ventureResearchInstruction, status: 'waiting',
    }));
    meeting.assignments.push(...research);
    this.phase('research');
    await this.parallel(research, assignment => this.assigned([assignment], async () => {
      const answer = await this.answer(roster.get(assignment.memberId)!, 'research', {
        topic: meeting.topic, asOf, instruction: assignment.instruction,
      }, (data, opened) => ({
        signals: list(data.signals, 2).map(item => parseSignal(item, opened)),
        principle: field(data, 'principle', 160),
        mechanism: field(data, 'mechanism', 380),
      }));
      const {memberId} = assignment;
      for (const entry of answer.signals) meeting.signals.push({...entry, id: `signal-${meeting.signals.length + 1}`, memberId});
      meeting.principles.push({id: `principle-${meeting.principles.length + 1}`, memberId, principle: answer.principle, mechanism: answer.mechanism});
    }));

    if (!meeting.signals.length || meeting.principles.length < 2) throw new Error('교차 발상을 진행할 시장 단서 또는 전문 분야 응답이 부족합니다.');
    this.phase('assigning');
    const signals = new Map(meeting.signals.map(entry => [entry.id, entry]));
    const principles = new Map(meeting.principles.map(entry => [entry.id, entry]));
    const ideation = await this.answer(meeting.facilitator, 'assigning', {
      ...common, signals: meeting.signals, principles: meeting.principles,
      researchFailures: research.filter(entry => entry.status === 'failed').map(entry => entry.memberId),
    }, data => {
      const pairs = list(data.pairs, 3);
      if (!pairs.length) throw new Error('교차 발상에 사용할 시장 신호가 필요합니다.');
      const selected = new Set<string>();
      return pairs.flatMap((value, index): Ideation[] => {
        const pair = record(value);
        const signalId = field(pair, 'signalId', 70);
        const signal = signals.get(signalId);
        if (!signal || selected.has(signalId)) throw new Error('실제 조사 결과의 서로 다른 신호 ID를 사용해 주세요.');
        selected.add(signalId);
        const direction = (lane: 'experience' | 'business'): Ideation => {
          const item = record(pair[lane]);
          const memberId = field(item, 'memberId', 100);
          const person = roster.get(memberId);
          const principle = principles.get(field(item, 'principleId', 70));
          if (!person || !principle || principle.memberId === memberId || (roster.size > 2 && memberId === signal.memberId))
            throw new Error('다른 팀원의 시장 신호와 작동 원리를 선택해 주세요. 조사 팀원이 2명일 때는 신호 보고자가 다시 참여할 수 있습니다.');
          const instruction = field(item, 'instruction', 650);
          return {person, principle, signal, instruction, lane, assignment: {
            id: `idea-${index + 1}-${lane}`, phase: 'ideating', memberId, instruction, status: 'waiting',
          }};
        };
        const cross = [direction('experience'), direction('business')];
        if (cross[0].person.id === cross[1].person.id) throw new Error('같은 신호는 서로 다른 두 팀원에게 배정해 주세요.');
        return cross;
      });
    });

    meeting.assignments.push(...ideation.map(entry => entry.assignment));
    this.phase('ideating');
    const ideas: VentureIdea[] = [];
    // Separate turns prevent different lenses from biasing each other, even if
    // one person receives more than one assignment. Never overlap their turns.
    const grouped = new Map<string, Ideation[]>();
    for (const task of ideation) {
      const tasks = grouped.get(task.person.id) || [];
      tasks.push(task);
      grouped.set(task.person.id, tasks);
    }
    await this.parallel([...grouped.values()], async tasks => {
      for (const {assignment, person, signal, principle, instruction, lane} of tasks) {
        if (this.controller.signal.aborted) return;
        await this.assigned([assignment], async () => {
          const generated = await this.answer(person, 'ideating', {
            topic: meeting.topic, assignmentId: assignment.id, lane, instruction, signal, principle,
            principleAuthor: roster.get(principle.memberId),
          }, data => {
            const candidates = list(data.ideas, 2);
            if (!candidates.length) throw new Error('배정에 해당하는 아이디어가 필요합니다.');
            return candidates.map((value, index): VentureIdea => {
              const item = record(value);
              if (item.assignmentId !== assignment.id) throw new Error('제공된 발상 배정 ID를 사용해 주세요.');
              return {
                id: `${assignment.id}-${index + 1}`, signalId: signal.id,
                title: field(item, 'title', 100), summary: field(item, 'summary', 440),
                buyer: field(item, 'buyer', 180), reason: field(item, 'reason', 320),
                alternative: field(item, 'alternative', 230), assumption: field(item, 'assumption', 300),
                contributions: [
                  {memberId: person.id, change: field(item, 'ownChange', 260)},
                  {memberId: principle.memberId, change: field(item, 'borrowedChange', 260)},
                ],
              };
            });
          });
          ideas.push(...generated);
        });
      }
    });

    if (!ideas.length) throw new Error('정리할 아이디어를 받지 못했습니다.');
    this.phase('curating');
    const unique = new Map<string, VentureIdea>();
    for (const idea of ideas) {
      const fingerprint = ideaFingerprint(idea);
      if (!unique.has(fingerprint)) unique.set(fingerprint, idea);
    }
    const candidates = new Map([...unique.values()].map(idea => [idea.id, idea]));
    const final = await this.answer(meeting.facilitator, 'curating', {
      ...common, signals: meeting.signals, ideas: [...candidates.values()],
      failedAssignments: meeting.assignments.filter(entry => entry.status === 'failed'),
    }, data => {
      const ids = list(data.ideaIds, 7);
      if (!ids.length || new Set(ids).size !== ids.length) throw new Error('중복 없이 한 개 이상의 후보 ID를 선택해 주세요.');
      const cards = ids.map(id => {
        const entry = typeof id === 'string' ? candidates.get(id) : undefined;
        if (!entry) throw new Error('팀원이 제출한 후보의 ID만 선택할 수 있습니다.');
        return entry;
      });
      return {cards, notice: field(data, 'notice', 350, true)};
    });
    const failed = meeting.assignments.filter(entry => entry.status === 'failed').length;
    meeting.notice = [
      final.notice, failed ? `팀원 응답 실패 ${failed}건을 제외하고 정리했습니다.` : '',
      final.cards.length < 5 ? `유효한 아이디어 ${final.cards.length}개를 남겼습니다.` : '',
    ].filter(Boolean).join(' ') || undefined;
    return final.cards;
  }
}
