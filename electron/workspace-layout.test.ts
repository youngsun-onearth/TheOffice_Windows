import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fitWorkspaceLayout,normalizeWorkspaceLayout} from './workspace-layout';

test('automatic arrangement keeps both readable windows disjoint and within every feasible viewport',()=>{
  for(const width of [300,380,615,616,744,899,900,1200,2200])for(const height of [320,480,655,656,740,1000,1700]){
    const layout=fitWorkspaceLayout(width,height),a=layout.office,b=layout.side;
    assert.deepEqual(normalizeWorkspaceLayout(layout),layout);
    for(const r of [a,b]){assert.ok(r.width>=300&&r.height>=320);assert.ok(r.x>=0&&r.y>=0);assert.ok(r.x+r.width<=width);}
    assert.equal(a.x,0);assert.equal(a.y,0);
    assert.ok(a.x+a.width+16<=b.x||a.y+a.height+16<=b.y);
    if(width>=616||height>=656)assert.ok(Math.max(a.y+a.height,b.y+b.height)<=height,`${width}x${height} overflow`);
    else {assert.equal(b.x,0);assert.equal(a.height,320);assert.equal(b.height,320);}
  }
});
test('automatic arrangement uses app area orientation and ignores stale manual window sizes',()=>{
  const landscape=fitWorkspaceLayout(1200,840),portrait=fitWorkspaceLayout(540,1150),short=fitWorkspaceLayout(744,480);
  assert.equal(landscape.side.y,0);assert.ok(landscape.office.width>landscape.side.width);
  assert.equal(portrait.side.x,0);assert.ok(portrait.side.y>portrait.office.height);
  assert.equal(short.side.y,0);assert.equal(short.side.height,480);
  assert.deepEqual(fitWorkspaceLayout(1200.9,840.9),landscape);
  assert.throws(()=>fitWorkspaceLayout(NaN,500),/숫자/);
});
