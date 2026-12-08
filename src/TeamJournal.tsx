import {useEffect,useState} from 'react';
import {X,Archive} from 'lucide-react';
import OfficeMarkdown from './OfficeMarkdown';
import type {Department,TeamRun} from './api';
import {teamReport} from '../electron/team-protocol';
import {journalLine} from '../electron/work-journal';

const statuses:Record<TeamRun['status'],string>={planning:'계획 중',running:'진행 중',stopping:'중지 중',stopped:'중단',completed:'완료',partial:'일부 완료 · 보류 있음',failed:'오류'};
const date=(value:number)=>new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
export default function TeamJournal({department,runs,onClose}:{department:Department;runs:TeamRun[];onClose:()=>void}){
  const [selected,setSelected]=useState<string>();
  const sorted=[...runs].filter(run=>run.departmentId===department.id).sort((a,b)=>b.startedAt-a.startedAt);
  const run=sorted.find(run=>run.id===selected)||sorted[0];
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[onClose]);
  return <div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)onClose();}}><section className="work-journal-dialog team-journal-dialog" role="dialog" aria-modal="true" aria-label={`${department.name} 팀 업무일지`}>
    <header><div><h2><Archive size={19}/>팀 업무일지</h2><p>{department.name} · 팀 업무 지시·보고서·전달 기록을 자동으로 보관합니다.</p></div><button className="icon-button" aria-label="팀 업무일지 닫기" onClick={onClose}><X size={18}/></button></header>
    <div className="journal-columns"><nav aria-label="팀 업무일지 기록 선택">{sorted.map(item=><button key={item.id} aria-pressed={run?.id===item.id} onClick={()=>setSelected(item.id)}><strong>{journalLine(item.request,65)||'팀 업무'}</strong><small>{date(item.startedAt)}<br/>{item.managerName} · {statuses[item.status]}</small></button>)}{!sorted.length&&<p>아직 팀 업무 기록이 없습니다.</p>}</nav>
      <div className="journal-entries" key={run?.id}>{run?<>
        <h3>{statuses[run.status]}</h3><p className="team-journal-meta">팀장 {run.managerName} · 참여 {run.members.length}명<br/>시작 {date(run.startedAt)}{run.finishedAt&&<><br/>종료 {date(run.finishedAt)}</>}<br/>{['planning','running','stopping'].includes(run.status)?'진행 내용이 기록되고 있습니다.':'보관된 팀 업무 기록입니다.'}</p>
        {run.reason&&<p className="notes-error">{run.reason}</p>}
        <details className="journal-entry"><summary>{journalLine(run.request)||'팀 업무 지시'} · 프롬프트 전문</summary><section className="journal-prompt"><h4>팀 업무 프롬프트 전문</h4><pre>{run.request}</pre></section></details>
        <details className="journal-entry"><summary>시작 당시 To-Do 원문</summary>{run.todoPath&&<p className="todo-path">{run.todoPath}</p>}<section className="journal-prompt"><pre>{run.todoText||'당시 To-Do 내용이 없습니다.'}</pre></section></details>
        {run.reportPath&&<p className="todo-path team-journal-path">{run.reportPath}</p>}
        <div className="team-report markdown" aria-label="보관된 팀 업무 보고서"><OfficeMarkdown baseDirectory={department.projectPath}>{teamReport(run)}</OfficeMarkdown></div>
      </>:<p>팀 업무를 시작하면 지시와 결과가 이 캐비닛에 보관됩니다. 이전 팀장의 기록도 함께 조회할 수 있습니다.</p>}</div>
    </div>
  </section></div>;
}
