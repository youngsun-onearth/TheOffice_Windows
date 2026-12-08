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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "office-progress-")),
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
    const page = await app.firstWindow(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await stateWhen(page, (s) => s.connection.models.length > 0);
    const worker = await page.evaluate(async (project) => {
      const d = await window.office.createDepartment(
        "진행 상태 테스트",
        project,
      );
      return window.office.hire(
        d.id,
        "에린 테스트",
        "개발 담당",
        "test",
        "project",
        "developer",
        { gender: "female", style: 1 },
      );
    }, project);
    await stateWhen(
      page,
      (s) => s.state.members[0] && !s.state.members[0].journey,
    );
    await page
      .getByRole("button", { name: "에린 테스트 대화 열기", exact: true })
      .click();
    await page.clock.install({ time: new Date() });
    await page.evaluate((id) => window.office.send(id, "작업 시작"), worker.id);
    await stateWhen(page, (s) => s.state.members[0].status === "working");
    await page.clock.fastForward(125000);
    await page.locator(".status-bubble.slow").waitFor();
    await page.locator(".work-progress.slow").waitFor();
    assert.match(
      await page.getByRole("status", { name: "업무 진행 상태" }).innerText(),
      /응답 지연/,
    );
    await page.clock.fastForward(185000);
    await page.locator(".status-bubble.stalled").waitFor();
    await page.locator(".work-progress.stalled").waitFor();
    assert.equal(
      await page.locator(".seated-person.waiting-progress").count(),
      1,
    );
    assert.equal(await page.locator(".seated-person.focused-work").count(), 0);
    assert.match(
      await page.getByRole("status", { name: "업무 진행 상태" }).innerText(),
      /진전 확인 필요/,
    );
    await page.screenshot({ path: ".test-artifacts/25-stalled-work.png" });
    await page.getByRole("button", { name: "대화 닫기", exact: true }).click();
    await page
      .locator(".room-art")
      .screenshot({ path: ".test-artifacts/26-waiting-character.png" });
    await page.clock.setSystemTime(Date.now());
    fs.writeFileSync(path.join(root,"resume"),"go");
    await stateWhen(page, (s) =>
      s.state.members[0].messages.some((m) => m.text.includes("새로운 진행")),
    );
    await page.clock.fastForward(5000);
    await page.locator(".seated-person.focused-work").waitFor();
    fs.writeFileSync(path.join(root,"finish"),"go");
    await stateWhen(page, (s) => s.state.members[0].status === "idle");
    assert.equal(
      (await page.evaluate(() => window.office.snapshot())).state.members[0]
        .progress,
      undefined,
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS simulated silence: amber 2m, stalled 5m, typing pauses, detail visible, fresh output restores work, completion clears state. No real model turns used.",
    );
  } finally {
    await app.evaluate(({ app }) => app.exit());
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
