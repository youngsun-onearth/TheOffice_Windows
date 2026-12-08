const { _electron: electron } = require("./test-electron.cjs"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
async function stateWhen(page, predicate) {
  for (let i = 0; i < 450; i++) {
    const s = await page.evaluate(() => window.office.snapshot());
    if (predicate(s)) return s;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw Error("state timeout");
}
(async () => {
  const root = fs.mkdtempSync(path.join(process.cwd(), ".test-artifacts/todo-ui-")),
    data = path.join(root, "data"),
    project = path.join(root, "project"),
    stub = path.join(root, "codex-stub");
  fs.mkdirSync(data);
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project,'To-Do.md'),'# To-Do\n- [ ] 기존 할 일\n');
  fs.writeFileSync(
    stub,
    `#!/usr/bin/env node
const control=${JSON.stringify(root)};const fs=require('node:fs');const readline=require('node:readline');const send=x=>process.stdout.write(JSON.stringify(x)+'\\n');
readline.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'test@local'}};if(m.method==='account/rateLimits/read')result={};if(m.method==='thread/start')result={thread:{id:'test-thread-'+Math.random().toString(36).slice(2)}};if(m.method==='thread/resume')result={thread:{id:m.params.threadId}};if(m.method==='turn/start'){result={turn:{id:'test-turn'}};let resumed=false;const ticker=setInterval(()=>{if(!resumed&&fs.existsSync(control+'/resume')){resumed=true;send({method:'item/agentMessage/delta',params:{threadId:m.params.threadId,turnId:'test-turn',itemId:'answer',delta:'새로운 진행을 확인했습니다.'}});}if(fs.existsSync(control+'/finish')){fs.unlinkSync(control+'/finish');clearInterval(ticker);send({method:'turn/completed',params:{threadId:m.params.threadId,turn:{id:'test-turn',status:'completed'}}});}},50);}send({id:m.id,result});});
`,
    { mode: 0o755 },
  );
  fs.writeFileSync(
    path.join(data, "office.json"),
    JSON.stringify({
      version: 1,
      departments: ['legacy-a','legacy-b'].map((id,index)=>({id,name:index?'기존 동료 부서':'개발 부서',projectPath:project,color:'#73968a',createdAt:Date.now(),owner:{name:'대표',color:0},note:{text:'',updatedAt:null}})),
      members: [],
      archives: [],
      activities: [],
      codexPath: stub,
    }),
  );
  const env = { ...process.env, PIXEL_OFFICE_DATA: data, PIXEL_OFFICE_DESKTOP_IPC: path.join(root,'unused-desktop.sock') };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: process.env.OFFICE_TEST_APP, args: process.env.OFFICE_TEST_APP ? [] : ["."], env });
  try {
    const page=await app.firstWindow();await stateWhen(page,s=>s.connection.models.length>0);
    const second=project;
    const setup=await page.evaluate(async ({project,second})=>{
      const d=(await window.office.snapshot()).state.departments.find(d=>d.id==='legacy-a');
      const m=await window.office.hire(d.id,'개발 팀장','팀장','test','project','manager');
      const other=await window.office.createDepartment('별도 부서',second);return {d,m,other};
    },{project,second});
    await stateWhen(page,s=>s.state.members.every(m=>!m.journey));
    const firstFile=await page.evaluate(id=>window.office.readDepartmentTodo(id),setup.d.id);
    const oldOther=await page.evaluate(()=>window.office.readDepartmentTodo('legacy-b'));
    assert.equal(oldOther.text,firstFile.text);assert.notEqual(oldOther.path,firstFile.path);
    const otherFile=await page.evaluate(id=>window.office.readDepartmentTodo(id),setup.other.id);
    assert.equal(otherFile.text,'');
    await page.locator('.department-item').filter({hasText:'개발 부서'}).click();
    assert.equal(await page.locator('.manager-todo').isVisible(),true);
    await page.screenshot({path:'.test-artifacts/todo-manager-room.png'});
    await page.getByRole('button',{name:'To-Do',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'개발 부서 To-Do',exact:true});
    const editor=dialog.getByRole('textbox',{name:'To-Do 내용'});
    await page.waitForFunction(()=>document.querySelector('.department-todo textarea')?.value.includes('기존 할 일'));
    const content='# To-Do\n- [x] 기존 할 일\n- [ ] 새로운 업무\n';
    await editor.fill(content);await dialog.getByRole('button',{name:'저장',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.department-todo [role=status]')?.textContent.includes('저장했습니다'));
    assert.equal(fs.readFileSync(firstFile.path,'utf8'),content);
    await editor.fill('편집 중인 내용');fs.writeFileSync(firstFile.path,'외부 수정 내용');
    await dialog.getByRole('button',{name:'저장',exact:true}).click();
    await dialog.getByRole('alert').waitFor();assert.equal(fs.readFileSync(firstFile.path,'utf8'),'외부 수정 내용');
    page.once('dialog',d=>d.accept());await dialog.getByRole('button',{name:'새로고침',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.department-todo textarea')?.value==='외부 수정 내용');
    await editor.fill(content);
    await page.waitForTimeout(250);await page.screenshot({path:'.test-artifacts/department-todo-ui.png'});
    await dialog.getByRole('button',{name:'팀장에게 전달',exact:true}).click();
    const teamDialog=page.getByRole('dialog',{name:'개발 부서 팀 업무',exact:true});
    await teamDialog.waitFor();
    assert.equal(fs.readFileSync(firstFile.path,'utf8'),content);
    await teamDialog.getByRole('button',{name:'팀 업무 닫기',exact:true}).click();
    await page.locator('.department-item').filter({hasText:'별도 부서'}).click();
    await page.getByRole('button',{name:'To-Do',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.department-todo textarea')?.disabled===false);
    assert.equal(await page.getByRole('textbox',{name:'To-Do 내용'}).inputValue(),'');
    assert.equal(await page.getByRole('button',{name:'팀장에게 전달',exact:true}).isDisabled(),true);
    await page.getByRole('textbox',{name:'To-Do 내용'}).fill('- [ ] 다른 부서 업무');
    await page.getByRole('button',{name:'저장',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.department-todo [role=status]')?.textContent.includes('저장했습니다'));
    assert.equal(fs.readFileSync(otherFile.path,'utf8'),'- [ ] 다른 부서 업무');
    assert.equal(fs.readFileSync(firstFile.path,'utf8'),content);
    assert.equal(fs.readFileSync(oldOther.path,'utf8'),oldOther.text);
    assert.equal(fs.readFileSync(path.join(project,'To-Do.md'),'utf8'),'# To-Do\n- [ ] 기존 할 일\n');
    await page.getByRole('button',{name:'To-Do 닫기',exact:true}).click();
    await page.locator('.department-item').filter({hasText:'개발 부서'}).click();
    await page.getByRole('button',{name:'To-Do',exact:true}).click();
    await page.waitForFunction(content=>document.querySelector('.department-todo textarea')?.value===content,content);
    await page.waitForTimeout(200);
    await page.screenshot({path:'.test-artifacts/department-todo-isolated.png'});
    console.log('PASS: same-project department isolation, independent legacy snapshots, empty new list, edits, conflict protection, manager delivery and switching');
  }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
