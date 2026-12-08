import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ThreadConnections } from './thread-connections';
import { CodexRequestTimeout, CodexRpcError, type CodexRequestOptions } from './codex';

class Transport extends EventEmitter {
  calls: {method: string; params: any; options?: CodexRequestOptions}[] = [];
  handle: (method: string, params: any) => Promise<any> = async () => ({});
  request(method: string, params: any, options?: CodexRequestOptions) {
    this.calls.push({method, params, options});
    return this.handle(method, params);
  }
  respond() {}
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {resolve = done;});
  return {promise, resolve};
}
const pause = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));
async function until(condition: () => boolean) {
  for (let i = 0; i < 300; i++) {if (condition()) return; await pause(2);}
  throw new Error('connection test wait timeout');
}
function fixture(t: TestContext, timing: {deadlineMs?: number; maxAttempts?: number} = {}) {
  const transport = new Transport();
  const connector = new ThreadConnections(transport, {slowMs: 10, pollMs: 5, probeMs: 10, deadlineMs: 1000, ...timing});
  t.after(() => connector.reset());
  return {transport, connector};
}
const connected = {thread: {id: 'existing'}};

test('concurrent connection waits share one resume and a cancelled caller cannot discard a later success', async t => {
  const {transport, connector} = fixture(t);
  const reply = deferred<any>(); transport.handle = async () => reply.promise;
  const abort = new AbortController(); let commits = 0;
  const a = connector.connect('member','existing',{},() => commits++,() => {},abort.signal);
  const rejected = assert.rejects(a,/중지/);
  const b = connector.connect('member','existing',{},() => {throw new Error('duplicate commit');},() => {});
  await until(() => transport.calls.length === 1);
  abort.abort(new Error('업무 중지'));
  await rejected; reply.resolve(connected); await b;
  assert.equal(commits,1);
  assert.equal(transport.calls.length,1);
  assert.equal(transport.calls[0].params.excludeTurns,true);
  assert.equal(transport.calls[0].options?.timeoutMs,0);
});

test('a delayed reply remains usable after the slow threshold without creating another session', async t => {
  const {transport, connector} = fixture(t); const reply = deferred<any>();
  transport.handle = async method => method === 'thread/resume' ? reply.promise : {thread:{status:{type:'notLoaded'}}};
  const phases: string[] = [];
  const waiting = connector.connect('member','existing',{},() => {},phase => phases.push(phase));
  await until(() => transport.calls.some(call => call.method === 'thread/read'));
  reply.resolve(connected); assert.deepEqual(await waiting,connected);
  assert.ok(phases.some(phase => phase.includes('복구')));
  assert.equal(transport.calls.filter(call => call.method === 'thread/resume').length,1);
  assert.equal(transport.calls.filter(call => call.method === 'thread/start').length,0);
});

test('an idle stalled runtime unloads before resuming the same thread and discards the earlier response', async t => {
  const {transport, connector} = fixture(t); const original = deferred<any>(); let resumes = 0, unloaded = false;
  transport.handle = async method => {
    if (method === 'thread/resume') return ++resumes === 1 ? original.promise : {...connected,fresh:true};
    if (method === 'thread/read') return {thread:{status:{type:unloaded?'notLoaded':'idle'}}};
    if (method === 'thread/unsubscribe') {original.resolve({...connected,fresh:false});return {status:'unsubscribed'};}
    throw new Error(method);
  };
  const commits: any[] = [];
  const waiting = connector.connect('member','existing',{},result => commits.push(result),() => {});
  await until(() => transport.calls.some(call => call.method === 'thread/unsubscribe'));
  await pause(); assert.equal(commits.length,0); assert.equal(resumes,1);
  unloaded = true; transport.emit('notification',{method:'thread/closed',params:{threadId:'existing'}});
  await waiting;
  assert.equal(resumes,2); assert.deepEqual(commits,[{...connected,fresh:true}]);
  assert.ok(transport.calls.filter(call => call.method === 'thread/resume').every(call => call.params.threadId === 'existing'));
});

