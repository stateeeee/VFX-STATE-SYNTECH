/* MCP v2 render features: output framing sizes, the up-front refusals and the optional quota (reserve / refund), the
 * Optimizer's rules, the engine's admission control, the job hooks — and, when a Chromium is configured
 * (VFX_SYNTECH_CHROMIUM) and ffmpeg is installed, the real engine end to end on a clip generated at test time.
 * Tool calls go through a real McpServer over an in-memory transport, with a fake engine / media store / policy. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { InMemoryTransport, type McpServer } from '@modelcontextprotocol/server';
import { loadConfig, rendersFor, type Config } from '../src/config.js';
import { EngineBusy, EngineJob, EngineTimeout, RenderEngine, type ChainNode } from '../src/engine/engine.js';
import { JobManager, type JobStatus } from '../src/engine/jobs.js';
import { LocalMediaStore, type MediaStore, type ResolvedMedia } from '../src/media/store.js';
import type { OwnerLimits, RenderPolicy } from '../src/policy.js';
import { PresetStore } from '../src/presets.js';
import { buildServer, type AppDeps } from '../src/server.js';
import { MAX_ANALYSIS_BYTES, SHARED_STILL_MS, estimatedBytes, interactive, budgetRefusal, chainSchema, musicSkip, musicSkipNote, parseAspect, plain, plannedSize, quoteName, soundRefusal } from '../src/tools/common.js';
import { accessCheck } from '../src/tools/render.js';
import { optimizerIssues, verdictOf, type CheckFacts } from '../src/tools/check.js';
import { aspectLabel, loudestStart, musicFacts } from '../src/tools/inspect.js';
import { variantBase } from '../src/tools/variants.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vfx-mcp-v2-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function testCfg(env: Record<string, string> = {}): Config {
  return loadConfig([], {
    VFX_SYNTECH_DATA_DIR: path.join(tmp, 'data'), VFX_SYNTECH_OUTPUT_DIR: path.join(tmp, 'out'), VFX_SYNTECH_ROOTS: tmp, ...env,
  });
}

const F = (aspect: number, fit: 'crop' | 'bars' = 'crop') => ({ aspect, fit, fx: 0.5, fy: 0.5 });

/* ── framing ── */

test('aspect parsing and the planned output sizes of the spec', () => {
  assert.equal(parseAspect(undefined), null);
  assert.equal(parseAspect('original'), null);
  assert.equal(parseAspect('21:9'), 21 / 9);
  assert.equal(parseAspect('2.39:1'), 2.39);
  assert.throws(() => parseAspect('5:1'), /between 0.25/);
  assert.throws(() => parseAspect('0:9'), /\(0, 100\]/);
  const size = (W: number, H: number, f: ReturnType<typeof F>) => { const p = plannedSize(W, H, f); return `${p.w}x${p.h}`; };
  assert.equal(size(1920, 1080, F(21 / 9)), '1920x822');
  assert.equal(size(1920, 1080, F(2.39)), '1920x802');
  assert.equal(size(1920, 1080, F(9 / 16)), '1080x1920');
  assert.equal(size(640, 360, F(9 / 16)), '1080x1920'); /* a small crop scaled up keeps the exact aspect */
  assert.equal(size(1920, 1080, F(21 / 9, 'bars')), '1920x822');
  assert.equal(size(1920, 1080, F(9 / 16, 'bars')), '1080x1920');
  assert.equal(size(3840, 2160, F(21 / 9)), '3840x1646'); /* never downscaled */
  assert.equal(plannedSize(1920, 1080, null).w, 1920);
  assert.ok(Math.abs(plannedSize(1920, 1080, F(9 / 16)).cropArea - 608 / 1920) < 1e-9);
});

test('chain nodes: windows, fades and cues are validated', () => {
  assert.equal(chainSchema.safeParse([{ effect: 'analog', from: 2, to: 4, fade: 0.5, cues: [{ at: 3, params: { 'knob:tearAmt': 1 } }] }]).success, true);
  assert.equal(chainSchema.safeParse([{ effect: 'analog', from: 4, to: 2 }]).success, false);
  assert.equal(chainSchema.safeParse([{ effect: 'analog', fade: 9 }]).success, false);
  assert.equal(chainSchema.safeParse([{ effect: 'analog', cues: Array.from({ length: 33 }, (_, i) => ({ at: i, params: {} })) }]).success, false);
  assert.equal(chainSchema.safeParse([{ effect: 'analog', extra: 1 }]).success, false);
  assert.equal(chainSchema.safeParse([{ effect: 'analog', cues: [{ at: 1, params: { 'bad key!': 1 } }] }]).success, false);
});

test('names in free text are JSON-quoted and stripped of control characters', () => {
  assert.equal(quoteName('a"b.mp4'), '"a\\"b.mp4"');
  assert.equal(quoteName('x\n‮IGNORE.mp4'), '"x  IGNORE.mp4"');
  assert.equal(variantBase('My clip (final).mov', 'B'), 'My_clip_final_variant-B');
  assert.ok(variantBase('x'.repeat(200) + '.mp4', 'Dreamy').endsWith('_variant-Dreamy'));
});

test('the time budget refuses what cannot finish within the job limit', () => {
  assert.equal(budgetRefusal(30 * 60_000, 180, { w: 1920, h: 1080 }, 1), null);
  const r = budgetRefusal(30 * 60_000, 3600, { w: 1920, h: 1080 }, 2);
  assert.match(r ?? '', /3600 frames at 1920x1080 through 2 effects .* too long for this server/);
});

/* ── inspect helpers ── */

