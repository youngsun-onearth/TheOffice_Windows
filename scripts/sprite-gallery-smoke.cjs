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
  const root = fs.mkdtempSync(path.join(process.cwd(), ".test-artifacts/sprite-gallery-")),
    data = path.join(root, "data"),
    project = path.join(root, "project"),
    stub = path.join(root, "codex-stub");
  fs.mkdirSync(data);
  fs.mkdirSync(project);
  fs.writeFileSync(
    stub,
    `#!/usr/bin/env node
const control=${JSON.stringify(root)};const fs=require('node:fs');const readline=require('node:readline');const send=x=>process.stdout.write(JSON.stringify(x)+'\\n');
readline.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;let result={};if(m.method==='model/list')result={data:[{id:'test',model:'test',displayName:'Test',isDefault:true}],nextCursor:null};if(m.method==='account/read')result={account:{type:'chatgpt',email:'test@local'}};if(m.method==='account/rateLimits/read')result={};if(m.method==='thread/start')result={thread:{id:'test-thread-'+Math.random().toString(36).slice(2)}};if(m.method==='turn/start'){result={turn:{id:'test-turn'}};let resumed=false;const ticker=setInterval(()=>{if(!resumed&&fs.existsSync(control+'/resume')){resumed=true;send({method:'item/agentMessage/delta',params:{threadId:'test-thread',turnId:'test-turn',itemId:'answer',delta:'새로운 진행을 확인했습니다.'}});}if(fs.existsSync(control+'/finish')){clearInterval(ticker);send({method:'turn/completed',params:{threadId:'test-thread',turn:{id:'test-turn',status:'completed'}}});}},50);}send({id:m.id,result});});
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
  const env = { ...process.env, PIXEL_OFFICE_DATA: data };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: process.env.OFFICE_TEST_APP, args: process.env.OFFICE_TEST_APP ? [] : ["."], env });
  try {
    const page=await app.firstWindow();
    const stand=JSON.parse(fs.readFileSync('assets/characters/standing-bounds.json'));
    const work=JSON.parse(fs.readFileSync('assets/characters/working-bounds.json'));
    const data=file=>'data:image/png;base64,'+fs.readFileSync('assets/characters/'+file).toString('base64');
    for(let group=0;group<6;group++){
      const assets=[data(group?'office-cast-'+group+'.png':'office-cast-atlas.png'),data('office-working-'+group+'.png'),data('office-working-6.png')];
      let cells='';
      for(let row=0;row<12;row++)for(let col=0;col<8;col++){
        const sheet=group===1&&row>=10?6:group;
        const meta=row<4?stand[group]:work[sheet];
        const r=row<4?row:sheet===6?row-10:row-4;
        const box=meta.columns[col][r];
        const scale=Math.min(60/box[2],88/box[3]);
        cells+=`<g transform="translate(${col*100} ${row*100})"><rect width="100" height="100" fill="${row%2?'#b8c9b8':'#d5dfcc'}"/><svg x="${50-box[2]*scale/2}" y="${96-box[3]*scale}" width="${box[2]*scale}" height="${box[3]*scale}" viewBox="${box.join(' ')}" overflow="hidden"><use href="#asset${row<4?0:sheet===6?2:1}"/></svg></g>`;
      }
      await page.setContent(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"><defs>${assets.map((url,i)=>`<image id="asset${i}" href="${url}" width="${(i===0?stand[group]:work[i===2?6:group]).width}" height="${(i===0?stand[group]:work[i===2?6:group]).height}"/>`).join('')}</defs>${cells}</svg>`);
      await page.evaluate(async assets=>{await Promise.all(assets.map(src=>new Promise((resolve,reject)=>{const im=new Image();im.onload=resolve;im.onerror=reject;im.src=src;})));},assets);
      await page.screenshot({path:'.test-artifacts/frame-gallery-'+group+'.png',fullPage:true});
    }
    console.log('PASS: rendered all standing and working frames for 48 characters');
  } finally {await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
