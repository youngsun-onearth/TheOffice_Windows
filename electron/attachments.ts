import { existsSync, lstatSync, mkdirSync, realpathSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Attachment, AttachmentUpload } from './types';
export const MAX_ATTACHMENTS = 10;
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const MAX_TOTAL_BYTES = 100 * 1024 * 1024;
const imageExtensions = new Set(['.png','.jpg','.jpeg','.webp','.gif']);
function directory(project: string, parts: string[], create: boolean) {
  let dir = realpathSync(project);
  for (const part of ['docs','office','attachments',...parts]) {
    dir = path.join(dir,part);
    if (existsSync(dir) || (()=>{try {lstatSync(dir);return true;}catch{return false;}})()) {
      const stat = lstatSync(dir);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('첨부파일 저장 폴더는 프로젝트 내부의 실제 폴더여야 합니다.');
    } else if (create) mkdirSync(dir);
    else throw new Error('첨부파일 저장 폴더가 없습니다.');
  }
  return dir;
}
export function saveAttachments(project: string, memberId: string, uploads: AttachmentUpload[], preview?: (data: Buffer) => string): Attachment[] {
  if (!Array.isArray(uploads) || !uploads.length || uploads.length > MAX_ATTACHMENTS) throw new Error('첨부파일은 한 번에 1~10개 선택해 주세요.');
  let total = 0;
  const prepared = uploads.map(file=>{
    if (!file || typeof file.name !== 'string' || !file.name.trim() || !(file.data instanceof Uint8Array)) throw new Error('올바른 첨부파일을 선택해 주세요.');
    if (file.data.byteLength > MAX_ATTACHMENT_BYTES) throw new Error('첨부파일은 개당 25MB까지 지원합니다.');
    total += file.data.byteLength;
    const name = path.basename(file.name).replace(/[\x00-\x1f\x7f]/g,'_');
    if (!name || name==='.' || name==='..') throw new Error('올바른 파일 이름이 필요합니다.');
    const image = imageExtensions.has(path.extname(name).toLowerCase());
    const data = Buffer.from(file.data);
    const thumbnail = image && preview ? preview(data) : undefined;
    return {name,data,image,thumbnail};
  });
  if (total > MAX_TOTAL_BYTES) throw new Error('한 지시의 첨부파일 합계는 100MB까지 지원합니다.');
  const created: string[] = [];
  try {
    return prepared.map(file=>{
      const id = randomUUID(), dir = directory(project,[id],true);created.push(dir);
      const target = path.join(dir,file.name);
      writeFileSync(target,file.data,{mode:0o600,flag:'wx'});
      return {id,memberId,projectPath:realpathSync(project),name:file.name,path:target,size:file.data.length,kind:file.image?'image':'file',preview:file.thumbnail} satisfies Attachment;
    });
  } catch(error) { for (const dir of created) rmSync(dir,{recursive:true,force:true});throw error; }
}
export function validateAttachment(attachment: Attachment) {
  if (!/^[a-f0-9-]{36}$/.test(attachment.id)) throw new Error('첨부파일 식별자가 올바르지 않습니다.');
  const dir = directory(attachment.projectPath,[attachment.id],false);
  if (path.dirname(attachment.path)!==dir || path.basename(attachment.path)!==attachment.name) throw new Error('첨부파일 관리 경로가 올바르지 않습니다.');
  const stat=lstatSync(attachment.path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size>MAX_ATTACHMENT_BYTES) throw new Error('첨부파일이 일반 파일이 아니거나 크기 제한을 초과했습니다.');
}
export function validateAttachmentList(attachments: Attachment[]) {
  if (attachments.length>MAX_ATTACHMENTS || attachments.reduce((sum,a)=>sum+a.size,0)>MAX_TOTAL_BYTES) throw new Error('한 지시에는 최대 10개, 합계 100MB까지 첨부할 수 있습니다.');
  for (const attachment of attachments) validateAttachment(attachment);
}
export function attachmentInput(text: string, attachments: Attachment[]) {
  const manifest = attachments.length ? '\n\n첨부파일 (프로젝트 내부 관리 복사본):\n'+attachments.map(a=>`${JSON.stringify(a.name)}: ${JSON.stringify(a.path)}${a.kind==='image'?' (이미지)':''}`).join('\n') : '';
  return [{type:'text',text:text+manifest,text_elements:[]},...attachments.filter(a=>a.kind==='image').map(a=>({type:'localImage',path:a.path}))];
}
