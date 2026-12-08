const { _electron:electron }=require('./test-electron.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');

(async()=>{
  const root=fs.mkdtempSync(path.join(process.cwd(),'.test-artifacts/meeting-'));
  const project=path.join(root,'project'),data=path.join(root,'data'),stub=path.join(root,'codex-stub');
  fs.mkdirSync(project);fs.mkdirSync(data);
  fs.writeFileSync(stub,`#!/usr/bin/env node
const fs=require('node:fs'),root=${JSON.stringify(root)};
const send=m=>process.stdout.write(JSON.stringify(m)+'\\n');
let n=0;
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
 const m=JSON.parse(line);if(m.id===undefined)return;
 let result={};
 if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};
 if(m.method==='account/read')result={account:{type:'chatgpt',email:'fixture@local'}};
 if(m.method==='thread/start')result={thread:{id:'mock-thread-'+(++n)}};
 if(m.method==='turn/start'){
   const id='turn-'+m.params.threadId;result={turn:{id}};fs.appendFileSync(root+'/turns',id+'\\n');
   const timer=setInterval(()=>{if(!fs.existsSync(root+'/finish'))return;clearInterval(timer);
     send({method:'turn/completed',params:{threadId:m.params.threadId,turn:{id,status:'completed'}}});},35);
 }
 send({id:m.id,result});
});`,{mode:0o755});
  const now=Date.now(), department=(id,name)=>({id,name,projectPath:project,createdAt:now,color:'#72a18c',owner:{name:'박대표',color:0},note:{text:'',updatedAt:null}});
  const member=(d,i)=>({id:d+i,name:['윤서','지민','서준','민재','하린','도윤','유진','나연','현우','서우','정우','민지','시우'][i],seat:i,role:i===9?'경리':i===8?'팀장':'스튜디오 개발',departmentId:d,position:i===9?'accountant':i===8?'manager':'developer',model:'test',access:'project',generation:1,status:'idle',instructionCount:0,messages:[],createdAt:now});
  const members=[...Array.from({length:13},(_,i)=>member('a',i)),...Array.from({length:7},(_,i)=>member('b',i))];
  fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({version:1,members,departments:[department('a','디자인 스튜디오'),department('b','그래픽 연구실')],archives:[],activities:[],codexPath:stub,officeProject:project,
    loungeGuard:{id:'guard',name:'경비원',appearance:{gender:'male',style:2},location:{x:905,y:270},hiredAt:now}}));
  const env={...process.env,PIXEL_OFFICE_DATA:data,PIXEL_OFFICE_DESKTOP_IPC:path.join(root,'no.sock')};
  const app=await electron.launch({executablePath:process.env.OFFICE_TEST_APP,args:process.env.OFFICE_TEST_APP?[]:['.'],env});
  try{
    const page=await app.firstWindow(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1450,1050));
    const button=name=>page.getByRole('button',{name,exact:true});
    const guest=id=>page.locator('[data-meeting-person="'+id+'"]');
    const desk=id=>page.locator('[data-member-id="'+id+'"]');
    const people=page.locator('[data-meeting-person]');
    const checkStandingSize=async()=>{
      const ratios=await page.locator('[data-meeting-person][data-pose="standing"]').evaluateAll(guests=>guests.map(guest=>{
        const scene=guest.getScreenCTM(),body=guest.querySelector('.cast-person').getScreenCTM();
        return Math.hypot(body.a,body.b)/Math.hypot(scene.a,scene.b);
      }));
      assert.ok(ratios.length&&ratios.every(scale=>Math.abs(scale-1)<.001),'standing participants retain the normal cast scale');
    };

    const dep=name=>page.locator('.department-item').filter({hasText:name}).click();
    const sendWork=id=>page.evaluate(id=>window.office.send(id,'격리된 모의 업무'),id);
    const waitState=async predicate=>{
      for(let i=0;i<200;i++){
        const snap=await page.evaluate(()=>window.office.snapshot());
        if(predicate(snap))return;
        await page.waitForTimeout(40);
      }
      throw Error('모의 사무실 상태 대기 시간 초과');
    };
    await waitState(s=>s.connection.status==='connected');
    await dep('디자인 스튜디오');
    const connection=await page.evaluate(async()=>(await window.office.snapshot()).connection);assert.equal(connection.status,'connected',connection.error);
    await sendWork('a1');
    await page.waitForFunction(()=>document.querySelector('[data-member-id="a1"]')?.getAttribute('data-phase')==='working-seated');
    await button('회의 소집').click();
    await page.waitForFunction(()=>document.querySelectorAll('[data-meeting-person]').length===13 && !document.querySelector('[data-meeting-person][data-pose=walking]') && document.querySelector('[data-pose=reclining]'));
    assert.equal(await guest('b0').count(),0);assert.equal(await guest('a1').count(),0);assert.equal(await guest('meeting-owner').count(),1);
    assert.equal(await desk('a0').count(),0);assert.equal(await desk('a1').count(),1);
    assert.equal(await page.locator('.room-art [data-desk-seat="3"] > g[stroke] > path').count(),0);
    assert.ok(await page.locator('[data-pose="seated"] image[clip-path]').count()>0,'cushion sprites must isolate a single atlas frame');
    await checkStandingSize();
    await page.locator('.refined-scene').screenshot({path:'.test-artifacts/meeting-focus.png'});
    await sendWork('a0');await guest('a0').waitFor({state:'detached'});await desk('a0').waitFor();
    await dep('그래픽 연구실');assert.equal(await people.count(),0);assert.equal(await desk('a9').count(),0);await desk('b0').waitFor();
    await dep('디자인 스튜디오');await guest('meeting-owner').waitFor();
    await button('회의 마침').click();await button('회의 소집').waitFor();
    assert.equal(await people.count(),0);await desk('a9').waitFor();await page.getByTestId('player-sprite').waitFor();
    await button('회사 라운지').click();
    await page.locator('.lounge-room-shell').screenshot({path:'.test-artifacts/meeting-plaza.png'});
    await button('전사 회의 소집').click();
    await page.waitForFunction(()=>document.querySelectorAll('[data-meeting-person] .forum-nameplate').length===19);
    assert.equal(await people.count(),19);assert.equal(await guest('a9').count(),1);
    assert.match(await guest('b0').textContent(),/그래픽 연구실 · 스튜디오 개발/);assert.match(await guest('meeting-owner').textContent(),/박대표/);
    await checkStandingSize();
    assert.equal(await page.locator('[data-lounge-object="table"]').count(),1);
    await page.locator('.lounge-room-shell').screenshot({path:'.test-artifacts/meeting-company.png'});
    await dep('그래픽 연구실');assert.equal(await desk('b0').count(),0);await button('회사 라운지').click();
    await fs.promises.writeFile(path.join(root,'finish'),'1');
    await waitState(s=>s.state.members.every(m=>m.status==='idle'));
    assert.equal(await people.count(),19,'late completions must not join an ongoing meeting');
    await button('회의 마침').click();await button('전사 회의 소집').waitFor();assert.equal(await people.count(),0);
    await button('전사 회의 소집').click();await button('회의 마침').click();await button('전사 회의 소집').waitFor();
    await dep('디자인 스튜디오');await desk('a1').waitFor();assert.equal(await page.locator('[data-member-id]').count(),13);
    await button('회의 소집').click();
    await page.waitForFunction(()=>document.querySelectorAll('[data-meeting-person]').length===14 && document.querySelector('[data-pose=reclining]') && !document.querySelector('[data-meeting-person][data-pose=walking]'));
    await checkStandingSize();
    await page.locator('.refined-scene').screenshot({path:'.test-artifacts/meeting-full-focus.png'});
    await button('회의 마침').click();await button('회의 소집').waitFor();
    assert.equal(fs.readFileSync(path.join(root,'turns'),'utf8').trim().split('\n').length,2);
    assert.deepEqual(errors,[]);
    assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().some(w=>w.isVisible()||w.isFocused())),false);
    console.log('PASS: department and all-hands meetings, original desks, owner/shared attendance, postures and labels, busy-member exclusion and new work, navigation, early and normal return, no meeting turns or test window focus');
  }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
