import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { Office } from './office';
import type { ThreadObserver, ExternalThreadState } from './desktop-thread-observer';
class Transport extends EventEmitter {
  requests: {method:string;params:any}[]=[]; writer=true;
  async request(method:string,params:any):Promise<any> {
    this.requests.push({method,params});
    if(method==='model/list')return {data:[{id:'test',model:'test',displayName:'Test',isDefault:true}]};
    if(method==='account/read')return {account:{type:'chatgpt',email:'isolated@test'}};
    if(method==='thread/resume') {
      if(this.writer)throw new Error(`thread ${params.threadId} already has an active writer`);
      return {thread:{id:params.threadId}};
    }
    return {};
  }
  respond() { throw new Error('Unexpected approval mutation'); }
}
class Observer implements ThreadObserver {
  state:ExternalThreadState={state:'working',ownerId:'desktop'}; calls=0;
  async inspect():Promise<ExternalThreadState>{this.calls++;return this.state;}
  close(){}
}
async function fixture(t: import('node:test').TestContext) {
  const root=mkdtempSync(path.join(process.cwd(),'.test-artifacts/ownership-'));
  const transport=new Transport(), office=new Office(path.join(root,'data'),transport,async()=>{},root);
  await office.connectInfo('/fake/codex');
  const d=office.createDepartment('테스트 부서',root), m=office.hire(d.id,'팀원','개발','test');
  await new Promise(resolve=>setImmediate(resolve));
  m.threadId='existing-thread';m.queuedMessages=[{id:'saved',text:'기존 예약'}];
  const observer=new Observer();office.startSessionObserver(observer);
  t.after(()=>{office.stopSessionObserver();rmSync(root,{recursive:true,force:true});});
  return {office,m,transport,observer,root};
}
test('external work appears as working and blocks local commands without creating model turns or journals',async t=>{
  const {office,m,transport}=await fixture(t);
  await office.observeExternalSessions();assert.equal(m.status,'working');assert.equal(m.externalSession?.state,'working');
  assert.match(m.externalSession!.label,/ChatGPT에서 업무 중/);
  await assert.rejects(office.send(m.id,'새 업무'),/ChatGPT/);
  await assert.rejects(office.takeVacation(m.id),/외부 세션/);
  assert.throws(()=>office.setAccess(m.id,'full'),/업무/);
  assert.throws(()=>office.queueMessage(m.id,'예약'),/ChatGPT/);
  await assert.rejects(office.interrupt(m.id),/ChatGPT/);
  assert.equal(m.workLogs?.length||0,0);assert.equal(m.instructionCount,0);
  assert.equal(transport.requests.filter(r=>r.method==='thread/resume'||r.method==='turn/start').length,0);
});
test('idle owners keep waiting safely; returning ownership reconnects the same thread without replaying reservations',async t=>{
  const {office,m,transport,observer}=await fixture(t);
  await office.observeExternalSessions();
  observer.state={state:'idle',ownerId:'desktop'};
  await office.observeExternalSessions();assert.equal(m.status,'idle');assert.equal(m.externalSession?.state,'idle');
  assert.match(m.externalSession!.label,/返|반환/);
  observer.state={state:'absent'};transport.writer=false;
  await office.observeExternalSessions();
  assert.equal(m.threadId,'existing-thread');assert.equal(m.externalSession,undefined);assert.equal(m.error,undefined);
  assert.deepEqual(m.queuedMessages,[{id:'saved',text:'기존 예약'}]);
  assert.equal(transport.requests.filter(r=>r.method==='turn/start').length,0);
  const count=observer.calls;await office.observeExternalSessions();assert.equal(observer.calls,count);
});
test('unknown external state never triggers a takeover and legacy writer errors remain recoverable',async t=>{
  const {office,m,transport,observer}=await fixture(t);
  m.status='error';m.error='thread existing-thread already has an active writer';
  observer.state={state:'unknown',reason:'unsupported schema'};
  await office.observeExternalSessions();assert.equal(m.externalSession?.state,'unknown');assert.equal(m.error,undefined);
  assert.equal(transport.requests.filter(r=>r.method==='thread/resume').length,0);
  observer.state={state:'absent'};transport.writer=false;
  await office.observeExternalSessions();assert.equal(m.externalSession,undefined);
});
test('polling coalesces and a changed or removed thread cannot receive a late status update',async t=>{
  const {office,m,observer}=await fixture(t);
  let resolve!:(value:ExternalThreadState)=>void;
  observer.inspect=()=>new Promise(r=>{resolve=r;});
  const a=office.observeExternalSessions(),b=office.observeExternalSessions();
  m.threadId='replacement-thread';resolve({state:'working',ownerId:'desktop'});
  await Promise.all([a,b]);assert.equal(m.externalSession,undefined);assert.equal(m.status,'idle');
});
test('stop invalidates pending observation results',async t=>{
  const {office,m,observer}=await fixture(t);
  let resolve!:(value:ExternalThreadState)=>void;
  observer.inspect=()=>new Promise(r=>{resolve=r;});
  const task=office.observeExternalSessions();office.stopSessionObserver();resolve({state:'working',ownerId:'desktop'});
  await task;assert.equal(m.externalSession,undefined);
});

test('resetting the local connection invalidates observations and does not reuse a dead resumed cache',async t=>{
  const {office,m,transport,observer}=await fixture(t);
  observer.state={state:'idle',ownerId:'desktop'};transport.writer=false;
  await office.observeExternalSessions();assert.equal(m.externalSession,undefined);
  const reads=transport.requests.filter(r=>r.method==='thread/resume').length;
  office.resetSessionConnection();transport.writer=true;observer.state={state:'working',ownerId:'desktop'};
  await office.observeExternalSessions();assert.equal(m.externalSession?.state,'working');
  assert.equal(transport.requests.filter(r=>r.method==='thread/resume').length,reads);
});

test('a member thread changed during recovery cannot be overwritten by the old resume response',async t=>{
  const {office,m,transport,observer}=await fixture(t);
  observer.state={state:'idle',ownerId:'desktop'};
  const original=transport.request.bind(transport);let reply!:(value:any)=>void;
  transport.request=async(method,params)=>method==='thread/resume'?new Promise(resolve=>{reply=resolve;}):original(method,params);
  const polling=office.observeExternalSessions();await new Promise(resolve=>setImmediate(resolve));
  m.threadId='new-thread';reply({thread:{id:'existing-thread'}});await polling;
  assert.equal(m.threadId,'new-thread');
});

test('one slow background reconnection cannot hold an unrelated member command behind global observation',async t=>{
  const {office,m,transport,observer}=await fixture(t);m.queuedMessages=[];
  const d=office.state.departments[0],other=office.hire(d.id,'다른 팀원','개발','test');
  await new Promise(resolve=>setImmediate(resolve));delete other.journey;
  observer.state={state:'idle',ownerId:'desktop'};transport.writer=false;
  const original=transport.request.bind(transport);let reply!:(value:any)=>void;
  transport.request=async(method,params)=>method==='thread/resume'?new Promise(resolve=>{reply=resolve;}):original(method,params);
  const observing=office.observeExternalSessions();await new Promise(resolve=>setImmediate(resolve));
  await office.checkMemberConnection(other.id);
  reply({thread:{id:'existing-thread'}});await observing;
  assert.equal(other.externalSession,undefined);
});
