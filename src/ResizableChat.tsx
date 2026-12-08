import type { CSSProperties, ReactNode } from 'react';
import { Maximize2, Minimize2, Minus, Plus, X } from 'lucide-react';
import { CHAT_TEXT_MIN, CHAT_TEXT_MAX } from '../electron/workspace-layout';
import { useWorkspace, WindowMoveHandle } from './Workspace';

export default function ResizableChat({ onClose, children, actions, textSize, onTextSize }: {
  onClose: () => void;
  children: ReactNode;
  actions?: ReactNode;
  textSize: number;
  onTextSize: (step: -1 | 0 | 1) => void;
}) {
  const workspace = useWorkspace();
  return <aside className="chat-panel resizable-chat" style={{'--chat-text-scale': textSize / 100} as CSSProperties}>
    <div className="chat-title" title="드래그로 대화창 이동">
      <WindowMoveHandle kind="side" label="업무 대화 창"/>
      <h3>업무 대화</h3>
      <div className="chat-size-actions">
        <div className="chat-text-controls" role="group" aria-label="대화 글자 크기">
          <button type="button" className="icon-button" aria-label="대화 글자 작게" title="대화 글자 작게" disabled={textSize <= CHAT_TEXT_MIN} onClick={() => onTextSize(-1)}><Minus size={14}/></button>
          <button type="button" className="chat-text-reset" aria-label={`대화 글자 크기 ${textSize}% · 기본값으로 재설정`} title="대화 글자 크기 기본값으로" onClick={() => onTextSize(0)}>{textSize}%</button>
          <button type="button" className="icon-button" aria-label="대화 글자 크게" title="대화 글자 크게" disabled={textSize >= CHAT_TEXT_MAX} onClick={() => onTextSize(1)}><Plus size={14}/></button>
        </div>
        {actions}
        <button className="icon-button" aria-label="대화창 확대" title="대화창 확대" onClick={() => workspace.maximize('side')}><Maximize2 size={15}/></button>
        <button className="icon-button" aria-label="대화창 기본 크기" title="기본 위치와 크기로" onClick={() => workspace.reset('side')}><Minimize2 size={15}/></button>
        <button className="icon-button" aria-label="대화 닫기" onClick={onClose}><X size={17}/></button>
      </div>
    </div>
    {children}
  </aside>;
}
