const {_electron:electron}=require('./test-electron.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const root=fs.mkdtempSync(path.join(process.cwd(),'.test-artifacts/team-journal-ui-')),data=path.join(root,'data'),project=path.join(root,'project'),stub=path.join(root,'codex-stub');
 for(const dir of [data,project])fs.mkdirSync(dir);
 fs.writeFileSync(stub,`#!/usr/bin/env node
const send=m=>process.stdout.write(JSON.stringify(m)+'\\n');
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'isolated@test'}};send({id:m.id,result});});`,{mode:0o755});
 const now=Date.now(),full='화면과 서버 개선 요청\n\n'+'사용자가 작성한 긴 팀 업무 원문입니다. '.repeat(30)+'\n마지막 원문 문장';
 const department=(id,name)=>({id,name,projectPath:project,color:'#73866b',createdAt:now,todoStorage:'department',owner:{name:'대표',color:0},note:{text:'',updatedAt:null}});
 const run=(id,departmentId,request,status,startedAt)=>({id,departmentId,request,status,startedAt,finishedAt:startedAt+1000,managerId:'retired-manager',managerName:'이전 팀장',orchestration:'manager',members:[{id:'retired-worker',name:'이전 담당자',role:'개발'}],todoText:'# 당시 목록\n- [ ] 화면 개선',todoPath:path.join(project,'docs/office/departments',departmentId,'To-Do.md'),reportPath:path.join(project,'docs/office','team-'+id+'.md'),tasks:[],managerReport:'## 보관된 결과\n\n'+id+' 보고서 내용',events:[{at:startedAt,kind:'완료 보고',memberId:'retired-worker',text:'전달된 작업 결과 '+id}]});
 fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({version:1,departments:[department('a','개발 A'),department('b','개발 B')],members:[],archives:[],activities:[],officeProject:project,codexPath:stub,teamRuns:[run('old','a','과거 완료 업무','completed',now-10000),run('latest','a',full,'stopped',now-5000),run('foreign','b','다른 부서 전용 지시','completed',now-2000)]}));
 const env={...process.env,PIXEL_OFFICE_DATA:data,PIXEL_OFFICE_DESKTOP_IPC:path.join(root,'unused.sock')};delete env.ELECTRON_RUN_AS_NODE;
 const launch=()=>electron.launch({executablePath:process.env.OFFICE_TEST_APP,args:process.env.OFFICE_TEST_APP?[]:['.'],env});
 let app=await launch();
 try{
  let page=await app.firstWindow();
  const select=async name=>page.locator('.department-item').filter({hasText:name}).click();
  const open=async name=>{await page.getByRole('button',{name:'팀장실 팀 업무일지 열기',exact:true}).click();return page.getByRole('dialog',{name:name+' 팀 업무일지',exact:true});};
  await select('개발 A');await page.waitForTimeout(250);await page.screenshot({path:'.test-artifacts/team-journal-cabinet.png'});
  let dialog=await open('개발 A');
  assert.equal(await dialog.locator('nav button').count(),2);assert.equal(await dialog.locator('nav button').first().getAttribute('aria-pressed'),'true');
  assert.match(await dialog.innerText(),/이전 팀장/);assert.match(await dialog.innerText(),/latest 보고서 내용/);assert.match(await dialog.innerText(),/전달된 작업 결과 latest/);assert.doesNotMatch(await dialog.innerText(),/foreign|다른 부서 전용 지시/);
  await dialog.locator('details summary').first().click();assert.equal(await dialog.locator('details').first().locator('pre').textContent(),full);
  await dialog.getByText('시작 당시 To-Do 원문',{exact:true}).click();assert.equal(await dialog.locator('details').nth(1).locator('pre').textContent(),'# 당시 목록\n- [ ] 화면 개선');
  await page.waitForTimeout(250);await page.screenshot({path:'.test-artifacts/team-journal-reading.png'});
  await dialog.getByRole('button',{name:/과거 완료 업무/}).click();assert.match(await dialog.innerText(),/old 보고서 내용/);assert.match(await dialog.innerText(),/保管|보관된 팀 업무 기록/);
  await page.keyboard.press('Escape');await select('개발 B');dialog=await open('개발 B');assert.equal(await dialog.locator('nav button').count(),1);assert.match(await dialog.innerText(),/foreign 보고서 내용/);assert.doesNotMatch(await dialog.innerText(),/latest|old 보고서/);
  await page.keyboard.press('Escape');await select('개발 A');
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(760,900));await page.waitForTimeout(250);
  await page.getByRole('button',{name:'팀장실 팀 업무일지 열기',exact:true}).focus();await page.keyboard.press('Enter');dialog=page.getByRole('dialog',{name:'개발 A 팀 업무일지',exact:true});await dialog.waitFor();
  const fits=await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1);assert.equal(fits,true,'archive overflows narrow window');await page.waitForTimeout(250);await page.screenshot({path:'.test-artifacts/team-journal-narrow.png'});
  await app.close();app=await launch();page=await app.firstWindow();await select('개발 A');dialog=await open('개발 A');assert.equal(await dialog.locator('nav button').count(),2);assert.match(await dialog.innerText(),/latest 보고서 내용/);
  console.log('PASS: manager cabinet, full team prompt and To-Do snapshot, report and events, newest first, same-project department isolation, previous manager history, keyboard/narrow layout, restart persistence');
 }finally{await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
