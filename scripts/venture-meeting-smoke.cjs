const { _electron: electron } = require('./test-electron.cjs');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function main() {
  const root = fs.mkdtempSync(path.join(process.cwd(), '.test-artifacts/venture-'));
  const data = path.join(root, 'data'), stub = path.join(root, 'codex-stub');
  fs.mkdirSync(data);
  const names = {fac:'서진', full:'하린', artist:'채린', ai:'도윤', patent:'윤서', philosophy:'희수', busy:'바쁜 팀원'};
  const stubSource = `#!/usr/bin/env node
const fs = require('node:fs');
const readline = require('node:readline');
const root = ${JSON.stringify(root)}, names = ${JSON.stringify(names)};
const send = payload => process.stdout.write(JSON.stringify(payload) + '\\n');
const reply = (id, result) => send({id,result});
function event(method, params) { send({method,params}); }
const threads = new Map(), pending = new Map();
let sequence = 0, sentBadAssignment = false;
const writeLog = value => fs.appendFileSync(root + '/rpc.ndjson',JSON.stringify(value)+'\\n');
const source = (id, n, side = 'support') => ({
  title: id + ' 시장 원문 ' + n, publisher: '기관 ' + n, url: 'https://source' + n + '.example/' + id,
  date:'2026-10-01', evidence:'2026년 공개 자료의 관측값 ' + n, side,
});
readline.createInterface({input:process.stdin}).on('line', line => {
  const msg = JSON.parse(line);
  if (msg.id === undefined) return;
  const p = msg.params || {};
  if (msg.method === 'model/list') return reply(msg.id,{data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null});
  if (msg.method === 'account/read') return reply(msg.id,{account:{type:'chatgpt',email:'fixture@local'}});
  if (msg.method === 'thread/start') {
    const id = 'isolated-' + (++sequence);
    const memberId = Object.keys(names).find(key => p.developerInstructions?.includes('의 ' + names[key] + ' ·'));
    threads.set(id,memberId);
    writeLog({type:'thread',id,memberId,params:p});
    return reply(msg.id,{thread:{id}});
  }
  if (msg.method === 'thread/unsubscribe') { threads.delete(p.threadId); return reply(msg.id,{}); }
  if (msg.method === 'turn/interrupt') {
    const interrupt = pending.get(p.threadId);
    interrupt?.();
    writeLog({type:'interrupt',threadId:p.threadId});
    return reply(msg.id,{});
  }
  if (msg.method !== 'turn/start') return reply(msg.id,{});
  const memberId = threads.get(p.threadId);
  const prompt = p.input[0].text;
  const phase = prompt.split('\\n')[0].split(' / ')[1]?.slice(0,-1);
  const context = JSON.parse(prompt.split('회의 입력(JSON 데이터)\\n')[1].split('\\n\\n이전 답')[0]);
  writeLog({type:'turn',memberId,phase,context,repair:prompt.includes('이전 답은')});
  const turnId = 'turn-' + sequence + '-' + p.threadId;
  reply(msg.id,{turn:{id:turnId}});
  event('turn/started',{threadId:p.threadId,turn:{id:turnId}});
  const emit = (answer, status = 'completed') => event('turn/completed',{threadId:p.threadId,turn:{
    id:turnId,status,items:answer ? [{type:'agentMessage',id:'out-'+turnId,phase:'final_answer',text:JSON.stringify(answer)}] : [],
  }});
  const dispatch = () => {
    if (phase === 'research') {
      const sources = [source(memberId,1),source(memberId,2),source(memberId,3,'counter')];
      if (memberId !== 'philosophy') for (const entry of sources.slice(0,memberId === 'ai' ? 1 : 2)) {
        event('item/completed',{threadId:p.threadId,turnId,item:{type:'webSearch',id:'web-'+entry.url,action:{type:'openPage',url:entry.url+'?utm_source=test'}}});
      }
      return emit({signals:[{
        observation:memberId+' 시장 관찰',market:'한국 전시 시장, 2026년',inference:'사업 기회의 해석',limitation:'공개 표본에 한정된 반례',
        sources,
      }],principle:memberId+' 원리',mechanism:'다른 분야가 활용 가능한 작동 방식'});
    }
    if (phase === 'assigning') {
      const signal = id=>context.signals.find(item=>item.memberId===id).id;
      const principle = id=>context.principles.find(item=>item.memberId===id).id;
      const to = (memberId,author) => ({memberId,principleId:principle(author),instruction:'시장 신호 재해석: '+memberId});
      if (!sentBadAssignment) {
        sentBadAssignment = true;
        return emit({pairs:[{signalId:signal('full'),experience:to('unselected','ai'),business:to('patent','philosophy')}]});
      }
      return emit({pairs:[
        {signalId:signal('full'),experience:to('artist','ai'),business:to('patent','philosophy')},
        {signalId:signal('artist'),experience:to('full','patent'),business:to('ai','artist')},
        {signalId:signal('ai'),experience:to('philosophy','full'),business:to('artist','patent')},
      ]});
    }
    if (phase === 'ideating') {
      const idea = {
        assignmentId:context.assignmentId,title:'사업 후보 '+context.assignmentId,
        summary:'서로 다른 전문 분야의 원리를 결합한 제안 '+context.assignmentId,buyer:'문화시설 운영자',reason:'업무 반복 비용이 줄어듭니다.',
        alternative:'수작업 외주',assumption:'해당 구매자에게 예산이 있다는 가정',ownChange:'직접 기여',borrowedChange:'다른 전문 분야 기여',
      };
      return emit({ideas:context.assignmentId==='idea-1-business' ? [idea,{...idea,title:'같은 후보의 다른 이름'}] : [idea]});
    }
    if (phase === 'curating') return emit({ideaIds:context.ideas.map(item=>item.id).sort(),notice:''});
    throw Error('Unexpected phase: '+phase);
  };
  if (phase === 'research' && context.topic !== '두 번째 발굴') {
    const timer = setInterval(() => {
      if (!fs.existsSync(root+'/release') || context.topic === '중지할 회의') return;
      clearInterval(timer);pending.delete(p.threadId);dispatch();
    },20);
    pending.set(p.threadId,()=>{clearInterval(timer);pending.delete(p.threadId);emit(null,'interrupted');});
  } else setTimeout(dispatch,22);
});
`;
  fs.writeFileSync(stub, stubSource, {mode:0o755});
  const department = (id, name) => {
    const projectPath = path.join(root,id);
    fs.mkdirSync(projectPath);
    return {id,name,projectPath,createdAt:1,color:'#b6e8d1',todoStorage:'department',owner:{name:'대표',color:0},note:{text:'',updatedAt:null}};
  };
  const departments = [department('studio','신사업 본부'),department('tech','기술 본부'),department('design','아트 연구소'),department('research','리서치 부서')];
  const member = (id, departmentId, role, seat, position = 'developer') => ({
    id, name:names[id], departmentId, role, seat, position, model:'test', access:'project',
    color:0, status:'idle', generation:1, instructionCount:1, threadId:'ordinary-'+id, createdAt:1,
    messages:[{id:'message-'+id,role:'user',text:'보존할 팀원 대화',at:1}],
  });
  const members = [
    member('fac','studio','진행자',8,'manager'),member('full','tech','풀스택 개발자',0),
    member('artist','design','인터랙티브 아티스트',0),member('ai','tech','AI 엔지니어',1),
    member('patent','research','변리사',0),member('philosophy','research','철학가',1),
    {...member('busy','research','예약 팀원',2),queuedMessages:[{id:'queued',text:'기존 업무'}]},
  ];
  fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({
    version:1,departments,members,archives:[],activities:[],codexPath:stub,officeProject:departments[0].projectPath,
  }));
  const env = {...process.env, PIXEL_OFFICE_DATA:data, PIXEL_OFFICE_DESKTOP_IPC:path.join(root,'missing.sock')};
  const launch = () => electron.launch({executablePath:process.env.OFFICE_TEST_APP,args:process.env.OFFICE_TEST_APP ? [] : ['.'],env});
  const waitMeeting = (page, id, filter) => page.waitForFunction(async ({id,filter}) => {
    const record = (await window.office.snapshot()).state.ventureMeetings?.find(item=>item.id===id);
    if (!record) return false;
    if (filter === 'held') return record.phase === 'research' && record.assignments.filter(item=>item.status==='running').length===5;
    return record.status === filter;
  },{id,filter},{timeout:18000});
  const logs = () => fs.readFileSync(path.join(root,'rpc.ndjson'),'utf8').trim().split('\n').map(line=>JSON.parse(line));
  const screenshots = process.env.OFFICE_TEST_APP ? 'package' : 'dev';
  let app = await launch();
  let firstId;
  let page;
  try {
    page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.waitForFunction(async () => (await window.office.snapshot()).connection.status==='connected');
    const button = label => page.getByRole('button',{name:label,exact:true});
    const startWithForm = async topic => {
      await button('신사업 발굴 회의').click();
      await page.getByRole('textbox',{name:'발굴 주제'}).fill(topic);
      await page.getByRole('combobox',{name:'진행자'}).selectOption('fac');
      assert.equal(await page.getByRole('checkbox',{name:/바쁜 팀원/}).isDisabled(),true);
      await button('대기 팀원 전체 선택').click();
      if (topic==='첫 번째 발굴')
        await page.getByRole('dialog',{name:'신사업 발굴 회의',exact:true}).screenshot({path:path.join(root,`setup-${screenshots}.png`),animations:'disabled'});
      await button('회의 시작').click();
      const handle = await page.waitForFunction(async () => (await window.office.snapshot()).state.ventureMeetings?.at(-1)?.id);
      return handle.jsonValue();
    };
    firstId = await startWithForm('첫 번째 발굴');
    await waitMeeting(page,firstId,'held');
    await page.locator('[data-meeting-person="patent"]').waitFor({state:'attached'});
    assert.equal(await page.locator('[data-meeting-person="patent"]').count(),1);
    assert.equal(await page.locator('[data-meeting-person="artist"]').count(),1);
    assert.equal(await page.locator('[data-meeting-person="busy"]').count(),0);
    assert.equal(await page.evaluate(()=>window.office.send('artist','일반 업무').catch(e=>/회의에 참여/.test(e.message))),true);
    await page.getByText('진행자 지시 5건',{exact:true}).click();
    assert.equal(await page.getByRole('heading',{name:/윤서 · 변리사/}).isVisible(),true);
    assert.equal(await page.getByText(/조사할 시장 신호를 스스로 선정하세요/).count(),5);
    await page.getByRole('dialog',{name:'신사업 발굴 회의',exact:true}).screenshot({path:path.join(root,`running-${screenshots}.png`),animations:'disabled'});
    fs.writeFileSync(path.join(root,'release'),'1');
    await waitMeeting(page,firstId,'completed');
    await page.getByRole('article',{name:'사업 후보 idea-1-business'}).waitFor();
    let state = await page.evaluate(async()=>(await window.office.snapshot()).state);
    const first = state.ventureMeetings[0];
    assert.equal(first.cards.length,6);
    assert.equal(first.signals.find(item=>item.memberId==='full').strength,'corroborated');
    assert.equal(first.signals.find(item=>item.memberId==='ai').strength,'single');
    assert.equal(first.signals.find(item=>item.memberId==='philosophy').strength,'exploratory');
    assert.ok(first.signals.every(item=>!item.sources.at(-1).opened));
    assert.ok(first.cards.every(card=>card.contributions.length===2 && card.contributions[0].memberId!==card.contributions[1].memberId));
    assert.ok(state.members.every(item=>!item.ventureMeetingId && item.threadId==='ordinary-'+item.id && item.instructionCount===1));
    assert.ok(state.members.every(item=>item.messages.length===1 && item.messages[0].text==='보존할 팀원 대화'));
    const recorded = logs();
    const turns = recorded.filter(item=>item.type==='turn');
    const research = turns.filter(item=>item.phase==='research');
    assert.deepEqual(research.map(item=>item.memberId).sort(),['ai','artist','full','patent','philosophy']);
    assert.deepEqual(turns.slice(0,5).map(item=>item.phase),Array(5).fill('research'));
    assert.equal(new Set(research.map(item=>item.context.instruction)).size,1);
    assert.match(research[0].context.instruction,/조사할 시장 신호를 스스로 선정하세요/);
    assert.deepEqual(Object.keys(research[0].context).sort(),['asOf','instruction','topic']);
    assert.deepEqual(turns.filter(item=>item.memberId==='fac').map(item=>item.phase),['assigning','assigning','curating']);
    assert.ok(turns.some(item=>item.phase==='assigning'&&item.repair));
    assert.ok(turns.filter(item=>item.phase==='ideating').every(item=>item.memberId!=='unselected'));
    assert.ok(recorded.filter(item=>item.type==='thread').every(item=>item.params.ephemeral&&item.params.sandbox==='read-only'));
    assert.equal(recorded.filter(item=>item.params?.config.web_search==='live').length,5);
    assert.equal(recorded.filter(item=>item.phase==='ideating').length,6);
    assert.equal(recorded.find(item=>item.phase==='curating').context.ideas.length,6);

    await button('아이디어 캐비닛 열기').click();
    const cabinet = page.getByRole('dialog',{name:'신사업 본부 · 아이디어 캐비닛'});
    await cabinet.getByRole('article',{name:'사업 후보 idea-1-business'}).locator('summary').click();
    assert.ok(await cabinet.getByRole('link',{name:'full 시장 원문 1'}).isVisible());
    await cabinet.screenshot({path:path.join(root,`cabinet-${screenshots}.png`),animations:'disabled'});
    await button('신사업 본부 · 아이디어 캐비닛 닫기').click();
    await page.locator('[data-meeting-person]').first().waitFor({state:'detached'});
    await button('신사업 발굴 회의').click();
    await page.getByRole('textbox',{name:'발굴 주제'}).fill('두 번째 발굴');
    await button('대기 팀원 전체 선택').click();
    await button('회의 시작').click();
    await page.waitForFunction(async () => (await window.office.snapshot()).state.ventureMeetings?.length===2);
    state = await page.evaluate(async()=>(await window.office.snapshot()).state);
    await waitMeeting(page,state.ventureMeetings[1].id,'completed');
    await page.getByRole('button',{name:'아이디어 캐비닛 열기',exact:true}).waitFor();
    await button('신사업 발굴 회의 닫기').click();
    await page.locator('[data-meeting-person]').first().waitFor({state:'detached'});

    await button('신사업 발굴 회의').click();
    await page.getByRole('textbox',{name:'발굴 주제'}).fill('중지할 회의');
    await button('대기 팀원 전체 선택').click();
    await button('회의 시작').click();
    await button('회의 중지').waitFor();
    for (let i=0; i<50 && !logs().some(item=>item.phase==='research'&&item.context.topic==='중지할 회의'); i++)
      await page.waitForTimeout(40);
    await button('회의 중지').click();
    state = await page.evaluate(async()=>(await window.office.snapshot()).state);
    await waitMeeting(page,state.ventureMeetings[2].id,'stopped');
    assert.ok(logs().some(item=>item.type==='interrupt'));
    assert.deepEqual(errors,[]);
    assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().some(window=>window.isVisible()||window.isFocused())),false);
  } finally {
    if (page && !page.isClosed()) {
      const active = await page.evaluate(async () => (await window.office.snapshot()).state.ventureMeetings?.find(
        meeting => ['running','stopping'].includes(meeting.status),
      )?.id).catch(()=>undefined);
      if (active) {
        await page.evaluate(id=>window.office.stopVenture(id),active);
        await waitMeeting(page,active,'stopped');
      }
    }
    await app.close();
  }

  app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole('button',{name:'신사업 본부 아이디어 캐비닛 열기'}).click();
    const cabinet = page.getByRole('dialog',{name:'신사업 본부 · 아이디어 캐비닛'});
    assert.equal(await cabinet.getByRole('navigation').getByRole('button').count(),2);
    await cabinet.getByRole('button',{name:/첫 번째 발굴/}).click();
    assert.equal(await cabinet.getByRole('article').count(),6);
    const reloaded = await page.evaluate(async()=>(await window.office.snapshot()).state);
    assert.equal(reloaded.ventureMeetings[0].id,firstId);
    assert.ok(reloaded.members.every(item=>!item.ventureMeetingId));
    assert.equal(reloaded.ventureMeetings[2].cards.length,0);
  } finally { await app.close(); }
  console.log('PASS: independent market discovery, cross-department assignments, source traces, persisted cards, interruption, and hidden Electron windows');
  console.log(root);
}

main().catch(error=>{console.error(error);process.exitCode=1;});
