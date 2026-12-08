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
  const root = fs.mkdtempSync(path.join(process.cwd(), ".test-artifacts/erin-memo-")),
    data = path.join(root, "data"),
    project = path.join(root, "project"),
    stub = path.join(root, "codex-stub");
  fs.mkdirSync(data);
  fs.mkdirSync(project);
  fs.writeFileSync(
    stub,
    `#!/usr/bin/env node
const control=${JSON.stringify(root)};const fs=require('node:fs');const readline=require('node:readline');const send=x=>process.stdout.write(JSON.stringify(x)+'\\n');
readline.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'test@local'}};if(m.method==='account/rateLimits/read')result={};if(m.method==='thread/start')result={thread:{id:'test-thread'}};if(m.method==='turn/start'){result={turn:{id:'test-turn'}};let resumed=false;const ticker=setInterval(()=>{if(!resumed&&fs.existsSync(control+'/resume')){resumed=true;send({method:'item/agentMessage/delta',params:{threadId:'test-thread',turnId:'test-turn',itemId:'answer',delta:'새로운 진행을 확인했습니다.'}});}if(fs.existsSync(control+'/finish')){clearInterval(ticker);send({method:'turn/completed',params:{threadId:'test-thread',turn:{id:'test-turn',status:'completed'}}});}},50);}send({id:m.id,result});});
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
    const page = await app.firstWindow();
    await stateWhen(page, s => s.connection.models.length > 0);
    await page.evaluate(async project => {
      const d = await window.office.createDepartment("메모 검증", project);
      await window.office.hire(d.id, "Erin", "경리", "test", "project", "accountant", { gender: "female", style: 1 });
    }, project);
    await page.locator('.erin-memo').waitFor();
    await stateWhen(page, s => s.state.members[0] && !s.state.members[0].journey);
    const note = page.getByRole('button', {name:'에린 메모', exact:true});
    assert.equal(await note.count(), 1);
    const boxes = await page.evaluate(() => {
      const rect = el => { const r = el.getBoundingClientRect(); return {x:r.x,y:r.y,right:r.right,bottom:r.bottom}; };
      return {note:rect(document.querySelector('.erin-memo')), person:rect(document.querySelector('.refined-seat .person-hitbox')), sameStyle: [...document.querySelectorAll('.executive-memo')].map(e=>{const s=getComputedStyle(e);return [s.backgroundColor,s.border,s.padding,s.fontSize];})};
    });
    assert.ok(boxes.note.y >= boxes.person.bottom || boxes.note.x >= boxes.person.right || boxes.note.right <= boxes.person.x || boxes.note.bottom <= boxes.person.y, 'Memo overlaps Erin');
    assert.deepEqual(boxes.sameStyle[0], boxes.sameStyle[1]);
    await note.click();
    await page.getByRole('heading', {name:'Erin에게 남기는 메모'}).waitFor();
    await page.locator('.office-scene').screenshot({path:'.test-artifacts/erin-memo-position.png'});
    console.log('PASS: fixed Erin memo, matching design, no character overlap, opens shared memo');
  } finally { await app.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
