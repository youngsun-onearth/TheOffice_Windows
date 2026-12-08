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
  const root = fs.mkdtempSync(path.join(process.cwd(), ".test-artifacts/workspace-ui-")),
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
  let app = await electron.launch({ executablePath: process.env.OFFICE_TEST_APP, args: process.env.OFFICE_TEST_APP ? [] : ["."], env });
  try {
    let page=await app.firstWindow();await stateWhen(page,s=>s.connection.models.length>0);
    const setup=await page.evaluate(async project=>{const d=await window.office.createDepartment('창 배치 검증',project),m=await window.office.hire(d.id,'배치 담당','개발','test');await window.office.setChatSize(m.id,{width:540,height:620});return {d,m};},project);
    await stateWhen(page,s=>s.state.members.every(m=>!m.journey));
    await page.getByRole('button',{name:'배치 담당 대화 열기',exact:true}).click();
    const bounds=async kind=>page.locator('.workspace-'+kind).evaluate(el=>({x:parseFloat(el.style.left),y:parseFloat(el.style.top),width:parseFloat(el.style.width),height:parseFloat(el.style.height)}));
    const drag=async(locator,dx,dy)=>{
      await locator.scrollIntoViewIfNeeded();const b=await locator.boundingBox();assert.ok(b);
      await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2+dx,b.y+b.height/2+dy,{steps:12});await page.mouse.up();await page.waitForTimeout(150);
    };
    await page.waitForTimeout(200);const original=await bounds('side');assert.equal(original.width,540);assert.equal(original.height,620);
    await page.getByRole('textbox',{name:'업무 지시',exact:true}).fill('창 이동 중에도 유지할 초안');
    await drag(page.getByRole('button',{name:'업무 대화 창 이동',exact:true}),-100,90);
    assert.equal(await page.getByRole('textbox',{name:'업무 지시',exact:true}).inputValue(),'창 이동 중에도 유지할 초안');
    let state=await stateWhen(page,s=>s.state.workspaceLayout?.side?.y>0);let side=await bounds('side');
    assert.equal(side.x,original.x-100);assert.equal(side.y,original.y+90);assert.deepEqual(state.state.workspaceLayout.side,side);
    await drag(page.locator('.workspace-side .window-resize-se'),70,65);side=await bounds('side');assert.equal(side.width,original.width+70);assert.equal(side.height,original.height+65);
    await drag(page.locator('.workspace-side .window-resize-nw'),-20,-15);side=await bounds('side');assert.equal(side.width,original.width+90);assert.equal(side.height,original.height+80);
    await drag(page.getByRole('button',{name:'사무실 창 이동',exact:true}),25,30);
    await drag(page.locator('.workspace-office .window-resize-se'),-70,-100);
    const office=await bounds('office');assert.equal(office.x,25);assert.equal(office.y,30);
    const fit=await page.locator('.scranton-scroll').evaluate(el=>{const style=getComputedStyle(el),scene=el.querySelector('.office-scene').getBoundingClientRect();return {width:scene.width,expected:Math.min(el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight),el.clientHeight)};});assert.ok(Math.abs(fit.width-fit.expected)<3,JSON.stringify(fit));
    await page.locator('.main-area').evaluate(el=>el.scrollTo(0,0));await page.waitForTimeout(150);
    await page.screenshot({path:'.test-artifacts/workspace-free-layout.png'});
    state=await page.evaluate(()=>window.office.snapshot());const saved=state.state.workspaceLayout;
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(data,'office.json'),'utf8')).workspaceLayout,saved);
    await assert.rejects(page.evaluate(()=>window.office.setWorkspaceLayout({office:{x:NaN,y:0,width:300,height:400}})));
    assert.deepEqual((await page.evaluate(()=>window.office.snapshot())).state.workspaceLayout,saved);
    await app.close();app=await electron.launch({args:['.'],env});page=await app.firstWindow();await stateWhen(page,s=>s.connection.models.length>0);
    await page.getByRole('button',{name:'배치 담당 대화 열기',exact:true}).click();await page.waitForTimeout(200);
    assert.deepEqual(await bounds('office'),saved.office);assert.deepEqual(await bounds('side'),saved.side);
    assert.equal(await page.locator('.workspace-side').evaluate(el=>Number(el.style.zIndex)),5,'reopening chat brings it to the front');
    await page.getByRole('button',{name:'창 세로 배치',exact:true}).click();await stateWhen(page,s=>s.state.workspaceLayout?.side?.y>s.state.workspaceLayout?.office?.height);
    let vertical=await bounds('side'),upper=await bounds('office');assert.equal(vertical.x,upper.x);assert.ok(vertical.y>=upper.y+upper.height);
    await page.getByRole('button',{name:'창 가로 배치',exact:true}).click();await page.waitForTimeout(150);assert.equal((await bounds('side')).y,(await bounds('office')).y);
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(800,1280));
    await page.getByRole('button',{name:'창 배치 초기화',exact:true}).click();await page.waitForTimeout(300);
    vertical=await bounds('side');upper=await bounds('office');assert.ok(vertical.y>=upper.height);assert.equal(vertical.width,upper.width);
    assert.equal(await page.evaluate(()=>innerWidth<innerHeight),true);
    await drag(page.getByRole('button',{name:'업무 대화 창 이동',exact:true}),10,35);
    await page.screenshot({path:'.test-artifacts/workspace-portrait.png'});
    await page.getByRole('button',{name:'대화창 확대',exact:true}).click();await page.waitForTimeout(100);assert.equal((await bounds('side')).x,0);
    await page.getByRole('button',{name:'대화창 기본 크기',exact:true}).click();await page.waitForTimeout(150);assert.ok((await bounds('side')).y>0);
    await page.locator('.room-actions').getByRole('button',{name:'대표실 메모',exact:true}).click();await page.getByRole('textbox',{name:'부서 전용 메모'}).fill('창 이동 중에도 보존되는 메모');
    const beforeNote=await bounds('side');await drag(page.locator('.notes-panel .chat-title > div').first(),10,15);assert.ok((await bounds('side')).y>=beforeNote.y+15);
    assert.equal(await page.getByRole('textbox',{name:'부서 전용 메모'}).inputValue(),'창 이동 중에도 보존되는 메모');
    console.log('PASS: office/chat move and resize in both axes, map refits, layout persists through app restart, invalid saves preserve layout, portrait stacking and notes dragging work');
  } finally {await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
