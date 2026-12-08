import { randomUUID } from 'node:crypto';
import { TEAM_USAGE_POLICY, TEAM_BUDGET_CHECK_MS, TEAM_USAGE_REFRESH_MS } from './team-usage-policy';
import type { TeamRun, TeamTask } from './types';
import { teamActive } from './team-protocol';
import { MANAGER_TRANSPORT, MANAGER_QA_POLICY, TEAM_LEAD_DUTIES, TEAM_TASK_ATTEMPT_LIMIT, managerDirective, managerRoster, workerQuestion } from './team-directives';

export interface TeamHost {
  result(id: string, text: string, attention: boolean, completion?: {messageId?: string; report?: string}): void;
  remaining(): number | null;
  refresh(): Promise<void>;
  execute(id: string, prompt: string, internal: boolean, allowed: () => boolean, onMessage: (id: string) => void): Promise<string>;
  interrupt(id: string): Promise<void>;
  walk(id: string, managerId: string, back: boolean, allowed: () => boolean, purpose?: 'question' | 'report'): Promise<void>;
  persist(run: TeamRun): void;
  publish(): void;
  release(run: TeamRun, messageId?: string): void;
}
export class TeamCoordinator {
  private executing = new Set<string>();
  private running = new Map<string, Promise<void>>();
  private busyMembers = new Set<string>();
  private managerQueue: Promise<void> = Promise.resolve();
  private managerPending = 0;
  private wake?: () => void;
  private timer?: NodeJS.Timeout;
  private finished = false;
  private managerMessageId?: string;
  constructor(readonly run: TeamRun, private host: TeamHost) {}
  private signal() { this.wake?.(); }
  private save() { this.host.persist(this.run); }
  private event(kind: string, text: string, task?: TeamTask, memberId?: string) {
    this.run.events.push({at: Date.now(), kind, text, taskId: task?.id, memberId}); this.save();
  }
  checkBudget() {
    // Enabled by default in the UI. Unknown data alone must not stop a team.
    if (!teamActive(this.run) || this.run.stopRemaining === undefined) return;
    const remaining = this.host.remaining();
    if (remaining !== null && remaining <= this.run.stopRemaining) this.stop('설정한 주간 잔여 자본 중지 기준에 도달했습니다.');
  }
  stop(reason = '사용자가 팀 업무를 중지했습니다.') {
    if (!teamActive(this.run)) return;
    this.run.status = 'stopping'; this.run.reason = reason;
    try { this.event('중지 요청', reason); } catch { this.host.publish(); }
    for (const id of this.executing) void this.host.interrupt(id).catch(() => {});
    this.signal();
  }
  private async execute(id: string, prompt: string, internal: boolean, onMessage: (id: string) => void) {
    this.checkBudget();
    if (!teamActive(this.run)) throw new Error('팀 업무가 중지되었습니다.');
    this.executing.add(id);
    try { return await this.host.execute(id, prompt, internal, () => teamActive(this.run), onMessage); }
    finally { this.executing.delete(id); }
  }
  private holdAtLimit(task: TeamTask, held: Set<TeamTask>) {
    task.status = 'blocked';
    task.reason = `최초 실행 포함 ${TEAM_TASK_ATTEMPT_LIMIT}회 시도 상한에 도달해 보류했습니다. 다음 업무를 진행합니다.`;
    if (!this.running.has(task.id)) this.host.result(task.memberId, task.reason, true);
    held.add(task);
    this.event('재시도 상한 · 항목 보류', task.reason, task, task.memberId);
  }
  private apply(answer: string): TeamTask[] {
    const held = new Set<TeamTask>();
    const directive = managerDirective(answer);
    if (!directive) {
      this.run.managerReport = answer;
      this.run.notice = '팀장 답변은 기록했습니다. 업무 전달 형식 확인이 필요합니다. 아래에서 팀장에게 이어서 지시할 수 있습니다.';
      this.save(); return [];
    }
    delete this.run.notice;
    if (typeof directive.report === 'string') this.run.managerReport = directive.report;
    if (Array.isArray(directive.updates)) for (const update of directive.updates) {
      if (!update || typeof update !== 'object') continue;
      const task = this.run.tasks.find(t => t.id === update.taskId);
      // Routing/state integrity only; no automatic acceptance or rejection rules.
      if (task && !['running','questioning'].includes(task.status) && ['completed','blocked','failed','pending'].includes(update.status)) {
        if (update.status === 'pending' && task.attempts >= TEAM_TASK_ATTEMPT_LIMIT) this.holdAtLimit(task, held);
        else { task.status = update.status; task.reason = typeof update.reason === 'string' ? update.reason : undefined; }
        if (!this.running.has(task.id) && ['blocked', 'failed'].includes(update.status))
          this.host.result(task.memberId, task.reason || `${task.title} 업무를 확인해 주세요.`, true);
      }
    }
    if (Array.isArray(directive.assignments)) for (const assignment of directive.assignments) {
      if (!assignment || typeof assignment !== 'object') { this.run.notice = '팀장 배정의 전달 형식을 확인해 주세요.'; continue; }
      const prompt = assignment.prompt ?? assignment.instruction;
      if (!this.run.members.some(m => m.id === assignment.memberId) || typeof prompt !== 'string' || !prompt.trim()) {
        this.run.notice = '팀장의 배정 중 전달할 수 없는 담당자 또는 빈 프롬프트가 있습니다. 팀장에게 확인해 주세요.';
        this.event('업무 전달 확인 필요', JSON.stringify(assignment)); continue;
      }
      const id = typeof assignment.id === 'string' && assignment.id.trim() ? assignment.id : randomUUID();
      if (this.run.tasks.some(t => t.id === id && ['pending','running','questioning','reporting'].includes(t.status))) {
        this.event('중복 전달 방지', `${id}: 이미 대기 또는 수행 중인 지시입니다.`); continue;
      }
      const prior = this.run.tasks.find(t => t.id === id);
      if (prior && prior.attempts >= TEAM_TASK_ATTEMPT_LIMIT) {
        if (!held.has(prior)) this.holdAtLimit(prior, held);
        continue;
      }
      if (prior) {
        Object.assign(prior, {memberId: assignment.memberId, instruction: prompt, status: 'pending', reason: undefined});
      } else this.run.tasks.push({id, title: typeof assignment.title === 'string' ? assignment.title : id,
        line: -1, memberId: assignment.memberId, instruction: prompt, dependsOn: [], files: [], status: 'pending', attempts: 0});
    }
    if (typeof directive.done === 'boolean') this.run.managerDone = directive.done;
    if (directive.outcome === 'partial' || directive.outcome === 'completed') this.run.managerOutcome = directive.outcome;
    this.save();
    return [...held];
  }
  private managerTurn(context: string, visitor?: {memberId: string; task: TeamTask; question?: string; valid?: () => boolean}): Promise<string> {
    this.managerPending++;
    const turn = this.managerQueue.then(async () => {
      if (!teamActive(this.run) || visitor?.valid?.() === false) throw new Error('팀 업무 또는 질문이 종료되었습니다.');
      if (visitor) {
        await this.host.walk(visitor.memberId, this.run.managerId, false, () => teamActive(this.run), visitor.question ? 'question' : 'report');
        this.event(visitor.question ? '팀장에게 질문' : '팀장에게 완료 보고', visitor.question ?? visitor.task.report ?? '', visitor.task, visitor.memberId);
      }
      try {
        if (visitor?.valid?.() === false) throw new Error('질문이 이미 해제되었습니다.');
        let firstAnswer = '';
        for (let delivery = 0; delivery < 2; delivery++) {
          const answer = await this.execute(this.run.managerId,
            `[팀장 업무 조율]\n<office_team_lead>\n${TEAM_LEAD_DUTIES}\n${MANAGER_TRANSPORT}\n</office_team_lead>\n\n${MANAGER_QA_POLICY}\n\n${TEAM_USAGE_POLICY}\n\n현재 부서 전용 To-Do 경로:\n${this.run.todoPath || "과거 기록에 경로 없음 · 전달된 원문만 사용"}\n\n현재 팀원:\n${managerRoster(this.run)}\n\n현재 배정과 상태:\n${JSON.stringify(this.run.tasks)}\n\n이전 팀 업무보고서:\n${this.run.managerReport || '아직 없음'}\n\n이번 전달:\n${context}`, true, id => { this.managerMessageId ??= id; });
          if (!delivery) firstAnswer = answer;
          if (!teamActive(this.run)) return firstAnswer;
          this.event('팀장 답변·보고서', answer, visitor?.task, this.run.managerId);
          const held = this.apply(answer);
          if (!held.length) break;
          context = `앱이 다음 업무의 추가 재시도를 보류했습니다: ${held.map(t=>`${t.id}: ${t.reason}`).join('\n')}\n팀 전체는 중지하지 않습니다. 보고서에 보류 사유를 기록하고 이 업무를 다시 배정하지 말고 가능한 다음 업무를 배정하세요. 다른 업무가 없으면 outcome: "partial", done: true로 보고하세요.`;
          if (delivery) { this.run.notice = '재시도 상한 업무는 보류했습니다. 팀장의 다음 업무 배정을 기다립니다.'; this.save(); }
        }
        return firstAnswer;
      } finally {
        if (visitor && teamActive(this.run)) await this.host.walk(visitor.memberId, this.run.managerId, true, () => teamActive(this.run), visitor.question ? 'question' : 'report');
      }
    });
    this.managerQueue = turn.then(() => {}, () => {});
    return turn.finally(() => { this.managerPending--; this.signal(); });
  }
  recordUserInteraction(memberId:string,kind:string,text:string){this.event(kind,text,undefined,memberId);}
  async instruct(text: string) {
    if (this.finished || !teamActive(this.run)) throw new Error('진행 중인 팀 업무가 아닙니다.');
    this.run.managerDone = false;
    this.event('사용자 추가 지시', text, undefined, this.run.managerId);
    try { await this.managerTurn(`사용자가 팀장에게 보낸 추가 지시:\n${text}`); }
    catch (error) { this.run.notice = `팀장 연결 확인 필요: ${(error as Error).message}`; this.save(); }
    this.signal();
  }
  async answerQuestion(memberId: string, question: string, valid?: () => boolean): Promise<string> {
    const task = this.run.tasks.find(t => t.memberId === memberId && ['running','questioning'].includes(t.status));
    if (!task || !teamActive(this.run)) throw new Error('질문을 전달할 진행 중 업무가 없습니다.');
    task.status = 'questioning'; this.event('팀장 질문 대기', question, task, memberId);
    try {
      const answer = await this.managerTurn(`담당자가 작업 도중 질문했습니다. answer에 직접 답변하고 report에 질문과 답변을 추가하세요. 답변 후 담당자는 기존 업무를 이어서 진행합니다.\n업무 ID: ${task.id}\n질문:\n${question}`, {memberId, task, question, valid});
      const response = managerDirective(answer)?.answer;
      const text = typeof response === 'string' && response.trim() ? response : answer;
      this.event('질문 답변 전달', text, task, memberId);
      return text;
    } finally { if (teamActive(this.run)) task.status = 'running'; this.save(); }
  }
  private async work(task: TeamTask) {
    const assignee = task.memberId;
    task.status = 'running'; task.attempts++;
    // The manager prompt is forwarded verbatim. Transport instructions are separate.
    const transport = `\n\n<office_team_channel>\n${TEAM_USAGE_POLICY}\n담당 업무에 필요한 질문은 팀장에게 전달됩니다. 질문이 있으면 최종 응답 전체를 <team_question>질문 내용</team_question>로 보내고 기다리세요. 사용자만 결정할 수 있는 질문은 <user_question>질문</user_question>으로 대표에게 보내세요. request_user_input 도구 질문도 대표에게 전달됩니다. 팀장 답변을 받은 뒤 같은 업무를 계속 진행하세요. 업무를 마치면 최종 답변으로 팀장에게 완료 보고를 제출하세요. 개인 업무일지와 앱 팀 보고서 파일을 직접 작성하지 마세요.\n</office_team_channel>`;
    let prompt = task.instruction;
    let messageId: string | undefined;
    try {
      this.event('업무 배정·지시', task.instruction, task, task.memberId);
      while (teamActive(this.run)) {
        const answer = await this.execute(task.memberId, prompt + transport, false, id => { messageId ??= id; });
        if (!teamActive(this.run)) break;
        const question = workerQuestion(answer);
        if (question) {
          const reply = await this.answerQuestion(task.memberId, question);
          prompt = `팀장 답변:\n${reply}\n\n기존 업무를 이어서 진행하고 완료하면 보고하세요.`;
          continue;
        }
        task.report = answer; task.status = 'reporting';
        this.event('완료 보고 접수', answer, task, task.memberId);
        // Delivered completion is a reported result, not an app quality verdict.
        task.status = 'completed';
        await this.managerTurn(`담당자의 완료 보고입니다. report에 배정·지시·보고 내용을 갱신하세요. 완료 여부와 다음 배정은 직접 판단하세요.\n업무 ID: ${task.id}\n담당자 ID: ${task.memberId}\n완료 보고:\n${answer}`, {memberId:task.memberId, task});
        return;
      }
    } catch (error) {
      if (teamActive(this.run)) {
        task.status = 'failed'; task.reason = (error as Error).message;
        this.event('전달·실행 오류', task.reason, task, task.memberId);
        try { await this.managerTurn(`담당자 업무 실행 또는 보고 전달에 오류가 발생했습니다. 재배정·보완·종료는 직접 판단하세요.\n업무 ID: ${task.id}\n오류: ${task.reason}`); }
        catch (error) { this.run.notice = `팀장 연결 확인 필요: ${(error as Error).message}`; this.save(); }
      }
    } finally {
      if (!teamActive(this.run) && ['running','questioning','reporting'].includes(task.status)) task.status = 'interrupted';
      this.host.result(assignee, task.reason || task.report || this.run.reason || '팀 업무가 중단되었습니다.', task.status !== 'completed', { messageId, report: task.report });
      this.save();
    }
  }
  async start() {
    try {
      if (this.run.stopRemaining !== undefined) {
        await this.host.refresh().catch(() => {});
        this.checkBudget();
        let nextRefresh = Date.now() + TEAM_USAGE_REFRESH_MS;
        this.timer = setInterval(() => {
          this.checkBudget();
          if (teamActive(this.run) && Date.now() >= nextRefresh) {
            nextRefresh = Date.now() + TEAM_USAGE_REFRESH_MS;
            void this.host.refresh().then(() => this.checkBudget()).catch(() => {});
          }
        }, TEAM_BUDGET_CHECK_MS); this.timer.unref();
      }
      this.event('To-Do 원문 전달', this.run.todoText, undefined, this.run.managerId);
      try { await this.managerTurn(`팀 업무를 시작합니다. 아래 To-Do 원문을 그대로 읽고 담당자별 업무 프롬프트를 작성해 assignments에 넣으세요. 형식과 업무 단위는 직접 판단하세요.\n사용자 요청:\n${this.run.request}\n\n<todo_document>\n${this.run.todoText}\n</todo_document>`); }
      catch (error) { this.run.notice = `팀장 연결 확인 필요: ${(error as Error).message}`; this.save(); }
      if (teamActive(this.run)) this.run.status = 'running';
      while (teamActive(this.run)) {
        for (const task of this.run.tasks) {
          if (task.status !== 'pending' || this.running.has(task.id) || this.busyMembers.has(task.memberId)) continue;
          const assignee = task.memberId;
          this.busyMembers.add(assignee);
          const execution = this.work(task).finally(() => { this.running.delete(task.id); this.busyMembers.delete(assignee); this.signal(); });
          this.running.set(task.id, execution);
        }
        if (this.run.managerDone && !this.running.size && !this.managerPending && !this.run.tasks.some(t => t.status === 'pending')) {
          this.run.status = this.run.tasks.some(t=>['blocked','failed'].includes(t.status)) ? 'partial' : this.run.managerOutcome || 'completed'; this.event('팀장 종료 결정', '팀장이 팀 업무 종료를 결정했습니다.'); break;
        }
        if (!this.running.size && !this.managerPending) { this.run.notice ||= '팀장 추가 지시 대기'; this.save(); }
        await new Promise<void>(resolve => { this.wake = resolve; }); this.wake = undefined;
      }
    } catch (error) { this.run.status = 'failed'; this.run.reason = (error as Error).message; }
    finally {
      if (this.timer) clearInterval(this.timer);
      if (this.run.status === 'failed') for (const id of this.executing) void this.host.interrupt(id).catch(() => {});
      await Promise.allSettled(this.running.values()); await this.managerQueue;
      if (this.run.status === 'stopping') this.run.status = 'stopped';
      this.finished = true; this.run.finishedAt = Date.now();
      try { this.event('팀 업무 종료', this.run.reason || this.run.status); }
      finally { this.host.release(this.run, this.managerMessageId); }
    }
  }
}
