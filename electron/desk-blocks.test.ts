import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deskBlocks,deskBlockNames,validateDeskBlockNames} from './desk-blocks';
import {developerSeats,desks,WORLD} from './layout';

test('desk block plaques cover developer islands and leave furniture footprints clear',()=>{
  assert.deepEqual(deskBlocks.flatMap(b=>[...b.seats]).sort((a,b)=>a-b),[...developerSeats].sort((a,b)=>a-b));
  const footprints=[...desks.map(d=>({...d,y:d.y-14,h:d.h+14})),{x:972,y:335,w:100,h:90},{x:1025,y:430,w:48,h:120},{x:446,y:724,w:48,h:61}];
  for(const b of deskBlocks){
    const p={x:b.x-b.w/2,y:b.y-b.h/2,w:b.w,h:b.h};
    assert.ok(p.x>60&&p.y>320&&p.x+p.w<WORLD-45&&p.y+p.h<WORLD-45);
    for(const f of footprints)assert.ok(p.x+p.w<=f.x||p.x>=f.x+f.w||p.y+p.h<=f.y||p.y>=f.y+f.h,`${b.id} overlaps furniture`);
  }
});
test('desk block names allow clearing and literal text, reject malformed maps before saving',()=>{
  const blank=deskBlockNames();assert.deepEqual(deskBlockNames({'central-west':'이전 이름'}),{...blank,'central-west':'이전 이름'});
  assert.deepEqual(validateDeskBlockNames({...blank,'central-west':'  <개발 & 디자인>  '}),{...blank,'central-west':'<개발 & 디자인>'});
  for(const value of [null,[],{}, {...blank,unknown:'이름'},{...blank,'central-east':'가'.repeat(21)},{...blank,'central-east':'두\n줄'},{...blank,'central-east':2}])assert.throws(()=>validateDeskBlockNames(value));
});
