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
  const root = fs.mkdtempSync(path.join(process.cwd(), ".test-artifacts/queue-ui-")),
    data = path.join(root, "data"),
    project = path.join(root, "project"),
    stub = path.join(root, "codex-stub");
  fs.mkdirSync(data);
  fs.mkdirSync(project);
  fs.writeFileSync(
    stub,
    `#!/usr/bin/env node
const control=${JSON.stringify(root)};const fs=require('node:fs');const readline=require('node:readline');const send=x=>process.stdout.write(JSON.stringify(x)+'\\n');
readline.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'test@local'}};if(m.method==='account/rateLimits/read')result={};if(m.method==='thread/start')result={thread:{id:'test-thread-'+Math.random().toString(36).slice(2)}};if(m.method==='turn/start'){result={turn:{id:'test-turn'}};let resumed=false;const ticker=setInterval(()=>{if(!resumed&&fs.existsSync(control+'/resume')){resumed=true;send({method:'item/agentMessage/delta',params:{threadId:m.params.threadId,turnId:'test-turn',itemId:'answer',delta:'새로운 진행을 확인했습니다.'}});}if(fs.existsSync(control+'/finish')){fs.unlinkSync(control+'/finish');clearInterval(ticker);send({method:'turn/completed',params:{threadId:m.params.threadId,turn:{id:'test-turn',status:'completed'}}});}},50);}send({id:m.id,result});});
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
  const env = { ...process.env, PIXEL_OFFICE_DATA: data };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: process.env.OFFICE_TEST_APP, args: process.env.OFFICE_TEST_APP ? [] : ["."], env });
  try {
    const page=await app.firstWindow();await stateWhen(page,s=>s.connection.models.length>0);
    const m=await page.evaluate(async project=>{const d=await window.office.createDepartment('예약 검증',project);return window.office.hire(d.id,'예약 팀원','개발','test');},project);
    await stateWhen(page,s=>s.state.members[0]&&!s.state.members[0].journey);
    await page.getByRole('button',{name:'예약 팀원 대화 열기',exact:true}).click();
    await page.getByRole('textbox',{name:'업무 지시',exact:true}).fill('첫 작업');
    const button=page.getByRole('button',{name:'업무 지시 보내기',exact:true});
    const b=await button.boundingBox(),a=await button.locator('svg').boundingBox();
    assert.ok(Math.abs(b.x+b.width/2-a.x-a.width/2)<1&&Math.abs(b.y+b.height/2-a.y-a.height/2)<1);
    await button.click();await stateWhen(page,s=>s.state.members[0].status==='working');
    await page.getByRole('textbox',{name:'업무 지시',exact:true}).fill('다음 예약 작업');
    await page.getByRole('button',{name:'다음 업무 예약',exact:true}).click();
    await stateWhen(page,s=>s.state.members[0].queuedMessages?.[0]?.text==='다음 예약 작업');
    await page.locator('.queued-edit').first().click();
    await page.getByRole('textbox',{name:'예약 업무 내용'}).fill('수정한 예약 작업');
    await page.getByRole('button',{name:'저장',exact:true}).click();
    await stateWhen(page,s=>s.state.members[0].queuedMessages?.[0]?.text==='수정한 예약 작업');
    assert.match(await page.locator('.instruction-count').innerText(),/1\/20/);
    assert.equal(await page.getByRole('progressbar',{name:'20회 인수인계까지 업무 지시'}).getAttribute('value'),'1');
    assert.equal(await page.locator('.member-nametag .unread-badge').count(),0);
    const input=page.getByRole('textbox',{name:'업무 지시',exact:true});
    await input.fill('세 번째 예약 작업은 길어도 한 줄로만 표시됩니다.\n다음 줄에 작성한 내용도 한 줄로 표시합니다.');
    await page.getByRole('button',{name:'다음 업무 예약',exact:true}).click();
    await stateWhen(page,s=>s.state.members[0].queuedMessages?.length===2);
    await page.waitForFunction(()=>document.querySelectorAll('.queued-row').length===2);
    assert.equal(await page.locator('.queued-row').count(),2);
    assert.ok(await page.locator('.queued-row').evaluateAll(els=>els.every(el=>el.getBoundingClientRect().height<=29)));
    assert.equal(await page.locator('.chat-settings').getAttribute('open'),null);
    const panel=await page.locator('.resizable-chat').boundingBox();
    const history=await page.locator('.chat-messages').boundingBox();
    assert.ok(panel.width>=440);assert.ok(history.height>=panel.height*0.4,JSON.stringify({panel,history}));
    await page.screenshot({path:'.test-artifacts/chat-compact-queue-ui.png'});
    await page.getByRole('button',{name:'2번 예약 취소',exact:true}).click();
    await stateWhen(page,s=>s.state.members[0].queuedMessages?.length===1);
    await page.waitForTimeout(1100);
    assert.match(await page.locator('.status-bubble.working').innerText(),/업무 중 \(\d+분 \d{2}초\)/);
    await page.screenshot({path:'.test-artifacts/queue-elapsed-ui.png'});
    fs.writeFileSync(path.join(root,'finish'),'done');
    await stateWhen(page,s=>s.state.members[0].messages.filter(m=>m.role==='user').length===2);
    const state=await page.evaluate(()=>window.office.snapshot());
    assert.equal(state.state.members[0].queuedMessages?.length || 0,0);
    assert.equal(state.state.members[0].status,'working');
    fs.writeFileSync(path.join(root,'finish'),'done');
    await stateWhen(page,s=>s.state.members[0].status==='idle');
    console.log('PASS: UI queues and starts the next task, shows elapsed seconds, centers arrow');
  }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