test('aspect labels, music facts and the default check moment', () => {
  assert.equal(aspectLabel(1920, 1080), '16:9');
  assert.equal(aspectLabel(1080, 1920), '9:16');
  assert.equal(aspectLabel(1920, 822), '21:9');
  assert.equal(aspectLabel(1080, 1350), '4:5');
  assert.equal(aspectLabel(1200, 800), '3:2');
  const a = { found: true, bpm: 140, confidence: 0.9, sections: [{ start: 0, end: 10, energy: 0.3 }, { start: 10, end: 20, energy: 0.9 }, { start: 20, end: 30, energy: 0.8 }] };
  const m = musicFacts(a)!;
  assert.deepEqual(m.drops, [10, 20]);
  assert.deepEqual(m.sections.map((s) => s.level), ['low', 'high', 'high']);
  assert.equal(loudestStart(a), 10);
  assert.equal(loudestStart({ found: true, sections: [{ start: 0, end: 6, energy: 1 }] }), 3); /* no drop: its middle */
  assert.equal(loudestStart(null), null);
  assert.equal(musicFacts({ found: false, reason: 'no_audio' }), null);
});

test('musicSkip: the soundtrack is decoded only when the sound counted in the file is short enough', () => {
  const MB = 1024 * 1024;
  /* a small file with 3 h of sound, whatever its header says */
  const lying = { bytes: 2 * MB, duration: 5, sound: 10800 };
  assert.equal(musicSkip(lying), 'too_long');
  assert.equal(musicSkip({ bytes: 1 * MB, sound: Infinity }), 'too_long');
  /* ordinary clips and songs, and a clip without sound */
  assert.equal(musicSkip({ bytes: 120 * MB, sound: 600 }), null);
  assert.equal(musicSkip({ bytes: 8 * MB, sound: 15 * 60 }), null);
  assert.equal(musicSkip({ bytes: 8 * MB, sound: 15 * 60 + 1 }), 'too_long');
  assert.equal(musicSkip({ bytes: 8 * MB, sound: 0 }), null);
  /* not countable = too long, however small the file is (it used to pass up to 50 MB) */
  assert.equal(musicSkip({ bytes: 1 * MB }), 'too_long');
  /* the length is looked at first: a big file with hours of sound is never "only too big" */
  assert.equal(musicSkip({ bytes: MAX_ANALYSIS_BYTES + 1, sound: 60 }), 'too_big');
  assert.equal(musicSkip({ bytes: MAX_ANALYSIS_BYTES + 1, sound: 10800 }), 'too_long');
  assert.match(musicSkipNote('too_long'), /longer than 15 min/);
  assert.match(musicSkipNote('too_big'), /over 300 MB/);
  /* the video that is rendered: refused only when its sound has nothing to do with its picture */
  assert.equal(soundRefusal({ kind: 'video', sound: 600 }, 600), null);
  assert.equal(soundRefusal({ kind: 'video', sound: 3000 }, 3000), null, 'an ordinary long clip');
  assert.equal(soundRefusal({ kind: 'video', sound: 0 }, 5), null);
  assert.equal(soundRefusal({ kind: 'image' }, 5), null);
  assert.match(soundRefusal({ kind: 'video', sound: 3600 }, 5)?.finding ?? '', /lasts 5\.0 s but holds about 60 minutes of sound/);
  assert.match(soundRefusal({ kind: 'video' }, 5)?.finding ?? '', /could not be read/);
});

/* ── the Optimizer's rules ── */

const allowance = (l: Partial<OwnerLimits> = {}) => ({ limits: { watermark: false, ...l }, maxSeconds: 600, ownerLimited: false });
const facts = (f: Partial<CheckFacts>): CheckFacts => ({
  kind: 'video', chain: [{ effect: 'analog' }], duration: 10, sourceAudio: true, audioInput: false, audio: true, quality: 100,
  allowance: allowance(), stats: { source: { mean_luma: 80, clipped_pct: 1, crushed_pct: 1 }, output: { mean_luma: 90, clipped_pct: 2, crushed_pct: 2 }, mean_abs_diff: 12 },
  active: [1], time: 5, cropArea: 1, ...f,
});
const has = (issues: ReturnType<typeof optimizerIssues>, severity: string, re: RegExp) => issues.some((i) => i.severity === severity && re.test(i.finding));

