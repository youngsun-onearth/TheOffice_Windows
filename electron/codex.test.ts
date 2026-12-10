import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { CodexClient, CodexRequestTimeout } from './codex';

async function fixture(t: TestContext) {
  mkdirSync(path.join(process.cwd(), '.test-artifacts'), { recursive: true });
  const root = mkdtempSync(path.join(process.cwd(),'.test-artifacts/rpc-client-'));
  const binary = path.join(root,'codex-stub');
  writeFileSync(binary,`#!/usr/bin/env node
const send=m=>process.stdout.write(JSON.stringify(m)+'\\n');
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const m=JSON.parse(line);if(m.id===undefined)return;
 if(m.method==='hold'||m.params?.hold)return;
 setTimeout(()=>send({id:m.id,result:{value:m.params?.value,method:m.method}}),m.params?.delay||0);
});
`,{mode:0o755});
  const client = new CodexClient();
  t.after(()=>{client.stop();rmSync(root,{recursive:true,force:true});});
  await client.start(process.execPath, [binary, 'app-server', '--listen', 'stdio://']);
  return client;
}

test('connection requests retain late responses beyond a normal request deadline while unrelated RPCs continue',async t=>{
  const client = await fixture(t);
  t.mock.timers.enable({apis:['setTimeout']});
  const delayed = client.request('thread/resume',{delay:90,value:'restored'},{timeoutMs:0});
  delayed.catch(() => {});
  const quick = await client.request('echo',{value:'independent'},{timeoutMs:40});
  assert.equal(quick.value,'independent');
  const ordinary = client.request('hold',{});
  const expired = assert.rejects(ordinary,CodexRequestTimeout);
  t.mock.timers.tick(60001);
  await expired;
  assert.equal((await delayed).value,'restored');
  t.mock.timers.reset();
  assert.equal((await client.request('echo',{value:'next'})).value,'next');
});

test('aborted or disconnected RPCs settle once and cannot consume subsequent request responses',async t=>{
  const client = await fixture(t);
  const controller = new AbortController();
  const request = client.request('echo',{delay:60,value:'stale'},{timeoutMs:0,signal:controller.signal});
  const rejected = assert.rejects(request,/中止|중지/);
  controller.abort(new Error('연결 중지'));await rejected;
  assert.equal((await client.request('echo',{delay:90,value:'fresh'})).value,'fresh');
  const stopped = client.request('hold',{}, {timeoutMs:0});
  const disconnected = assert.rejects(stopped,/연결 종료/);client.stop();await disconnected;
  await assert.rejects(client.request('echo',{}, {signal:controller.signal}),/중지/);
});

test('connection tracing records request timing and timeouts without logging request bodies',async t=>{
  const client = await fixture(t);const events:any[]=[];
  client.on('connection-diagnostic',event=>events.push(event));
  await client.request('thread/resume',{threadId:'test-thread',prompt:'private request contents'});
  await assert.rejects(client.request('thread/read',{hold:true,threadId:'test-thread'},{timeoutMs:10}),CodexRequestTimeout);
  assert.deepEqual(events.map(e=>e.event),['rpc-start','rpc-reply','rpc-start','rpc-timeout']);
  assert.ok(events.every(e=>typeof e.requestId==='number'&&typeof e.elapsedMs==='number'));
  assert.ok(!JSON.stringify(events).includes('private request contents'));
});
