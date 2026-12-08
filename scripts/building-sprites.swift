import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

// Compact crops of the same cast used in the 2D office, for the WebGL view.
struct SpriteBounds: Decodable { let columns: [[[Int]]] }

let root = URL(fileURLWithPath: "assets/characters", isDirectory: true)
func bounds(_ file: String) throws -> [SpriteBounds] {
    try JSONDecoder().decode([SpriteBounds].self, from: Data(contentsOf: root.appendingPathComponent(file)))
}
func image(_ file: String) -> CGImage {
    let url = root.appendingPathComponent(file) as CFURL
    return CGImageSourceCreateImageAtIndex(CGImageSourceCreateWithURL(url, nil)!, 0, nil)!
}

let standing = try bounds("standing-bounds.json")
let working = try bounds("working-bounds.json")
let standingImages = (0..<standing.count).map { image($0 == 0 ? "office-cast-atlas.png" : "office-cast-\($0).png") }
let workingImages = (0..<working.count).map { image("office-working-\($0).png") }
let columns = 12, cellWidth = 56, cellHeight = 72, frameCount = 9
let rows = (standing.count * 8 * frameCount + columns - 1) / columns
let atlasWidth = columns * cellWidth, atlasHeight = rows * cellHeight
let context = CGContext(
    data: nil, width: atlasWidth, height: atlasHeight, bitsPerComponent: 8, bytesPerRow: 0,
    space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
)!
context.interpolationQuality = .medium

func draw(_ sheet: CGImage, _ crop: [Int], _ scale: Double, _ index: Int) {
    let sprite = sheet.cropping(to: CGRect(x: crop[0], y: crop[1], width: crop[2], height: crop[3]))!
    let width = Int((Double(crop[2]) * scale).rounded()), height = Int((Double(crop[3]) * scale).rounded())
    let x = (index % columns) * cellWidth + (cellWidth - width) / 2
    let y = atlasHeight - (index / columns + 1) * cellHeight + 4
    context.draw(sprite, in: CGRect(x: x, y: y, width: width, height: height))
}

for sheet in standing.indices {
    for column in standing[sheet].columns.indices {
        let base = (sheet * 8 + column) * frameCount
        let pose = standing[sheet].columns[column][0]
        draw(standingImages[sheet], pose, min(48.0 / Double(pose[2]), 66.0 / Double(pose[3])), base)
        // The left-facing pair for cast sheet 1 is on its own atlas.
        for facing in 0..<4 { // front, back, right, left
            let source = sheet == 1 && facing == 3 ? 6 : sheet
            let row = source == 6 ? 0 : facing * 2
            let pair = working[source].columns[column][row...row + 1]
            let scale = min(46.0 / Double(pair.map { $0[2] }.max()!), 53.0 / Double(pair.map { $0[3] }.max()!))
            for (frame, crop) in pair.enumerated() {
                draw(workingImages[source], crop, scale, base + 1 + facing * 2 + frame)
            }
        }
    }
}
let destination = CGImageDestinationCreateWithURL(
    root.appendingPathComponent("office-building-cast.png") as CFURL,
    UTType.png.identifier as CFString, 1, nil
)!
CGImageDestinationAddImage(destination, context.makeImage()!, nil)
guard CGImageDestinationFinalize(destination) else { fatalError("Could not write office-building-cast.png") }
