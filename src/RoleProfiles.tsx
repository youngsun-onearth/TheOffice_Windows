import { useEffect, useState } from 'react';
import { X, Save } from 'lucide-react';
import { api, type RoleProfile } from './api';
export default function RoleProfiles({initialId,onClose}:{initialId?:string;onClose:()=>void}) {
  const [profiles,setProfiles]=useState<RoleProfile[]>([]);
  const [selected,setSelected]=useState(initialId || 'frontend');
  const [draft,setDraft]=useState('');
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const [saved,setSaved]=useState(false);
  const profile=profiles.find(p=>p.id===selected);
  const dirty=!!profile && draft!==profile.text;
  useEffect(()=>{let active=true;api.roleProfiles().then(list=>{if(active){setProfiles(list);setDraft(list.find(p=>p.id===selected)?.text || '');}}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[]);
  const discard=()=>!dirty || window.confirm('저장하지 않은 인재상 변경을 버릴까요?');
  const save=async()=>{if(!profile)return;setSaving(true);setError('');try{const next=await api.saveRoleProfile(profile.id,draft,profile.text);setProfiles(list=>list.map(p=>p.id===next.id?next:p));setSaved(true);}catch(e){setError((e as Error).message);}finally{setSaving(false);}};
  return <div className="modal-backdrop"><section className="department-todo role-profiles-dialog" role="dialog" aria-modal="true" aria-label="역할·인재상">
    <header><div><h2>역할·인재상</h2><p>역할마다 AI 페르소나와 업무 기준을 정리합니다.</p></div><button className="icon-button" disabled={saving} aria-label="인재상 닫기" onClick={()=>{if(discard())onClose();}}><X size={18}/></button></header>
    <div className="role-cards" aria-label="인재상 역할 선택">{profiles.map(p=><button type="button" key={p.id} aria-pressed={selected===p.id} disabled={saving} onClick={()=>{if(p.id!==selected && discard()){setSelected(p.id);setDraft(p.text);setError('');setSaved(false);}}}>{p.name}</button>)}</div>
    <p className="todo-path">{profile?.path}</p>
    <textarea aria-label="인재상 지침" value={draft} disabled={!profile || saving} onChange={e=>{setDraft(e.target.value);setSaved(false);}} onKeyDown={e=>{if((e.metaKey || e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void save();}}}/>
    {error && <p role="alert" className="notes-error">{error}</p>}
    <p role="status">{saved?'인재상.md에 저장했습니다.':dirty?'저장하지 않은 변경 사항':'선택한 역할의 인재상.md'}</p>
    <footer><button type="button" className="button primary" disabled={saving || !dirty || !draft.trim()} onClick={()=>void save()}><Save size={13}/>인재상 저장</button></footer>
    <small>지침 변경은 이후 새로 채용하는 팀원에게 적용됩니다. 새 팀원은 인재상 → 인수인계 순서로 확인한 뒤 업무 지시를 기다립니다.</small>
  </section></div>;
}
