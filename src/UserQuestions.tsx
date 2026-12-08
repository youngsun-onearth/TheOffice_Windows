import {useState} from 'react';
import {X,MessageCircle} from 'lucide-react';
import {api,type UserQuestion,type Member,type Department} from './api';
export default function UserQuestions({questions,members,departments,onClose,onVisit}:{questions:UserQuestion[];members:Member[];departments:Department[];onClose:()=>void;onVisit:(id:string)=>void}){
 const current=questions.find(q=>q.status==='waiting'||q.status==='returning')||questions[0];
 if(!current)return null;
 return <div className="modal-backdrop user-question-backdrop"><section className="user-question-dialog" role="dialog" aria-modal="true" aria-label="대표에게 질문">
  <header><div><h2><MessageCircle size={18}/>대표에게 질문</h2><p>{members.find(m=>m.id===current.memberId)?.name} · {departments.find(d=>d.id===current.departmentId)?.name}</p></div><button className="icon-button" aria-label="질문창 닫기" onClick={onClose}><X size={18}/></button></header>
  <p role="status">{current.status==='queued'?'차례를 기다리고 있습니다.':current.status==='visiting'?'대표에게 다가오고 있습니다.':current.status==='returning'?'답변을 전달했습니다. 자리로 돌아가 업무를 이어갑니다.':'대표의 답변을 기다리고 있습니다.'}</p>
  <QuestionForm key={current.id} question={current}/>
  <footer><button className="button" onClick={()=>onVisit(current.departmentId)}>사무실에서 보기</button><span>대기 질문 {questions.length}건</span></footer>
 </section></div>;
}
function QuestionForm({question}:{question:UserQuestion}){
 const [answers,setAnswers]=useState<Record<string,string>>({}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const ready=question.status==='waiting'&&!busy;
 const submit=async()=>{setBusy(true);setError('');try{await api.answerUserQuestion(question.id,answers);}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 const approve=async(accept:boolean)=>{setBusy(true);try{await api.approve(question.approvalId!,accept);}catch(e){setError((e as Error).message);setBusy(false);}};
 return <form onSubmit={e=>{e.preventDefault();void submit();}}>
  {question.questions.map((q,i)=><div className="user-question-item" key={q.id}><label htmlFor={`answer-${question.id}-${q.id}`}><strong>{q.header||`질문 ${i+1}`}</strong><p>{q.question}</p></label>
   {question.kind==='input'&&<><div className="user-question-options">{q.options?.map(option=><button className="button" type="button" aria-pressed={answers[q.id]===option.label} key={option.label} disabled={!ready} onClick={()=>setAnswers(prev=>({...prev,[q.id]:option.label}))}><strong>{option.label}</strong>{option.description&&<small>{option.description}</small>}</button>)}</div>
   <textarea id={`answer-${question.id}-${q.id}`} aria-label={`${i+1}번 질문 답변`} placeholder="답변을 입력하거나 위 선택지를 누르세요." disabled={!ready} maxLength={10000} value={answers[q.id]||''} onChange={e=>setAnswers(prev=>({...prev,[q.id]:e.target.value}))}/></>}
  </div>)}
  {error&&<p role="alert">{error}</p>}
  {question.kind==='input'?<button className="button primary" disabled={!ready||question.questions.some(q=>!answers[q.id]?.trim())}>답변 전달 · 업무 계속</button>:<div className="user-question-actions"><button className="button" type="button" disabled={!ready} onClick={()=>void approve(false)}>거절</button><button className="button primary" type="button" disabled={!ready} onClick={()=>void approve(true)}>이번 실행 허용</button></div>}
 </form>;
}
