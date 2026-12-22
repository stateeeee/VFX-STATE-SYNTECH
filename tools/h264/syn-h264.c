/*
 * SYN-H264 — the export's own H.264 encoder (docs/workflow/15-EXPORT-LOSSLESS.md).
 *
 * Why it exists: the browser's encoder decides the quality by itself and stops
 * at ~38-43 dB whatever bitrate is asked for. This one works the other way
 * round: the QUANTIZER is fixed (= the quality is fixed) and the size follows,
 * like ProRes / XAVC. Same result on every computer.
 *
 *   · H.264 High profile, 8 bit 4:2:0, CAVLC, no deblocking (it would do
 *     nothing at these quantizers). Key frames: Intra 4x4 (9 modes) / 16x16 /
 *     I_PCM. Between them P frames: one 16x16 motion vector (quarter pixel) per
 *     macroblock, skip, or any intra type.
 *   · One instance encodes one BAND (a run of macroblock rows = one slice) of
 *     every picture, using only its own band of the previous picture: bands need
 *     nothing from each other, so each runs in its own Web Worker.
 *   · No external code: written for this project from the ITU-T H.264 spec.
 *   · Freestanding C → WebAssembly SIMD (tools/h264/build.sh).
 *
 * Checked bit-exact against ffmpeg's decoder by tools/verify/verify-h264.cjs.
 */
#include <stdint.h>
#include <wasm_simd128.h>

typedef uint8_t u8; typedef int8_t i8; typedef uint16_t u16; typedef int16_t i16; typedef uint32_t u32; typedef int32_t i32; typedef uint64_t u64;
#define EXPORT(n) __attribute__((export_name(#n)))
#define INL static inline __attribute__((always_inline))
extern u8 __heap_base;

/* ───────────────────────── tables (ITU-T H.264, clauses 8.5 and 9.2) ───────────────────────── */
static const u16 MF[6][3] = { {13107, 5243, 8066}, {11916, 4660, 7490}, {10082, 4194, 6554}, {9362, 3647, 5825}, {8192, 3355, 5243}, {7282, 2893, 4559} };
static const u8 DQ[6][3] = { {10, 16, 13}, {11, 18, 14}, {13, 20, 16}, {14, 23, 18}, {16, 25, 20}, {18, 29, 23} };
static const u8 CHROMA_QP[22] = { 29, 30, 31, 32, 32, 33, 34, 34, 35, 35, 36, 36, 37, 37, 37, 38, 38, 38, 39, 39, 39, 39 };   /* for QP 30..51 */
/* coeff_token [table][total*4 + trailing ones] (Table 9-5) */
static const u8 CT_LEN[4][68] = {
  { 1,0,0,0, 6,2,0,0, 8,6,3,0, 9,8,7,5, 10,9,8,6, 11,10,9,7, 13,11,10,8, 13,13,11,9, 13,13,13,10, 14,14,13,11, 14,14,14,13, 15,15,14,14, 15,15,15,14, 16,15,15,15, 16,16,16,15, 16,16,16,16, 16,16,16,16 },
  { 2,0,0,0, 6,2,0,0, 6,5,3,0, 7,6,6,4, 8,6,6,4, 8,7,7,5, 9,8,8,6, 11,9,9,6, 11,11,11,7, 12,11,11,9, 12,12,12,11, 12,12,12,11, 13,13,13,12, 13,13,13,13, 13,14,13,13, 14,14,14,13, 14,14,14,14 },
  { 4,0,0,0, 6,4,0,0, 6,5,4,0, 6,5,5,4, 7,5,5,4, 7,5,5,4, 7,6,6,4, 7,6,6,4, 8,7,7,5, 8,8,7,6, 9,8,8,7, 9,9,8,8, 9,9,9,8, 10,9,9,9, 10,10,10,10, 10,10,10,10, 10,10,10,10 },
  { 6,0,0,0, 6,6,0,0, 6,6,6,0, 6,6,6,6, 6,6,6,6, 6,6,6,6, 6,6,6,6, 6,6,6,6, 6,6,6,6, 6,6,6,6, 6,6,6,6, 6,6,6,6, 6,6,6,6, 6,6,6,6, 6,6,6,6, 6,6,6,6, 6,6,6,6 } };
static const u8 CT_BITS[4][68] = {
  { 1,0,0,0, 5,1,0,0, 7,4,1,0, 7,6,5,3, 7,6,5,3, 7,6,5,4, 15,6,5,4, 11,14,5,4, 8,10,13,4, 15,14,9,4, 11,10,13,12, 15,14,9,12, 11,10,13,8, 15,1,9,12, 11,14,13,8, 7,10,9,12, 4,6,5,8 },
  { 3,0,0,0, 11,2,0,0, 7,7,3,0, 7,10,9,5, 7,6,5,4, 4,6,5,6, 7,6,5,8, 15,6,5,4, 11,14,13,4, 15,10,9,4, 11,14,13,12, 8,10,9,8, 15,14,13,12, 11,10,9,12, 7,11,6,8, 9,8,10,1, 7,6,5,4 },
  { 15,0,0,0, 15,14,0,0, 11,15,13,0, 8,12,14,12, 15,10,11,11, 11,8,9,10, 9,14,13,9, 8,10,9,8, 15,14,13,13, 11,14,10,12, 15,10,13,12, 11,14,9,12, 8,10,13,8, 13,7,9,12, 9,12,11,10, 5,8,7,6, 1,4,3,2 },
  { 3,0,0,0, 0,1,0,0, 4,5,6,0, 8,9,10,11, 12,13,14,15, 16,17,18,19, 20,21,22,23, 24,25,26,27, 28,29,30,31, 32,33,34,35, 36,37,38,39, 40,41,42,43, 44,45,46,47, 48,49,50,51, 52,53,54,55, 56,57,58,59, 60,61,62,63 } };
static const u8 CTC_LEN[20] = { 2,0,0,0, 6,1,0,0, 6,6,3,0, 6,7,7,6, 6,8,8,7 }, CTC_BITS[20] = { 1,0,0,0, 7,1,0,0, 4,6,1,0, 3,3,2,5, 2,3,2,0 };   /* chroma DC */
/* total_zeros [total-1][zeros] (Tables 9-7, 9-8, 9-9) */
static const u8 TZ_LEN[15][16] = { {1,3,3,4,4,5,5,6,6,7,7,8,8,9,9,9}, {3,3,3,3,3,4,4,4,4,5,5,6,6,6,6}, {4,3,3,3,4,4,3,3,4,5,5,6,5,6}, {5,3,4,4,3,3,3,4,3,4,5,5,5}, {4,4,4,3,3,3,3,3,4,5,4,5}, {6,5,3,3,3,3,3,3,4,3,6}, {6,5,3,3,3,2,3,4,3,6}, {6,4,5,3,2,2,3,3,6}, {6,6,4,2,2,3,2,5}, {5,5,3,2,2,2,4}, {4,4,3,3,1,3}, {4,4,2,1,3}, {3,3,1,2}, {2,2,1}, {1,1} };
static const u8 TZ_BITS[15][16] = { {1,3,2,3,2,3,2,3,2,3,2,3,2,3,2,1}, {7,6,5,4,3,5,4,3,2,3,2,3,2,1,0}, {5,7,6,5,4,3,4,3,2,3,2,1,1,0}, {3,7,5,4,6,5,4,3,3,2,2,1,0}, {5,4,3,7,6,5,4,3,2,1,1,0}, {1,1,7,6,5,4,3,2,1,1,0}, {1,1,5,4,3,3,2,1,1,0}, {1,1,1,3,3,2,2,1,0}, {1,0,1,3,2,1,1,1}, {1,0,1,3,2,1,1}, {0,1,1,2,1,3}, {0,1,1,1,1}, {0,1,1,1}, {0,1,1}, {0,1} };
static const u8 TZC_LEN[3][4] = { {1,2,3,3}, {1,2,2,0}, {1,1,0,0} }, TZC_BITS[3][4] = { {1,1,1,0}, {1,1,0,0}, {1,0,0,0} };
/* run_before [min(zerosLeft,7)-1][run] (Table 9-10) */
static const u8 RB_LEN[7][15] = { {1,1}, {1,2,2}, {2,2,2,2}, {2,2,2,3,3}, {2,2,3,3,3,3}, {2,3,3,3,3,3,3}, {3,3,3,3,3,3,3,4,5,6,7,8,9,10,11} };
static const u8 RB_BITS[7][15] = { {1,0}, {1,1,0}, {3,2,1,0}, {3,2,1,1,0}, {3,2,3,2,1,0}, {3,0,1,3,2,5,4}, {7,6,5,4,3,2,1,1,1,1,1,1,1,1,1} };
static const u8 BLKX[16] = { 0,1,0,1, 2,3,2,3, 0,1,0,1, 2,3,2,3 }, BLKY[16] = { 0,0,1,1, 0,0,1,1, 2,2,3,3, 2,2,3,3 };   /* 4x4 block order */
/* top-right 4 pixels: 1 = inside this MB and already decoded, 0 = not available, 2 = MB above, 3 = MB above-right */
static const u8 TRAVAIL[16] = { 2,2,1,0, 2,3,1,0, 1,1,1,0, 1,0,1,0 };

