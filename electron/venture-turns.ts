import type {CodexTransport} from './codex';
import {waitForConnection} from './thread-connections';
import {ventureInstructions, type VentureTurnPhase} from './venture-prompts';
import {sourcePage} from './venture-workflow';
import type {VenturePerson} from './venture-types';

interface MeetingTurn {
  turnId?: string;
  final: Map<string, string>;
  fallback: Map<string, string>;
  opened: Set<string>;
  completed: boolean;
  resolve(): void;
  reject(error: Error): void;
}

export class VentureTurns {
  private readonly active = new Map<string, MeetingTurn>();

  constructor(private readonly codex: CodexTransport, private readonly cwd: string) {
    codex.on('notification', message => this.notification(message));
    codex.on('disconnected', error => {
      for (const turn of this.active.values()) turn.reject(error);
    });
  }

  private item(turn: MeetingTurn, item: any) {
    if (item?.type === 'webSearch' && ['openPage', 'findInPage'].includes(item.action?.type) && typeof item.action.url === 'string') {
      try { turn.opened.add(sourcePage(item.action.url)); } catch { /* Non-public URLs are not evidence. */ }
    }
    if (item?.type === 'agentMessage' && typeof item.text === 'string') {
      if (item.phase === 'final_answer') turn.final.set(item.id, item.text);
      if (!item.phase) turn.fallback.set(item.id, item.text);
    }
  }

  private notification(message: any) {
    const params = message.params;
    const turn = this.active.get(params?.threadId);
    if (!turn || (turn.turnId && params.turnId && turn.turnId !== params.turnId)) return;
    switch (message.method) {
      case 'turn/started':
        turn.turnId = params.turn.id;
        break;
      case 'item/completed':
        this.item(turn, params.item);
        break;
      case 'turn/completed':
        if (turn.turnId && turn.turnId !== params.turn.id) return;
        turn.turnId = params.turn.id;
        turn.completed = true;
        for (const item of params.turn.items || []) this.item(turn, item);
        if (params.turn.status === 'completed') turn.resolve();
        else turn.reject(new Error(params.turn.error?.message || 'Codex 회의 응답이 종료되었습니다.'));
        break;
      case 'error':
        if (!params.willRetry) turn.reject(new Error(params.error?.message || 'Codex 회의 응답 오류'));
        break;
    }
  }

  async execute(person: VenturePerson, model: string, effort: string | undefined, phase: VentureTurnPhase, prompt: string, signal: AbortSignal, roleProfile?: string) {
    signal.throwIfAborted();
    // Each contribution has its own context. Only the selected model, job
    // profile and meeting inputs cross department boundaries.
    const {thread} = await this.codex.request('thread/start', {
      model, cwd: this.cwd, ephemeral: true, approvalPolicy: 'never', sandbox: 'read-only',
      environments: [], runtimeWorkspaceRoots: [], selectedCapabilityRoots: [],
      config: {
        web_search: phase === 'research' ? 'live' : 'disabled',
        'features.multi_agent': false, 'features.multi_agent_v2': false,
        'features.shell_tool': false, 'features.apps': false, mcp_servers: {},
      },
      developerInstructions: ventureInstructions(person, phase) + (roleProfile
        ? '\n\n업무 수행 시 참고할 전문 분야 배경입니다. 회의 범위가 우선합니다.\n' + roleProfile.slice(0, 3500)
        : ''),
    }, {timeoutMs: 25000});
    const threadId = thread?.id;
    if (typeof threadId !== 'string' || !threadId || this.active.has(threadId))
      throw new Error('회의용 Codex 세션을 만들 수 없습니다.');

    let resolve!: () => void, reject!: (error: Error) => void;
    const response = new Promise<void>((ok, no) => { resolve = ok; reject = no; });
    void response.catch(() => {});
    const turn: MeetingTurn = {final: new Map(), fallback: new Map(), opened: new Set(), completed: false, resolve, reject};
    this.active.set(threadId, turn);
    const deadline = setTimeout(() => turn.reject(new Error('회의 응답 제한 시간을 초과했습니다.')), phase === 'research' ? 12 * 60_000 : 8 * 60_000);
    try {
      signal.throwIfAborted();
      // Wait for the bounded acknowledgement so cancellation can address even
      // a turn that starts while the user is pressing stop.
      const started = await this.codex.request('turn/start', {
        threadId, model, ...(effort ? {effort} : {}), approvalPolicy: 'never',
        sandboxPolicy: {type: 'readOnly', networkAccess: false},
        input: [{type: 'text', text: prompt, text_elements: []}],
      }, {timeoutMs: 25000});
      turn.turnId ||= started.turn?.id;
      if (!turn.turnId) throw new Error('회의 응답 ID를 받지 못했습니다.');
      await waitForConnection(response, signal);
      signal.throwIfAborted();
      const text = [...(turn.final.size ? turn.final : turn.fallback).values()].at(-1) || '';
      return {text, opened: turn.opened};
    } finally {
      clearTimeout(deadline);
      if (!turn.completed && turn.turnId)
        await this.codex.request('turn/interrupt', {threadId, turnId: turn.turnId}, {timeoutMs: 3000}).catch(() => {});
      this.active.delete(threadId);
      await this.codex.request('thread/unsubscribe', {threadId}, {timeoutMs: 3000}).catch(() => {});
    }
  }
}
