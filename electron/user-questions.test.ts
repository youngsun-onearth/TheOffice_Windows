import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import path from 'node:path';
import {Office} from './office';
import {createUserJourney} from './choreography';
import {ownerHome,isWalkable} from './layout';
class Transport extends EventEmitter {
 requests:any[]=[];responses:any[]=[];seq=0;pending=new Map<string,string>();
 respond(id:any,result:any){this.responses.push({id,result});}
 async request(method:string,params:any):Promise<any>{
  this.requests.push({method,params});
  if(method==='model/list')return {data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};
  if(method==='account/read')return {account:{type:'chatgpt',email:'question@test'}};
  if(method==='thread/start')return {thread:{id:`thread-${++this.seq}`}};
  if(method==='thread/resume')return {thread:{id:params.threadId}};
  if(method==='turn/start'){const id=`turn-${++this.seq}`;this.pending.set(params.threadId,id);return {turn:{id}};}
  if(method==='turn/interrupt'){setImmediate(()=>this.finish(params.threadId,'','interrupted'));}
  return {};
 }
 finish(threadId:string,text='작업을 완료했습니다.',status='completed'){const id=this.pending.get(threadId);this.pending.delete(threadId);this.emit('notification',{method:'item/completed',params:{threadId,turnId:id,item:{id:`answer-${id}`,type:'agentMessage',text,phase:'final_answer'}}});this.emit('notification',{method:'turn/completed',params:{threadId,turn:{id,status}}});}
 input(threadId:string,id:string|number='input'){this.emit('request',{id,method:'item/tool/requestUserInput',params:{threadId,turnId:this.pending.get(threadId),questions:[{id:'choice',header:'제품 결정',question:'어느 색으로 할까요?',options:[{label:'파랑',description:'기존 색'}]}]}});}
}
async function wait(fn:()=>boolean){for(let i=0;i<500;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}throw Error('user question timeout');}
async function fixture(t:TestContext){const root=mkdtempSync(path.join(process.cwd(),'.test-artifacts/user-questions-')),transport=new Transport();const office=new Office(path.join(root,'data'),transport,async()=>{},root);await office.connectInfo('/fake/codex');const d=office.createDepartment('질문부',root),m=office.hire(d.id,'질문 담당','개발','test');await wait(()=>!m.journey);t.after(async()=>{office.userQuestions.cancelAll();for(const m of office.state.members){if(transport.pending.has(m.threadId!))await office.interrupt(m.id).catch(()=>{});}await wait(()=>!office.isBusy());rmSync(root,{recursive:true,force:true});});return {root,office,transport,d,m};}
test('every workstation can approach the current representative location and return along walkable routes',()=>{
 for(const seat of [0,1,2,3,4,5,6,7,8,9,10,11,12])for(const owner of [ownerHome,{x:575,y:850}]){
  const journey=createUserJourney(seat,owner,false,0),target=journey.route.at(-1)!;
  assert.ok(journey.route.every(isWalkable));assert.ok(Math.hypot(target.x-owner.x,target.y-owner.y)<100);
  const back=createUserJourney(seat,owner,true,0,target);assert.deepEqual(back.route[0],target);assert.ok(back.route.every(isWalkable));
 }
});
test('native questions wait for the user, pause the deadline and resume the same turn with chosen answers',async t=>{
 const {office,transport,m}=await fixture(t);const task=office.send(m.id,'버튼을 수정해 주세요.');await wait(()=>transport.pending.size===1);
 const turnId=transport.pending.get(m.threadId!),active=(office as any).active.get(m.threadId);
 transport.input(m.threadId!,12);await wait(()=>office.userQuestions.snapshot()[0]?.status==='waiting');
 const q=office.userQuestions.snapshot()[0];assert.equal(m.status,'question');assert.equal(transport.responses.length,0);assert.equal(active.userWaits,1);assert.ok(active.remainingMs>0&&active.remainingMs<=3600000);
 assert.throws(()=>office.answerUserQuestion(q.id,{}),/각 질문/);
 office.answerUserQuestion(q.id,{choice:'파랑'});await wait(()=>transport.responses.length===1);
 assert.deepEqual(transport.responses[0],{id:12,result:{answers:{choice:{answers:['파랑']}}}});
 assert.equal(transport.pending.get(m.threadId!),turnId);assert.equal(active.userWaits,0);assert.equal(m.status,'working');
 transport.finish(m.threadId!);await task;assert.equal(m.workLogs?.length,1);assert.equal(m.instructionCount,1);assert.ok(m.messages.some(m=>m.kind==='user-answer'));
});
test('a terminal user question resumes the same conversation without adding another work log or instruction',async t=>{
 const {office,transport,m}=await fixture(t);const task=office.send(m.id,'제품을 구현해 주세요.');await wait(()=>transport.pending.size===1);const thread=m.threadId;
 transport.finish(thread!,'<user_question>공개 범위를 정해 주세요.</user_question>');await wait(()=>office.userQuestions.snapshot()[0]?.status==='waiting');
 office.answerUserQuestion(office.userQuestions.snapshot()[0].id,{question:'팀 내부만 공개'});
 await wait(()=>transport.pending.size===1);assert.ok((office as any).active.get(m.threadId).remainingMs<3600000,'continuation preserves the remaining work budget');assert.equal(m.threadId,thread);assert.match(transport.requests.filter(r=>r.method==='turn/start')[1].params.input[0].text,/팀 내부만 공개/);
 transport.finish(thread!);await task;assert.equal(m.instructionCount,1);assert.equal(m.workLogs?.length,1);
});
test('multiple questioners visit in order and cancelling the first releases the next without stale answers',async t=>{
 const {office,transport,m,d}=await fixture(t),other=office.hire(d.id,'다음 담당','개발','test');await wait(()=>!other.journey);
 const first=office.send(m.id,'첫 작업'),rejected=assert.rejects(first,/중지/),second=office.send(other.id,'두 번째');await wait(()=>transport.pending.size===2);
 transport.input(m.threadId!,'first');transport.input(other.threadId!,'second');await wait(()=>office.userQuestions.snapshot()[0]?.status==='waiting');
 const oldId=office.userQuestions.snapshot()[0].id;assert.equal(office.userQuestions.snapshot()[1].status,'queued');await office.interrupt(m.id);await rejected;
 await wait(()=>office.userQuestions.snapshot()[0]?.memberId===other.id&&office.userQuestions.snapshot()[0].status==='waiting');assert.throws(()=>office.answerUserQuestion(oldId,{choice:'늦은 답변'}));
 assert.equal(transport.responses.filter(r=>r.id==='first').length,1);
 office.answerUserQuestion(office.userQuestions.snapshot()[0].id,{choice:'파랑'});await wait(()=>transport.responses.some(r=>r.id==='second'));transport.finish(other.threadId!);await second;
});
test('resolved native requests disappear without replaying an answer and disconnected sessions clear questions',async t=>{
 const {office,transport,m}=await fixture(t);const task=office.send(m.id,'계속할 작업'),rejected=assert.rejects(task,/연결/);await wait(()=>transport.pending.size===1);
 transport.input(m.threadId!,'resolved');await wait(()=>office.userQuestions.snapshot()[0]?.status==='waiting');
 transport.emit('notification',{method:'serverRequest/resolved',params:{threadId:m.threadId,requestId:'resolved'}});await wait(()=>office.userQuestions.snapshot().length===0);assert.equal(transport.responses.length,0);
 transport.input(m.threadId!,'disconnect');await wait(()=>office.userQuestions.snapshot()[0]?.status==='waiting');transport.pending.clear();transport.emit('disconnected',new Error('연결 종료'));await rejected;await wait(()=>office.userQuestions.snapshot().length===0);assert.equal(transport.responses.length,0);
});
test('permission requests visit the representative but only the existing approval API grants permission',async t=>{
 const {office,transport,m}=await fixture(t);const task=office.send(m.id,'검사 실행');await wait(()=>transport.pending.size===1);
 transport.emit('request',{id:'012',method:'item/commandExecution/requestApproval',params:{threadId:m.threadId,turnId:transport.pending.get(m.threadId!),command:'npm test',reason:'실행 확인'}});
 await wait(()=>office.userQuestions.snapshot()[0]?.status==='waiting');const question=office.userQuestions.snapshot()[0];assert.equal(question.kind,'approval');assert.throws(()=>office.answerUserQuestion(question.id,{approval:'허용'}),/답변할 수 없는/);
 office.approve('012',false);assert.deepEqual(transport.responses[0],{id:'012',result:{decision:'decline'}});await wait(()=>office.userQuestions.snapshot().length===0);
 transport.finish(m.threadId!);await task;
});
test('terminal question cancellation ends the held work without starting another model turn',async t=>{
 const {office,transport,m}=await fixture(t);const task=office.send(m.id,'작업'),rejected=assert.rejects(task,/질문이 종료/);await wait(()=>transport.pending.size===1);
 transport.finish(m.threadId!,'<user_question>확인이 필요합니다.</user_question>');await wait(()=>office.userQuestions.snapshot()[0]?.status==='waiting');await office.interrupt(m.id);await rejected;
 assert.equal(transport.requests.filter(r=>r.method==='turn/start').length,1);assert.equal(office.userQuestions.snapshot().length,0);
});