/* ───────────────────────── state ───────────────────────── */
#define PADX 48                  /* the reference picture continues past its border by this much */
#define PADY 32
typedef struct { i16 x, y; } MV;
static struct {
  int w, h, mbw, mbh, mbRows, row0, qp, qpc, qp0, ys, cs, level, fnum, fden, frameNum;   /* h, mbh = this band; mbRows = whole picture; qp0 = the headers' quantizer */
  int ss, sh;                    /* the input: bytes per luma row, luma rows before the chroma planes */
  u8 *src[3], *rec[3], *ref[3], *out, *rbsp;
  u8 *nzT[3], nzL[3][4];         /* coefficients per 4x4 block: row above, column left (Y, U, V); 255 = missing */
  i8 *mdT, mdL[4];               /* intra 4x4 modes: row above, column left; -1 = missing */
  MV *mvT, mvL, mvTL, *mvP;      /* motion vectors: row above, left, above-left; the previous picture's */
  i8 *rfT, rfL, rfTL;            /* 0 inter, -1 intra, -2 missing */
  u32 outCap, skip;              /* skip = macroblocks skipped since the last coded one */
} E;
static u32 heapTop;

#define copyBytes(d, s, n) __builtin_memcpy(d, s, n)      /* memory.copy / memory.fill: no libc */
#define fillBytes(d, c, n) __builtin_memset(d, c, n)

static u8 *alloc(u32 n) {
  u32 p = (heapTop + 63) & ~63u; heapTop = p + n + 64;
  u32 need = (heapTop + 65535) >> 16, have = __builtin_wasm_memory_size(0);
  if (need > have && __builtin_wasm_memory_grow(0, need - have) == (unsigned long)-1) return 0;
  return (u8 *)p;
}

/* ───────────────────────── bit writer ───────────────────────── */
typedef struct { u8 *p; u64 acc; int n; } BW;
INL void put(BW *b, u32 v, int len) {          /* len 0..32 */
  b->acc = (b->acc << len) | v; b->n += len;
  if (b->n >= 32) { b->n -= 32; u32 x = (u32)(b->acc >> b->n); *(u32 *)b->p = __builtin_bswap32(x); b->p += 4; }
}
static void ue(BW *b, u32 v) { v++; int l = 31 - __builtin_clz(v); put(b, 0, l); put(b, v, l + 1); }
static void se(BW *b, i32 v) { ue(b, v > 0 ? 2 * v - 1 : -2 * v); }
static void align(BW *b, int bit) { while (b->n & 7) put(b, bit, 1); }
static u8 *finish(BW *b) { put(b, 1, 1); align(b, 0); while (b->n > 0) { b->n -= 8; *b->p++ = (u8)(b->acc >> b->n); } return b->p; }
INL u32 bitsAt(const BW *b, const u8 *base) { return (u32)(b->p - base) * 8 + b->n; }

/* RBSP → NAL payload: insert 03 after 00 00 when the next byte is 0..3 */
static u8 *escape(u8 *d, const u8 *s, const u8 *e) {
  int z = 0;
  while (s < e) {
    if (z == 0) {                                /* fast path: 16 bytes with no zero byte */
      while (s + 16 <= e) { v128_t v = wasm_v128_load(s); if (!wasm_i8x16_all_true(v)) break; wasm_v128_store(d, v); s += 16; d += 16; }
      if (s >= e) break;
    }
    u8 c = *s++;
    if (z >= 2 && c <= 3) { *d++ = 3; z = 0; }
    *d++ = c; z = c ? 0 : z + 1;
  }
  return d;
}

/* ───────────────────────── CAVLC (clause 9.2) ───────────────────────── */
/* c = coefficients in scan order, mask = which are non zero, maxn = 16 / 15 / 4; tab = coeff_token table, 4 = chroma DC */
static int residual(BW *b, const i16 *c, u32 mask, int maxn, int tab) {
  int total = __builtin_popcount(mask);
  if (!total) { if (tab == 4) put(b, 1, 2); else put(b, CT_BITS[tab][0], CT_LEN[tab][0]); return 0; }
  i32 lev[16]; u8 pos[16]; int n = 0;
  for (u32 m = mask; m;) { int i = 31 - __builtin_clz(m); m ^= 1u << i; lev[n] = c[i]; pos[n++] = (u8)i; }   /* high → low frequency */
  int t1 = 0; u32 signs = 0;
  while (t1 < 3 && t1 < total && (u32)(lev[t1] + 1) <= 2) { signs = signs << 1 | (lev[t1] < 0); t1++; }
  int k = total * 4 + t1;
  if (tab == 4) put(b, CTC_BITS[k], CTC_LEN[k]); else put(b, CT_BITS[tab][k], CT_LEN[tab][k]);
  if (t1) put(b, signs, t1);
  int sl = total > 10 && t1 < 3;
  for (int i = t1; i < total; i++) {
    i32 v = lev[i], a = v < 0 ? -v : v; u32 code = (u32)(2 * a - 2 + (v < 0));
    if (i == t1 && t1 < 3) code -= 2;
    if (sl == 0) {
      if (code < 14) put(b, 1, (int)code + 1);
      else if (code < 30) { put(b, 1, 15); put(b, code - 14, 4); }
      else goto esc;
    } else if (code < (15u << sl)) put(b, (1u << sl) | (code & ((1u << sl) - 1)), (int)(code >> sl) + 1 + sl);
    else { esc:;
      u32 r = code - (sl ? 15u << sl : 30u); int pre = 15;
      while (r >= (1u << (pre - 3))) { r -= 1u << (pre - 3); pre++; }      /* pre 15: 12 bits; 16+: High profile escape */
      put(b, 0, pre); put(b, 1, 1); put(b, r, pre - 3);
    }
    if (sl == 0) sl = 1;
    if (a > (3 << (sl - 1)) && sl < 6) sl++;
  }
  int zeros = pos[0] + 1 - total;
  if (total < maxn) { if (tab == 4) put(b, TZC_BITS[total - 1][zeros], TZC_LEN[total - 1][zeros]); else put(b, TZ_BITS[total - 1][zeros], TZ_LEN[total - 1][zeros]); }
  for (int i = 0; i < total - 1 && zeros > 0; i++) { int run = pos[i] - pos[i + 1] - 1, t = (zeros > 7 ? 7 : zeros) - 1; put(b, RB_BITS[t][run], RB_LEN[t][run]); zeros -= run; }
  return total;
}

/* ───────────────────────── transforms (clause 8.5) ─────────────────────────
 * A 4x4 block of i16 = two vectors [group0|group1] [group2|group3]. The forward
 * transform returns the coefficients grouped by HORIZONTAL frequency; the inverse
 * starts from that layout, so it runs rows first, as the standard requires. */
