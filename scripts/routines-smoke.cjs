const { _electron: electron } = require('./test-electron.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function waitForState(page, predicate) {
  for (let i = 0; i < 200; i++) {
    const { state } = await page.evaluate(() => window.office.snapshot());
    if (predicate(state)) return state;
    await page.waitForTimeout(50);
  }
  throw new Error('Timed out waiting for routine state');
}

async function editorLayout(dialog) {
  const layout = await dialog.evaluate(el => {
    const panel = el.getBoundingClientRect();
    const list = el.querySelector('.routine-list');
    const controls = [...el.querySelectorAll('h2, form input, form textarea, form button')];
    return {
      width: panel.width,
      height: panel.height,
      inWindow: panel.top >= 0 && panel.left >= 0 && panel.bottom <= innerHeight && panel.right <= innerWidth,
      clipped: controls.filter(control => {
        const rect = control.getBoundingClientRect();
        return rect.width === 0 || rect.height === 0 ||
          rect.top < panel.top || rect.bottom > panel.bottom || rect.left < panel.left || rect.right > panel.right;
      }).map(control => control.textContent.trim() || control.type),
      scrolls: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1,
      listScrollable: !!list && list.scrollHeight > list.clientHeight + 1,
    };
  });
  assert.equal(layout.inWindow, true, JSON.stringify(layout));
  assert.deepEqual(layout.clipped, []);
  assert.equal(layout.scrolls, false, JSON.stringify(layout));
  return layout;
}

