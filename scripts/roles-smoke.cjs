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
  const root = fs.mkdtempSync(path.join(process.cwd(), ".test-artifacts/roles-ui-")),
    data = path.join(root, "data"),
    project = path.join(root, "project"),
    stub = path.join(root, "codex-stub");
  fs.mkdirSync(data);
  fs.mkdirSync(project);
  fs.writeFileSync(
    stub,
    `#!/usr/bin/env node
const control=${JSON.stringify(root)};const fs=require('node:fs');const readline=require('node:readline');const send=x=>process.stdout.write(JSON.stringify(x)+'\\n');
readline.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'test@local'}};if(m.method==='account/rateLimits/read')result={};if(m.method==='thread/start')result={thread:{id:'test-thread-'+Math.random().toString(36).slice(2)}};if(m.method==='thread/resume')result={thread:{id:m.params.threadId}};if(m.method==='turn/start'){fs.appendFileSync(control+'/turn-inputs',JSON.stringify(m.params)+'\\n');result={turn:{id:'test-turn'}};let resumed=false;const ticker=setInterval(()=>{if(!resumed&&fs.existsSync(control+'/resume')){resumed=true;send({method:'item/agentMessage/delta',params:{threadId:m.params.threadId,turnId:'test-turn',itemId:'answer',delta:'새로운 진행을 확인했습니다.'}});}if(fs.existsSync(control+'/finish')){fs.unlinkSync(control+'/finish');clearInterval(ticker);send({method:'turn/completed',params:{threadId:m.params.threadId,turn:{id:'test-turn',status:'completed'}}});}},50);}send({id:m.id,result});});
`,
    { mode: 0o755 },
  );
  fs.writeFileSync(
    path.join(data, "office.json"),
    JSON.stringify({
      version: 1,
      officeProject: project,
      departments: [],
      members: [],
      archives: [],
      activities: [],
      codexPath: stub,
    }),
  );
  const env = { ...process.env, PIXEL_OFFICE_DATA: data, PIXEL_OFFICE_DESKTOP_IPC: path.join(root, "unused-desktop.sock") };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: process.env.OFFICE_TEST_APP, args: process.env.OFFICE_TEST_APP ? [] : ["."], env });
  try {
    const page=await app.firstWindow();await stateWhen(page,s=>s.connection.models.length>0);
    const department=await page.evaluate(project=>window.office.createDepartment('역할 검증',project),project);
    await page.getByRole('button',{name:'역할·인재상',exact:true}).click();
    const library=page.getByRole('dialog',{name:'역할·인재상',exact:true});
    const counselName='제품 법무 담당 사내변호사(Product Counsel)';
    const productDeveloper='제품 개발 엔지니어';
    const strategist='사업전략 기획자(Business Strategist)';
    const accountant='회계사';
    const financeSpecialist='재무 담당자';
    const portfolioManager='투자 포트폴리오 매니저';
    const snsMarketer='SNS 퍼포먼스 마케터';
    const chemicalEngineer='화학공학자';
    const ventureRoles=['AI 풀스택 엔지니어','비젼 풀스택 엔지니어','인터랙티브 아티스트','AI 기획자','변리사','앱 서비스 기획자','로봇 엔지니어','피지컬 AI 엔지니어','3D 아티스트','UI/UX 디자이너',counselName,productDeveloper,strategist,accountant,financeSpecialist,portfolioManager,snsMarketer,chemicalEngineer];
    const names=['QA 엔지니어','프론트엔드 개발자','백엔드 개발자','풀스택 개발자',...ventureRoles];
    for(const name of names){
      await library.getByRole('button',{name,exact:true}).click();
      const persona=await library.getByRole('textbox',{name:'인재상 지침'}).inputValue();
      assert.ok(persona.startsWith(`# ${name} 인재상`));
      assert.match(persona,/인수인계/);
      if(ventureRoles.includes(name))assert.match(persona,/## 신사업 발굴 회의/);
      if(name===accountant)await library.screenshot({path:'.test-artifacts/accountant-role-profile.png'});
      if(name===financeSpecialist)await library.screenshot({path:'.test-artifacts/finance-role-profile.png'});
      if(name===portfolioManager)await library.screenshot({path:'.test-artifacts/portfolio-manager-role-profile.png'});
      if(name===snsMarketer)await library.screenshot({path:'.test-artifacts/sns-marketer-role-profile.png'});
      if(name===chemicalEngineer)await library.screenshot({path:'.test-artifacts/chemical-engineer-role-profile.png'});
    }
    assert.equal(await library.getByRole('button',{name:'개발 팀장',exact:true}).count(),0);
    await library.getByRole('button',{name:names[0],exact:true}).click();
    const original=await library.getByRole('textbox',{name:'인재상 지침'}).inputValue();
    await library.getByRole('textbox',{name:'인재상 지침'}).fill(original+'\n추가 인재상: 사용자 검증 기준을 반드시 확인합니다.');
    await library.getByRole('button',{name:'인재상 저장',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.role-profiles-dialog [role=status]')?.textContent.includes('저장했습니다'));
    assert.match(fs.readFileSync(path.join(project,'role-prompts',names[0],'인재상.md'),'utf8'),/추가 인재상/);
    await page.waitForTimeout(250);await page.screenshot({path:'.test-artifacts/role-profiles-ui.png'});
    await library.getByRole('button',{name:'인재상 닫기'}).click();
    await page.getByRole('button',{name:'팀원 추가',exact:true}).first().click();
    for(const name of names)assert.equal(await page.locator('.hire-role-profiles').getByRole('button',{name,exact:true}).count(),1);
    await page.locator('.hire-role-profiles').getByRole('button',{name:names[0],exact:true}).click();
    await page.getByRole('textbox',{name:'팀원 이름',exact:true}).fill('QA 담당');
    await page.getByRole('button',{name:'인재상 지침 보기·수정',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.role-profiles-dialog textarea')?.value.includes('추가 인재상'));
    assert.match(await library.getByRole('textbox',{name:'인재상 지침'}).inputValue(),/추가 인재상/);
    await library.getByRole('button',{name:'인재상 닫기'}).click();
    await page.waitForTimeout(300);
    await page.locator('.hire-role-profiles').screenshot({path:'.test-artifacts/hire-role-cards.png'});
    await page.getByRole('button',{name:'팀원 입사시키기',exact:true}).click();
    await stateWhen(page,s=>s.state.members.some(m=>m.roleProfile?.id==='qa' && m.threadId));
    for(let i=0;i<200&&!fs.existsSync(path.join(root,'turn-inputs'));i++)await page.waitForTimeout(50);
    const turns=fs.readFileSync(path.join(root,'turn-inputs'),'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(turns.length,1);const input=turns[0].input[0].text;
    assert.match(input,/추가 인재상/);assert.ok(input.indexOf('<role_profile>')<input.indexOf('<previous_handoff>'));
    assert.equal(turns[0].sandboxPolicy.type,'readOnly');
    fs.writeFileSync(path.join(root,'finish'),'done');
    await stateWhen(page,s=>s.state.members.some(m=>m.roleProfile?.id==='qa' && m.hasOnboarded && m.status==='idle'));
    const state=await page.evaluate(()=>window.office.snapshot());assert.equal(state.state.members[0].instructionCount,0);
    assert.equal(state.state.members[0].role,names[0]);
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('.member-nametag span')).some(el=>el.textContent==='QA'));
    const readTurns=()=>fs.readFileSync(path.join(root,'turn-inputs'),'utf8').trim().split('\n').map(JSON.parse);
    const hires=[
      {id:'vision-fullstack', role:'비젼 풀스택 엔지니어', name:'비젼 담당', persona:/영상 입력/, prompt:/컴퓨터 비전/},
      {id:'product-counsel', role:counselName, name:'제품 법무 담당', persona:/출시 전 확인 조건/, prompt:/개인정보 수집·이용·공유·보관·삭제/},
      {id:'product-development-engineer', role:productDeveloper, name:'제품 개발 담당', persona:/부품명세서/, prompt:/AI 카메라 모듈/},
      {id:'financial-accountant', role:accountant, name:'회계 담당', persona:/결산 검토표/, prompt:/현금흐름 분석/},
      {id:'finance-specialist', role:financeSpecialist, name:'자금 담당', persona:/자금수지표/, prompt:/자금 조달과 운용/},
      {id:'investment-portfolio-manager', role:portfolioManager, name:'투자 운용 담당', persona:/포트폴리오 설계서/, prompt:/주식·달러·엔화·금/},
      {id:'sns-performance-marketer', role:snsMarketer, name:'SNS 마케팅 담당', persona:/캠페인 브리프/, prompt:/전환당 비용\(CPA\)/},
      {id:'chemical-engineer', role:chemicalEngineer, name:'공정 설계 담당', persona:/공정 흐름도/, prompt:/물질수지와 에너지수지/},
      {id:'business-strategist', role:strategist, name:'사업전략 담당', persona:/사업 로드맵/, prompt:/목표 시장·고객/, position:'manager'},
    ];
    for (const hire of hires) {
      const start=readTurns().length;
      await page.getByRole('button',{name:'팀원 추가',exact:true}).first().click();
      await page.locator('.hire-role-profiles').getByRole('button',{name:hire.role,exact:true}).click();
      if (hire.position) {
        await page.getByRole('combobox',{name:'팀원 자리',exact:true}).selectOption(hire.position);
        assert.equal(await page.locator('.hire-role-profiles').getByRole('button',{name:hire.role,exact:true}).getAttribute('aria-pressed'),'true');
      }
      await page.getByRole('textbox',{name:'팀원 이름',exact:true}).fill(hire.name);
      await page.getByRole('button',{name:'팀원 입사시키기',exact:true}).click();
      for(let i=0;i<200&&readTurns().length===start;i++)await page.waitForTimeout(50);
      fs.writeFileSync(path.join(root,'finish'),'done');
      const ready=await stateWhen(page,s=>s.state.members.some(m=>m.roleProfile?.id===hire.id&&m.hasOnboarded&&m.status==='idle'));
      const member=ready.state.members.find(m=>m.roleProfile?.id===hire.id);
      assert.equal(member.role,hire.role);
      assert.equal(member.position,hire.position || 'developer');
      assert.equal(member.instructionCount,0);
      assert.match(member.roleProfile.text,hire.persona);
      const turn=readTurns()[start];
      assert.equal(turn.threadId,member.threadId);
      assert.equal(turn.sandboxPolicy.type,'readOnly');
      const profile=turn.input[0].text.match(/<role_profile>([\s\S]*?)<\/role_profile>/)?.[1] || '';
      assert.match(profile,hire.prompt);
      assert.match(profile,/## 신사업 발굴 회의/);
      assert.doesNotMatch(turn.input[0].text,/<office_team_lead>/);
    }
    const leader=(await page.evaluate(()=>window.office.snapshot())).state.members.find(member=>member.position==='manager');
    await page.getByRole('button',{name:'팀장 전문 역할 변경',exact:true}).click();
    const edit=page.getByRole('dialog',{name:'팀장 전문 역할 변경',exact:true});
    await edit.getByRole('combobox',{name:'팀장 인재상 선택',exact:true}).selectOption('product-development-engineer');
    await edit.getByRole('button',{name:'역할 저장',exact:true}).click();
    const changed=await stateWhen(page,s=>s.state.members.some(m=>m.id===leader.id&&m.roleProfile?.id==='product-development-engineer'));
    assert.equal(changed.state.members.find(m=>m.id===leader.id).threadId,leader.threadId);
    console.log('PASS: selectable roles, read-only onboarding including the Investment Portfolio Manager, and specialty edits preserve the thread');
  }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