typedef struct { v128_t a, b; } B4;
#define HI wasm_i64x2_const(0, -1)
INL B4 transpose(B4 x) { return (B4){ wasm_i16x8_shuffle(x.a, x.b, 0, 4, 8, 12, 1, 5, 9, 13), wasm_i16x8_shuffle(x.a, x.b, 2, 6, 10, 14, 3, 7, 11, 15) }; }
INL B4 fwd1(B4 x) {
  v128_t r = wasm_i64x2_shuffle(x.b, x.b, 1, 0), s = wasm_i16x8_add(x.a, r), d = wasm_i16x8_sub(x.a, r);
  v128_t lo = wasm_i64x2_shuffle(s, d, 0, 2), hi = wasm_i64x2_shuffle(s, d, 1, 3), m = HI;
  return (B4){ wasm_i16x8_add(wasm_i16x8_add(lo, wasm_v128_and(lo, m)), hi), wasm_i16x8_sub(lo, wasm_i16x8_add(hi, wasm_v128_and(hi, m))) };
}
INL B4 fdct(B4 x) { return fwd1(transpose(fwd1(x))); }
INL B4 inv1(B4 x) {
  v128_t a1 = wasm_i16x8_shr(x.a, 1), b1 = wasm_i16x8_shr(x.b, 1), m = HI;
  v128_t e01 = wasm_i16x8_add(wasm_i64x2_shuffle(x.a, x.a, 0, 0), wasm_i16x8_sub(wasm_v128_xor(wasm_i64x2_shuffle(x.b, x.b, 0, 0), m), m));
  v128_t e32 = wasm_i16x8_add(wasm_i64x2_shuffle(x.a, a1, 1, 3), wasm_i16x8_sub(wasm_v128_xor(wasm_i64x2_shuffle(b1, x.b, 1, 3), m), m));
  v128_t f = wasm_i16x8_sub(e01, e32);
  return (B4){ wasm_i16x8_add(e01, e32), wasm_i64x2_shuffle(f, f, 1, 0) };
}
INL v128_t idctAdd(B4 c, v128_t pred) {
  B4 r = inv1(transpose(inv1(c))); v128_t k = wasm_i16x8_splat(32);
  return wasm_u8x16_narrow_i16x8(wasm_i16x8_add(wasm_i16x8_shr(wasm_i16x8_add(r.a, k), 6), wasm_u16x8_extend_low_u8x16(pred)),
                                 wasm_i16x8_add(wasm_i16x8_shr(wasm_i16x8_add(r.b, k), 6), wasm_u16x8_extend_high_u8x16(pred)));
}
INL B4 diff(v128_t s, v128_t p) { return (B4){ wasm_i16x8_sub(wasm_u16x8_extend_low_u8x16(s), wasm_u16x8_extend_low_u8x16(p)), wasm_i16x8_sub(wasm_u16x8_extend_high_u8x16(s), wasm_u16x8_extend_high_u8x16(p)) }; }
INL u32 satd(v128_t s, v128_t p) {
  B4 x = diff(s, p);
  v128_t a = wasm_i16x8_add(x.a, x.b), b = wasm_i16x8_sub(x.a, x.b);                                  /* r0±r2 | r1±r3 */
  v128_t c = wasm_i64x2_shuffle(a, b, 0, 2), d = wasm_i64x2_shuffle(a, b, 1, 3);
  x = transpose((B4){ wasm_i16x8_add(c, d), wasm_i16x8_sub(c, d) });
  a = wasm_i16x8_add(x.a, x.b); b = wasm_i16x8_sub(x.a, x.b);
  c = wasm_i16x8_abs(wasm_i64x2_shuffle(a, b, 0, 2)); d = wasm_i16x8_abs(wasm_i64x2_shuffle(a, b, 1, 3));
  a = wasm_u32x4_extadd_pairwise_u16x8(wasm_u16x8_max(c, d));                                          /* |x+y|+|x-y| = 2 max */
  a = wasm_i32x4_add(a, wasm_i32x4_shuffle(a, a, 2, 3, 0, 1));
  return (u32)(wasm_i32x4_extract_lane(a, 0) + wasm_i32x4_extract_lane(a, 1));
}

/* quantizer of one QP: vectors laid out like the coefficients */
typedef struct { v128_t mf, dq, f; int qbits, per; u32 mf0, f0, v0; } Q;
static Q QY, QC;
static u32 deadzone = 341;                /* rounding offset, 1024ths of a step (1/3 = the usual intra choice) */
static void initQ(Q *q, int qp) {
  const u16 *m = MF[qp % 6]; const u8 *v = DQ[qp % 6]; q->per = qp / 6; q->qbits = 15 + q->per;
  q->mf = wasm_i16x8_make(m[0], m[2], m[0], m[2], m[2], m[1], m[2], m[1]);
  q->dq = wasm_i16x8_make(v[0], v[2], v[0], v[2], v[2], v[1], v[2], v[1]);
  q->f0 = (u32)(((u64)1 << q->qbits) * deadzone >> 10); q->f = wasm_i32x4_splat((i32)q->f0); q->mf0 = m[0]; q->v0 = v[0];
}
INL v128_t quant1(v128_t w, const Q *q) {
  v128_t s = wasm_i16x8_shr(w, 15), a = wasm_i16x8_abs(w);
  v128_t l = wasm_u32x4_shr(wasm_i32x4_add(wasm_u32x4_extmul_low_u16x8(a, q->mf), q->f), q->qbits), h = wasm_u32x4_shr(wasm_i32x4_add(wasm_u32x4_extmul_high_u16x8(a, q->mf), q->f), q->qbits);
  a = wasm_u16x8_narrow_i32x4(l, h); return wasm_i16x8_sub(wasm_v128_xor(a, s), s);
}
INL B4 quant(B4 w, const Q *q) { return (B4){ quant1(w.a, q), quant1(w.b, q) }; }
INL B4 dequant(B4 l, const Q *q) { return (B4){ wasm_i16x8_shl(wasm_i16x8_mul(l.a, q->dq), q->per), wasm_i16x8_shl(wasm_i16x8_mul(l.b, q->dq), q->per) }; }
/* store in zigzag order, return the mask of non-zero coefficients */
INL u32 zigzag(i16 *d, B4 l) {
  v128_t a = wasm_i16x8_shuffle(l.a, l.b, 0, 4, 1, 2, 5, 8, 12, 9), b = wasm_i16x8_shuffle(l.a, l.b, 6, 3, 7, 10, 13, 14, 11, 15), z = wasm_i16x8_const_splat(0);
  wasm_v128_store(d, a); wasm_v128_store(d + 8, b);
  return (u32)wasm_i8x16_bitmask(wasm_i8x16_narrow_i16x8(wasm_i16x8_ne(a, z), wasm_i16x8_ne(b, z)));
}

INL v128_t load4x4(const u8 *p, int st) {
  v128_t v = wasm_v128_load32_zero(p);
  v = wasm_v128_load32_lane(p + st, v, 1); v = wasm_v128_load32_lane(p + 2 * st, v, 2); return wasm_v128_load32_lane(p + 3 * st, v, 3);
}
INL void store4x4(u8 *p, int st, v128_t v) {
  wasm_v128_store32_lane(p, v, 0); wasm_v128_store32_lane(p + st, v, 1); wasm_v128_store32_lane(p + 2 * st, v, 2); wasm_v128_store32_lane(p + 3 * st, v, 3);
}

/* ───────────────────────── intra 4x4 prediction (clause 8.3.1.2) ─────────────────────────
 * e = the 13 neighbours in one line: [L3 L3 L2 L1 L0 TL T0..T7 T7 T7]. Every directional
 * mode is a fixed pick from its 2-tap (f1) and 3-tap (f2) filtered versions. */
typedef struct { v128_t e, f1, f2, dc; } N4;
INL void filterEdge(N4 *n) {
  v128_t e = n->e, up = wasm_i8x16_shuffle(e, e, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 15), dn = wasm_i8x16_shuffle(e, e, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14);
  v128_t fl = wasm_i8x16_sub(wasm_u8x16_avgr(up, dn), wasm_v128_and(wasm_v128_xor(up, dn), wasm_i8x16_const_splat(1)));
  n->f1 = wasm_u8x16_avgr(e, up); n->f2 = wasm_u8x16_avgr(fl, e);
}
#define A1(i) (i)
#define A2(i) (16 + (i))
#define PICK(...) wasm_i8x16_shuffle(n->f1, n->f2, __VA_ARGS__)
INL v128_t predict4(const N4 *n, int mode) {
  switch (mode) {
    case 0: return wasm_i32x4_shuffle(wasm_i8x16_shuffle(n->e, n->e, 6, 7, 8, 9, 6, 7, 8, 9, 6, 7, 8, 9, 6, 7, 8, 9), n->e, 0, 1, 2, 3);
    case 1: return wasm_i8x16_shuffle(n->e, n->e, 4, 4, 4, 4, 3, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1);
    case 2: return n->dc;
    case 3: return PICK(A2(7), A2(8), A2(9), A2(10), A2(8), A2(9), A2(10), A2(11), A2(9), A2(10), A2(11), A2(12), A2(10), A2(11), A2(12), A2(13));
    case 4: return PICK(A2(5), A2(6), A2(7), A2(8), A2(4), A2(5), A2(6), A2(7), A2(3), A2(4), A2(5), A2(6), A2(2), A2(3), A2(4), A2(5));
    case 5: return PICK(A1(5), A1(6), A1(7), A1(8), A2(5), A2(6), A2(7), A2(8), A2(4), A1(5), A1(6), A1(7), A2(3), A2(5), A2(6), A2(7));
    case 6: return PICK(A1(4), A2(5), A2(6), A2(7), A1(3), A2(4), A1(4), A2(5), A1(2), A2(3), A1(3), A2(4), A1(1), A2(2), A1(2), A2(3));
    case 7: return PICK(A1(6), A1(7), A1(8), A1(9), A2(7), A2(8), A2(9), A2(10), A1(7), A1(8), A1(9), A1(10), A2(8), A2(9), A2(10), A2(11));
    default: return PICK(A1(3), A2(3), A1(2), A2(2), A1(2), A2(2), A1(1), A2(1), A1(1), A2(1), A1(0), A1(0), A1(0), A1(0), A1(0), A1(0));
  }
}
/* neighbours of the block at p; av: 1 left, 2 top, 4 top-left, 8 top-right */
INL void edges(N4 *n, const u8 *p, int st, int av) {
  const u8 *t = p - st; u64 l = 0; v128_t tv = wasm_i8x16_const_splat(0); u32 sum = 0;
  if (av & 1) { u32 a = p[-1], b = p[st - 1], c = p[2 * st - 1], d = p[3 * st - 1]; l = d | d << 8 | c << 16 | b << 24 | (u64)a << 32; sum = a + b + c + d; }
  if (av & 4) l |= (u64)t[-1] << 40;
  if (av & 2) {
    tv = av & 8 ? wasm_v128_load64_zero(t) : wasm_v128_load32_zero(t);
    if (!(av & 8)) tv = wasm_i8x16_shuffle(tv, tv, 0, 1, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3);
    sum += t[0] + t[1] + t[2] + t[3];
  }
  n->e = wasm_i8x16_shuffle(wasm_i64x2_splat((long long)l), tv, 0, 1, 2, 3, 4, 5, 16, 17, 18, 19, 20, 21, 22, 23, 23, 23);
  n->dc = wasm_i8x16_splat((i8)((av & 3) == 3 ? (sum + 4) >> 3 : (av & 3) ? (sum + 2) >> 2 : 128));
  filterEdge(n);
}

