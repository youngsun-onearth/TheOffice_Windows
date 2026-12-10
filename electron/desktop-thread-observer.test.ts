import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Socket } from 'node:net';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { DesktopThreadObserver } from './desktop-thread-observer';

async function fixture(t: import('node:test').TestContext, options: {status?: string; version?: number; owner?: boolean; wrongSource?: boolean; drop?: boolean} = {}) {
  mkdirSync(path.join(process.cwd(), '.test-artifacts'), { recursive: true });
  const root = mkdtempSync(path.join(process.cwd(), '.test-artifacts/observer-'));
  const endpoint = process.platform === 'win32' ? '\\\\.\\pipe\\pixel-office-test-' + randomUUID() : path.join(root, 'ipc.sock');
  const messages: any[] = [], sockets = new Set<Socket>();
  const server = createServer(socket => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket));
    let buffer = Buffer.alloc(0);
    const write = (value: unknown) => {
      const body = Buffer.from(JSON.stringify(value)), size = Buffer.alloc(4); size.writeUInt32LE(body.length);
      // Split the header to verify framing across arbitrary socket packets.
      socket.write(size.subarray(0, 2)); socket.write(Buffer.concat([size.subarray(2), body]));
    };
    socket.on('data', data => {
      buffer = Buffer.concat([buffer, data]);
      while (buffer.length >= 4 && buffer.length >= buffer.readUInt32LE(0) + 4) {
        const size = buffer.readUInt32LE(0), message = JSON.parse(buffer.subarray(4, size + 4).toString()); buffer = buffer.subarray(size + 4);
        messages.push(message);
        if (message.method === 'initialize') write({type:'response', requestId:message.requestId, resultType:'success', result:{clientId:'observer'}});
        if (message.method === 'thread-owner-discovery') {
          if (options.owner === false) write({type:'response', requestId:message.requestId, resultType:'error', error:'no-client-found'});
          else write({type:'response', requestId:message.requestId, resultType:'success', handledByClientId:'desktop-owner'});
        }
        if (message.method === 'thread-stream-following-changed' && message.params.following) {
          if (options.drop) { socket.destroy(); return; }
          write({type:'broadcast', method:'thread-stream-state-changed', sourceClientId:options.wrongSource?'impostor':'desktop-owner', version:options.version??13,
            params:{hostId:'local', conversationId:message.params.conversationId, change:{type:'snapshot', conversationState:{id:message.params.conversationId, hostId:'local', threadRuntimeStatus:{type:options.status??'active', activeFlags:['waitingOnApproval']}}}}});
        }
      }
    });
  });
  await new Promise<void>(resolve => server.listen(endpoint, resolve));
  const observer = new DesktopThreadObserver(endpoint, 100);
  t.after(async () => { observer.close(); for (const s of sockets) s.destroy(); await new Promise<void>(resolve => server.close(() => resolve())); rmSync(root, {recursive:true, force:true}); });
  return { observer, messages, endpoint };
}
test('Desktop state adapter observes active/approval state and always releases its brief subscription', async t => {
  const {observer, messages} = await fixture(t);
  assert.deepEqual(await observer.inspect('thread-a'), {state:'working',ownerId:'desktop-owner',waitingOnApproval:true});
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(messages.filter(m=>m.method==='thread-stream-following-changed').map(m=>m.params.following), [true,false]);
  assert.ok(messages.every(m=>['initialize','thread-owner-discovery','thread-stream-following-changed'].includes(m.method)));
});
test('idle and absent ownership are distinct from unknown state', async t => {
  const idle = await fixture(t, {status:'idle'}), absent = await fixture(t, {owner:false});
  assert.deepEqual(await idle.observer.inspect('thread-a'),{state:'idle',ownerId:'desktop-owner'});
  assert.deepEqual(await absent.observer.inspect('thread-b'),{state:'absent'});
});
test('incompatible protocol, untrusted sender and lost connection never imply an idle session', async t => {
  for (const options of [{version:14}, {wrongSource:true}, {drop:true}, {status:'notLoaded'}]) {
    const {observer} = await fixture(t, options);
    assert.equal((await observer.inspect('thread-a')).state,'unknown');
  }
});
test('shared socket supports multiple concurrent thread status checks', async t => {
  const {observer,messages}=await fixture(t,{status:'idle'});
  assert.deepEqual((await Promise.all(['a','b','c'].map(id=>observer.inspect(id)))).map(s=>s.state),['idle','idle','idle']);
  assert.equal(messages.filter(m=>m.method==='initialize').length,1);
});

test('a closed Desktop socket allows normal lock-protected reconnection checks',async()=>{
  const endpoint = process.platform === 'win32' ? '\\\\.\\pipe\\pixel-office-missing-' + randomUUID() : path.join(process.cwd(),'.test-artifacts/no-desktop.sock');
  const observer=new DesktopThreadObserver(endpoint,100);
  try { assert.equal((await observer.inspect('thread-a')).state,'absent'); }
  finally { observer.close(); }
});