async function main() {
  const root = fs.mkdtempSync(path.join(process.cwd(), '.test-artifacts/routines-ui-'));
  const data = path.join(root, 'data');
  const project = path.join(root, 'project');
  const codexPath = path.join(root, 'codex-stub');
  const turnLog = path.join(root, 'turns');
  for (const dir of [data, project]) fs.mkdirSync(dir);
  fs.writeFileSync(codexPath, `#!/usr/bin/env node
const fs = require('node:fs');
const send = value => process.stdout.write(JSON.stringify(value) + '\\n');
let turn = 0;
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  let result = {};
  if (method === 'model/list') result = { data: [{ id: 'test', model: 'test', displayName: 'Test' }], nextCursor: null };
  if (method === 'account/read') result = { account: { type: 'chatgpt', email: 'routines@test.invalid' } };
  if (method === 'thread/start') result = { thread: { id: 'thread-' + turn } };
  if (method === 'thread/resume') result = { thread: { id: params.threadId } };
  if (method === 'turn/start') {
    const turnId = 'turn-' + (++turn);
    const threadId = params.threadId;
    result = { turn: { id: turnId } };
    fs.appendFileSync(${JSON.stringify(turnLog)}, JSON.stringify({ threadId, text: params.input[0].text }) + '\\n');
    setTimeout(() => {
      send({ method: 'item/completed', params: { threadId, turnId, item: { id: 'answer-' + turnId, type: 'agentMessage', text: '루틴 결과를 기록했습니다.', phase: 'final_answer' } } });
      send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed' } } });
    }, 140);
  }
  send({ id, result });
});`, { mode: 0o755 });
  const at = Date.now();
  const formatDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' });
  const today = formatDay.format(at);
  const yesterday = formatDay.format(at - 86_400_000);
  const department = { id: 'dept', name: '루틴 검증 부서', projectPath: project, color: '#73866b', createdAt: at };
  const member = (id, name, seat, routines) => ({
    id, name, seat, departmentId: department.id, position: 'developer', role: '개발자', color: 0,
    generation: 1, status: 'idle', model: 'test', access: 'project',
    createdAt: at, instructionCount: 0, hasOnboarded: true, threadId: 'thread-' + id, messages: [], routines,
  });
  fs.writeFileSync(path.join(data, 'office.json'), JSON.stringify({
    version: 1, departments: [department],
    members: [
      member('first', '루틴 담당', 0, [{ id: 'catch-up', time: '00:00', text: '실행 시 오늘 루틴', enabled: true, lastRunDay: yesterday }]),
      member('second', '별도 담당', 1, [{ id: 'done', time: '00:00', text: '오늘 이미 실행한 루틴', enabled: true, lastRunDay: today }]),
      member('layout', '여러 루틴 담당', 2, Array.from({ length: 18 }, (_, index) => ({
        id: 'layout-' + index, time: '09:00', text: `레이아웃 검증 업무 ${index + 1} · ${'긴 업무 지시 '.repeat(18)}`,
        enabled: false, lastRunDay: yesterday,
      }))),
    ],
    archives: [], activities: [], officeProject: project, codexPath,
  }));
  const executablePath = process.env.OFFICE_TEST_APP;
  const launch = () => electron.launch({
    executablePath, args: executablePath ? [] : ['.'],
    env: { ...process.env, PIXEL_OFFICE_DATA: data, PIXEL_OFFICE_DESKTOP_IPC: path.join(root, 'unused.sock') },
  });
  const turns = () => fs.readFileSync(turnLog, 'utf8').trim().split('\n').map(JSON.parse);
  const open = async (page, who) => {
    await page.locator('.department-item').filter({ hasText: department.name }).click();
    await page.getByRole('button', { name: who + ' 대화 열기', exact: true }).click();
    await page.getByRole('button', { name: '루틴', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: who + ' · 매일 루틴' });
    await dialog.waitFor();
    return dialog;
  };

  let app = await launch();
  try {
    let page = await app.firstWindow();
    await waitForState(page, state => state.members[0].workLogs?.[0]?.status === 'completed');
    let dialog = await open(page, '여러 루틴 담당');
    const large = await editorLayout(dialog);
    assert.equal(large.listScrollable, true);
    const textarea = dialog.getByLabel('루틴 업무 지시');
    await textarea.fill('창 크기를 줄여도 유지해야 할 초안');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(640, 540));
    await page.waitForFunction(() => innerWidth <= 640 && innerHeight <= 540);
    const small = await editorLayout(dialog);
    assert.ok(small.width < large.width && small.height < large.height, JSON.stringify({ large, small }));
    assert.equal(small.listScrollable, true);
    assert.equal(await textarea.inputValue(), '창 크기를 줄여도 유지해야 할 초안');
    await dialog.screenshot({ path: path.join(root, 'routine-create-small.png'), animations: 'disabled' });
    await dialog.getByRole('listitem').last().getByRole('button', { name: '수정', exact: true }).click();
    assert.match(await textarea.inputValue(), /^레이아웃 검증 업무 18/);
    assert.equal((await editorLayout(dialog)).listScrollable, true);
    await dialog.getByRole('button', { name: '루틴 삭제', exact: true }).click();
    await editorLayout(dialog);
    await dialog.screenshot({ path: path.join(root, 'routine-edit-small.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1510, 980));

    assert.equal(turns().length, 1);
    assert.match(turns()[0].text, /^실행 시 오늘 루틴/);
    dialog = await open(page, '루틴 담당');
    assert.match(await dialog.innerText(), new RegExp(`최근 자동 시작 ${today}`));
    await dialog.getByLabel('실행 시각').fill('00:00');
    await dialog.getByLabel('루틴 업무 지시').fill('앱 실행 중 추가한 루틴');
    await dialog.getByRole('button', { name: '루틴 저장' }).click();
    await waitForState(page, state => state.members[0].workLogs?.[1]?.status === 'completed');
    const live = dialog.getByRole('listitem').filter({ hasText: '앱 실행 중 추가한 루틴' });
    await live.getByRole('button', { name: '수정' }).click();
    await dialog.getByLabel('루틴 업무 지시').fill('수정 후에도 오늘은 중복 실행하지 않음');
    await dialog.getByLabel('자동 실행').uncheck();
    await dialog.getByRole('button', { name: '루틴 저장' }).click();
    await dialog.getByText('일시 정지', { exact: false }).waitFor();
    await dialog.screenshot({ path: path.join(root, 'routine-settings.png') });
    await dialog.getByRole('button', { name: '닫기', exact: true }).click();
    await page.getByText('자동 루틴', { exact: true }).first().waitFor();
    dialog = await open(page, '별도 담당');
    assert.equal(await dialog.getByRole('listitem').count(), 1);
    assert.doesNotMatch(await dialog.innerText(), /실행 시 오늘 루틴/);
    await dialog.getByRole('button', { name: '수정' }).click();
    await dialog.getByRole('button', { name: '루틴 삭제' }).click();
    await dialog.getByRole('button', { name: '삭제 확인' }).click();
    await waitForState(page, state => state.members[1].routines?.length === 0);
    await dialog.getByRole('list', { name: '설정된 루틴' }).waitFor({ state: 'hidden' });
    assert.ok((await editorLayout(dialog)).width < large.width);
    assert.equal(turns().length, 2);

    await app.close();
    app = await launch();
    page = await app.firstWindow();
    dialog = await open(page, '루틴 담당');
    assert.equal(await dialog.getByRole('listitem').count(), 2);
    await dialog.getByText('일시 정지', { exact: false }).waitFor();
    await dialog.getByRole('listitem').filter({ hasText: '수정 후에도' }).getByRole('button', { name: '수정' }).click();
    await dialog.getByLabel('자동 실행').check();
    await dialog.getByRole('button', { name: '루틴 저장' }).click();
    await waitForState(page, state => state.members[0].routines.every(routine => routine.enabled));
    await page.waitForTimeout(1200);
    assert.equal(turns().length, 2);
    console.log('PASS: routine create/edit fit the minimum window, long lists scroll independently, and startup and restart scheduling still work');
  } finally {
    await app.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
