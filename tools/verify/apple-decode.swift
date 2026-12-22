// Decodes the video of an MP4 with Apple's own decoder (AVFoundation / VideoToolbox: what QuickTime, Final Cut and Premiere use on a
// Mac) and writes its pictures as raw I420, untouched. Used by: node tools/verify/verify-h264.cjs --apple
//   swiftc -O apple-decode.swift -o apple-decode && ./apple-decode in.mp4 out.yuv      prints "frames width height"
import AVFoundation

func fail(_ message: String) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(1)
}

let args = CommandLine.arguments
guard args.count == 3 else { fail("usage: apple-decode in.mp4 out.yuv") }
let asset = AVURLAsset(url: URL(fileURLWithPath: args[1]))
guard asset.isPlayable, let track = asset.tracks(withMediaType: .video).first else { fail("QuickTime cannot play this file") }
guard let reader = try? AVAssetReader(asset: asset) else { fail("AVAssetReader refused the file") }
let output = AVAssetReaderTrackOutput(track: track, outputSettings:
  [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
reader.add(output)
guard reader.startReading() else { fail("cannot start: \(String(describing: reader.error))") }
guard FileManager.default.createFile(atPath: args[2], contents: nil), let file = FileHandle(forWritingAtPath: args[2]) else {
  fail("cannot write \(args[2])")
}

var frames = 0, width = 0, height = 0
while let sample = output.copyNextSampleBuffer() {
  guard let picture = CMSampleBufferGetImageBuffer(sample) else { continue }
  CVPixelBufferLockBaseAddress(picture, .readOnly)
  width = CVPixelBufferGetWidth(picture)
  height = CVPixelBufferGetHeight(picture)
  let luma = CVPixelBufferGetBaseAddressOfPlane(picture, 0)!.assumingMemoryBound(to: UInt8.self)
  let chroma = CVPixelBufferGetBaseAddressOfPlane(picture, 1)!.assumingMemoryBound(to: UInt8.self)
  let lumaStride = CVPixelBufferGetBytesPerRowOfPlane(picture, 0), chromaStride = CVPixelBufferGetBytesPerRowOfPlane(picture, 1)
  var bytes = [UInt8](repeating: 0, count: width * height * 3 / 2), at = 0
  for y in 0..<height { for x in 0..<width { bytes[at] = luma[y * lumaStride + x]; at += 1 } }
  for plane in 0..<2 {
    for y in 0..<(height / 2) { for x in 0..<(width / 2) { bytes[at] = chroma[y * chromaStride + 2 * x + plane]; at += 1 } }
  }
  CVPixelBufferUnlockBaseAddress(picture, .readOnly)
  file.write(Data(bytes))
  frames += 1
}
if reader.status != .completed { fail("stopped after \(frames) pictures: \(String(describing: reader.error))") }
print(frames, width, height)
