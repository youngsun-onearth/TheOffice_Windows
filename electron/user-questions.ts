import {randomUUID} from 'node:crypto';
import type {UserQuestion,UserQuestionItem} from './types';
export const USER_QUESTION_POLICY = '사용자의 결정·선호·확인이 필요하면 추측해 진행하지 말고 대표에게 질문하세요. 네이티브 request_user_input을 사용할 수 있으면 사용하세요. 그렇지 않으면 최종 응답 전체를 <user_question>질문 내용</user_question>으로 작성하세요. 여러 질문·선택지는 <user_question>{"questions":[{"id":"q1","question":"질문","options":[{"label":"선택지","description":"설명"}]}]}</user_question> 형식도 지원합니다. 앱이 대표 방문과 사용자 답변을 중계하며 답변 후 기존 업무를 이어갑니다. 앱 밖의 별도 사용자 질문 도구는 호출하지 마세요. 팀 업무 중 일반 기술 질문은 기존 <team_question>을 사용하고 사용자만 결정할 수 있는 사항은 <user_question>을 사용하세요.';
export function questionItems(value: unknown):UserQuestionItem[] {
 if(!Array.isArray(value)||!value.length||value.length>10)throw new Error('질문은 1~10개로 전달해 주세요.');
 const ids=new Set<string>();
 return value.map((q:any,i)=>{
  if(!q||typeof q.question!=='string'||!q.question.trim()||q.question.length>10000)throw new Error('질문 내용이 올바르지 않습니다.');
  const id=typeof q.id==='string'&&q.id.trim()?q.id:`q${i+1}`;
  if(ids.has(id))throw new Error('질문 ID가 중복되었습니다.');ids.add(id);
  const options=Array.isArray(q.options)?q.options.filter((o:any)=>o&&typeof o.label==='string'&&o.label.trim()).slice(0,10).map((o:any)=>({label:o.label,description:typeof o.description==='string'?o.description:undefined})):undefined;
  return {id,header:typeof q.header==='string'?q.header:undefined,question:q.question.trim(),options};
 });
}
export function userQuestion(text:string):UserQuestionItem[]|undefined {
 const match=text.trim().match(/^<user_question>([\s\S]+)<\/user_question>$/);
 if(!match)return;
 let parsed:any;try{parsed=JSON.parse(match[1]);}catch{}
 return questionItems(parsed?.questions || [{id:'question',question:match[1]}]);
}
type Entry={view:UserQuestion;valid:()=>boolean;resolve:(answers:Record<string,string>)=>void;reject:(error:Error)=>void;release?:()=>void;answers?:Record<string,string>;cancelled?:boolean;abort?:()=>void};
export class UserQuestions {
 private entries:Entry[]=[];
 private processing=false;
 constructor(private host:{changed:()=>void;begin:(q:UserQuestion)=>void;visit:(q:UserQuestion,back:boolean)=>Promise<void>;finish:(q:UserQuestion)=>void}){}
 snapshot(){return this.entries.map(e=>e.view);}
 isActive(id:string){const e=this.entries.find(e=>e.view.id===id);return !!e&&!e.cancelled&&e.valid();}
 completeApproval(id:string){const e=this.entries.find(e=>e.view.approvalId===id);if(!e)return;
  if(e.view.status==='waiting'){e.view.status='returning';e.answers={};e.release?.();this.host.changed();}
  else this.cancel(e.view.id,'승인을 처리했습니다.');
 }
 enqueue(memberId:string,departmentId:string,questions:UserQuestionItem[],valid:()=>boolean,approvalId?:string){
  const view:UserQuestion={id:randomUUID(),memberId,departmentId,questions,status:'queued',kind:approvalId!==undefined?'approval':'input',approvalId,createdAt:Date.now()};
  let resolve!:Entry['resolve'],reject!:Entry['reject'];const promise=new Promise<Record<string,string>>((ok,no)=>{resolve=ok;reject=no;});
  promise.catch(()=>{});const entry={view,valid,resolve,reject};this.entries.push(entry);this.host.begin(view);this.host.changed();void this.pump();return {id:view.id,promise};
 }
 answer(id:string,answers:Record<string,string>){
  const entry=this.entries.find(e=>e.view.id===id);
  if(!entry||!entry.valid()||entry.view.kind!=='input'||entry.view.status!=='waiting')throw new Error('이미 종료되었거나 답변할 수 없는 질문입니다.');
  if(!answers||typeof answers!=='object'||entry.view.questions.some(q=>typeof answers[q.id]!=='string'||!answers[q.id].trim()||answers[q.id].length>10000))throw new Error('각 질문에 답변을 입력해 주세요.');
  entry.view.status='returning';entry.answers=Object.fromEntries(entry.view.questions.map(q=>[q.id,answers[q.id].trim()]));entry.release?.();this.host.changed();
 }
 cancel(id:string,reason='질문이 종료되었습니다.'){
  const e=this.entries.find(e=>e.view.id===id);if(!e)return false;
  e.cancelled=true;e.abort?.();e.reject(new Error(reason));e.release?.();
  if(e!==this.entries[0]||!this.processing){this.entries=this.entries.filter(x=>x!==e);this.host.finish(e.view);this.host.changed();}
  return true;
 }
 cancelMember(id:string){let cancelled=false;for(const e of [...this.entries])if(e.view.memberId===id)cancelled=this.cancel(e.view.id)||cancelled;return cancelled;}
 cancelAll(){for(const e of [...this.entries])this.cancel(e.view.id);}
 private async pump(){
  if(this.processing)return;this.processing=true;
  try{while(this.entries.length){const e=this.entries[0];
   try{
    if(!e.valid()||e.cancelled)throw new Error('질문이 종료되었습니다.');
    const aborted=new Promise<never>((_,reject)=>e.abort=()=>reject(new Error('질문이 종료되었습니다.')));
    e.view.status='visiting';this.host.changed();await Promise.race([this.host.visit(e.view,false),aborted]);
    if(!e.valid()||e.cancelled)throw new Error('질문이 종료되었습니다.');
    // Install the resolver before exposing the answerable state.
    const ready=new Promise<void>(resolve=>e.release=resolve);e.view.status='waiting';this.host.changed();await ready;
    if(!e.valid()||e.cancelled)throw new Error('질문이 종료되었습니다.');
    await Promise.race([this.host.visit(e.view,true),aborted]);
    if(!e.valid()||e.cancelled)throw new Error('질문이 종료되었습니다.');
    e.resolve(e.answers!);
   }catch(error){e.reject(error as Error);}
   finally{this.entries=this.entries.filter(x=>x!==e);this.host.finish(e.view);this.host.changed();}
  }}finally{this.processing=false;}
 }
}
