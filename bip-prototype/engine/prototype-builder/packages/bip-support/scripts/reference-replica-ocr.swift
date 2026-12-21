import Foundation
import Vision
import ImageIO

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(1)
}

let png = FileHandle.standardInput.readDataToEndOfFile()
guard let source = CGImageSourceCreateWithData(png as CFData, nil),
      let original = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
    fail("Invalid PNG image")
}
var image = original
let crop = CommandLine.arguments.dropFirst().compactMap(Int.init)
if !crop.isEmpty {
    guard crop.count == 4, crop[2] > 0, crop[3] > 0, crop[2] <= 1000, crop[3] <= 200,
          let part = original.cropping(to: CGRect(x: crop[0], y: crop[1], width: crop[2], height: crop[3])),
          let ctx = CGContext(data: nil, width: part.width * 3, height: part.height * 3, bitsPerComponent: 8,
                              bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { fail("Invalid text crop") }
    ctx.interpolationQuality = .high
    ctx.draw(part, in: CGRect(x: 0, y: 0, width: ctx.width, height: ctx.height))
    guard let enlarged = ctx.makeImage() else { fail("Cannot enlarge text crop") }
    image = enlarged
}
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["zh-Hans", "en-US"]
request.usesLanguageCorrection = false
do {
    try VNImageRequestHandler(cgImage: image).perform([request])
    let runs = (request.results ?? []).compactMap { observation -> [String: Any]? in
        guard let candidate = observation.topCandidates(1).first else { return nil }
        let box = observation.boundingBox
        return ["text": candidate.string, "confidence": candidate.confidence,
                "x": Int((box.minX * CGFloat(image.width)).rounded()),
                "y": Int(((1 - box.maxY) * CGFloat(image.height)).rounded()),
                "width": Int((box.width * CGFloat(image.width)).rounded()),
                "height": Int((box.height * CGFloat(image.height)).rounded())]
    }
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: runs))
} catch { fail(error.localizedDescription) }
