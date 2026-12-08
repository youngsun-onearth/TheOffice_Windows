const { _electron:electron }=require('./test-electron.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
async function wait(page,predicate){for(let i=0;i<900;i++){const s=await page.evaluate(()=>window.office.snapshot());if(predicate(s))return s;await page.waitForTimeout(50);}throw Error('team UI timeout');}
(async()=>{
  const root=fs.mkdtempSync(path.join(process.cwd(),'.test-artifacts/heading-todo-ui-')),data=path.join(root,'data'),project=path.join(root,'project'),stub=path.join(root,'codex-stub');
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
else {const tick=setInterval(()=>{const file=root+'/finish-'+thread;if(fs.existsSync(file)||fs.existsSync(root+'/auto-finish')){if(fs.existsSync(file))fs.unlinkSync(file);clearInterval(tick);pending.delete(thread);complete(thread,id,'담당 업무를 완료하고 관련 테스트를 통과했습니다. 변경 파일과 검증 결과를 팀장에게 보고합니다.');}},40);pending.set(thread,{id,tick});}}
if(m.method==='turn/interrupt'){const p=pending.get(m.params.threadId);if(p){clearInterval(p.tick);pending.delete(m.params.threadId);}setTimeout(()=>complete(m.params.threadId,m.params.turnId,'중지했습니다.','interrupted'),20);}
send({id:m.id,result});});
`,{mode:0o755});
  fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({version:1,departments:[],members:[],archives:[],activities:[],officeProject:project,codexPath:stub}));
  const env={...process.env,PIXEL_OFFICE_DATA:data};delete env.ELECTRON_RUN_AS_NODE;
  const app=await electron.launch({args:['.'],env});
  try{
    const page=await app.firstWindow();page.on('pageerror',e=>console.error('UI ERROR',e.message));await wait(page,s=>s.connection.models.length>0);
    const setup=await page.evaluate(async project=>{
      const d=await window.office.createDepartment('제목 업무 검증',project);
      const manager=await window.office.hire(d.id,'개발 팀장','개발 팀장','test','project','manager');
      const a=await window.office.hire(d.id,'화면 담당','프론트엔드 개발자','test');
      const b=await window.office.hire(d.id,'서버 담당','백엔드 개발자','test');return {d,manager,a,b};
    },project);
    await wait(page,s=>s.state.members.every(m=>!m.journey));
    const example=fs.readFileSync(path.join(process.cwd(),'electron/fixtures/heading-todo-example.md'),'utf8');
    await page.getByRole('button',{name:'To-Do',exact:true}).click();
    const editorDialog=page.getByRole('dialog',{name:'제목 업무 검증 To-Do',exact:true});
    const editor=editorDialog.getByRole('textbox',{name:'To-Do 내용'});
    await editor.fill(example);
    assert.match(await editorDialog.locator('[aria-label="To-Do 업무 단위"]').innerText(),/미완료 업무 5개/);
    await editorDialog.getByRole('button',{name:'저장',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.department-todo [role=status]')?.textContent.includes('저장했습니다'));
    await page.waitForTimeout(250);await page.screenshot({path:'.test-artifacts/heading-todo-editor.png'});
    fs.writeFileSync(path.join(root,'plan'),JSON.stringify({tasks:Array.from({length:5},(_,i)=>({id:'TODO-00'+(i+1),memberId:i%2===0?setup.a.id:setup.b.id,instruction:'원문 목표와 완료 조건을 기준으로 수행하고 검증 보고',dependsOn:[],files:[i%2===0?'ui.ts':'api.ts']}))}));
    await editorDialog.getByRole('button',{name:'팀장에게 전달',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'제목 업무 검증 팀 업무',exact:true});
    await dialog.getByRole('button',{name:'팀 업무 시작',exact:true}).click();
    let state=await wait(page,s=>s.state.teamRuns?.[0]?.tasks.filter(t=>t.status==='running').length===2);
    assert.equal(state.state.teamRuns[0].tasks.length,5);
    assert.deepEqual(state.state.teamRuns[0].tasks[4].dependsOn,['TODO-001','TODO-002','TODO-003','TODO-004']);
    await page.waitForFunction(()=>document.querySelectorAll('.team-task-list article').length===5);
    await page.screenshot({path:'.test-artifacts/heading-todo-five-tasks.png'});
    const assigned=fs.readFileSync(path.join(project,'To-Do.md'),'utf8');assert.match(assigned,/- 담당자: 화면 담당/);assert.match(assigned,/- 담당자: 서버 담당/);
    fs.writeFileSync(path.join(root,'auto-finish'),'yes');
    state=await wait(page,s=>s.state.teamRuns[0].status==='completed'&&s.state.members.every(m=>!m.teamRunId));
    const updated=fs.readFileSync(path.join(project,'To-Do.md'),'utf8');
    assert.equal((updated.match(/- 상태: 완료/g)||[]).length,5);
    assert.equal((updated.match(/- 검증 결과: 팀원 보고:/g)||[]).length,5);
    assert.match(updated,/점프한 상태는 유지하면서 방향과 상관 없이 중력/);
    const report=fs.readFileSync(state.state.teamRuns[0].reportPath,'utf8');assert.match(report,/To-Do 업무별 결과/);assert.match(report,/제스처가 정확하게/);assert.match(report,/팀장 검토:/);
    await dialog.getByText('팀 업무 보고서 보기',{exact:true}).click();
    await dialog.locator('.team-report').scrollIntoViewIfNeeded();
    await page.screenshot({path:'.test-artifacts/heading-todo-team-report.png'});
    await dialog.getByRole('button',{name:'팀 업무 닫기'}).click();
    await page.getByRole('button',{name:'To-Do',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.department-todo textarea')?.value.includes('- 상태: 완료'));
    assert.match(await editorDialog.locator('[aria-label="To-Do 업무 단위"]').innerText(),/미완료 업무 0개/);
    await page.waitForTimeout(250);await page.screenshot({path:'.test-artifacts/heading-todo-filled-results.png'});
    console.log('PASS: supplied document parses as five tasks, explicit dependencies block TODO-005, fields and structured report fill correctly');
  }catch(error){const page=await app.firstWindow();await page.screenshot({path:'.test-artifacts/heading-todo-error.png'});console.error('UI state',await page.locator('body').innerText());throw error;}finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
