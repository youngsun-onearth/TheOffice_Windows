const { _electron: electron } = require('./test-electron.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function main() {
  const root = fs.mkdtempSync(path.join(process.cwd(), '.test-artifacts/links-ui-'));
  const data = path.join(root, 'data');
  const project = path.join(root, 'project');
  const folder = path.join(project, '업무 폴더 #1');
  const file = path.join(folder, '결과 보고.md');
  const bundle = path.join(project, 'Pixel Office.app');
  const codexPath = path.join(root, 'codex-stub');
  for (const dir of [data, folder, bundle]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, '# 결과 보고');
  fs.writeFileSync(codexPath, `#!/usr/bin/env node
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { id, method } = JSON.parse(line);
  if (id === undefined) return;
  let result = {};
  if (method === 'model/list') result = { data: [], nextCursor: null };
  if (method === 'account/read') result = { account: null };
  process.stdout.write(JSON.stringify({ id, result }) + '\\n');
});`, { mode: 0o755 });
  const at = Date.now();
  const text = [
    '[웹 사이트](https://example.invalid/work?q=done#result)',
    'https://example.invalid/autolink',
    `[절대 폴더](<${folder}>)`,
    `[파일 URL 폴더](${pathToFileURL(folder).href})`,
    '[상대 폴더](<./업무 폴더 #1>)',
    `[줄 번호 링크](<${file}:4:2>)`,
    '[앱 패키지](<./Pixel Office.app>)',
    '[없는 폴더](./missing)',
    '[원격 파일](file://example.invalid/Users/test)',
    '[사용자 지정 프로토콜](custom:action)',
  ].join('\n\n');
  const department = { id: 'dept', name: '링크 검증 부서', projectPath: project, color: '#73866b', createdAt: at };
  const member = {
    id: 'tester', name: '링크 담당', departmentId: department.id, seat: 0, position: 'developer',
    role: '개발자', color: 0, generation: 1, status: 'idle', model: 'test', access: 'project',
    createdAt: at, instructionCount: 0, hasOnboarded: true,
    messages: [{ id: 'answer', role: 'assistant', at, text, phase: 'final_answer' }],
  };
  fs.writeFileSync(path.join(data, 'office.json'), JSON.stringify({
    version: 1, departments: [department], members: [member], archives: [], activities: [],
    officeProject: project, codexPath,
  }));

  const executablePath = process.env.OFFICE_TEST_APP;
  const app = await electron.launch({
    executablePath,
    args: executablePath ? [] : ['.'],
    env: { ...process.env, PIXEL_OFFICE_DATA: data, PIXEL_OFFICE_DESKTOP_IPC: path.join(root, 'unused.sock') },
  });
  try {
    await app.evaluate(({ shell }) => {
      globalThis.linkOpens = [];
      shell.openExternal = async url => { globalThis.linkOpens.push(['browser', url]); };
      shell.openPath = async folder => { globalThis.linkOpens.push(['folder', folder]); return ''; };
      shell.showItemInFolder = file => { globalThis.linkOpens.push(['reveal', file]); };
    });
    const page = await app.firstWindow();
    const initialURL = page.url();
    await page.locator('.department-item').filter({ hasText: department.name }).click();
    await page.getByRole('button', { name: '링크 담당 대화 열기', exact: true }).click();
    const chat = page.locator('.resizable-chat');
    const link = name => chat.getByRole('link', { name, exact: true });
    await link('웹 사이트').click();
    await link('https://example.invalid/autolink').click({ button: 'middle' });
    await link('절대 폴더').click();
    await link('파일 URL 폴더').press('Enter');
    await link('상대 폴더').click();
    await link('줄 번호 링크').click();
    await link('앱 패키지').click();
    await link('없는 폴더').click();
    await chat.getByRole('alert').filter({ hasText: '링크의 파일이나 폴더를 찾을 수 없습니다.' }).waitFor();
    await link('원격 파일').click();
    await chat.getByRole('alert').filter({ hasText: '이 Mac의 파일 주소를 확인해 주세요.' }).waitFor();
    assert.equal(await link('사용자 지정 프로토콜').count(), 0);
    assert.equal(await chat.getByText('사용자 지정 프로토콜', { exact: true }).count(), 1);
    assert.equal(page.url(), initialURL);
    assert.deepEqual(await app.evaluate(() => globalThis.linkOpens), [
      ['browser', 'https://example.invalid/work?q=done#result'],
      ['browser', 'https://example.invalid/autolink'],
      ['folder', fs.realpathSync(folder)],
      ['folder', fs.realpathSync(folder)],
      ['folder', fs.realpathSync(folder)],
      ['reveal', file],
      ['reveal', bundle],
    ]);
    await page.screenshot({ path: path.join(root, 'chat-links.png') });
    console.log('PASS: chat links open the browser or Finder, with mouse and keyboard support, path variants, and visible errors');
  } finally {
    await app.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
