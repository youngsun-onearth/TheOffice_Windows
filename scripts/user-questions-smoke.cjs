const {_electron:electron}=require('./test-electron.cjs'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
async function wait(page,fn){for(let i=0;i<1200;i++){const s=await page.evaluate(()=>window.office.snapshot());if(fn(s))return s;await page.waitForTimeout(50);}throw Error('user question UI timeout');}
(async()=>{
 const root=fs.mkdtempSync(path.join(process.cwd(),'.test-artifacts/user-question-ui-')),data=path.join(root,'data'),project=path.join(root,'project'),stub=path.join(root,'codex-stub');fs.mkdirSync(data);fs.mkdirSync(project);
 fs.writeFileSync(stub,`#!/usr/bin/env node
const fs=require('node:fs'),root=${JSON.stringify(root)},readline=require('node:readline');let seq=0;const pending=new Map();const send=m=>process.stdout.write(JSON.stringify(m)+'\\n');
const finish=(thread,status='completed')=>{const p=pending.get(thread);if(!p)return;pending.delete(thread);send({method:'item/completed',params:{threadId:thread,turnId:p.id,item:{id:'answer-'+p.id,type:'agentMessage',text:'대표 답변을 반영해 업무를 완료했습니다.',phase:'final_answer'}}});send({method:'turn/completed',params:{threadId:thread,turn:{id:p.id,status}}});};
readline.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(!m.method){fs.appendFileSync(root+'/answers',JSON.stringify(m)+'\\n');for(const [thread,p]of pending)if(p.request===m.id)setTimeout(()=>finish(thread),100);return;}if(m.id===undefined)return;let result={};
if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'isolated@test'}};
if(m.method==='thread/start')result={thread:{id:'thread-'+(++seq)}};if(m.method==='thread/resume')result={thread:{id:m.params.threadId}};
if(m.method==='turn/start'){const thread=m.params.threadId,id='turn-'+(++seq),request='question-'+seq,approval=m.params.input[0].text.startsWith('승인 검사');result={turn:{id}};pending.set(thread,{id,request});fs.appendFileSync(root+'/turns',JSON.stringify({thread,id})+'\\n');
setTimeout(()=>send(approval?{id:request,method:'item/commandExecution/requestApproval',params:{threadId:thread,turnId:id,command:'npm test',reason:'검사 실행을 허용할까요?'}}:{id:request,method:'item/tool/requestUserInput',params:{threadId:thread,turnId:id,questions:[{id:'color',header:'색상',question:'버튼 색상을 선택해 주세요.',options:[{label:'파랑',description:'기존 색상 유지'},{label:'초록',description:'새 색상'}]},{id:'reason',header:'설명',question:'반영할 내용을 알려 주세요.'}]}}),150);}
if(m.method==='turn/interrupt')setTimeout(()=>finish(m.params.threadId,'interrupted'),10);send({id:m.id,result});});`,{mode:0o755});
 fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({version:1,departments:[],members:[],archives:[],activities:[],officeProject:project,codexPath:stub}));
 const env={...process.env,PIXEL_OFFICE_DATA:data,PIXEL_OFFICE_DESKTOP_IPC:path.join(root,'none.sock')};delete env.ELECTRON_RUN_AS_NODE;const app=await electron.launch({args:['.'],env});
 try{
  const page=await app.firstWindow();await wait(page,s=>s.connection.models.length>0);
  const setup=await page.evaluate(async project=>{const d=await window.office.createDepartment('대표 질문 검증',project),a=await window.office.hire(d.id,'질문 담당','개발','test'),b=await window.office.hire(d.id,'다음 담당','개발','test');return {d,a,b};},project);
  await wait(page,s=>s.state.members.every(m=>!m.journey));
  await page.getByRole('button',{name:'질문 담당 대화 열기',exact:true}).click();await page.getByRole('textbox',{name:'업무 지시',exact:true}).fill('사용자 확인 후 구현해 주세요.');await page.getByRole('button',{name:'업무 지시 보내기',exact:true}).click();
  await wait(page,s=>s.questions?.[0]?.status==='visiting');await page.waitForTimeout(250);await page.screenshot({path:'.test-artifacts/user-question-approach.png'});
  await page.evaluate(id=>window.office.send(id,'두 번째 업무도 확인해 주세요.'),setup.b.id);
  await wait(page,s=>s.questions?.length===2&&s.questions[0].status==='waiting');
  const dialog=page.getByRole('dialog',{name:'대표에게 질문',exact:true});await dialog.waitFor();
  await dialog.getByRole('button',{name:/^파랑/}).click();await dialog.getByRole('textbox',{name:'2번 질문 답변',exact:true}).fill('기존 기능을 유지하고 색상만 반영해 주세요.');
  await page.waitForTimeout(250);await page.screenshot({path:'.test-artifacts/user-question-answer.png'});
  await dialog.getByRole('button',{name:'답변 전달 · 업무 계속',exact:true}).click();
  await wait(page,s=>s.questions?.[0]?.memberId===setup.b.id&&s.questions[0].status==='waiting');
  await dialog.getByRole('button',{name:/^초록/}).click();await dialog.getByRole('textbox',{name:'2번 질문 답변',exact:true}).fill('새 색상으로 진행해 주세요.');await dialog.getByRole('button',{name:'답변 전달 · 업무 계속',exact:true}).click();
  let state=await wait(page,s=>s.questions?.length===0&&s.state.members.every(m=>m.status==='idle'));
  assert.equal(fs.readFileSync(path.join(root,'turns'),'utf8').trim().split('\n').length,2);
  const answers=fs.readFileSync(path.join(root,'answers'),'utf8').trim().split('\n').map(JSON.parse);assert.equal(answers[0].result.answers.color.answers[0],'파랑');assert.equal(answers[1].result.answers.color.answers[0],'초록');assert.ok(state.state.members.every(m=>m.instructionCount===1&&m.workLogs.length===1));
  await page.getByRole('textbox',{name:'업무 지시',exact:true}).fill('승인 검사');await page.getByRole('button',{name:'업무 지시 보내기',exact:true}).click();await wait(page,s=>s.questions?.[0]?.kind==='approval'&&s.questions[0].status==='waiting');
  await dialog.getByRole('button',{name:'이번 실행 허용',exact:true}).click();await wait(page,s=>s.questions?.length===0&&s.state.members.every(m=>m.status==='idle'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'answers'),'utf8').trim().split('\n').at(-1)).result.decision,'accept');
  await page.screenshot({path:'.test-artifacts/user-question-resumed.png'});
  console.log('PASS: representative approach, queued visits, choices and text answers, same-turn continuation, one work log per command and separate permission approval');
 }finally{const page=await app.firstWindow().catch(()=>null);if(page)await page.evaluate(async()=>{const s=await window.office.snapshot();for(const m of s.state.members)if(!['idle','error'].includes(m.status))await window.office.interrupt(m.id).catch(()=>{});}).catch(()=>{});await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
