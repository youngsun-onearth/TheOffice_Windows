// Uses the installed Codex CLI and its existing login; all Office data is isolated.
const { _electron: electron } = require('./test-electron.cjs');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function waitState(page, predicate, timeout = 120000) {
  const end = Date.now() + timeout;
  let state;
  while (Date.now() < end) {
    state = await page.evaluate(() => window.office.snapshot());
    if (predicate(state)) return state;
    await page.waitForTimeout(100);
  }
  throw new Error('Local verification timed out: ' + JSON.stringify({
    connection: state?.connection.status,
    error: state?.connection.error,
    members: state?.state.members.map(m => ({status:m.status, error:m.error})),
  }));
}

(async () => {
  const artifacts = path.resolve('.test-artifacts');
  fs.mkdirSync(artifacts, {recursive:true});
  const root = fs.mkdtempSync(path.join(artifacts, 'local-pc-'));
  const project = path.join(root, '한글 공백 작업 폴더');
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, 'README.md'), '# Pixel Office local verification\n', 'utf8');
  const env = {...process.env, PIXEL_OFFICE_DATA:path.join(root, 'data'),
    PIXEL_OFFICE_DESKTOP_IPC:process.platform === 'win32' ? '\\\\.\\pipe\\pixel-office-local-' + process.pid : path.join(root, 'unused.sock')};
  // Simulate a desktop launch, where editor extensions are absent from PATH.
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === 'path') env[key] = env[key].split(path.delimiter).filter(p => !/[\\/]extensions[\\/]openai\.chatgpt-/.test(p)).join(path.delimiter);
  }
  delete env.CODEX_CLI_PATH;
  delete env.PIXEL_OFFICE_DEV;
  const launch = () => electron.launch({executablePath:process.env.OFFICE_TEST_APP,
    args:process.env.OFFICE_TEST_APP ? [] : [path.resolve('.')], env});
  let application = await launch();
  const errors = [];
  try {
    let page = await application.firstWindow();
    page.on('pageerror', error => errors.push(error.message));
    const state = await waitState(page, s => s.connection.status !== 'connecting');
    assert.equal(state.connection.status, 'connected', state.connection.error);
    assert.ok(state.connection.models.length > 0);
    console.log('PASS: installed Codex detected without editor PATH; account and model catalog connected');
    const member = await page.evaluate(async project => {
      await window.office.setOfficeProject(project);
      const department = await window.office.createDepartment('현재 PC 실행 검증', project);
      const state = await window.office.snapshot();
      const model = state.connection.models.find(m => m.isDefault) || state.connection.models[0];
      return window.office.hire(department.id, '실행 검증 담당', '개발 환경 검증', model.model, 'read-only');
    }, project);
    await waitState(page, s => s.state.members.every(m => !m.journey));
    await page.getByRole('button', {name:'실행 검증 담당 대화 열기', exact:true}).click();
    await page.getByRole('textbox', {name:'업무 지시', exact:true}).fill('현재 작업 폴더의 README.md를 읽고 제목을 그대로 한 줄로 답하세요. 파일을 수정하지 마세요.');
    await page.getByRole('button', {name:'업무 지시 보내기', exact:true}).click();
    const result = await waitState(page, s => s.state.members[0]?.status === 'error' ||
      (s.state.members[0]?.instructionCount === 1 && s.state.members[0]?.status === 'idle'));
    const worker = result.state.members.find(m => m.id === member.id);
    assert.equal(worker.status, 'idle', worker.error);
    const messages = await page.evaluate(id => window.office.readConversation(id), member.id);
    assert.ok(messages.some(m => m.role === 'assistant' && m.text.includes('Pixel Office local verification')),
      'The installed Codex must read the README and return its title');
    await page.screenshot({path:path.join(artifacts, 'local-pc-verified.png')});
    const threadId = worker.threadId;
    assert.ok(threadId);
    assert.ok((await page.evaluate(() => window.office.roleProfiles())).length > 0);
    console.log('PASS: Korean/space workspace, actual read-only Codex task, streamed reply and bundled role profiles');
    await page.getByRole('button', {name:'건물 전체', exact:true}).click();
    await page.locator('.building-overview').waitFor();
    await page.waitForFunction(() => !!document.querySelector('.building-canvas, .building-model-message'), null, {polling:100});
    await page.screenshot({path:path.join(artifacts, 'local-pc-building.png')});
    console.log('PASS: building view rendered');
    await application.close();
    application = await launch();
    page = await application.firstWindow();
    const restored = await waitState(page, s => s.connection.status === 'connected' && s.state.members.length === 1);
    assert.equal(restored.state.members[0].threadId, threadId);
    assert.equal(restored.state.departments[0].projectPath, fs.realpathSync(project));
    assert.deepEqual(errors, []);
    console.log('PASS: office state, workspace and conversation session persist after restart; no renderer errors');
    console.log('Verification data:', root);
  } finally { await application.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
