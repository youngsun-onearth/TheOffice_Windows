import { existsSync,lstatSync,mkdirSync,realpathSync,renameSync,writeFileSync,unlinkSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { TeamRun } from './types';
import { teamReport } from './team-protocol';
export function writeTeamReport(project:string,run:TeamRun) {
  let dir=realpathSync(project);
  for(const part of ['docs','office']){dir=path.join(dir,part);if(existsSync(dir)){if(lstatSync(dir).isSymbolicLink()||!lstatSync(dir).isDirectory())throw new Error('팀 보고서 폴더는 실제 프로젝트 내부 폴더여야 합니다.');}else mkdirSync(dir);}
  if(!/^[a-zA-Z0-9-]{1,80}$/.test(run.id))throw new Error('잘못된 팀 업무 ID입니다.');
  const file=path.join(dir,`team-${run.id}.md`);
  try{const stat=lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink())throw new Error('팀 보고서 저장 위치가 일반 파일이 아닙니다.');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
  const temp=path.join(dir,`.team-${randomUUID()}.tmp`);
  try{writeFileSync(temp,teamReport(run),{flag:'wx',mode:0o600});renameSync(temp,file);}finally{if(existsSync(temp))unlinkSync(temp);}
  return file;
}