/* ───────────────────────── 16x16 luma and 8x8 chroma prediction (8.3.3, 8.3.4) ───────────────────────── */
static u8 clip8(i32 v) { return v < 0 ? 0 : v > 255 ? 255 : (u8)v; }
/* N = 16 or 8 → into d (stride 16); mode 0 V, 1 H, 2 DC (luma only), 3 plane */
static void predictN(u8 *d, const u8 *p, int st, int N, int mode, int av) {
  const u8 *t = p - st;
  if (mode == 0) for (int y = 0; y < N; y++) copyBytes(d + y * 16, t, (u32)N);
  else if (mode == 1) for (int y = 0; y < N; y++) fillBytes(d + y * 16, p[y * st - 1], (u32)N);
  else if (mode == 2) {
    u32 s = 0, k = 0; if (av & 1) { for (int y = 0; y < 16; y++) s += p[y * st - 1]; k++; } if (av & 2) { for (int x = 0; x < 16; x++) s += t[x]; k++; }
    int v = k == 2 ? (int)((s + 16) >> 5) : k ? (int)((s + 8) >> 4) : 128; fillBytes(d, v, 256);
  } else {
    int h = N / 2, H = 0, V = 0;
    for (int i = 1; i <= h; i++) { H += i * (t[h - 1 + i] - t[h - 1 - i]); V += i * (p[(h - 1 + i) * st - 1] - p[(h - 1 - i) * st - 1]); }
    int k = N == 16 ? 5 : 34, b = (k * H + 32) >> 6, c = (k * V + 32) >> 6, a = 16 * (p[(N - 1) * st - 1] + t[N - 1]);
    for (int y = 0; y < N; y++) { int v = a + c * (y - h + 1) - b * (h - 1) + 16; for (int x = 0; x < N; x++, v += b) d[y * 16 + x] = clip8(v >> 5); }
  }
}
static void predictChromaDC(u8 *d, const u8 *p, int st, int av) {
  const u8 *t = p - st;
  for (int b = 0; b < 4; b++) {
    int x = (b & 1) * 4, y = (b >> 1) * 4; u32 sl = 0, s2 = 0; int v;
    if (av & 1) for (int i = 0; i < 4; i++) sl += p[(y + i) * st - 1];
    if (av & 2) for (int i = 0; i < 4; i++) s2 += t[x + i];
    if (b == 0 || b == 3) v = (av & 3) == 3 ? (int)((sl + s2 + 4) >> 3) : (av & 1) ? (int)((sl + 2) >> 2) : (av & 2) ? (int)((s2 + 2) >> 2) : 128;
    else if (b == 1) v = (av & 2) ? (int)((s2 + 2) >> 2) : (av & 1) ? (int)((sl + 2) >> 2) : 128;
    else v = (av & 1) ? (int)((sl + 2) >> 2) : (av & 2) ? (int)((s2 + 2) >> 2) : 128;
    for (int i = 0; i < 4; i++) fillBytes(d + (y + i) * 16 + x, v, 4);
  }
}

/* ───────────────────────── motion compensation (clause 8.4.2.2) ───────────────────────── */
#define ROWS for (int y = 0; y < 16; y++, d += 16, r += st)
INL v128_t tap6(v128_t a, v128_t b, v128_t c, v128_t e, v128_t f, v128_t g) {      /* a-5b+20c+20e-5f+g on u16 */
  v128_t s = wasm_i16x8_sub(wasm_i16x8_shl(wasm_i16x8_add(c, e), 2), wasm_i16x8_add(b, f));
  return wasm_i16x8_add(wasm_i16x8_add(a, g), wasm_i16x8_add(s, wasm_i16x8_shl(s, 2)));
}
INL v128_t round5(v128_t lo, v128_t hi) { v128_t k = wasm_i16x8_const_splat(16); return wasm_u8x16_narrow_i16x8(wasm_i16x8_shr(wasm_i16x8_add(lo, k), 5), wasm_i16x8_shr(wasm_i16x8_add(hi, k), 5)); }
#define LDX(i) v128_t v##i = wasm_v128_load(r + (i - 2) * step)
#define LO(i) wasm_u16x8_extend_low_u8x16(v##i)
#define HIH(i) wasm_u16x8_extend_high_u8x16(v##i)
static void half(u8 *d, const u8 *r, int st, int step) {         /* step 1 = horizontal, st = vertical */
  ROWS { LDX(0); LDX(1); LDX(2); LDX(3); LDX(4); LDX(5); wasm_v128_store(d, round5(tap6(LO(0), LO(1), LO(2), LO(3), LO(4), LO(5)), tap6(HIH(0), HIH(1), HIH(2), HIH(3), HIH(4), HIH(5)))); }
}
static void centre(u8 *d, const u8 *r, int st) {                  /* horizontal then vertical, 32 bit in between */
  static i16 t[21][16]; const int step = 1; r -= 2 * st;
  for (int y = 0; y < 21; y++, r += st) { LDX(0); LDX(1); LDX(2); LDX(3); LDX(4); LDX(5); wasm_v128_store(t[y], tap6(LO(0), LO(1), LO(2), LO(3), LO(4), LO(5))); wasm_v128_store(t[y] + 8, tap6(HIH(0), HIH(1), HIH(2), HIH(3), HIH(4), HIH(5))); }
  const v128_t k0 = wasm_i32x4_const_splat((int)0xfffb0001), k1 = wasm_i32x4_const_splat(0x00140014), k2 = wasm_i32x4_const_splat((int)0x0001fffb), k = wasm_i32x4_const_splat(512);
  for (int y = 0; y < 16; y++, d += 16) {
    v128_t o[4];
    for (int h = 0; h < 2; h++) {
      v128_t a = wasm_v128_load(t[y] + h * 8), b = wasm_v128_load(t[y + 1] + h * 8), c = wasm_v128_load(t[y + 2] + h * 8), e = wasm_v128_load(t[y + 3] + h * 8), f = wasm_v128_load(t[y + 4] + h * 8), g = wasm_v128_load(t[y + 5] + h * 8);
#define PART(q, ...) o[h * 2 + q] = wasm_i32x4_shr(wasm_i32x4_add(k, wasm_i32x4_add(wasm_i32x4_add(wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(a, b, __VA_ARGS__), k0), wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(c, e, __VA_ARGS__), k1)), wasm_i32x4_dot_i16x8(wasm_i16x8_shuffle(f, g, __VA_ARGS__), k2))), 10)
      PART(0, 0, 8, 1, 9, 2, 10, 3, 11); PART(1, 4, 12, 5, 13, 6, 14, 7, 15);
#undef PART
    }
    wasm_v128_store(d, wasm_u8x16_narrow_i16x8(wasm_i16x8_narrow_i32x4(o[0], o[1]), wasm_i16x8_narrow_i32x4(o[2], o[3])));
  }
}
INL void average(u8 *d, const u8 *a, const u8 *b, int sb) { for (int y = 0; y < 16; y++) wasm_v128_store(d + y * 16, wasm_u8x16_avgr(wasm_v128_load(a + y * 16), wasm_v128_load(b + y * sb))); }
static void mcLuma(u8 *d, const u8 *r, int st, int dx, int dy) {
  static u8 t[256];
  if (!dx && !dy) { ROWS wasm_v128_store(d, wasm_v128_load(r)); return; }
  if (!dy) { half(d, r, st, 1); if (dx != 2) average(d, d, r + (dx == 3), st); return; }
  if (!dx) { half(d, r, st, st); if (dy != 2) average(d, d, r + (dy == 3 ? st : 0), st); return; }
  if (dx == 2 && dy == 2) { centre(d, r, st); return; }
  if (dx == 2) { centre(d, r, st); half(t, r + (dy == 3 ? st : 0), st, 1); }
  else if (dy == 2) { centre(d, r, st); half(t, r + (dx == 3), st, st); }
  else { half(d, r + (dy == 3 ? st : 0), st, 1); half(t, r + (dx == 3), st, st); }
  average(d, d, t, 16);
}
static void mcChroma(u8 *d, const u8 *r, int st, int dx, int dy) {
  v128_t A = wasm_i16x8_splat((i16)((8 - dx) * (8 - dy))), B = wasm_i16x8_splat((i16)(dx * (8 - dy))), C = wasm_i16x8_splat((i16)((8 - dx) * dy)), D = wasm_i16x8_splat((i16)(dx * dy)), k = wasm_i16x8_const_splat(32);
  for (int y = 0; y < 8; y++, d += 16, r += st) {
    v128_t v = wasm_i16x8_add(wasm_i16x8_mul(wasm_u16x8_load8x8(r), A), k);
    if (dx) v = wasm_i16x8_add(v, wasm_i16x8_mul(wasm_u16x8_load8x8(r + 1), B));
    if (dy) { v = wasm_i16x8_add(v, wasm_i16x8_mul(wasm_u16x8_load8x8(r + st), C)); if (dx) v = wasm_i16x8_add(v, wasm_i16x8_mul(wasm_u16x8_load8x8(r + st + 1), D)); }
    v = wasm_u16x8_shr(v, 6); wasm_v128_store64_lane(d, wasm_u8x16_narrow_i16x8(v, v), 0);
  }
}
INL u32 sad16(const u8 *a, int sa, const u8 *b, int sb) {
  v128_t s = wasm_i16x8_const_splat(0);
  for (int y = 0; y < 16; y++) { v128_t p = wasm_v128_load(a + y * sa), q = wasm_v128_load(b + y * sb); s = wasm_i16x8_add(s, wasm_u16x8_extadd_pairwise_u8x16(wasm_v128_or(wasm_u8x16_sub_sat(p, q), wasm_u8x16_sub_sat(q, p)))); }
  s = wasm_u32x4_extadd_pairwise_u16x8(s); s = wasm_i32x4_add(s, wasm_i32x4_shuffle(s, s, 2, 3, 0, 1));
  return (u32)(wasm_i32x4_extract_lane(s, 0) + wasm_i32x4_extract_lane(s, 1));
}

