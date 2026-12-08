import { useState } from 'react';
import { FileText, X } from 'lucide-react';
import { api, type Attachment } from './api';
export default function Attachments({files,onRemove}:{files:Attachment[];onRemove?:(id:string)=>void}) {
  const [error,setError]=useState('');
  if (!files.length) return null;
  return <div className="attachment-list" aria-label="첨부파일 목록">
    {files.map(file=><div className="attachment-card" key={file.id}>
      <button type="button" className="attachment-open" title={file.name + (api.platform === "win32" ? " · 파일 탐색기에서 보기" : " · Finder에서 보기")} onClick={()=>void api.revealAttachment(file.id).catch(e=>setError(e.message))}>
        {file.preview?<img src={file.preview} alt={file.name}/>:<FileText size={23}/>}
        <span><strong>{file.name}</strong><small>{file.size<1024?`${file.size} B`:file.size<1024*1024?`${Math.ceil(file.size/1024)} KB`:`${(file.size/1024/1024).toFixed(1)} MB`}</small></span>
      </button>
      {onRemove && <button type="button" className="icon-button" aria-label={`${file.name} 첨부 제거`} onClick={()=>onRemove(file.id)}><X size={12}/></button>}
    </div>)}
    {error && <small role="alert">{error}</small>}
  </div>;
}
