import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ShieldCheck,X} from 'lucide-react';
import CharacterPicker from './CharacterPicker';
import {api,type Appearance,type LoungeGuard} from './api';
export default function LoungeGuardHire({guard,onClose}:{guard?:LoungeGuard;onClose:()=>void}){
  const [appearance,setAppearance]=useState<Appearance>(guard?.appearance||{gender:'male',style:0});
  const [saving,setSaving]=useState(false),[error,setError]=useState('');
  const root=useRef<HTMLElement>(null),busy=useRef(false),close=useRef(onClose);close.current=onClose;busy.current=saving;
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement;root.current?.querySelector<HTMLInputElement>('.cast-search input')?.focus();
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busy.current)close.current();if(e.key==='Tab'){const items=Array.from(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input')||[]);const first=items[0],last=items.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}};
    document.addEventListener('keydown',key);return()=>{document.removeEventListener('keydown',key);previous?.focus();};
  },[]);
  const save=async()=>{setSaving(true);setError('');try{await api.hireLoungeGuard(appearance);onClose();}catch(e){setError((e as Error).message);}finally{setSaving(false);}};
  return createPortal(<div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget&&!saving)onClose();}}><section className="modal wide lounge-guard-hire" role="dialog" aria-modal="true" aria-label={guard?'경비 캐릭터 변경':'경비원 고용'} ref={root}>
    <header className="modal-title"><div><span className="eyebrow">LOUNGE · SECURITY</span><h2><ShieldCheck size={20}/>{guard?'경비 캐릭터 변경':'경비원 고용'}</h2></div><button className="icon-button" aria-label="경비 고용 창 닫기" disabled={saving} onClick={onClose}><X size={18}/></button></header>
    <CharacterPicker value={appearance} onChange={a=>{if(!saving)setAppearance(a);}}/>
    <p className="form-note">라운지의 경비 데스크에 앉을 캐릭터를 선택하세요. 고용 후 빈 바닥을 누르면 그 위치로 이동합니다.</p>
    {error&&<p className="notes-error" role="alert">{error}</p>}
    <footer className="modal-actions"><button className="button secondary" disabled={saving} onClick={onClose}>취소</button><button className="button primary" disabled={saving} onClick={()=>void save()}>{saving?'저장 중…':guard?'캐릭터 저장':'고용하기'}</button></footer>
  </section></div>,document.body);
}
