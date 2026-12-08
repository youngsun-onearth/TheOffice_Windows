const { _electron: electron } = require("./test-electron.cjs"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
async function stateWhen(page, predicate) {
  for (let i = 0; i < 450; i++) {
    const s = await page.evaluate(() => window.office.snapshot());
    if (predicate(s)) return s;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw Error("state timeout");
}
(async () => {
  const root = fs.mkdtempSync(path.join(process.cwd(), ".test-artifacts/attachments-ui-")),
    data = path.join(root, "data"),
    project = path.join(root, "project"),
    stub = path.join(root, "codex-stub");
  fs.mkdirSync(data);
  fs.mkdirSync(project);
  fs.writeFileSync(
    stub,
    `#!/usr/bin/env node
const control=${JSON.stringify(root)};const fs=require('node:fs');const readline=require('node:readline');const send=x=>process.stdout.write(JSON.stringify(x)+'\\n');
readline.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'test@local'}};if(m.method==='account/rateLimits/read')result={};if(m.method==='thread/start')result={thread:{id:'test-thread-'+Math.random().toString(36).slice(2)}};if(m.method==='turn/start'){fs.appendFileSync(control+'/inputs',JSON.stringify(m.params.input)+'\\n');result={turn:{id:'test-turn'}};let resumed=false;const ticker=setInterval(()=>{if(!resumed&&fs.existsSync(control+'/resume')){resumed=true;send({method:'item/agentMessage/delta',params:{threadId:m.params.threadId,turnId:'test-turn',itemId:'answer',delta:'새로운 진행을 확인했습니다.'}});}if(fs.existsSync(control+'/finish')){fs.unlinkSync(control+'/finish');clearInterval(ticker);send({method:'turn/completed',params:{threadId:m.params.threadId,turn:{id:'test-turn',status:'completed'}}});}},50);}send({id:m.id,result});});
`,
    { mode: 0o755 },
  );
  fs.writeFileSync(
    path.join(data, "office.json"),
    JSON.stringify({
      version: 1,
      departments: [],
      members: [],
      archives: [],
      activities: [],
      codexPath: stub,
    }),
  );
  const env = { ...process.env, PIXEL_OFFICE_DATA: data, PIXEL_OFFICE_DESKTOP_IPC:path.join(root,"unused.sock") };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: process.env.OFFICE_TEST_APP, args: process.env.OFFICE_TEST_APP ? [] : ["."], env });
  try {
    const page=await app.firstWindow();await stateWhen(page,s=>s.connection.models.length>0);
    const setup=await page.evaluate(async project=>{const d=await window.office.createDepartment('첨부 검증',project);const m=await window.office.hire(d.id,'첨부 담당','개발','test');return {d,m};},project);
    await stateWhen(page,s=>s.state.members.every(m=>!m.journey));
    await page.getByRole('button',{name:'첨부 담당 대화 열기',exact:true}).click();
    const png=path.join(root,'화면 참고.png'),doc=path.join(root,'요구사항.txt');fs.copyFileSync('assets/icon.png',png);fs.writeFileSync(doc,'버튼과 간격을 참고 이미지에 맞춰 주세요.');
    const picker=page.getByLabel('첨부파일 선택',{exact:true}),composer=page.locator('.composer-wrap');
    await picker.setInputFiles([png,doc]);
    await page.waitForFunction(()=>document.querySelectorAll('.composer-wrap .attachment-card').length===2);
    assert.equal(await composer.getByRole('img',{name:'화면 참고.png'}).count(),1);
    await composer.getByRole('button',{name:'요구사항.txt 첨부 제거',exact:true}).click();
    await page.getByRole('textbox',{name:'업무 지시',exact:true}).evaluate(el=>{
      const data=new DataTransfer();data.items.add(new File(['붙여넣은 참고 내용'],'붙여넣기.txt',{type:'text/plain'}));el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true}));
    });
    await page.waitForFunction(()=>document.querySelectorAll('.composer-wrap .attachment-card').length===2);
    await page.getByRole('textbox',{name:'업무 지시',exact:true}).fill('첨부 이미지와 문서에 맞춰 수정해 주세요.');
    await page.screenshot({path:'.test-artifacts/attachments-composer.png'});
    await page.getByRole('button',{name:'업무 지시 보내기',exact:true}).click();
    let state=await stateWhen(page,s=>s.state.members[0].messages.some(m=>m.role==='user'&&m.attachments?.length===2));
    await page.waitForFunction(()=>document.querySelectorAll('.message.user .attachment-card').length===2);
    assert.equal(await page.locator('.message.user .attachment-card').count(),2);
    const initial=JSON.parse(fs.readFileSync(path.join(root,'inputs'),'utf8').trim().split('\n')[0]);
    assert.equal(initial[1].type,'localImage');assert.ok(initial[0].text.includes('붙여넣기.txt'));
    assert.ok(fs.readFileSync(initial[1].path).equals(fs.readFileSync(png)));
    await composer.evaluate(el=>{const data=new DataTransfer();data.items.add(new File(['예약 첨부 원문'],'예약 문서.md',{type:'text/markdown'}));el.dispatchEvent(new DragEvent('drop',{dataTransfer:data,bubbles:true,cancelable:true}));});
    await page.waitForFunction(()=>document.querySelectorAll('.composer-wrap .attachment-card').length===1);
    await page.getByRole('textbox',{name:'업무 지시',exact:true}).fill('첨부 예약 작업');
    await page.getByRole('button',{name:'다음 업무 예약',exact:true}).click();
    await stateWhen(page,s=>s.state.members[0].queuedMessages?.[0]?.attachments?.length===1);
    await page.locator('.queued-edit').first().click();await page.getByRole('textbox',{name:'예약 업무 내용'}).fill('수정한 첨부 예약');await page.getByRole('button',{name:'저장',exact:true}).click();
    fs.writeFileSync(path.join(root,'finish'),'yes');
    state=await stateWhen(page,s=>s.state.members[0].messages.filter(m=>m.role==='user').length===2);
    assert.equal(state.state.members[0].messages.filter(m=>m.role==='user')[1].attachments[0].name,'예약 문서.md');
    const second=JSON.parse(fs.readFileSync(path.join(root,'inputs'),'utf8').trim().split('\n')[1]);assert.ok(second[0].text.includes('예약 문서.md'));
    await page.screenshot({path:'.test-artifacts/attachments-history.png'});
    fs.writeFileSync(path.join(root,'finish'),'yes');await stateWhen(page,s=>s.state.members[0].status==='idle');
    await picker.setInputFiles(doc);await page.waitForFunction(()=>document.querySelectorAll('.composer-wrap .attachment-card').length===1);
    assert.equal(await page.getByRole('button',{name:'업무 지시 보내기',exact:true}).isEnabled(),true);
    await page.getByRole('button',{name:'업무 지시 보내기',exact:true}).click();
    await stateWhen(page,s=>s.state.members[0].messages.filter(m=>m.role==='user').length===3);
    fs.writeFileSync(path.join(root,'finish'),'yes');await stateWhen(page,s=>s.state.members[0].status==='idle');
    await page.reload();await page.getByRole('button',{name:'첨부 담당 대화 열기',exact:true}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.message.user .attachment-card').length===4);
    const invalid=path.join(root,'깨진.png');fs.writeFileSync(invalid,'not an image');await picker.setInputFiles(invalid);
    await page.getByText('이미지를 읽을 수 없습니다.',{exact:false}).waitFor();assert.equal(await composer.locator('.attachment-card').count(),0);
    console.log('PASS: picker, image previews, removal, pasted and dropped files, localImage RPC, queued edits, file-only sending, persisted history and invalid image errors');
  } finally {const page=await app.firstWindow().catch(()=>null);if(page)await page.evaluate(async()=>{const s=await window.office.snapshot();for(const m of s.state.members)if(['working','approval'].includes(m.status))await window.office.interrupt(m.id);}).catch(()=>{});await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