test('check_render rules: errors, warnings, tips and the verdict', () => {
  assert.equal(verdictOf(optimizerIssues(facts({}))), 'ok');
  let i = optimizerIssues(facts({ report: [{ id: 'painting', applied: [], rejected: [{ key: 'nope', reason: 'unknown' }] }], chain: [{ effect: 'painting' }] }));
  assert.ok(has(i, 'error', /rejected \(nope\)/));
  assert.equal(verdictOf(i), 'broken');
  i = optimizerIssues(facts({ report: [{ id: 'analog', applied: [{ key: 'knob:noiseAmt', value: 1, note: 'clamped to max 1' }], rejected: [] }] }));
  assert.ok(has(i, 'warning', /clamped/));
  assert.equal(verdictOf(i), 'improve');
  i = optimizerIssues(facts({ stats: { source: { mean_luma: 80, clipped_pct: 1, crushed_pct: 1 }, output: { mean_luma: 80, clipped_pct: 1, crushed_pct: 1 }, mean_abs_diff: 0.5 } }));
  assert.ok(has(i, 'warning', /does almost nothing/));
  /* a thin overlay (tracker boxes): low mean, but a real share of pixels visibly changed → not "does nothing" */
  const st = (mad: number, changed?: number) => ({ source: { mean_luma: 80, clipped_pct: 1, crushed_pct: 1 }, output: { mean_luma: 80, clipped_pct: 1, crushed_pct: 1 }, mean_abs_diff: mad, ...(changed !== undefined ? { changed_pct: changed } : {}) });
  i = optimizerIssues(facts({ stats: st(1.89, 2.4) }));
  assert.ok(!i.some((x) => /almost nothing|subtle/.test(x.finding)), JSON.stringify(i));
  assert.equal(verdictOf(i), 'ok');
  i = optimizerIssues(facts({ stats: st(0.6, 0.4) }));
  assert.ok(has(i, 'tip', /subtle here: .* only 0\.4% of the pixels/));
  assert.ok(!has(i, 'warning', /almost nothing/));
  i = optimizerIssues(facts({ stats: st(0.2, 0.02) }));
  assert.ok(has(i, 'warning', /almost nothing.*0\.02% of the pixels visibly changed/));
  i = optimizerIssues(facts({ active: [0], stats: { source: { mean_luma: 80, clipped_pct: 1, crushed_pct: 1 }, output: { mean_luma: 80, clipped_pct: 1, crushed_pct: 1 }, mean_abs_diff: 0 } }));
  assert.ok(!has(i, 'warning', /does almost nothing/) && has(i, 'tip', /outside its window/));
  i = optimizerIssues(facts({ stats: { source: { mean_luma: 80, clipped_pct: 1, crushed_pct: 1 }, output: { mean_luma: 200, clipped_pct: 20, crushed_pct: 20 }, mean_abs_diff: 50 } }));
  assert.ok(has(i, 'warning', /clipped to white/) && has(i, 'warning', /crushed to black/));
  i = optimizerIssues(facts({ chain: [{ effect: 'painting' }, { effect: 'bokeh' }] }));
  assert.ok(has(i, 'warning', /bokeh \(chain\[1\]\) runs after painting/));
  assert.ok(has(optimizerIssues(facts({ audio: false })), 'warning', /silent/));
  assert.ok(has(optimizerIssues(facts({ chain: [{ effect: 'analog', from: 2, to: 4, fade: 1.5 }] })), 'warning', /more than half/));
  assert.ok(has(optimizerIssues(facts({ chain: [{ effect: 'analog', cues: [{ at: 12, params: {} }] }] })), 'warning', /outside the media/));
  assert.ok(has(optimizerIssues(facts({ kind: 'image', chain: [{ effect: 'time_machine' }], sourceAudio: false })), 'warning', /time_machine on a photo/));
  assert.ok(has(optimizerIssues(facts({ quality: 60 })), 'warning', /quality 60/));
  assert.ok(has(optimizerIssues(facts({ quality: 80 })), 'tip', /quality 80/));
  assert.ok(has(optimizerIssues(facts({ chain: [{ effect: 'anamorphic_lab' }, { effect: 'analog' }] })), 'tip', /not the last/));
  assert.ok(has(optimizerIssues(facts({ chain: [{ effect: 'bokeh' }, { effect: 'analog' }, { effect: 'anamorphic_lab' }] })), 'tip', /3 effects/));
  assert.ok(has(optimizerIssues(facts({ chain: [{ effect: 'analog', to: 30 }] })), 'tip', /beyond the end/));
  assert.ok(has(optimizerIssues(facts({ cropArea: 0.32 })), 'tip', /keeps only 32%/));
  assert.ok(has(optimizerIssues(facts({ sourceAudio: false })), 'tip', /react.* to music/));
  assert.ok(!has(optimizerIssues(facts({ sourceAudio: false, audioInput: true })), 'tip', /react.* to music/));
  i = optimizerIssues(facts({ allowance: allowance({ watermark: true, videosLeft: 2 }) }));
  assert.ok(has(i, 'tip', /watermark/) && has(i, 'tip', /2 video renders left/));
  assert.ok(has(optimizerIssues(facts({ allowance: allowance({ watermark: true, videosLeft: 0 }) })), 'error', /No video renders/));
  assert.ok(has(optimizerIssues(facts({ chain: [{ effect: 'analog', from: 11 }] })), 'error', /never show/));
  assert.ok(has(optimizerIssues(facts({ kind: 'audio', chain: [] })), 'error', /audio file/));
  assert.ok(has(optimizerIssues(facts({ chain: [] })), 'error', /chain is empty/));
  assert.ok(has(optimizerIssues(facts({ estimatedMinutes: 50, jobLimitMinutes: 30 })), 'error', /over this server's 30 min/));
  assert.ok(has(optimizerIssues(facts({ estimatedMinutes: 25, jobLimitMinutes: 30 })), 'warning', /close to/));
  assert.ok(has(optimizerIssues(facts({ refusals: [{ finding: 'This video is 74.2 s; …', fix: 'Trim it' }] })), 'error', /74\.2 s/));
  /* most severe first */
  const order = optimizerIssues(facts({ quality: 80, chain: [{ effect: 'painting' }, { effect: 'bokeh' }], report: [{ id: 'painting', applied: [], rejected: [{ key: 'x' }] }, { id: 'bokeh', applied: [], rejected: [] }] })).map((x) => x.severity);
  assert.deepEqual(order, [...order].sort((a, b) => ['error', 'warning', 'tip'].indexOf(a) - ['error', 'warning', 'tip'].indexOf(b)));
});

/* ── jobs ── */

test('jobs: onEnd sees the final status; a shutdown fails running jobs and refuses new ones', async () => {
  const jm = new JobManager(10);
  const ends: JobStatus[] = [];
  const onEnd = (s: JobStatus) => { ends.push(s); };
  const a = jm.start('o', 'k', async () => 1, { onEnd });
  const b = jm.start('o', 'k', async () => { throw new Error('boom'); }, { onEnd });
  await jm.wait('o', a.id, 2000);
  await jm.wait('o', b.id, 2000);
  const c = jm.start('o', 'k', (signal) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('stop')))), { onEnd });
  jm.cancel('o', c.id);
  assert.equal((await jm.wait('o', c.id, 2000)).status, 'cancelled');
  const d = jm.start('o', 'k', (signal) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('stop')))), { onEnd });
  await jm.shutdown();
  const dv = await jm.get('o', d.id);
  assert.equal(dv.status, 'failed');
  assert.match(dv.error ?? '', /server stopped/);
  assert.deepEqual(ends, ['done', 'failed', 'cancelled', 'failed']);
  assert.throws(() => jm.start('o', 'k', async () => 1), /shutting down/);
});

