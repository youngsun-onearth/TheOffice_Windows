const { _electron: electron } = require("./test-electron.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
async function stateWhen(page, check, timeout = 60000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const s = await page.evaluate(() => window.office.snapshot());
    if (check(s)) return s;
    await page.waitForTimeout(70);
  }
  throw new Error("State timeout");
}
(async () => {
  const root = fs.mkdtempSync(path.join(process.cwd(), ".test-artifacts/lifecycle-ui-")),
    project = path.join(root, "project"), data = path.join(root, "data"),
    stub = path.join(root, "codex-stub"), turns = path.join(root, "turns.jsonl");
  fs.mkdirSync(project);
  fs.mkdirSync(data);
  fs.writeFileSync(stub, `#!/usr/bin/env node
const fs = require('node:fs');
const readline = require('node:readline');
const send = message => process.stdout.write(JSON.stringify(message) + '\\n');
let sequence = 0;
readline.createInterface({ input: process.stdin }).on('line', line => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  const { params, method } = message;
  let result = {};
  if (method === 'model/list') result = { data: [{ id: 'test', model: 'test', displayName: 'Test', isDefault: true }], nextCursor: null };
  if (method === 'account/read') result = { account: { type: 'chatgpt', email: 'isolated@test' } };
  if (method === 'thread/start') result = { thread: { id: 'thread-' + (++sequence) } };
  if (method === 'thread/resume') result = { thread: { id: params.threadId } };
  if (method === 'turn/start') {
    const id = 'turn-' + (++sequence), { threadId } = params;
    const prompt = params.input[0].text;
    const text = prompt.startsWith('다음 세션') ? '# 복귀 인수인계\\n테스트 기능 작업을 마쳤습니다.' : '확인했습니다.';
    fs.appendFileSync(${JSON.stringify(turns)}, JSON.stringify({ threadId, prompt, sandbox: params.sandboxPolicy.type }) + '\\n');
    result = { turn: { id } };
    setTimeout(() => {
      send({ method: 'item/completed', params: { threadId, turnId: id, item: { id: 'answer-' + id, type: 'agentMessage', text, phase: 'final_answer' } } });
      send({ method: 'turn/completed', params: { threadId, turn: { id, status: 'completed' } } });
    }, 30);
  }
  send({ id: message.id, result });
});
`, { mode: 0o755 });
  fs.writeFileSync(path.join(data, "office.json"), JSON.stringify({version:1,departments:[],members:[],archives:[],activities:[],officeProject:project,codexPath:stub}));
  const env = { ...process.env, PIXEL_OFFICE_DATA: data, PIXEL_OFFICE_DESKTOP_IPC: path.join(root, "unused.sock") };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: process.env.OFFICE_TEST_APP, args: process.env.OFFICE_TEST_APP ? [] : ["."], env });
  const errors = [];
  try {
    const page = await app.firstWindow();
    page.on("pageerror", (e) => errors.push(e.message));
    await stateWhen(page, (s) => s.connection.models.length > 0);
    const info = await page.evaluate(async (project) => {
      const d = await window.office.createDepartment(
        "The Office 출입 테스트",
        project,
      );
      const model = (await window.office.snapshot()).connection.models[0].model;
      return { id: d.id, model };
    }, project);
    const member = await page.evaluate(
      ({ id, model }) =>
        window.office.hire(
          id,
          "Dwight Schrute",
          "아직 업무를 배정받지 않은 개발자",
          model,
          "read-only",
          "developer",
          { gender: "male", style: 2 },
        ),
      info,
    );
    const actor = () => page.locator(`[data-member-id="${member.id}"]`);
    await actor().waitFor();
    assert.equal(await actor().getAttribute("data-phase"), "greeting");
    await page.waitForFunction(
      (id) =>
        document.querySelector(`[data-member-id="${id}"]`)?.dataset.phase ===
        "walking",
      member.id,
    );
    const frames = new Set();
    for (let i = 0; i < 12; i++) {
      frames.add(
        await actor().locator(".cast-person").getAttribute("data-frame"),
      );
      await page.waitForTimeout(110);
    }
    assert.ok(
      frames.has("1") && frames.has("2"),
      `both walking contacts: ${[...frames]}`,
    );
    // A cold Windows screenshot can outlast the entire greeting/walking interval.
    // Sample the animation before waiting for image capture.
    await page.locator(".room-art").screenshot({ path: ".test-artifacts/15-cast-arrival.png" });
    await stateWhen(
      page,
      (s) => s.state.members[0] && !s.state.members[0].journey,
    );
    await page.evaluate(id => window.office.send(id, "휴가 전 작업 원문"), member.id);
    const workingSession = await stateWhen(page, s => s.state.members[0]?.status === 'idle' && s.state.members[0].instructionCount === 1);
    const originalThread = workingSession.state.members[0].threadId;
    await page.getByRole("button", { name: "Dwight Schrute 대화 열기", exact: true }).click();
    await page.getByRole("button", { name: "Dwight Schrute 휴가 보내기", exact: true }).click();
    const departing = await stateWhen(page, s => s.state.members[0]?.status === "vacation");
    const journey = departing.state.members[0].journey;
    assert.equal(journey.kind, "vacation-departure");
    assert.equal(journey.walkStartsAt, journey.startedAt);
    const aligned = async () => {
      const drift = await actor().evaluate((g) => {
        const svg = g.ownerSVGElement,
          p = svg.createSVGPoint();
        p.x = Number(g.dataset.x);
        p.y = Number(g.dataset.y);
        const screen = p.matrixTransform(svg.getScreenCTM()), inner = g.querySelector(".cast-body>svg"), center = inner.createSVGPoint();
        center.x = inner.viewBox.baseVal.x + inner.viewBox.baseVal.width / 2;
        center.y = inner.viewBox.baseVal.y + inner.viewBox.baseVal.height / 2;
        return Math.abs(center.matrixTransform(inner.getScreenCTM()).x - screen.x);
      });
      assert.ok(drift < 8, `sprite alignment ${drift}`);
    };
    await page.waitForFunction(
      (id) =>
        document.querySelector(`[data-member-id="${id}"]`)?.dataset.phase ===
        "walking",
      member.id,
    );
    assert.equal(await actor().locator(".packing-box, .carried-box").count(), 0);
    await aligned();
    const point = () => actor().evaluate(el => [el.dataset.x, el.dataset.y]);
    const before = await point();
    await page.waitForTimeout(500);
    const after = await point();
    assert.notDeepEqual(before, after);
    await page
      .locator(".room-art")
      .screenshot({ path: ".test-artifacts/vacation-walking-out.png" });
    const arriving = await stateWhen(
      page,
      (s) =>
        s.state.members[0]?.id !== member.id &&
        s.state.members[0]?.journey?.kind === "arrival",
    );
    const next = arriving.state.members[0];
    assert.equal(next.generation, 2);
    assert.equal(next.threadId, undefined);
    assert.deepEqual(next.appearance, member.appearance);
    assert.equal(next.color, member.color);
    assert.equal(next.name, member.name);
    assert.equal(next.seat, member.seat);
    assert.deepEqual(next.journey.route[0], journey.route.at(-1));
    const arrivalPhase = await page.locator(`[data-member-id="${next.id}"]`).getAttribute("data-phase");
    assert.ok(["greeting", "walking"].includes(arrivalPhase), `return arrival phase: ${arrivalPhase}`);
    await page.waitForTimeout(300);
    await page
      .locator(".room-art")
      .screenshot({ path: ".test-artifacts/vacation-return-greeting.png" });
    const complete = await stateWhen(
      page,
      (s) =>
        s.state.members[0]?.id === next.id &&
        !s.state.members[0]?.journey &&
        s.state.members[0]?.status === "idle",
      90000,
    );
    assert.equal(complete.state.archives[0].id, member.id);
    assert.equal(complete.state.archives[0].threadId, originalThread);
    assert.ok(complete.state.members[0].hasOnboarded);
    assert.ok(complete.state.members[0].threadId);
    assert.notEqual(
      complete.state.members[0].threadId,
      complete.state.archives[0].threadId,
    );
    const calls = fs.readFileSync(turns, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(calls.length, 3);
    assert.equal(calls[2].threadId, complete.state.members[0].threadId);
    assert.equal(calls[2].sandbox, "readOnly");
    assert.match(calls[2].prompt, /^당신은 휴가에서 복귀한 팀원입니다[\s\S]*<previous_handoff>[\s\S]*복귀 인수인계/);
    const sessions = page.getByRole("combobox", { name: "팀원 대화 기록", exact: true });
    await page.getByText("Dwight Schrute 님이 휴가에서 돌아왔습니다. 새 대화 세션에서 인수인계 문서를 확인합니다.", {exact:true}).waitFor();
    assert.equal(await sessions.inputValue(), next.id);
    await sessions.selectOption(member.id);
    await page.getByText("휴가 전 작업 원문", { exact:true }).waitFor();
    await page.getByRole("button", { name:"회사 라운지", exact:true }).click();
    const board = page.getByRole("region", { name:"완료 업무 게시판", exact:true });
    await board.getByRole("button", { name:/Dwight Schrute 확인했습니다/ }).click();
    await page.locator(".message-jump-target").filter({ hasText:"휴가 전 작업 원문" }).waitFor();
    assert.equal(await sessions.inputValue(), member.id);
    await sessions.selectOption(next.id);

    const returningActor = page.locator(`[data-member-id="${next.id}"]`);
    await page.getByRole("button", { name: "Dwight Schrute 해고", exact: true }).click();
    await stateWhen(page, s => s.state.members[0]?.journey?.kind === "departure");
    await returningActor.locator(".packing-box").waitFor();
    await returningActor.locator(".carried-box").waitFor();
    const dismissed = await stateWhen(page, s => s.state.members.length === 0);
    assert.equal(dismissed.state.archives.find(m => m.id === next.id).dismissed, true);
    assert.deepEqual(errors, []);
    console.log(
      "PASS: vacation walks out without a box, the same character returns and reads the handoff in a fresh read-only session, the prior chat stays accessible, and dismissal still packs and vacates the seat.",
    );
    console.log("Test data:", root);
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
