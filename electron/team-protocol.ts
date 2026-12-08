import { parseTodoDocument } from './todo-document';
import type { TeamRun, TeamTask, UsageSnapshot } from './types';
export const teamActive = (run: TeamRun) => ['planning','running'].includes(run.status);
export function weeklyRemaining(usage: UsageSnapshot, now=Date.now()): number | null {
  if(usage.status!=='available'||!usage.updatedAt||now-usage.updatedAt>150000)return null;
  const bucket=usage.buckets.find(b=>b.id==='codex')||usage.buckets[0];
  const week=[bucket?.primary,bucket?.secondary].find(w=>w?.durationMinutes===10080);
  return week && (!week.resetsAt||week.resetsAt>now) ? week.remainingPercent : null;
}
export function todoItems(text:string) {
  return parseTodoDocument(text).filter(item=>!item.completed);
}
export function jsonAnswer(text:string):any {
  const raw=text.trim().replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,'');
  try{return JSON.parse(raw);}catch{throw new Error('팀장의 응답이 올바른 JSON 형식이 아닙니다.');}
}
export interface TeamReviewDecision {
  decision:'completed'|'retry'|'blocked';
  summary:string;
  blockedReason?:string;
  nextMemberId?:string;
  instruction?:string;
}
export function parseTeamReview(answer:string):TeamReviewDecision {
  const raw=jsonAnswer(answer);
  if(typeof raw.summary!=='string'||!raw.summary.trim())throw new Error('팀장 검토에 검토 결과가 필요합니다.');
  const instruction=typeof raw.instruction==='string'?raw.instruction.trim():'';
  let decision=raw.decision;
  if(decision===undefined && typeof raw.accepted==='boolean')decision=raw.accepted?'completed':instruction?'retry':'blocked';
  if(!['completed','retry','blocked'].includes(decision))throw new Error('팀장 검토는 completed, retry, blocked 중 하나여야 합니다.');
  // A negative review without a new action must never repeat the previous instruction.
  if(decision==='retry'&&!instruction)decision='blocked';
  if(decision==='retry'&&raw.nextMemberId!==undefined&&typeof raw.nextMemberId!=='string')throw new Error('재배정 담당자 ID가 올바르지 않습니다.');
  return {decision,summary:raw.summary.trim(),blockedReason:decision==='blocked'?(typeof raw.blockedReason==='string'&&raw.blockedReason.trim()?raw.blockedReason.trim():raw.summary.trim()):undefined,nextMemberId:raw.nextMemberId,instruction};
}
export function parseTeamPlan(answer:string,todo:string,memberIds:string[]):TeamTask[] {
  const allItems=parseTodoDocument(todo),items=allItems.filter(item=>!item.completed),raw=jsonAnswer(answer);
  if(!Array.isArray(raw.tasks)||raw.tasks.length!==items.length||items.length>60)throw new Error('팀 계획에 모든 To-Do 항목이 한 번씩 포함되어야 합니다(최대 60개).');
  const seen=new Set<string>();
  const tasks:TeamTask[]=raw.tasks.map((t:any)=>{
    const item=items.find(i=>i.id===t.id);
    if(!item||seen.has(t.id)||!memberIds.includes(t.memberId)||typeof t.instruction!=='string'||!t.instruction.trim()||t.instruction.length>40000||!Array.isArray(t.dependsOn)||!t.dependsOn.every((d:any)=>typeof d==='string'&&d!==t.id&&allItems.some(i=>i.id===d))||!Array.isArray(t.files)||!t.files.every((f:any)=>typeof f==='string'&&f.length>0&&f.length<300))throw new Error('팀장의 담당자·지시·의존 관계·수정 파일 계획을 확인해 주세요.');
    seen.add(t.id);return {...item,memberId:t.memberId,instruction:t.instruction.trim(),dependsOn:[...new Set<string>([...t.dependsOn,...(item.declaredDependencies||[])])].filter(id=>!allItems.find(i=>i.id===id)!.completed),files:t.files,status:'pending',attempts:0};
  });
  const visited=new Set<string>();
  const visit=(id:string,stack:Set<string>)=>{
    if(visited.has(id))return;
    if(stack.has(id))throw new Error('팀 계획의 선행 관계에 순환이 있습니다.');
    for(const dep of tasks.find(t=>t.id===id)!.dependsOn)visit(dep,new Set([...stack,id]));
    visited.add(id);
  };
  tasks.forEach(t=>visit(t.id,new Set()));
  return tasks;
}
export function filesConflict(a:string[],b:string[]) {
  const clean=(s:string)=>s.replace(/\\/g,'/').replace(/^(\.\/)+/,'').replace(/\/+$/,'').toLowerCase();
  return a.some(x=>b.some(y=>x.includes('*')||y.includes('*')||/^(\/|[A-Za-z]:)|(^|[\\/])\.\.([\\/]|$)/.test(x)||/^(\/|[A-Za-z]:)|(^|[\\/])\.\.([\\/]|$)/.test(y)||clean(x)===clean(y)||clean(x).startsWith(clean(y)+'/')||clean(y).startsWith(clean(x)+'/')));
}
export function teamReport(run:TeamRun) {
  const statusNames:Record<string,string>={planning:'배정 계획 중',running:'수행 중',stopping:'중지 중',stopped:'중지',completed:'완료',partial:'진행 가능한 업무 종료 · 미완료 있음',blocked:'검증·환경 보류',waiting:'선행 업무 보류',failed:'실패',pending:'배정 대기',sharing:'선행 작업 완료 공유 중',reporting:'팀장 보고 중',questioning:'팀장 질문 중',interrupted:'중단'};
  const name=(id?:string)=>run.members.find(m=>m.id===id)?.name || (id===run.managerId?run.managerName:id||'팀장');
  if(run.orchestration === 'manager') return `# 팀 업무 보고서\n\n- 팀장: ${run.managerName}\n- 상태: ${statusNames[run.status]}\n- 시작: ${new Date(run.startedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}\n\n${run.managerReport || '팀장이 보고서를 작성하고 있습니다.'}\n\n## 앱 전달 기록\n\n${run.events.map(e=>`### ${new Date(e.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} · ${e.kind} · ${name(e.memberId)}\n\n${e.text}\n`).join('\n')}`;
  return `# 팀 업무 보고서\n\n- 팀장: ${run.managerName}\n- 상태: ${statusNames[run.status]}\n- 시작: ${new Date(run.startedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}\n- 중지 기준: 주간 잔여 자본 ${run.stopRemaining}% 이하\n\n## 업무 지시\n\n${run.request}\n${run.reason?`중지·오류 사유: ${run.reason}\n`:''}\n## To-Do 업무별 결과\n\n${run.todoText.replace(/^# /gm,'### ')}\n\n## 항목별 배정\n\n${run.tasks.map(t=>`- ${t.id} · ${t.title} · ${name(t.memberId)} · ${statusNames[t.status]} · 시도 ${t.attempts}회${t.reason?`\n  - 보류·실패 사유: ${t.reason}`:''}\n  - 선행: ${t.dependsOn.join(', ')||'없음'}\n  - 지시: ${t.instruction}`).join('\n')}\n\n## 배정·지시·업무 보고 기록\n\n${run.events.map(e=>`### ${new Date(e.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})} · ${e.kind}${e.taskId?` · ${e.taskId}`:''} · ${name(e.memberId)}\n\n${e.text}\n`).join('\n')}`;
}