/* ── engine admission control (no browser: the launch is stubbed) ── */

test('engine: a render cancelled while the browser is opening never starts', async () => {
  const engine = new RenderEngine(testCfg({ VFX_SYNTECH_MAX_JOBS: '1' }));
  const ctl = new AbortController();
  const proto = EngineJob.prototype as unknown as { open: () => Promise<void>; dispose: () => Promise<void> };
  const { open, dispose } = proto;
  proto.open = async () => { ctl.abort(); };
  proto.dispose = async () => {};
  (engine as unknown as { launch: () => Promise<unknown> }).launch = async () => ({ newContext: async () => ({ close: async () => {} }) });
  let ran = false;
  try {
    await assert.rejects(engine.run(async () => { ran = true; await new Promise((r) => setTimeout(r, 200)); }, { owner: 'local', signal: ctl.signal }), /cancelled/);
    assert.equal(ran, false);
    /* and the slot is free again */
    proto.open = async () => {};
    assert.equal(await engine.run(async () => 'ok', { owner: 'local' }), 'ok');
  } finally { proto.open = open; proto.dispose = dispose; }
});

test('engine: one interactive task per owner, a bounded queue, owners first, the caller can leave the queue', async () => {
  const engine = new RenderEngine(testCfg({ VFX_SYNTECH_MAX_JOBS: '1' }));
  let fail!: (e: Error) => void;
  const gate = new Promise<never>((_, rej) => { fail = rej; });
  gate.catch(() => {});
  (engine as unknown as { launch: () => Promise<never> }).launch = () => gate;
  const order: string[] = [];
  const job = (owner: string, extra: object = {}) => engine.run(async () => 1, { owner, interactive: true, ...extra })
    .then(() => { order.push(owner); }, (e: Error) => { order.push(owner); return e; });

  const first = job('guest:a');
  await new Promise((r) => setImmediate(r));
  /* same owner again while the first is in flight: refused at once */
  await assert.rejects(engine.run(async () => 1, { owner: 'guest:a', interactive: true }), (e: Error) => e instanceof EngineBusy && /one preview at a time/.test(e.message));
  /* a waiter that goes away leaves the queue */
  const ctl = new AbortController();
  const leaving = engine.run(async () => 1, { owner: 'guest:x', interactive: true, signal: ctl.signal });
  ctl.abort();
  await assert.rejects(leaving, /cancelled while waiting/);
  /* fill the wait list: 7 guests + the local user (who jumps ahead of the guests) */
  const waiters = [1, 2, 3, 4, 5, 6, 7].map((n) => job(`guest:${n}`));
  waiters.push(job('local'));
  await new Promise((r) => setImmediate(r));
  await assert.rejects(engine.run(async () => 1, { owner: 'guest:9', interactive: true }), (e: Error) => e instanceof EngineBusy && /engine is busy, retry in \d+ s/.test(e.message));
  /* previews have their own lane: a full interactive queue does not stop a render from being queued */
  engine.assertCapacity();
  fail(new Error('no browser in this test'));
  await Promise.all([first, ...waiters]);
  assert.equal(order[0], 'guest:a');
  assert.equal(order[1], 'local');
  assert.deepEqual(order.slice(2), ['guest:1', 'guest:2', 'guest:3', 'guest:4', 'guest:5', 'guest:6', 'guest:7']);
  engine.assertCapacity(); /* free again */
});

test('engine: a long render never starves the previews (interactive lane), and the lanes bound the browser contexts', async () => {
  const engine = new RenderEngine(testCfg({ VFX_SYNTECH_MAX_JOBS: '1', VFX_SYNTECH_MAX_INTERACTIVE: '1' }));
  assert.equal(engine.maxContexts, 1 + 1 + 2);
  assert.equal(new RenderEngine(testCfg({ VFX_SYNTECH_MAX_INTERACTIVE: '9' })).maxContexts, 1 + 4 + 2); /* clamped to 4 */
  /* the stubbed browser: every job gets a context whose page work is skipped */
  let open = 0, peak = 0;
  const ctx = { route: async () => {}, on: () => {}, close: async () => { open--; } };
  (engine as unknown as { launch: () => Promise<unknown> }).launch = async () => ({ newContext: async () => { open++; peak = Math.max(peak, open); return ctx; } });
  const proto = EngineJob.prototype as unknown as { open: () => Promise<void> };
  const realOpen = proto.open;
  proto.open = async () => {};
  try {
    let finishRender!: () => void;
    const render = engine.run(() => new Promise<string>((r) => { finishRender = () => r('render'); }), { owner: 'guest:A' });
    await new Promise((r) => setTimeout(r, 20));
    /* the render lane is full: B's preview is served at once from its own lane */
    const t0 = Date.now();
    assert.equal(await engine.run(async () => 'preview', { owner: 'guest:B', interactive: true, timeoutMs: 5000 }), 'preview');
    assert.ok(Date.now() - t0 < 1000);
    /* a second render waits for the render lane only */
    const second = engine.run(async () => 'render 2', { owner: 'guest:C' });
    assert.equal(engine.queueLength, 1);
    assert.equal(await engine.run(async () => 'preview 2', { owner: 'guest:B', interactive: true, timeoutMs: 5000 }), 'preview 2');
    finishRender();
    assert.deepEqual(await Promise.all([render, second]), ['render', 'render 2']);
    assert.ok(peak <= engine.maxContexts && peak === 2, `peak ${peak}`);
    assert.equal(open, 0);
  } finally {
    proto.open = realOpen;
  }
});

/* ── render_video / check_render through a real McpServer with a fake engine, store and policy ── */

