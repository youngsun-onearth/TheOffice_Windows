const {_electron:electron}=require('./test-electron.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
async function wait(page,predicate){for(let i=0;i<400;i++){const snapshot=await page.evaluate(()=>window.office.snapshot());if(predicate(snapshot))return snapshot;await page.waitForTimeout(30);}throw Error('lounge state timeout');}
(async()=>{
 const root=fs.mkdtempSync(path.join(process.cwd(),'.test-artifacts/lounge-ui-')),data=path.join(root,'data'),project=path.join(root,'project'),stub=path.join(root,'codex-stub');fs.mkdirSync(data);fs.mkdirSync(project);
 fs.writeFileSync(stub,`#!/usr/bin/env node
let seq=0;const send=m=>process.stdout.write(JSON.stringify(m)+'\\n');require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'isolated@test'}};if(m.method==='thread/start')result={thread:{id:'thread-'+(++seq)}};if(m.method==='thread/resume')result={thread:{id:m.params.threadId}};if(m.method==='turn/start'){const id='turn-'+(++seq),prompt=m.params.input[0].text;const answer=prompt.startsWith('확인 후')?'## 작업 완료\\n- 대시보드 지표의 합계 계산을 수정했습니다.\\n- 회귀 테스트를 통과했습니다.':'대화 입력창의 높이를 바꿔도 긴 초안과 여러 이미지 첨부가 유지되도록 복원 순서와 저장 방식을 함께 조정했습니다.';result={turn:{id}};setTimeout(()=>{send({method:'item/completed',params:{threadId:m.params.threadId,turnId:id,item:{id:'answer-'+id,type:'agentMessage',text:answer,phase:'final_answer'}}});send({method:'turn/completed',params:{threadId:m.params.threadId,turn:{id,status:'completed'}}});},150);}send({id:m.id,result});});`,{mode:0o755});
 const now=Date.now(),dept=(id,name)=>({id,name,projectPath:project,color:'#73866b',createdAt:now,todoStorage:'department',owner:{name:'대표',color:0},note:{text:'',updatedAt:null}});
 const log=(id,request,answer,finishedAt=now-1000)=>({id,request,prompt:request,startedAt:finishedAt-500,finishedAt,status:'completed',items:[answer]});
 const member=(id,name,departmentId,seat,workLogs)=>({id,name,departmentId,seat,position:'developer',role:'개발자',color:0,generation:1,status:'idle',model:'test',access:'project',createdAt:now,instructionCount:0,messages:[],hasOnboarded:true,workLogs});
 const a=member('a-worker','화면 담당','a',0,[log('a-today','대시보드 화면 개선 지시 원문','대시보드 모바일 레이아웃을 수정했습니다.'),log('yesterday','어제 기록','지난 결과',now-86_400_000)]);
 const b=member('b-worker','서버 담당','b',3,[log('b-today','API 응답 오류 수정 지시 원문','API 오류 응답을 표준화했습니다.')]);
 const old=member('old','이전 담당','a',1,[log('old-today','문서 정리 지시 원문','설치 안내서를 갱신했습니다.')]);old.archivedAt=now;
 const manager={...member('manager','개발 팀장','b',8,[]),position:'manager',role:'개발 팀장'};
 const team={id:'prior-team',departmentId:'b',managerId:'manager',managerName:'개발 팀장',members:[{id:b.id,name:b.name,role:b.role}],request:'기능 묶음 개선 지시 원문',status:'completed',startedAt:now-3000,finishedAt:now-500,todoText:'목록',managerReport:'API와 검색 작업의 검증 결과를 취합했습니다.',tasks:[{id:'task',title:'검색 기능 수정 지시 제목',memberId:b.id,line:-1,instruction:'검색 수정 지시 원문',dependsOn:[],files:[],status:'completed',attempts:1}],events:[{at:now-950,kind:'업무 배정·지시',memberId:b.id,taskId:'task',text:'검색 수정 지시 원문'},{at:now-800,kind:'완료 보고 접수',memberId:b.id,taskId:'task',text:'검색 결과의 중복을 제거했습니다.'}]};
 for (const worker of [a,b,old]) {
  const work=worker.workLogs[0];
  worker.messages.push({id:'earlier',role:'assistant',at:now-1501,text:'업무 시작 전의 대화'},
   {id:work.id,role:'user',at:now-1400,text:work.prompt},
   {id:work.id+'-result',role:'assistant',at:now-1000,text:work.items[0],phase:'final_answer'});
 }
 a.messages.push({id:'font-sample',role:'assistant',at:now-980,phase:'final_answer',
  text:'## 글자 크기 검증\n\n대화 본문과 **강조** 문구\n\n\x60\x60\x60text\n코드 블록\n\x60\x60\x60\n\n| 상태 | 결과 |\n| --- | --- |\n| 완료 | 확인 |'});
 b.messages.push({id:'team-prompt',role:'user',kind:'team',at:now-900,text:'검색 수정 지시 원문\n\n<office_team_channel>'},
  {id:'team-result',role:'assistant',at:now-800,text:team.events[1].text,phase:'final_answer'});
 manager.messages.push({id:'manager-prompt',role:'user',kind:'team',at:now-2500,text:'[팀장 업무 조율]\n이번 전달:\n팀 업무를 시작합니다.'},
  {id:'manager-result',role:'assistant',at:now-550,text:team.managerReport,phase:'final_answer'});
 for (const [index, entry] of Array.from({length:18},(_,i)=>`이후 대화 ${i+1}`).entries())
  b.messages.push({id:'later-'+index,role:'assistant',at:now-700+index,text:entry,phase:'final_answer'});
 const departments=[dept('a','제품 개발부'),dept('b','서비스 개발부')];
 const oldRow=(id,worker,at,source,summary)=>({id,at,memberId:worker.id,memberName:worker.name,departmentId:worker.departmentId,departmentName:departments.find(d=>d.id===worker.departmentId).name,source,summary});
 const savedDashboard={...oldRow('old-'+a.id,a,now-999,'personal','대시보드 모바일 레이아웃을 수정했습니다. · 기기별로 화면을 점검했습니다.'),messageId:'a-today'};
 const loungeCompletions=[savedDashboard,...[b,old].map(worker=>oldRow('old-'+worker.id,worker,now-999,'personal',worker.workLogs[0].request)),
  oldRow('old-team',b,now-650,'team',team.tasks[0].title),oldRow('old-manager',manager,now-499,'manager',`팀 조율 · ${team.request}`)];
 fs.writeFileSync(path.join(data,'office.json'),JSON.stringify({version:1,departments,members:[a,b,manager],archives:[old],activities:[],officeProject:project,codexPath:stub,teamRuns:[team],loungeCompletions}));
 const env={...process.env,PIXEL_OFFICE_DATA:data,PIXEL_OFFICE_DESKTOP_IPC:path.join(root,'none.sock')};delete env.ELECTRON_RUN_AS_NODE;
 const launch=()=>electron.launch({executablePath:process.env.OFFICE_TEST_APP,args:process.env.OFFICE_TEST_APP?[]:['.'],env});let app=await launch();
 try{
  let page=await app.firstWindow();await wait(page,s=>s.connection.models.length>0);
  const lounge=async()=>page.getByRole('button',{name:'회사 라운지',exact:true}).click();
  await page.clock.setFixedTime(now+86_400_000);
  await lounge();const board=page.getByRole('region',{name:'완료 업무 게시판',exact:true});await board.waitFor();
  assert.equal(await board.locator('li').count(),5);assert.equal(await board.getByRole('article').count(),2);assert.match(await board.innerText(),/화면 담당|서버 담당/);assert.match(await board.innerText(),/이전 담당/);assert.doesNotMatch(await board.innerText(),/지시 원문|지시 제목/);
  assert.equal(await board.locator('.lounge-completion-link > span').filter({hasText:'대시보드 모바일'}).textContent(),'대시보드 모바일 레이아웃을 수정했습니다.');
  const jump=async(summary,prompt,memberName)=>{
   await board.getByRole('button',{name:new RegExp(summary)}).click();
   const target=page.locator('.chat-messages .message-jump-target');
   await target.waitFor();assert.match(await target.innerText(),new RegExp(prompt));
   await page.waitForFunction(()=>{const el=document.querySelector('.message-jump-target'),chat=el?.closest('.chat-messages');if(!el||!chat||document.activeElement!==el)return false;const item=el.getBoundingClientRect(),view=chat.getBoundingClientRect();return item.top>=Math.max(0,view.top)-2&&item.top<Math.min(innerHeight,view.bottom)-2;});
   assert.match(await page.locator('.chat-member').innerText(),new RegExp(memberName));
  };
  await jump('검색 결과의 중복을 제거했습니다','검색 수정 지시 원문','서버 담당');
  assert.equal(await page.locator('.department-item.selected').count(),1);
  assert.match(await page.locator('.department-item.selected').innerText(),/서비스 개발부/);
  await page.screenshot({path:'.test-artifacts/lounge-chat-jump.png'});
  assert.ok(await page.locator('.chat-messages').getByText('이후 대화 18',{exact:true}).count());
  await page.locator('.chat-messages').evaluate(el=>{el.scrollTop=el.scrollHeight;});
  assert.ok(await page.locator('.chat-messages').getByText('이후 대화 18',{exact:true}).isVisible());
  await lounge();await jump('설치 안내서를 갱신했습니다','문서 정리 지시 원문','이전 담당');
  assert.match(await page.locator('.archived-notice').innerText(),/보관된 대화/);
  await lounge();await jump('API와 검색 작업의 검증 결과를 취합했습니다','팀 업무를 시작합니다','개발 팀장');
  await lounge();
  await board.screenshot({path:'.test-artifacts/lounge-completion-board.png'});
  await page.getByRole('img',{name:'사무실과 같은 픽셀 디자인의 2.5D 라운지 배치도',exact:true}).waitFor();assert.match(await page.locator('.lounge-guard-label').innerText(),/경비원 미고용/);
  await page.waitForTimeout(250);await page.screenshot({path:'.test-artifacts/lounge-overview.png',fullPage:true});
  await page.getByRole('button',{name:'통합 메모장',exact:true}).click();let note=page.getByRole('dialog',{name:'회사 통합 메모',exact:true});
  await note.getByRole('textbox',{name:'통합 메모 내용',exact:true}).fill('전 부서 공유 메모\n회의는 라운지에서');await note.getByRole('button',{name:'저장',exact:true}).click();await note.getByRole('status').filter({hasText:'저장했습니다'}).waitFor();await note.getByRole('button',{name:'통합 메모 닫기'}).click();
  await board.getByRole('button',{name:'확인 완료',exact:true}).click();await wait(page,s=>s.state.loungeCompletions.length===0);await page.waitForFunction(()=>document.querySelectorAll('.lounge-completions li').length===0);assert.equal(await board.getByRole('button',{name:'확인 완료',exact:true}).isDisabled(),true);
  assert.equal((await page.evaluate(()=>window.office.snapshot())).state.members.find(m=>m.id==='a-worker').workLogs.length,2);
  await page.evaluate(()=>window.office.send('a-worker','확인 후 새 완료 업무'));await wait(page,s=>s.state.loungeCompletions.length===1);assert.match(await board.innerText(),/대시보드 지표의 합계 계산을 수정했습니다/);
  assert.doesNotMatch(await board.innerText(),/확인 후 새 완료 업무|회귀 테스트를 통과했습니다/);
  await page.locator('.department-item').filter({hasText:'서비스 개발부'}).click();await page.getByRole('button',{name:'통합 메모 열기',exact:true}).click();note=page.getByRole('dialog',{name:'회사 통합 메모',exact:true});assert.equal(await note.getByRole('textbox').inputValue(),'전 부서 공유 메모\n회의는 라운지에서');await note.getByRole('button',{name:'통합 메모 닫기'}).click();
  await page.locator('.department-item').filter({hasText:'제품 개발부'}).click();await page.getByRole('button',{name:'화면 담당 대화 열기',exact:true}).click();
  let input=page.getByRole('textbox',{name:'업무 지시',exact:true}),handle=page.getByRole('separator',{name:'업무 지시 입력창 높이 조절',exact:true});
  const fontLarger=()=>page.getByRole('button',{name:'대화 글자 크게',exact:true});
  const fontSmaller=()=>page.getByRole('button',{name:'대화 글자 작게',exact:true});
  const fontPercent=percent=>page.getByRole('button',{name:`대화 글자 크기 ${percent}% · 기본값으로 재설정`,exact:true});
  const readFonts=()=>page.locator('aside.resizable-chat').evaluate(chat=>{
   const selectors=['.chat-title h3','.chat-member strong','.chat-settings summary','.model-setting select','.access-setting select',
    '.session-tools select','.message-meta time','.markdown p','.markdown h2','.markdown pre code','.markdown table','.composer textarea','.composer-hint'];
   return Object.fromEntries(selectors.map(selector=>[selector,parseFloat(getComputedStyle(chat.querySelector(selector)).fontSize)]));
  });
  await page.getByRole('heading',{name:'글자 크기 검증',exact:true}).waitFor();
  await fontPercent(100).waitFor();const defaultFonts=await readFonts();
  const mapFont=await page.locator('.floor-meta').evaluate(el=>getComputedStyle(el).fontSize);
  await fontLarger().press('Enter');await fontPercent(110).waitFor();await fontLarger().click();await fontPercent(120).waitFor();
  const enlargedFonts=await readFonts();
  for(const [selector,size] of Object.entries(defaultFonts)) assert.ok(Math.abs(enlargedFonts[selector]-size*1.2)<.1,selector);
  assert.equal(await page.locator('.floor-meta').evaluate(el=>getComputedStyle(el).fontSize),mapFont);
  await page.locator('.department-item').filter({hasText:'서비스 개발부'}).click();await page.getByRole('button',{name:'서버 담당 대화 열기',exact:true}).click();await fontPercent(120).waitFor();
  await page.locator('.department-item').filter({hasText:'제품 개발부'}).click();await page.getByRole('button',{name:'화면 담당 대화 열기',exact:true}).click();
  await input.fill('크기를 바꾸어도 유지되는 초안');let before=await input.boundingBox();const grip=await handle.boundingBox();
  await page.mouse.move(grip.x+grip.width/2,grip.y+grip.height/2);await page.mouse.down();await page.mouse.move(grip.x+grip.width/2+40,grip.y+grip.height/2-70,{steps:10});await page.mouse.up();
  await wait(page,s=>s.state.members.find(m=>m.id==='a-worker').composerHeight>before.height+30);let after=await input.boundingBox();assert.ok(after.height>before.height+30);assert.equal(after.width,before.width);assert.equal(await input.inputValue(),'크기를 바꾸어도 유지되는 초안');
  await handle.focus();await page.keyboard.press('ArrowDown');let state=await wait(page,s=>s.state.members.find(m=>m.id==='a-worker').composerHeight<after.height);const savedHeight=state.state.members.find(m=>m.id==='a-worker').composerHeight;
  await page.waitForTimeout(250);await page.screenshot({path:'.test-artifacts/lounge-composer-resize.png'});
  await page.getByRole('button',{name:'통합 메모 열기',exact:true}).click();note=page.getByRole('dialog',{name:'회사 통합 메모',exact:true});assert.match(await note.getByRole('textbox').inputValue(),/전 부서 공유/);await note.getByRole('button',{name:'통합 메모 닫기'}).click();
  await input.fill('조절한 입력창에서 보내는 업무');await input.press('Enter');await wait(page,s=>s.state.loungeCompletions.length===2&&s.state.members.find(m=>m.id==='a-worker').status==='idle');
  await lounge();assert.equal(await board.locator('li').count(),2);
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(760,900));await page.waitForTimeout(250);assert.equal(await page.locator('.company-lounge').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);await page.screenshot({path:'.test-artifacts/lounge-narrow.png',fullPage:true});
  const summary=board.locator('.lounge-completion-link > span').filter({hasText:'대화 입력창의 높이'});
  const presentation=await summary.evaluate(el=>{
   const style=getComputedStyle(el);
   return {whiteSpace:style.whiteSpace,textOverflow:style.textOverflow,clipped:el.scrollWidth>el.clientWidth,
    lines:el.getBoundingClientRect().height/parseFloat(style.lineHeight),title:el.title};
  });
  assert.equal(presentation.whiteSpace,'nowrap');assert.equal(presentation.textOverflow,'ellipsis');assert.equal(presentation.clipped,true);
  assert.ok(Math.abs(presentation.lines-1)<.1);assert.equal(presentation.title,await summary.textContent());
  await board.screenshot({path:'.test-artifacts/lounge-one-line-narrow.png'});
  await jump('대시보드 지표의 합계 계산을 수정했습니다','확인 후 새 완료 업무','화면 담당');
  await app.close();app=await launch();page=await app.firstWindow();await lounge();
  const restoredBoard=page.getByRole('region',{name:'완료 업무 게시판',exact:true});assert.equal(await restoredBoard.locator('li').count(),2);
  await restoredBoard.getByRole('button',{name:/대시보드 지표의 합계 계산을 수정했습니다/}).click();
  await page.locator('.message-jump-target').filter({hasText:'확인 후 새 완료 업무'}).waitFor();
  assert.match(await page.locator('.chat-messages').innerText(),/조절한 입력창에서 보내는 업무/);
  await page.getByRole('button',{name:'통합 메모 열기',exact:true}).click();note=page.getByRole('dialog',{name:'회사 통합 메모',exact:true});assert.match(await note.getByRole('textbox').inputValue(),/전 부서 공유/);await note.getByRole('button',{name:'통합 메모 닫기'}).click();
  await page.locator('.department-item').filter({hasText:'제품 개발부'}).click();await page.getByRole('button',{name:'화면 담당 대화 열기',exact:true}).click();handle=page.getByRole('separator',{name:'업무 지시 입력창 높이 조절',exact:true});assert.equal(Number(await handle.getAttribute('aria-valuenow')),savedHeight);
  await fontPercent(120).waitFor();
  await assert.rejects(page.evaluate(()=>window.office.adjustChatTextSize(2)));
  await page.evaluate(()=>window.office.setWorkspaceLayout({side:{x:0,y:0,width:300,height:620}}));
  for(const percent of [130,140,150,160]){await fontLarger().click();await fontPercent(percent).waitFor();}
  assert.equal(await fontLarger().isDisabled(),true);
  const chat=page.locator('aside.resizable-chat');
  assert.ok(await chat.evaluate(chat=>chat.scrollWidth<=chat.clientWidth+1),'maximum fonts fit the narrow chat');
  await chat.screenshot({path:'.test-artifacts/chat-font-enlarged.png'});
  await fontPercent(160).click();await fontPercent(100).waitFor();
  for(const percent of [90,80]){await fontSmaller().click();await fontPercent(percent).waitFor();}
  const smallerFonts=await readFonts();
  for(const [selector,size] of Object.entries(defaultFonts)) assert.ok(Math.abs(smallerFonts[selector]-size*.8)<.1,selector);
  assert.equal(await fontSmaller().isDisabled(),true);
  console.log('PASS: lounge summary and transcript links, persistent global chat font scaling and bounds, shared memo and composer resize');
 }finally{await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
