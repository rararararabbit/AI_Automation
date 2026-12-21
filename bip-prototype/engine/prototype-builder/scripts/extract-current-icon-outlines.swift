import Foundation
import CoreText
import CoreGraphics

// Read the current template's WOFF2 directly; do not register or install a font.
let args = CommandLine.arguments
guard args.count == 4 else { fatalError("usage: swift extract-current-icon-outlines.swift FONT CODEPOINTS_JSON NEW_JSON") }
let fontURL = URL(fileURLWithPath: args[1])
let data = try Data(contentsOf: fontURL)
guard let provider = CGDataProvider(data: data as CFData), let cgFont = CGFont(provider) else { fatalError("font decode failed") }
let font = CTFontCreateWithGraphicsFont(cgFont, 1000, nil, nil)
let codes = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: args[2]))) as! [Int]
var glyphs: [String: Any] = [:]
for code in Set(codes).sorted() {
    guard code > 0 && code <= 65535 else { fatalError("BMP source glyphs only") }
    var ch = UniChar(code), glyph = CGGlyph()
    guard CTFontGetGlyphsForCharacters(font, &ch, &glyph, 1), glyph != 0 else { fatalError("unmapped source glyph") }
    guard let path = CTFontCreatePathForGlyph(font, glyph, nil) else { fatalError("empty source glyph path") }
    var contours: [[String: Any]] = [], points: [[String: Any]] = [], current = CGPoint.zero
    func finish(_ closed: Bool) {
        if points.count >= 2 {
            if closed, let a = points.first, let b = points.last, points.count > 2,
               a["x"] as! Double == b["x"] as! Double, a["y"] as! Double == b["y"] as! Double {
                if let incoming = b["lower"] { points[0]["lower"] = incoming }
                points.removeLast()
            }
            contours.append(["closed": closed, "points": points])
        }
        points = []
    }
    func add(_ p: CGPoint) { points.append(["x": Double(p.x), "y": Double(p.y)]); current = p }
    func cubic(_ c1: CGPoint, _ c2: CGPoint, _ end: CGPoint) {
        guard !points.isEmpty else { fatalError("curve without start") }
        points[points.count - 1]["higher"] = [Double(c1.x), Double(c1.y)]
        add(end); points[points.count - 1]["lower"] = [Double(c2.x), Double(c2.y)]
    }
    path.applyWithBlock { raw in
        let e = raw.pointee
        switch e.type {
        case .moveToPoint: finish(false); add(e.points[0])
        case .addLineToPoint: add(e.points[0])
        case .addQuadCurveToPoint:
            let q = e.points[0], end = e.points[1]
            cubic(CGPoint(x: current.x + (q.x-current.x)*2/3, y: current.y + (q.y-current.y)*2/3),
                  CGPoint(x: end.x + (q.x-end.x)*2/3, y: end.y + (q.y-end.y)*2/3), end)
        case .addCurveToPoint: cubic(e.points[0], e.points[1], e.points[2])
        case .closeSubpath: finish(true)
        @unknown default: fatalError("unsupported CoreGraphics path element")
        }
    }
    finish(false)
    var advance = CGSize.zero
    CTFontGetAdvancesForGlyphs(font, .horizontal, &glyph, &advance, 1)
    let box = path.boundingBoxOfPath
    glyphs[String(code, radix:16)] = [
      "codepoint": code, "glyphId": Int(glyph), "advance": Double(advance.width),
      "bounds": [Double(box.minX),Double(box.minY),Double(box.width),Double(box.height)],
      "paths": contours
    ]
}
let result: [String: Any] = [
  "schemaVersion": "prototype-builder.current-font-outlines/v1",
  "sourcePath": fontURL.path,
  "fontFamily": CTFontCopyFamilyName(font) as String,
  "postScriptName": CTFontCopyPostScriptName(font) as String,
  "units": 1000, "ascent": Double(CTFontGetAscent(font)), "descent": Double(CTFontGetDescent(font)),
  "leading": Double(CTFontGetLeading(font)),
  "registeredOrInstalled": false, "glyphs": glyphs
]
let output = URL(fileURLWithPath: args[3])
guard !FileManager.default.fileExists(atPath:output.path) else { fatalError("output already exists") }
try JSONSerialization.data(withJSONObject: result, options:[.prettyPrinted,.sortedKeys]).write(to:output, options:.withoutOverwriting)
print("Extracted \(glyphs.count) current-template glyph outlines without installing a font")