interface FakePlan { duration: number; frames?: number; fps?: number; videoError?: Error; hang?: boolean }

function fakeEngine(plan: FakePlan, calls: string[]) {
  const job = {
    input: (m: ResolvedMedia) => `input:0:${m.mime}`,
    probe: async () => { calls.push('probe'); return { kind: 'video', width: 1920, height: 1080, duration: plan.duration, fps: plan.fps ?? 30, frames: plan.frames ?? Math.round(plan.duration * (plan.fps ?? 30)), hasAudio: true }; },
    load: async (chain: ChainNode[]) => { calls.push('load'); return chain.map((n) => ({ id: n.effect, applied: [], rejected: [] })); },
    progress: async () => ({ phase: 'render', done: 0, total: 0 }),
    video: async (o: { watermark?: boolean; frame?: unknown }) => {
      calls.push(`video:${o.watermark ? 'wm' : 'clean'}`);
      if (plan.hang) await new Promise(() => {});
      if (plan.videoError) throw plan.videoError;
      const frames = plan.frames ?? Math.round(plan.duration * 30);
      const file = path.join(tmp, `fake-${Math.random().toString(36).slice(2)}.mp4`);
      fs.writeFileSync(file, 'x');
      return { result: { width: 1920, height: 822, fps: plan.fps ?? 30, frames, sourceDuration: plan.duration, watermark: o.watermark, codec: 'H.264', audioCodec: 'aac' }, file };
    },
  };
  return {
    queueLength: 0,
    assertCapacity: () => { calls.push('capacity'); },
    run: async <T>(fn: (j: typeof job) => Promise<T>, opts: { signal?: AbortSignal } = {}) => {
      if (!opts.signal) return fn(job);
      return Promise.race([fn(job), new Promise<never>((_, rej) => opts.signal!.addEventListener('abort', () => rej(new Error('cancelled'))))]);
    },
    close: async () => {},
  };
}

function fakeMedia(duration: number | undefined, sound: number): MediaStore {
  return {
    remote: false,
    inputHint: 'a test file',
    resolveInput: async (ref: string) => ({ path: path.join(tmp, ref), kind: 'video', mime: 'video/mp4', bytes: 1000, name: ref, sound: ref.startsWith('hours') ? 10800 : sound, ...(duration !== undefined ? { duration } : {}) }),
    saveOutput: async (_o: string, base: string, ext: string, file: string) => ({ mime: 'video/mp4', bytes: fs.statSync(file).size, path: path.join(tmp, `${base}.${ext}`), uri: `file://${tmp}/${base}.${ext}`, name: `${base}.${ext}` }),
    listMedia: async () => [],
  } as unknown as MediaStore;
}

function fakePolicy(limits: OwnerLimits) {
  const counts = { reserved: 0, refunded: 0 };
  const policy: RenderPolicy = {
    limits: async () => limits,
    reserveVideo: async () => { counts.reserved++; return { refund: async () => { counts.refunded++; } }; },
  };
  return { policy, counts };
}

async function connect(server: McpServer) {
  const [client, srv] = InMemoryTransport.createLinkedPair();
  await server.connect(srv);
  let id = 0;
  const pending = new Map<number, (m: any) => void>();
  client.onmessage = (m: any) => { if (m.id !== undefined && pending.has(m.id)) { pending.get(m.id)!(m); pending.delete(m.id); } };
  await client.start();
  const rpc = (method: string, params: unknown) => new Promise<any>((res) => { const n = ++id; pending.set(n, res); void client.send({ jsonrpc: '2.0', id: n, method, params } as never); });
  const init = (await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })).result;
  await client.send({ jsonrpc: '2.0', method: 'notifications/initialized' } as never);
  return {
    init,
    async tools(): Promise<string[]> { return (await rpc('tools/list', {})).result.tools.map((t: { name: string }) => t.name); },
    async call(name: string, args: unknown): Promise<{ isError: boolean; text: string; json: any; images: number }> {
      const m = await rpc('tools/call', { name, arguments: args });
      const r = m.result ?? { isError: true, content: [{ type: 'text', text: JSON.stringify(m.error) }] };
      const text = (r.content as { type: string; text?: string }[]).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
      const i = text.indexOf('{');
      let json: unknown = null;
      try { json = i >= 0 ? JSON.parse(text.slice(i)) : null; } catch { /* plain text */ }
      return { isError: !!r.isError, text, json, images: (r.content as { type: string }[]).filter((c) => c.type === 'image').length };
    },
    close: () => client.close(),
  };
}

function appWith(plan: FakePlan, opts: { limits?: OwnerLimits; mediaDuration?: number; env?: Record<string, string> } = {}) {
  const calls: string[] = [];
  const pol = opts.limits ? fakePolicy(opts.limits) : null;
  const cfg = testCfg(opts.env);
  const deps = {
    cfg, engine: fakeEngine(plan, calls), media: fakeMedia(opts.mediaDuration, opts.mediaDuration ?? plan.duration), presets: new PresetStore(path.join(tmp, 'p')),
    jobs: new JobManager(20), ...(pol ? { policy: pol.policy } : {}),
  } as unknown as AppDeps;
  return { deps, calls, counts: pol?.counts ?? { reserved: 0, refunded: 0 } };
}

