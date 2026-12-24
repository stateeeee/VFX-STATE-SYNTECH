/* the shipped encoder, called exactly as syn-h264.js calls it, under AddressSanitizer + UBSan */
#include "enc.c"
#include <time.h>
static uint64_t R = 88172645463325252ull;
static uint32_t rnd(void) { R ^= R << 13; R ^= R >> 7; R ^= R << 17; return (uint32_t)(R >> 11); }
static uint64_t hash(uint64_t h, const u8 *p, u32 n) { while (n--) h = (h ^ *p++) * 1099511628211ull; return h; }
/* one picture into a padded I420 plane set: kind 0 noise, 1 black/white noise, 2 checkerboard, 3 flat, 4 moving gradient + noise, 5 saturated colour bars moving fast */
static void paint(u8 *d, int st, int rows, int kind, int t) {
  int n = st * rows * 3 / 2;
  if (kind == 0) { for (int i = 0; i < n; i++) d[i] = (u8)rnd(); return; }
  if (kind == 1) { for (int i = 0; i < n; i++) d[i] = rnd() & 1 ? 255 : 0; return; }
  if (kind == 3) { memset(d, t & 1 ? 235 : 16, (size_t)n); return; }
  for (int c = 0; c < 3; c++) {
    int s = c ? st / 2 : st, h = c ? rows / 2 : rows; u8 *p = d + (c == 0 ? 0 : c == 1 ? st * rows : st * rows * 5 / 4);
    for (int y = 0; y < h; y++) for (int x = 0; x < s; x++) p[y * s + x] = kind == 2 ? ((x + y + t) & 1 ? 255 : 0) : kind == 4 ? (u8)((x * 3 + y * 2 + t * 37) + (rnd() & 7)) : (((x + t * 113) / 9 + (y + t * 71) / 7) & 1 ? 255 : 0);
  }
}
/* returns a hash of every byte that came out */
static uint64_t run(int w, int h, int bandsMax, int qp0, int kind, int frames, uint64_t seed) {
  int Wp = (w + 7) / 8 * 8, Hp = (h + 3) / 4 * 4, mbh = (h + 15) >> 4, count = bandsMax < mbh / 4 ? bandsMax : mbh / 4; if (count < 1) count = 1;
  uint64_t H = 1469598103934665603ull;
  for (int i = 0; i < count; i++) {                                 /* one instance per band, as the workers */
    int row0 = (int)((double)i * mbh / count + 0.5), rows = (int)((double)(i + 1) * mbh / count + 0.5) - row0;
    int bandRows = rows * 16 < h - row0 * 16 ? rows * 16 : h - row0 * 16, luma = Wp * bandRows, plane = Wp * Hp;
    u8 *src = init(w, h, row0, rows, Wp, qp0, 51, 30000, 1001); if (!src) abort();
    u32 n = headers(h); H = hash(H, output(), n);
    u8 *pic = malloc((size_t)plane * 3 / 2); R = seed;
    for (int f = 0; f < frames; f++) {
      paint(pic, Wp, Hp, kind, f);
      memcpy(src, pic + row0 * 16 * Wp, (size_t)luma);
      memcpy(src + luma, pic + plane + row0 * 8 * Wp / 2, (size_t)luma / 4);
      memcpy(src + luma * 5 / 4, pic + plane * 5 / 4 + row0 * 8 * Wp / 2, (size_t)luma / 4);
      if (f == 2) setQuantizer(qp0 + 7 > 40 ? 40 : qp0 + 7);
      n = encode(f % 5 == 0, f / 5 + 1); if (!n || n > E.outCap + E.outCap / 2) { printf("bad size %u\n", n); abort(); }
      H = hash(H, output(), n);
    }
    free(pic);
  }
  freeAll(); return H;
}
int main(int argc, char **argv) {
  static const int S[][2] = { {2, 2}, {2, 5000}, {5000, 2}, {16, 16}, {18, 18}, {34, 130}, {130, 34}, {48, 270}, {1920, 14}, {14, 1920}, {640, 362}, {362, 640}, {426, 240}, {1080, 1350}, {1920, 1080}, {1920, 804}, {4096, 2304} };
  static const int Q[] = { 10, 0, 20, 14, 40, 51 };
  int from = argc > 1 ? atoi(argv[1]) : 0, to = argc > 2 ? atoi(argv[2]) : (int)(sizeof S / sizeof *S), nq = argc > 3 ? atoi(argv[3]) : 6, runs = 0, frames = argc > 4 ? atoi(argv[4]) : 7;
  for (int s = from; s < to; s++) for (int q = 0; q < nq; q++) for (int k = 0; k < 6; k++) for (int b = 1; b <= 8; b += 7) {
    if (S[s][1] < 128 && b > 1) continue;
    uint64_t seed = 1 + s * 1000u + q * 100u + k * 10u + b;
    fillWith = 0x00; uint64_t a = run(S[s][0], S[s][1], b, Q[q], k, frames, seed);
    fillWith = 0xa5; uint64_t c = run(S[s][0], S[s][1], b, Q[q], k, frames, seed);
    runs++;
    if (a != c) { printf("DIFFERENT OUTPUT with different start memory: %dx%d qp %d kind %d bands %d\n", S[s][0], S[s][1], Q[q], k, b); return 1; }
  }
  printf("sizes %d..%d: %d cases x2, %d pictures each, no memory error, output independent of the start memory\n", from, to - 1, runs, frames);
  return 0;
}
