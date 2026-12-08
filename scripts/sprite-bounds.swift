import AppKit
import Foundation
struct Component { var x:Int; var y:Int; var right:Int; var bottom:Int; var pixels:Int }
func inspect(_ path:String, rows:Int) throws -> [String:Any] {
 let image = NSBitmapImageRep(data:try Data(contentsOf:URL(fileURLWithPath:path)))!
 let w=image.pixelsWide, h=image.pixelsHigh
 var columns=[[[Int]]]()
 for col in 0..<8 {
  let lo=col*w/8, hi=(col+1)*w/8, cw=hi-lo
  var alpha=[Bool](repeating:false,count:cw*h)
  for y in 0..<h { for x in 0..<cw { alpha[y*cw+x]=(image.colorAt(x:lo+x,y:y)?.alphaComponent ?? 0)>0.25 } }
  var components=[Component]()
  for seed in 0..<alpha.count where alpha[seed] {
   alpha[seed]=false
   var queue=[seed], cursor=0
   var c=Component(x:hi,y:h,right:lo,bottom:0,pixels:0)
   while cursor<queue.count {
    let p=queue[cursor]; cursor+=1
    let x=p%cw, y=p/cw
    c.x=min(c.x,lo+x);c.y=min(c.y,y);c.right=max(c.right,lo+x+1);c.bottom=max(c.bottom,y+1);c.pixels+=1
    for dy in -1...1 { for dx in -1...1 where dx != 0 || dy != 0 {
     let nx=x+dx, ny=y+dy
     if nx>=0 && nx<cw && ny>=0 && ny<h && alpha[ny*cw+nx] { alpha[ny*cw+nx]=false;queue.append(ny*cw+nx) }
    } }
   }
   if c.pixels>100 { components.append(c) }
  }
  let chosen=Array(components.sorted{$0.pixels>$1.pixels}.prefix(rows)).sorted{$0.y<$1.y}
  guard chosen.count==rows else { fatalError("\(path) column \(col): expected \(rows), found \(chosen.count) components") }
  for c in chosen { guard c.bottom-c.y < h/rows*2 else { fatalError("Merged sprites: \(path) \(col) \(c)") } }
  print("\(path) col\(col): \(chosen.map{[$0.y,$0.bottom,$0.pixels]})")
  columns.append(chosen.map{[$0.x,$0.y,$0.right-$0.x,$0.bottom-$0.y]})
 }
 return ["width":w,"height":h,"columns":columns]
}
let standing = try (0..<6).map { try inspect("assets/characters/" + ($0==0 ? "office-cast-atlas.png" : "office-cast-\($0).png"),rows:4) }
let working = try (0..<7).map { try inspect("assets/characters/office-working-\($0).png",rows:$0==6 ? 2 : $0==1 ? 7 : 8) }
for (name,data) in [("standing-bounds",standing),("working-bounds",working)] {
 try JSONSerialization.data(withJSONObject:data,options:[.prettyPrinted,.sortedKeys]).write(to:URL(fileURLWithPath:"assets/characters/\(name).json"))
}
