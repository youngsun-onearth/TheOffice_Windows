const { _electron:electron }=require('./test-electron.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
async function wait(page,predicate){for(let i=0;i<900;i++){const s=await page.evaluate(()=>window.office.snapshot());if(predicate(s))return s;await page.waitForTimeout(50);}throw Error('team UI timeout');}
(async()=>{
  const root=fs.mkdtempSync(path.join(process.cwd(),'.test-artifacts/team-share-ui-')),data=path.join(root,'data'),project=path.join(root,'project'),stub=path.join(root,'codex-stub');
  fs.mkdirSync(data);fs.mkdirSync(project);fs.writeFileSync(path.join(root,'quota'),'20');
  fs.writeFileSync(stub,`#!/usr/bin/env node
const fs=require('node:fs'),readline=require('node:readline'),root=${JSON.stringify(root)};
const send=m=>process.stdout.write(JSON.stringify(m)+'\\n');let sequence=0;
const quota=()=>({limitId:'codex',primary:{usedPercent:Number(fs.readFileSync(root+'/quota','utf8')),windowDurationMins:10080,resetsAt:Math.floor(Date.now()/1000)+86400}});
const complete=(threadId,id,text,status='completed')=>{send({method:'item/completed',params:{threadId,turnId:id,item:{id:'answer-'+id,type:'agentMessage',text,phase:'final_answer'}}});send({method:'turn/completed',params:{threadId,turn:{id,status}}});};
const pending=new Map();
readline.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};
if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};
if(m.method==='account/read')result={account:{type:'chatgpt',email:'test@local'}};
if(m.method==='account/rateLimits/read')result={rateLimits:quota()};
if(m.method==='thread/start')result={thread:{id:'team-thread-'+(++sequence)}};
if(m.method==='thread/resume')result={thread:{id:m.params.threadId}};
if(m.method==='turn/start'){const id='turn-'+(++sequence),prompt=m.params.input[0].text,thread=m.params.threadId;result={turn:{id}};
fs.appendFileSync(root+'/requests',JSON.stringify({thread,prompt})+'\\n');
if(prompt.startsWith('[팀 업무 계획]'))setTimeout(()=>complete(thread,id,fs.readFileSync(root+'/plan','utf8')),100);
else if(prompt.startsWith('당신은 팀장입니다.'))setTimeout(()=>complete(thread,id,JSON.stringify({accepted:true,summary:'보고한 변경 파일과 테스트 결과를 확인했습니다.'})),100);
else {const tick=setInterval(()=>{const file=root+'/finish-'+thread;if(fs.existsSync(file)){fs.unlinkSync(file);clearInterval(tick);pending.delete(thread);complete(thread,id,'담당 업무를 완료하고 관련 테스트를 통과했습니다. 변경 파일과 검증 결과를 팀장에게 보고합니다.');}},40);pending.set(thread,{id,tick});}}
if(m.method==='turn/interrupt'){const p=pending.get(m.params.threadId);if(p){clearInterval(p.tick);pending.delete(m.params.threadId);}setTimeout(()=>complete(m.params.threadId,m.params.turnId,'중지했습니다.','interrupted'),20);}
send({id:m.id,result});});
`,{mode:0o755});
  fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({version:1,departments:[],members:[],archives:[],activities:[],officeProject:project,codexPath:stub}));
  const env={...process.env,PIXEL_OFFICE_DATA:data};delete env.ELECTRON_RUN_AS_NODE;
  const app=await electron.launch({args:['.'],env});
  try{
    const page=await app.firstWindow();await wait(page,s=>s.connection.models.length>0);
    const {d,manager,a,b}=await page.evaluate(async project=>{
      const d=await window.office.createDepartment('협업 개발부',project);
      const manager=await window.office.hire(d.id,'개발 팀장','개발 팀장','test','project','manager');
      const a=await window.office.hire(d.id,'프론트 담당','프론트엔드 개발자','test');
      const b=await window.office.hire(d.id,'백엔드 담당','백엔드 개발자','test');return {d,manager,a,b};
    },project);
    await wait(page,s=>s.state.members.every(m=>!m.journey));
    const todo='- [ ] 프론트 화면\n- [ ] 백엔드 API\n- [ ] 프론트 검증\n';fs.writeFileSync(path.join(project,'To-Do.md'),todo);
    fs.writeFileSync(path.join(root,'plan'),JSON.stringify({tasks:[
      {id:'T1',memberId:a.id,instruction:'화면 구현과 동작 검증',dependsOn:[],files:['ui.ts']},
      {id:'T2',memberId:b.id,instruction:'API 구현과 계약 검증',dependsOn:[],files:['api.ts']},
      {id:'T3',memberId:b.id,instruction:'화면·API 완료 공유를 받은 후 통합 검증',dependsOn:['T1','T2'],files:['integration.ts']},
    ]}));
    await page.getByRole('button',{name:'팀 업무·보고서',exact:true}).first().click();
    const dialog=page.getByRole('dialog',{name:'협업 개발부 팀 업무',exact:true});
    await dialog.getByRole('spinbutton',{name:'팀 업무 중지 잔여 자본'}).fill('15');
    await dialog.getByRole('button',{name:'팀 업무 시작',exact:true}).click();
    let state=await wait(page,s=>s.state.teamRuns?.[0]?.tasks.filter(t=>t.status==='running').length===2&&s.state.members.filter(m=>m.position==='developer').every(m=>m.threadId));
    await page.waitForTimeout(300);await page.screenshot({path:'.test-artifacts/team-work-parallel.png'});
    const workerA=state.state.members.find(m=>m.id===a.id),workerB=state.state.members.find(m=>m.id===b.id);
    await dialog.getByRole('button',{name:'팀 업무 닫기'}).click();
    await page.locator('.main-area').evaluate(el=>el.scrollTo(0,0));
    fs.writeFileSync(path.join(root,'finish-'+workerA.threadId),'yes');
    await wait(page,s=>s.state.teamRuns[0].tasks[0].status==='completed'&&!s.state.members.find(m=>m.id===a.id).journey);
    assert.equal((await page.evaluate(()=>window.office.snapshot())).state.teamRuns[0].tasks[2].attempts,0);
    fs.writeFileSync(path.join(root,'finish-'+workerB.threadId),'yes');
    state=await wait(page,s=>s.state.members.find(m=>m.id===a.id).journey?.kind==='share');
    assert.equal(state.state.teamRuns[0].tasks[2].status,'sharing');
    assert.equal(state.state.members.find(m=>m.id===b.id).instructionCount,1);
    const journey=state.state.members.find(m=>m.id===a.id).journey;
    await page.waitForTimeout(Math.max(0,journey.walkEndsAt-Date.now()+150));
    await page.screenshot({path:'.test-artifacts/team-peer-completion-share.png'});
    state=await wait(page,s=>s.state.teamRuns[0].tasks[2].status==='running');
    assert.ok(state.state.members.find(m=>m.id===b.id).messages.some(m=>m.kind==='team-share'&&m.text.includes('프론트 담당')&&m.text.includes('T1')));
    const events=state.state.teamRuns[0].events;
    assert.ok(events.findIndex(e=>e.kind==='선행 작업 완료 공유')<events.findIndex(e=>e.kind==='업무 배정·지시'&&e.taskId==='T3'));
    fs.writeFileSync(path.join(root,'finish-'+workerB.threadId),'yes');
    state=await wait(page,s=>s.state.teamRuns[0].status==='completed'&&s.state.members.every(m=>!m.teamRunId));
    assert.match(fs.readFileSync(state.state.teamRuns[0].reportPath,'utf8'),/선행 작업 완료 공유/);
    assert.ok(state.state.members.every(m=>!m.workLogs?.length));
    console.log('PASS: source visits successor, delivers completion report and gates successor execution until sharing finishes');
  }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
