import type {Member,TeamRun,WorkHistoryItem} from './types';
import {journalLine} from './work-journal';

const statuses:Record<string,string>={running:'진행 중',completed:'완료',failed:'오류',interrupted:'중단',pending:'배정 대기',sharing:'공유 중',reporting:'보고 중',questioning:'질문 중',blocked:'보류',waiting:'대기',planning:'계획 중',stopping:'중지 중',stopped:'중단',partial:'일부 완료'};

// A compact view of existing durable records; no extra model calls or copied logs.
export function memberWorkHistory(member:Member,runs:TeamRun[]):WorkHistoryItem[]{
  const logs=member.workLogs||[];
  const history:WorkHistoryItem[]=logs.map(log=>({id:`personal:${log.id}`,at:log.finishedAt||log.startedAt,title:journalLine(log.request,80),status:statuses[log.status],source:'personal',result:journalLine(log.items.join(' · '),100)}));
  for(const message of member.messages){
    if(message.role!=='user'||message.kind)continue;
    // A work log and its original user message represent the same request.
    if(logs.some(log=>message.at>=log.startedAt&&(log.finishedAt===undefined||message.at<=log.finishedAt)&&
      (log.prompt===message.text||journalLine(message.text+(message.attachments?.length?` · 첨부 ${message.attachments.map(a=>a.name).join(', ')}`:''))===log.request)))continue;
    history.push({id:`conversation:${message.id}`,at:message.at,title:journalLine(message.text,80),status:'대화 기록',source:'conversation'});
  }
  for(const run of runs){
    // IDs, rather than names/seats, keep replacements and other departments separate.
    if(run.managerId===member.id)history.push({id:`manager:${run.id}`,at:run.finishedAt||run.startedAt,title:journalLine(run.request,80),status:statuses[run.status]||run.status,source:'manager',result:journalLine(run.reason||run.managerReport||'',100)});
    const tasks=new Map<string,{title:string;taskId?:string;at:number;report?:string;error?:string}>();
    for(const event of run.events){
      if(event.memberId!==member.id||!['업무 배정·지시','완료 보고 접수','전달·실행 오류'].includes(event.kind))continue;
      const key=event.taskId||`event:${event.at}`;
      const task=run.tasks.find(task=>task.id===event.taskId);
      const item=tasks.get(key)||{title:task?.title||event.text,taskId:event.taskId,at:event.at};
      item.at=event.at;
      if(event.kind==='업무 배정·지시'){delete item.error;delete item.report;}
      if(event.kind==='완료 보고 접수'){item.report=event.text;delete item.error;}
      if(event.kind==='전달·실행 오류')item.error=event.text;
      tasks.set(key,item);
    }
    for(const task of run.tasks.filter(task=>task.memberId===member.id)){
      if(!tasks.has(task.id))tasks.set(task.id,{title:task.title||task.instruction,taskId:task.id,at:run.finishedAt||run.startedAt,report:task.report});
    }
    for(const [id,item] of tasks){
      const task=run.tasks.find(task=>task.id===item.taskId&&task.memberId===member.id);
      const status=task?.status==='completed'?'보고 완료':task?statuses[task.status]:item.error?'오류':item.report?'보고 완료':['planning','running','stopping'].includes(run.status)?'기록':'중단';
      history.push({id:`team:${run.id}:${id}`,at:item.at,title:journalLine(item.title,80),status:status||'기록',source:'team',result:journalLine(task?.reason||item.error||item.report||task?.report||'',100)});
    }
  }
  return history.sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id));
}

export function rosterWorkHistory(member:Member,runs:TeamRun[]){
  const history=memberWorkHistory(member,runs);
  return {workHistory:history.slice(0,12),workHistoryTotal:history.length};
}