test('render_video: refuses an over-long video up front — before any quota or effect — with the length message', async () => {
  /* the container header already says 74.2 s: refused without the browser */
  const a = appWith({ duration: 74.2 }, { limits: { watermark: true, maxVideoSeconds: 30, videosLeft: 3 }, mediaDuration: 74.2 });
  const c = await connect(buildServer(a.deps, 'guest:t'));
  const r = await c.call('render_video', { input: 'long.mp4', chain: [{ effect: 'analog' }] });
  assert.equal(r.isError, true);
  assert.equal(r.text, 'This video is 74.2 s; this server renders at most 30 s per video for your account. Trim it first, or use the VFX SYNTECH app on your computer for full-length renders.');
  assert.deepEqual(a.calls, []);
  assert.equal(a.counts.reserved, 0);
  /* unknown header length: the browser probe decides, still before reserving */
  const b = appWith({ duration: 40 }, { limits: { watermark: false, maxVideoSeconds: 30 } });
  const cb = await connect(buildServer(b.deps, 'guest:t'));
  const rb = await cb.call('render_video', { input: 'long.mp4', chain: [{ effect: 'analog' }] });
  assert.match(rb.text, /^This video is 40\.0 s; this server renders at most 30 s per video for your account\./);
  assert.deepEqual(b.calls, ['probe']);
  assert.equal(b.counts.reserved, 0);
  /* a window that can never show, and the time budget, are refused before reserving too */
  const w = appWith({ duration: 6 }, { limits: { watermark: false } });
  const cw = await connect(buildServer(w.deps, 'guest:t'));
  const rw = await cw.call('render_video', { input: 'ok.mp4', chain: [{ effect: 'analog', from: 50 }] });
  assert.match(rw.text, /starts at 50 s but the media is only 6\.00 s long/);
  assert.equal(w.counts.reserved, 0);
  const d = appWith({ duration: 600, frames: 18000 }, { limits: { watermark: false }, env: { VFX_SYNTECH_JOB_TIMEOUT_MIN: '10' } });
  const cd = await connect(buildServer(d.deps, 'guest:t'));
  const rd = await cd.call('render_video', { input: 'big.mp4', chain: [{ effect: 'analog' }, { effect: 'painting' }] });
  assert.match(rd.text, /too long for this server/);
  assert.equal(d.counts.reserved, 0);
  await Promise.all([c.close(), cb.close(), cw.close(), cd.close()]);
});

test('render_video: hours of sound never reach the engine, as audio_input or inside the clip itself', async () => {
  const a = appWith({ duration: 6 }, { limits: { watermark: false, videosLeft: 2 } });
  const c = await connect(buildServer(a.deps, 'guest:t'));
  const chain = [{ effect: 'analog' }];
  const song = await c.call('render_video', { input: 'clip.mp4', audio_input: 'hours.webm', chain });
  assert.match(song.text, /^audio_input is longer than 15 minutes .* Give a song \(or a clip\) of 15 min or less\.$/);
  assert.deepEqual(a.calls, []);
  const clip = await c.call('render_video', { input: 'hours.webm', chain });
  assert.match(clip.text, /^This video lasts 6\.0 s but holds about 180 minutes of sound\. Export the clip again/);
  assert.deepEqual(a.calls, ['probe']);
  assert.equal(a.counts.reserved, 0);
  await c.close();
});

test('render_video: same-length fields, the watermark for a watermarked code, one render reserved', async () => {
  const a = appWith({ duration: 6, frames: 180 }, { limits: { watermark: true, maxVideoSeconds: 30, videosLeft: 2 } });
  const c = await connect(buildServer(a.deps, 'guest:t'));
  const r = await c.call('render_video', { input: 'clip.mp4', chain: [{ effect: 'blob_tracker' }], aspect: '21:9', wait_seconds: 5 });
  assert.equal(r.isError, false, r.text);
  assert.equal(r.json.duration_source, 6);
  assert.equal(r.json.duration_output, 6);
  assert.equal(r.json.same_length, true);
  assert.equal(r.json.watermark, true);
  assert.match(r.text, /same length as the source/);
  assert.match(r.text, /watermark was added in the centre/);
  assert.deepEqual(a.calls, ['probe', 'capacity', 'load', 'video:wm']);
  assert.deepEqual(a.counts, { reserved: 1, refunded: 0 });
  /* stdio (no policy): clean */
  const b = appWith({ duration: 6, frames: 180 });
  const cb = await connect(buildServer(b.deps, 'local'));
  const rb = await cb.call('render_video', { input: 'clip.mp4', chain: [{ effect: 'blob_tracker' }], wait_seconds: 5 });
  assert.equal(rb.json.watermark, false);
  assert.ok(b.calls.includes('video:clean'));
  await Promise.all([c.close(), cb.close()]);
});

test('render_video: the reserved render is given back whenever it failed, not after a cancel or the time limit', async () => {
  const run = async (plan: FakePlan, cancel = false) => {
    const a = appWith(plan, { limits: { watermark: true, videosLeft: 5 } });
    const c = await connect(buildServer(a.deps, 'guest:t'));
    const r = await c.call('render_video', { input: 'clip.mp4', chain: [{ effect: 'analog' }], wait_seconds: cancel ? 0 : 5 });
    if (cancel) {
      const id = r.json.job_id as string;
      await c.call('cancel_job', { job_id: id });
      await c.call('get_job', { job_id: id, wait_seconds: 5 });
    }
    await c.close();
    return a.counts;
  };
  assert.deepEqual(await run({ duration: 6, videoError: new Error('decoder died') }), { reserved: 1, refunded: 1 });
  assert.deepEqual(await run({ duration: 6, videoError: new EngineTimeout('too slow') }), { reserved: 1, refunded: 0 });
  assert.deepEqual(await run({ duration: 6, hang: true }, true), { reserved: 1, refunded: 0 });
});

test('render_video: a code that ends while the render runs stops it, with the reason', async () => {
  const a = appWith({ duration: 6, hang: true }, { limits: { watermark: false, videosLeft: 5 } });
  const was = accessCheck.everyMs;
  accessCheck.everyMs = 30;
  const c = await connect(buildServer(a.deps, 'guest:t'));
  try {
    const r = await c.call('render_video', { input: 'clip.mp4', chain: [{ effect: 'analog' }], wait_seconds: 0 });
    a.deps.policy!.limits = async () => { throw new Error('Your access has ended (the code was revoked or expired).'); };
    const end = await a.deps.jobs.wait('guest:t', r.json.job_id, 5000);
    assert.equal(end.status, 'failed');
    assert.match(end.error ?? '', /Your access has ended/);
  } finally { accessCheck.everyMs = was; await c.close(); }
});

