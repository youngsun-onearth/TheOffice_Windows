const {_electron:electron}=require('./test-electron.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const root=fs.mkdtempSync(path.join(process.cwd(),'.test-artifacts/auto-fit-ui-')),data=path.join(root,'data'),project=path.join(root,'project'),stub=path.join(root,'codex-stub');fs.mkdirSync(data);fs.mkdirSync(project);
 fs.writeFileSync(stub,`#!/usr/bin/env node
const send=m=>process.stdout.write(JSON.stringify(m)+'\\n');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'isolated@test'}};send({id:m.id,result});});`,{mode:0o755});
 const now=Date.now(),lost={office:{x:2100,y:1900,width:2300,height:1700},side:{x:3000,y:2400,width:1600,height:1300}};
 fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({version:1,departments:[{id:'a',name:'창 정리 부서',projectPath:project,color:'#73866b',createdAt:now,todoStorage:'department',owner:{name:'대표',color:0},note:{text:'',updatedAt:null}}],members:[{id:'worker',seat:0,name:'정리 담당',departmentId:'a',position:'developer',role:'개발 담당',color:0,generation:1,model:'test',access:'project',status:'idle',createdAt:now,instructionCount:0,messages:[],hasOnboarded:true,chatSize:{width:700,height:1500}}],archives:[],activities:[],workspaceLayout:lost,officeProject:project,codexPath:stub}));
 const env={...process.env,PIXEL_OFFICE_DATA:data,PIXEL_OFFICE_DESKTOP_IPC:path.join(root,'unused.sock')};delete env.ELECTRON_RUN_AS_NODE;
 const launch=()=>electron.launch({executablePath:process.env.OFFICE_TEST_APP,args:process.env.OFFICE_TEST_APP?[]:['.'],env});let app=await launch();
 try{
  let page=await app.firstWindow();await page.locator('.department-item').filter({hasText:'창 정리 부서'}).click();
  const snapshot=()=>page.evaluate(()=>window.office.snapshot());
  const bounds=()=>page.locator('.workspace-window').evaluateAll(nodes=>Object.fromEntries(nodes.map(el=>[el.classList.contains('workspace-office')?'office':'side',{x:parseFloat(el.style.left),y:parseFloat(el.style.top),width:parseFloat(el.style.width),height:parseFloat(el.style.height)}])));
  const dimensions=()=>page.locator('.content-columns.workspace').evaluate(el=>{const m=el.closest('.main-area'),s=getComputedStyle(m);return {width:el.clientWidth,height:m.clientHeight-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom)-14,scrollX:m.scrollLeft,scrollY:m.scrollTop};});
  const fit=async(keyboard=false)=>{
   const button=page.getByRole('button',{name:'창 자동 정리',exact:true});assert.equal(await button.evaluate(el=>getComputedStyle(el).getPropertyValue('-webkit-app-region')),'no-drag');
   const box=await button.boundingBox();assert.ok(box.x>=0&&box.x+box.width<await page.evaluate(()=>innerWidth));
   if(keyboard){await button.focus();await page.keyboard.press('Enter');}else await button.click();
   await page.waitForFunction(()=>{const a=document.querySelector('.workspace-office');return parseFloat(a.style.left)===0&&parseFloat(a.style.top)===0;});await page.waitForTimeout(150);
   const b=await bounds(),v=await dimensions();assert.equal(v.scrollX,0);assert.equal(v.scrollY,0);
   assert.ok(b.office.x+b.office.width+15<=b.side.x||b.office.y+b.office.height+15<=b.side.y,'windows overlap');
   for(const r of Object.values(b)){assert.ok(r.width>=300&&r.height>=320);assert.ok(r.x+r.width<=v.width+1);}
   if(v.width>=616||v.height>=656)assert.ok(Math.max(b.office.y+b.office.height,b.side.y+b.side.height)<=v.height+1,'feasible windows extend below the viewport');
   const saved=(await snapshot()).state.workspaceLayout;assert.deepEqual(saved,b);
   return b;
  };
  assert.deepEqual(await bounds(),lost);let b=await fit();assert.equal(b.side.y,0);await page.waitForTimeout(200);await page.screenshot({path:'.test-artifacts/auto-fit-landscape.png',fullPage:true});
  await page.getByRole('button',{name:'정리 담당 대화 열기',exact:true}).click();await page.getByRole('textbox',{name:'업무 지시',exact:true}).fill('자동 정리 후에도 보존할 업무 초안');
  // Recover both windows, even when manually saved far outside the viewport.
  await page.evaluate(lost=>window.office.setWorkspaceLayout(lost),lost);await page.waitForFunction(()=>parseFloat(document.querySelector('.workspace-side').style.left)===3000);
  await page.locator('.main-area').evaluate(el=>el.scrollTo(1800,1700));b=await fit(true);assert.equal(b.side.y,0);assert.equal(await page.getByRole('textbox',{name:'업무 지시',exact:true}).inputValue(),'자동 정리 후에도 보존할 업무 초안');
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(800,1280));await page.waitForTimeout(100);b=await fit();assert.equal(b.side.x,0);assert.ok(b.side.y>=b.office.height+16);
  await page.screenshot({path:'.test-artifacts/auto-fit-portrait.png',fullPage:true});
  await page.locator('.room-actions').getByRole('button',{name:'대표실 메모',exact:true}).click();await page.getByRole('textbox',{name:'부서 전용 메모',exact:true}).fill('자동 정리 후에도 보존할 메모');await fit();assert.equal(await page.getByRole('textbox',{name:'부서 전용 메모',exact:true}).inputValue(),'자동 정리 후에도 보존할 메모');
  await page.getByRole('button',{name:'메모 닫기',exact:true}).click();await page.getByRole('button',{name:'정리 담당 대화 열기',exact:true}).click();assert.equal(await page.getByRole('textbox',{name:'업무 지시',exact:true}).inputValue(),'자동 정리 후에도 보존할 업무 초안');
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(640,540));await page.waitForTimeout(100);b=await fit();assert.equal(b.side.x,0);assert.equal(b.office.height,320);assert.equal(b.side.height,320);await page.screenshot({path:'.test-artifacts/auto-fit-small.png',fullPage:true});
  await page.getByRole('textbox',{name:'업무 지시',exact:true}).scrollIntoViewIfNeeded();assert.equal(await page.getByRole('textbox',{name:'업무 지시',exact:true}).inputValue(),'자동 정리 후에도 보존할 업무 초안');assert.ok((await dimensions()).scrollY>0,'small window must retain scroll access to chat');
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1000,740));await page.waitForTimeout(100);b=await fit();assert.equal(b.side.y,0);
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1510,980));await page.waitForTimeout(100);b=await fit();
  // Explicit fits leave subsequent manual resizing available.
  await page.getByRole('button',{name:'대화창 e 크기 조절',exact:true}).focus();await page.keyboard.press('ArrowLeft');await page.waitForTimeout(150);assert.equal((await bounds()).side.width,b.side.width-20);
  const saved=(await snapshot()).state.workspaceLayout;await app.close();app=await launch();page=await app.firstWindow();await page.locator('.department-item').filter({hasText:'창 정리 부서'}).click();assert.deepEqual(await bounds(),saved);
  await page.getByRole('button',{name:'회사 라운지',exact:true}).click();assert.equal(await page.getByRole('button',{name:'창 자동 정리',exact:true}).count(),0);await page.locator('.nav-item').filter({hasText:/^사무실/}).click();assert.deepEqual(await bounds(),saved);await fit();
  const state=await snapshot();assert.equal(state.state.members[0].instructionCount,0);assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().some(w=>w.isVisible()||w.isFocused())),false);
  console.log('PASS: fixed header auto-arrange button, offscreen/oversize/scroll recovery, live viewport landscape/portrait/short layouts, readable minimums and scroll access, keyboard, unsent chat/note preservation, manual resizing, persisted restart, lounge transition, no model turns, hidden test window');
 }finally{await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
