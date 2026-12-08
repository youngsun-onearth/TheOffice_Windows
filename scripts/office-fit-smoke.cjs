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
  const root = fs.mkdtempSync(path.join(process.cwd(), ".test-artifacts/office-fit-")),
    data = path.join(root, "data"),
    project = path.join(root, "project"),
    stub = path.join(root, "codex-stub");
  fs.mkdirSync(data);
  fs.mkdirSync(project);
  fs.writeFileSync(
    stub,
    `#!/usr/bin/env node
const control=${JSON.stringify(root)};const fs=require('node:fs');const readline=require('node:readline');const send=x=>process.stdout.write(JSON.stringify(x)+'\\n');
readline.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'test@local'}};if(m.method==='account/rateLimits/read')result={};if(m.method==='thread/start')result={thread:{id:'test-thread-'+Math.random().toString(36).slice(2)}};if(m.method==='turn/start'){result={turn:{id:'test-turn'}};let resumed=false;const ticker=setInterval(()=>{if(!resumed&&fs.existsSync(control+'/resume')){resumed=true;send({method:'item/agentMessage/delta',params:{threadId:'test-thread',turnId:'test-turn',itemId:'answer',delta:'새로운 진행을 확인했습니다.'}});}if(fs.existsSync(control+'/finish')){clearInterval(ticker);send({method:'turn/completed',params:{threadId:'test-thread',turn:{id:'test-turn',status:'completed'}}});}},50);}send({id:m.id,result});});
`,
    { mode: 0o755 },
  );
  fs.writeFileSync(
    path.join(data, "office.json"),
    JSON.stringify({
      version: 1,
      departments: [],
      members: [],
      archives: [],
      activities: [],
      codexPath: stub,
    }),
  );
  const env = { ...process.env, PIXEL_OFFICE_DATA: data, PIXEL_OFFICE_DESKTOP_IPC:path.join(root,"unused-desktop.sock") };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: process.env.OFFICE_TEST_APP, args: process.env.OFFICE_TEST_APP ? [] : ["."], env });
  try {
    const page=await app.firstWindow();
    await stateWhen(page,s=>s.connection.models.length>0);
    const d=await page.evaluate(project=>window.office.createDepartment('이름 변경 전',project),project);
    const member=await page.evaluate(id=>window.office.hire(id,'검증 팀원','개발','test'),d.id);
    const measure=()=>page.locator('.scranton-scroll').evaluate(el=>{
      const scene=el.querySelector('.office-scene'),box=scene.getBoundingClientRect(),viewport=el.getBoundingClientRect(),style=getComputedStyle(el);
      const width=el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
      const height=el.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom);
      return {scene:{x:box.x,y:box.y,width:box.width,height:box.height},viewport:{x:viewport.x,y:viewport.y,width:viewport.width,height:viewport.height},expected:Math.min(width,height),clientWidth:el.clientWidth,clientHeight:el.clientHeight,scrollWidth:el.scrollWidth,scrollHeight:el.scrollHeight,scrollLeft:el.scrollLeft,scrollTop:el.scrollTop,windowHeight:innerHeight};
    });
    const assertFit=async()=>{
      await page.waitForTimeout(150);
      const m=await measure();
      assert.ok(Math.abs(m.scene.width-m.expected)<=2,JSON.stringify(m));
      assert.ok(Math.abs(m.scene.width-m.scene.height)<=1,JSON.stringify(m));
      assert.ok(m.scrollWidth<=m.clientWidth+1&&m.scrollHeight<=m.clientHeight+1,JSON.stringify(m));
      assert.ok(m.viewport.y+m.viewport.height<m.windowHeight,JSON.stringify(m));
      return m;
    };
    const sizes=[];
    for(const size of [[1510,980],[1120,760],[1510,1200],[1920,980]]){
      await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(...size),size);
      await page.waitForTimeout(250);
      const fit=await assertFit();sizes.push(fit.scene.width);
    }
    assert.ok(sizes[1]<sizes[0]&&sizes[2]>sizes[0],JSON.stringify(sizes));
    const base=(await measure()).scene.width;
    for(let i=0;i<10;i++)await page.getByRole('button',{name:'확대',exact:true}).click();
    assert.equal(await page.locator('.zoom-control > span').innerText(),'200%');
    assert.equal(await page.getByRole('button',{name:'확대',exact:true}).isDisabled(),true);
    const enlarged=await measure();assert.ok(Math.abs(enlarged.scene.width/base-2)<0.02,JSON.stringify({base,enlarged}));
    assert.ok(enlarged.scrollWidth>enlarged.clientWidth||enlarged.scrollHeight>enlarged.clientHeight);
    await page.locator('.scranton-scroll').evaluate(el=>{el.scrollLeft=el.scrollWidth;el.scrollTop=el.scrollHeight;});
    const scrolled=await measure();assert.ok(scrolled.scrollLeft>0||scrolled.scrollTop>0);
    await page.screenshot({path:'.test-artifacts/office-zoom-200.png'});
    await page.getByRole('button',{name:'사무실 전체 보기',exact:true}).click();
    assert.equal(await page.locator('.zoom-control > span').innerText(),'100%');await assertFit();
    for(let i=0;i<2;i++)await page.getByRole('button',{name:'축소',exact:true}).click();
    assert.equal(await page.locator('.zoom-control > span').innerText(),'80%');assert.equal(await page.getByRole('button',{name:'축소',exact:true}).isDisabled(),true);
    await page.getByRole('button',{name:'사무실 전체 보기',exact:true}).click();
    const other=await page.evaluate(project=>window.office.createDepartment('다른 크기 검증',project),project);
    for(let i=0;i<3;i++)await page.getByRole('button',{name:'확대',exact:true}).click();
    await page.locator('.department-item').filter({hasText:'이름 변경 전'}).click();
    assert.equal(await page.locator('.zoom-control > span').innerText(),'100%');await assertFit();
    await page.getByRole('button',{name:'검증 팀원 대화 열기',exact:true}).click();await assertFit();
    await page.getByRole('button',{name:'대화 닫기',exact:true}).click();await assertFit();
    await page.getByRole('button',{name:'부서 설정',exact:true}).click();
    await page.getByRole('textbox',{name:'부서 이름',exact:true}).fill('이름 변경 완료');
    await page.getByRole('button',{name:'저장',exact:true}).click();
    await stateWhen(page,s=>s.state.departments[0].name==='이름 변경 완료');
    const state=(await page.evaluate(()=>window.office.snapshot())).state;
    assert.equal(state.departments[0].id,d.id);
    assert.equal(state.departments[0].projectPath,d.projectPath);
    assert.equal(state.members[0].id,member.id);
    const nextProject=path.join(root,'새 프로젝트');
    fs.mkdirSync(nextProject);
    await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});},nextProject);
    await page.getByRole('button',{name:'부서 설정',exact:true}).click();
    const settings=page.getByRole('dialog',{name:'부서 설정',exact:true});
    await settings.getByRole('button',{name:'프로젝트 폴더 선택',exact:true}).click();
    await settings.getByText(nextProject,{exact:true}).waitFor();
    await settings.screenshot({path:'.test-artifacts/office-project-switch.png',animations:'disabled'});
    await settings.getByRole('button',{name:'저장',exact:true}).click();
    const moved=await stateWhen(page,s=>s.state.departments[0].projectPath===fs.realpathSync(nextProject));
    assert.equal(moved.state.members[0].id,member.id);
    assert.equal(moved.state.departments[1].projectPath,other.projectPath);
    await page.getByRole('button',{name:'부서 설정',exact:true}).click();
    await settings.getByText(fs.realpathSync(nextProject),{exact:true}).waitFor();
    await settings.getByRole('button',{name:'취소',exact:true}).click();
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1510,980));await assertFit();
    await page.screenshot({path:'.test-artifacts/office-fit-rename.png'});
    console.log('PASS: office resize and zoom, department rename, and changing a staffed department project through preferences');
  }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