/* ───────────────────────── motion vectors (clause 8.4.1) ───────────────────────── */
INL int med(int a, int b, int c) { int lo = a < b ? a : b, hi = a < b ? b : a; return c < lo ? lo : c > hi ? hi : c; }
static MV predictMV(int mx) {
  MV a = E.mvL, b = E.mvT[mx], c; int ra = E.rfL, rb = E.rfT[mx], rc = mx + 1 < E.mbw ? E.rfT[mx + 1] : -2;
  if (rc == -2) { rc = E.rfTL; c = E.mvTL; } else c = E.mvT[mx + 1];
  if (rb == -2 && rc == -2 && ra != -2) return a;                    /* a = 0 when that neighbour is intra */
  int n = !ra + !rb + !rc; if (n == 1) return !ra ? a : !rb ? b : c;
  return (MV){ (i16)med(a.x, b.x, c.x), (i16)med(a.y, b.y, c.y) };
}
/* may this vector be used? Inside the padded picture sideways; vertically never outside the band, except past the picture's own edge */
static int mvOk(int px, int py, int x, int y) {
  int X = px + (x >> 2), Y = py + (y >> 2), H = E.mbh * 16, even = !(y & 7);
  if (x < -2040 || x > 2040 || y < -2040 || y > 2040) return 0;       /* the headers promise less than 512 pixels */
  if (X < -(PADX - 8) || X + 16 > E.mbw * 16 + PADX - 8) return 0;
  if (E.row0 == 0 ? Y < -(PADY - 8) : even ? Y < 0 : Y < 2) return 0;
  if (E.row0 + E.mbh == E.mbRows ? Y + 16 > H + PADY - 8 : even ? Y + 16 > H : Y + 19 > H) return 0;
  return 1;
}
INL int seLen(int v) { u32 k = v > 0 ? (u32)(2 * v) : (u32)(1 - 2 * v); return 63 - 2 * __builtin_clz(k); }

/* ───────────────────────── one macroblock ───────────────────────── */
static const u8 LAMBDA[52] = { 1,1,1,1,1,1,1,1, 1,1,1,1,1,1,1,1, 2,2,2,2,3,3,3,4, 4,4,5,6,6,7,8,9, 10,11,13,14,16,18,20,23, 25,29,32,36,40,45,51,57, 64,72,81,91 };
INL int ctxOf(int a, int b) { int n = a == 255 ? (b == 255 ? 0 : b) : b == 255 ? a : (a + b + 1) >> 1; return n < 2 ? 0 : n < 4 ? 1 : n < 8 ? 2 : 3; }
#define P4(p, i) load4x4((p) + BLKY[i] * 64 + BLKX[i] * 4, 16)                  /* block i of a 16x16 prediction */
#define PC(p, i) load4x4((p) + ((i) >> 1) * 64 + ((i) & 1) * 4, 16)              /* block i of an 8x8 one */

/* residual of both chroma planes against the prediction p[] → levels, rebuilt pixels; returns 0 / 1 (DC) / 2 (DC + AC) */
typedef struct { i16 ac[2][4][16], dc[2][4]; u32 mac[2][4], mdc[2]; } Chroma;
static int codeChroma(Chroma *o, const v128_t S[2][4], u8 *const p[2], u8 *const rc[2], int cs) {
  int ac = 0; o->mdc[0] = o->mdc[1] = 0;
  for (int k = 0; k < 2; k++) {
    B4 lv[4]; i32 d[4];
    for (int i = 0; i < 4; i++) {
      B4 w = fdct(diff(S[k][i], PC(p[k], i)));
      d[i] = wasm_i16x8_extract_lane(w.a, 0); w.a = wasm_i16x8_replace_lane(w.a, 0, 0);
      lv[i] = quant(w, &QC); u32 m = zigzag(o->ac[k][i], lv[i]); o->mac[k][i] = m >> 1; if (m) ac = 1;
    }
    i32 h[4] = { d[0] + d[1] + d[2] + d[3], d[0] - d[1] + d[2] - d[3], d[0] + d[1] - d[2] - d[3], d[0] - d[1] - d[2] + d[3] };
    for (int i = 0; i < 4; i++) { u32 a = (u32)(h[i] < 0 ? -h[i] : h[i]); i32 l = (i32)(((u64)a * QC.mf0 + 2 * QC.f0) >> (QC.qbits + 1)); if (h[i] < 0) l = -l; o->dc[k][i] = (i16)l; if (l) o->mdc[k] |= 1u << i; h[i] = l; }
    i32 f[4] = { h[0] + h[1] + h[2] + h[3], h[0] - h[1] + h[2] - h[3], h[0] + h[1] - h[2] - h[3], h[0] - h[1] - h[2] + h[3] };
    for (int i = 0; i < 4; i++) {
      B4 w = dequant(lv[i], &QC); w.a = wasm_i16x8_replace_lane(w.a, 0, (i16)(((f[i] * (i32)(16 * QC.v0)) << QC.per) >> 5));
      store4x4(rc[k] + (i >> 1) * 4 * cs + (i & 1) * 4, cs, idctAdd(w, PC(p[k], i)));
    }
  }
  return ac ? 2 : o->mdc[0] | o->mdc[1] ? 1 : 0;
}

