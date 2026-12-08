const { _electron: electron } = require("./test-electron.cjs");
const {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
} = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");
async function waitSnapshot(page, predicate, timeout = 120000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const snapshot = await page.evaluate(() => window.office.snapshot());
    if (predicate(snapshot)) return snapshot;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(
    "Timed out waiting for office state: " +
      JSON.stringify(
        (await page.evaluate(() => window.office.snapshot())).state.members.map(
          (m) => ({ name: m.name, status: m.status, error: m.error }),
        ),
      ),
  );
}

(async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "pixel-office-ui-"));
  const project = path.join(root, "SampleProject");
  mkdirSync(project);
  writeFileSync(
    path.join(project, "README.md"),
    "# Pixel Office test project\nA local integration test workspace.\n",
  );
  mkdirSync(".test-artifacts", { recursive: true });
  const env = { ...process.env, PIXEL_OFFICE_DATA: path.join(root, "data") };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ args: ["."], env });
  const errors = [];
  try {
    const page = await app.firstWindow();
    page.on("pageerror", (e) => errors.push(e.message));
    await page
      .getByRole("heading", { name: "아이디어가 일하는 곳." })
      .waitFor();
    await page.screenshot({ path: ".test-artifacts/01-welcome.png" });
    console.log(
      "Welcome screen rendered. Waiting for real Codex connection...",
    );
    const initial = await waitSnapshot(
      page,
      (s) => s.connection.status !== "connecting",
      90000,
    );
    assert.equal(
      initial.connection.status,
      "connected",
      initial.connection.error,
    );
    assert.ok(initial.connection.models.length > 0);
    const usageState = await waitSnapshot(
      page,
      (s) => s.usage?.updatedAt && !s.usage.refreshing,
    );
    assert.equal(usageState.usage.status, "available", usageState.usage.error);
    const base =
      usageState.usage.buckets.find((b) => b.id === "codex") ||
      usageState.usage.buckets[0];
    const weekly = [base.primary, base.secondary].find(
      (w) => w?.durationMinutes === 10080,
    );
    assert.ok(weekly, "Real account must report its weekly window");
    await page
      .getByRole("button", { name: "이번 주 자본 현황", exact: true })
      .click();
    const usageDialog = page.getByRole("dialog", {
      name: "이번 주 자본 현황",
      exact: true,
    });
    assert.equal(
      await usageDialog
        .getByRole("progressbar", { name: "주간 사용량 잔여 비율" })
        .getAttribute("aria-valuenow"),
      String(weekly.remainingPercent),
    );
    const beforeRefresh = usageState.usage.updatedAt;
    await usageDialog
      .getByRole("button", { name: "사용량 새로고침", exact: true })
      .click();
    await waitSnapshot(
      page,
      (s) => s.usage.updatedAt > beforeRefresh && !s.usage.refreshing,
    );
    await page.screenshot({ path: ".test-artifacts/05-weekly-capital.png" });
    await usageDialog
      .getByRole("button", { name: "확인", exact: true })
      .click();
    console.log("Real Codex connected; model catalog loaded.");
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [folder],
      });
    }, project);
    await page
      .getByRole("button", { name: "첫 부서 만들기", exact: true })
      .click();
    await page
      .getByRole("textbox", { name: "부서 이름", exact: true })
      .fill("제품 개발팀");
    await page.getByRole("button", { name: "프로젝트 폴더 선택" }).click();
    await page
      .getByRole("button", { name: "부서 만들기", exact: true })
      .click();
    console.log("Project folder selected, department saved.");
    await page
      .getByRole("button", { name: "팀원 추가", exact: true })
      .first()
      .click();
    await page.getByRole("textbox", { name: "팀원 이름" }).fill("하늘");
    await page.getByLabel("입사 시 접근 권한").selectOption("read-only");
    await page.getByRole("button", { name: "팀원 입사시키기" }).click();
    await page
      .getByRole("heading", { name: "업무 대화", exact: true })
      .waitFor();
    await page.screenshot({ path: ".test-artifacts/02-office-chat.png" });
    console.log(
      "Department and employee created through UI. Sending a real instruction...",
    );
    await page
      .getByRole("textbox", { name: "업무 지시", exact: true })
      .fill(
        "이 폴더의 README.md를 읽고 프로젝트 제목만 한국어 한 문장으로 답해 주세요. 파일 수정이나 다른 작업은 하지 마세요.",
      );
    await page
      .getByRole("button", { name: "업무 지시 보내기", exact: true })
      .click();
    const result = await waitSnapshot(page, (s) => {
      const m = s.state.members[0];
      return (
        m &&
        (m.status === "error" ||
          (m.instructionCount === 1 && m.status === "idle"))
      );
    });
    const m = result.state.members[0];
    assert.equal(m.status, "idle", m.error);
    assert.equal(m.instructionCount, 1);
    assert.ok(m.threadId);
    assert.equal(m.access, "read-only");
    assert.ok(
      m.messages.some(
        (msg) =>
          msg.role === "assistant" && /Pixel Office|픽셀 오피스/.test(msg.text),
      ),
    );
    await page.getByLabel("팀원 접근 권한").selectOption("full");
    await waitSnapshot(page, (s) => s.state.members[0].access === "full");
    const outsideFile = path.join(root, "outside-project.txt");
    await page
      .getByRole("textbox", { name: "업무 지시", exact: true })
      .fill(
        `접근 권한 테스트입니다. 프로젝트 폴더에 hello.txt, 그리고 프로젝트 폴더 밖의 이 임시 경로 ${outsideFile}에 파일을 만드세요. 두 파일의 내용은 정확히 Hello from Pixel Office 한 줄과 마지막 줄바꿈으로 저장해 주세요. 이 두 파일 외에는 수정하지 마세요.`,
      );
    await page
      .getByRole("button", { name: "업무 지시 보내기", exact: true })
      .click();
    const written = await waitSnapshot(
      page,
      (s) =>
        s.state.members[0].status === "error" ||
        (s.state.members[0].instructionCount === 2 &&
          s.state.members[0].status === "idle"),
    );
    assert.equal(
      written.state.members[0].status,
      "idle",
      written.state.members[0].error,
    );
    assert.equal(
      readFileSync(path.join(project, "hello.txt"), "utf8"),
      "Hello from Pixel Office\n",
    );
    assert.equal(
      readFileSync(outsideFile, "utf8"),
      "Hello from Pixel Office\n",
    );
    assert.equal(
      written.state.members[0].threadId,
      m.threadId,
      "Changing access keeps the conversation session",
    );
    await page.screenshot({ path: ".test-artifacts/06-full-access.png" });
    console.log("Real Codex wrote a file inside the assigned project.");
    console.log(
      "Real independent Codex thread read README and replied. Testing model control and replacement...",
    );
    const models = result.connection.models;
    if (models.length > 1) {
      await page.getByLabel("팀원 Codex 모델").selectOption(models[1].model);
      assert.equal(
        (await page.evaluate(() => window.office.snapshot())).state.members[0]
          .model,
        models[1].model,
      );
      // Keep the known working model for the actual handoff.
      await page.getByLabel("팀원 Codex 모델").selectOption(m.model);
    }
    await page
      .getByRole("button", { name: "하늘 휴가 보내기", exact: true })
      .click();
    const replaced = await waitSnapshot(page, (s) => {
      const m = s.state.members[0];
      return (
        m && m.generation === 2 && (m.status === "idle" || m.status === "error")
      );
    });
    const newcomer = replaced.state.members[0];
    assert.equal(newcomer.status, "idle", newcomer.error);
    assert.ok(newcomer.hasOnboarded);
    assert.equal(newcomer.access, "full");
    assert.notEqual(newcomer.threadId, m.threadId);
    assert.equal(newcomer.instructionCount, 0);
    assert.equal(replaced.state.archives.length, 1);
    assert.ok(newcomer.previousHandoff?.text);
    await page.screenshot({ path: ".test-artifacts/03-handoff-newcomer.png" });
    const composerBox = await page
      .getByRole("textbox", { name: "업무 지시", exact: true })
      .boundingBox();
    const viewport = await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
    }));
    assert.ok(
      composerBox.y + composerBox.height < viewport.height,
      "Composer must remain visible in the Mac window",
    );
    const sceneWidth = await page
      .locator(".office-scene")
      .evaluate((el) => el.getBoundingClientRect().width);
    await page.getByRole("button", { name: "확대", exact: true }).click();
    const zoomedWidth = await page
      .locator(".office-scene")
      .evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(
      zoomedWidth > sceneWidth,
      "Office zoom must change rendered scene size",
    );
    await page.getByRole("button", { name: "기본 배율", exact: true }).click();
    await page.getByLabel("팀원 대화 기록").selectOption(m.id);
    await page
      .getByText("보관된 대화입니다. 현재 팀원을 선택해 주세요.")
      .waitFor();
    await page.getByLabel("팀원 대화 기록").selectOption(newcomer.id);
    assert.equal(errors.length, 0, errors.join("\n"));
    console.log(
      "PASS: real weekly usage and refresh; read-only session; full-access write outside temporary project; model change, handoff, onboarding, archived chat.",
    );
    console.log("Test data:", root);
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
