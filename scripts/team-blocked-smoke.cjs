const { _electron:electron }=require('./test-electron.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
async function wait(page,predicate){for(let i=0;i<900;i++){const s=await page.evaluate(()=>window.office.snapshot());if(predicate(s))return s;await page.waitForTimeout(50);}throw Error('team UI timeout');}
(async()=>{
  const root=fs.mkdtempSync(path.join(process.cwd(),'.test-artifacts/team-blocked-ui-')),data=path.join(root,'data'),project=path.join(root,'project'),stub=path.join(root,'codex-stub');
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
else if(prompt.startsWith('당신은 팀장입니다.'))setTimeout(()=>complete(thread,id,JSON.stringify(prompt.includes('항목: TODO-001 ')?{decision:'blocked',summary:'브라우저 접근 차단으로 시각 검증 불가',blockedReason:'The browser access host is unavailable · 브라우저 복구 후 재개'}:{decision:'completed',summary:'보고한 변경 파일과 테스트 결과를 확인했습니다.'})),100);
else {const tick=setInterval(()=>{const file=root+'/finish-'+thread;if(fs.existsSync(file)){fs.unlinkSync(file);clearInterval(tick);pending.delete(thread);complete(thread,id,'담당 업무를 완료하고 관련 테스트를 통과했습니다. 변경 파일과 검증 결과를 팀장에게 보고합니다.');}},40);pending.set(thread,{id,tick});}}
if(m.method==='turn/interrupt'){const p=pending.get(m.params.threadId);if(p){clearInterval(p.tick);pending.delete(m.params.threadId);}setTimeout(()=>complete(m.params.threadId,m.params.turnId,'중지했습니다.','interrupted'),20);}
send({id:m.id,result});});
`,{mode:0o755});
  fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({version:1,departments:[],members:[],archives:[],activities:[],officeProject:project,codexPath:stub}));
  const env={...process.env,PIXEL_OFFICE_DATA:data};delete env.ELECTRON_RUN_AS_NODE;
  const app=await electron.launch({args:['.'],env});
  try{
    const page=await app.firstWindow();await wait(page,s=>s.connection.models.length>0);
    const setup=await page.evaluate(async project=>{
      const d=await window.office.createDepartment('보류 분리 검증',project);
      const manager=await window.office.hire(d.id,'개발 팀장','개발 팀장','test','project','manager');
      const a=await window.office.hire(d.id,'검증 담당','프론트엔드 개발자','test');
      const b=await window.office.hire(d.id,'독립 작업 담당','백엔드 개발자','test');return {d,manager,a,b};
    },project);
    await wait(page,s=>s.state.members.every(m=>!m.journey));
    fs.writeFileSync(path.join(project,'To-Do.md'),'# TODO-001 — 제스처 시각 검증\n- 상태: 대기\n- 목표: 실제 화면 확인\n# TODO-002 — 독립 헤어 작업\n- 상태: 대기\n# TODO-003 — 제스처 후속 검증\n- 상태: 대기\n- 선행 작업: TODO-001\n# TODO-004 — 다른 독립 검사\n- 상태: 대기\n');
    fs.writeFileSync(path.join(root,'plan'),JSON.stringify({tasks:[
      {id:'TODO-001',memberId:setup.a.id,instruction:'제스처 시각 검증',dependsOn:[],files:['pose.ts']},
      {id:'TODO-002',memberId:setup.b.id,instruction:'독립 헤어 작업',dependsOn:[],files:['hair.ts']},
      {id:'TODO-003',memberId:setup.a.id,instruction:'제스처 후속 검증',dependsOn:['TODO-001'],files:['pose.ts']},
      {id:'TODO-004',memberId:setup.a.id,instruction:'다른 독립 검사',dependsOn:[],files:['tools.ts']},
    ]}));
    await page.getByRole('button',{name:'팀 업무·보고서',exact:true}).first().click();
    const dialog=page.getByRole('dialog',{name:'보류 분리 검증 팀 업무',exact:true});
    await dialog.getByRole('button',{name:'팀 업무 시작',exact:true}).click();
    let state=await wait(page,s=>s.state.teamRuns?.[0]?.tasks.filter(t=>t.status==='running').length===2&&s.state.members.filter(m=>m.position==='developer').every(m=>m.threadId));
    const workerA=state.state.members.find(m=>m.id===setup.a.id),workerB=state.state.members.find(m=>m.id===setup.b.id);
    fs.writeFileSync(path.join(root,'finish-'+workerA.threadId),'yes');
    state=await wait(page,s=>s.state.teamRuns[0].tasks[0].status==='blocked'&&s.state.teamRuns[0].tasks[2].status==='waiting'&&s.state.teamRuns[0].tasks[3].status==='running');
    assert.equal(state.state.teamRuns[0].tasks[0].attempts,1);assert.equal(state.state.teamRuns[0].tasks[1].status,'running');
    await page.waitForTimeout(250);await page.screenshot({path:'.test-artifacts/team-blocked-independent-running.png'});
    assert.match(fs.readFileSync(path.join(project,'To-Do.md'),'utf8'),/- 보류 사유: The browser access host/);
    fs.writeFileSync(path.join(root,'finish-'+workerA.threadId),'yes');fs.writeFileSync(path.join(root,'finish-'+workerB.threadId),'yes');
    state=await wait(page,s=>s.state.teamRuns[0].status==='partial'&&s.state.members.every(m=>!m.teamRunId));
    assert.deepEqual(state.state.teamRuns[0].tasks.map(t=>t.status),['blocked','completed','waiting','completed']);
    assert.equal(state.state.teamRuns[0].tasks[2].attempts,0);
    assert.match(fs.readFileSync(state.state.teamRuns[0].reportPath,'utf8'),/검증·환경 보류/);
    await page.waitForFunction(()=>document.querySelector('.team-run h3')?.textContent.includes('미완료 있음'));
    await page.screenshot({path:'.test-artifacts/team-blocked-partial-results.png'});
    console.log('PASS: blocked review holds descendants, independent tasks continue, no stale retry and partial results show reasons');
  }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