enum { I4, I16, INTER };
static u8 cbpIntra[48], cbpInter[48];                 /* coded_block_pattern → me(v) code number (Table 9-4), filled by init */
static void codeMB(BW *bw, const u8 *rbspBase, int mx, int my, int isP) {
  const int ys = E.ys, cs = E.cs, lam = LAMBDA[E.qp], px = mx * 16, py = my * 16;
  const u8 *sp[3]; int ss[3]; static u8 edge[3][256];
  /* source; at the right / bottom border the picture is extended by its last pixel */
  for (int c = 0; c < 3; c++) {
    int N = c ? 8 : 16, pw = c ? E.w / 2 : E.w, ph = c ? E.h / 2 : E.h, st = c ? E.ss / 2 : E.ss, x0 = mx * N, y0 = my * N; const u8 *s = E.src[c];
    if (x0 + N <= pw && y0 + N <= ph) { sp[c] = s + y0 * st + x0; ss[c] = st; }
    else { for (int y = 0; y < N; y++) for (int x = 0; x < N; x++) { int X = x0 + x, Y = y0 + y; if (X >= pw) X = pw - 1; if (Y >= ph) Y = ph - 1; edge[c][y * 16 + x] = s[Y * st + X]; } sp[c] = edge[c]; ss[c] = 16; }
  }
  u8 *ry = E.rec[0] + py * ys + px, *const rc[2] = { E.rec[1] + my * 8 * cs + mx * 8, E.rec[2] + my * 8 * cs + mx * 8 };
  const int av = (mx ? 1 : 0) | (my ? 2 : 0) | (mx && my ? 4 : 0) | (my && mx + 1 < E.mbw ? 8 : 0);
  v128_t S[16], SC[2][4];
  for (int i = 0; i < 16; i++) S[i] = load4x4(sp[0] + BLKY[i] * 4 * ss[0] + BLKX[i] * 4, ss[0]);
  for (int c = 0; c < 2; c++) for (int i = 0; i < 4; i++) SC[c][i] = load4x4(sp[c + 1] + (i >> 1) * 4 * ss[c + 1] + (i & 1) * 4, ss[c + 1]);
  i16 L4[16][16], dcL[16]; u32 M4[16], dcM = 0; Chroma C; int kind = I4, cbpY = 0, cbpC = 0;

  /* ── motion: find this macroblock in the previous picture ── */
  static u8 pi[2][256], pic[2][128]; u8 *best = pi[0], *tryb = pi[1]; MV mv = { 0, 0 }, pm = { 0, 0 }, sk = { 0, 0 }; u32 cInter = ~0u; int skippable = 0;
#define REFY(x, y) (E.ref[0] + (py + ((y) >> 2)) * ys + px + ((x) >> 2))
  if (isP) {
    pm = predictMV(mx); u32 bc = ~0u;
    if (mx && my && !(E.rfL == 0 && !E.mvL.x && !E.mvL.y) && !(E.rfT[mx] == 0 && !E.mvT[mx].x && !E.mvT[mx].y)) sk = pm;
    skippable = mvOk(px, py, sk.x, sk.y);
#define COST(X, Y) (u32)(lam * (seLen((X) - pm.x) + seLen((Y) - pm.y)))
    /* whole-pixel start: the neighbours' vectors, the same place in the previous picture, zero */
    MV cand[6] = { pm, { 0, 0 }, E.mvL, E.mvT[mx], mx + 1 < E.mbw ? E.mvT[mx + 1] : E.mvTL, E.mvP[my * E.mbw + mx] };
    for (int i = 0; i < 6; i++) {
      int x = (cand[i].x + 2) & ~3, y = (cand[i].y + 2) & ~3; if (!mvOk(px, py, x, y)) continue;
      u32 c = sad16(sp[0], ss[0], REFY(x, y), ys) + COST(x, y); if (c < bc) { bc = c; mv = (MV){ (i16)x, (i16)y }; }
    }
    static const i8 HEX[6][2] = { { -8, 0 }, { 8, 0 }, { -4, -8 }, { 4, -8 }, { -4, 8 }, { 4, 8 } }, DIA[4][2] = { { -1, 0 }, { 1, 0 }, { 0, -1 }, { 0, 1 } };
    for (int k = 0; k < 24; k++) {
      MV o = mv; for (int i = 0; i < 6; i++) { int x = o.x + HEX[i][0], y = o.y + HEX[i][1]; if (!mvOk(px, py, x, y)) continue; u32 c = sad16(sp[0], ss[0], REFY(x, y), ys) + COST(x, y); if (c < bc) { bc = c; mv = (MV){ (i16)x, (i16)y }; } }
      if (mv.x == o.x && mv.y == o.y) break;
    }
    for (int k = 0; k < 4; k++) {
      MV o = mv; for (int i = 0; i < 4; i++) { int x = o.x + DIA[i][0] * 4, y = o.y + DIA[i][1] * 4; if (!mvOk(px, py, x, y)) continue; u32 c = sad16(sp[0], ss[0], REFY(x, y), ys) + COST(x, y); if (c < bc) { bc = c; mv = (MV){ (i16)x, (i16)y }; } }
      if (mv.x == o.x && mv.y == o.y) break;
    }
    /* quarter pixel: from the best whole pixel or the predicted vector itself, half then quarter steps */
    mcLuma(best, REFY(mv.x, mv.y), ys, 0, 0);
#define SUB(X, Y) { int x_ = (X), y_ = (Y); if (mvOk(px, py, x_, y_)) { mcLuma(tryb, REFY(x_, y_), ys, x_ & 3, y_ & 3); u32 c = sad16(sp[0], ss[0], tryb, 16) + COST(x_, y_); if (c < bc) { bc = c; mv = (MV){ (i16)x_, (i16)y_ }; u8 *t = best; best = tryb; tryb = t; } } }
    if ((pm.x | pm.y) & 3) SUB(pm.x, pm.y)
    for (int step = 2; step; step--) for (int k = 0; k < 2; k++) { MV o = mv; for (int i = 0; i < 4; i++) SUB(o.x + DIA[i][0] * step, o.y + DIA[i][1] * step) if (mv.x == o.x && mv.y == o.y) break; }
    cInter = COST(mv.x, mv.y); for (int i = 0; i < 16; i++) cInter += satd(S[i], P4(best, i));
#undef SUB
#undef COST
  }

  /* ── intra 16x16: the best whole-block prediction, for flat areas ── */
  u8 nz[3][5][5]; i8 md[5][5];                       /* [y][x], row 0 / column 0 = neighbours */
  for (int i = 0; i < 4; i++) { nz[0][0][i + 1] = E.nzT[0][mx * 4 + i]; nz[0][i + 1][0] = E.nzL[0][i]; md[0][i + 1] = E.mdT[mx * 4 + i]; md[i + 1][0] = E.mdL[i]; }
  for (int c = 1; c < 3; c++) for (int i = 0; i < 2; i++) { nz[c][0][i + 1] = E.nzT[c][mx * 2 + i]; nz[c][i + 1][0] = E.nzL[c][i]; }
  static u8 p16[4][256]; int m16 = 2; u32 c16 = ~0u; u8 prevFlag[16], rem[16];
  if (cInter > (u32)(256 + 64 * lam)) {               /* a perfect motion match needs no intra test */
    u32 lim = cInter;
    for (int m = 0; m < 4; m++) {
      if ((m == 0 && !(av & 2)) || (m == 1 && !(av & 1)) || (m == 3 && (av & 7) != 7)) continue;
      predictN(p16[m], ry, ys, 16, m, av); u32 c = (u32)lam * (m == 2 ? 3 : 5);
      for (int i = 0; i < 16 && c < c16; i++) c += satd(S[i], P4(p16[m], i));
      if (c < c16) { c16 = c; m16 = m; }
    }
    kind = INTER; if (c16 < lim) { lim = c16; kind = I16; }
    /* ── intra 4x4: block by block, each predicted from the already rebuilt ones ── */
    u32 c4 = (u32)lam * 4; int i = 0;
    if (!isP || c16 < cInter * 2) for (; i < 16; i++) {
      int bx = BLKX[i], by = BLKY[i]; u8 *r = ry + by * 4 * ys + bx * 4; int ta = TRAVAIL[i];
      int a = (bx || (av & 1) ? 1 : 0) | (by || (av & 2) ? 2 : 0) | (bx && by ? 4 : bx ? (av & 2) * 2 : by ? (av & 1) * 4 : av & 4) | (ta == 1 || (ta == 2 && (av & 2)) || (ta == 3 && (av & 8)) ? 8 : 0);
      N4 n; edges(&n, r, ys, a);
      int ml = md[by + 1][bx], mt = md[by][bx + 1], pmd = ml < 0 || mt < 0 ? 2 : ml < mt ? ml : mt, bm = 2; u32 bc = ~0u; v128_t bp = n.dc;
#define TRY(m) { v128_t p = predict4(&n, m); u32 c = satd(S[i], p) + (u32)lam * (m == pmd ? 1 : 4); if (c < bc) { bc = c; bm = m; bp = p; } }
      TRY(2)
      if (a & 2) { TRY(0) TRY(3) TRY(7) }
      if (a & 1) { TRY(1) TRY(8) }
      if ((a & 7) == 7) { TRY(4) TRY(5) TRY(6) }
#undef TRY
      c4 += bc; if (c4 >= lim) break;
      md[by + 1][bx + 1] = (i8)bm; prevFlag[i] = bm == pmd; rem[i] = (u8)(bm < pmd ? bm : bm - 1);
      B4 q = quant(fdct(diff(S[i], bp)), &QY); u32 mask = zigzag(L4[i], q); M4[i] = mask;
      store4x4(r, ys, mask ? idctAdd(dequant(q, &QY), bp) : bp);
    }
    if (i == 16) kind = I4;
  } else kind = INTER;

  /* ── luma residual ── */
  if (kind == I16) {
    i32 dc[16], t[16]; const u8 *P = p16[m16]; B4 lv[16];
    for (int i = 0; i < 16; i++) {
      B4 w = fdct(diff(S[i], P4(P, i)));
      dc[BLKY[i] * 4 + BLKX[i]] = wasm_i16x8_extract_lane(w.a, 0); w.a = wasm_i16x8_replace_lane(w.a, 0, 0);
      lv[i] = quant(w, &QY); u32 m = zigzag(L4[i], lv[i]); M4[i] = m >> 1; if (m) cbpY = 15;
    }
#define HAD(o, s, st, k) for (int i = 0; i < 4; i++) { const i32 *v = s + i * (k); i32 a = v[0] + v[3 * st], b = v[st] + v[2 * st], c = v[st] - v[2 * st], d = v[0] - v[3 * st]; i32 *z = o + i * (k); z[0] = a + b; z[st] = d + c; z[2 * st] = a - b; z[3 * st] = d - c; }
    HAD(t, dc, 1, 4) HAD(dc, t, 4, 1)
    static const u8 ZZ[16] = { 0, 1, 4, 8, 5, 2, 3, 6, 9, 12, 13, 10, 7, 11, 14, 15 };
    for (int k = 0; k < 16; k++) { i32 v = (dc[k] + 1) >> 1; u32 a = (u32)(v < 0 ? -v : v); i32 l = (i32)(((u64)a * QY.mf0 + 2 * QY.f0) >> (QY.qbits + 1)); t[k] = v < 0 ? -l : l; }
    for (int k = 0; k < 16; k++) { dcL[k] = (i16)t[ZZ[k]]; if (dcL[k]) dcM |= 1u << k; }
    HAD(dc, t, 1, 4) HAD(t, dc, 4, 1)
#undef HAD
    for (int i = 0; i < 16; i++) {
      i32 f = t[BLKY[i] * 4 + BLKX[i]] * (i32)(16 * QY.v0), v = QY.per >= 6 ? f << (QY.per - 6) : (f + (1 << (5 - QY.per))) >> (6 - QY.per);
      B4 w = dequant(lv[i], &QY); w.a = wasm_i16x8_replace_lane(w.a, 0, (i16)v);
      store4x4(ry + BLKY[i] * 4 * ys + BLKX[i] * 4, ys, idctAdd(w, P4(P, i)));
    }
  } else {
    if (kind == INTER) for (int i = 0; i < 16; i++) {
      v128_t p = P4(best, i); B4 q = quant(fdct(diff(S[i], p)), &QY); u32 m = zigzag(L4[i], q); M4[i] = m;
      store4x4(ry + BLKY[i] * 4 * ys + BLKX[i] * 4, ys, m ? idctAdd(dequant(q, &QY), p) : p);
    }
    for (int i = 0; i < 16; i++) if (M4[i]) cbpY |= 1 << (i >> 2);
  }
  if (kind != I4) for (int y = 1; y < 5; y++) for (int x = 1; x < 5; x++) md[y][x] = 2;

  /* ── chroma: from the same motion, or one intra mode for both planes (0 DC, 1 H, 2 V, 3 plane) ── */
  static u8 pc[4][2][128]; static const u8 PM[4] = { 2, 1, 0, 3 }; int mc = 0;
  if (kind == INTER) {
    int X = mv.x & 7, Y = mv.y & 7, o = (my * 8 + (mv.y >> 3)) * cs + mx * 8 + (mv.x >> 3); u8 *const p[2] = { pic[0], pic[1] };
    for (int k = 0; k < 2; k++) mcChroma(pic[k], E.ref[k + 1] + o, cs, X, Y);
    cbpC = codeChroma(&C, SC, p, rc, cs);
  } else {
    u32 bc = ~0u;
    for (int m = 0; m < 4; m++) {
      if ((m == 1 && !(av & 1)) || (m == 2 && !(av & 2)) || (m == 3 && (av & 7) != 7)) continue;
      u32 c = (u32)lam * (m == 0 ? 1 : m == 3 ? 5 : 3);
      for (int k = 0; k < 2; k++) {
        if (m) predictN(pc[m][k], rc[k], cs, 8, PM[m], av); else predictChromaDC(pc[m][k], rc[k], cs, av);
        for (int i = 0; i < 4; i++) c += satd(SC[k][i], PC(pc[m][k], i));
      }
      if (c < bc) { bc = c; mc = m; }
    }
    u8 *const p[2] = { pc[mc][0], pc[mc][1] }; cbpC = codeChroma(&C, SC, p, rc, cs);
  }

  /* ── write (clause 7.3.5) ── */
  int skipped = kind == INTER && !cbpY && !cbpC && skippable && mv.x == sk.x && mv.y == sk.y;
  if (skipped) { E.skip++; fillBytes(nz[0][1] , 0, 0); for (int c = 0; c < 3; c++) for (int y = 1; y < 5; y++) for (int x = 1; x < 5; x++) nz[c][y][x] = 0; }
  else {
    BW save = *bw; if (isP) { ue(bw, E.skip); save = *bw; E.skip = 0; }
    u32 b0 = bitsAt(bw, rbspBase), ofs = isP ? 5 : 0;
    if (kind == INTER) { ue(bw, 0); se(bw, mv.x - pm.x); se(bw, mv.y - pm.y); }
    else if (kind == I16) ue(bw, (u32)(1 + m16 + 4 * cbpC + (cbpY ? 12 : 0)) + ofs);
    else { ue(bw, ofs); for (int i = 0; i < 16; i++) { if (prevFlag[i]) put(bw, 1, 1); else put(bw, rem[i], 4); } }
    if (kind != INTER) ue(bw, (u32)mc);
    if (kind != I16) ue(bw, (kind == I4 ? cbpIntra : cbpInter)[cbpC << 4 | cbpY]);
    if (kind == I16 || cbpY || cbpC) se(bw, 0);
    if (kind == I16) residual(bw, dcL, dcM, 16, ctxOf(nz[0][1][0], nz[0][0][1]));
    for (int i = 0; i < 16; i++) {
      int x = BLKX[i] + 1, y = BLKY[i] + 1;
      if (!(cbpY >> (i >> 2) & 1)) { nz[0][y][x] = 0; continue; }
      int t = ctxOf(nz[0][y][x - 1], nz[0][y - 1][x]);
      nz[0][y][x] = (u8)(kind == I16 ? residual(bw, L4[i] + 1, M4[i], 15, t) : residual(bw, L4[i], M4[i], 16, t));
    }
    if (cbpC) for (int k = 0; k < 2; k++) residual(bw, C.dc[k], C.mdc[k], 4, 4);
    for (int k = 0; k < 2; k++) for (int i = 0; i < 4; i++) {
      int x = (i & 1) + 1, y = (i >> 1) + 1;
      nz[k + 1][y][x] = cbpC == 2 ? (u8)residual(bw, C.ac[k][i] + 1, C.mac[k][i], 15, ctxOf(nz[k + 1][y][x - 1], nz[k + 1][y - 1][x])) : 0;
    }
    if (bitsAt(bw, rbspBase) - b0 > 3200) {                    /* larger than raw (Annex A limit): send the pixels as they are */
      *bw = save; ue(bw, 25 + ofs); align(bw, 0); kind = I16;
      for (int y = 0; y < 16; y++) for (int x = 0; x < 16; x++) { u8 v = sp[0][y * ss[0] + x]; put(bw, v, 8); ry[y * ys + x] = v; }
      for (int k = 0; k < 2; k++) for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) { u8 v = sp[k + 1][y * ss[k + 1] + x]; put(bw, v, 8); rc[k][y * cs + x] = v; }
      for (int c = 0; c < 3; c++) for (int y = 1; y < 5; y++) for (int x = 1; x < 5; x++) nz[c][y][x] = 16;
      for (int y = 1; y < 5; y++) for (int x = 1; x < 5; x++) md[y][x] = 2;
    }
  }
  for (int i = 0; i < 4; i++) { E.nzT[0][mx * 4 + i] = nz[0][4][i + 1]; E.nzL[0][i] = nz[0][i + 1][4]; E.mdT[mx * 4 + i] = md[4][i + 1]; E.mdL[i] = md[i + 1][4]; }
  for (int c = 1; c < 3; c++) for (int i = 0; i < 2; i++) { E.nzT[c][mx * 2 + i] = nz[c][2][i + 1]; E.nzL[c][i] = nz[c][i + 1][2]; }
  if (kind != INTER) mv = (MV){ 0, 0 };
  E.mvTL = E.mvT[mx]; E.rfTL = E.rfT[mx]; E.mvL = E.mvT[mx] = E.mvP[my * E.mbw + mx] = mv; E.rfL = E.rfT[mx] = kind == INTER ? 0 : -1;
}

