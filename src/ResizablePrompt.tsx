import {useEffect,useRef,useState,type TextareaHTMLAttributes,type PointerEvent} from 'react';
export default function ResizablePrompt({height=96,onResize,...props}:Omit<TextareaHTMLAttributes<HTMLTextAreaElement>,'onResize'>&{height?:number;onResize:(height:number)=>void}){
  const root=useRef<HTMLElement>(null),drag=useRef<{y:number;height:number;value:number}|undefined>(undefined);
  const [requested,setRequested]=useState(height),[maximum,setMaximum]=useState(480);
  const clamp=(n:number)=>Math.round(Math.max(64,Math.min(maximum,n)));
  const value=clamp(requested);
  useEffect(()=>setRequested(height),[height]);
  useEffect(()=>{const panel=root.current?.closest('.chat-panel');if(!panel)return;const resize=()=>setMaximum(Math.max(64,Math.min(480,Math.floor(panel.clientHeight*.45))));resize();const observer=new ResizeObserver(resize);observer.observe(panel);return()=>observer.disconnect();},[]);
  const start=(event:PointerEvent<HTMLDivElement>)=>{if(event.button!==0)return;event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);drag.current={y:event.clientY,height:value,value};};
  const stop=()=>{const current=drag.current;drag.current=undefined;if(current)onResize(current.value);};
  return <section className="resizable-prompt" ref={root}>
    <div className="prompt-resize-handle" role="separator" aria-label="업무 지시 입력창 높이 조절" aria-orientation="horizontal" aria-valuemin={64} aria-valuemax={maximum} aria-valuenow={value} tabIndex={0} title="위아래로 드래그 · 위/아래 방향키로 높이 조절"
      onPointerDown={start} onPointerMove={event=>{if(drag.current){const next=clamp(drag.current.height+drag.current.y-event.clientY);drag.current.value=next;setRequested(next);}}} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
      onKeyDown={event=>{const next=event.key==='ArrowUp'?value+16:event.key==='ArrowDown'?value-16:event.key==='Home'?64:event.key==='End'?maximum:undefined;if(next!==undefined){event.preventDefault();const size=clamp(next);setRequested(size);onResize(size);}}}><span/></div>
    <textarea {...props} style={{...props.style,height:value,minHeight:64,maxHeight:maximum,resize:'none'}}/>
  </section>;
}
