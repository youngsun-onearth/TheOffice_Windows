import {useRef,useState} from 'react';
import {ArrowUpRight,CheckCheck,ClipboardCheck} from 'lucide-react';
import {api,type Snapshot} from './api';
import {sortLoungeCompletions} from '../electron/lounge';
import type {LoungeCompletion} from '../electron/types';
import type {Meeting} from '../electron/meetings';
import LoungeScene from './LoungeScene';

const completionLabels = {personal:'완료',team:'팀 보고',manager:'팀 조율'};

export default function CompanyLounge({state,onNote,meeting,onMeeting,onOpenCompletion}:{
  state:Snapshot['state'];onNote:()=>void;meeting?:Meeting;onMeeting:()=>void;onOpenCompletion:(item:LoungeCompletion)=>void;
}){
  const [saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const board=useRef<HTMLElement>(null);
  const items=sortLoungeCompletions(state.loungeCompletions||[]);
  const memberIds = new Set([...state.members, ...state.archives].map(member => member.id));
  const groups=new Map<string,{id:string;name:string;items:LoungeCompletion[]}>(
    state.departments.map(d=>[d.id,{id:d.id,name:d.name,items:[]}]),
  );
  for (const item of items) {
    const group = groups.get(item.departmentId);
    if (group) group.items.push(item);
    else groups.set(item.departmentId,{id:item.departmentId,name:item.departmentName,items:[item]});
  }
  const acknowledge=async()=>{setSaving(true);setError('');const ids=items.map(i=>i.id);try{await api.acknowledgeLoungeCompletions(ids);setNotice('확인한 항목을 비웠습니다. 새로 완료되는 업무는 다시 표시됩니다.');}catch(e){setError((e as Error).message);}finally{setSaving(false);}};
  return <div className="company-lounge">
    <header className="lounge-heading"><h1>회사 라운지</h1></header>
    <LoungeScene meeting={meeting} onMeeting={onMeeting} count={items.length} guard={state.loungeGuard} onBoard={()=>board.current?.scrollIntoView({behavior:'smooth',block:'start'})} onNote={onNote}/>
    <section className="lounge-completions" ref={board} aria-label="완료 업무 게시판"><header><div><h2><ClipboardCheck size={20}/>완료 업무 <b>{items.length}</b></h2><p>모든 부서의 완료 업무와 팀 보고가 확인할 때까지 쌓입니다.</p></div><button className="button primary" disabled={!items.length||saving} onClick={()=>void acknowledge()}><CheckCheck size={15}/>{saving?'확인 중…':'확인 완료'}</button></header>
      {error&&<p className="notes-error" role="alert">{error}</p>}{notice&&<p className="lounge-notice" role="status">{notice}</p>}
      <div className="lounge-departments">{[...groups.values()].map(group=><article className="lounge-department" key={group.id} aria-label={`${group.name} 완료 업무`}>
        <h3><span/>{group.name}<small>{group.items.length}건</small></h3>
        {group.items.length ? <ul>{group.items.map(item=>{
          const hasMember = memberIds.has(item.memberId);
          return <li key={item.id}><button type="button" className="lounge-completion-link" disabled={!hasMember}
            title={hasMember ? '업무 대화 보기' : '보관된 팀원 대화 없음'} onClick={()=>onOpenCompletion(item)}>
            <strong title={item.memberName}>{item.memberName}</strong>
            <span title={item.summary}>{item.summary}</span>
            <small>{completionLabels[item.source]}{hasMember && <ArrowUpRight size={12} aria-hidden="true"/>}</small>
          </button></li>;
        })}</ul> : <p>확인할 완료 업무가 없습니다.</p>}
      </article>)}</div>
      {!groups.size&&<p className="lounge-empty">부서를 만들고 업무를 마치면 이곳에 완료 내용이 모입니다.</p>}
      <footer>‘확인 완료’는 현재 보이는 항목만 비웁니다. 개인·팀 업무 이력은 그대로 보관됩니다.</footer>
    </section>
  </div>;
}
