import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { RoleProfile } from './types';
export const roleCatalog = [
  {id:'frontend',name:'프론트엔드 개발자',folder:'프론트엔드 개발자'},
  {id:'backend',name:'백엔드 개발자',folder:'백엔드 개발자'},
  {id:'fullstack',name:'풀스택 개발자',folder:'풀스택 개발자'},
  {id:'designer',name:'UI/UX 디자이너',folder:'UI UX 디자이너'},
  {id:'qa',name:'QA 엔지니어',folder:'QA 엔지니어'},
  {id:'ai-fullstack',name:'AI 풀스택 엔지니어',folder:'AI 풀스택 엔지니어'},
  {id:'vision-fullstack',name:'비젼 풀스택 엔지니어',folder:'비젼 풀스택 엔지니어'},
  {id:'interactive-artist',name:'인터랙티브 아티스트',folder:'인터랙티브 아티스트'},
  {id:'ai-planner',name:'AI 기획자',folder:'AI 기획자'},
  {id:'patent-attorney',name:'변리사',folder:'변리사'},
  {id:'product-counsel',name:'제품 법무 담당 사내변호사(Product Counsel)',folder:'제품 법무 담당 사내변호사(Product Counsel)'},
  {id:'financial-accountant',name:'회계사',folder:'회계사'},
  {id:'finance-specialist',name:'재무 담당자',folder:'재무 담당자'},
  {id:'investment-portfolio-manager',name:'투자 포트폴리오 매니저',folder:'투자 포트폴리오 매니저'},
  {id:'app-service-planner',name:'앱 서비스 기획자',folder:'앱 서비스 기획자'},
  {id:'sns-performance-marketer',name:'SNS 퍼포먼스 마케터',folder:'SNS 퍼포먼스 마케터'},
  {id:'business-strategist',name:'사업전략 기획자(Business Strategist)',folder:'사업전략 기획자(Business Strategist)'},
  {id:'product-development-engineer',name:'제품 개발 엔지니어',folder:'제품 개발 엔지니어'},
  {id:'chemical-engineer',name:'화학공학자',folder:'화학공학자'},
  {id:'robotics-engineer',name:'로봇 엔지니어',folder:'로봇 엔지니어'},
  {id:'physical-ai-engineer',name:'피지컬 AI 엔지니어',folder:'피지컬 AI 엔지니어'},
  {id:'3d-artist',name:'3D 아티스트',folder:'3D 아티스트'},
];
function location(root:string,id:string,create=false) {
  const role=roleCatalog.find(r=>r.id===id);
  if(!role)throw new Error('사용할 수 없는 역할입니다.');
  let dir=realpathSync(root);
  for(const part of ['role-prompts',role.folder]) {
    dir=path.join(dir,part);
    if(existsSync(dir)) {if(lstatSync(dir).isSymbolicLink() || !lstatSync(dir).isDirectory())throw new Error('인재상 폴더는 실제 폴더여야 합니다.');}
    else if(create)mkdirSync(dir);
  }
  const file=path.join(dir,'인재상.md');
  try{const stat=lstatSync(file);if(!stat.isFile() || stat.isSymbolicLink())throw new Error('인재상은 일반 파일이어야 합니다.');if(stat.size>100000)throw new Error('인재상은 100KB 이하로 작성해 주세요.');}
  catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
  return {role,file};
}
export function readRoleProfile(root:string,id:string):RoleProfile {
  const {role,file}=location(root,id);
  const bundled=location(path.join(__dirname,'..'),id).file;
  return {id:role.id,name:role.name,path:file,text:readFileSync(existsSync(file)?file:bundled,'utf8')};
}
export function saveRoleProfile(root:string,id:string,text:string,base:string) {
  if(typeof text!=='string'||!text.trim()||Buffer.byteLength(text)>100000)throw new Error('인재상을 1~100KB로 작성해 주세요.');
  if(readRoleProfile(root,id).text!==base)throw new Error('인재상 파일이 변경되었습니다. 내용을 복사한 뒤 다시 열어 주세요.');
  const {file}=location(root,id,true),temp=path.join(path.dirname(file),`.${randomUUID()}.tmp`);
  try{writeFileSync(temp,text,{flag:'wx',mode:0o600});renameSync(temp,file);}finally{if(existsSync(temp))unlinkSync(temp);}
  return readRoleProfile(root,id);
}
