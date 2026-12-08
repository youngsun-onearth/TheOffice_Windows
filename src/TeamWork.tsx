import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useState } from 'react';
import { X, Square, Play } from 'lucide-react';
import { api, type Department, type Member, type TeamRun, type UsageSnapshot } from './api';
import { teamReport } from '../electron/team-protocol';
const labels={planning:'팀장에게 To-Do 전달 중',running:'팀 업무 진행 중',stopping:'중지 중',stopped:'중지됨',completed:'팀장 종료 보고',partial:'팀장 종료 보고 · 남은 업무 있음',failed:'연결 확인 필요'};
const taskLabels={pending:'지시 대기',sharing:'전달 중',running:'수행 중',reporting:'완료 보고 중',questioning:'팀장 질문 중',completed:'완료 보고 전달',blocked:'보류',waiting:'팀장 지시 대기',failed:'실행 오류',interrupted:'중단'};
export default function TeamWork({department,manager,runs,onClose}:{department:Department;manager?:Member;runs:TeamRun[];usage:UsageSnapshot;onClose:()=>void}) {
  const [request,setRequest]=useState('To-Do.md를 읽고 담당자별 업무 프롬프트를 작성해 지시해 주세요. 질문에 답하고 완료 보고를 받아 팀 업무보고서를 작성한 뒤 다음 업무를 배정해 주세요.');
  const [limit,setLimit]=useState(true),[threshold,setThreshold]=useState(20);
  const [selected,setSelected]=useState<string>(),[busy,setBusy]=useState(false),[error,setError]=useState(''),[followup,setFollowup]=useState('');
  const sorted=[...runs].sort((a,b)=>b.startedAt-a.startedAt),active=sorted.find(r=>['planning','running','stopping'].includes(r.status));
  const run=sorted.find(r=>r.id===selected)||active||sorted[0];
  const start=async()=>{if(!manager)return;setBusy(true);setError('');try{setSelected(await api.startTeam(manager.id,limit?threshold:undefined,request));}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
  const send=async()=>{if(!active||!followup.trim())return;setBusy(true);setError('');try{await api.instructTeam(active.id,followup);setFollowup('');}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
  return <div className="modal-backdrop"><section className="department-todo team-work-dialog" role="dialog" aria-modal="true" aria-label={`${department.name} 팀 업무`}>
    <header><div><h2>팀 업무 · {department.name}</h2><p>{manager?.name || '팀장을 영입해 주세요'} · 지시 전달 · 질문 · 완료 보고</p></div><button className="icon-button" aria-label="팀 업무 닫기" onClick={onClose}><X size={18}/></button></header>
    <div className="team-start-form"><label>팀장에게 내릴 업무 지시<textarea aria-label="팀 업무 지시" value={active?.request ?? request} maxLength={10000} disabled={!!active||busy} onChange={e=>setRequest(e.target.value)}/></label>
      <p>팀 업무를 시작하면 To-Do 원문과 배정·조율 지침을 함께 전달합니다.</p>
      <details><summary>선택 설정</summary><label><input type="checkbox" aria-label="잔여 자본 자동 중지 사용" checked={active ? active.stopRemaining!==undefined : limit} disabled={!!active||busy} onChange={e=>setLimit(e.target.checked)}/> 잔여 자본 자동 중지 사용</label>{(active ? active.stopRemaining!==undefined : limit) && <label> 잔여 <input aria-label="팀 업무 중지 잔여 자본" type="number" min={0} max={99} value={active?.stopRemaining??threshold} disabled={!!active||busy} onChange={e=>setThreshold(Number(e.target.value))}/>% 이하에서 중지</label>}<p>기본값은 사용이며 중지 기준은 20%입니다. 설정한 경우에만 앱이 확인된 잔여량으로 중지하며, 조회 불가만으로 중지하지 않습니다.</p></details>
      <footer><button className="button primary" disabled={busy||!!active||!manager||!!manager.teamRunId||!!manager.ventureMeetingId||!!manager.journey||(!manager.externalSession&&!['idle','error'].includes(manager.status))||!request.trim()||(limit&&(!Number.isFinite(threshold)||threshold<0||threshold>=100))} onClick={()=>void start()}><Play size={13}/>팀 업무 시작</button>{active && <button className="button" disabled={active.status==='stopping'} onClick={()=>void api.stopTeam(active.id).catch(e=>setError(e.message))}><Square size={13}/>팀 업무 전체 중지</button>}</footer>
    </div>
    {error && <p role="alert" className="notes-error">{error}</p>}
    {active && <form className="team-followup" onSubmit={e=>{e.preventDefault();void send();}}><label>팀장 추가 지시<textarea aria-label="팀장 추가 지시" value={followup} maxLength={10000} onChange={e=>setFollowup(e.target.value)} placeholder="다음 업무 배정이나 보고서 보완을 팀장에게 지시하세요."/></label><button className="button" disabled={busy||!followup.trim()||active.status==='stopping'}>팀장에게 전달</button></form>}
    <label>팀 업무 기록<select aria-label="팀 업무 기록" value={run?.id||''} onChange={e=>setSelected(e.target.value)}>{sorted.map(r=><option key={r.id} value={r.id}>{new Date(r.startedAt).toLocaleString('ko-KR')} · {labels[r.status]}</option>)}{!sorted.length && <option value="">아직 팀 업무 기록이 없습니다</option>}</select></label>
    {run && <div className="team-run"><h3>{labels[run.status]}</h3>{(run.notice||run.reason) && <p role="status">{run.notice||run.reason}</p>}
      <div className="team-task-list">{run.tasks.map(t=><article key={t.id} data-status={t.status}><strong>{t.id} · {t.title}</strong><small>{run.members.find(m=>m.id===t.memberId)?.name} · {taskLabels[t.status]}</small>{t.reason && <p>{t.reason}</p>}</article>)}</div>
      <details><summary>팀 업무 보고서 보기</summary><p className="todo-path">{run.reportPath}</p><div className="team-report markdown"><ReactMarkdown remarkPlugins={[remarkGfm]}>{teamReport(run)}</ReactMarkdown></div></details>
    </div>}
  </section></div>;
}
