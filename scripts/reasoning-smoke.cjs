const { _electron: electron } = require('./test-electron.cjs');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
async function stateWhen(page, predicate) {
  for (let i=0;i<450;i++) {
    const s=await page.evaluate(()=>window.office.snapshot());
    if(predicate(s)) return s;
    await page.waitForTimeout(50);
  }
  throw Error('state timeout');
}
(async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'office-reasoning-')), data=path.join(root,'data'), project=path.join(root,'project'), stub=path.join(root,'codex-stub');
  fs.mkdirSync(data);fs.mkdirSync(project);fs.mkdirSync('.test-artifacts',{recursive:true});
  const models=[
    {id:'one',model:'one',displayName:'One',isDefault:true,defaultReasoningEffort:'medium',supportedReasoningEfforts:['medium','high'].map(reasoningEffort=>({reasoningEffort,description:reasoningEffort}))},
    {id:'two',model:'two',displayName:'Two',defaultReasoningEffort:'low',supportedReasoningEfforts:['low','high'].map(reasoningEffort=>({reasoningEffort,description:reasoningEffort}))},
    {id:'legacy',model:'legacy',displayName:'Legacy'}
  ];
  fs.writeFileSync(stub,`#!/usr/bin/env node
const fs=require('node:fs'),rl=require('node:readline'),root=${JSON.stringify(root)},models=${JSON.stringify(models)};
const send=x=>process.stdout.write(JSON.stringify(x)+'\\n');let thread=0,turn=0;
rl.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};if(m.method==='model/list')result={data:models,nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'test@local'}};if(m.method==='thread/start')result={thread:{id:'thread-'+(++thread)}};if(m.method==='thread/resume')result={thread:{id:m.params.threadId}};if(m.method==='turn/start'){const id='turn-'+(++turn);result={turn:{id}};fs.appendFileSync(root+'/turns',JSON.stringify(m.params)+'\\n');const ticker=setInterval(()=>{if(fs.existsSync(root+'/finish')){clearInterval(ticker);send({method:'turn/completed',params:{threadId:m.params.threadId,turn:{id,status:'completed'}}});}},30);}send({id:m.id,result});});
`,{mode:0o755});
  fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({version:1,departments:[],members:[],archives:[],activities:[],codexPath:stub}));
  const env={...process.env,PIXEL_OFFICE_DATA:data};delete env.ELECTRON_RUN_AS_NODE;
  const launch=()=>electron.launch({executablePath:process.env.OFFICE_TEST_APP,args:process.env.OFFICE_TEST_APP?[]:['.'],env});
  let app=await launch();const errors=[];
  try {
    let page=await app.firstWindow();page.on('pageerror',e=>errors.push(e.message));
    await stateWhen(page,s=>s.connection.models.length===3);
    const d=await page.evaluate(project=>window.office.createDepartment('추론 설정 테스트',project),project);
    await page.getByRole('button',{name:'팀원 추가',exact:true}).first().click();
    await page.getByRole('textbox',{name:'팀원 이름',exact:true}).fill('테스트 팀원');
    const hireEffort=page.getByRole('combobox',{name:'입사 시 추론 수준',exact:true});
    assert.equal(await hireEffort.inputValue(),'medium');
    assert.deepEqual(await hireEffort.locator('option').evaluateAll(os=>os.map(o=>o.value)),['medium','high']);
    await hireEffort.selectOption('high');
    await page.getByRole('button',{name:'팀원 입사시키기',exact:true}).click();
    let s=await stateWhen(page,s=>s.state.members.length===1&&!s.state.members[0].journey),worker=s.state.members[0];
    assert.equal(worker.reasoningEffort,'high');
    const effort=page.getByRole('combobox',{name:'팀원 추론 수준',exact:true});
    assert.equal(await effort.inputValue(),'high');
    await page.evaluate(id=>window.office.send(id,'테스트 업무'),worker.id);
    await stateWhen(page,s=>s.state.members[0].instructionCount===1);
    assert.equal(await effort.isEnabled(),true,'can configure next turn while working');
    await effort.selectOption('medium');
    await stateWhen(page,s=>s.state.members[0].reasoningEffort==='medium');
    assert.equal(JSON.parse(fs.readFileSync(path.join(root,'turns'),'utf8').trim()).effort,'high');
    fs.writeFileSync(path.join(root,'finish'),'done');
    await stateWhen(page,s=>s.state.members[0].status==='idle');
    await page.evaluate(id=>window.office.send(id,'다음 업무'),worker.id);
    await stateWhen(page,s=>s.state.members[0].instructionCount===2&&s.state.members[0].status==='idle');
    assert.equal(JSON.parse(fs.readFileSync(path.join(root,'turns'),'utf8').trim().split('\n').at(-1)).effort,'medium');
    await page.getByRole('combobox',{name:'팀원 Codex 모델',exact:true}).selectOption('two');
    await stateWhen(page,s=>s.state.members[0].model==='two');
    assert.equal(await effort.inputValue(),'low');
    assert.deepEqual(await effort.locator('option').evaluateAll(os=>os.map(o=>o.value)),['low','high']);
    await effort.selectOption('high');
    await page.screenshot({path:'.test-artifacts/28-reasoning-settings.png'});
    await page.getByRole('combobox',{name:'팀원 Codex 모델',exact:true}).selectOption('legacy');
    await stateWhen(page,s=>s.state.members[0].model==='legacy');
    assert.equal(await effort.isDisabled(),true);
    await page.getByRole('combobox',{name:'팀원 Codex 모델',exact:true}).selectOption('one');
    await effort.selectOption('high');
    await page.getByRole('button',{name:'대화 닫기',exact:true}).click();
    const other=await page.evaluate(id=>window.office.hire(id,'동료','검토','one'),d.id);
    assert.equal(other.reasoningEffort,'medium');
    await app.close();app=await launch();page=await app.firstWindow();
    s=await stateWhen(page,s=>s.connection.status==='connected');
    assert.equal(s.state.members.find(m=>m.id===worker.id).reasoningEffort,'high');
    assert.equal(s.state.members.find(m=>m.id===other.id).reasoningEffort,'medium');
    assert.deepEqual(errors,[]);
    console.log('PASS: hire/chat reasoning selectors, supported model choices/defaults, active-turn isolation, RPC effort, missing metadata, independent settings and restart persistence. No real model turns.');
  } finally {await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