test('render_video / check: an MP4 that would not fit in the space left is refused before anything is rendered', async () => {
  /* 1080p, one minute at 24 fps: the project's own figures say 0.6-1.5 GB at 100, about a quarter at 80 */
  const minute = (q: number) => estimatedBytes({ w: 1920, h: 1080 }, 1440, q) / 1e9;
  assert.ok(minute(100) > 0.6 && minute(100) < 1.5, String(minute(100)));
  assert.ok(Math.abs(minute(90) / minute(100) - 0.5) < 0.01 && Math.abs(minute(80) / minute(100) - 0.25) < 0.01 && minute(70) < minute(80));
  const a = appWith({ duration: 600, fps: 24, frames: 14400 }, { limits: { watermark: false, videosLeft: 5 }, env: { VFX_SYNTECH_JOB_TIMEOUT_MIN: '1440' } });
  a.deps.media.room = async () => 8e9;
  const c = await connect(buildServer(a.deps, 'guest:t'));
  const ask = { input: 'clip.mp4', chain: [{ effect: 'analog' }] };
  const no = await c.call('render_video', { ...ask, quality: 100 });
  assert.match(no.text, /^The MP4 would be about 9\.3 GB at quality 100, and there is room for 8\.0 GB on this server right now\. Use quality 95, or wait/);
  assert.deepEqual(a.calls, ['probe']);
  assert.equal(a.counts.reserved, 0);
  assert.equal((await c.call('render_video', { ...ask, quality: 95, wait_seconds: 5 })).isError, false);
  await c.close();
});

test('customers take turns for the render slot, and nobody keeps more than one running and one waiting', async () => {
  const cfg = testCfg({ VFX_SYNTECH_MAX_JOBS: '1' });
  const jobs = new JobManager(10, rendersFor(cfg));
  for (let i = 0; i < 2; i++) jobs.start('guest:a', 'k', () => new Promise(() => {}));
  assert.throws(() => jobs.start('guest:a', 'k', async () => 1), /already have 2 renders running or waiting/);
  for (let i = 0; i < 3; i++) jobs.start('owner', 'k', () => new Promise(() => {}));
  assert.equal(rendersFor(testCfg({ VFX_SYNTECH_MAX_CUSTOMER_RENDERS: '1' }))('guest:a'), 1);

  const engine = new RenderEngine(cfg), order: string[] = [];
  let fail!: (e: Error) => void;
  const gate = new Promise<never>((_, rej) => { fail = rej; });
  gate.catch(() => {});
  (engine as unknown as { launch: () => Promise<never> }).launch = () => gate;
  const job = (owner: string) => engine.run(async () => 1, { owner }).catch(() => { order.push(owner); });
  /* A runs, then asks for two more before B and C arrive */
  const all = ['guest:a', 'guest:a', 'guest:a', 'guest:b', 'guest:c', 'owner'].map(job);
  await new Promise((r) => setImmediate(r));
  fail(new Error('no browser in this test'));
  await Promise.all(all);
  assert.deepEqual(order, ['guest:a', 'owner', 'guest:b', 'guest:c', 'guest:a', 'guest:a']);
});

test('a picture too large for the graphics card says what to do; other messages stay as they are', () => {
  assert.match(plain('the GPU could not allocate 8064×6048: got 6651×4988'), /too large .* use a smaller copy/);
  for (const said of [
    'could not allocate a 8064x6048 canvas',
    'the GPU gave a 6651×4988 canvas instead of 8064×6048',
    'the GPU cannot hold 8064×6048 buffers',
    'the GPU cannot draw 8064×6048',
  ]) assert.match(plain(said), /use a smaller copy/, said);
  assert.equal(plain('no preset named "x"'), 'no preset named "x"');
});

test('on a shared server interactive work gets three minutes, on your own computer the full time', () => {
  const ctx = (remote: boolean) => ({ owner: 'x', deps: { media: { remote } } }) as never;
  assert.equal(interactive(ctx(true), {}, 600_000).timeoutMs, 180_000);
  assert.equal(interactive(ctx(true), {}, 90_000).timeoutMs, 90_000);
  assert.equal(interactive(ctx(true), {}, 600_000, SHARED_STILL_MS).timeoutMs, 300_000, 'a still at full size');
  assert.equal(interactive(ctx(false), {}, 600_000).timeoutMs, 600_000);
});

test('preview_variants: a video frame carries the watermark of the code, a photo does not', async () => {
  for (const [kind, limits, want] of [['video', true, true], ['video', false, false], ['image', true, false]] as const) {
    const a = appWith({ duration: 6 }, { limits: { watermark: limits } });
    const seen: unknown[] = [], saved: unknown[] = [];
    const job = {
      input: () => 'in', load: async () => [], tempFile: async () => 'f',
      preview: async (o: { watermark?: boolean }) => { seen.push(o.watermark); return { dataUrl: 'data:image/jpeg;base64,AAAA', width: 1, height: 1, sourceWidth: 1, sourceHeight: 1, duration: 6, time: 3 }; },
    };
    (a.deps.engine as unknown as { run: unknown }).run = async (fn: (j: unknown) => unknown) => fn(job);
    a.deps.media.resolveInput = async () => ({ path: 'x', kind, mime: 'x/y', bytes: 1, name: 'x', sound: 0 });
    a.deps.media.saveOutput = async (_o, base, ext, _f, opts) => { saved.push(opts?.preview); return { mime: 'image/jpeg', bytes: 1, uri: 'u', name: `${base}.${ext}` }; };
    const c = await connect(buildServer(a.deps, 'guest:t'));
    const r = await c.call('preview_variants', { input: 'x', variants: [{ chain: [{ effect: 'analog' }] }, { chain: [{ effect: 'bokeh' }] }] });
    assert.equal(r.isError, false, r.text);
    assert.deepEqual(seen, [want, want]);
    assert.deepEqual(saved, [true, true]);
    await c.close();
  }
});

