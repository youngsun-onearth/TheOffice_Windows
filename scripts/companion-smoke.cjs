const { _electron: electron } = require("./test-electron.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
async function stateWhen(page, predicate, timeout = 45000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const s = await page.evaluate(() => window.office.snapshot());
    if (predicate(s)) return s;
    await page.waitForTimeout(100);
  }
  throw Error("State timeout");
}
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "office-companion-")),
    project = path.join(root, "project");
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, "README.md"), "# Companion test\n");
  const env = { ...process.env, PIXEL_OFFICE_DATA: path.join(root, "data") };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ args: ["."], env });
  try {
    const page = await app.firstWindow(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await stateWhen(page, (s) => s.connection.models.length > 0);
    const info = await page.evaluate(async (project) => {
      const a = await window.office.createDepartment("첫 번째 부서", project),
        b = await window.office.createDepartment("두 번째 부서", project);
      const erin = await window.office.linkErin(
        "test-shared-session",
        project,
        [{ id: "context", role: "user", text: "이전 Office 개발 대화", at: 1 }],
      );
      await window.office.setOwnerAppearance(a.id, {
        gender: "female",
        style: 2,
      });
      return { a, b, erin };
    }, project);
    await page
      .locator(".department-item")
      .filter({ hasText: "두 번째 부서" })
      .click();
    await page.locator(`[data-member-id="${info.erin.id}"]`).waitFor();
    const player = page.locator('[data-testid="player-sprite"]');
    assert.ok(Number(await player.getAttribute("data-x")) < 200);
    await page
      .getByRole("button", { name: "Erin Hannon 대화 열기", exact: true })
      .click();
    await page.getByText("이전 Office 개발 대화", { exact: true }).waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "Erin Hannon 해고", exact: true })
        .count(),
      0,
    );
    assert.equal(
      await page.locator('button[aria-label="Erin Hannon 휴가 보내기"]').count(),
      1,
    );
    await page.getByRole("button", { name: "대화 닫기", exact: true }).click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="player-sprite"]')?.dataset
          .moving === "true",
    );
    await page.waitForFunction(
      (id) =>
        document.querySelector(`[data-member-id="${id}"]`)?.dataset.phase ===
        "walking",
      info.erin.id,
    );
    await page.screenshot({ path: ".test-artifacts/20-shared-entry.png" });
    await page
      .locator(".department-item")
      .filter({ hasText: "첫 번째 부서" })
      .click();
    assert.ok(Number(await player.getAttribute("data-x")) < 200);
    await page
      .getByRole("button", { name: "Erin Hannon 대화 열기", exact: true })
      .click();
    await page.getByText("이전 Office 개발 대화", { exact: true }).waitFor();
    let s = await page.evaluate(() => window.office.snapshot());
    assert.equal(s.state.members.filter((m) => m.companion).length, 1);
    assert.equal(
      s.state.members.find((m) => m.companion).threadId,
      "test-shared-session",
    );
    assert.deepEqual(
      s.state.departments[0].owner.appearance,
      s.state.departments[1].owner.appearance,
    );
    await page.getByRole("button", {name:"Erin Hannon 해고", exact:true}).waitFor();
    await page.getByRole("button", { name: "대화 닫기", exact: true }).click();
    const worker = await page.evaluate(async (id) => {
      const s = await window.office.snapshot();
      return window.office.hire(
        id,
        "해고 테스트",
        "개발자",
        s.connection.models[0].model,
        "read-only",
      );
    }, info.a.id);
    await stateWhen(
      page,
      (s) => !s.state.members.find((m) => m.id === worker.id)?.journey,
    );
    await page
      .getByRole("button", { name: "해고 테스트 해고", exact: true })
      .click();
    s = await stateWhen(
      page,
      (s) => s.state.archives.some((m) => m.id === worker.id),
      90000,
    );
    assert.equal(s.state.members.filter((m) => !m.companion).length, 0);
    assert.ok(s.state.archives.find((m) => m.id === worker.id).handoff);
    assert.equal(s.state.members.find((m) => m.companion).id, info.erin.id);
    assert.deepEqual(errors, []);
    console.log(
      "PASS: shared owner identity, door entry on every branch visit, single Erin/history follows player, dismissible Erin, dismissal UI leaves archived handoff and vacant seat.",
    );
  } finally {
    await app.evaluate(({ app }) => app.exit());
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
