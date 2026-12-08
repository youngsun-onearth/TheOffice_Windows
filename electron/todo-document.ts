import type { TeamTask, TodoItem } from './types';

const fieldNames = ['상태','목표','완료조건','선행작업','담당자','검증결과','보류사유'];
const field = (line:string) => {
  const match=line.match(/^\s*[-*+]\s+(?:\[[ xX]\]\s*)?([^:：]+?)\s*[:：]\s*(.*?)\s*$/);
  if(!match)return;
  const key=match[1].replace(/\s/g,'');
  return fieldNames.includes(key)?{key,value:match[2]}:undefined;
};
function visibleLines(lines:string[]) {
  let fence:{char:string;length:number}|undefined;
  return lines.map(line=>{
    const marker=line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if(marker){
      if(!fence)fence={char:marker[1][0],length:marker[1].length};
      else if(marker[1][0]===fence.char&&marker[1].length>=fence.length)fence=undefined;
      return false;
    }
    return !fence;
  });
}
function dependencies(value:string|undefined):string[] {
  if(!value||/^(없음|없습니다|없다|none|n\/?a|-)$/i.test(value.trim()))return [];
  const ids=value.match(/\b(?:TODO|TASK)[-_]\d+\b|\bT\d+\b/gi);
  if(!ids)throw new Error('선행 작업은 TODO-001 같은 업무 ID 또는 없음으로 작성해 주세요.');
  return [...new Set(ids.map(id=>id.toUpperCase().replace('_','-')))];
}
export function parseTodoDocument(text:string):TodoItem[] {
  const lines=text.split('\n'),visible=visibleLines(lines);
  const headings=lines.flatMap((line,i)=>visible[i]&&/^#\s+\S/.test(line)?[i]:[]);
  if(!headings.length)return lines.flatMap((line,i)=>{
    if(!visible[i])return [];
    const match=line.match(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.+?)\s*$/);
    return match?[{id:`T${i+1}`,line:i,title:match[2],format:'list' as const,completed:/[xX]/.test(match[1]||'')}]:[];
  });
  const items:TodoItem[]=headings.map((line,index)=>{
    const endLine=headings[index+1]??lines.length;
    const raw=lines[line].replace(/^#\s+/,'').replace(/\s+#+\s*$/,'').trim();
    const headingChecked=/^\[[xX]\]\s+/.test(raw);
    const clean=raw.replace(/^\[[ xX]\]\s+/,'');
    const tagged=clean.match(/^((?:TODO|TASK)[-_]\d+)\b\s*(?:[—–:-]\s*)?(.*)$/i);
    const id=tagged?tagged[1].toUpperCase().replace('_','-'):`TASK-${String(index+1).padStart(3,'0')}`;
    const fields:Record<string,string>={};
    for(let i=line+1;i<endLine;i++){
      if(!visible[i])continue;
      const entry=field(lines[i]);
      if(entry){
        if(entry.key in fields)throw new Error(`${id}의 ${entry.key} 항목이 중복되었습니다.`);
        fields[entry.key]=entry.value;
      }
    }
    const status=fields['상태'];
    const completed=status!==undefined?/^(완료|완료됨|완료\s*승인|done|completed)$/i.test(status.trim()):headingChecked;
    return {id,title:tagged?(tagged[2]||tagged[1]):clean,line,endLine,format:'heading',heading:lines[line],body:lines.slice(line+1,endLine).join('\n').trim(),goal:fields['목표'],completionCriteria:fields['완료조건'],declaredDependencies:dependencies(fields['선행작업']),sourceStatus:status,completed,verification:fields['검증결과']};
  });
  if(new Set(items.map(item=>item.id)).size!==items.length)throw new Error('To-Do 업무 ID가 중복되었습니다. 각 # 제목에 고유한 ID를 작성해 주세요.');
  const active=items.filter(item=>!item.completed),done=new Set<string>();
  const visit=(item:TodoItem,stack:Set<string>)=>{
    if(done.has(item.id))return;
    if(stack.has(item.id))throw new Error('To-Do 선행 작업에 순환 관계가 있습니다.');
    for(const id of item.declaredDependencies||[]){
      const dep=items.find(candidate=>candidate.id===id);
      if(!dep)throw new Error(`${item.id}의 선행 작업 ${id}를 찾을 수 없습니다.`);
      if(!dep.completed)visit(dep,new Set([...stack,item.id]));
    }
    done.add(item.id);
  };
  active.forEach(item=>visit(item,new Set()));
  return items;
}
const taskStatus:Record<TeamTask['status'],string>={pending:'배정 대기',sharing:'완료 공유 중',running:'진행 중',reporting:'보고 중',questioning:'팀장 질문 중',completed:'완료',blocked:'보류',waiting:'선행 작업 보류',failed:'오류',interrupted:'중단'};
export function updateTodoTasks(text:string,tasks:TeamTask[],name:(id:string)=>string) {
  const items=parseTodoDocument(text),lines=text.split('\n'),cr=text.includes('\r\n')?'\r':'';
  const updates=tasks.map(task=>{
    const item=items.find(item=>item.id===task.id);
    if(!item)throw new Error(`${task.id} 업무를 To-Do에서 찾을 수 없습니다.`);
    return {task,item};
  }).sort((a,b)=>b.item.line-a.item.line);
  for(const {task,item} of updates){
    if(item.format!=='heading'){
      if(task.status==='completed')lines[item.line]=lines[item.line].replace(/^(\s*(?:[-*+]|\d+[.)])\s+)(?:\[[ xX]\]\s+)?/,'$1[x] ');
      continue;
    }
    const body=lines.slice(item.line+1,item.endLine),visible=visibleLines(body);
    const values:Record<string,string>={'상태':taskStatus[task.status],'담당자':name(task.memberId)};
    if(task.verification!==undefined)values['검증결과']=task.verification;
    if(task.reason!==undefined||body.some(line=>field(line)?.key==='보류사유'))values['보류사유']=task.reason||'';
    const labels:Record<string,string>={'상태':'상태','담당자':'담당자','검증결과':'검증 결과','보류사유':'보류 사유'};
    const found=new Set<string>();
    for(let i=0;i<body.length;i++){
      const entry=visible[i]?field(body[i]):undefined;
      if(entry && entry.key in values){
        const prefix=body[i].match(/^(\s*[-*+]\s+)/)![1];
        body[i]=`${prefix}${labels[entry.key]}: ${values[entry.key].replace(/\s+/g,' ').trim()}${cr}`;
        found.add(entry.key);
      }
    }
    let insert=body.length;while(insert>0&&!body[insert-1].trim())insert--;
    for(const key of Object.keys(values))if(!found.has(key))body.splice(insert++,0,`- ${labels[key]}: ${values[key].replace(/\s+/g,' ').trim()}${cr}`);
    lines.splice(item.line+1,item.endLine!-item.line-1,...body);
  }
  return lines.join('\n');
}
