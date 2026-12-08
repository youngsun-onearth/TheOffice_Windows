export const deskBlocks=[
  {id:'central-west',label:'왼쪽 중앙 팀',seats:[0,1,2],x:350,y:450,w:172,h:44},
  {id:'central-east',label:'오른쪽 중앙 팀',seats:[3,4,5],x:935,y:455,w:172,h:44},
  {id:'south-west',label:'왼쪽 아래 팀',seats:[6,7,10],x:325,y:768,w:172,h:44},
  {id:'south-center',label:'중앙 아래 팀',seats:[11,12],x:610,y:840,w:180,h:44},
] as const;
export type DeskBlockId=typeof deskBlocks[number]['id'];
export type DeskBlockNames=Record<DeskBlockId,string>;
export function deskBlockNames(value?:Partial<DeskBlockNames>):DeskBlockNames{
  return Object.fromEntries(deskBlocks.map(block=>[block.id,typeof value?.[block.id]==='string'?value[block.id]:''])) as DeskBlockNames;
}
export function validateDeskBlockNames(value:unknown):DeskBlockNames{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!deskBlocks.some(block=>block.id===key)))throw new Error('팀 이름 양식을 확인해 주세요.');
  const names=value as DeskBlockNames;
  for(const block of deskBlocks){const text=names[block.id];if(typeof text!=='string'||text.length>20||/[\u0000-\u001f\u007f]/.test(text))throw new Error('팀 이름은 줄바꿈 없이 20자 이내로 입력해 주세요.');}
  return Object.fromEntries(deskBlocks.map(block=>[block.id,names[block.id].trim()])) as DeskBlockNames;
}
