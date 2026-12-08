const { _electron: electron } = require('./test-electron.cjs');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function wait(page, predicate) {
  for (let i = 0; i < 800; i++) {
    const snapshot = await page.evaluate(() => window.office.snapshot());
    if (predicate(snapshot)) return snapshot;
    await page.waitForTimeout(50);
  }
  throw new Error('work result UI timeout');
}

(async () => {
  const root = fs.mkdtempSync(path.join(process.cwd(), '.test-artifacts/work-results-'));
  const data = path.join(root, 'data');
  const project = path.join(root, 'project');
  const stub = path.join(root, 'codex-stub');
  fs.mkdirSync(data);
  fs.mkdirSync(project);
  fs.writeFileSync(stub, `#!/usr/bin/env node
const fs = require('node:fs');
const root = ${JSON.stringify(root)};
let sequence = 0;
const held = new Map();
const send = message => process.stdout.write(JSON.stringify(message) + '\\n');
const complete = (thread, id, text, status = 'completed') => {
  send({method:'item/completed',params:{threadId:thread,turnId:id,item:{id:'a-'+id,type:'agentMessage',text,phase:'final_answer'}}});
  send({method:'turn/completed',params:{threadId:thread,turn:{id,status}}});
};
require('node:readline').createInterface({input:process.stdin}).on('line', line => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  let result = {};
  if (message.method === 'model/list') result = {data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};
  if (message.method === 'account/read') result = {account:{type:'chatgpt',email:'isolated@test'}};
  if (message.method === 'thread/start') result = {thread:{id:'thread-'+(++sequence)}};
  if (message.method === 'thread/resume') result = {thread:{id:message.params.threadId}};
  if (message.method === 'turn/start') {
    const thread = message.params.threadId;
    const id = 'turn-'+(++sequence);
    result = {turn:{id}};
    const timer = setInterval(() => {
      const file = root + '/finish-' + thread;
      if (!fs.existsSync(file)) return;
      const text = fs.readFileSync(file,'utf8');
      fs.unlinkSync(file);
      clearInterval(timer);
      held.delete(thread);
      complete(thread,id,text);
    },30);
    held.set(thread,{id,timer});
  }
  if (message.method === 'turn/interrupt') {
    const current = held.get(message.params.threadId);
    if (current) {
      clearInterval(current.timer);
      held.delete(message.params.threadId);
      setTimeout(() => complete(message.params.threadId,current.id,'업무를 중단했습니다.','interrupted'),10);
    }
  }
  send({id:message.id,result});
});
`, {mode:0o755});
  fs.writeFileSync(path.join(data,'office.json'), JSON.stringify({version:1,departments:[],members:[],archives:[],activities:[],codexPath:stub}));
  const env = {...process.env,PIXEL_OFFICE_DATA:data,PIXEL_OFFICE_DESKTOP_IPC:path.join(root,'unused-desktop.sock')};
  delete env.ELECTRON_RUN_AS_NODE;
  const launch = () => electron.launch({executablePath:process.env.OFFICE_TEST_APP,args:process.env.OFFICE_TEST_APP?[]:['.'],env});
  let app = await launch();
  let page;
  try {
    page = await app.firstWindow();
    page.setDefaultTimeout(15000);
    await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1510,1100));
    await wait(page,s=>s.connection.models.length>0);
    const openBuilding = async () => {
      await page.getByRole('button',{name:'건물 전체',exact:true}).click();
      await page.getByText('3D 건물을 불러오는 중입니다.',{exact:true}).waitFor({state:'hidden',timeout:60000});
    };
    const floors = () => page.getByRole('list',{name:'Office 층별 현황'});
    const floor = number => floors().locator(`[data-floor="${number}"] button`);
    const floorNumbers = () => floors().locator('[data-floor]').evaluateAll(items=>items.map(item=>Number(item.dataset.floor)));
    await openBuilding();
    assert.deepEqual(await floorNumbers(),[3,2,1]);
    assert.equal(await floor(2).isDisabled(),true);
    await floor(3).click();
    await page.getByRole('dialog',{name:'신사업 본부 · 아이디어 캐비닛'}).waitFor();
    await page.getByRole('button',{name:'신사업 본부 · 아이디어 캐비닛 닫기'}).click();
    const setup = await page.evaluate(async project => {
      const d = await window.office.createDepartment('결과 표시 부서',project);
      const a = await window.office.hire(d.id,'완료 담당','개발','test','project','developer',{gender:'male',style:0},undefined,undefined,0);
      const b = await window.office.hire(d.id,'확인 담당','개발','test','project','developer',{gender:'female',style:1},undefined,undefined,3);
      const c = await window.office.hire(d.id,'중단 담당','개발','test','project','developer',{gender:'male',style:4},undefined,undefined,6);
      await window.office.createDepartment('신사업 본부',project);
      const interactive = await window.office.createDepartment('인터랙티브 제작 본부',project);
      const guest = await window.office.hire(interactive.id,'2층 실제 담당','기획','test','project','developer',{gender:'female',style:3},undefined,undefined,5);
      await window.office.createDepartment('다른 부서',project);
      return {a,b,c,guest};
    },project);
    await wait(page,s=>s.state.members.every(m=>!m.journey));
    const workers = [setup.a,setup.b,setup.c];
    const workAssigned = (state, condition) => workers.every(worker => condition(state.state.members.find(member=>member.id===worker.id)));
    assert.deepEqual(await floorNumbers(),[5,4,3,2,1]);
    assert.match(await floor(5).getAttribute('aria-label'),/^5층 신사업 본부/);
    assert.match(await floor(4).getAttribute('aria-label'),/^4층 다른 부서/);
    const later = await page.evaluate(project=>window.office.createDepartment('새 부서 검증',project),project);
    await floor(6).waitFor();
    assert.match(await floor(6).getAttribute('aria-label'),/^6층 신사업 본부/);
    assert.match(await floor(5).getAttribute('aria-label'),/^5층 새 부서 검증/);
    await page.evaluate(id=>window.office.deleteDepartment(id),later.id);
    await floor(6).waitFor({state:'detached'});
    await floor(1).click();
    await page.getByRole('heading',{name:'회사 라운지',exact:true}).waitFor();
    await page.evaluate(() => window.office.hireLoungeGuard({gender:'male',style:2}));
    await page.locator('[data-lounge-guard][data-phase="seated"]').waitFor();
    for (const fixture of ['sofa-west', 'sofa-east', 'table', 'desk']) {
      assert.equal(await page.locator(`[data-lounge-object="${fixture}"]`).count(), 1);
    }
    await openBuilding();
    await floor(2).click();
    assert.equal(await page.locator('.floor-meta .floor-chip').textContent(),'2F');
    await openBuilding();
    await floor(3).click();
    assert.equal(await page.locator('.floor-meta .floor-chip').textContent(),'3F');
    await page.evaluate(async members => {for(const m of members) await window.office.send(m.id,'정면 타이핑과 종료 결과 검증');},workers);
    let state = await wait(page,s=>workAssigned(s,m=>m.status==='working'&&!!m.threadId));
    await page.waitForFunction(()=>document.querySelectorAll('.seated-upper-body').length===3);
    const counts = () => page.locator('.department-item').filter({hasText:'결과 표시 부서'}).locator('.department-work-counts');
    assert.equal(await counts().getAttribute('aria-label'),'진행 중 3명, 완료 미확인 0명, 확인 필요 0명');
    assert.equal(await page.locator('.department-item').filter({hasText:'다른 부서'}).locator('.department-work-counts').getAttribute('aria-label'),'진행 중 0명, 완료 미확인 0명, 확인 필요 0명');
    for(let i=0;i<5;i++) await page.getByRole('button',{name:'확대',exact:true}).click();
    await page.locator('.office-scene').screenshot({path:'.test-artifacts/front-arms-continuous.png'});
    await openBuilding();
    assert.equal(await floor(3).getAttribute('aria-label'),'3층 결과 표시 부서, 진행 중 3명, 완료 미확인 0명, 확인 필요 0명');
    const canvas = page.locator('.building-model[data-ready="true"] canvas[data-yaw]');
    await canvas.waitFor();
    const occupants = page.locator('.building-occupants');
    assert.equal(await occupants.locator('[data-floor="3"][data-seated="true"]').count(),3);
    assert.equal(await occupants.locator(`[data-building-member="${setup.guest.id}"][data-floor="2"][data-seated="false"]`).count(),1);
    assert.equal(await occupants.locator('[data-building-member]').count(),4);
    const viewport = page.getByRole('group',{name:'회전 가능한 Office 건물',exact:true});
    await viewport.scrollIntoViewIfNeeded();
    const bounds = await viewport.boundingBox();
    assert.ok(bounds && bounds.width>300);
    const yaw = await canvas.getAttribute('data-yaw');
    const assertAlignedCards = async () => {
      await page.locator('.building-floors[data-anchored="true"]').waitFor();
      const areas = await floors().locator('li').evaluateAll(items => items.map(item => {
        const label = item.querySelector('button').getBoundingClientRect();
        const leader = item.querySelector('.building-floor-leader').getBoundingClientRect();
        const stage = item.closest('.building-stage').getBoundingClientRect();
        return {top: label.top - stage.top, bottom: label.bottom - stage.top, height: stage.height,
          leaderLeft: leader.left, leaderRight: leader.right, labelLeft: label.left};
      }));
      for (const [index, area] of areas.entries()) {
        assert.ok(area.top >= 0 && area.bottom <= area.height);
        assert.ok(area.leaderLeft < area.labelLeft - 6 && Math.abs(area.leaderRight - area.labelLeft) < 2);
        if (index) assert.ok(area.top > areas[index - 1].bottom, 'adjacent floor labels overlap');
      }
      return areas.map(area => area.top);
    };
    const alignedAtRest = await assertAlignedCards();
    await page.waitForFunction(() => document.querySelectorAll('.building-occupants [data-typing="true"]').length === 3);
    const captureMotion = async () => {
      const first = await canvas.screenshot();
      // Capture time varies across architectures. Jitter the samples to avoid
      // repeatedly landing on the same pose of the two-frame cycle.
      for (const delay of [70, 135, 205, 95, 280]) {
        await page.waitForTimeout(delay);
        if (!(await canvas.screenshot()).equals(first)) return true;
      }
      return false;
    };
    assert.equal(await captureMotion(), true, 'working sprites should update the actual canvas');
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForTimeout(280);
    assert.equal(await captureMotion(), false, 'reduced motion must use the still seated frame');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await viewport.screenshot({path:'.test-artifacts/office-building-working.png',animations:'disabled'});
    const inspectWorker = viewport.locator('.building-model-hover strong');
    for (const [x,y] of [[.44,.52], [.43,.53], [.65,.55], [.65,.57], [.4,.54],
      ...Array.from({length:63}, (_, index) => [.28 + (index % 9) * .048, .485 + Math.floor(index / 9) * .014])]) {
      await page.mouse.move(bounds.x+bounds.width*x,bounds.y+bounds.height*y);
      if (await inspectWorker.isVisible()) break;
    }
    assert.match(await inspectWorker.textContent(),/(완료 담당|확인 담당|중단 담당) · 업무 중/);
    await page.mouse.move(bounds.x+bounds.width*0.31,bounds.y+bounds.height*0.4);
    await page.mouse.down();
    await page.mouse.move(bounds.x+bounds.width*0.66,bounds.y+bounds.height*0.4,{steps:12});
    await page.mouse.up();
    await page.waitForFunction(initial=>document.querySelector('.building-canvas')?.dataset.yaw!==initial,yaw);
    assert.equal(await viewport.isVisible(),true);
    assert.notDeepEqual(await assertAlignedCards(), alignedAtRest, 'card positions should track the rotated floors');
    await viewport.screenshot({path:'.test-artifacts/office-building-rotated.png',animations:'disabled'});
    await page.getByRole('button',{name:'기본 시점',exact:true}).click();
    await page.waitForFunction(initial=>document.querySelector('.building-canvas')?.dataset.yaw===initial,yaw);
    const a = state.state.members.find(m=>m.id===setup.a.id);
    const b = state.state.members.find(m=>m.id===setup.b.id);
    fs.writeFileSync(path.join(root,'finish-'+a.threadId),'수정과 검증을 완료했습니다. 남은 문제는 없습니다.');
    fs.writeFileSync(path.join(root,'finish-'+b.threadId),'코드를 수정했습니다. 실제 브라우저 검증은 미검증입니다.');
    await page.evaluate(id=>window.office.interrupt(id),setup.c.id);
    state = await wait(page,s=>workAssigned(s,m=>m.workResults?.length===1));
    await floors().getByRole('button',{name:'3층 결과 표시 부서, 진행 중 0명, 완료 미확인 1명, 확인 필요 2명',exact:true}).waitFor();
    assert.equal(await occupants.locator('[data-floor="3"][data-seated="true"]').count(),0);
    assert.equal(await captureMotion(), false, 'completed work should leave the building still');
    await page.evaluate(id => window.office.send(id, '다른 층 캐릭터 동시 업무 모션 검증'), setup.guest.id);
    const guest = (await wait(page, snapshot => snapshot.state.members.some(member =>
      member.id === setup.guest.id && member.status === 'working' && !!member.threadId))).state.members.find(member => member.id === setup.guest.id);
    await occupants.locator(`[data-building-member="${setup.guest.id}"][data-floor="2"][data-typing="true"]`).waitFor();
    await floor(2).getAttribute('aria-label').then(label => assert.match(label, /진행 중 1명/));
    assert.equal(await captureMotion(), true, 'motion should render on the second floor independently');
    fs.writeFileSync(path.join(root,'finish-'+guest.threadId),'2층 검증을 완료했습니다.');
    await occupants.locator(`[data-building-member="${setup.guest.id}"][data-floor="2"][data-seated="false"]`).waitFor();
    await page.evaluate(async id => {
      const person = (await window.office.snapshot()).state.members.find(member => member.id === id);
      await window.office.acknowledgeWorkResults(id, person.workResults.map(result => result.id));
    }, setup.guest.id);
    await page.getByRole('region',{name:'Office 건물 전체'}).screenshot({path:'.test-artifacts/office-building-wide.png',animations:'disabled'});
    await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(640,650));
    await page.waitForFunction(()=>innerWidth<=650);
    assert.equal(await page.locator('.main-area').evaluate(area=>area.scrollWidth<=area.clientWidth+1),true);
    await assertAlignedCards();
    await page.getByRole('region',{name:'Office 건물 전체'}).screenshot({path:'.test-artifacts/office-building-narrow.png',animations:'disabled'});
    await floor(1).scrollIntoViewIfNeeded();
    assert.equal(await floor(1).isVisible(),true);
    const temporary = await page.evaluate(async directory => {
      const departments = [];
      for (let number = 1; number <= 7; number++)
        departments.push((await window.office.createDepartment('추가 부서 ' + number, directory)).id);
      return departments;
    }, project);
    await floor(12).waitFor();
    assert.equal((await assertAlignedCards()).length, 12);
    await page.evaluate(async ids => { for (const id of ids) await window.office.deleteDepartment(id); }, temporary);
    await floor(12).waitFor({state:'detached'});
    await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1510,1100));
    await viewport.scrollIntoViewIfNeeded();
    const restoredBounds = await viewport.boundingBox();
    const middleFloor = viewport.locator('.building-model-hover').getByText('3층 · 결과 표시 부서',{exact:true});
    for (const ratio of [.54,.52,.56,.50,.58,.48,.6]) {
      await page.mouse.move(restoredBounds.x+restoredBounds.width*.50,restoredBounds.y+restoredBounds.height*ratio);
      if (await middleFloor.isVisible()) break;
    }
    await middleFloor.waitFor();
    await page.mouse.down();
    await page.mouse.up();
    assert.equal(await page.locator('.floor-meta .floor-chip').textContent(),'3F');
    await page.waitForFunction(()=>document.querySelectorAll('.work-result-badge').length===3);
    assert.equal(await counts().getAttribute('aria-label'),'진행 중 0명, 완료 미확인 1명, 확인 필요 2명');
    assert.equal(await page.locator('.work-result-badge.completed').count(),1);
    assert.equal(await page.locator('.work-result-badge.attention').count(),2);
    await page.screenshot({path:'.test-artifacts/work-results-departments.png'});
    await page.getByRole('button',{name:'완료 담당 업무 완료 결과 확인',exact:true}).click();
    await wait(page,s=>!s.state.members.find(m=>m.id===setup.a.id).workResults?.length);
    assert.match(await page.locator('.chat-member').innerText(),/완료 담당/);
    assert.equal(await page.getByRole('button',{name:'완료 담당 업무 완료 결과 확인',exact:true}).count(),0);
    assert.equal(await counts().getAttribute('aria-label'),'진행 중 0명, 완료 미확인 0명, 확인 필요 2명');
    await app.close();
    app = await launch();
    page = await app.firstWindow();
    page.setDefaultTimeout(15000);
    await wait(page,s=>s.state.members.length===4&&s.connection.models.length>0);
    assert.equal(await page.locator('.work-result-badge.attention').count(),2);
    await page.getByRole('button',{name:'확인 담당 확인 필요 결과 확인',exact:true}).click();
    await wait(page,s=>!s.state.members.find(m=>m.id===setup.b.id).workResults?.length);
    await page.getByRole('button',{name:'중단 담당 확인 필요 결과 확인',exact:true}).click();
    await wait(page,s=>s.state.members.every(m=>!m.workResults?.length));
    await page.waitForFunction(()=>document.querySelectorAll('.work-result-badge').length===0);
    assert.equal(await page.locator('.work-result-badge').count(),0);
    assert.equal(await counts().getAttribute('aria-label'),'진행 중 0명, 완료 미확인 0명, 확인 필요 0명');
    await page.evaluate(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        if (type === 'webgl2') return null;
        return original.call(this, type, ...args);
      };
    });
    await openBuilding();
    await page.getByText('3D 건물을 표시할 수 없습니다.', {exact:false}).waitFor();
    assert.deepEqual(await floorNumbers(), [5,4,3,2,1]);
    await floor(1).click();
    await page.getByRole('heading', {name:'회사 라운지', exact:true}).waitFor();
    assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().some(window=>window.isVisible()||window.isFocused())),false);
    console.log('PASS: projected floor labels, matching lounge fixtures and guard, actual animated work across floors, reduced motion, orbit, floor navigation and counts, narrow view, and persistent work markers');
  } finally {
    if (page && !page.isClosed()) {
      const active = await page.evaluate(async () => (await window.office.snapshot()).state.members.filter(member=>member.status==='working'&&member.threadId)).catch(()=>[]);
      for (const member of active) fs.writeFileSync(path.join(root,'finish-'+member.threadId),'격리 검증 종료');
      if (active.length) await wait(page,s=>s.state.members.every(member=>member.status!=='working'));
    }
    await app.close();
  }
})().catch(error => {console.error(error);process.exitCode=1;});
