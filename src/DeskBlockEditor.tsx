import {useEffect,useRef,useState} from 'react';
import {Pencil,RefreshCw,Save,X} from 'lucide-react';
import {api,type Department} from './api';
import {deskBlocks,deskBlockNames,type DeskBlockId} from '../electron/desk-blocks';
export default function DeskBlockEditor({department,initialBlock,onClose}:{department:Department;initialBlock?:DeskBlockId;onClose:()=>void}){
  const [base,setBase]=useState(()=>deskBlockNames(department.deskBlockNames)),[draft,setDraft]=useState(()=>deskBlockNames(department.deskBlockNames));
  const [saving,setSaving]=useState(false),[error,setError]=useState('');const root=useRef<HTMLElement>(null),closeRef=useRef<()=>void>(()=>{});
  const dirty=deskBlocks.some(block=>draft[block.id]!==base[block.id]);
  const close=()=>{if(!saving&&(!dirty||window.confirm('저장하지 않은 팀 이름 변경을 닫을까요?')))onClose();};closeRef.current=close;
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement,input=root.current?.querySelector<HTMLInputElement>(`[data-block-input="${initialBlock||deskBlocks[0].id}"]`);input?.focus();input?.select();
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape')closeRef.current();if(e.key==='Tab'){const items=Array.from(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)')||[]);if(e.shiftKey&&document.activeElement===items[0]){e.preventDefault();items.at(-1)?.focus();}else if(!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0]?.focus();}}};
    document.addEventListener('keydown',key);return()=>{document.removeEventListener('keydown',key);previous?.focus();};
  },[initialBlock]);
  const save=async()=>{if(saving||!dirty)return;setSaving(true);setError('');try{await api.setDeskBlockNames(department.id,draft,base);onClose();}catch(e){setError((e as Error).message);}finally{setSaving(false);}};
  return <div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget)close();}}><section ref={root} className="modal desk-block-editor" role="dialog" aria-modal="true" aria-label={`${department.name} 팀 이름 설정`}>
    <header className="modal-title"><div><span className="eyebrow">OFFICE · TEAMS</span><h2><Pencil size={18}/>팀 이름 설정</h2></div><button className="icon-button" aria-label="팀 이름 설정 닫기" disabled={saving} onClick={close}><X size={18}/></button></header>
    <p className="form-note">{department.name}의 책상 구역에 표시할 팀 이름입니다. 빈칸으로 저장하면 이름을 지웁니다.</p>
    <form onSubmit={e=>{e.preventDefault();void save();}} onKeyDown={e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void save();}}}>
      <div className="desk-block-fields">{deskBlocks.map((block,index)=><label key={block.id}><span><i>{index+1}</i><strong>{block.label}</strong><small>{block.seats.length}석</small></span><input data-block-input={block.id} aria-label={`${block.label} 이름`} type="text" value={draft[block.id]} maxLength={20} placeholder="팀 이름 입력 (최대 20자)" disabled={saving} onChange={e=>{setDraft({...draft,[block.id]:e.target.value});setError('');}}/></label>)}</div>
      {error&&<p className="notes-error" role="alert">{error}</p>}
      <footer className="modal-actions"><button className="button secondary" type="button" disabled={saving} onClick={()=>{if(dirty&&!window.confirm('편집 내용을 버리고 저장된 팀 이름을 불러올까요?'))return;const next=deskBlockNames(department.deskBlockNames);setBase(next);setDraft(next);setError('');}}><RefreshCw size={13}/>새로고침</button><button className="button primary" type="submit" disabled={saving||!dirty}><Save size={13}/>{saving?'저장 중…':'팀 이름 저장'}</button></footer>
    </form><small className="desk-block-scope">팀 이름은 부서별로 저장합니다. 구분된 방의 이름은 유지됩니다.</small>
  </section></div>;
}