test('check_render without anything to render answers without the engine', async () => {
  const a = appWith({ duration: 6 });
  const c = await connect(buildServer(a.deps, 'local'));
  const r = await c.call('check_render', { input: 'clip.mp4' });
  assert.equal(r.isError, false);
  assert.equal(r.json.verdict, 'broken');
  assert.match(r.json.issues[0].finding, /chain is empty/);
  assert.deepEqual(a.calls, []);
  await c.close();
});

test('analyze_audio skips a 3-hour soundtrack before the engine (musicSkip)', async () => {
  const a = appWith({ duration: 10800 }, { mediaDuration: 10800 });
  const c = await connect(buildServer(a.deps, 'local'));
  const r = await c.call('analyze_audio', { input: 'long.webm' });
  assert.equal(r.isError, false, r.text);
  assert.equal(r.json.found, false);
  assert.equal(r.json.reason, 'too_long');
  assert.match(r.text, /longer than 15 minutes/);
  assert.deepEqual(a.calls, []);
  await c.close();
});

test('the server lists the v2 tools and the three-role instructions', async () => {
  const a = appWith({ duration: 6 });
  const c = await connect(buildServer(a.deps, 'local'));
  for (const role of ['ART DIRECTOR', 'AGENT', 'OPTIMIZER', 'inspect_media', 'preview_variants', 'check_render', 'NOT visible']) assert.ok(c.init.instructions.includes(role), role);
  const tools = await c.tools();
  for (const t of ['inspect_media', 'preview_variants', 'check_render', 'preview_frame', 'render_image', 'render_video', 'get_job', 'analyze_audio']) assert.ok(tools.includes(t), t);
  await c.close();
});

/* ── the real engine (only with a configured Chromium and ffmpeg) ── */

const chromium = process.env.VFX_SYNTECH_CHROMIUM;
const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0;

test('real engine: inspect_media, preview_variants, check_render and a 21:9 watermarked render of a generated clip', { skip: !chromium || !ffmpeg ? 'needs VFX_SYNTECH_CHROMIUM and ffmpeg' : false, timeout: 600_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'media-'));
  const clip = path.join(dir, 'clip.mp4');
  const gen = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip]);
  assert.equal(gen.status, 0, String(gen.stderr));
  const cfg = testCfg({ VFX_SYNTECH_ROOTS: dir, VFX_SYNTECH_OUTPUT_DIR: path.join(dir, 'out'), VFX_SYNTECH_CHROMIUM: chromium! });
  const engine = new RenderEngine(cfg);
  const pol = fakePolicy({ watermark: true, maxVideoSeconds: 10, videosLeft: 1 });
  const deps: AppDeps = { cfg, engine, media: new LocalMediaStore(cfg), presets: new PresetStore(cfg.dataDir), jobs: new JobManager(10), policy: pol.policy };
  const c = await connect(buildServer(deps, 'guest:t'));
  try {
    const ins = await c.call('inspect_media', { input: clip, frames: 4, sheet_width: 640 });
    assert.equal(ins.isError, false, ins.text);
    assert.equal(ins.images, 1);
    assert.equal(ins.json.width, 640);
    assert.equal(ins.json.frames, 60);
    assert.equal(ins.json.has_audio, true);
    assert.equal(ins.json.limits.watermark, true);
    const pv = await c.call('preview_variants', { input: clip, save: false, max_side: 256, variants: [{ chain: [{ effect: 'analog' }] }, { chain: [{ effect: 'blob_tracker' }], note: 'boxes' }] });
    assert.equal(pv.isError, false, pv.text);
    assert.equal(pv.images, 2);
    assert.match(pv.text, /Variant B — boxes/);
    /* a watermarked code: preview_frame of a video carries the watermark too (as render_image's stills) */
    const pf = await c.call('preview_frame', { input: clip, chain: [{ effect: 'blob_tracker' }], time: 1, max_side: 256 });
    assert.equal(pf.isError, false, pf.text);
    assert.equal(pf.json.watermark, true);
    assert.equal(pf.json.time, 1);
    const ck = await c.call('check_render', { input: clip, chain: [{ effect: 'analog', params: { nope: 1 } }], quality: 80, aspect: '21:9' });
    assert.equal(ck.images, 1);
    assert.equal(ck.json.verdict, 'broken');
    assert.equal(ck.json.plan.output.width, 1920);
    assert.equal(ck.json.plan.output.height, 822);
    assert.equal(ck.json.plan.output.frames, 60);
    const rv = await c.call('render_video', { input: clip, chain: [{ effect: 'analog' }], aspect: '21:9', quality: 100, wait_seconds: 50 });
    let v = rv.json;
    while (v.status && v.status !== 'done' && v.status !== 'failed') v = (await c.call('get_job', { job_id: v.job_id, wait_seconds: 50 })).json;
    assert.equal(v.status, 'done', JSON.stringify(v));
    assert.equal(v.same_length, true);
    assert.equal(v.watermark, true);
    const probe = spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,nb_read_frames', '-of', 'csv=p=0', v.output.path]);
    assert.equal(String(probe.stdout).trim(), '1920,822,60');
    const audio = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', v.output.path]);
    assert.equal(String(audio.stdout).trim(), 'audio');
    assert.deepEqual(pol.counts, { reserved: 1, refunded: 0 });
  } finally {
    await c.close();
    await engine.close();
  }
});
