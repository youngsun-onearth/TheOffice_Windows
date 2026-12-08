import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LOUNGE_GUARD_SEAT,LOUNGE_WALK_SPEED,loungeAtDesk,loungeFurniture,loungeWalkable,loungePath,loungeClearLine,loungeMovement,loungeMovePose} from './lounge-choreography';
test('guard click paths detour around lounge furniture and never cut inflated corners or walls',()=>{
 const targets=[{x:110,y:530},{x:620,y:620},{x:270,y:320},{x:1020,y:400},{x:420,y:130}];
 for(const target of targets){
  const path=loungePath(LOUNGE_GUARD_SEAT,target);assert.ok(path.length);assert.deepEqual(path.at(-1),target);
  let prior=LOUNGE_GUARD_SEAT;
  for(const next of path){assert.ok(loungeClearLine(prior,next));for(let t=0;t<=1;t+=.01)assert.ok(loungeWalkable({x:prior.x+(next.x-prior.x)*t,y:prior.y+(next.y-prior.y)*t}));prior=next;}
 }
 assert.ok(loungePath(LOUNGE_GUARD_SEAT,{x:110,y:530}).length>1,'blocked direct line was not rerouted');
 for(const r of loungeFurniture)assert.equal(loungePath(LOUNGE_GUARD_SEAT,{x:r.x+r.w/2,y:r.y+r.h/2}).length,0);
 for(const p of [{x:0,y:0},{x:NaN,y:400},{x:400,y:Infinity},{x:1090,y:500}])assert.equal(loungePath(LOUNGE_GUARD_SEAT,p).length,0);
});
test('click movement is continuous, supports mid-walk retargeting, and stays still after arrival',()=>{
 const move=loungeMovement(LOUNGE_GUARD_SEAT,{x:110,y:530},100)!;let prior=loungeMovePose(move,100);
 for(let time=116;time<move.endsAt;time+=16){const pose=loungeMovePose(move,time);assert.ok(loungeWalkable(pose.point));assert.ok(Math.hypot(pose.point.x-prior.point.x,pose.point.y-prior.point.y)<=LOUNGE_WALK_SPEED*.016+.001);prior=pose;}
 const middle=loungeMovePose(move,move.startedAt+900).point,next=loungeMovement(middle,{x:900,y:620},2000)!;
 assert.deepEqual(loungeMovePose(next,2000).point,middle);assert.deepEqual(loungeMovePose(next,next.endsAt+600000).point,{x:900,y:620});assert.equal(loungeMovePose(next,next.endsAt+600000).done,true);
});
test('the guard desk is a valid navigation endpoint and returning to it seats the guard',()=>{
 assert.ok(loungeWalkable(LOUNGE_GUARD_SEAT));assert.ok(loungeAtDesk(LOUNGE_GUARD_SEAT));
 for(const start of [{x:110,y:530},{x:600,y:610},{x:900,y:620}]){
  const move=loungeMovement(start,LOUNGE_GUARD_SEAT)!;assert.ok(move);assert.ok(loungeAtDesk(loungeMovePose(move,move.endsAt+1).point));
 }
 assert.equal(loungeAtDesk({x:900,y:620}),false);
});
