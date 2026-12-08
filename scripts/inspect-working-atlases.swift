// Compatibility entry point: use component bounds for both standing and working sprites.
import Foundation
let process = Process()
process.executableURL = URL(fileURLWithPath: "/usr/bin/swift")
process.arguments = ["scripts/sprite-bounds.swift"]
try process.run()
process.waitUntilExit()
exit(process.terminationStatus)