/* ───────────────────────── stream ───────────────────────── */
static u32 nal(u8 *d, int hdr, const u8 *s, const u8 *e) { d[4] = (u8)hdr; u8 *z = escape(d + 5, s, e); u32 n = (u32)(z - d - 4); d[0] = (u8)(n >> 24); d[1] = (u8)(n >> 16); d[2] = (u8)(n >> 8); d[3] = (u8)n; return n + 4; }

/* the quantizer of the next pictures, 0..51 (init sets the first one) */
EXPORT(setQuantizer) void setQuantizer(int qp) { E.qp = qp; E.qpc = qp < 30 ? qp : CHROMA_QP[qp - 30]; initQ(&QY, qp); initQ(&QC, E.qpc); }

/* One band of a w × h picture (both even): macroblock rows row0 … row0+rows-1. qp 0..51, level_idc (51 = 5.1), frame rate = num / den.
 * → where to write the band's I420 pixels (stride bytes per luma row, stride/2 per chroma row, planes one after the other); 0 = no memory */
EXPORT(init) u8 *init(int w, int h, int row0, int rows, int stride, int qp, int level, int num, int den) {
  static const u8 INTRA[48] = { 47,31,15,0,23,27,29,30, 7,11,13,14,39,43,45,46, 16,3,5,10,12,19,21,26, 28,35,37,42,44,1,2,4, 8,17,18,20,24,6,9,22, 25,32,33,34,36,40,38,41 };
  static const u8 INTERP[48] = { 0,16,1,2,4,8,32,3, 5,10,12,15,47,7,11,13, 14,6,9,31,35,37,42,44, 33,34,36,40,39,43,45,46, 17,18,20,24,19,21,26,28, 23,27,29,30,22,25,38,41 };
  for (int i = 0; i < 48; i++) { cbpIntra[INTRA[i]] = (u8)i; cbpInter[INTERP[i]] = (u8)i; }
  heapTop = (u32)&__heap_base; E.w = w; E.mbw = (w + 15) >> 4; E.mbRows = (h + 15) >> 4; E.row0 = row0; E.mbh = rows; E.level = level; E.fnum = num; E.fden = den; E.frameNum = 0; E.skip = 0;
  E.h = row0 + rows >= E.mbRows ? h - row0 * 16 : rows * 16; E.ss = stride; E.sh = E.h;
  E.ys = E.mbw * 16 + 2 * PADX; E.cs = E.mbw * 8 + PADX;
  u32 ysz = (u32)(stride * E.sh), full = (u32)(E.mbw * rows), ry = (u32)E.ys * (u32)(rows * 16 + 2 * PADY), rcz = (u32)E.cs * (u32)(rows * 8 + PADY);
  E.src[0] = alloc(ysz * 3 / 2 + 16); if (!E.src[0]) return 0; E.src[1] = E.src[0] + ysz; E.src[2] = E.src[1] + ysz / 4;
  for (int k = 0; k < 2; k++) {
    u8 *a = alloc(ry), *b = alloc(rcz), *c = alloc(rcz), **p = k ? E.ref : E.rec; if (!a || !b || !c) return 0;
    p[0] = a + E.ys * PADY + PADX; p[1] = b + E.cs * (PADY / 2) + PADX / 2; p[2] = c + E.cs * (PADY / 2) + PADX / 2;
  }
  E.nzT[0] = alloc((u32)E.mbw * 4); E.nzT[1] = alloc((u32)E.mbw * 2); E.nzT[2] = alloc((u32)E.mbw * 2); E.mdT = (i8 *)alloc((u32)E.mbw * 4);
  E.mvT = (MV *)alloc((u32)E.mbw * 4); E.rfT = (i8 *)alloc((u32)E.mbw); E.mvP = (MV *)alloc(full * 4);
  E.outCap = full * 420 + 4096; E.rbsp = alloc(E.outCap); E.out = alloc(E.outCap + E.outCap / 2);
  if (!E.out) return 0;
  E.qp0 = qp; setQuantizer(qp);
  return E.src[0];
}
EXPORT(output) u8 *output(void) { return E.out; }
EXPORT(rebuilt) u8 *rebuilt(int plane) { return E.ref[plane]; }              /* the picture just encoded, as every decoder shows it */
EXPORT(rebuiltStride) int rebuiltStride(int plane) { return plane ? E.cs : E.ys; }
EXPORT(setRounding) void setRounding(int k) { deadzone = (u32)k; initQ(&QY, E.qp); initQ(&QC, E.qpc); }

