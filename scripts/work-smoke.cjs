const { _electron: electron } = require("./test-electron.cjs"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
async function waitState(page, predicate, timeout = 60000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const s = await page.evaluate(() => window.office.snapshot());
    if (predicate(s)) return s;
    await page.waitForTimeout(100);
  }
  throw Error("Office state timeout");
}
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "office-working-")),
    project = path.join(root, "project");
  fs.mkdirSync(project);
  fs.writeFileSync(
    path.join(project, "README.md"),
    "# Seated worker verification\n",
  );
  const env = { ...process.env, PIXEL_OFFICE_DATA: path.join(root, "data") };
  delete env.ELECTRON_RUN_AS_NODE;
  let app = await electron.launch({ args: ["."], env });
  const errors = [];
  try {
    let page = await app.firstWindow();
    page.on("pageerror", (e) => errors.push(e.message));
    await waitState(page, (s) => s.connection.models.length > 0);
    const d = await page.evaluate(
      (project) =>
        window.office.createDepartment("캐릭터 & 업무 테스트", project),
      project,
    );
    await page
      .getByRole("button", { name: "팀원 추가", exact: true })
      .first()
      .click();
    await page.getByRole("button", { name: "남성", exact: true }).click();
    await page
      .getByRole("textbox", { name: "캐릭터 검색", exact: true })
      .fill("케빈");
    await page
      .getByRole("button", { name: "Kevin Malone", exact: true })
      .click();
    await page
      .getByRole("textbox", { name: "팀원 이름", exact: true })
      .fill("진우");
    await page
      .getByRole("textbox", { name: "맡을 역할", exact: true })
      .fill("백엔드 개발자");
    await page.screenshot({
      path: ".test-artifacts/22-expanded-cast-picker.png",
    });
    await page
      .getByRole("button", { name: "팀원 입사시키기", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "업무 대화", exact: true })
      .waitFor();
    await page.getByRole("button", { name: "대화 닫기", exact: true }).click();
    let s = await page.evaluate(() => window.office.snapshot()),
      worker = s.state.members[0];
    assert.ok(worker.appearance.style >= 4);
    // Both genders expose the expanded catalogue, including late-season and warehouse staff.
    await page.getByRole("button", { name: "내 캐릭터", exact: true }).click();
    await page.getByRole("button", { name: "여성", exact: true }).click();
    await page
      .getByRole("textbox", { name: "캐릭터 검색", exact: true })
      .fill("캐런");
    await page
      .getByRole("button", { name: "Karen Filippelli", exact: true })
      .click();
    await page
      .getByRole("button", { name: "캐릭터 저장", exact: true })
      .click();
    await waitState(page, (s) => s.state.members.every((m) => !m.journey));
    await page
      .locator(".member-nametag")
      .filter({ hasText: "진우" })
      .getByText("백엔드 개발자", { exact: true })
      .waitFor();
    assert.equal(
      await page
        .locator(".member-nametag")
        .filter({ hasText: "진우" })
        .getByText("JIM", { exact: true })
        .count(),
      0,
    );
    await page.evaluate(
      (id) =>
        window.office.send(
          id,
          "코드를 수정하지 말고 터미널에서 sleep 12를 실행한 다음 README.md를 읽어 프로젝트 제목을 한 문장으로 알려주세요.",
        ),
      worker.id,
    );
    await waitState(
      page,
      (s) =>
        s.state.members.find((m) => m.id === worker.id)?.status === "working",
    );
    const actor = page.locator(`[data-member-id="${worker.id}"]`);
    await actor.locator(".seated-person.focused-work").waitFor();
    assert.equal(await actor.getAttribute("data-phase"), "working-seated");
    assert.equal(await actor.locator(".generated-seated-sprite").count(), 1);
    await page.waitForFunction(id => document.querySelector(`[data-member-id="${id}"] .seated-person`)?.dataset.frame === "1", worker.id);
    await page
      .locator(".room-art")
      .screenshot({ path: ".test-artifacts/23-working-seated.png" });
    await waitState(
      page,
      (s) => s.state.members.find((m) => m.id === worker.id)?.status === "idle",
      90000,
    );
    assert.equal(await actor.locator(".seated-person").count(), 0);
    s = await page.evaluate(() => window.office.snapshot());
    const thread = s.state.members[0].threadId;
    await app.close();
    app = await electron.launch({ args: ["."], env });
    page = await app.firstWindow();
    s = await waitState(page, (s) => s.state.members.length === 1);
    assert.deepEqual(s.state.members[0].appearance, worker.appearance);
    assert.equal(s.state.members[0].threadId, thread);
    assert.equal(s.state.members[0].role, "백엔드 개발자");
    assert.deepEqual(errors, []);
    console.log(
      "PASS: expanded Korean/English cast search, gender catalogue, role nameplate, actual Codex work sits and types, completion stands, extended appearance and thread persist.",
    );
  } finally {
    await app.evaluate(({ app }) => app.exit());
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
