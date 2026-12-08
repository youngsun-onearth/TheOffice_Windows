import type {OfficeState,Member,LoungeCompletion,TeamRun,WorkLog} from './types';
import {journalLine,journalRequestMessage,journalResult} from './work-journal';
import {needsWorkAttention} from './work-results';

const officeDay=(at:number)=>new Date(at).toLocaleDateString('en-CA',{timeZone:'Asia/Seoul'});
const genericResult = /^(?:(?:구현|업무|작업)[을를]? )?(?:완료(?:했습니다|되었습니다)?|확인했습니다|수정했습니다|반영했습니다|적용했습니다|마쳤습니다|결과|요약|보고서|변경 내용|검증 결과|상세 결과 기록 없음)[.!?:]?$/;
const statementBoundary = /(?<=[.!?。！？]) +(?:· +)?|(?<=(?:완료|수정|개선|추가|정리|검토|갱신|반영|적용|통과)) · /;
function resultSummary(report: string) {
  const statements = journalResult(report).flatMap(line => line.split(statementBoundary)).filter(Boolean);
  const summary = statements.find(statement => !genericResult.test(statement)) ?? statements[0] ?? '업무 완료';
  return journalLine(summary, 64);
}
function resultDetails(report: string, messageId: string | null = null) {
  return { summary: resultSummary(report), messageId };
}
export function loungeCompletion(state:OfficeState,member:Member,id:string,at:number,report:string,source:LoungeCompletion['source'],messageId:string|null=null):LoungeCompletion{
  const department=state.departments.find(d=>d.id===member.departmentId);
  return {id,at,memberId:member.id,memberName:member.name,departmentId:member.departmentId,departmentName:department?.name||'공용 Office',source,...resultDetails(report, messageId)};
}

function personalDetails(member: Member, log: WorkLog) {
  return resultDetails(log.items.join('\n'), journalRequestMessage(log, member.messages)?.id);
}

function teamReportDetails(run: TeamRun, reportIndex: number, member?: Member) {
  const report = run.events[reportIndex];
  // A new assignment of the same task starts a distinct attempt.
  const assignment = run.events.slice(0, reportIndex).reverse().find(event =>
    event.kind === '업무 배정·지시' && event.taskId === report.taskId && event.memberId === report.memberId);
  const matches = assignment && member?.messages.filter(message => message.role === 'user' && message.kind === 'team'
    && message.at >= assignment.at && message.at <= report.at
    && (message.text === assignment.text || message.text.startsWith(`${assignment.text}\n\n<office_team_channel>`)));
  return resultDetails(report.text, matches && matches.length === 1 ? matches[0].id : null);
}

function managerDetails(run: TeamRun, member?: Member) {
  const opening = member?.messages.find(message => message.role === 'user' && message.kind === 'team'
    && message.at >= run.startedAt && message.at <= (run.finishedAt ?? Infinity)
    && message.text.startsWith('[팀장 업무 조율]') && message.text.includes('\n이번 전달:\n팀 업무를 시작합니다.'));
  return resultDetails(run.managerReport || '', opening?.id);
}

// Old versions stored a truncated request or task title in each pending row.
// Recover the result and conversation anchor from the original records once.
export function upgradeLoungeCompletions(state: OfficeState, items: LoungeCompletion[]) {
  const members = new Map([...state.members, ...state.archives].map(member => [member.id, member]));
  const runs = state.teamRuns || [];
  const nearCompletion = (at: number, finishedAt?: number) => finishedAt !== undefined && at >= finishedAt && at - finishedAt <= 5_000;
  return items.map(item => {
    if (item.messageId !== undefined) return {...item, summary: resultSummary(item.summary)};
    const member = members.get(item.memberId);
    const savedResult = member?.workResults?.find(result => result.id === item.id);
    if (item.source === 'personal' && member) {
      const log = (member.workLogs || []).find(log => log.status === 'completed' && item.id === `personal:${member.id}:${log.id}`)
        ?? [...(member.workLogs || [])].reverse().find(log => log.status === 'completed' && nearCompletion(item.at, log.finishedAt)
          && journalLine(log.request, 64) === item.summary);
      if (log) return {...item, ...personalDetails(member, log)};
    }
    if (item.source === 'manager') {
      const run = runs.find(run => run.managerId === item.memberId && run.status === 'completed'
        && (item.id === `manager:${run.id}` || (nearCompletion(item.at, run.finishedAt) && journalLine(`팀 조율 · ${run.request}`, 64) === item.summary)));
      if (run) return {...item, ...managerDetails(run, member)};
    }
    if (item.source === 'team') {
      for (const run of runs) {
        if (run.departmentId !== item.departmentId || run.startedAt > item.at || (run.finishedAt !== undefined && run.finishedAt < item.at)) continue;
        for (let index = run.events.length - 1; index >= 0; index--) {
          const event = run.events[index];
          if (event.kind !== '완료 보고 접수' || event.memberId !== item.memberId || event.at > item.at) continue;
          const task = run.tasks.find(task => task.id === event.taskId);
          if (item.id === `team:${run.id}:${index}` || journalLine(task?.title || event.text, 64) === item.summary
            || (savedResult && journalLine(event.text, 300) === savedResult.summary)) {
            return {...item, ...teamReportDetails(run, index, member)};
          }
        }
      }
    }
    return {...item, ...resultDetails(savedResult?.summary || '')};
  });
}
// One-time import of already stored, dated results. Empty initialized boards stay empty.
export function initialLoungeCompletions(state:OfficeState,now=Date.now()):LoungeCompletion[]{
  const day=officeDay(now),members=[...state.members,...state.archives],items:LoungeCompletion[]=[];
  for(const member of members)for(const log of member.workLogs||[]){
    if(log.status!=='completed'||!log.finishedAt||officeDay(log.finishedAt)!==day||needsWorkAttention(log.items.join('\n')))continue;
    items.push(loungeCompletion(state,member,`personal:${member.id}:${log.id}`,log.finishedAt,log.items.join('\n'),'personal',journalRequestMessage(log, member.messages)?.id));
  }
  for(const run of state.teamRuns||[]){
    for(const [index,event] of run.events.entries()){
      if(event.kind!=='완료 보고 접수'||officeDay(event.at)!==day)continue;
      const known=members.find(m=>m.id===event.memberId),snapshot=run.members.find(m=>m.id===event.memberId);
      if(!known&&!snapshot)continue;
      const item:LoungeCompletion={id:`team:${run.id}:${index}`,at:event.at,memberId:event.memberId!,memberName:known?.name||snapshot!.name,departmentId:run.departmentId,departmentName:state.departments.find(d=>d.id===run.departmentId)?.name||'이전 부서',source:'team',...teamReportDetails(run,index,known)};
      items.push(item);
    }
    if(run.status==='completed'&&run.finishedAt&&officeDay(run.finishedAt)===day&&!needsWorkAttention(run.managerReport||'')){
      items.push({id:`manager:${run.id}`,at:run.finishedAt,memberId:run.managerId,memberName:run.managerName,departmentId:run.departmentId,departmentName:state.departments.find(d=>d.id===run.departmentId)?.name||'이전 부서',source:'manager',...managerDetails(run,members.find(member=>member.id===run.managerId))});
    }
  }
  return items;
}
export function sortLoungeCompletions(items:LoungeCompletion[]){
  return [...items].sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id));
}
