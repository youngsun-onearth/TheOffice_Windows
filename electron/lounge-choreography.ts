export interface LoungePoint {x:number;y:number;}
export const LOUNGE_WIDTH=1120,LOUNGE_HEIGHT=820;
export const loungeFurniture=[
  {id:'sofa-west',x:155,y:280,w:65,h:190},
  {id:'sofa-east',x:690,y:280,w:65,h:190},
  {id:'table',x:330,y:335,w:245,h:125},
  {id:'desk',x:820,y:170,w:180,h:75},
  {id:'plant-west',x:95,y:140,w:40,h:40},
  {id:'plant-east',x:1000,y:630,w:40,h:40},
  {id:'cabinet',x:1005,y:115,w:40,h:60},
];
export const LOUNGE_GUARD_SEAT:LoungePoint={x:905,y:270};
export const LOUNGE_WALK_SPEED=180;
export const loungeAtDesk=(p:LoungePoint)=>Math.hypot(p.x-LOUNGE_GUARD_SEAT.x,p.y-LOUNGE_GUARD_SEAT.y)<.5;
export function loungeWalkable(p:LoungePoint,radius=12):boolean{
  return !!p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=65+radius&&p.x<=1055-radius&&p.y>=105+radius&&p.y<=725-radius&&
    !loungeFurniture.some(r=>p.x>r.x-radius&&p.x<r.x+r.w+radius&&p.y>r.y-radius&&p.y<r.y+r.h+radius);
}
export function loungeClearLine(a:LoungePoint,b:LoungePoint):boolean{
  if(!loungeWalkable(a)||!loungeWalkable(b))return false;
  return !loungeFurniture.some(rect=>{
    const r={x:rect.x-12+1e-7,y:rect.y-12+1e-7,w:rect.w+24-2e-7,h:rect.h+24-2e-7};let enter=0,leave=1;
    for(const [origin,delta,low,high] of [[a.x,b.x-a.x,r.x,r.x+r.w],[a.y,b.y-a.y,r.y,r.y+r.h]]){
      if(Math.abs(delta)<1e-10){if(origin<low||origin>high)return false;}
      else {const t1=(low-origin)/delta,t2=(high-origin)/delta;enter=Math.max(enter,Math.min(t1,t2));leave=Math.min(leave,Math.max(t1,t2));if(enter>leave)return false;}
    }
    return true;
  });
}
/** Same continuous collision checks and safe A* smoothing as the office floor. */
export function loungePath(start:LoungePoint,target:LoungePoint):LoungePoint[]{
  if(!loungeWalkable(start)||!loungeWalkable(target))return [];
  if(loungeClearLine(start,target))return [{...target}];
  const step=10,key=(p:LoungePoint)=>`${p.x},${p.y}`;
  const nearest=(p:LoungePoint)=>{
    const options:LoungePoint[]=[];for(let dx=-2;dx<=2;dx++)for(let dy=-2;dy<=2;dy++){
      const q={x:Math.round(p.x/step)*step+dx*step,y:Math.round(p.y/step)*step+dy*step};
      if(loungeWalkable(q)&&loungeClearLine(p,q))options.push(q);
    }
    return options.sort((a,b)=>Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y))[0];
  };
  const first=nearest(start),last=nearest(target);if(!first||!last)return [];
  const open=[first],cost=new Map([[key(first),0]]),parent=new Map<string,LoungePoint>(),closed=new Set<string>();
  const heuristic=(p:LoungePoint)=>Math.hypot(p.x-last.x,p.y-last.y);
  while(open.length){
    open.sort((a,b)=>cost.get(key(b))!+heuristic(b)-cost.get(key(a))!-heuristic(a));const p=open.pop()!,pk=key(p);if(closed.has(pk))continue;
    if(pk===key(last)){
      const route=[target,p];let current=p;while(parent.has(key(current))){current=parent.get(key(current))!;route.push(current);}route.reverse();
      const smooth:LoungePoint[]=[];let anchor=start;
      for(let i=0;i<route.length;){let j=route.length-1;while(j>i&&!loungeClearLine(anchor,route[j]))j--;smooth.push({...route[j]});anchor=route[j];i=j+1;}
      return smooth;
    }
    closed.add(pk);
    for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]]){
      const q={x:p.x+dx*step,y:p.y+dy*step},qk=key(q);if(closed.has(qk)||!loungeClearLine(p,q))continue;
      const next=cost.get(pk)!+step*Math.hypot(dx,dy);if(next<(cost.get(qk)??Infinity)){cost.set(qk,next);parent.set(qk,p);open.push(q);}
    }
  }
  return [];
}
export function loungeMovement(start:LoungePoint,target:LoungePoint,startedAt=Date.now()){
  const path=loungePath(start,target);if(!path.length)return undefined;
  const route=[{...start},...path],distance=route.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-route[i].x,p.y-route[i].y),0);
  return {route,startedAt,endsAt:startedAt+distance/LOUNGE_WALK_SPEED*1000};
}
export function loungeMovePose(move:NonNullable<ReturnType<typeof loungeMovement>>,now:number){
  let distance=Math.max(0,(now-move.startedAt)/1000)*LOUNGE_WALK_SPEED,point=move.route[0],direction=1;
  for(let i=1;i<move.route.length;i++){
    const a=move.route[i-1],b=move.route[i],length=Math.hypot(b.x-a.x,b.y-a.y);direction=b.x<a.x?-1:1;
    if(distance<length){point={x:a.x+(b.x-a.x)*distance/length,y:a.y+(b.y-a.y)*distance/length};break;}
    distance-=length;point=b;
  }
  return {point,direction,done:now>=move.endsAt};
}
