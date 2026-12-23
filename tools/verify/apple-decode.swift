// Decodes the video of an MP4 with Apple's own decoder (VideoToolbox: what QuickTime, Final Cut and Premiere use on a Mac) and writes
// its pictures as raw I420, untouched. AVAssetReader only hands over the compressed pictures: asked for 420v ones it also resamples
// the colour, in x264's files as in ours (measured on macOS 15 and 26). Used by: node tools/verify/verify-h264.cjs --apple
//   swiftc -O apple-decode.swift -o apple-decode && ./apple-decode in.mp4 out.yuv      prints "frames width height"
import AVFoundation
import VideoToolbox

func fail(_ message: String) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(1)
}

let args = CommandLine.arguments
guard args.count == 3 else { fail("usage: apple-decode in.mp4 out.yuv") }
let asset = AVURLAsset(url: URL(fileURLWithPath: args[1]))
guard asset.isPlayable, let track = asset.tracks(withMediaType: .video).first,
  let format = (track.formatDescriptions as! [CMFormatDescription]).first else { fail("QuickTime cannot play this file") }
guard let reader = try? AVAssetReader(asset: asset) else { fail("AVAssetReader refused the file") }
let output = AVAssetReaderTrackOutput(track: track, outputSettings: nil)
reader.add(output)
guard reader.startReading() else { fail("cannot start: \(String(describing: reader.error))") }
guard FileManager.default.createFile(atPath: args[2], contents: nil), let file = FileHandle(forWritingAtPath: args[2]) else {
  fail("cannot write \(args[2])")
}

var frames = 0, width = 0, height = 0
func write(_ picture: CVPixelBuffer) {
  guard CVPixelBufferLockBaseAddress(picture, .readOnly) == kCVReturnSuccess else { fail("picture \(frames) cannot be read") }
  let planes = CVPixelBufferGetPlaneCount(picture), kind = CVPixelBufferGetPixelFormatType(picture)
  guard kind == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange || kind == kCVPixelFormatType_420YpCbCr8Planar else { fail("unexpected pixel format \(kind)") }
  width = CVPixelBufferGetWidth(picture)
  height = CVPixelBufferGetHeight(picture)
  var bytes = [UInt8](repeating: 0, count: width * height * 3 / 2), at = 0
  func copy(plane: Int, w: Int, h: Int, from first: Int, every step: Int) {
    let base = CVPixelBufferGetBaseAddressOfPlane(picture, plane)!.assumingMemoryBound(to: UInt8.self)
    let stride = CVPixelBufferGetBytesPerRowOfPlane(picture, plane)
    for y in 0..<h { for x in 0..<w { bytes[at] = base[y * stride + x * step + first]; at += 1 } }
  }
  copy(plane: 0, w: width, h: height, from: 0, every: 1)
  for c in 0..<2 { copy(plane: planes == 3 ? c + 1 : 1, w: width / 2, h: height / 2, from: planes == 3 ? 0 : c, every: planes == 3 ? 1 : 2) }
  CVPixelBufferUnlockBaseAddress(picture, .readOnly)
  file.write(Data(bytes))
  frames += 1
}

var session: VTDecompressionSession?
let made = VTDecompressionSessionCreate(allocator: nil, formatDescription: format, decoderSpecification: nil, imageBufferAttributes: nil,
  outputCallback: nil, decompressionSessionOut: &session)
guard made == noErr, let decoder = session else { fail("Apple's decoder refused the stream: \(made)") }
while let sample = output.copyNextSampleBuffer() {
  guard CMSampleBufferGetDataBuffer(sample) != nil else { continue }
  let sent = VTDecompressionSessionDecodeFrame(decoder, sampleBuffer: sample, flags: [], infoFlagsOut: nil) { status, _, image, _, _ in
    guard status == noErr, let picture = image else { fail("picture \(frames) not decoded: \(status)") }
    write(picture)
  }
  guard sent == noErr else { fail("picture \(frames) refused: \(sent)") }
}
VTDecompressionSessionWaitForAsynchronousFrames(decoder)
if reader.status != .completed { fail("stopped after \(frames) pictures: \(String(describing: reader.error))") }
print(frames, width, height)