/* SPS then PPS of the whole picture, each as [u32 length][NAL]; returns the total size */
EXPORT(headers) u32 headers(int h) {
  BW b = { E.rbsp, 0, 0 }; int cr = E.mbw * 16 - E.w, cb = E.mbRows * 16 - h;
  put(&b, 100, 8); put(&b, 0, 8); put(&b, (u32)E.level, 8); ue(&b, 0);
  ue(&b, 1); ue(&b, 0); ue(&b, 0); put(&b, 0, 1); put(&b, 0, 1);                  /* 4:2:0, 8 bit, flat quantizer matrices */
  ue(&b, 0); ue(&b, 2); ue(&b, 1); put(&b, 0, 1);                                  /* frame_num 4 bits, output order = coding order, 1 reference */
  ue(&b, (u32)E.mbw - 1); ue(&b, (u32)E.mbRows - 1); put(&b, 1, 1); put(&b, 1, 1);
  put(&b, cr || cb, 1); if (cr || cb) { ue(&b, 0); ue(&b, (u32)cr / 2); ue(&b, 0); ue(&b, (u32)cb / 2); }
  put(&b, 1, 1); put(&b, 1, 1); put(&b, 1, 8); put(&b, 0, 1);                      /* VUI: square pixels */
  put(&b, 1, 1); put(&b, 5, 3); put(&b, 0, 1); put(&b, 1, 1); put(&b, 1, 8); put(&b, 1, 8); put(&b, 1, 8);   /* BT.709, limited range */
  put(&b, 0, 1); put(&b, 1, 1); put(&b, (u32)E.fden, 32); put(&b, (u32)E.fnum * 2, 32); put(&b, 1, 1);         /* fixed frame rate */
  put(&b, 0, 1); put(&b, 0, 1); put(&b, 0, 1);
  put(&b, 1, 1); put(&b, 1, 1); ue(&b, 0); ue(&b, 0); ue(&b, 11); ue(&b, 11); ue(&b, 0); ue(&b, 1);            /* no reordering, 1 reference */
  u32 n = nal(E.out, 0x67, E.rbsp, finish(&b));
  BW p = { E.rbsp, 0, 0 };
  ue(&p, 0); ue(&p, 0); put(&p, 0, 1); put(&p, 0, 1); ue(&p, 0); ue(&p, 0); ue(&p, 0); put(&p, 0, 3); se(&p, E.qp0 - 26); se(&p, 0); se(&p, 0); put(&p, 1, 1); put(&p, 0, 1); put(&p, 0, 1);
  return n + nal(E.out + n, 0x68, E.rbsp, finish(&p));
}

/* the rebuilt band goes on past the picture's own edges, for vectors that point outside */
static void extend(void) {
  for (int c = 0; c < 3; c++) {
    int st = c ? E.cs : E.ys, W = c ? E.mbw * 8 : E.mbw * 16, H = c ? E.mbh * 8 : E.mbh * 16, P = c ? PADX / 2 : PADX, V = c ? PADY / 2 : PADY; u8 *p = E.rec[c];
    for (int y = 0; y < H; y++) { fillBytes(p + y * st - P, p[y * st], (u32)P); fillBytes(p + y * st + W, p[y * st + W - 1], (u32)P); }
    if (E.row0 == 0) for (int y = 1; y <= V; y++) copyBytes(p - y * st - P, p - P, (u32)st);
    if (E.row0 + E.mbh == E.mbRows) for (int y = 0; y < V; y++) copyBytes(p + (H + y) * st - P, p + (H - 1) * st - P, (u32)st);
  }
}
/* the band's pixels at init()'s address → one slice [u32 length][NAL] at output(); returns its size.
 * key = 1: key frame (IDR), idrId different from the previous key frame's; 0: P frame */
EXPORT(encode) u32 encode(int key, int idrId) {
  BW b = { E.rbsp, 0, 0 }; if (key) E.frameNum = 0; else E.frameNum = (E.frameNum + 1) & 15;
  ue(&b, (u32)(E.row0 * E.mbw)); ue(&b, key ? 7 : 5); ue(&b, 0); put(&b, (u32)E.frameNum, 4);
  if (key) { ue(&b, (u32)idrId & 0xffff); put(&b, 0, 2); } else put(&b, 0, 3);     /* P: default reference count, order and marking */
  se(&b, E.qp - E.qp0); ue(&b, 1);                                                    /* this slice's quantizer; deblocking off */
  fillBytes(E.nzT[0], 255, (u32)E.mbw * 4); fillBytes(E.nzT[1], 255, (u32)E.mbw * 2); fillBytes(E.nzT[2], 255, (u32)E.mbw * 2); fillBytes(E.mdT, -1, (u32)E.mbw * 4);
  fillBytes(E.mvT, 0, (u32)E.mbw * 4); fillBytes(E.rfT, -2, (u32)E.mbw); if (key) fillBytes(E.mvP, 0, (u32)(E.mbw * E.mbh) * 4);
  E.skip = 0;
  for (int my = 0; my < E.mbh; my++) {
    fillBytes(E.nzL, 255, sizeof E.nzL); fillBytes(E.mdL, -1, 4); E.mvL = E.mvTL = (MV){ 0, 0 }; E.rfL = E.rfTL = -2;
    for (int mx = 0; mx < E.mbw; mx++) codeMB(&b, E.rbsp, mx, my, !key);
  }
  if (E.skip) ue(&b, E.skip);
  extend();
  for (int c = 0; c < 3; c++) { u8 *t = E.rec[c]; E.rec[c] = E.ref[c]; E.ref[c] = t; }
  return nal(E.out, key ? 0x65 : 0x61, E.rbsp, finish(&b));
}
