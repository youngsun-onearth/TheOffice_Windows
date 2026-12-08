import type { WorkspaceLayout, WindowBounds } from './types';

export const CHAT_TEXT_DEFAULT = 100;
export const CHAT_TEXT_MIN = 80;
export const CHAT_TEXT_MAX = 160;
export const CHAT_TEXT_STEP = 10;

// Fit the two workspace slots to the usable app area. If both readable minimum
// sizes cannot fit, stack them without overlap and let the workspace scroll.
export function fitWorkspaceLayout(width:number,height:number):Required<WorkspaceLayout>{
  if(!Number.isFinite(width)||!Number.isFinite(height))throw new Error('창 크기는 숫자로 지정해 주세요.');
  width=Math.max(300,Math.min(8000,Math.floor(width)));
  height=Math.max(320,Math.min(8000,Math.floor(height)));
  const gap=16;
  const horizontal=width>=616&&(height<656||width>=height*1.1||(width>=900&&width>=height*.9));
  if(horizontal){
    const sideWidth=Math.max(300,Math.min(480,Math.round((width-gap)*.38)));
    const officeWidth=width-gap-sideWidth;
    return {office:{x:0,y:0,width:officeWidth,height},side:{x:officeWidth+gap,y:0,width:sideWidth,height}};
  }
  const available=Math.max(640,height-gap);
  const officeHeight=Math.max(320,Math.min(available-320,Math.round(available*.55)));
  return {office:{x:0,y:0,width,height:officeHeight},side:{x:0,y:officeHeight+gap,width,height:available-officeHeight}};
}

export function normalizeWorkspaceLayout(value: unknown): WorkspaceLayout {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('올바른 창 배치를 지정해 주세요.');
  }
  const layout: WorkspaceLayout = {};
  for (const key of ['office', 'side'] as const) {
    const bounds = (value as WorkspaceLayout)[key];
    if (bounds === undefined) continue;
    if (!bounds || !['x', 'y', 'width', 'height'].every(field =>
      Number.isFinite(bounds[field as keyof WindowBounds]))) {
      throw new Error('창 위치와 크기는 숫자로 지정해 주세요.');
    }
    layout[key] = {
      x: Math.round(Math.max(0, Math.min(20000, bounds.x))),
      y: Math.round(Math.max(0, Math.min(20000, bounds.y))),
      width: Math.round(Math.max(300, Math.min(8000, bounds.width))),
      height: Math.round(Math.max(320, Math.min(8000, bounds.height))),
    };
  }
  return layout;
}
