// Optional macOS-only image labelling. The parent supplies resampled previews only.
// Each prediction is a tentative image label, never a measured 3D object.
import Foundation
import Vision

guard let data = try? JSONDecoder().decode([Data].self, from: FileHandle.standardInput.readDataToEndOfFile()) else {
    exit(2)
}
let textMode = CommandLine.arguments.last == "text"
let output: [[Any]] = try data.map { image in
    try autoreleasepool {
        let handler = VNImageRequestHandler(data: image, options: [:])
        if textMode {
            let ocr = VNRecognizeTextRequest()
            ocr.usesLanguageCorrection = false
            ocr.recognitionLevel = .accurate
            try handler.perform([ocr])
            return (ocr.results ?? []).compactMap { observation -> [String: Any]? in
                guard let best = observation.topCandidates(1).first,
                      best.string.range(of: #"^\s*\d{1,5}([.,]\d{1,3})?\s*(mm|cm|m)?\s*$"#, options:.regularExpression) != nil else { return nil }
                let rect = observation.boundingBox
                return ["value":best.string,"score":best.confidence,"centre":[rect.midX,1-rect.midY]]
            }
        }
        let classify = VNClassifyImageRequest()
        try handler.perform([classify])
        return (classify.results ?? []).filter { $0.confidence > 0.06 }.prefix(16).map { observation -> [String:Any] in
            ["label":observation.identifier,"score":observation.confidence]
        }
    }
}
FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject:output))
