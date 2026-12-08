// Uses real Codex usage in a temporary office. --existing-history forks Erin's
// history for regression coverage; it never resumes or sends to the real thread.
const { _electron: electron } = require('./test-electron.cjs');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {CodexClient,findCodex}=require('../dist-electron/codex');
const {memberInstructions}=require('../dist-electron/instructions');
async function stateWhen(page,predicate,timeout=60000){const end=Date.now()+timeout;while(Date.now()<end){const s=await page.evaluate(()=>window.office.snapshot());if(predicate(s))return s;await page.waitForTimeout(80);}throw Error('conversation state timeout');}
(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'office-conversation-')),project=path.join(root,'project'),data=path.join(root,'data'),now=Date.now();fs.mkdirSync(project);fs.mkdirSync(data);fs.mkdirSync('.test-artifacts',{recursive:true});fs.writeFileSync(path.join(project,'README.md'),'# Conversation Check\n');
 const d={id:'test-department',name:'대화 검증 부서',projectPath:project,color:'#b6e8d1',createdAt:now,owner:{name:'나',color:0},note:{text:'',updatedAt:null}};
 const member={id:'test-erin',departmentId:d.id,seat:9,name:'Erin Hannon',role:'Office 앱 개발 담당',companion:true,color:1,appearance:{gender:'female',style:1},model:'gpt-6.1-sol',reasoningEffort:'low',access:'read-only',position:'accountant',generation:1,status:'idle',instructionCount:0,messages:[],createdAt:now,hasOnboarded:true};
 if(process.argv.includes('--existing-history')){
  const live=JSON.parse(fs.readFileSync(path.join(os.homedir(),'Library/Application Support/Pixel Office/office.json'))),erin=live.members.find(m=>m.id===live.erinId),client=new CodexClient();
  try{await client.start(await findCodex(live.codexPath));const result=await client.request('thread/fork',{threadId:erin.threadId,cwd:project,model:member.model,approvalPolicy:'never',sandbox:'read-only',developerInstructions:memberInstructions(member,d.name,project),excludeTurns:true});assert.notEqual(result.thread.id,erin.threadId);member.threadId=result.thread.id;console.log('Testing isolated copy of existing history:',member.threadId);}finally{client.stop();}
 }
 fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({version:1,departments:[d],members:[member],archives:[],activities:[],erinId:member.id,officeProject:project}));
 const env={...process.env,PIXEL_OFFICE_DATA:data};delete env.ELECTRON_RUN_AS_NODE;
 const app=await electron.launch({executablePath:process.env.OFFICE_TEST_APP,args:process.env.OFFICE_TEST_APP?[]:['.'],env});
 try{
  const page=await app.firstWindow(),errors=[];page.on('pageerror',e=>errors.push(e.message));await stateWhen(page,s=>s.connection.status==='connected');await page.getByRole('button',{name:'Erin Hannon 대화 열기',exact:true}).click();
  async function ask(text){const before=await page.evaluate(()=>window.office.snapshot()),count=before.state.members[0].messages.length,start=Date.now();await page.getByRole('textbox',{name:'업무 지시',exact:true}).fill(text);await page.getByRole('button',{name:'업무 지시 보내기',exact:true}).click();const s=await stateWhen(page,s=>s.state.members[0].messages.length>count&&['idle','error'].includes(s.state.members[0].status));const m=s.state.members[0];assert.equal(m.status,'idle',m.error);assert.equal(m.progress,undefined);const records=m.messages.slice(count),answers=records.filter(m=>m.role==='assistant');assert.ok(answers.length>0);assert.equal(answers.at(-1).phase,'final_answer');assert.equal(await page.getByRole('textbox',{name:'업무 지시',exact:true}).isEnabled(),true);console.log(JSON.stringify({prompt:text,elapsedMs:Date.now()-start,answer:answers.at(-1).text,tools:records.filter(m=>m.role==='tool').length}));return {records,answer:answers.at(-1).text};}
  const greeting=await ask('안녕');assert.match(greeting.answer,/안녕/);assert.ok(greeting.answer.length<300);assert.equal(greeting.records.some(m=>m.role==='tool'),false);assert.doesNotMatch(greeting.answer,/commentary|Need tool|I shouldn't|진행하겠습니다/);
  const arithmetic=await ask('1 더하기 1은 얼마야? 숫자로만 답해줘.');assert.equal(arithmetic.answer.trim(),'2');assert.equal(arithmetic.records.some(m=>m.role==='tool'),false);
  const read=await ask('README.md를 읽고 첫 줄 제목을 알려줘. 파일은 수정하지 마.');assert.match(read.answer,/Conversation Check/);assert.ok(read.records.some(m=>m.role==='tool'),'development question can use real tools');assert.equal(fs.readFileSync(path.join(project,'README.md'),'utf8'),'# Conversation Check\n');
  assert.deepEqual(errors,[]);await page.locator('.chat-panel').screenshot({path:'.test-artifacts/30-natural-conversation.png'});console.log('PASS: real Codex greeting, immediate follow-up, actual project read, distinct final answers and idle/unlocked UI after every turn; original Erin thread untouched.');
 }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
