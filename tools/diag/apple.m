// Temporary: how do Apple's frameworks hand over the pictures of an H.264 MP4?   apple in.mp4 out.yuv mode
//   reader-420v / reader-y420 = AVAssetReader asked for that format;  vt-native / vt-420v / vt-sw = VideoToolbox itself
#import <AVFoundation/AVFoundation.h>
#import <VideoToolbox/VideoToolbox.h>

static FILE *out;
static int frames = 0, W = 0, H = 0;
static OSType fmt = 0;

static void put(CVPixelBufferRef p) {
  if (!frames) {
    NSDictionary *a = CFBridgingRelease(CVBufferCopyAttachments(p, kCVAttachmentMode_ShouldPropagate));
    for (NSString *k in a) if ([k rangeOfString:@"Chroma"].length) printf("[%s=%s] ", k.UTF8String, [[a[k] description] UTF8String]);
  }
  if (CVPixelBufferLockBaseAddress(p, kCVPixelBufferLock_ReadOnly)) { printf("[cannot read the picture] "); return; }
  W = (int)CVPixelBufferGetWidth(p); H = (int)CVPixelBufferGetHeight(p); fmt = CVPixelBufferGetPixelFormatType(p);
  int planes = (int)CVPixelBufferGetPlaneCount(p);
  uint8_t *y = (uint8_t *)CVPixelBufferGetBaseAddressOfPlane(p, 0);
  size_t ys = CVPixelBufferGetBytesPerRowOfPlane(p, 0);
  for (int r = 0; r < H; r++) fwrite(y + r * ys, 1, (size_t)W, out);
  if (planes == 2) {
    uint8_t *c = (uint8_t *)CVPixelBufferGetBaseAddressOfPlane(p, 1);
    size_t cs = CVPixelBufferGetBytesPerRowOfPlane(p, 1);
    for (int k = 0; k < 2; k++) for (int r = 0; r < H / 2; r++) for (int x = 0; x < W / 2; x++) fputc(c[r * cs + 2 * x + k], out);
  } else if (planes == 3) {
    for (int k = 1; k < 3; k++) {
      uint8_t *c = (uint8_t *)CVPixelBufferGetBaseAddressOfPlane(p, (size_t)k);
      size_t cs = CVPixelBufferGetBytesPerRowOfPlane(p, (size_t)k);
      for (int r = 0; r < H / 2; r++) fwrite(c + r * cs, 1, (size_t)(W / 2), out);
    }
  }
  CVPixelBufferUnlockBaseAddress(p, kCVPixelBufferLock_ReadOnly);
  frames++;
}

static void decoded(void *ref, void *src, OSStatus st, VTDecodeInfoFlags fl, CVImageBufferRef img, CMTime pts, CMTime dur) {
  if (st || !img) { printf("[picture error %d] ", (int)st); return; }
  put(img);
}

int main(int argc, const char **argv) {
  @autoreleasepool {
    setvbuf(stdout, NULL, _IONBF, 0);
    NSString *mode = @(argv[3]);
    AVURLAsset *a = [AVURLAsset URLAssetWithURL:[NSURL fileURLWithPath:@(argv[1])] options:nil];
    AVAssetTrack *t = [[a tracksWithMediaType:AVMediaTypeVideo] firstObject];
    if (!t) { printf("no video track\n"); return 1; }
    CMFormatDescriptionRef fd = (CMFormatDescriptionRef)CFBridgingRetain(t.formatDescriptions.firstObject);
    NSDictionary *ext = (__bridge NSDictionary *)CMFormatDescriptionGetExtensions(fd);
    for (NSString *k in ext) if ([k rangeOfString:@"Chroma"].length) printf("{file %s=%s} ", k.UTF8String, [[ext[k] description] UTF8String]);
    out = fopen(argv[2], "wb");
    NSError *e = nil;
    AVAssetReader *r = [AVAssetReader assetReaderWithAsset:a error:&e];
    BOOL vt = [mode hasPrefix:@"vt"];
    NSNumber *biplanar = @(kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange), *planar = @(kCVPixelFormatType_420YpCbCr8Planar);
    NSDictionary *want = @{ (id)kCVPixelBufferPixelFormatTypeKey: [mode hasSuffix:@"y420"] ? planar : biplanar };
    AVAssetReaderTrackOutput *o = [AVAssetReaderTrackOutput assetReaderTrackOutputWithTrack:t outputSettings:(vt ? nil : want)];
    [r addOutput:o];
    if (![r startReading]) { printf("cannot start: %s\n", r.error.description.UTF8String); return 1; }
    VTDecompressionSessionRef s = NULL;
    if (vt) {
      VTDecompressionOutputCallbackRecord rec = { decoded, NULL };
      NSDictionary *spec = [mode isEqualToString:@"vt-sw"] ? @{ (id)kVTVideoDecoderSpecification_EnableHardwareAcceleratedVideoDecoder: @NO } : nil;
      OSStatus st = VTDecompressionSessionCreate(NULL, fd, (__bridge CFDictionaryRef)spec,
        (__bridge CFDictionaryRef)([mode isEqualToString:@"vt-420v"] ? want : nil), &rec, &s);
      if (st) { printf("no decoder: %d\n", (int)st); return 1; }
    }
    CMSampleBufferRef b;
    while ((b = [o copyNextSampleBuffer])) {
      if (vt) {
        if (CMSampleBufferGetDataBuffer(b)) { OSStatus st = VTDecompressionSessionDecodeFrame(s, b, 0, NULL, NULL); if (st) printf("[decode error %d] ", (int)st); }
      } else {
        CVImageBufferRef p = CMSampleBufferGetImageBuffer(b);
        if (p) put(p);
      }
      CFRelease(b);
    }
    if (vt) {
      VTDecompressionSessionFinishDelayedFrames(s);
      VTDecompressionSessionWaitForAsynchronousFrames(s);
      CFTypeRef hw = NULL;
      VTSessionCopyProperty(s, kVTDecompressionPropertyKey_UsingHardwareAcceleratedVideoDecoder, NULL, &hw);
      printf("[hardware=%s] ", hw ? (hw == kCFBooleanTrue ? "yes" : "no") : "?");
    }
    fclose(out);
    printf("%c%c%c%c %d %d %d\n", (char)(fmt >> 24), (char)(fmt >> 16), (char)(fmt >> 8), (char)fmt, frames, W, H);
  }
  return 0;
}
