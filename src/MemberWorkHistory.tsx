import {useEffect,useState} from 'react';
import {History,X} from 'lucide-react';
import { api, type Member, type Message, type TeamRun } from './api';
import {memberWorkHistory} from '../electron/work-history';
const sources={personal:'개인',team:'팀',conversation:'대화',manager:'팀 조율'};
export default function MemberWorkHistory({member,messages,runs,onClose}:{member:Member;messages?:Message[];runs:TeamRun[];onClose:()=>void}){
  const [count,setCount]=useState(30);
  const [fallback, setFallback] = useState<Message[]>([]);
  const supplied = messages !== undefined;
  useEffect(() => {
    if (supplied) return;
    let live = true;
    void api.readConversation(member.id).then(records => {
      if (live) setFallback(records);
    }).catch(console.error);
    return () => { live = false; };
  }, [member.id, supplied]);
  const items=memberWorkHistory({ ...member, messages: messages ?? fallback },runs);
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[onClose]);
  return <div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)onClose();}}><section className="member-history-dialog" role="dialog" aria-modal="true" aria-label={`${member.name} 작업 이력`}>
    <header><div><h2><History size={18}/>{member.name} 작업 이력</h2><p>{member.role} · {items.length}건 · 최근순</p></div><button className="icon-button" aria-label="작업 이력 닫기" onClick={onClose}><X size={18}/></button></header>
    <div className="member-history-body">{items.length?<ul aria-label="작업 이력 목록">{items.slice(0,count).map(item=><li key={item.id} title={[item.title,item.result].filter(Boolean).join('\n')}><time>{new Date(item.at).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',year:'2-digit',month:'2-digit',day:'2-digit'})}</time><span className="history-source">{sources[item.source]}</span><span className="history-title">{item.title||'내용 없는 기록'}</span><small>{item.status}</small></li>)}</ul>:<p>아직 남아 있는 작업 이력이 없습니다.</p>}
    {count<items.length&&<button className="button" onClick={()=>setCount(count+30)}>이전 이력 더 보기 ({items.length-count}건)</button>}</div>
    <footer>개인 업무일지와 팀 업무 기록을 모아 표시합니다. 대화 기록과 보고 완료는 검증 통과를 뜻하지 않습니다.</footer>
  </section></div>;
}
