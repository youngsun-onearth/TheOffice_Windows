const {_electron:electron}=require('./test-electron.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const root=fs.mkdtempSync(path.join(process.cwd(),'.test-artifacts/desk-block-ui-')),data=path.join(root,'data'),project=path.join(root,'project'),stub=path.join(root,'codex-stub');fs.mkdirSync(data);fs.mkdirSync(project);
 fs.writeFileSync(stub,`#!/usr/bin/env node
const send=m=>process.stdout.write(JSON.stringify(m)+'\\n');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'isolated@test'}};send({id:m.id,result});});`,{mode:0o755});
 const now=Date.now(),dept=(id,name)=>({id,name,projectPath:project,color:'#73866b',createdAt:now,todoStorage:'department',owner:{name:'대표',color:0},note:{text:'',updatedAt:null}});
 const members=Array.from({length:13},(_,seat)=>({id:'worker-'+seat,seat,name:'팀원 '+seat,departmentId:'a',position:seat===8?'manager':seat===9?'accountant':'developer',role:'개발 담당',color:0,generation:1,model:'test',access:'project',status:'idle',createdAt:now,instructionCount:0,messages:[],hasOnboarded:true}));
 fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({version:1,departments:[{...dept('a','개발 A'),deskBlockNames:{'central-west':'기존에 저장한 팀'}},dept('b','개발 B')],members,archives:[],activities:[],officeProject:project,codexPath:stub}));
 const env={...process.env,PIXEL_OFFICE_DATA:data,PIXEL_OFFICE_DESKTOP_IPC:path.join(root,'unused.sock')};delete env.ELECTRON_RUN_AS_NODE;
 const launch=()=>electron.launch({executablePath:process.env.OFFICE_TEST_APP,args:process.env.OFFICE_TEST_APP?[]:['.'],env});let app=await launch();
 try{
  let page=await app.firstWindow();await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1510,1100));
  const select=name=>page.locator('.department-item').filter({hasText:name}).click();await select('개발 A');await page.waitForTimeout(4500);
  const ids=['central-west','central-east','south-west','south-center'],labels=['왼쪽 중앙 팀','오른쪽 중앙 팀','왼쪽 아래 팀','중앙 아래 팀'];
  const plate=id=>page.locator(`[data-desk-block="${id}"]`),dialog=()=>page.getByRole('dialog',{name:/팀 이름 설정$/});
  assert.equal(await page.locator('.desk-block-nameplate.unnamed').count(),3);assert.equal(await plate('central-west').locator('span').innerText(),'기존에 저장한 팀');
  assert.equal(await page.getByRole('button',{name:'동 이름 설정',exact:true}).count(),0);
  const floorStyle=await plate('central-west').evaluate(el=>{const s=getComputedStyle(el),original=getComputedStyle(document.querySelector('.map-label>text'));return {background:s.backgroundColor,border:s.borderWidth,shadow:s.boxShadow,color:s.color,floorColor:original.fill,number:el.querySelectorAll('i').length};});
  assert.equal(floorStyle.background,'rgba(0, 0, 0, 0)');assert.equal(floorStyle.border,'0px');assert.equal(floorStyle.shadow,'none');assert.equal(floorStyle.color,floorStyle.floorColor);assert.equal(floorStyle.number,0);
  const floor=await page.locator('.room-art').textContent();assert.doesNotMatch(floor,/THE BULLPEN|SALES & DEVELOPMENT|ACCOUNTING|ANGELA · KEVIN · OSCAR|ANNEX|MEREDITH · CREED/);for(const name of ['팀장실','대표실','포커스 룸','리셉션 · 경리'])assert.ok(floor.includes(name),name);
  await plate('central-east').click();await dialog().waitFor();assert.equal(await dialog().getByRole('textbox',{name:'오른쪽 중앙 팀 이름',exact:true}).evaluate(el=>el===document.activeElement),true);
  const names=['프론트엔드','백엔드 & API','콘텐츠 제작','가나다라마바사아자차카타파하가나다라마바'];assert.equal(names[3].length,20);
  for(let i=0;i<4;i++)await dialog().getByRole('textbox',{name:labels[i]+' 이름',exact:true}).fill(names[i]);
  await dialog().getByRole('button',{name:'팀 이름 저장',exact:true}).click();await dialog().waitFor({state:'detached'});
  for(let i=0;i<4;i++)assert.equal(await plate(ids[i]).locator('span').innerText(),names[i]);
  const geometry=async()=>{
   const issues=await page.locator('.desk-block-nameplate').evaluateAll(nodes=>{
    const objects=[...document.querySelectorAll('.person-hitbox,.member-nametag,.status-bubble,.empty-seat,.journal-cabinet,.department-guidelines-board,.executive-memo,.manager-team-cabinet')].filter(el=>el.getBoundingClientRect().width);
    const result=[];for(const el of nodes){const a=el.getBoundingClientRect(),s=el.querySelector('span');if(s.scrollHeight>s.clientHeight+1||s.scrollWidth>s.clientWidth+1)result.push(el.dataset.deskBlock+': clipped text');
     const scene=el.closest('.refined-scene'),compactFloor=scene&&scene.clientWidth<480;
     if(!compactFloor)for(const obj of objects){const b=obj.getBoundingClientRect(),clip=obj.closest('.scranton-scroll')?.getBoundingClientRect();const left=Math.max(b.left,clip?.left??-Infinity),right=Math.min(b.right,clip?.right??Infinity),top=Math.max(b.top,clip?.top??-Infinity),bottom=Math.min(b.bottom,clip?.bottom??Infinity);if(Math.min(a.right,right)-Math.max(a.left,left)>1&&Math.min(a.bottom,bottom)-Math.max(a.top,top)>1)result.push(el.dataset.deskBlock+': overlaps '+obj.className);}
     const cx=a.x+a.width/2,cy=a.y+a.height/2,clip=el.closest('.scranton-scroll')?.getBoundingClientRect();if(cx>0&&cy>0&&cx<innerWidth&&cy<innerHeight&&(!clip||(cx>clip.left&&cx<clip.right&&cy>clip.top&&cy<clip.bottom))&&!el.contains(document.elementFromPoint(cx,cy)))result.push(el.dataset.deskBlock+': covered');
    }return result;
   });assert.deepEqual(issues,[]);
  };
  await geometry();await page.screenshot({path:'.test-artifacts/desk-blocks-named.png',fullPage:true});
  await select('개발 B');assert.equal(await page.locator('.desk-block-nameplate.unnamed').count(),4);await geometry();
  await page.getByRole('button',{name:'팀 이름 설정',exact:true}).click();await dialog().getByRole('textbox',{name:'왼쪽 중앙 팀 이름',exact:true}).fill('<다른 부서>');await page.keyboard.press('Enter');await dialog().waitFor({state:'detached'});assert.match(await plate('central-west').innerText(),/<다른 부서>/);
  await select('개발 A');assert.match(await plate('central-west').innerText(),/프론트엔드/);
  await plate('central-east').click();await dialog().getByRole('textbox',{name:'오른쪽 중앙 팀 이름',exact:true}).fill('충돌하는 편집');
  await page.evaluate(async()=>{const s=await window.office.snapshot(),d=s.state.departments.find(d=>d.id==='a');await window.office.setDeskBlockNames(d.id,{...d.deskBlockNames,'central-east':'외부 저장'},d.deskBlockNames);});
  await dialog().getByRole('button',{name:'팀 이름 저장',exact:true}).click();await dialog().getByRole('alert').waitFor();assert.match(await dialog().getByRole('alert').innerText(),/변경되었습니다/);
  page.once('dialog',d=>d.accept());await dialog().getByRole('button',{name:'새로고침',exact:true}).click();assert.equal(await dialog().getByRole('textbox',{name:'오른쪽 중앙 팀 이름',exact:true}).inputValue(),'외부 저장');await page.keyboard.press('Escape');
  await plate('central-west').click();await dialog().getByRole('textbox',{name:'왼쪽 중앙 팀 이름',exact:true}).fill('미저장');page.once('dialog',d=>d.dismiss());await page.keyboard.press('Escape');await dialog().waitFor();page.once('dialog',d=>d.accept());await page.keyboard.press('Escape');await dialog().waitFor({state:'detached'});assert.match(await plate('central-west').innerText(),/프론트엔드/);
  await plate('central-west').click();await dialog().getByRole('textbox',{name:'왼쪽 중앙 팀 이름',exact:true}).fill('');await dialog().getByRole('button',{name:'팀 이름 저장',exact:true}).click();await dialog().waitFor({state:'detached'});assert.equal(await plate('central-west').locator('span').innerText(),'팀 이름 입력');
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(760,900));await page.waitForTimeout(300);await page.screenshot({path:'.test-artifacts/desk-blocks-narrow.png',fullPage:true});await geometry();assert.equal(await page.locator('.desk-block-legend').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  await plate('south-center').focus();await page.keyboard.press('Enter');await dialog().waitFor();assert.equal(await dialog().evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);await page.waitForTimeout(300);await page.screenshot({path:'.test-artifacts/desk-blocks-editor.png',fullPage:true});await page.keyboard.press('Escape');
  for(let i=0;i<10;i++){const plus=page.getByRole('button',{name:'확대',exact:true});if(await plus.isDisabled())break;await plus.click();}assert.match(await page.locator('.zoom-control').innerText(),/200%/);await geometry();
  await app.close();app=await launch();page=await app.firstWindow();await select('개발 A');assert.equal(await plate('central-west').locator('span').innerText(),'팀 이름 입력');assert.equal(await plate('south-center').locator('span').innerText(),names[3]);await select('개발 B');assert.equal(await plate('central-west').locator('span').innerText(),'<다른 부서>');
  const idea=page.getByRole('button',{name:'신사업 본부 아이디어 캐비닛 열기',exact:true});
  assert.equal(await idea.count(),0);
  await page.evaluate(project=>window.office.updateDepartment('a','신사업 본부',project),project);
  await select('신사업 본부');
  const cabinetGeometry=async()=>{
   const issues=await idea.evaluate(button=>{
    const scene=button.closest('.refined-scene'),journal=scene.querySelector('.journal-cabinet');
    const ideaBox=button.getBoundingClientRect(),journalBox=journal.getBoundingClientRect();
    const title=button.querySelector('span').getBoundingClientRect();
    const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5;
    const issues=[], sceneBox=scene.getBoundingClientRect();
    const location=rect=>[rect.left-sceneBox.left,rect.top-sceneBox.top,rect.width,rect.height].map(value=>Math.round(value*10)/10);
    if(Math.abs(ideaBox.left-journalBox.left)>.5||Math.abs(ideaBox.width-journalBox.width)>.5)issues.push(['cabinet column alignment',location(journalBox)]);
    if(Math.min(ideaBox.top,title.top)<=Math.max(journalBox.bottom,journal.querySelector('span').getBoundingClientRect().bottom))issues.push('cabinet vertical separation');
    const selector='.department-guidelines-board,.person-hitbox,.member-nametag,.status-bubble,.empty-seat,.vacation-float,.dismiss-float,.executive-memo,.desk-block-nameplate,.focus-meeting-control';
    for(const target of scene.querySelectorAll(selector)){
     const bounds=target.getBoundingClientRect();
     if(overlap(ideaBox,bounds)||overlap(title,bounds))issues.push([target.className,target.getAttribute('aria-label'),location(bounds)]);
    }
    return {issues,scene:location(sceneBox),idea:location(ideaBox),title:location(title)};
   });
   assert.deepEqual(issues.issues,[],JSON.stringify(issues));
   await idea.click({trial:true});
  };
  const resize=(width,height)=>app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0].setSize(...size),[width,height]);
  await resize(1510,1100);await cabinetGeometry();
  await page.locator('.refined-scene').screenshot({path:'.test-artifacts/idea-cabinet-alignment.png'});
  await resize(760,900);await cabinetGeometry();
  const increase=page.getByRole('button',{name:'확대',exact:true});
  for(let i=0;i<10;i++)await increase.click();
  await cabinetGeometry();
  await page.getByRole('button',{name:'사무실 전체 보기',exact:true}).click();
  await resize(640,540);
  const decrease=page.getByRole('button',{name:'축소',exact:true});await decrease.click();await decrease.click();
  await cabinetGeometry();
  await idea.press('Enter');
  await page.getByRole('dialog',{name:'신사업 본부 · 아이디어 캐비닛',exact:true}).waitFor();
  await page.getByRole('button',{name:'신사업 본부 · 아이디어 캐비닛 닫기',exact:true}).click();
  const state=await page.evaluate(()=>window.office.snapshot());assert.ok(state.state.members.every(m=>m.instructionCount===0));assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().some(w=>w.isVisible()||w.isFocused())),false);
  console.log('PASS: editable floor names, furniture separation, idea cabinet aligned below the journal and clickable at 80–200% zoom, department isolation/conflict/restart, no model turns, hidden test window');
 }finally{await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
