import {test, type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import path from 'node:path';
import {Office} from './office';
class Transport extends EventEmitter {
  requests:{method:string;params:any}[]=[];responses:any[]=[];sequence=0;managerId='';
  manager:(prompt:string)=>string=()=>JSON.stringify({assignments:[],report:'팀 보고서',done:false});
  writerThreads=new Set<string>();pending=new Map<string,{id:string;prompt:string}>();managerActive=0;managerPeak=0;usedPercent?:number;
  respond(id:any,result:any){this.responses.push({id,result});}
  async request(method:string,params:any):Promise<any>{
    this.requests.push({method,params});
    if(method==='model/list')return {data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};
    if(method==='account/rateLimits/read')return this.usedPercent===undefined?{}:{rateLimits:{limitId:'codex',primary:{usedPercent:this.usedPercent,windowDurationMins:10080,resetsAt:Math.floor(Date.now()/1000)+86400}}};
    if(method==='account/read')return {account:{type:'chatgpt',email:'isolated@test'}};
    if(method==='thread/start')return {thread:{id:`thread-${++this.sequence}`}};
    if(method==='thread/resume'){if(this.writerThreads.has(params.threadId))throw new Error(`thread ${params.threadId} already has an active writer`);return {thread:{id:params.threadId}};}
    if(method==='turn/start'){
      const id=`turn-${++this.sequence}`,prompt=params.input[0].text;
      if(prompt.startsWith('[팀장 업무 조율]')){
        this.managerActive++;this.managerPeak=Math.max(this.managerPeak,this.managerActive);
        const answer=this.manager(prompt);
        setImmediate(()=>{this.managerActive--;this.complete(params.threadId,id,answer);});
      }else this.pending.set(params.threadId,{id,prompt});
      return {turn:{id}};
    }
    if(method==='turn/interrupt'){
      this.pending.delete(params.threadId);
      setImmediate(()=>this.emit('notification',{method:'turn/completed',params:{threadId:params.threadId,turn:{id:params.turnId,status:'interrupted'}}}));
    }
    return {};
  }
  complete(threadId:string,id:string,text:string){this.pending.delete(threadId);this.emit('notification',{method:'item/completed',params:{threadId,turnId:id,item:{id:'answer-'+id,type:'agentMessage',text,phase:'final_answer'}}});this.emit('notification',{method:'turn/completed',params:{threadId,turn:{id,status:'completed'}}});}
  finish(threadId:string,text='완료했습니다. 변경 파일과 검증 결과를 보고합니다.') {const turn=this.pending.get(threadId)!;this.complete(threadId,turn.id,text);}
}
async function wait(condition:()=>boolean,timeout=5000){for(let i=0;i<timeout/5;i++){if(condition())return;await new Promise(r=>setTimeout(r,5));}throw new Error('team test timeout');}
async function fixture(t:TestContext,animate?:(office:Office)=>Promise<void>){
  const root=mkdtempSync(path.join(process.cwd(),'.test-artifacts/manager-team-')),transport=new Transport();
  const office=new Office(path.join(root,'data'),transport,async()=>{if(animate)await animate(office);},root);
  await office.connectInfo('/fake/codex');const d=office.createDepartment('개발부',root);
  const manager=office.hire(d.id,'팀장','개발 팀장','test','project','manager');
  const a=office.hire(d.id,'프론트','프론트엔드 개발자','test'),b=office.hire(d.id,'백엔드','백엔드 개발자','test');
  await wait(()=>[manager,a,b].every(m=>!m.journey));
  const todo='## 어떤 형식의 목록\n본문 그대로 전달\n- 선행 작업: 아직 정의하지 않음\n# 중복 제목\n# 중복 제목\n';
  office.saveDepartmentTodo(d.id,todo,null);
  t.after(async()=>{for(const run of office.state.teamRuns||[])office.stopTeam(run.id);await wait(()=>!office.isBusy());office.stopSessionObserver();rmSync(root,{recursive:true,force:true});});
  const assignment=(id:string,memberId=a.id,prompt='팀장이 작성한 지시 원문')=>({id,title:id,memberId,prompt});
  const start=async(threshold:number|undefined=undefined)=>{const id=await office.startTeam(manager.id,threshold,'원문을 보고 직접 판단하세요.');return office.state.teamRuns!.find(r=>r.id===id)!;};
  return {office,transport,root,d,manager,a,b,todo,assignment,start};
}
test('a specialist keeps the thread when appointed, and only team coordination receives the lead duties',async t=>{
  const {office,transport,root,manager}=await fixture(t);
  const department=office.createDepartment('전략실',root);
  const candidate=office.hire(department.id,'전략 담당','전략 분석가','test');
  await wait(()=>!candidate.journey);
  assert.throws(()=>office.appointManager(manager.id),/일반 팀원/);

  const work=office.send(candidate.id,'시장 세분화를 검토해 주세요.');
  await wait(()=>!!candidate.threadId&&transport.pending.has(candidate.threadId));
  const thread=candidate.threadId!;
  assert.throws(()=>office.appointManager(candidate.id),/업무와 이동이 끝난 뒤/);
  transport.finish(thread,'일반 업무 결과입니다.');
  await work;
  office.appointManager(candidate.id);
  assert.equal(candidate.position,'manager');
  assert.equal(candidate.seat,8);
  assert.equal(candidate.role,'전략 분석가');
  assert.equal(candidate.threadId,thread);
  assert.throws(()=>office.setManagerRole(candidate.id,'개발 팀장','manager'),/사용할 수 없는 역할/);

  office.setManagerRole(candidate.id,'','business-strategist');
  assert.equal(candidate.threadId,thread);
  assert.equal(candidate.role,'사업전략 기획자(Business Strategist)');
  const ordinary=office.send(candidate.id,'내일 회의 메모를 정리해 주세요.');
  await wait(()=>transport.pending.has(thread));
  const resume=transport.requests.find(r=>r.method==='thread/resume'&&r.params.threadId===thread)!;
  assert.match(resume.params.developerInstructions,/사업전략 기획자/);
  assert.doesNotMatch(resume.params.developerInstructions,/office_team_lead|현재 부서의 To-Do 경로/);
  assert.doesNotMatch(transport.pending.get(thread)!.prompt,/office_team_lead/);
  transport.finish(thread,'일반 업무 완료');
  await ordinary;

  const todo=office.saveDepartmentTodo(department.id,'- [ ] 신규 시장 분석\n',null);
  transport.manager=()=>JSON.stringify({report:'계획을 검토했습니다.',done:true});
  const id=await office.startTeam(candidate.id,undefined,'To-Do 원문 전달');
  await wait(()=>office.state.teamRuns?.some(run=>run.id===id&&run.status==='completed')===true);
  const teamTurn=transport.requests.find(r=>r.method==='turn/start'&&r.params.input[0].text.startsWith('[팀장 업무 조율]'))!;
  assert.equal(teamTurn.params.threadId,thread);
  assert.match(teamTurn.params.input[0].text,/<office_team_lead>[\s\S]*질문·완료 보고/);
  assert.ok(teamTurn.params.input[0].text.includes(`<todo_document>\n${todo.text}\n</todo_document>`));
  assert.ok(teamTurn.params.input[0].text.includes(todo.path));
  assert.equal(candidate.roleProfile?.id,'business-strategist');
  assert.ok(candidate.messages.some(message=>message.text==='일반 업무 결과입니다.'));
});

test('an existing manager loses the retired hiring profile and retains their seat and conversation',async t=>{
  const {office,manager,root}=await fixture(t);
  manager.roleProfile={id:'manager',name:'개발 팀장',text:'이전 팀장 지침',path:'old.md'};
  manager.threadId='previous-thread';
  manager.messages.push({id:'old-chat',role:'user',at:1,text:'이전 업무 지시'});
  office.save();
  const restored=new Office(path.join(root,'data'),new Transport(),async()=>{},root);
  const member=restored.member(manager.id);
  assert.equal(member.roleProfile,undefined);
  assert.equal(member.role,'전문 역할 미지정');
  assert.equal(member.position,'manager');
  assert.equal(member.seat,manager.seat);
  assert.equal(member.threadId,'previous-thread');
  assert.deepEqual(member.messages,JSON.parse(JSON.stringify(manager.messages)));
});

test('manager receives durable member history with assignment guidance without automatic routing',async t=>{
  const {office,transport,a,b,start}=await fixture(t);
  a.workLogs=[{id:'prior',request:'결제 API 구현',startedAt:1,finishedAt:2,status:'completed',items:['결제 모듈 구현']}];
  b.messages.push({id:'legacy',role:'user',text:'과거 화면 작업',at:1});
  transport.manager=()=>JSON.stringify({report:'이력을 참고한 배정 판단',done:true});
  const run=await start();await wait(()=>run.status==='completed');
  assert.equal(run.members.find(m=>m.id===a.id)!.workHistory![0].title,'결제 API 구현');
  assert.equal(run.members.find(m=>m.id===b.id)!.workHistory![0].status,'대화 기록');
  const prompt=transport.requests.find(r=>r.method==='turn/start'&&r.params.input[0].text.startsWith('[팀장 업무 조율]'))!.params.input[0].text;
  assert.match(prompt,/업무 연속성/);assert.match(prompt,/현재 업무량/);assert.match(prompt,/결제 API 구현/);assert.match(prompt,/과거 화면 작업/);assert.match(prompt,/이력 없음은 경험 없음의 증거가 아니며/);
  assert.equal(run.tasks.length,0);
});
test('raw To-Do is passed unchanged without quota, parsing, task-count or file-conflict conditions',async t=>{
  const {office,transport,root,a,b,todo,assignment,start}=await fixture(t);
  transport.manager=p=>JSON.stringify(p.includes('팀 업무를 시작합니다.')?{assignments:[assignment('A'),assignment('B',b.id)],report:'초기 보고서',done:false}:{report:'수행 내용과 검증 결과를 정리했습니다.',done:true});
  const beforeStart=transport.requests.length;
  const run=await start();await wait(()=>transport.pending.size===2);
  const plan=transport.requests.find(r=>r.method==='turn/start'&&r.params.input[0].text.includes('팀 업무를 시작합니다.'))!;
  assert.ok(plan.params.input[0].text.includes(`<todo_document>\n${todo}\n</todo_document>`));
  assert.equal(plan.params.sandboxPolicy.type,'workspaceWrite');
  assert.equal(run.stopRemaining,undefined);assert.equal(run.tasks.length,2);
  assert.ok(transport.pending.get(a.threadId!)!.prompt.startsWith('팀장이 작성한 지시 원문'));
  const firstPlan=transport.requests.findIndex((r,i)=>i>=beforeStart&&r.method==='turn/start');
  assert.ok(!transport.requests.slice(beforeStart,firstPlan).some(r=>r.method==='account/rateLimits/read'));
  transport.finish(a.threadId!);transport.finish(b.threadId!);await wait(()=>run.status==='completed'&&!a.teamRunId);
  assert.equal(readFileSync(run.todoPath!,'utf8'),todo,'app does not rewrite manager-owned department To-Do');
  assert.ok(plan.params.input[0].text.includes(run.todoPath!));
  const report=readFileSync(run.reportPath!,'utf8');assert.match(report,/수행 내용과 검증 결과/);assert.match(report,/완료 보고/);
  assert.equal(a.workLogs?.length||0,0);assert.equal(b.workLogs?.length||0,0);
  assert.equal(a.workResults?.[0].kind, 'completed');
  assert.equal(b.workResults?.[0].kind, 'completed');
  assert.equal(office.member(run.managerId).workResults?.[0].kind, 'completed');
  assert.equal(office.state.loungeCompletions!.filter(item=>item.source==='team').length,2);
  const workerCompletion=office.state.loungeCompletions!.find(item=>item.memberId===a.id)!;
  assert.equal(workerCompletion.summary,'변경 파일과 검증 결과를 보고합니다.');
  assert.equal(workerCompletion.messageId,a.messages.find(message=>message.kind==='team'&&message.role==='user')?.id);
  const managerCompletion=office.state.loungeCompletions!.find(item=>item.source==='manager')!;
  assert.equal(managerCompletion.departmentId,run.departmentId);
  assert.equal(managerCompletion.summary,'수행 내용과 검증 결과를 정리했습니다.');
  assert.equal(managerCompletion.messageId,office.member(run.managerId).messages.find(message=>message.kind==='team'&&message.role==='user')?.id);
});
test('lounge includes completed implementation handoffs as team reports while preserving the QA attention marker',async t=>{
  const {office,transport,a,assignment,start}=await fixture(t);
  transport.manager=p=>JSON.stringify(p.includes('팀 업무를 시작합니다.')?{assignments:[assignment('IMPLEMENT')],report:'구현 배정',done:false}:{report:'QA 인계를 기록합니다.',done:true});
  const run=await start();await wait(()=>transport.pending.size===1);
  transport.finish(a.threadId!,'구현을 마쳤습니다. 미검증 항목은 QA에게 인계합니다.');await wait(()=>run.status==='completed'&&!a.teamRunId);
  assert.equal(a.workResults?.[0].kind,'attention');
  const item=office.state.loungeCompletions!.find(item=>item.memberId===a.id)!;
  assert.equal(item.source,'team');assert.equal(item.summary,'미검증 항목은 QA에게 인계합니다.');
});
test('manager assigns the next task after completion and each worker runs only one at a time',async t=>{
  const {transport,a,b,assignment,start}=await fixture(t);
  transport.manager=p=>JSON.stringify(p.includes('팀 업무를 시작합니다.')?{assignments:[assignment('A'),assignment('B',b.id)],report:'배정',done:false}:p.includes('업무 ID: A\n')?{assignments:[assignment('C',a.id,'새로운 다음 업무')],report:'A 보고 후 C 배정',done:false}:{report:'모두 보고 받음',done:true});
  const run=await start();await wait(()=>transport.pending.size===2);transport.finish(a.threadId!);
  await wait(()=>transport.pending.get(a.threadId!)?.prompt.startsWith('새로운 다음 업무')===true);
  assert.equal(run.tasks[1].status,'running');assert.equal(run.tasks[2].status,'running');
  transport.finish(a.threadId!);transport.finish(b.threadId!);await wait(()=>run.status==='completed');
  assert.equal(transport.managerPeak,1);
});
test('manager prompts carry QA policy and existing transport supports batch QA, fixes and bounded completion',async t=>{
  const {office,transport,d,a,b,assignment,start}=await fixture(t);
  const qa=office.hire(d.id,'QA 담당','QA 엔지니어','test');
  await wait(()=>!qa.journey);
  let run:Awaited<ReturnType<typeof start>>;
  let qaRounds=0;
  const managerPrompts:string[]=[];
  transport.manager=p=>{
    managerPrompts.push(p);
    assert.match(p,/현재 전달받은 참여 팀원 목록에 QA 엔지니어가 있을 때만/);
    assert.match(p,/보완·재검증 최대 2회/);
    if(p.includes('팀 업무를 시작합니다.'))return JSON.stringify({assignments:[assignment('A',a.id,'화면 구현만 하세요. 테스트·빌드·자체 검증 없이 QA용 변경 파일과 주의점을 보고하세요.'),assignment('B',b.id,'API 구현만 하고 QA 인수 내용을 보고하세요.')],report:'핵심 흐름 통과와 중대 오류 해소 후 종료. 최초 QA와 보완 최대 2회.',done:false});
    if(p.includes('담당자 ID: '+qa.id)){
      qaRounds++;
      return JSON.stringify(qaRounds===1?{assignments:[assignment('A',a.id,'QA 오류: 버튼 실패. 수정만 하고 테스트 없이 변경 지점을 보고하세요.')],report:'QA 오류를 A 담당자에게 전달',done:false}:{report:'QA 검증 완료. 경미한 문구 개선은 후속 항목으로 기록하고 종료.',done:true});
    }
    if(run.tasks.some(task=>['pending','running','questioning'].includes(task.status)))return JSON.stringify({report:'보고를 QA 인수 목록에 누적. 다른 담당자 완료 대기.',done:false});
    return JSON.stringify({assignments:[assignment('QA',qa.id,qaRounds?'A 수정 보고를 포함해 버튼 실패와 영향 범위만 재검증하세요.':'전체 인수 자료: A 화면 파일과 주의점, B API 계약. 전체 요구사항의 통합 검증 후 담당자별 오류를 보고하세요.')],report:'전체 담당자 완료 후 QA 배정',done:false});
  };
  run=await start();await wait(()=>transport.pending.size===2);
  assert.equal(run.members.find(m=>m.id===qa.id)?.role,'QA 엔지니어');
  transport.finish(a.threadId!,'A 화면 파일과 주의점. QA 확인 대기.');
  await wait(()=>managerPrompts.length===2);
  assert.equal(qa.threadId,undefined,'QA starts only after manager collects all implementation reports');
  transport.finish(b.threadId!,'B API 계약 구현 보고. QA 확인 대기.');
  await wait(()=>!!qa.threadId&&transport.pending.has(qa.threadId));
  assert.match(transport.pending.get(qa.threadId!)!.prompt,/A 화면 파일과 주의점, B API 계약/);
  transport.finish(qa.threadId!,'A 담당자: 버튼 실패. 재현: 저장 클릭. 기대: 저장. 실제: 무응답. 중대 오류.');
  await wait(()=>transport.pending.has(a.threadId!));
  assert.match(transport.pending.get(a.threadId!)!.prompt,/QA 오류: 버튼 실패/);
  transport.finish(a.threadId!,'버튼 이벤트 수정. 변경 지점 보고.');
  await wait(()=>transport.pending.has(qa.threadId!));
  assert.equal(run.tasks.find(task=>task.id==='QA')?.attempts,2);
  transport.finish(qa.threadId!,'핵심 흐름과 필요한 테스트 통과, 중대 오류 없음. 경미한 문구 개선은 후속으로 남기고 검증 완료.');
  await wait(()=>run.status==='completed');
  assert.equal(run.tasks.find(task=>task.id==='A')?.attempts,2);
  assert.match(run.managerReport!,/경미한.*후속/);
  assert.equal(managerPrompts.length,6);
});
test('questions visit the manager in sequence, get answers and resume the original member thread',async t=>{
  const visits:string[]=[];
  const {transport,a,b,assignment,start}=await fixture(t,async office=>{
    const visitor=office.state.members.find(m=>m.journey?.kind==='report');if(visitor)visits.push(visitor.id);
  });
  transport.manager=p=>JSON.stringify(p.includes('팀 업무를 시작합니다.')?{assignments:[assignment('A'),assignment('B',b.id)],report:'배정',done:false}:p.includes('담당자가 작업 도중 질문했습니다.')?{answer:'기존 API 계약을 유지하세요.',report:'질문과 답변을 기록했습니다.',done:false}:{report:'모두 보고 완료',done:true});
  const run=await start();await wait(()=>transport.pending.size===2);
  const aThread=a.threadId!,bThread=b.threadId!;
  transport.finish(aThread,'<team_question>API를 바꿀까요?</team_question>');transport.finish(bThread,'<team_question>응답 형식은요?</team_question>');
  await wait(()=>transport.pending.size===2&&[...transport.pending.values()].every(v=>v.prompt.startsWith('팀장 답변:')));
  assert.ok(transport.pending.get(aThread)!.prompt.includes('기존 API 계약'));assert.equal(a.threadId,aThread);assert.equal(b.threadId,bThread);
  assert.deepEqual(visits.slice(0,2),[a.id,b.id]);assert.equal(transport.managerPeak,1);
  assert.equal(run.events.filter(e=>e.kind==='질문 답변 전달').length,2);
  transport.finish(aThread);transport.finish(bThread);await wait(()=>run.status==='completed');
});
test('user confirmation visits the representative without ending the team worker turn',async t=>{
  const {transport,office,a,assignment,start}=await fixture(t);
  transport.manager=p=>JSON.stringify(p.includes('팀 업무를 시작합니다.')?{assignments:[assignment('A')],report:'배정',done:false}:p.includes('담당자가 작업 도중 질문했습니다.')?{answer:'기존 경로 사용',report:'도중 질문 답변',done:false}:{report:'완료 보고',done:true});
  const run=await start();await wait(()=>transport.pending.size===1);const worker=transport.pending.get(a.threadId!)!;
  transport.emit('request',{id:'question-1',method:'item/tool/requestUserInput',params:{threadId:a.threadId,turnId:worker.id,questions:[{id:'route',question:'어느 경로를 사용하나요?',options:[{label:'기존 경로',description:'호환 유지'}]}]}});
  await wait(()=>office.userQuestions.snapshot()[0]?.status==='waiting');
  const question=office.userQuestions.snapshot()[0];office.answerUserQuestion(question.id,{route:'기존 경로 사용'});
  await wait(()=>transport.responses.some(r=>r.id==='question-1'));
  assert.deepEqual(transport.responses.find(r=>r.id==='question-1').result,{answers:{route:{answers:['기존 경로 사용']}}});
  assert.equal(transport.pending.get(a.threadId!)!.id,worker.id);assert.equal(a.status,'working');
  assert.ok(run.events.some(e=>e.kind==='대표 답변'));
  transport.finish(a.threadId!);await wait(()=>run.status==='completed');
});
test('plain text and malformed manager assignments stay available for follow-up instead of stopping immediately',async t=>{
  const {transport,office,manager,assignment,start}=await fixture(t);
  transport.manager=()=> '현재 내용을 확인했습니다. 담당자 배정을 이어서 하겠습니다.';
  const run=await start();await wait(()=>run.status==='running'&&!!run.notice);
  assert.equal(run.finishedAt,undefined);assert.equal(transport.pending.size,0);
  transport.manager=()=>JSON.stringify({assignments:[null,{memberId:'/root',prompt:'외부 인원은 거절'},assignment('A')],report:'유효한 담당자 배정',done:false});
  await office.instructTeam(run.id,'목록의 실제 팀원에게 배정해 주세요.');await wait(()=>transport.pending.size===1);
  assert.equal(run.tasks.length,1);assert.equal(run.status,'running');assert.equal(manager.teamRunId,run.id);
});
test('manager can end an empty or unstructured To-Do without app planning rules',async t=>{
  const {transport,office,d,start}=await fixture(t);office.saveDepartmentTodo(d.id,'',office.readDepartmentTodo(d.id).text);
  transport.manager=()=>JSON.stringify({report:'할 일이 없어 종료합니다.',done:true});
  const run=await start();await wait(()=>run.status==='completed');assert.equal(run.tasks.length,0);assert.match(run.managerReport!,/할 일이 없어/);
});
test('managers sharing a project receive only their own department To-Do text and path',async t=>{
  const {office,transport,root,d,start}=await fixture(t);
  office.saveDepartmentTodo(d.id,'A 부서 전용 원문',office.readDepartmentTodo(d.id).text);
  const other=office.createDepartment('같은 프로젝트의 B 부서',root);
  office.saveDepartmentTodo(other.id,'B 부서 전용 원문',null);
  const managerB=office.hire(other.id,'B 팀장','개발 팀장','test','project','manager');
  await wait(()=>!managerB.journey);
  transport.manager=()=>JSON.stringify({report:'해당 부서 원문 확인 후 종료',done:true});
  const a=await start();await wait(()=>a.status==='completed'&&!office.member(a.managerId).teamRunId);
  const bId=await office.startTeam(managerB.id,undefined,'부서 업무 확인');
  const b=office.state.teamRuns!.find(run=>run.id===bId)!;await wait(()=>b.status==='completed');
  const plans=transport.requests.filter(r=>r.method==='turn/start'&&r.params.input[0].text.includes('팀 업무를 시작합니다.'));
  assert.equal(plans.length,2);
  assert.ok(plans[0].params.input[0].text.includes(a.todoPath!));assert.match(plans[0].params.input[0].text,/A 부서 전용 원문/);
  assert.ok(!plans[0].params.input[0].text.includes('B 부서 전용 원문'));
  assert.ok(plans[1].params.input[0].text.includes(b.todoPath!));assert.match(plans[1].params.input[0].text,/B 부서 전용 원문/);
  assert.ok(!plans[1].params.input[0].text.includes('A 부서 전용 원문'));assert.notEqual(a.todoPath,b.todoPath);
});
test('manual stop cancels workers and prevents queued instructions from starting',async t=>{
  const {transport,office,a,assignment,start}=await fixture(t);
  transport.manager=()=>JSON.stringify({assignments:[assignment('A'),assignment('B')],report:'순서대로 배정',done:false});
  const run=await start();await wait(()=>transport.pending.size===1);office.stopTeam(run.id);
  await wait(()=>run.status==='stopped'&&!a.teamRunId);assert.equal(run.tasks[1].attempts,0);assert.equal(transport.requests.filter(r=>r.method==='turn/interrupt').length,1);
  assert.equal(a.workResults?.[0].kind,'attention');
  assert.equal(office.member(run.managerId).workResults?.[0].kind,'attention');
});
test('optional app budget stops only on a known threshold and missing data never blocks startup',async t=>{
  const {transport,office,a,assignment,start}=await fixture(t);
  transport.manager=()=>JSON.stringify({assignments:[assignment('A')],report:'업무 배정',done:false});
  const run=await start(20);await wait(()=>transport.pending.size===1);assert.equal(run.status,'running');
  transport.emit('notification',{method:'account/rateLimits/updated',params:{rateLimits:{limitId:'codex',primary:{usedPercent:85,windowDurationMins:10080,resetsAt:Math.floor(Date.now()/1000)+86400}}}});
  await wait(()=>run.status==='stopped'&&!a.teamRunId);
});
test('three attempts hold only that task and automatically ask the manager for the next work',async t=>{
  const {transport,a,b,assignment,start}=await fixture(t);let heldNotice=false;
  transport.manager=p=>{
    if(p.includes('앱이 다음 업무의 추가 재시도를 보류했습니다:')) {
      heldNotice=true;return JSON.stringify({assignments:[assignment('C',a.id,'상한 보류 후 다음 업무')],report:'A는 3회 상한으로 보류, C 배정',done:false});
    }
    return JSON.stringify(p.includes('팀 업무를 시작합니다.')?{assignments:[assignment('A'),assignment('B',b.id)],report:'배정',done:false}:p.includes('업무 ID: A\n')?{assignments:[assignment('A')],report:'보완 필요',done:false}:{report:'다른 업무 보고 완료, A는 보류',done:true});
  };
  const run=await start();await wait(()=>transport.pending.size===2);
  for(let i=0;i<3;i++){await wait(()=>transport.pending.has(a.threadId!));transport.finish(a.threadId!);await wait(()=>run.tasks[0].attempts>i||heldNotice);}
  await wait(()=>transport.pending.get(a.threadId!)?.prompt.startsWith('상한 보류 후 다음 업무')===true);
  assert.equal(run.tasks[0].attempts,3);assert.equal(run.tasks[0].status,'blocked');assert.match(run.tasks[0].reason!,/3회/);
  assert.equal(run.tasks[1].status,'running');assert.equal(run.status,'running');
  assert.equal(transport.requests.filter(r=>r.method==='turn/interrupt').length,0);
  transport.finish(a.threadId!);transport.finish(b.threadId!);await wait(()=>run.status==='partial');
  assert.equal(run.tasks[2].status,'completed');assert.match(readFileSync(run.reportPath!,'utf8'),/3회 상한/);
});
test('pending status updates cannot bypass the attempt limit and third-attempt success remains completed',async t=>{
  const {transport,a,assignment,start}=await fixture(t);let reports=0;
  transport.manager=p=>JSON.stringify(p.includes('팀 업무를 시작합니다.')?{assignments:[assignment('A')],done:false}:++reports<3?{updates:[{taskId:'A',status:'pending'}],report:'보완',done:false}:{report:'세 번째 시도 성공',done:true});
  const run=await start();
  for(let i=0;i<3;i++){await wait(()=>transport.pending.has(a.threadId!));transport.finish(a.threadId!);await wait(()=>reports>i);}
  await wait(()=>run.status==='completed');assert.equal(run.tasks[0].attempts,3);assert.equal(run.tasks[0].status,'completed');
});
test('pending updates at the retry limit are held and the manager can end with remaining work',async t=>{
  const {transport,a,assignment,start}=await fixture(t);
  transport.manager=p=>JSON.stringify(p.includes('팀 업무를 시작합니다.')?{assignments:[assignment('A')],done:false}:p.includes('앱이 다음 업무의 추가 재시도를 보류했습니다:')?{report:'A는 3회 상한으로 보류했습니다. 다른 업무 없음.',done:true,outcome:'partial'}:{updates:[{taskId:'A',status:'pending'}],report:'보완 필요',done:false});
  const run=await start();
  for(let i=0;i<3;i++){await wait(()=>transport.pending.has(a.threadId!));transport.finish(a.threadId!);await wait(()=>run.tasks[0].attempts>i||run.tasks[0].status==='blocked');}
  await wait(()=>run.status==='partial');assert.equal(run.tasks[0].attempts,3);assert.equal(run.tasks[0].status,'blocked');
  assert.equal(transport.requests.filter(r=>r.method==='turn/interrupt').length,0);
});
test('enabled app budget polls automatically and interrupts every worker at the threshold',async t=>{
  const {transport,a,b,assignment,start}=await fixture(t);transport.usedPercent=10;
  transport.manager=()=>JSON.stringify({assignments:[assignment('A'),assignment('B',b.id)],report:'배정',done:false});
  const run=await start(20);await wait(()=>transport.pending.size===2);
  const reads=transport.requests.filter(r=>r.method==='account/rateLimits/read').length;
  transport.usedPercent=80;
  await wait(()=>run.status==='stopped'&&!a.teamRunId,10000);
  assert.ok(transport.requests.filter(r=>r.method==='account/rateLimits/read').length>reads);
  assert.equal(transport.requests.filter(r=>r.method==='turn/interrupt').length,2);
});
test('known low budget stops before dispatching manager or worker instructions',async t=>{
  const {transport,start}=await fixture(t);transport.usedPercent=90;
  const run=await start(20);await wait(()=>run.status==='stopped');
  assert.equal(transport.requests.filter(r=>r.method==='turn/start').length,0);
});

test('an external writer waits for the same session instead of ending the team immediately',async t=>{
  const {transport,office,manager,a,assignment,start}=await fixture(t);
  manager.threadId='existing-manager';manager.externalSession={state:'idle',checkedAt:Date.now(),label:'반환 대기'};
  transport.writerThreads.add(manager.threadId);
  transport.manager=p=>JSON.stringify(p.includes('팀 업무를 시작합니다.')?{assignments:[assignment('A')],report:'연결 후 배정',done:false}:{report:'완료',done:true});
  const run=await start();await wait(()=>transport.requests.some(r=>r.method==='thread/resume'));
  assert.equal(run.status,'planning');assert.equal(run.finishedAt,undefined);assert.equal(transport.pending.size,0);
  transport.writerThreads.delete(manager.threadId);
  await wait(()=>transport.pending.size===1);assert.equal(manager.threadId,'existing-manager');
  transport.finish(a.threadId!);await wait(()=>run.status==='completed');
});

test('stop resolves pending native questions once and does not leave an active input request',async t=>{
  const {transport,office,a,assignment,start}=await fixture(t);
  transport.manager=()=>JSON.stringify({assignments:[assignment('A')],report:'배정',done:false});
  const run=await start();await wait(()=>transport.pending.size===1);
  const worker=transport.pending.get(a.threadId!)!;
  transport.emit('request',{id:'pending-input',method:'item/tool/requestUserInput',params:{threadId:a.threadId,turnId:worker.id,questions:[{id:'q',question:'질문'}]}});
  office.stopTeam(run.id);await wait(()=>run.status==='stopped'&&!a.teamRunId);
  assert.equal(transport.responses.filter(r=>r.id==='pending-input').length,1);
  assert.deepEqual(transport.responses.find(r=>r.id==='pending-input').result,{answers:{}});
});

test('manager-blocked final reports show attention on the worker and manager while personal journals stay untouched',async t=>{
  const {office,transport,a,manager,assignment,start}=await fixture(t);
  transport.manager=p=>JSON.stringify(p.includes('팀 업무를 시작합니다.')?
    {assignments:[assignment('A')],report:'배정',done:false}:
    {updates:[{taskId:'A',status:'blocked',reason:'브라우저 접근 복구가 필요합니다.'}],report:'검증 보류',done:true,outcome:'partial'});
  const run=await start();await wait(()=>transport.pending.has(a.threadId!));
  transport.finish(a.threadId!,'구현했으나 브라우저 검증은 미완료입니다.');
  await wait(()=>run.status==='partial'&&!a.teamRunId);
  assert.equal(a.workResults?.[0].kind,'attention');
  assert.equal(manager.workResults?.[0].kind,'attention');
  assert.equal(a.workLogs?.length||0,0);
  const count=a.workResults!.length;
  office.acknowledgeWorkResults(a.id,a.workResults!.map(result=>result.id));
  assert.equal(a.workResults!.length,0);assert.equal(count,1);
});

test('later manager feedback raises attention for an earlier completed worker',async t=>{
  const {transport,a,b,assignment,start}=await fixture(t);
  transport.manager=p=>JSON.stringify(p.includes('팀 업무를 시작합니다.')?
    {assignments:[assignment('A'),assignment('B',b.id)],report:'배정',done:false}:
    p.includes('업무 ID: A\n')?{report:'A 보고 접수',done:false}:
    {updates:[{taskId:'A',status:'blocked',reason:'통합 검증 결과를 확인해 주세요.'}],report:'A 보완 필요',done:true,outcome:'partial'});
  const run=await start();await wait(()=>transport.pending.size===2);
  transport.finish(a.threadId!);
  await wait(()=>!!a.workResults?.length&&!a.journey);
  assert.equal(a.workResults![0].kind,'completed');
  transport.finish(b.threadId!);
  await wait(()=>run.status==='partial'&&!a.teamRunId);
  assert.equal(a.workResults?.at(-1)?.kind,'attention');
});

test('a team stop cancels a pending member resume and a late connection cannot start its old task',async t=>{
  const {office,transport,a,assignment,start}=await fixture(t);
  a.threadId='restored-worker';
  const original=transport.request.bind(transport);let reply!:(value:any)=>void;
  transport.request=async(method,params)=>method==='thread/resume'&&params.threadId===a.threadId?new Promise(resolve=>{reply=resolve;}):original(method,params);
  transport.manager=()=>JSON.stringify({assignments:[assignment('A')],report:'배정',done:false});
  const run=await start();await wait(()=>!!reply&&!!a.progress?.connecting);
  office.stopTeam(run.id);await wait(()=>run.status==='stopped'&&!a.teamRunId);
  assert.equal(a.instructionCount,0);assert.equal(a.progress,undefined);
  reply({thread:{id:'restored-worker'}});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(a.instructionCount,0);assert.equal(run.tasks[0].status,'interrupted');
  assert.equal(transport.requests.filter(r=>r.method==='turn/start'&&r.params.threadId==='restored-worker').length,0);
});
