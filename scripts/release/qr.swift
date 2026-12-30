import CoreImage; import Foundation
let i=CIImage(contentsOf:URL(fileURLWithPath:CommandLine.arguments[1]))!
for f in CIDetector(ofType:CIDetectorTypeQRCode,context:nil,options:[CIDetectorAccuracy:CIDetectorAccuracyHigh])!.features(in:i){print("QR:",(f as! CIQRCodeFeature).messageString ?? "")}
