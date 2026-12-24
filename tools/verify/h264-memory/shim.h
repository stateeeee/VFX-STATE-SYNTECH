/* the WASM SIMD intrinsics syn-h264.c uses, as plain C, so that AddressSanitizer sees every load and store at its real width */
#pragma once
#include <stdint.h>
#include <string.h>
#include <stdlib.h>
#include <stdio.h>
typedef int32_t v128_t __attribute__((vector_size(16)));
typedef int16_t s16v __attribute__((vector_size(16)));  typedef uint16_t u16v __attribute__((vector_size(16)));
typedef int8_t s8v __attribute__((vector_size(16)));    typedef uint8_t u8v __attribute__((vector_size(16)));
typedef uint32_t u32v __attribute__((vector_size(16))); typedef int64_t s64v __attribute__((vector_size(16)));
#define F static inline __attribute__((always_inline))
#define U8(a) ((u8v)(a))
#define U16(a) ((u16v)(a))
#define S16(a) ((s16v)(a))
#define U32(a) ((u32v)(a))
#define V(a) ((v128_t)(a))
F v128_t wasm_v128_load(const void *p) { v128_t v; memcpy(&v, p, 16); return v; }
F void wasm_v128_store(void *p, v128_t v) { memcpy(p, &v, 16); }
F v128_t wasm_v128_load32_zero(const void *p) { uint32_t x; memcpy(&x, p, 4); return (v128_t){ (int32_t)x, 0, 0, 0 }; }
F v128_t wasm_v128_load64_zero(const void *p) { int64_t x; memcpy(&x, p, 8); return V(((s64v){ x, 0 })); }
F v128_t ld32l(const void *p, v128_t v, int l) { int32_t x; memcpy(&x, p, 4); v[l] = x; return v; }
#define wasm_v128_load32_lane(p, v, l) ld32l(p, v, l)
F void st32l(void *p, v128_t v, int l) { int32_t x = v[l]; memcpy(p, &x, 4); }
#define wasm_v128_store32_lane(p, v, l) st32l(p, v, l)
F void st64l(void *p, v128_t v, int l) { int64_t x = ((s64v)v)[l]; memcpy(p, &x, 8); }
#define wasm_v128_store64_lane(p, v, l) st64l(p, v, l)
F v128_t wasm_u16x8_load8x8(const void *p) { uint8_t b[8]; memcpy(b, p, 8); u16v r; for (int i = 0; i < 8; i++) r[i] = b[i]; return V(r); }
F v128_t wasm_v128_and(v128_t a, v128_t b) { return a & b; }
F v128_t wasm_v128_or(v128_t a, v128_t b) { return a | b; }
F v128_t wasm_v128_xor(v128_t a, v128_t b) { return a ^ b; }
F v128_t wasm_i16x8_splat(int16_t x) { s16v r; for (int i = 0; i < 8; i++) r[i] = x; return V(r); }
#define wasm_i16x8_const_splat(x) wasm_i16x8_splat((int16_t)(x))
F v128_t wasm_i32x4_splat(int32_t x) { return (v128_t){ x, x, x, x }; }
#define wasm_i32x4_const_splat(x) wasm_i32x4_splat(x)
F v128_t wasm_i8x16_splat(int8_t x) { s8v r; for (int i = 0; i < 16; i++) r[i] = x; return V(r); }
#define wasm_i8x16_const_splat(x) wasm_i8x16_splat((int8_t)(x))
F v128_t wasm_i64x2_splat(int64_t x) { return V(((s64v){ x, x })); }
#define wasm_i64x2_const(a, b) V(((s64v){ (int64_t)(a), (int64_t)(b) }))
#define wasm_i16x8_make(a, b, c, d, e, f, g, h) V(((s16v){ (int16_t)(a), (int16_t)(b), (int16_t)(c), (int16_t)(d), (int16_t)(e), (int16_t)(f), (int16_t)(g), (int16_t)(h) }))
F v128_t wasm_i16x8_add(v128_t a, v128_t b) { return V(U16(a) + U16(b)); }
F v128_t wasm_i16x8_sub(v128_t a, v128_t b) { return V(U16(a) - U16(b)); }
F v128_t wasm_i16x8_mul(v128_t a, v128_t b) { return V(U16(a) * U16(b)); }
F v128_t wasm_i32x4_add(v128_t a, v128_t b) { return V(U32(a) + U32(b)); }
F v128_t wasm_i8x16_sub(v128_t a, v128_t b) { return V(U8(a) - U8(b)); }
F v128_t wasm_i16x8_shl(v128_t a, int n) { return V(U16(a) << (n & 15)); }
F v128_t wasm_i16x8_shr(v128_t a, int n) { return V(S16(a) >> (n & 15)); }
F v128_t wasm_u16x8_shr(v128_t a, int n) { return V(U16(a) >> (n & 15)); }
F v128_t wasm_i32x4_shr(v128_t a, int n) { return a >> (n & 31); }
F v128_t wasm_u32x4_shr(v128_t a, int n) { return V(U32(a) >> (n & 31)); }
F v128_t wasm_i16x8_abs(v128_t a) { v128_t s = wasm_i16x8_shr(a, 15); return wasm_i16x8_sub(a ^ s, s); }
F v128_t wasm_i16x8_ne(v128_t a, v128_t b) { return V(S16(a) != S16(b)); }
#define wasm_i16x8_extract_lane(a, l) ((int16_t)(S16(a))[l])
#define wasm_i32x4_extract_lane(a, l) ((a)[l])
F v128_t repl16(v128_t a, int l, int16_t x) { s16v r = S16(a); r[l] = x; return V(r); }
#define wasm_i16x8_replace_lane(a, l, x) repl16(a, l, x)
F int32_t satS(int32_t x, int32_t lo, int32_t hi) { return x < lo ? lo : x > hi ? hi : x; }
F v128_t wasm_i16x8_narrow_i32x4(v128_t a, v128_t b) { s16v r; for (int i = 0; i < 4; i++) { r[i] = (int16_t)satS(a[i], -32768, 32767); r[i + 4] = (int16_t)satS(b[i], -32768, 32767); } return V(r); }
F v128_t wasm_u16x8_narrow_i32x4(v128_t a, v128_t b) { u16v r; for (int i = 0; i < 4; i++) { r[i] = (uint16_t)satS(a[i], 0, 65535); r[i + 4] = (uint16_t)satS(b[i], 0, 65535); } return V(r); }
F v128_t wasm_i8x16_narrow_i16x8(v128_t a, v128_t b) { s8v r; for (int i = 0; i < 8; i++) { r[i] = (int8_t)satS(S16(a)[i], -128, 127); r[i + 8] = (int8_t)satS(S16(b)[i], -128, 127); } return V(r); }
F v128_t wasm_u8x16_narrow_i16x8(v128_t a, v128_t b) { u8v r; for (int i = 0; i < 8; i++) { r[i] = (uint8_t)satS(S16(a)[i], 0, 255); r[i + 8] = (uint8_t)satS(S16(b)[i], 0, 255); } return V(r); }
#define wasm_i16x8_shuffle(a, b, ...) V(__builtin_shuffle(S16(a), S16(b), ((s16v){ __VA_ARGS__ })))
#define wasm_i32x4_shuffle(a, b, ...) __builtin_shuffle(a, b, ((v128_t){ __VA_ARGS__ }))
#define wasm_i64x2_shuffle(a, b, ...) V(__builtin_shuffle((s64v)(a), (s64v)(b), ((s64v){ __VA_ARGS__ })))
#define wasm_i8x16_shuffle(a, b, ...) V(__builtin_shuffle(U8(a), U8(b), ((u8v){ __VA_ARGS__ })))
F v128_t wasm_i32x4_dot_i16x8(v128_t a, v128_t b) { v128_t r; for (int i = 0; i < 4; i++) r[i] = (int32_t)((uint32_t)(S16(a)[2 * i] * S16(b)[2 * i]) + (uint32_t)(S16(a)[2 * i + 1] * S16(b)[2 * i + 1])); return r; }
F int wasm_i8x16_all_true(v128_t a) { for (int i = 0; i < 16; i++) if (!U8(a)[i]) return 0; return 1; }
F uint32_t wasm_i8x16_bitmask(v128_t a) { uint32_t m = 0; for (int i = 0; i < 16; i++) m |= (uint32_t)(U8(a)[i] >> 7) << i; return m; }
F v128_t wasm_u16x8_extend_low_u8x16(v128_t a) { u16v r; for (int i = 0; i < 8; i++) r[i] = U8(a)[i]; return V(r); }
F v128_t wasm_u16x8_extend_high_u8x16(v128_t a) { u16v r; for (int i = 0; i < 8; i++) r[i] = U8(a)[i + 8]; return V(r); }
F v128_t wasm_u16x8_extadd_pairwise_u8x16(v128_t a) { u16v r; for (int i = 0; i < 8; i++) r[i] = (uint16_t)(U8(a)[2 * i] + U8(a)[2 * i + 1]); return V(r); }
F v128_t wasm_u32x4_extadd_pairwise_u16x8(v128_t a) { u32v r; for (int i = 0; i < 4; i++) r[i] = (uint32_t)U16(a)[2 * i] + U16(a)[2 * i + 1]; return V(r); }
F v128_t wasm_u32x4_extmul_low_u16x8(v128_t a, v128_t b) { u32v r; for (int i = 0; i < 4; i++) r[i] = (uint32_t)U16(a)[i] * U16(b)[i]; return V(r); }
F v128_t wasm_u32x4_extmul_high_u16x8(v128_t a, v128_t b) { u32v r; for (int i = 0; i < 4; i++) r[i] = (uint32_t)U16(a)[i + 4] * U16(b)[i + 4]; return V(r); }
F v128_t wasm_u16x8_max(v128_t a, v128_t b) { u16v x = U16(a), y = U16(b), r; for (int i = 0; i < 8; i++) r[i] = x[i] > y[i] ? x[i] : y[i]; return V(r); }
F v128_t wasm_u8x16_avgr(v128_t a, v128_t b) { u8v r; for (int i = 0; i < 16; i++) r[i] = (uint8_t)((U8(a)[i] + U8(b)[i] + 1) >> 1); return V(r); }
F v128_t wasm_u8x16_sub_sat(v128_t a, v128_t b) { u8v r; for (int i = 0; i < 16; i++) { int d = U8(a)[i] - U8(b)[i]; r[i] = (uint8_t)(d < 0 ? 0 : d); } return V(r); }
#undef F
