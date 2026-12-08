import {useEffect,useState} from 'react';
import {Save,StickyNote,X,RefreshCw} from 'lucide-react';
import {api} from './api';
export default function SharedNote({note,onClose}:{note?:{text:string;updatedAt:number|null};onClose:()=>void}){
  const [base,setBase]=useState(note?.text||''),[draft,setDraft]=useState(note?.text||''),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const dirty=draft!==base;
  useEffect(()=>{if(!dirty){setBase(note?.text||'');setDraft(note?.text||'');}},[note?.text]);
  const close=()=>{if(!saving&&(!dirty||window.confirm('저장하지 않은 통합 메모를 닫을까요?')))onClose();};
  const save=async()=>{if(saving)return;setSaving(true);setError('');try{await api.setSharedNote(draft,base);setBase(draft);setNotice('저장했습니다. 모든 화면에서 같은 메모를 볼 수 있습니다.');}catch(e){setError((e as Error).message);}finally{setSaving(false);}};
  return <div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)close();}}><section className="shared-note-dialog" role="dialog" aria-modal="true" aria-label="회사 통합 메모">
    <header><div><span className="eyebrow">LOUNGE · SHARED NOTE</span><h2><StickyNote size={20}/>통합 메모장</h2><p>모든 부서가 함께 보는 한 권의 메모</p></div><button className="icon-button" aria-label="통합 메모 닫기" disabled={saving} onClick={close}><X size={18}/></button></header>
    <textarea autoFocus aria-label="통합 메모 내용" maxLength={60000} value={draft} disabled={saving} placeholder="함께 기억할 일과 아이디어를 자유롭게 적어두세요." onChange={e=>{setDraft(e.target.value);setNotice('');}} onKeyDown={e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void save();}}}/>
    {error&&<p className="notes-error" role="alert">{error}</p>}<footer><span role="status">{dirty?'저장하지 않은 변경 사항':notice||'모든 화면에서 공유됩니다.'}</span><button className="button" disabled={saving} onClick={()=>{if(dirty&&!window.confirm('편집 내용을 버리고 저장된 통합 메모를 불러올까요?'))return;setDraft(note?.text||'');setBase(note?.text||'');setError('');setNotice('저장된 메모를 불러왔습니다.');}}><RefreshCw size={13}/>새로고침</button><button className="button primary" disabled={!dirty||saving} onClick={()=>void save()}><Save size={13}/>{saving?'저장 중':'저장'}</button></footer>
  </section></div>;
}