test('an active thread is never unloaded and cannot block an independent member connection', async t => {
  const {transport, connector} = fixture(t); const original = deferred<any>();
  transport.handle = async (method,params) => {
    if (method === 'thread/resume') return params.threadId === 'existing' ? original.promise : {thread:{id:'other'}};
    return {thread:{status:{type:'active'}}};
  };
  const waiting = connector.connect('a','existing',{},() => {},() => {});
  await until(() => transport.calls.some(call => call.method === 'thread/read'));
  assert.deepEqual(await connector.connect('b','other',{},() => {},() => {}),{thread:{id:'other'}});
  assert.equal(transport.calls.filter(call => call.method === 'thread/unsubscribe').length,0);
  original.resolve(connected); await waiting;
});

test('reset invalidates the old connection and a late response cannot update its member', async t => {
  const {transport, connector} = fixture(t); const original = deferred<any>(); let commits = 0;
  transport.handle = async () => original.promise;
  const waiting = connector.connect('a','existing',{},() => commits++,() => {});
  const rejected = assert.rejects(waiting,/변경/);
  await until(() => transport.calls.length === 1);connector.reset();await rejected;
  original.resolve(connected);await pause();assert.equal(commits,0);
  transport.handle = async () => connected;
  await connector.connect('a','existing',{},() => commits++,() => {});assert.equal(commits,1);
});

test('legacy timeouts and closing responses retry the connection while retaining its identity', async t => {
  const {transport, connector} = fixture(t); let attempts = 0;
  transport.handle = async () => {
    attempts++;
    if (attempts === 1) throw new CodexRequestTimeout('thread/resume');
    if (attempts === 2) throw new CodexRpcError('thread existing is closing; retry after the thread is closed',-32600);
    return connected;
  };
  await connector.connect('a','existing',{},() => {},() => {});
  assert.equal(attempts,3);
  assert.ok(transport.calls.every(call => call.method === 'thread/resume' && call.params.threadId === 'existing'));
});

test('unsupported unsubscribe retains the original request and accepts its eventual response', async t => {
  const {transport, connector} = fixture(t); const original = deferred<any>();
  transport.handle = async method => {
    if (method === 'thread/resume') return original.promise;
    if (method === 'thread/unsubscribe') throw new CodexRpcError('Method not found',-32601);
    return {thread:{status:{type:'idle'}}};
  };
  const waiting = connector.connect('a','existing',{},() => {},() => {});
  await until(() => transport.calls.some(call => call.method === 'thread/unsubscribe'));
  await pause();original.resolve(connected);await waiting;
  assert.equal(transport.calls.filter(call => call.method === 'thread/unsubscribe').length,1);
});

test('an unsubscribe timeout cannot authorize work from a stale resume response', async t => {
  const {transport, connector} = fixture(t);const original = deferred<any>();let resumes = 0, commits = 0;
  transport.handle = async method => {
    if (method === 'thread/resume') return ++resumes === 1 ? original.promise : connected;
    if (method === 'thread/unsubscribe') {original.resolve(connected);throw new CodexRequestTimeout(method);}
    return {thread:{status:{type:'idle'}}};
  };
  const waiting = connector.connect('a','existing',{},() => commits++,() => {});
  await until(() => transport.calls.some(call => call.method === 'thread/unsubscribe'));await pause();assert.equal(commits,0);
  transport.emit('notification',{method:'thread/closed',params:{threadId:'existing'}});
  await waiting;assert.equal(commits,1);assert.equal(resumes,2);
});

test('unresponsive resume and reads end the work, cap probes and quarantine duplicate requests until late recovery', async t => {
  const {transport, connector} = fixture(t, {deadlineMs: 65});
  const original = deferred<any>(); let commits = 0;
  const events: any[] = []; transport.on('connection-diagnostic', event => events.push(event));
  transport.handle = async (method, params) => {
    if (method === 'thread/resume') return params.threadId === 'existing' ? original.promise : {thread:{id:'other'}};
    throw new CodexRequestTimeout(method);
  };
  await assert.rejects(connector.connect('a','existing',{},() => commits++,() => {}), /세션 연결 대기 한도/);
  assert.equal(commits,0);
  assert.equal(transport.calls.filter(c => c.method === 'thread/read').length,3);
  assert.equal(transport.calls.filter(c => c.method === 'thread/unsubscribe').length,0,'unknown activity cannot authorize unload');
  await assert.rejects(connector.connect('a','existing',{},() => commits++,() => {}), /세션 연결 대기 한도/);
  assert.equal(transport.calls.filter(c => c.method === 'thread/resume').length,1);
  assert.deepEqual(await connector.connect('b','other',{},() => {},() => {}),{thread:{id:'other'}});
  original.resolve(connected); await until(() => commits === 1);
  assert.ok(events.some(e => e.event === 'connection-stalled'));
  assert.ok(events.some(e => e.event === 'connection-ready-late'));
});

