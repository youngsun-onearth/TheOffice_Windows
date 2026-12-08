import {
  createContext, useContext, useLayoutEffect, useRef, useState,
  type CSSProperties, type PointerEvent, type ReactNode,
} from 'react';
import { Columns2, GripVertical, RotateCcw, Rows2 } from 'lucide-react';
import type { ChatSize, WindowBounds, WorkspaceLayout } from './api';
import {fitWorkspaceLayout} from '../electron/workspace-layout';

type WindowKind = 'office' | 'side';
type Direction = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
type Viewport = { width: number; height: number; portrait: boolean };
type WorkspaceContextValue = {
  bounds: Record<WindowKind, WindowBounds>;
  active: WindowKind;
  focus: (kind: WindowKind) => void;
  update: (kind: WindowKind, bounds: WindowBounds, commit: boolean) => void;
  reset: (kind?: WindowKind) => void;
  arrange: (vertical: boolean) => void;
  maximize: (kind: WindowKind) => void;
};
const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);
export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error('창은 Workspace 안에 배치해야 합니다.');
  return context;
}
function constrain(bounds: WindowBounds): WindowBounds {
  return {
    x: Math.round(Math.max(0, Math.min(20000, bounds.x))),
    y: Math.round(Math.max(0, Math.min(20000, bounds.y))),
    width: Math.round(Math.max(300, Math.min(8000, bounds.width))),
    height: Math.round(Math.max(320, Math.min(8000, bounds.height))),
  };
}
function defaultBounds(viewport: Viewport, sideWidth: number, sideSize?: ChatSize, vertical = viewport.portrait || viewport.width < 660) {
  const gap = 16;
  if (vertical) {
    const officeHeight = Math.max(360, Math.round(viewport.height * 0.52));
    return {
      office: { x: 0, y: 0, width: viewport.width, height: officeHeight },
      side: { x: 0, y: officeHeight + gap, width: viewport.width, height: Math.max(360, viewport.height - officeHeight - gap) },
    };
  }
  const width = Math.max(300, Math.min(sideSize?.width || sideWidth, viewport.width - 316));
  const officeWidth = Math.max(300, viewport.width - width - gap);
  return {
    office: { x: 0, y: 0, width: officeWidth, height: viewport.height },
    side: { x: officeWidth + gap, y: 0, width, height: Math.max(320, Math.min(sideSize?.height || viewport.height, viewport.height)) },
  };
}
function measureViewport(element:HTMLDivElement):Viewport{
  const parent=element.closest('.main-area') as HTMLElement,style=getComputedStyle(parent);
  return {width:Math.max(300,element.clientWidth),height:Math.max(320,parent.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom)-14),portrait:window.innerHeight>window.innerWidth};
}
export default function Workspace({ layout, onChange, sideWidth, sideSize, sideFocus, sideKey, fitRequest=0, children }: {
  layout?: WorkspaceLayout;
  onChange: (layout: WorkspaceLayout) => void;
  sideWidth: number;
  sideSize?: ChatSize;
  sideFocus: number;
  sideKey?: string;
  fitRequest?:number;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<Viewport>({ width: 1000, height: window.innerHeight - 76, portrait: false });
  const [draft, setDraft] = useState<WorkspaceLayout>();
  const [active, setActive] = useState<WindowKind>('office');
  const lastFit=useRef(fitRequest);
  useLayoutEffect(() => { if (sideKey) setActive('side'); }, [sideFocus, sideKey]);
  const layoutKey = JSON.stringify(layout);
  useLayoutEffect(() => {
    // Keep a newer drag while an earlier save is still arriving through IPC.
    setDraft(current => current && JSON.stringify(current) !== layoutKey ? current : undefined);
  }, [layoutKey]);
  useLayoutEffect(() => {
    const element = root.current!;
    const parent = element.closest('.main-area') as HTMLElement;
    const measure = () => {
      const next = measureViewport(element);
      setViewport(previous => previous.width === next.width && previous.height === next.height && previous.portrait === next.portrait ? previous : next);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    window.addEventListener('resize', measure);
    measure();
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  const defaults = defaultBounds(viewport, sideWidth, sideSize);
  const value = draft || layout || {};
  const bounds = {
    office: constrain(value.office || defaults.office),
    side: constrain(value.side || defaults.side),
  };
  const save = (next: WorkspaceLayout, commit: boolean) => {
    setDraft(next);
    if (commit) onChange(next);
  };
  useLayoutEffect(()=>{
    if(fitRequest===lastFit.current)return;
    lastFit.current=fitRequest;
    const element=root.current!,current=measureViewport(element);
    setViewport(current);
    save(fitWorkspaceLayout(current.width,current.height),true);
    element.closest('.main-area')!.scrollTo(0,0);
  },[fitRequest]);
  const context: WorkspaceContextValue = {
    bounds, active, focus: setActive,
    update: (kind, next, commit) => save({ ...value, [kind]: constrain(next) }, commit),
    reset: kind => {
      const next = { ...value };
      if (kind) delete next[kind];
      save(kind ? next : {}, true);
    },
    arrange: vertical => save(defaultBounds(viewport, sideWidth, undefined, vertical), true),
    maximize: kind => {
      setActive(kind);
      const parent = root.current!.closest('.main-area') as HTMLElement;
      save({ ...value, [kind]: { x: 0, y: Math.round(parent.scrollTop), width: viewport.width, height: viewport.height } }, true);
    },
  };
  const width = Math.max(viewport.width, bounds.office.x + bounds.office.width, bounds.side.x + bounds.side.width);
  const height = Math.max(viewport.height, bounds.office.y + bounds.office.height, bounds.side.y + bounds.side.height);
  return <WorkspaceContext.Provider value={context}>
    <div ref={root} className="content-columns workspace">
      <div className="workspace-canvas" style={{ width, height }}>{children}</div>
    </div>
  </WorkspaceContext.Provider>;
}
export function WorkspaceControls() {
  const workspace = useWorkspace();
  return <div className="workspace-controls">
    <button className="icon-button" title="창 세로 배치" aria-label="창 세로 배치" onClick={() => workspace.arrange(true)}><Rows2 size={14}/></button>
    <button className="icon-button" title="창 가로 배치" aria-label="창 가로 배치" onClick={() => workspace.arrange(false)}><Columns2 size={14}/></button>
    <button className="icon-button" title="창 배치 초기화" aria-label="창 배치 초기화" onClick={() => workspace.reset()}><RotateCcw size={14}/></button>
  </div>;
}
export function WindowMoveHandle({ kind, label }: { kind: WindowKind; label: string }) {
  const workspace = useWorkspace();
  return <span data-window-drag className="window-move-handle" role="button" tabIndex={0} aria-label={`${label} 이동`} title="드래그로 창 이동 · 방향키로 이동"
    onKeyDown={event => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const bounds = workspace.bounds[kind];
      const step = event.shiftKey ? 40 : 10;
      workspace.update(kind, { ...bounds, x: bounds.x + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0), y: bounds.y + (event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0) }, true);
    }}><GripVertical size={14}/></span>;
}
type Drag = {
  startX: number; startY: number; pointerX: number; pointerY: number;
  scrollLeft: number; scrollTop: number; bounds: WindowBounds;
  direction?: Direction; next: WindowBounds; scroll: HTMLElement;
};
export function WorkspaceWindow({ kind, label, children }: { kind: WindowKind; label: string; children: ReactNode }) {
  const workspace = useWorkspace();
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | undefined>(undefined);
  const frame = useRef(0);
  const update = useRef(workspace.update);
  update.current = workspace.update;
  useLayoutEffect(() => () => cancelAnimationFrame(frame.current), []);
  const applyPointer = () => {
    const current = drag.current;
    if (!current) return;
    const dx = current.pointerX - current.startX + current.scroll.scrollLeft - current.scrollLeft;
    const dy = current.pointerY - current.startY + current.scroll.scrollTop - current.scrollTop;
    const next = { ...current.bounds };
    const direction = current.direction;
    if (!direction) { next.x += dx; next.y += dy; }
    else {
      if (direction.includes('e')) next.width += dx;
      if (direction.includes('s')) next.height += dy;
      if (direction.includes('w')) { next.width = Math.max(300, current.bounds.width - dx); next.x = current.bounds.x + current.bounds.width - next.width; }
      if (direction.includes('n')) { next.height = Math.max(320, current.bounds.height - dy); next.y = current.bounds.y + current.bounds.height - next.height; }
    }
    current.next = constrain(next);
    update.current(kind, current.next, false);
  };
  const autoScroll = () => {
    const current = drag.current;
    if (!current) return;
    const rect = current.scroll.getBoundingClientRect();
    const left = current.scroll.scrollLeft, top = current.scroll.scrollTop;
    if (current.pointerY > rect.bottom - 28) current.scroll.scrollTop += 14;
    else if (current.pointerY < rect.top + 28) current.scroll.scrollTop -= 14;
    if (current.pointerX > rect.right - 28) current.scroll.scrollLeft += 14;
    else if (current.pointerX < rect.left + 28) current.scroll.scrollLeft -= 14;
    if (left !== current.scroll.scrollLeft || top !== current.scroll.scrollTop) applyPointer();
    frame.current = requestAnimationFrame(autoScroll);
  };
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as Element;
    const resize = target.closest<HTMLElement>('[data-window-resize]');
    const handle = target.closest('[data-window-drag], .chat-title, .directory-heading, .guide-heading');
    if (!resize && (!handle || target.closest('button, input, textarea, select, a'))) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const scroll = panel.current!.closest('.main-area') as HTMLElement;
    const bounds = workspace.bounds[kind];
    drag.current = { startX: event.clientX, startY: event.clientY, pointerX: event.clientX, pointerY: event.clientY, scrollLeft: scroll.scrollLeft, scrollTop: scroll.scrollTop, bounds, next: bounds, direction: resize?.dataset.windowResize as Direction | undefined, scroll };
    frame.current = requestAnimationFrame(autoScroll);
  };
  const finish = () => {
    if (!drag.current) return;
    cancelAnimationFrame(frame.current);
    const bounds = drag.current.next;
    drag.current = undefined;
    update.current(kind, bounds, true);
  };
  const bounds = workspace.bounds[kind];
  return <div ref={panel} className={`workspace-window workspace-${kind}`} role="group" aria-label={`${label} 창`}
    style={{ left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height, zIndex: workspace.active === kind ? 5 : 1 } as CSSProperties}
    onPointerDownCapture={() => workspace.focus(kind)} onPointerDown={start}
    onPointerMove={event => { if (drag.current) { drag.current.pointerX = event.clientX; drag.current.pointerY = event.clientY; applyPointer(); } }}
    onPointerUp={finish} onPointerCancel={finish}>
    <div className="workspace-window-content">{children}</div>
    {(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const).map(direction => <div key={direction} className={`window-resize window-resize-${direction}`} data-window-resize={direction}
      role="button" tabIndex={0} aria-label={`${label} ${direction} 크기 조절`} title="드래그 또는 방향키로 크기 조절"
      onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        workspace.update(kind, { ...bounds, width: bounds.width + (event.key === 'ArrowRight' ? 20 : event.key === 'ArrowLeft' ? -20 : 0), height: bounds.height + (event.key === 'ArrowDown' ? 20 : event.key === 'ArrowUp' ? -20 : 0) }, true);
      }}/>) }
  </div>;
}
