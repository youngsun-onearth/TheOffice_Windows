const { _electron: electron } = require('./test-electron.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const turns = Number(process.env.OFFICE_PERF_TURNS || 8);
  assert.ok(Number.isInteger(turns) && turns >= 1 && turns <= 24, '업무 수는 1~24여야 합니다.');
  fs.mkdirSync('.test-artifacts', { recursive: true });
  const root = fs.mkdtempSync(path.resolve('.test-artifacts', 'concurrency-'));
  const project = path.join(root, 'project'), data = path.join(root, 'data');
  fs.mkdirSync(project); fs.mkdirSync(data);
  const stub = path.join(root, 'codex-stub');
  fs.writeFileSync(stub, `#!/usr/bin/env node
const fs = require('node:fs'), root = ${JSON.stringify(root)};
const send = message => process.stdout.write(JSON.stringify(message) + '\\n');
let starts = 0;
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const msg = JSON.parse(line);
  if (msg.id === undefined) return;
  let result = {};
  if (msg.method === 'model/list') result = { data: [{ id: 'test', model: 'test', displayName: 'Test', isDefault: true }] };
  if (msg.method === 'account/read') result = { account: { type: 'chatgpt', email: 'fixture@local' } };
  if (msg.method === 'thread/resume') result = { thread: { id: msg.params.threadId } };
  if (msg.method === 'thread/start') result = { thread: { id: 'thread-' + ++starts } };
  if (msg.method === 'turn/start') {
    const threadId = msg.params.threadId, turnId = 'turn-' + threadId, itemId = 'answer-' + threadId;
    result = { turn: { id: turnId } };
    let tick = 0;
    let answer = '';
    const timer = setInterval(() => {
      if (!fs.existsSync(root + '/ready') && !fs.existsSync(root + '/stop')) return;
      const delta = (tick === 0 ? '### 동시 업무 응답\\n\\n' : '') + '작업 조각 ' + tick + ' **결과**\\n\\n';
      answer += delta;
      send({ method: 'item/agentMessage/delta', params: { threadId, turnId, itemId, delta } });
      if (++tick < 145 && !fs.existsSync(root + '/stop')) return;
      clearInterval(timer);
      const item = { id: itemId, type: 'agentMessage', phase: 'final_answer', text: answer + '동시 업무 결과 완성' };
      send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed', items: [item] } } });
    }, 35);
    fs.appendFileSync(root + '/started', threadId + '\\n');
  }
  send({ id: msg.id, result });
});`, { mode: 0o755 });
  const now = Date.now();
  const departments = ['a', 'b', 'c'].map(id => ({ id, name: '모의 부서 ' + id, projectPath: project, createdAt: now, owner: { name: '대표', color: 0 }, note: { text: '', updatedAt: null } }));
  const note = '기존 업무 보고입니다. '.repeat(245);
  function member(index, retired) {
    const id = 'member-' + index;
    const history = `### 보고 ${index}\n\n` + (index ? note : '진행 기록입니다. **요약**\n\n'.repeat(12));
    return { id, name: '모의 팀원 ' + index, seat: index % 8,
      departmentId: departments[Math.floor(index / 8) % 3].id, position: 'developer',
      role: '개발', model: 'test', access: 'project', generation: 1, status: 'idle', instructionCount: 0,
      createdAt: now, ...(retired ? { archivedAt: now } : {}),
      messages: Array.from({ length: 110 }, (_, i) => ({ id: id + '-' + i, role: i % 2 ? 'assistant' : 'user', at: now, running: false, text: history + i })),
    };
  }
  const members = Array.from({ length: 24 }, (_, i) => member(i, false));
  const archives = Array.from({ length: 17 }, (_, i) => member(i + 24, true));
  const initial = { version: 1, members, archives, departments, activities: [], codexPath: stub, officeProject: project };
  const stateFile = path.join(data, 'office.json');
  fs.writeFileSync(stateFile, JSON.stringify(initial, null, 2));
  const initialBytes = fs.statSync(stateFile).size;
  const executablePath = process.env.OFFICE_TEST_APP;
  const app = await electron.launch({ executablePath, args: executablePath ? [] : ['.'], env: {
    ...process.env, PIXEL_OFFICE_DATA: data, PIXEL_OFFICE_DESKTOP_IPC: path.join(root, 'no.sock'),
  } });
  try {
    app.process().stderr?.on('data', data => { if (/Office turn:/.test(String(data))) process.stderr.write(data); });
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await app.evaluate(async ({ BrowserWindow }, stateFile) => {
      const fs = process.getBuiltinModule('node:fs');
      const { monitorEventLoopDelay } = process.getBuiltinModule('node:perf_hooks');
      const web = BrowserWindow.getAllWindows()[0].webContents;
      const gaps = monitorEventLoopDelay({ resolution: 10 });
      const send = web.send.bind(web);
      const counts = {};
      let commits = 0, watching = false;
      const rename = fs.renameSync;
      fs.renameSync = (from, to) => {
        const result = rename(from, to);
        if (watching && to === stateFile) commits++;
        return result;
      };
      web.send = (topic, ...args) => { if (watching) counts[topic] = (counts[topic] || 0) + 1; return send(topic, ...args); };
      globalThis.sample = {
        start() { watching = true; gaps.enable(); },
        stop() { watching = false; fs.renameSync = rename; web.send = send; gaps.disable(); return { counts, commits, p95: gaps.percentile(95) / 1e6, p99: gaps.percentile(99) / 1e6, max: gaps.max / 1e6 }; },
      };
    }, stateFile);
    for (let probe = 0; ; probe++) {
      const status = await page.evaluate(async () => (await window.office.snapshot()).connection);
      if (status.status === 'connected') break;
      if (probe === 65) throw new Error('모의 연결 시간 초과: ' + JSON.stringify(status));
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    await page.locator('.department-item').filter({ hasText: '모의 부서 a' }).click();
    await page.getByRole('button', { name: '모의 팀원 0 대화 열기', exact: true }).first().click();
    await page.waitForFunction(() => document.querySelectorAll('.message').length >= 110);
    await app.evaluate(() => globalThis.sample.start());
    const viewSample = page.evaluate(() => new Promise(resolve => {
      const delays = [];
      const tasks = [];
      const observer = new PerformanceObserver(list => tasks.push(...list.getEntries().map(entry => entry.duration)));
      observer.observe({ type: 'longtask' });
      let last = performance.now();
      const timer = setInterval(() => {
        const now = performance.now();
        delays.push(now - last);
        last = now;
      }, 16);
      setTimeout(() => {
        clearInterval(timer);
        observer.disconnect();
        delays.sort((a, b) => a - b);
        resolve({ p95: delays[Math.floor(delays.length * .95)], p99: delays[Math.floor(delays.length * .99)], max: delays.at(-1), longTasks: tasks.length });
      }, 8500);
    })).catch(error => ({ error: error.message }));
    await page.evaluate(numberOfTurns => {
      window.fixtureWork = Promise.all(Array.from({ length: numberOfTurns }, (_, i) => window.office.send('member-' + i, '격리된 동시 업무')));
      window.fixtureWork.catch(console.error);
    }, turns);
    await page.evaluate(() => window.fixtureWork);
    for (let probe = 0; probe < 240; probe++) {
      if (fs.existsSync(path.join(root, 'started')) && fs.readFileSync(path.join(root, 'started'), 'utf8').trim().split('\n').length === turns) break;
      if (probe === 239) throw new Error('동시 업무 시작 시간 초과');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    fs.writeFileSync(path.join(root, 'ready'), '');
    const renderer = await viewSample;
    assert.ok(!renderer.error, renderer.error);
    const main = await app.evaluate(() => globalThis.sample.stop());
    await page.getByText('동시 업무 결과 완성').waitFor();
    let snapshot;
    for (let probe = 0; ; probe++) {
      snapshot = await page.evaluate(() => window.office.snapshot());
      if (snapshot.state.members.every(member => member.status === 'idle')) break;
      if (probe === 50) throw new Error('동시 업무 종료 시간 초과');
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    for (const [index, previous] of initial.members.entries()) {
      const member = snapshot.state.members.find(item => item.id === previous.id);
      assert.equal(member.status, 'idle');
      assert.deepEqual(member.messages.slice(0, previous.messages.length), previous.messages);
      if (index < turns)
        assert.match(member.messages.at(-1).text, /작업 조각 144[\s\S]+동시 업무 결과 완성/);
    }
    for (const [index, archive] of snapshot.state.archives.entries()) assert.deepEqual(archive.messages, archives[index].messages);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ initialBytes, renderer, main, simultaneousTurns: turns }));
  } finally {
    fs.writeFileSync(path.join(root, 'stop'), '');
    await app.close();
  }
  const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  for (const member of saved.members.slice(0, turns)) {
    assert.equal(member.messages.at(-1).phase, 'final_answer');
    assert.match(member.messages.at(-1).text, /작업 조각 144[\s\S]+동시 업무 결과 완성/);
  }
  assert.equal(saved.archives.length, archives.length);
  fs.rmSync(root, { recursive: true });
}

main().catch(error => { console.error(error); process.exitCode = 1; });
