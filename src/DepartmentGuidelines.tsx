import { useEffect, useState } from 'react';
import { X, Save, RefreshCw, Pencil, BookOpen } from 'lucide-react';
import OfficeMarkdown from './OfficeMarkdown';
import { api, type Department, type GuidelinesFile } from './api';

export default function DepartmentGuidelines({department,accountant=false,onClose}:{department?:Department;accountant?:boolean;onClose:()=>void}) {
  const scope=accountant?'경리 지침':'부서 지침';
  const subject=accountant?'Office 프로젝트':department!.name;
  const sourceId=accountant?'accountant':department!.id;
  const read=()=>accountant?api.readAccountantGuidelines():api.readDepartmentGuidelines(department!.id);
  const [file,setFile]=useState<GuidelinesFile>();
  const [draft,setDraft]=useState('');
  const [editing,setEditing]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const dirty=!!file && draft!==file.text;
  useEffect(()=>{
    let active=true;
    const refresh=async()=>{try{const next=await read();if(active){setFile(next);setDraft(next.text);setError('');if(!next.exists)setEditing(true);}}catch(e){if(active)setError((e as Error).message);}};
    if(!dirty&&!saving)void refresh();
    const focus=()=>{if(!dirty&&!saving)void refresh();};
    window.addEventListener('focus',focus);
    return()=>{active=false;window.removeEventListener('focus',focus);};
  },[sourceId,dirty,saving]);
  const close=()=>{if(!saving&&(!dirty||window.confirm(`저장하지 않은 ${scope} 변경을 닫을까요?`)))onClose();};
  const reload=async()=>{
    if(dirty&&!window.confirm('편집 내용을 버리고 AGENTS.md를 다시 불러올까요?'))return;
    try{const next=await read();setFile(next);setDraft(next.text);setError('');setNotice(`최신 ${scope}을 불러왔습니다.`);if(!next.exists)setEditing(true);}catch(e){setError((e as Error).message);}
  };
  const save=async()=>{
    if(!file||saving)return;setSaving(true);setError('');setNotice('');
    try{const next=await (accountant?api.saveAccountantGuidelines(draft,file.exists?file.text:null):api.saveDepartmentGuidelines(department!.id,draft,file.exists?file.text:null));setFile(next);setNotice('AGENTS.md에 저장했습니다. 다음 업무부터 최신 지침을 전달합니다.');}
    catch(e){setError((e as Error).message);}finally{setSaving(false);}
  };
  return <div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)close();}}><section className="department-todo department-guidelines" role="dialog" aria-modal="true" aria-label={accountant?'경리 지침':`${subject} 부서 지침`}>
    <header><div><h2>{accountant?'경리 지침':'부서 지침 게시판'}</h2><p>{subject} · 프로젝트 AGENTS.md</p></div><button className="icon-button" aria-label={`${scope} 닫기`} disabled={saving} onClick={close}><X size={18}/></button></header>
    <p className="todo-path">{file?.path || '프로젝트 지침을 불러오는 중…'}</p>
    <div className="guidelines-tabs" role="group" aria-label={`${scope} 보기 방식`}><button className="button" aria-pressed={!editing} onClick={()=>setEditing(false)}><BookOpen size={13}/>읽기</button><button className="button" aria-pressed={editing} disabled={!file||saving} onClick={()=>setEditing(true)}><Pencil size={13}/>수정</button></div>
    {editing?<textarea aria-label={`${scope} 내용`} disabled={!file||saving} value={draft} placeholder={`# ${scope}\n\n프로젝트의 작업 규칙과 검증 기준을 작성하세요.`} onChange={e=>{setDraft(e.target.value);setNotice('');}} onKeyDown={e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void save();}}}/>:<article className="guidelines-preview" aria-label={`${scope} 원문`}>{draft.trim()?<OfficeMarkdown baseDirectory={file?.path.slice(0, file.path.lastIndexOf('/') + 1)}>{draft}</OfficeMarkdown>:<p>{file?`아직 ${scope}이 없습니다. 수정에서 작성한 뒤 저장해 주세요.`:`${scope}을 불러오는 중…`}</p>}</article>}
    {error&&<p className="notes-error" role="alert">{error}</p>}
    <p role="status">{notice||(dirty?'저장하지 않은 변경 사항':file?.exists?'프로젝트 AGENTS.md와 연결됨':file?'저장하면 프로젝트에 AGENTS.md를 생성합니다.':'')}</p>
    <footer><button className="button" disabled={saving} onClick={()=>void reload()}><RefreshCw size={13}/>새로고침</button><button className="button primary" disabled={saving||!file||(!dirty&&file.exists)} onClick={()=>void save()}><Save size={13}/>지침 저장</button></footer>
    <small>{accountant?'경리의 작업 폴더인 Office 프로젝트 AGENTS.md에 저장합니다. 공용 에린·경리와 이 프로젝트의 팀원에게 다음 업무부터 전달합니다.':'이 프로젝트에서 작업하는 팀원에게 다음 업무부터 전달합니다. 같은 프로젝트를 사용하는 부서는 같은 지침을 확인·수정합니다.'} 진행 중인 업무는 다시 시작하지 않습니다.</small>
  </section></div>;
}
