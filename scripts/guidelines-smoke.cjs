const {_electron:electron}=require('./test-electron.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
async function wait(page,predicate){for(let i=0;i<400;i++){const s=await page.evaluate(()=>window.office.snapshot());if(predicate(s))return s;await page.waitForTimeout(50);}throw Error('guidelines UI state timeout');}
(async()=>{
 const root=fs.mkdtempSync(path.join(process.cwd(),'.test-artifacts/guidelines-ui-')),data=path.join(root,'data'),project=path.join(root,'project-a'),otherProject=path.join(root,'project-b'),stub=path.join(root,'codex-stub');
 for(const dir of [data,project,otherProject])fs.mkdirSync(dir);
 const agents=path.join(project,'AGENTS.md');fs.writeFileSync(agents,'# 프로젝트 A 지침\n\n**공통 약속**을 지켜주세요.\n');
 fs.writeFileSync(stub,`#!/usr/bin/env node
const send=m=>process.stdout.write(JSON.stringify(m)+'\\n');
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'isolated@test'}};send({id:m.id,result});});`,{mode:0o755});
 fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({version:1,departments:[],members:[],archives:[],activities:[],officeProject:project,codexPath:stub}));
 const env={...process.env,PIXEL_OFFICE_DATA:data,PIXEL_OFFICE_DESKTOP_IPC:path.join(root,'unused.sock')};delete env.ELECTRON_RUN_AS_NODE;
 const app=await electron.launch({executablePath:process.env.OFFICE_TEST_APP,args:process.env.OFFICE_TEST_APP?[]:['.'],env});
 try{
  const page=await app.firstWindow();await wait(page,s=>s.connection.models.length>0);
  const setup=await page.evaluate(async ({project,otherProject})=>({a:await window.office.createDepartment('개발 A',project),b:await window.office.createDepartment('개발 B',otherProject),shared:await window.office.createDepartment('같은 프로젝트',project)}),{project,otherProject});
  await page.evaluate(id=>window.office.hire(id,'벽 옆 팀원','개발','test','project','developer',{gender:'male',style:0},undefined,undefined,5),setup.a.id);
  await wait(page,s=>s.state.members.every(m=>!m.journey));
  const select=async name=>{await page.locator('.department-item').filter({hasText:name}).click();};
  const open=async name=>{await page.getByRole('button',{name:name+' 부서 지침 게시판 열기',exact:true}).click();return page.getByRole('dialog',{name:name+' 부서 지침',exact:true});};
  await select('개발 A');await page.waitForTimeout(250);
  const board=page.locator('.department-guidelines-board');assert.equal(await board.isVisible(),true);
  const boardBox=await board.boundingBox();
  for(const name of ['벽 옆 팀원 대화 열기','벽 옆 팀원 휴가 보내기','벽 옆 팀원 해고']){
    const box=await page.getByRole('button',{name,exact:true}).boundingBox();
    assert.ok(box&&boardBox);assert.ok(!(box.x<boardBox.x+boardBox.width&&box.x+box.width>boardBox.x&&box.y<boardBox.y+boardBox.height&&box.y+box.height>boardBox.y),'board overlaps '+name);
  }
  await page.screenshot({path:'.test-artifacts/guidelines-board.png'});
  let dialog=await open('개발 A');await dialog.getByRole('heading',{name:'프로젝트 A 지침',exact:true}).waitFor();
  assert.ok((await dialog.locator('.todo-path').textContent()).includes(agents));
  await page.waitForTimeout(200);await page.screenshot({path:'.test-artifacts/guidelines-reading.png'});
  await dialog.getByRole('button',{name:'수정',exact:true}).click();
  let editor=dialog.getByRole('textbox',{name:'부서 지침 내용',exact:true});
  const changed='# 프로젝트 A 지침\n\n- 저장한 새 규칙\n';await editor.fill(changed);
  await dialog.getByRole('button',{name:'지침 저장',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.department-guidelines [role=status]')?.textContent.includes('저장했습니다'));
  assert.equal(fs.readFileSync(agents,'utf8'),changed);
  await editor.fill('저장하지 않은 수정');fs.writeFileSync(agents,'# 외부에서 바꾼 지침\n\n외부 내용 보존');
  await dialog.getByRole('button',{name:'지침 저장',exact:true}).click();await dialog.getByRole('alert').waitFor();
  assert.match(fs.readFileSync(agents,'utf8'),/외부 내용 보존/);
  page.once('dialog',d=>d.dismiss());await dialog.getByRole('button',{name:'부서 지침 닫기',exact:true}).click();assert.equal(await dialog.isVisible(),true);
  page.once('dialog',d=>d.accept());await dialog.getByRole('button',{name:'새로고침',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.department-guidelines textarea')?.value.includes('외부 내용 보존'));
  await dialog.getByRole('button',{name:'부서 지침 닫기',exact:true}).click();
  await select('개발 B');dialog=await open('개발 B');editor=dialog.getByRole('textbox',{name:'부서 지침 내용',exact:true});
  await page.waitForFunction(()=>document.querySelector('.department-guidelines textarea')?.disabled===false);
  assert.equal(await editor.inputValue(),'');assert.equal(fs.existsSync(path.join(otherProject,'AGENTS.md')),false);
  await editor.fill('# B 전용 규칙');await dialog.getByRole('button',{name:'지침 저장',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.department-guidelines [role=status]')?.textContent.includes('저장했습니다'));
  assert.equal(fs.readFileSync(path.join(otherProject,'AGENTS.md'),'utf8'),'# B 전용 규칙');assert.match(fs.readFileSync(agents,'utf8'),/외부 내용 보존/);
  await dialog.getByRole('button',{name:'부서 지침 닫기',exact:true}).click();
  await select('같은 프로젝트');dialog=await open('같은 프로젝트');await dialog.getByRole('heading',{name:'외부에서 바꾼 지침',exact:true}).waitFor();
  await dialog.getByRole('button',{name:'부서 지침 닫기',exact:true}).click();
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(760,900));await page.waitForTimeout(250);
  await board.focus();await page.keyboard.press('Enter');dialog=page.getByRole('dialog',{name:'같은 프로젝트 부서 지침',exact:true});
  await dialog.getByRole('heading',{name:'외부에서 바꾼 지침',exact:true}).waitFor();
  await page.waitForTimeout(200);await page.screenshot({path:'.test-artifacts/guidelines-narrow.png'});
  console.log('PASS: wall board, Markdown reading/editing, exact AGENTS.md saves, conflict and discard protection, absent-file creation, project isolation/shared path, keyboard and narrow layout');
 }finally{await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
