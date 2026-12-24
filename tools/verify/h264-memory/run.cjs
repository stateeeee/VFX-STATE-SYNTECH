/*
 * The memory of the app's own H.264 encoder: tools/h264/syn-h264.c built as a normal program with AddressSanitizer and
 * UndefinedBehaviorSanitizer, and called exactly as syn-h264.js calls it (sizes from 2x2 to 4096x2304, 1 and 8 bands, noise, checkers…).
 *
 *   node tools/verify/h264-memory/run.cjs            about a minute (small sizes with two quantizers, 1080p with one)
 *   node tools/verify/h264-memory/run.cjs --full     every size with six quantizers, many minutes
 *
 * PASS = no read or write outside a buffer, and the same bytes out whatever was in the memory before. Needs gcc or clang on Linux
 * or macOS; without one it says SKIP and ends well. shim.h = the WASM SIMD instructions as plain C; fuzz.c = the cases.
 */
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const SRC = path.join(__dirname, '..', '..', 'h264', 'syn-h264.c'), DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'syn-h264-memory-')), FULL = process.argv.includes('--full');
const end = (code, text) => { console.log(text); fs.rmSync(DIR, { recursive: true, force: true }); process.exit(code); };
const cc = [process.env.CC, 'gcc', 'clang', 'cc'].find((c) => c && spawnSync(c, ['--version']).status === 0);
if (!cc || process.platform === 'win32') end(0, 'SKIP  the memory check needs gcc or clang (Linux, macOS): not found here');

/* the shipped source, with its allocator replaced: every buffer becomes its own guarded block */
let code = fs.readFileSync(SRC, 'utf8');
const swap = (what, from, to) => { if (code.split(from).length !== 2) end(1, `FAIL  syn-h264.c changed (${what} found ${code.split(from).length - 1} times): bring run.cjs up to date`); code = code.replace(from, () => to); };
swap('the SIMD header', '#include <wasm_simd128.h>', '#include "shim.h"');
swap('EXPORT', '#define EXPORT(n) __attribute__((export_name(#n)))', '#define EXPORT(n)');
swap('the heap base', 'extern u8 __heap_base;', 'static u8 *blk[32]; static int blkN; static void freeAll(void) { while (blkN) free(blk[--blkN]); }');
const m = code.match(/static u8 \*alloc\(u32 n\) \{[\s\S]*?\n\}/) || code.match(/static u8 \*alloc\(u32 n\)[^\n]*\n/);
if (!m) end(1, 'FAIL  syn-h264.c changed (alloc not found): bring run.cjs up to date');
swap('alloc', m[0], 'static int fillWith = 0;\nstatic u8 *alloc(u32 n) { u8 *p = blkN < 32 ? malloc(n) : 0; if (!p) return 0; memset(p, fillWith, n); blk[blkN++] = p; return p; }\n');
swap('the heap start', 'heapTop = (u32)&__heap_base;', 'freeAll(); heapTop = 0;');
fs.writeFileSync(path.join(DIR, 'enc.c'), code);
for (const f of ['fuzz.c', 'shim.h']) fs.copyFileSync(path.join(__dirname, f), path.join(DIR, f));
const exe = path.join(DIR, 'fuzz');
const b = spawnSync(cc, ['-O2', '-g', '-std=gnu11', '-w', '-fsanitize=address,undefined', '-fno-sanitize=alignment,shift-base', '-fno-sanitize-recover=undefined', '-o', exe, path.join(DIR, 'fuzz.c')], { encoding: 'utf8' });
if (b.status !== 0) end(/sanitize|asan|ubsan/i.test(b.stderr) && !/error: (?!.*sanitiz)/.test(b.stderr) ? 0 : 1, (/asan|ubsan/i.test(b.stderr) ? 'SKIP  this compiler has no sanitizers: ' : 'FAIL  build: ') + b.stderr.slice(0, 900));

/* from size, to size, quantizers, pictures (fuzz.c, tables S and Q) */
let bad = 0;
for (const a of FULL ? [[0, 13, 6, 7], [13, 16, 6, 7], [16, 17, 6, 7]] : [[0, 8, 2, 3], [14, 15, 1, 2]]) {
  const r = spawnSync(exe, a.map(String), { encoding: 'utf8', env: { ...process.env, ASAN_OPTIONS: 'detect_leaks=0' } });
  if (r.status !== 0) bad++;
  console.log(`${r.status === 0 ? 'PASS' : 'FAIL'}  ${(r.stdout || '').trim()}${r.status ? '\n' + (r.stderr || '').slice(0, 1500) : ''}`);
}
end(bad ? 1 : 0, bad ? `${bad} failed` : 'all passed');
