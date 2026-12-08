// Link the explicitly selected local Codex conversation; never starts a model turn.
const { _electron: electron } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { randomUUID } = require("node:crypto"),
  { spawn } = require("node:child_process"),
  assert = require("node:assert/strict");
(async () => {
  const threadId = process.env.CODEX_THREAD_ID;
  if (!threadId) throw Error("CODEX_THREAD_ID is required.");
  const sessionRoot = path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "sessions");
  function locate(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        const found = locate(p);
        if (found) return found;
      } else if (e.name.endsWith(`${threadId}.jsonl`)) return p;
    }
  }
  const rollout = locate(sessionRoot);
  if (!rollout)
    throw Error("The selected local conversation could not be found.");
  const messages = [];
  for (const line of fs.readFileSync(rollout, "utf8").split("\n")) {
    if (!line) continue;
    const record = JSON.parse(line),
      p = record.payload;
    if (
      record.type !== "event_msg" ||
      !["user_message", "agent_message"].includes(p?.type)
    )
      continue;
    const text = typeof p.message === "string" ? p.message : "";
    if (!text.trim()) continue;
    messages.push({
      id: randomUUID(),
      role: p.type === "user_message" ? "user" : "assistant",
      text,
      at: Date.parse(record.timestamp) || Date.now(),
    });
  }
  messages.push({
    id: randomUUID(),
    role: "system",
    text: "이전 개발 대화의 실제 Codex 세션에 연결되었습니다. 모든 부서에서 이 대화를 공유하며, 작업 폴더는 Office 앱 프로젝트입니다. 새 지시부터 이 세션을 이어갑니다.",
    at: Date.now(),
  });
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.PIXEL_OFFICE_DATA;
  const executablePath = path.resolve(
    process.env.OFFICE_APP_EXECUTABLE || "release/mac-arm64/Pixel Office.app/Contents/MacOS/Electron",
  );
  const app = await electron.launch({ executablePath, args: [], env });
  try {
    const page = await app.firstWindow();
    for (let i = 0; i < 450; i++) {
      const s = await page.evaluate(() => window.office.snapshot());
      if (s.connection.models.length) break;
      await page.waitForTimeout(100);
    }
    const erin = await page.evaluate(
      ({ threadId, project, messages }) =>
        window.office.linkErin(threadId, project, messages),
      { threadId, project: process.cwd(), messages },
    );
    assert.equal(erin.threadId, threadId);
    assert.equal(erin.companion, true);
    const s = await page.evaluate(() => window.office.snapshot());
    assert.equal(s.state.members.filter((m) => m.companion).length, 1);
    assert.ok(
      s.state.departments.every(
        (d) =>
          JSON.stringify(d.owner.appearance) ===
          JSON.stringify(s.state.ownerAppearance),
      ),
    );
    const checkpointPath = ".test-artifacts/companion-existing-checkpoint.json";
    if (fs.existsSync(checkpointPath)) {
      const prior = JSON.parse(fs.readFileSync(checkpointPath, "utf8"));
      for (const d of prior.departments) {
        const current = s.state.departments.find((x) => x.id === d.id);
        assert.equal(current.projectPath, d.projectPath);
        assert.deepEqual(current.note, d.note);
      }
      for (const m of prior.members) {
        const current = [...s.state.members, ...s.state.archives].find(
          (x) => x.id === m.id,
        );
        assert.ok(current);
        assert.equal(current.threadId, m.threadId);
        assert.deepEqual(current.messages, m.messages);
        assert.equal(current.access, m.access);
      }
    }
    await page.locator('button[aria-label="Erin Hannon 대화 열기"]').waitFor();
    await page.waitForTimeout(5000);
    await page.locator('button[aria-label="Erin Hannon 대화 열기"]').click();
    await page
      .getByRole("heading", { name: "업무 대화", exact: true })
      .waitFor();
    await page.screenshot({ path: ".test-artifacts/21-linked-erin.png" });
    console.log(
      JSON.stringify({
        linked: true,
        importedMessages: messages.length,
        sameThread: true,
        version: await app.evaluate(({ app }) => app.getVersion()),
      }),
    );
  } finally {
    await app.close();
  }
  const child = spawn(executablePath, [], {
    env,
    detached: true,
    stdio: "ignore",
  });
  child.unref();
  console.log("Office reopened:", child.pid);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
