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
  const root = fs.mkdtempSync(path.join(process.cwd(), ".test-artifacts/journal-ui-")),
    data = path.join(root, "data"),
    project = path.join(root, "project"),
    stub = path.join(root, "codex-stub");
  fs.mkdirSync(data);
  fs.mkdirSync(project);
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
      departments: [],
      members: [],
      archives: [],
      activities: [],
      codexPath: stub,
    }),
  );
  const env = { ...process.env, PIXEL_OFFICE_DATA: data, PIXEL_OFFICE_DESKTOP_IPC: path.join(root,"unused.sock") };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: process.env.OFFICE_TEST_APP, args: process.env.OFFICE_TEST_APP ? [] : ["."], env });
  try {
    const page=await app.firstWindow();await stateWhen(page,s=>s.connection.models.length>0);
    const data=await page.evaluate(async project=>{
      const a=await window.office.createDepartment('업무일지 부서',project);
      const m=await window.office.hire(a.id,'기록 담당','개발','test');
      const b=await window.office.createDepartment('다른 부서',project);
      const other=await window.office.hire(b.id,'다른 팀원','개발','test');return {a,m,b,other};
    },project);
    await stateWhen(page,s=>s.state.members.every(m=>!m.journey));
    await page.locator('.department-item').filter({hasText:'업무일지 부서'}).click();
    const fullPrompt='두 번째 요청\n\n# 상세 요청\n'+'줄바꿈과 긴 본문을 그대로 보존합니다. '.repeat(30)+'\n프롬프트 마지막 문장';
    for(const text of ['첫 번째 요청',fullPrompt]){
      await page.evaluate(({id,text})=>window.office.send(id,text),{id:data.m.id,text});
      await stateWhen(page,s=>s.state.members.find(m=>m.id===data.m.id).status==='working');
      fs.writeFileSync(path.join(root,'resume'),'yes');
      await page.waitForTimeout(150);
      fs.writeFileSync(path.join(root,'finish'),'yes');
      await stateWhen(page,s=>s.state.members.find(m=>m.id===data.m.id).status==='idle');
    }
    await page.getByRole('button',{name:'캐비닛 업무일지 열기',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'팀원별 업무일지'});
    await dialog.waitFor();
    assert.equal(await dialog.locator('.journal-entry').count(),2);
    assert.equal(await dialog.getByRole('button',{name:/다른 팀원/}).count(),0);
    assert.match(await dialog.locator('.journal-entry').first().innerText(),/두 번째 요청/);
    assert.match(await dialog.locator('nav').innerText(),/미확인 2건/);
    await dialog.locator('.journal-entry summary').first().click();
    await stateWhen(page,s=>!!s.state.members.find(m=>m.id===data.m.id).workLogs[1].readAt);
    assert.match(await dialog.locator('nav').innerText(),/미확인 1건/);
    assert.match(await dialog.innerText(),/새로운 진행을 확인했습니다/);
    assert.equal(await dialog.locator('.journal-entry').first().locator('pre').textContent(),fullPrompt);
    const snapshot=await page.evaluate(()=>window.office.snapshot());
    assert.equal(snapshot.state.members.find(m=>m.id===data.m.id).workLogs[1].prompt,fullPrompt);
    await page.waitForTimeout(250);
    await page.screenshot({path:'.test-artifacts/journal-cabinet-ui.png'});
    const readAll=dialog.getByRole('button',{name:'전체 확인',exact:true});
    await readAll.click();
    await stateWhen(page,s=>s.state.members.find(m=>m.id===data.m.id).workLogs.every(log=>log.readAt));
    await page.waitForFunction(()=>!document.querySelector('.journal-entries .unread-badge'));
    assert.equal(await readAll.isDisabled(),true);
    assert.equal(await dialog.locator('.journal-entry').count(),2);
    await page.getByRole('button',{name:'업무일지 닫기'}).click();
    await page.locator('.department-item').filter({hasText:'다른 부서'}).click();
    await page.getByRole('button',{name:'캐비닛 업무일지 열기',exact:true}).click();
    assert.equal(await page.locator('.journal-entry').count(),0);
    assert.match(await dialog.innerText(),/아직 업무일지가 없습니다/);
    await page.getByRole('button',{name:'업무일지 닫기'}).click();
    const erin=await page.evaluate(project=>window.office.linkErin('journal-ui-erin-thread',project,[]),project);
    for(const text of ['안녕','현재 업무를 짧게 알려줘']) {
      await page.evaluate(({id,text})=>window.office.send(id,text),{id:erin.id,text});
      await stateWhen(page,s=>s.state.members.find(m=>m.id===erin.id).status==='working');
      fs.writeFileSync(path.join(root,'finish'),'yes');
      await stateWhen(page,s=>s.state.members.find(m=>m.id===erin.id).status==='idle');
    }
    assert.equal(await page.locator('.member-nametag .unread-badge').count(),0);
    await page.getByRole('button',{name:'캐비닛 업무일지 열기',exact:true}).click();
    await dialog.getByRole('button',{name:/Erin Hannon/}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.journal-entry').length===2);
    assert.match(await dialog.locator('nav').innerText(),/미확인 2건/);
    assert.match(await dialog.locator('.journal-entry').first().innerText(),/현재 업무를 짧게 알려줘/);
    await page.waitForTimeout(300);
    await page.screenshot({path:'.test-artifacts/erin-journal-ui.png'});
    await readAll.click();
    await stateWhen(page,s=>s.state.members.find(m=>m.id===erin.id).workLogs.every(log=>log.readAt));
    console.log('PASS: journal summaries, individual and bulk confirmation, selected member scope, department isolation');
  }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
