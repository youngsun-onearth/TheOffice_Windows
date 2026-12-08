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
  const root = fs.mkdtempSync(path.join(process.cwd(), ".test-artifacts/desk-work-")),
    data = path.join(root, "data"),
    project = path.join(root, "project"),
    stub = path.join(root, "codex-stub");
  fs.mkdirSync(data);
  fs.mkdirSync(project);
  fs.writeFileSync(
    stub,
    `#!/usr/bin/env node
const control=${JSON.stringify(root)};const fs=require('node:fs');const readline=require('node:readline');const send=x=>process.stdout.write(JSON.stringify(x)+'\\n');
readline.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'test@local'}};if(m.method==='account/rateLimits/read')result={};if(m.method==='thread/start')result={thread:{id:'test-thread-'+Math.random().toString(36).slice(2)}};if(m.method==='turn/start'&&m.params.input[0].text.startsWith('당신은 새로 입사한 팀원')){send({id:m.id,result:{turn:{id:'onboarding'}}});setTimeout(()=>send({method:'turn/completed',params:{threadId:m.params.threadId,turn:{id:'onboarding',status:'completed'}}}),20);return;}if(m.method==='turn/start'){result={turn:{id:'test-turn'}};let resumed=false;const ticker=setInterval(()=>{if(!resumed&&fs.existsSync(control+'/resume')){resumed=true;send({method:'item/agentMessage/delta',params:{threadId:m.params.threadId,turnId:'test-turn',itemId:'answer',delta:'새로운 진행을 확인했습니다.'}});}if(fs.existsSync(control+'/finish')){clearInterval(ticker);send({method:'turn/completed',params:{threadId:m.params.threadId,turn:{id:'test-turn',status:'completed'}}});}},50);}send({id:m.id,result});});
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
    const page = await app.firstWindow();
    await stateWhen(page, s => s.connection.models.length > 0);
    await page.evaluate(project => window.office.createDepartment("실제 책상 업무 검증", project), project);
    await page.getByRole('button', {name:'13번 자리에 팀원 추가', exact:true}).click();
    await page.getByRole('textbox', {name:'팀원 이름', exact:true}).fill('선택 자리 검증');
    await page.getByRole('button', {name:'팀원 입사시키기', exact:true}).click();
    await stateWhen(page, s => s.state.members.length === 1);
    assert.equal((await page.evaluate(()=>window.office.snapshot())).state.members[0].seat, 12);
    await page.evaluate(async () => {
      const d=(await window.office.snapshot()).state.departments[0];
      for (const position of [...Array(10).fill('developer'), 'manager', 'accountant']) {
        await window.office.hire(d.id, position, '업무 담당', 'test', 'project', position, { gender:'female', style:1 });
      }
    });
    await stateWhen(page, s => s.state.members.length === 13 && s.state.members.every(m=>!m.journey && m.status==='idle'));
    await page.locator('.office-scene').screenshot({path:'.test-artifacts/desk-idle-size.png'});
    const before = await page.locator('[data-desk-seat]').count();
    await page.evaluate(async () => { const s=await window.office.snapshot(); for(const m of s.state.members) await window.office.send(m.id,'업무'); });
    await stateWhen(page, s => s.state.members.every(m=>m.status==='working'));
    assert.equal(await page.locator('.seated-person').count(),13);
    assert.equal(await page.locator('.work-console').count(),0);
    assert.equal(await page.locator('[data-desk-seat]').count(),before);
    assert.equal(await page.locator('.facing-back').count(), 3);
    assert.equal(await page.locator('.facing-front').count(), 3);
    assert.equal(await page.locator('.facing-left').count(), 4);
    assert.equal(await page.locator('.facing-right').count(), 3);
    assert.equal(await page.locator('.generated-seated-sprite').count(), 13);
    assert.ok(await page.locator('.generated-seated-sprite image').evaluateAll(els=>els.every(el=>el.parentElement.height.baseVal.value <= 66.01)));
    assert.equal(await page.locator('.seated-upper-body').count(), 3);
    assert.equal(await page.locator('.seated-hands').count(), 0);
    assert.ok(await page.locator('.seated-upper-body').evaluateAll(els=>els.every(el=>el.height.baseVal.value===70 && el.querySelectorAll('image').length===1 && !el.querySelector('g[transform]'))));
    await page.waitForFunction(() => [...document.querySelectorAll('.seated-person')].some(el => el.dataset.frame === '1'));
    await page.evaluate(async () => { await Promise.all([...document.querySelectorAll('.generated-seated-sprite image')].map(el => new Promise((resolve,reject) => { const image=new Image(); image.onload=resolve; image.onerror=reject; image.src=el.getAttribute('href'); }))); });
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForFunction(() => [...document.querySelectorAll('.seated-person')].every(el => el.dataset.frame === '0'));
    await page.waitForTimeout(500);
    assert.ok(await page.locator('.seated-person').evaluateAll(els=>els.every(el=>el.dataset.frame==='0')));
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.waitForFunction(() => [...document.querySelectorAll('.seated-person')].some(el => el.dataset.frame === '1'));
    const points=await page.locator('[data-member-id]').evaluateAll(els=>els.map(e=>({seat:e.getAttribute('data-member-id'),x:+e.getAttribute('data-x'),y:+e.getAttribute('data-y')})));
    assert.equal(points.length,13);
    await page.locator('.office-scene').screenshot({path:'.test-artifacts/actual-desk-work.png'});
    console.log('PASS: 13 generated working sprites, four seat directions, alternating raster frames, reduced motion, no added desks');
  } finally {
    fs.writeFileSync(path.join(root, 'finish'), '');
    try {
      await stateWhen(await app.firstWindow(), state => state.state.members.every(member => ['idle', 'error'].includes(member.status)));
    } finally {
      await app.close();
    }
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
