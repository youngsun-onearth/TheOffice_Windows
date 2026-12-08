import AppKit
let output = CommandLine.arguments[1]
let image = NSImage(size: NSSize(width: 1024, height: 1024))
image.lockFocus()
func color(_ hex: UInt32) -> NSColor { NSColor(srgbRed: CGFloat((hex >> 16) & 255)/255, green: CGFloat((hex >> 8) & 255)/255, blue: CGFloat(hex & 255)/255, alpha: 1) }
color(0xE8E7DD).setFill()
NSBezierPath(roundedRect: NSRect(x: 52, y: 52, width: 920, height: 920), xRadius: 195, yRadius: 195).fill()
color(0xBAC4C5).setFill()
NSBezierPath(roundedRect: NSRect(x: 93, y: 73, width: 838, height: 828), xRadius: 156, yRadius: 156).fill()
color(0xF3F0E3).setFill()
NSBezierPath(roundedRect: NSRect(x: 93, y: 110, width: 838, height: 818), xRadius: 156, yRadius: 156).fill()
let palette: [UInt32] = [0xC5B47D,0x778FA0,0x4B6374,0x778FA0,0xE2D6A9,0x778FA0,0x4B6374,0x778FA0,0xC5B47D]
for row in 0..<3 { for col in 0..<3 {
  let rect = NSRect(x: 246 + col*186, y: 259 + (2-row)*186, width: 166, height: 166)
  color(palette[row*3+col]).setFill(); rect.fill()
} }
image.unlockFocus()
let bitmap = NSBitmapImageRep(data: image.tiffRepresentation!)!
try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: output))
