import { useEffect, useState } from 'react';
import { X, BookOpen, CheckCheck } from 'lucide-react';
import { api, type Member, type Message, type Department } from './api';
import { isUnreadWorkLog, journalPrompt } from '../electron/work-journal';
const statuses = {running:'진행 중',completed:'완료',failed:'오류',interrupted:'중단'};
export default function WorkJournal({department,members,onClose}:{department:Department;members:Member[];onClose:()=>void}) {
  const [selected,setSelected] = useState(members[0]?.id);
  const member=members.find(m=>m.id===selected) || members[0];
  const unreadIds = (member?.workLogs || []).filter(isUnreadWorkLog).map(log => log.id);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const readAll = async (memberId: string) => {
    setSaving(true);
    setError('');
    try { await api.readWorkLogs(memberId, unreadIds); }
    catch (error) { setError((error as Error).message); }
    finally { setSaving(false); }
  };
  const [legacy, setLegacy] = useState<{ memberId: string; messages: Message[] }>();
  const legacyId = member?.workLogs?.some(log => log.prompt === undefined) ? member.id : undefined;
  useEffect(() => {
    if (!legacyId) return;
    let live = true;
    void api.readConversation(legacyId).then(messages => {
      if (live) setLegacy({ memberId: legacyId, messages });
    }).catch(console.error);
    return () => { live = false; };
  }, [legacyId]);
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[onClose]);
  return <div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)onClose();}}>
    <section className="work-journal-dialog" role="dialog" aria-modal="true" aria-label="팀원별 업무일지">
      <header><div><h2><BookOpen size={19}/>팀원별 업무일지</h2><p>{department.name} · 업무 지시별 요청과 결과를 짧게 정리합니다.</p></div><button className="icon-button" onClick={onClose} aria-label="업무일지 닫기"><X size={18}/></button></header>
      <div className="journal-columns"><nav aria-label="업무일지 팀원 선택">
        {members.map(m=>{
          const count = m.id === member?.id ? unreadIds.length : (m.workLogs || []).filter(isUnreadWorkLog).length;
          const role = m.archivedAt ? (m.status === 'vacation' ? '휴가 전 기록' : '이전 팀원') : m.role;
          return <button key={m.id} aria-pressed={member?.id===m.id} onClick={()=>setSelected(m.id)}><strong>{m.name} · {m.generation}기</strong><small>{role} · {m.workLogs?.length || 0}건 {count>0 && `· 미확인 ${count}건`}</small></button>;
        })}
        {!members.length && <p>아직 팀원이 없습니다.</p>}
      </nav><div className="journal-entries" key={member?.id}>
        {member && <div className="journal-member-heading">
          <h3>{member.name} 업무일지</h3>
          <button type="button" className="button secondary" disabled={saving || !unreadIds.length} onClick={()=>void readAll(member.id)}><CheckCheck size={15}/>{saving ? '확인 중…' : '전체 확인'}</button>
        </div>}
        {error && <p className="notes-error" role="alert">{error}</p>}
        {!(member?.workLogs?.length) && <p>아직 업무일지가 없습니다. 다음 업무 지시부터 자동으로 기록합니다.</p>}
        {[...(member?.workLogs || [])].sort((a,b)=>b.startedAt-a.startedAt).map(log=>{
          const prompt=journalPrompt(log,legacy && legacy.memberId === member?.id ? legacy.messages : []);
          const unread = isUnreadWorkLog(log);
          return <article key={log.id} className={`journal-entry ${log.status}`}><div><time>{new Date(log.startedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}</time><span>{statuses[log.status]}</span></div><details onToggle={e=>{if(e.currentTarget.open && unread) void api.readWorkLog(member!.id,log.id);}}><summary>{log.request} {unread && <b className="unread-badge">미확인</b>}</summary><section className="journal-prompt"><h4>프롬프트 전문</h4>{prompt!==undefined?<pre>{prompt}</pre>:<p>이전 기록에는 프롬프트 전문이 남아 있지 않습니다.</p>}</section><ul>{log.items.map((item,i)=><li key={i}>{item}</li>)}{log.status==='running' && <li>업무 진행 중 · 완료 후 결과가 정리됩니다.</li>}</ul></details></article>;
        })}
      </div></div>
    </section>
  </div>;
}
