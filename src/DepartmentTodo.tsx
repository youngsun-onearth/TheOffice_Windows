import { useEffect, useState } from 'react';
import { X, Save, RefreshCw, Send } from 'lucide-react';
import { api, type Department, type Member, type TodoFile } from './api';

export default function DepartmentTodo({department,manager,onClose,onTeamWork}:{department:Department;manager?:Member;onClose:()=>void;onTeamWork:()=>void}) {
  const [file,setFile]=useState<TodoFile>();
  const [draft,setDraft]=useState('');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [saving,setSaving]=useState(false);
  const dirty=!!file && draft!==file.text;
  const managerReady=manager && ['idle','error'].includes(manager.status) && !manager.journey;
  useEffect(()=>{
    let active=true;
    const refresh=async()=>{try {const next=await api.readDepartmentTodo(department.id);if(active){setFile(next);setDraft(next.text);setError('');}}catch(e){if(active)setError((e as Error).message);}};
    if(!dirty && !saving) void refresh();
    const focus=()=>{if(!dirty && !saving)void refresh();};
    window.addEventListener('focus',focus);
    return()=>{active=false;window.removeEventListener('focus',focus);};
  },[department.id,dirty,saving]);
  const close=()=>{if(!saving && (!dirty || window.confirm('저장하지 않은 To-Do 변경을 닫을까요?')))onClose();};
  const reload=async()=>{
    if(dirty && !window.confirm('편집 내용을 버리고 To-Do.md를 다시 불러올까요?'))return;
    try{const next=await api.readDepartmentTodo(department.id);setFile(next);setDraft(next.text);setError('');setNotice('파일을 다시 불러왔습니다.');}catch(e){setError((e as Error).message);}
  };
  const save=async(deliver=false)=>{
    if(!file || saving)return;
    setSaving(true);setError('');setNotice('');
    try{
      const next=await api.saveDepartmentTodo(department.id,draft,file.exists?file.text:null);
      setFile(next);
      if(deliver && managerReady){
        onTeamWork();
      }else setNotice('To-Do.md에 저장했습니다.');
    }catch(e){setError((e as Error).message);}finally{setSaving(false);}
  };
  return <div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)close();}}><section className="department-todo" role="dialog" aria-modal="true" aria-label={`${department.name} To-Do`}>
    <header><div><h2>팀장실 To-Do</h2><p>{department.name}{manager ? ` · ${manager.name}` : ' · 팀장 영입 전에도 작성할 수 있습니다'}</p></div><button className="icon-button" onClick={close} disabled={saving} aria-label="To-Do 닫기"><X size={18}/></button></header>
    <p className="todo-path">{file?.path || '부서 전용 To-Do를 불러오는 중…'}</p>
    <textarea aria-label="To-Do 내용" disabled={!file || saving} value={draft} placeholder={'# TODO-001 — 업무 제목\n\n- 상태: 대기\n- 목표: 달성할 목표\n- 완료 조건: 검증할 조건\n- 선행 작업: 없음\n- 담당자:\n- 검증 결과:'} onChange={e=>{setDraft(e.target.value);setNotice('');}} onKeyDown={e=>{if((e.metaKey || e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void save();}}}/>
    <p aria-label="To-Do 업무 단위">이 부서에서만 관리하는 목록입니다. 같은 프로젝트를 사용하는 다른 부서와 공유하지 않습니다. 팀 업무를 시작하면 저장한 원문과 배정·조율 지침을 이 부서의 팀장에게 전달합니다.</p>
    {error && <p className="notes-error" role="alert">{error}</p>}
    <p role="status">{notice || (dirty?'저장하지 않은 변경 사항':file?.exists?'To-Do.md와 연결됨':'저장하면 To-Do.md가 생성됩니다.')}</p>
    <footer><button className="button" disabled={saving} onClick={()=>void reload()}><RefreshCw size={13}/>새로고침</button><button className="button" disabled={saving || !file || (!dirty && file.exists)} onClick={()=>void save()}><Save size={13}/>저장</button><button className="button primary" disabled={saving || !file || !draft.trim() || !managerReady} onClick={()=>void save(true)}><Send size={13}/>팀장에게 전달</button></footer>
    <small>{managerReady?'저장 후 팀장에게 전달하면 팀 업무를 시작할 수 있습니다.':manager?'팀장 업무가 끝나면 전달할 수 있습니다.':'전달하려면 팀장을 영입해 주세요.'}</small>
  </section></div>;
}
