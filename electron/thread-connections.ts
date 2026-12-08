import { CodexRequestTimeout, CodexRpcError, type CodexTransport } from './codex';

export function waitForConnection<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, {once: true});
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

type Outcome = {result: any; error?: undefined} | {error: unknown; result?: undefined};
interface ConnectionTask {
  threadId?: string;
  controller: AbortController;
  closed: boolean;
  unloaded?: Promise<void>;
  resolveUnload?: () => void;
  phase: string;
  listeners: Set<(phase: string) => void>;
  promise: Promise<any>;
  failed: Promise<never>;
  fail: (error: Error) => void;
  stalled?: Error;
  startedAt: number;
  attempts: number;
}
interface ConnectionTiming {
  slowMs: number;
  pollMs: number;
  probeMs: number;
  deadlineMs: number;
  maxAttempts: number;
  maxProbeFailures: number;
}
export const CONNECTION_DEADLINE_MS = 90000;
export const CONNECTION_STALLED_PREFIX = '세션 연결 대기 한도';

// Recovery only unloads an idle thread on this connection. A running turn and
// another connection's subscription are left to the server's normal lifecycle.
export class ThreadConnections {
  private tasks = new Map<string, ConnectionTask>();
  private timing: ConnectionTiming;
  constructor(private codex: CodexTransport, timing: Partial<ConnectionTiming> = {}) {
    this.timing = {slowMs: 15000, pollMs: 5000, probeMs: 5000, deadlineMs: CONNECTION_DEADLINE_MS, maxAttempts: 3, maxProbeFailures: 3, ...timing};
    codex.on('notification', message => {
      if (message.method !== 'thread/closed' && !(message.method === 'thread/status/changed' && message.params?.status?.type === 'notLoaded')) return;
      for (const task of this.tasks.values()) if (task.threadId === message.params?.threadId) {
        task.closed = true;
        task.resolveUnload?.();
      }
    });
  }
  reset() {
    for (const task of this.tasks.values()) task.controller.abort(new Error('세션 연결이 변경되었습니다.'));
    this.tasks.clear();
  }
  hasPending(key: string): boolean {
    return this.tasks.has(key);
  }
  async release(threadId: string, signal?: AbortSignal) {
    const deadline = AbortSignal.timeout(this.timing.slowMs);
    const cancellation = signal ? AbortSignal.any([signal, deadline]) : deadline;
    cancellation.throwIfAborted();
    let closed!: () => void;
    const released = new Promise<void>(resolve => { closed = resolve; });
    const notification = (message: any) => {
      if (message.params?.threadId === threadId && (message.method === "thread/closed" ||
          (message.method === "thread/status/changed" && message.params.status?.type === "notLoaded")))
        closed();
    };
    this.codex.on("notification", notification);
    try {
      const result = await this.codex.request("thread/unsubscribe", { threadId }, { signal: cancellation });
      if (result?.status !== "notLoaded") await waitForConnection(released, cancellation);
    } catch (error) {
      if (deadline.aborted && !signal?.aborted)
        throw new Error("이전 프로젝트의 세션 연결 해제가 아직 끝나지 않았습니다. 잠시 뒤 다시 시도해 주세요.");
      throw error;
    } finally {
      this.codex.off("notification", notification);
    }
  }
  connect(
    key: string,
    threadId: string | undefined,
    config: Record<string, unknown>,
    connected: (result: any) => void,
    phase: (text: string) => void,
    signal?: AbortSignal,
  ): Promise<any> {
    let task = this.tasks.get(key);
    if (!task) {
      let fail!: (error: Error) => void;
      const failed = new Promise<never>((_resolve, reject) => {fail = reject;});
      failed.catch(() => {});
      task = {threadId, controller: new AbortController(), closed: false, phase: '세션 연결 중', listeners: new Set(), promise: Promise.resolve(), failed, fail, startedAt: Date.now(), attempts: 0};
      const operation = task;
      const deadline = setTimeout(() => {
        operation.stalled = new Error(`${CONNECTION_STALLED_PREFIX}(${Math.round(this.timing.deadlineMs / 1000)}초)를 초과했습니다. Codex의 복원 또는 상태 조회가 응답하지 않아 업무를 시작하지 않았습니다. 기존 대화와 지시는 보존되며 자동 재실행하지 않습니다. 연결이 복구된 뒤 다시 지시해 주세요. 계속되면 다른 업무를 마친 뒤 앱을 다시 실행해 주세요. 진단 기록: connection-diagnostics.jsonl`);
        this.phase(operation, '세션 연결 확인 필요 · 지시 실행 안 됨');
        this.diagnostic(operation, 'connection-stalled');
        operation.fail(operation.stalled);
      }, this.timing.deadlineMs);
      operation.promise = Promise.resolve().then(async () => {
        while (true) {
          const result = await this.open(operation, config);
          if (operation.controller.signal.aborted) throw operation.controller.signal.reason;
          if (operation.closed) continue;
          connected(result);
          this.diagnostic(operation, operation.stalled ? 'connection-ready-late' : 'connection-ready');
          return result;
        }
      }).catch(error => { this.diagnostic(operation, 'connection-failed'); throw error; })
        .finally(() => { clearTimeout(deadline); if (this.tasks.get(key) === operation) this.tasks.delete(key); });
      // The connection may finish after its requesting work has been cancelled.
      operation.promise.catch(() => {});
      this.tasks.set(key, operation);
    }
    if (task.stalled) return Promise.reject(task.stalled);
    task.listeners.add(phase);
    phase(task.phase);
    // A timed-out caller ends, but one original resume remains quarantined until
    // its reply/unload arrives. New callers cannot enqueue duplicate resumes.
    const result = Promise.race([task.failed, task.promise]);
    const waiting = signal ? waitForConnection(result, signal) : result;
    return waiting.finally(() => task.listeners.delete(phase));
  }
  private diagnostic(task: ConnectionTask, event: string, status?: string) {
    this.codex.emit('connection-diagnostic', {event, threadId: task.threadId, elapsedMs: Date.now() - task.startedAt, attempt: task.attempts, status});
  }
  private phase(task: ConnectionTask, text: string) {
    task.phase = text;
    for (const listener of task.listeners) listener(text);
  }
  private async pause<T>(promise: Promise<T>, ms: number, signal: AbortSignal): Promise<T | undefined> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await waitForConnection(Promise.race([promise, new Promise<undefined>(resolve => {timer = setTimeout(() => resolve(undefined), ms);})]), signal);
    } finally { clearTimeout(timer); }
  }
  private async open(task: ConnectionTask, config: Record<string, unknown>): Promise<any> {
    const signal = task.controller.signal;
    while (!signal.aborted) {
      if (task.stalled) throw task.stalled;
      if (task.attempts >= this.timing.maxAttempts) throw new Error(`세션 연결을 ${this.timing.maxAttempts}회 시도했지만 복구하지 못했습니다. 업무를 실행하지 않았습니다. 대화를 보존했으며 다시 지시하기 전에 연결 상태를 확인해 주세요. 진단 기록: connection-diagnostics.jsonl`);
      task.attempts++;
      this.diagnostic(task, 'connection-attempt');
      task.closed = false;
      task.unloaded = new Promise<void>(resolve => {task.resolveUnload = resolve;});
      const attempt = new AbortController();
      const abort = () => attempt.abort(signal.reason);
      signal.addEventListener('abort', abort, {once: true});
      let outcome: Outcome | undefined;
      const method = task.threadId ? 'thread/resume' : 'thread/start';
      const params = task.threadId ? {...config, threadId: task.threadId, excludeTurns: true} : config;
      const response: Promise<Outcome> = this.codex.request(method, params, {timeoutMs: 0, signal: attempt.signal})
        .then(result => outcome = {result}, error => outcome = {error});
      try {
        let ready = await this.pause(Promise.race([response, task.unloaded.then(() => undefined)]), this.timing.slowMs, signal);
        if (!ready) {
          this.phase(task, '세션 연결 복구 중 · 지시 보관됨');
          ready = task.threadId ? await this.recover(task, response, () => outcome) : await waitForConnection(response, signal);
        }
        if (!ready || task.closed) continue;
        if (ready.error !== undefined) throw ready.error;
        return ready.result;
      } catch (error) {
        if (signal.aborted) throw signal.reason;
        const retryable = error instanceof CodexRequestTimeout || /thread\/(?:resume|start) 요청 시간이 초과|thread .*\bclosing\b/i.test((error as Error).message);
        if (!retryable) throw error;
        this.diagnostic(task, 'connection-retry', error instanceof CodexRequestTimeout ? 'timeout' : 'closing');
        this.phase(task, '세션 다시 연결 중 · 지시 보관됨');
        await this.pause(new Promise<never>(() => {}), this.timing.pollMs, signal);
      } finally {
        signal.removeEventListener('abort', abort);
        attempt.abort(new Error('이전 연결 요청을 정리했습니다.'));
      }
    }
    throw signal.reason;
  }
  private async recover(task: ConnectionTask, response: Promise<Outcome>, outcome: () => Outcome | undefined): Promise<Outcome | undefined> {
    const signal = task.controller.signal;
    let releasing = false;
    let canUnload = true;
    let failures = 0;
    while (!signal.aborted && !task.closed) {
      if (!releasing && outcome()) return outcome();
      // Stop piling up reads behind an unresponsive per-thread server queue.
      // Late success is usable only if unsubscribe has never been requested.
      if (task.stalled || failures >= this.timing.maxProbeFailures) {
        if (!task.stalled) this.phase(task, `세션 복원 응답 대기 · 상태 조회 ${this.timing.maxProbeFailures}회 실패`);
        this.diagnostic(task, 'connection-probes-paused', releasing ? 'unload-pending' : 'resume-pending');
        if (releasing) { await waitForConnection(task.unloaded!, signal); return undefined; }
        return await waitForConnection(Promise.race([response, task.unloaded!.then(() => undefined)]), signal);
      }
      try {
        const probeController = new AbortController();
        const abortProbe = () => probeController.abort(signal.reason);
        signal.addEventListener('abort', abortProbe, {once: true});
        let inspected: {read: any} | {reply: Outcome};
        try {
          const probe = this.codex.request('thread/read', {threadId: task.threadId, includeTurns: false}, {timeoutMs: this.timing.probeMs, signal: probeController.signal});
          inspected = await waitForConnection(releasing ? probe.then(read => ({read})) : Promise.race([probe.then(read => ({read})), response.then(reply => ({reply}))]), signal);
        } finally { signal.removeEventListener('abort', abortProbe); probeController.abort(new Error('상태 조회 대기를 정리했습니다.')); }
        if ('reply' in inspected) return inspected.reply;
        const read = inspected.read;
        if (!releasing && outcome()) return outcome();
        const status = read?.thread?.status?.type;
        failures = 0;
        this.diagnostic(task, 'connection-probe', status);
        if (releasing && status === 'notLoaded') return undefined;
        if (!releasing && canUnload && status === 'idle') {
          // Once unsubscribe is sent, an old resume reply cannot authorize a turn.
          // Wait for unload, then establish a fresh subscription to the same id.
          releasing = true;
          const result = await this.codex.request('thread/unsubscribe', {threadId: task.threadId}, {timeoutMs: this.timing.probeMs, signal});
          if (result?.status === 'notLoaded') return undefined;
        }
      } catch (error) {
        if (signal.aborted) throw signal.reason;
        failures++;
        this.diagnostic(task, 'connection-probe-failed', error instanceof CodexRequestTimeout ? 'timeout' : 'rpc-error');
        if (error instanceof CodexRpcError && error.code === -32601) { canUnload = false; releasing = false; }
        // A slow probe never drops the original request or starts a model turn.
      }
      if (releasing) await this.pause(task.unloaded!, this.timing.pollMs, signal);
      else {
        const ready = await this.pause(response, this.timing.pollMs, signal);
        if (ready) return ready;
      }
    }
    return undefined;
  }
}
