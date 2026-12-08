const { _electron: electron } = require("./test-electron.cjs");
const { mkdtempSync, mkdirSync, writeFileSync } = require("node:fs");
const path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
async function snapshotWhen(page, predicate, timeout = 45000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const s = await page.evaluate(() => window.office.snapshot());
    if (predicate(s)) return s;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Timed out waiting for office state");
}
(async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "scranton-office-")),
    project = path.join(root, "Project");
  mkdirSync(project);
  writeFileSync(
    path.join(project, "README.md"),
    "# Scranton development branch\n",
  );
  mkdirSync(".test-artifacts", { recursive: true });
  const env = { ...process.env, PIXEL_OFFICE_DATA: path.join(root, "data") };
  delete env.ELECTRON_RUN_AS_NODE;
  let app = await electron.launch({ args: ["."], env });
  const errors = [];
  try {
    let page = await app.firstWindow();
    page.on("pageerror", (e) => errors.push(e.message));
    await snapshotWhen(page, (s) => s.connection.status === "connected");
    await app.evaluate(({ dialog }, project) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [project],
      });
    }, project);
    async function createDepartment(name) {
      await page
        .getByRole("button", {
          name: name === "제품 개발팀" ? "첫 부서 만들기" : "새 부서 만들기",
          exact: true,
        })
        .click();
      await page
        .getByRole("textbox", { name: "부서 이름", exact: true })
        .fill(name);
      await page
        .getByRole("button", { name: "프로젝트 폴더 선택", exact: true })
        .click();
      await page
        .getByRole("button", { name: "부서 만들기", exact: true })
        .click();
    }
    await createDepartment("제품 개발팀");
    let s = await snapshotWhen(page, (s) => s.state.departments.length === 1);
    const firstId = s.state.departments[0].id;
    assert.equal(s.state.members.length, 0);
    assert.equal(s.state.departments[0].owner.name, "나");
    await page
      .getByRole("button", { name: "대표 캐릭터 내 메모 열기", exact: true })
      .click();
    await page
      .getByRole("textbox", { name: "부서 전용 메모", exact: true })
      .fill("제품 부서 전용 메모\n이번 주 목표: 테스트와 배포 준비");
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await snapshotWhen(page, (s) =>
      s.state.departments[0].note.text.startsWith("제품 부서"),
    );
    await page.getByRole("button", { name: "메모 닫기", exact: true }).click();
    async function hire(name, position) {
      if (position === "manager")
        await page
          .locator(".room-actions")
          .getByRole("button", { name: "팀장 영입", exact: true })
          .click();
      else if (position === "accountant")
        await page
          .locator(".room-actions")
          .getByRole("button", { name: "ERIN 자리에 경리 영입", exact: true })
          .click();
      else
        await page
          .getByRole("button", { name: "팀원 추가", exact: true })
          .first()
          .click();
      assert.equal(
        await page.getByLabel("팀원 자리", { exact: true }).inputValue(),
        position,
      );
      await page
        .getByRole("textbox", { name: "팀원 이름", exact: true })
        .fill(name);
      await page
        .getByRole("button", { name: "팀원 입사시키기", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "업무 대화", exact: true })
        .waitFor();
    }
    await hire("하늘", "developer");
    await hire("노을", "developer");
    await hire("지민", "developer");
    await hire("태준", "manager");
    await hire("서연", "accountant");
    s = await page.evaluate(() => window.office.snapshot());
    assert.equal(s.state.members.length, 5);
    assert.equal(s.state.members.find((m) => m.position === "manager").seat, 8);
    assert.equal(
      s.state.members.find((m) => m.position === "accountant").seat,
      9,
    );
    assert.equal(await page.locator(".person-hitbox").count(), 5);
    await page.getByRole("button", { name: "대화 닫기", exact: true }).click();
    await page.screenshot({ path: ".test-artifacts/08-scranton-office.png" });
    await page
      .getByRole("button", { name: "대표 캐릭터 내 메모 열기", exact: true })
      .click();
    await page.screenshot({ path: ".test-artifacts/09-department-notes.png" });
    await createDepartment("인프라팀");
    const second = (
      await snapshotWhen(page, (s) => s.state.departments.length === 2)
    ).state.departments[1];
    await page
      .getByRole("button", { name: "대표 캐릭터 내 메모 열기", exact: true })
      .click();
    assert.equal(
      await page
        .getByRole("textbox", { name: "부서 전용 메모", exact: true })
        .inputValue(),
      "",
    );
    await page
      .getByRole("textbox", { name: "부서 전용 메모", exact: true })
      .fill("인프라팀에서만 볼 메모");
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await snapshotWhen(
      page,
      (s) =>
        s.state.departments.find((d) => d.id === second.id).note.text ===
        "인프라팀에서만 볼 메모",
    );
    await page
      .locator(".department-item")
      .filter({ hasText: "제품 개발팀" })
      .click();
    await page
      .getByRole("button", { name: "대표 캐릭터 내 메모 열기", exact: true })
      .click();
    assert.match(
      await page
        .getByRole("textbox", { name: "부서 전용 메모", exact: true })
        .inputValue(),
      /^제품 부서/,
    );
    await page
      .getByRole("textbox", { name: "부서 전용 메모", exact: true })
      .fill("제품 부서의 저장 전 초안");
    await page
      .locator(".department-item")
      .filter({ hasText: "인프라팀" })
      .click();
    await page
      .getByRole("button", { name: "대표 캐릭터 내 메모 열기", exact: true })
      .click();
    assert.equal(
      await page
        .getByRole("textbox", { name: "부서 전용 메모", exact: true })
        .inputValue(),
      "인프라팀에서만 볼 메모",
    );
    await page
      .locator(".department-item")
      .filter({ hasText: "제품 개발팀" })
      .click();
    await page
      .getByRole("button", { name: "대표 캐릭터 내 메모 열기", exact: true })
      .click();
    assert.equal(
      await page
        .getByRole("textbox", { name: "부서 전용 메모", exact: true })
        .inputValue(),
      "제품 부서의 저장 전 초안",
    );
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await snapshotWhen(
      page,
      (s) =>
        s.state.departments.find((d) => d.id === firstId).note.text ===
        "제품 부서의 저장 전 초안",
    );
    await app.close();
    app = await electron.launch({ args: ["."], env });
    page = await app.firstWindow();
    const restored = await snapshotWhen(
      page,
      (s) => s.state.departments.length === 2,
    );
    assert.equal(
      restored.state.departments[0].note.text,
      "제품 부서의 저장 전 초안",
    );
    assert.equal(
      restored.state.departments[1].note.text,
      "인프라팀에서만 볼 메모",
    );
    assert.equal(restored.state.members.length, 5);
    assert.equal(errors.length, 0, errors.join("\n"));
    console.log(
      "PASS: Scranton floor plan, auto player in every branch, manager/receptionist hiring, department-only notes, unsaved draft isolation, restart persistence.",
    );
    console.log("Test data:", root);
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
