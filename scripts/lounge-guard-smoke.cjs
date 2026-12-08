const {_electron:electron}=require('./test-electron.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {LOUNGE_GUARD_SEAT,loungeWalkable}=require('../dist-electron/lounge-choreography');
// Browser mouse events use CSS pixel coordinates; allow their subpixel world conversion.
const near=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)<2.5;
async function snapshotWhen(page,predicate){for(let i=0;i<400;i++){const s=await page.evaluate(()=>window.office.snapshot());if(predicate(s))return s;await page.waitForTimeout(25);}throw Error('guard state timeout');}
(async()=>{
 const root=fs.mkdtempSync(path.join(process.cwd(),'.test-artifacts/lounge-guard-ui-')),data=path.join(root,'data'),project=path.join(root,'project'),stub=path.join(root,'codex-stub');fs.mkdirSync(data);fs.mkdirSync(project);
 fs.writeFileSync(stub,`#!/usr/bin/env node
const fs=require('node:fs'),root=${JSON.stringify(root)};const send=m=>process.stdout.write(JSON.stringify(m)+'\\n');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;fs.appendFileSync(root+'/requests',m.method+'\\n');let result={};if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'isolated@test'}};send({id:m.id,result});});`,{mode:0o755});
 fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({version:1,departments:[],members:[],archives:[],activities:[],officeProject:project,codexPath:stub}));
 const env={...process.env,PIXEL_OFFICE_DATA:data,PIXEL_OFFICE_DESKTOP_IPC:path.join(root,'none.sock')};delete env.ELECTRON_RUN_AS_NODE;
 const launch=()=>electron.launch({executablePath:process.env.OFFICE_TEST_APP,args:process.env.OFFICE_TEST_APP?[]:['.'],env});let app=await launch();
 try{
  let page=await app.firstWindow();await snapshotWhen(page,s=>s.connection.models.length>0);
  const open=()=>page.getByRole('button',{name:'회사 라운지',exact:true}).click();await open();
  let guard=page.locator('.lounge-guard-character'),room=page.getByRole('img',{name:'사무실과 같은 픽셀 디자인의 2.5D 라운지 배치도',exact:true});
  assert.equal(await guard.count(),0);assert.match(await page.locator('.lounge-guard-label').innerText(),/미고용/);
  await page.waitForTimeout(200);await page.screenshot({path:'.test-artifacts/lounge-office-empty.png',fullPage:true});
  await page.locator('.lounge-room-toolbar').getByRole('button',{name:'경비원 고용',exact:true}).click();let dialog=page.getByRole('dialog',{name:'경비원 고용',exact:true});
  await dialog.getByRole('textbox',{name:'캐릭터 검색',exact:true}).fill('드와이트');await dialog.getByRole('button',{name:'Dwight Schrute',exact:true}).click();await dialog.getByRole('button',{name:'고용하기',exact:true}).click();
  let state=await snapshotWhen(page,s=>s.state.loungeGuard?.name==='Dwight Schrute');const guardId=state.state.loungeGuard.id;
  await page.waitForFunction(()=>document.querySelector('.lounge-guard-character')?.getAttribute('data-phase')==='seated');assert.equal(await guard.locator('.seated-person').getAttribute('data-character'),'Dwight Schrute');assert.equal(await guard.locator('.seated-person').getAttribute('data-facing'),'back');assert.equal(await guard.locator('.seated-person').getAttribute('data-frame'),'0');
  assert.equal(state.state.members.length,0);assert.equal(await page.locator('.guard-watering-can,.guard-broom,.guard-water-drop').count(),0);
  await page.waitForTimeout(250);await page.screenshot({path:'.test-artifacts/lounge-office-seated.png',fullPage:true});
  await page.clock.install({time:new Date()});
  const point=()=>guard.evaluate(el=>({x:Number(el.getAttribute('data-x')),y:Number(el.getAttribute('data-y')),phase:el.getAttribute('data-phase')}));
  await page.clock.fastForward(600000);let p=await point();assert.deepEqual(p,{...LOUNGE_GUARD_SEAT,phase:'seated'},'idle guard resumed an automatic routine');
  const click=async destination=>{await room.scrollIntoViewIfNeeded();const screen=await room.evaluate((el,p)=>{const point=el.createSVGPoint();point.x=p.x;point.y=p.y;const transformed=point.matrixTransform(el.getScreenCTM());return {x:transformed.x,y:transformed.y};},destination);await page.mouse.click(screen.x,screen.y);};
  const depth=async()=>{const ds=await page.locator('[data-lounge-object]').evaluateAll(nodes=>nodes.map(el=>Number(el.getAttribute('data-depth'))));assert.deepEqual([...ds].sort((a,b)=>a-b),ds);assert.ok(loungeWalkable(await point()));};
  await click({x:110,y:530});await page.waitForFunction(()=>document.querySelector('.lounge-guard-character').getAttribute('data-phase')==='walking');await page.clock.fastForward(500);p=await point();assert.ok(Math.hypot(p.x-LOUNGE_GUARD_SEAT.x,p.y-LOUNGE_GUARD_SEAT.y)>40);await depth();
  const before=await point();await click({x:900,y:620});const retarget=await point();assert.ok(Math.hypot(before.x-retarget.x,before.y-retarget.y)<30,'retarget teleported the sprite');await page.clock.fastForward(15000);await snapshotWhen(page,s=>near(s.state.loungeGuard.location,{x:900,y:620}));p=await point();assert.ok(near(p,{x:900,y:620}));assert.equal(p.phase,'standing');await depth();
  await page.screenshot({path:'.test-artifacts/lounge-office-moved.png',fullPage:true});
  await click({x:450,y:410});assert.deepEqual(await point(),p);assert.match(await page.locator('.lounge-room-status').innerText(),/빈 라운지 바닥/);await click({x:45,y:400});assert.deepEqual(await point(),p);
  await page.getByRole('button',{name:'데스크로 복귀',exact:true}).click();await page.clock.fastForward(15000);await snapshotWhen(page,s=>s.state.loungeGuard.location.x===LOUNGE_GUARD_SEAT.x&&s.state.loungeGuard.location.y===LOUNGE_GUARD_SEAT.y);assert.equal((await point()).phase,'seated');
  await page.getByRole('button',{name:'경비 캐릭터 변경',exact:true}).click();dialog=page.getByRole('dialog',{name:'경비 캐릭터 변경',exact:true});await dialog.getByRole('button',{name:'여성',exact:true}).click();await dialog.getByRole('textbox',{name:'캐릭터 검색',exact:true}).fill('팸');await dialog.getByRole('button',{name:'Pam Beesly',exact:true}).click();await dialog.getByRole('button',{name:'캐릭터 저장',exact:true}).click();state=await snapshotWhen(page,s=>s.state.loungeGuard.name==='Pam Beesly');assert.equal(state.state.loungeGuard.id,guardId);await page.waitForFunction(()=>document.querySelector('.lounge-guard-character .seated-person')?.getAttribute('data-character')==='Pam Beesly');
  await click({x:600,y:610});await page.clock.fastForward(15000);await snapshotWhen(page,s=>near(s.state.loungeGuard.location,{x:600,y:610}));
  await page.locator('.nav-item').filter({hasText:/^사무실/}).click();await open();await page.clock.fastForward(120000);assert.ok(near(await point(),{x:600,y:610}));assert.equal((await point()).phase,'standing');
  await page.getByRole('button',{name:'통합 메모장',exact:true}).click();await page.getByRole('dialog',{name:'회사 통합 메모',exact:true}).waitFor();await page.getByRole('button',{name:'통합 메모 닫기'}).click();await page.locator('.lounge-wall-board').focus();await page.keyboard.press('Enter');await page.getByRole('region',{name:'완료 업무 게시판',exact:true}).waitFor();
  state=await page.evaluate(()=>window.office.snapshot());assert.equal(state.state.members.length,0);assert.equal(state.state.teamRuns?.length||0,0);assert.equal(state.state.loungeCompletions.length,0);assert.ok(!fs.readFileSync(path.join(root,'requests'),'utf8').includes('turn/start'));
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(760,900));await page.locator('.lounge-room-shell').scrollIntoViewIfNeeded();assert.equal(await page.locator('.company-lounge').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);await page.screenshot({path:'.test-artifacts/lounge-office-narrow.png',fullPage:true});
  await app.close();app=await launch();page=await app.firstWindow();await open();guard=page.locator('.lounge-guard-character');await guard.waitFor();state=await page.evaluate(()=>window.office.snapshot());assert.equal(state.state.loungeGuard.name,'Pam Beesly');assert.ok(near(state.state.loungeGuard.location,{x:600,y:610}));assert.equal(await guard.getAttribute('data-phase'),'standing');
  assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().some(w=>w.isFocused()||w.isVisible())),false);
  console.log('PASS: office furniture/textures/cast, explicit male/female cast hiring, resting seated default with no autonomous work, floor movement/retargeting, blocked floor refusal, desk return, depth order, profile/location persistence, no model teammate/session creation, board/note, narrow layout, hidden test window');
 }finally{await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
