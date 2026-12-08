import { createConnection, type Socket } from 'node:net';
import { lstatSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export type ExternalThreadState =
  | { state: 'absent' }
  | { state: 'working' | 'idle'; ownerId: string; waitingOnApproval?: boolean }
  | { state: 'unknown'; reason: string };
export interface ThreadObserver { inspect(threadId: string): Promise<ExternalThreadState>; close(): void; }

// Optional, version-gated adapter for the installed Desktop coordination protocol.
// Only owner discovery and brief read-only status subscriptions are allowed here.
// No turn, interrupt, settings, process, lock-file or account/usage operations.
export class DesktopThreadObserver implements ThreadObserver {
  private socket?: Socket;
  private connecting?: Promise<void>;
  private clientId = 'initializing-client';
  private buffer: Buffer = Buffer.alloc(0);
  private pending = new Map<string, { resolve: (value: any) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>();
  private snapshots = new Map<string, { ownerId: string; resolve: (state: ExternalThreadState) => void }>();
  private closed = false;
  private inspections = new Map<string, Promise<ExternalThreadState>>();
  private endpoint: string;
  private fallback: boolean;
  constructor(endpoint?: string, private timeout = 2500) {
    this.fallback = endpoint === undefined;
    this.endpoint = endpoint || (process.platform === 'win32'
      ? '\\\\.\\pipe\\codex-ipc'
      : path.join(process.env.CODEX_HOME || path.join(homedir(), '.codex'), 'ipc', 'ipc.sock'));
  }

  private endpointPath() {
    if (process.platform === 'win32') {
      if (/^\\\\\.\\pipe\\[a-zA-Z0-9._-]+$/i.test(this.endpoint)) return this.endpoint;
      throw new Error('로컬 ChatGPT 상태 파이프 경로를 확인해 주세요.');
    }
    const candidates = [this.endpoint];
    if (this.fallback) candidates.push(path.join(tmpdir(), 'codex-ipc', 'ipc-' + process.getuid?.() + '.sock'));
    let untrusted = false;
    for (const candidate of candidates) {
      try {
        const stat = lstatSync(candidate);
        if (!stat.isSocket() || (process.getuid && stat.uid !== process.getuid())) { untrusted = true; continue; }
        return candidate;
      } catch { /* Desktop may not be running. */ }
    }
    if (untrusted) throw new Error('신뢰할 수 있는 ChatGPT 상태 연결이 아닙니다.');
    throw Object.assign(new Error('ChatGPT 상태 연결을 사용할 수 없습니다.'), {code: 'DESKTOP_NOT_RUNNING'});
  }
  private write(message: unknown) {
    if (!this.socket?.writable) throw new Error('ChatGPT 상태 연결이 끊겼습니다.');
    const body = Buffer.from(JSON.stringify(message));
    const header = Buffer.alloc(4); header.writeUInt32LE(body.length);
    this.socket.write(Buffer.concat([header, body]));
  }
  private request(method: string, params: unknown, version: number) {
    return new Promise<any>((resolve, reject) => {
      const requestId = randomUUID();
      const timer = setTimeout(() => { this.pending.delete(requestId); reject(new Error('ChatGPT 상태 확인 시간이 초과됐습니다.')); }, this.timeout);
      this.pending.set(requestId, { resolve, reject, timer });
      try { this.write({ type: 'request', requestId, sourceClientId: this.clientId, method, params, version, timeoutMs: this.timeout }); }
      catch (error) { clearTimeout(timer); this.pending.delete(requestId); reject(error); }
    });
  }
  private following(threadId: string, ownerId: string, following: boolean) {
    this.write({ type: 'broadcast', method: 'thread-stream-following-changed', version: 1,
      sourceClientId: this.clientId, targetClientIds: [ownerId], params: { hostId: 'local', conversationId: threadId, following } });
  }
  private receive(message: any) {
    if (message.type === 'client-discovery-request') {
      this.write({ type: 'client-discovery-response', requestId: message.requestId, response: { canHandle: false } });
    } else if (message.type === 'response') {
      const pending = this.pending.get(message.requestId);
      if (!pending) return;
      clearTimeout(pending.timer); this.pending.delete(message.requestId); pending.resolve(message);
    } else if (message.type === 'broadcast' && message.method === 'thread-stream-state-changed') {
      const params = message.params, waiting = this.snapshots.get(params?.conversationId);
      if (!waiting || params.hostId !== 'local' || message.sourceClientId !== waiting.ownerId) return;
      if (message.version !== 13 || params.change?.type !== 'snapshot') return;
      const state = params.change.conversationState;
      if (state?.id !== params.conversationId || state.hostId !== 'local') return;
      const status = state.threadRuntimeStatus;
      // Unknown schemas must never be interpreted as idle or safe to take over.
      if (status?.type === 'active') waiting.resolve({ state: 'working', ownerId: waiting.ownerId,
        waitingOnApproval: Array.isArray(status.activeFlags) && status.activeFlags.includes('waitingOnApproval') });
      else if (status?.type === 'idle') waiting.resolve({ state: 'idle', ownerId: waiting.ownerId });
      else waiting.resolve({ state: 'unknown', reason: 'ChatGPT 작업 상태를 확정할 수 없습니다.' });
    }
  }
  private disconnect(error: Error) {
    this.clientId = 'initializing-client'; this.buffer = Buffer.alloc(0);
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(error); }
    this.pending.clear();
    for (const waiting of this.snapshots.values()) waiting.resolve({ state: 'unknown', reason: error.message });
    this.socket?.destroy(); this.socket = undefined;
  }
  private async connect() {
    if (this.closed) throw new Error('상태 감시가 종료됐습니다.');
    if (this.socket?.writable && this.clientId !== 'initializing-client') return;
    if (this.connecting) return this.connecting;
    const task = (async () => {
      const socket = createConnection(this.endpointPath()); this.socket = socket;
      socket.on('data', data => {
        if (this.socket !== socket) return;
        this.buffer = Buffer.concat([this.buffer, data]);
        try {
          while (this.buffer.length >= 4) {
            const size = this.buffer.readUInt32LE(0);
            if (size > 32 * 1024 * 1024) throw new Error('ChatGPT 상태 메시지가 너무 큽니다.');
            if (this.buffer.length < size + 4) break;
            const body = this.buffer.subarray(4, size + 4); this.buffer = this.buffer.subarray(size + 4);
            this.receive(JSON.parse(body.toString('utf8')));
          }
        } catch { this.disconnect(new Error('ChatGPT 상태 프로토콜을 읽을 수 없습니다.')); }
      });
      socket.on('error', error => { if (this.socket === socket) this.disconnect(error); });
      socket.on('close', () => { if (this.socket === socket) this.disconnect(new Error('ChatGPT 상태 연결이 종료됐습니다.')); });
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => { socket.destroy(); reject(new Error('ChatGPT 연결 시간이 초과됐습니다.')); }, this.timeout);
        socket.once('connect', () => { clearTimeout(timer); resolve(); });
        socket.once('error', error => { clearTimeout(timer); reject(error); });
      });
      const response = await this.request('initialize', { clientType: 'pixel-office-observer' }, 0);
      if (response.resultType !== 'success' || typeof response.result?.clientId !== 'string') throw new Error('ChatGPT 상태 연결 초기화에 실패했습니다.');
      this.clientId = response.result.clientId;
    })();
    this.connecting = task;
    try { await task; } catch (error) { this.disconnect(error as Error); throw error; }
    finally { if (this.connecting === task) this.connecting = undefined; }
  }
  inspect(threadId: string): Promise<ExternalThreadState> {
    const existing = this.inspections.get(threadId);
    if (existing) return existing;
    const task = this.inspectOnce(threadId);
    this.inspections.set(threadId, task);
    void task.finally(() => { if (this.inspections.get(threadId) === task) this.inspections.delete(threadId); });
    return task;
  }
  private async inspectOnce(threadId: string): Promise<ExternalThreadState> {
    if (!/^[a-zA-Z0-9-]{1,80}$/.test(threadId)) return { state: 'unknown', reason: '잘못된 세션 ID입니다.' };
    let ownerId: string | undefined, timer: NodeJS.Timeout | undefined;
    try {
      await this.connect();
      const owner = await this.request('thread-owner-discovery', { hostId: 'local', conversationId: threadId }, 1);
      if (owner.resultType === 'error' && owner.error === 'no-client-found') return { state: 'absent' };
      if (owner.resultType !== 'success' || typeof owner.handledByClientId !== 'string') throw new Error('ChatGPT 세션 소유자를 확인할 수 없습니다.');
      ownerId = owner.handledByClientId;
      return await new Promise<ExternalThreadState>(resolve => {
        timer = setTimeout(() => resolve({ state: 'unknown', reason: 'ChatGPT 작업 상태 응답을 기다리고 있습니다.' }), this.timeout);
        this.snapshots.set(threadId, { ownerId: ownerId!, resolve });
        this.following(threadId, ownerId!, true);
      });
    } catch (error) {
      // No Desktop socket means Desktop cannot service the observer. Resume still
      // uses Codex's atomic writer lock and may find a different client owner.
      if (['DESKTOP_NOT_RUNNING','ENOENT','ECONNREFUSED'].includes((error as NodeJS.ErrnoException).code || '')) return {state: 'absent'};
      return { state: 'unknown', reason: (error as Error).message };
    }
    finally {
      if (timer) clearTimeout(timer);
      this.snapshots.delete(threadId);
      // Do not keep Desktop's otherwise idle session alive by remaining a follower.
      if (ownerId && this.socket?.writable) try { this.following(threadId, ownerId, false); } catch { /* disconnected */ }
    }
  }
  close() { this.closed = true; this.disconnect(new Error('상태 감시 종료')); }
}