test('active sessions stay untouched when the connection deadline expires', async t => {
  const {transport, connector} = fixture(t, {deadlineMs: 45});
  const original = deferred<any>(); let commits = 0;
  transport.handle = async method => method === 'thread/resume' ? original.promise : {thread:{status:{type:'active'}}};
  await assert.rejects(connector.connect('a','existing',{},() => commits++,() => {}), /세션 연결 대기 한도/);
  await pause(15);
  assert.equal(transport.calls.filter(c => c.method === 'thread/unsubscribe' || c.method === 'turn/interrupt').length,0);
  original.resolve(connected); await until(() => commits === 1);
});

test('a confirmed closure releases quarantine even if the original resume never responds', async t => {
  const {transport, connector} = fixture(t, {deadlineMs: 50});let commits=0;
  transport.handle = async method => {
    if(method==='thread/resume')return new Promise(()=>{});
    throw new CodexRequestTimeout(method);
  };
  await assert.rejects(connector.connect('a','existing',{},()=>commits++,()=>{}),/세션 연결 대기 한도/);
  transport.emit('notification',{method:'thread/closed',params:{threadId:'existing'}});
  await pause();transport.handle=async()=>connected;
  await connector.connect('a','existing',{},()=>commits++,()=>{});
  assert.equal(commits,1);
  assert.equal(transport.calls.filter(c=>c.method==='thread/resume').length,2);
});

test('a stalled fresh start cannot create duplicate sessions and an expired unload waits for closure without replay', async t => {
  const {transport, connector} = fixture(t, {deadlineMs: 45});
  const original = deferred<any>(); let commits = 0;
  transport.handle = async () => original.promise;
  await assert.rejects(connector.connect('fresh',undefined,{},() => commits++,() => {}), /세션 연결 대기 한도/);
  await assert.rejects(connector.connect('fresh',undefined,{},() => commits++,() => {}), /세션 연결 대기 한도/);
  assert.equal(transport.calls.length,1);
  original.resolve({thread:{id:'new'}}); await until(() => commits === 1);

  const stale = deferred<any>(); let resumes = 0;
  transport.handle = async method => {
    if (method === 'thread/resume') {resumes++; return stale.promise;}
    if (method === 'thread/unsubscribe') return {status:'unsubscribed'};
    return {thread:{status:{type:'idle'}}};
  };
  await assert.rejects(connector.connect('unload','existing',{},() => commits++,() => {}), /세션 연결 대기 한도/);
  stale.resolve(connected); await pause(); assert.equal(commits,1);
  transport.emit('notification',{method:'thread/closed',params:{threadId:'existing'}});
  await pause(); assert.equal(resumes,1); assert.equal(commits,1);
  transport.handle = async () => connected;
  await connector.connect('unload','existing',{},() => commits++,() => {});
  assert.equal(commits,2);
});

test('repeated explicit resume errors and repeated unloads have a bounded retry count', async t => {
  const {transport, connector} = fixture(t);
  transport.handle = async () => {throw new CodexRequestTimeout('thread/resume');};
  await assert.rejects(connector.connect('a','existing',{},() => {},() => {}), /3회/);
  assert.equal(transport.calls.length,3);
  transport.calls=[];
  transport.handle = async method => {
    if (method === 'thread/resume') return new Promise(() => {});
    if (method === 'thread/read') return {thread:{status:{type:'idle'}}};
    if (method === 'thread/unsubscribe') {
      transport.emit('notification',{method:'thread/closed',params:{threadId:'existing'}});
      return {status:'unsubscribed'};
    }
  };
  await assert.rejects(connector.connect('b','existing',{},() => {},() => {}), /3회/);
  assert.equal(transport.calls.filter(c => c.method === 'thread/resume').length,3);
});
