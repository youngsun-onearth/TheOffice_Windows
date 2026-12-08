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
    await page.waitForTimeout(100);
  }
  throw new Error("Office state timed out");
}
(async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "office-refined-")),
    project = path.join(root, "project");
  mkdirSync(project);
  writeFileSync(
    path.join(project, "README.md"),
    "# Local character and navigation verification\n",
  );
  const env = { ...process.env, PIXEL_OFFICE_DATA: path.join(root, "data") };
  delete env.ELECTRON_RUN_AS_NODE;
  let app = await electron.launch({ args: ["."], env });
  const errors = [];
  try {
    let page = await app.firstWindow();
    page.on("pageerror", (e) => errors.push(e.message));
    await snapshotWhen(page, (s) => s.connection.models.length > 0);
    const initial = await page.evaluate(async (project) => {
      const d = await window.office.createDepartment(
        "스크랜턴 개발팀",
        project,
      );
      const model = (await window.office.snapshot()).connection.models[0].model;
      return { d, model };
    }, project);
    const { d, model } = initial;
    await page
      .locator(".department-item")
      .filter({ hasText: "스크랜턴 개발팀" })
      .click();
    await page
      .getByRole("button", { name: "팀원 추가", exact: true })
      .first()
      .click();
    await page.getByRole("button", { name: "여성", exact: true }).click();
    await page
      .getByRole("textbox", { name: "팀원 이름", exact: true })
      .fill("서");
    assert.equal(
      await page
        .locator(".suggested-names")
        .getByRole("button", { name: "서연", exact: true })
        .count(),
      1,
    );
    await page
      .locator(".suggested-names")
      .getByRole("button", { name: "서연", exact: true })
      .click();
    assert.equal(
      await page
        .getByRole("textbox", { name: "팀원 이름", exact: true })
        .inputValue(),
      "서연",
    );
    const pickedBefore = await page
      .locator('.style-swatches button[aria-pressed="true"]')
      .getAttribute("aria-label");
    await page
      .getByRole("button", { name: "스타일 다시 뽑기", exact: true })
      .click();
    assert.notEqual(
      await page
        .locator('.style-swatches button[aria-pressed="true"]')
        .getAttribute("aria-label"),
      pickedBefore,
    );
    await page.screenshot({ path: ".test-artifacts/11-character-hiring.png" });
    await page
      .getByRole("button", { name: "팀원 입사시키기", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "업무 대화", exact: true })
      .waitFor();
    const first = await page.evaluate(
      async () => (await window.office.snapshot()).state.members[0],
    );
    assert.equal(first.appearance.gender, "female");
    await page.getByRole("button", { name: "대화 닫기", exact: true }).click();
    await page.evaluate(
      async ({ id, model }) => {
        for (const [name, gender, style, position] of [
          ["민준", "male", 0, "developer"],
          ["하윤", "female", 1, "developer"],
          ["건우", "male", 2, "developer"],
          ["지아", "female", 3, "developer"],
          ["준서", "male", 1, "developer"],
          ["유나", "female", 2, "developer"],
          ["현우", "male", 3, "developer"],
          ["태오", "male", 0, "developer"],
          ["소율", "female", 0, "developer"],
          ["이준", "male", 2, "developer"],
          ["도윤", "male", 3, "manager"],
          ["채원", "female", 1, "accountant"],
        ])
          await window.office.hire(
            id,
            name,
            "개발자",
            model,
            "project",
            position,
            { gender, style },
          );
      },
      { id: d.id, model },
    );
    await page.waitForFunction(
      () => document.querySelectorAll(".person-hitbox").length === 13,
    );
    await snapshotWhen(page, (s) => s.state.members.every((m) => !m.journey));
    await page.getByRole("button", { name: "내 캐릭터", exact: true }).click();
    await page.getByRole("button", { name: "여성", exact: true }).click();
    await page
      .getByRole("button", { name: "Kelly Kapoor", exact: true })
      .click();
    await page
      .getByRole("button", { name: "캐릭터 저장", exact: true })
      .click();
    await snapshotWhen(
      page,
      (s) => s.state.departments[0].owner.appearance.gender === "female",
    );
    // Scrollable zoomed SVG uses actual screen CTM, not unscaled client coordinates.
    async function clickWorld(x, y) {
      const point = await page.locator(".room-art").evaluate(
        (svg, { x, y }) => {
          const screen = () => {
            const p = svg.createSVGPoint();
            p.x = x;
            p.y = y;
            return p.matrixTransform(svg.getScreenCTM());
          };
          const scroller = svg.closest(".scene-scroll"),
            main = document.querySelector(".main-area");
          let p = screen(),
            r = scroller.getBoundingClientRect();
          if (p.y < r.top + 20 || p.y > r.bottom - 20)
            scroller.scrollTop += p.y - (r.top + r.bottom) / 2;
          if (p.x < r.left + 20 || p.x > r.right - 20)
            scroller.scrollLeft += p.x - (r.left + r.right) / 2;
          p = screen();
          if (p.y < 100 || p.y > innerHeight - 60)
            main.scrollTop += p.y - innerHeight / 2;
          p = screen();
          return { x: p.x, y: p.y };
        },
        { x, y },
      );
      await page.mouse.click(point.x, point.y);
    }
    await page.locator(".main-area").evaluate((e) => (e.scrollTop = 0));
    await page.screenshot({ path: ".test-artifacts/12-refined-office.png" });
    await page
      .locator(".room-art")
      .screenshot({ path: ".test-artifacts/13-floorplan.png" });
    await clickWorld(600, 420);
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="player-sprite"]')
          ?.getAttribute("data-moving") === "true",
    );
    // Sample actual animation to ensure no frame travels through collision geometry.
    const trace = [];
    for (let i = 0; i < 90; i++) {
      const p = await page
        .locator('[data-testid="player-sprite"]')
        .evaluate((e) => ({
          x: Number(e.dataset.x),
          y: Number(e.dataset.y),
          moving: e.dataset.moving,
        }));
      trace.push(p);
      if (p.moving === "false") break;
      await page.waitForTimeout(80);
    }
    const { isWalkable } = require("../dist-electron/layout.js");
    trace.forEach((p) => assert.ok(isWalkable(p), JSON.stringify(p)));
    let s = await page.evaluate(() => window.office.snapshot());
    assert.ok(
      Math.hypot(
        s.state.departments[0].owner.location.x - 600,
        s.state.departments[0].owner.location.y - 420,
      ) < 3,
    );
    await clickWorld(500, 620);
    await page.waitForTimeout(150);
    assert.equal(
      await page
        .locator('[data-testid="player-sprite"]')
        .getAttribute("data-moving"),
      "false",
    );
    assert.match(
      await page.locator(".world-instructions").innerText(),
      /빈 바닥/,
    );
    // Change zoom and navigate into Michael's office through the door.
    await page.getByRole("button", { name: "확대", exact: true }).click();
    await clickWorld(420, 280);
    await snapshotWhen(
      page,
      (s) => {
        const p = s.state.departments[0].owner.location;
        return Math.hypot(p.x - 420, p.y - 280) < 3;
      },
      15000,
    );
    const savedPoint = (await page.evaluate(() => window.office.snapshot()))
      .state.departments[0].owner.location;
    await page
      .getByRole("button", { name: "대표 캐릭터 내 메모 열기", exact: true })
      .click();
    await page
      .getByRole("textbox", { name: "부서 전용 메모", exact: true })
      .fill("Conference Room을 대표실로. 새로운 주간 목표.");
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await page.getByRole("button", { name: "메모 닫기", exact: true }).click();
    const second = await page.evaluate(
      (project) => window.office.createDepartment("두 번째 부서", project),
      project,
    );
    await page
      .locator(".department-item")
      .filter({ hasText: "두 번째 부서" })
      .click();

    assert.equal(
      await page
        .locator('[data-testid="player-sprite"]')
        .getAttribute("data-y"),
      "190.0",
    );
    s = await page.evaluate(() => window.office.snapshot());
    assert.equal(
      s.state.departments.find((v) => v.id === second.id).owner.appearance
        .gender,
      "female",
    );
    await page
      .locator(".department-item")
      .filter({ hasText: "스크랜턴 개발팀" })
      .click();
    assert.ok(
      Math.abs(
        Number(
          await page
            .locator('[data-testid="player-sprite"]')
            .getAttribute("data-x"),
        ) - 85,
      ) < 3,
    );
    await page.waitForFunction(() => {
      const p = document.querySelector('[data-testid="player-sprite"]');
      return (
        p?.getAttribute("data-moving") === "false" &&
        p?.getAttribute("data-x") === "820.0"
      );
    });
    await app.close();
    app = await electron.launch({ args: ["."], env });
    page = await app.firstWindow();
    await snapshotWhen(page, (s) => s.state.departments.length === 2);
    s = await page.evaluate(() => window.office.snapshot());
    const restored = s.state.departments.find((v) => v.id === d.id);
    assert.deepEqual(restored.owner.location, { x: 820, y: 260 });
    assert.deepEqual(restored.owner.appearance, { gender: "female", style: 3 });
    assert.equal(
      restored.note.text,
      "Conference Room을 대표실로. 새로운 주간 목표.",
    );
    assert.equal(s.state.members.length, 13);
    assert.deepEqual(s.state.members[0].appearance, first.appearance);
    assert.deepEqual(errors, []);
    console.log(
      "PASS: gender and filtered names, random styles, all 13 seats, owner customization, collision-free animated clicks, zoom transform, department isolation, notes and restart persistence.",
    );
    console.log("Test data:", root);
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
