import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { castCatalog } from "./cast";
test("all 48 cast members have two generated seated frames for all four directions", () => {
  const meta = JSON.parse(readFileSync("assets/characters/working-bounds.json", "utf8"));
  let frames = 0;
  for (const character of castCatalog) for (const facing of ["front","back","right","left"]) {
    const sheet = character.sheet === 1 && facing === "left" ? 6 : character.sheet;
    const row = sheet === 6 ? 0 : ({front:0,back:2,right:4,left:6} as Record<string,number>)[facing];
    const data = readFileSync(`assets/characters/office-working-${sheet}.png`);
    assert.equal(data.subarray(1,4).toString(), "PNG");
    for (const frame of [0,1]) {
      const [x,y,w,h] = meta[sheet].columns[character.column][row+frame];
      assert.ok(w > 20 && h > 20, `${character.name} ${facing} ${frame}`);
      assert.ok(x >= 0 && y >= 0 && x+w <= meta[sheet].width && y+h <= meta[sheet].height);
      frames++;
    }
  }
  assert.equal(frames, 384);
});

test("standing motion frames are isolated, ordered and keep complete foot bounds", () => {
  const sheets = JSON.parse(readFileSync("assets/characters/standing-bounds.json", "utf8"));
  for (const sheet of sheets) for (const column of sheet.columns) {
    assert.equal(column.length, 4);
    for (let row=0;row<4;row++) {
      const [x,y,w,h] = column[row];
      assert.ok(w>20 && h>100);
      assert.ok(x>=0 && y>=0 && x+w<=sheet.width && y+h<=sheet.height);
      if(row) assert.ok(column[row-1][1]+column[row-1][3] <= y, "Previous feet must not enter next frame");
    }
  }
  const working = JSON.parse(readFileSync("assets/characters/working-bounds.json", "utf8"));
  for (const sheet of working) for (const column of sheet.columns) for(let row=1;row<column.length;row++) {
    assert.ok(column[row-1][1]+column[row-1][3]<=column[row][1], "Typing frames must not contain previous chair/feet");
  }
});
