/* VFX SYNTECH MCP — the headless render engine.
 *
 * One Chromium (playwright-core), launched on first use and closed when idle. Every job gets its OWN browser
 * context (fresh storage, no state shared between jobs or users), one page on a VIRTUAL origin that does not exist
 * on any network (https://engine.vfx-syntech.invalid). Every request of that page — the runner, the ten effects,
 * their vendored engines/models, the job's input — is answered from disk by the route handler below; any other
 * URL is aborted, so nothing a page does can reach the network or the rest of the filesystem:
 *   /  /runner/*    → mcp/runner            (the runner page, window.MCPRunner)
 *   /effects/*      → public/effects        (the REAL effects, unchanged)
 * The job's own input files are NOT served over this origin: they are attached to a hidden <input type=file> of the
 * runner with page.setInputFiles (a local browser gets the PATH, so the File is disk-backed and streamed — no copy
 * through the DevTools protocol, no size limit; fulfilling a 300 MB clip through route.fulfill crashed the page).
 * Renders leave the page as a browser download (SynExport / SynStill with __synExportNoPicker), caught here and
 * written to a private temp file; the MediaStore then moves it to its final place.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Download, type Page, type Route } from 'playwright-core';
import type { Config } from '../config.js';
import { log } from '../log.js';
import { isInside } from '../security/paths.js';
import type { ResolvedMedia } from '../media/store.js';
import type { EffectId } from '../catalog/effects.js';

export const ORIGIN = 'https://engine.vfx-syntech.invalid';

export type ParamValue = number | boolean | string;
/** at `at` seconds these params are set and stay until another cue changes them (baseline = the node's params) */
export interface Cue { at: number; params: Record<string, ParamValue> }
/** one link of the chain; from / to / fade / cues = MCP v2 (time windows + the Lab's cue timeline) */
export interface ChainNode {
  effect: EffectId;
  params?: Record<string, ParamValue>;
  /** seconds: the node is ACTIVE for from <= t < to, bypassed outside (default 0 … end of the media) */
  from?: number;
  to?: number;
  /** 0..5 s cross-fade in at `from` (> 0) and out at a `to` before the end */
  fade?: number;
  cues?: Cue[];
}
export interface ParamReport { key: string; value?: number; note?: string; reason?: string }
export interface CueReport { at: number; applied: ParamReport[]; rejected: ParamReport[] }
export interface NodeReport { id: EffectId; applied: ParamReport[]; rejected: ParamReport[]; cues?: CueReport[] }
export interface Progress { phase: string; done: number; total: number }
/** output framing for the runner: aspect = W/H (null = the source's own), fit crop | bars, focus 0..1 */
export interface Framing { aspect: number | null; fit: 'crop' | 'bars'; fx: number; fy: number }

export interface ProbeResult {
  kind: 'image' | 'video' | 'audio';
  width?: number; height?: number; duration: number; fps?: number; num?: number; den?: number; frames?: number;
  fpsSource?: string; hasAudio: boolean | null;
}
export interface PreviewResult {
  dataUrl: string; width: number; height: number; sourceWidth: number; sourceHeight: number; duration: number;
  /** the media time the frame was taken at (a video's middle when none was given) */
  time: number;
  /** per node: 1 = active, 0 = bypassed (outside its window), in between = cross-fading */
  active: number[];
}
export interface SheetResult { dataUrl: string; width: number; height: number; times: number[]; sourceWidth: number; sourceHeight: number; duration?: number }
export interface ImageStats { mean_luma: number; clipped_pct: number; crushed_pct: number }
export interface CheckResult {
  dataUrl: string; width: number; height: number; time: number; duration: number; sourceWidth: number; sourceHeight: number;
  active: number[]; cropArea: number;
  /** mean_abs_diff: mean |out - src| per channel (0..255); changed_pct: % of pixels whose largest channel difference is
   *  over 24/255 (a thin overlay moves few pixels a lot: a low mean, a real share here); max_diff: the largest one */
  stats: { source: ImageStats; output: ImageStats; mean_abs_diff: number | null; changed_pct?: number | null; max_diff?: number | null };
  full: { frameMs: number; width: number; height: number; chainWidth: number; chainHeight: number } | null;
}
export interface StillResult { format: string; width: number; height: number; alpha: boolean; bytes: number; seconds: number; time?: number; active?: number[] }
export interface VideoResult {
  codec?: string; audioCodec?: string; width?: number; height?: number; fps?: number; frames?: number; bytes?: number;
  seconds?: number; renderFps?: number; warnings?: string[]; error?: string; stopped?: boolean; colour?: string;
  /** the source's length (video: the element's duration; photo: the requested seconds) and the frames it should give */
  sourceDuration?: number; expectedFrames?: number; watermark?: boolean;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.gif': 'image/gif',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.tflite': 'application/octet-stream', '.binarypb': 'application/octet-stream', '.data': 'application/octet-stream',
  '.task': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8',
};

function sandboxOn(cfg: Config): boolean {
  if (cfg.browser.sandbox === 'on') return true;
  if (cfg.browser.sandbox === 'off') return false;
  /* Chromium refuses its own sandbox when running as root (containers): there the route lock-down + the container
     are the isolation; run the Docker image as its non-root user to get the sandbox back */
  return !(process.platform === 'linux' && typeof process.getuid === 'function' && process.getuid() === 0);
}

/** the engine said no right away (queue full, one task per owner, waited too long): the caller should retry later */
export class EngineBusy extends Error {}
/** the job ran past its time limit and was stopped */
export class EngineTimeout extends Error {}
/** owners served first when the engine is contended (the stdio user and the HTTP owner; guests after them) */
export function priorityOf(owner: string | undefined): number {
  return owner === 'local' || owner === 'owner' ? 0 : 1;
}

/** at most this many tasks wait for a slot; more get EngineBusy at once (audit: an unbounded FIFO piled up work) */
export const MAX_WAITING = 8;
/** an interactive task (a tool call) waits at most this long for a slot */
const MAX_WAIT_MS = 150_000;
/** slots of the light lane (probes: a page and a <video>, no effect loaded) */
const LIGHT_SLOTS = 2;

interface Waiter { prio: number; owner: string; go: () => void }

/** counting semaphore with a bounded wait list; a released slot is HANDED to the next waiter: the best priority, then the
 *  owner served longest ago (customers take turns, whoever asks most), then who came first */
class Semaphore {
  private queue: Waiter[] = [];
  private active = 0;
  private turn = 0;
  /** owner → the turn they last got a slot */
  private served = new Map<string, number>();
  constructor(private max: number) {}
  get waiting() { return this.queue.length; }
  get busy() { return this.active >= this.max; }
  private serve(owner: string): void {
    this.served.delete(owner);
    this.served.set(owner, ++this.turn);
    if (this.served.size > 1000) this.served.delete(this.served.keys().next().value!); /* the one served longest ago */
  }
  async acquire(o: { signal?: AbortSignal; prio?: number; owner?: string; maxWaiting?: number; maxWaitMs?: number } = {}): Promise<() => void> {
    if (o.signal?.aborted) throw new Error('cancelled');
    const owner = o.owner ?? '';
    if (this.active < this.max && !this.queue.length) { this.active++; this.serve(owner); return this.releaser(); }
    if (o.maxWaiting !== undefined && this.queue.length >= o.maxWaiting) throw new EngineBusy(busyMessage(this.queue.length));
    await new Promise<void>((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const w: Waiter = { prio: o.prio ?? 1, owner, go: () => { cleanup(); resolve(); } };
      const drop = () => { this.queue = this.queue.filter((x) => x !== w); };
      const onAbort = () => { drop(); cleanup(); reject(new Error('cancelled while waiting')); };
      const cleanup = () => { o.signal?.removeEventListener('abort', onAbort); if (timer) clearTimeout(timer); };
      this.queue.push(w);
      o.signal?.addEventListener('abort', onAbort, { once: true });
      if (o.maxWaitMs) timer = setTimeout(() => { drop(); cleanup(); reject(new EngineBusy(busyMessage(this.queue.length + 1))); }, o.maxWaitMs);
    });
    return this.releaser(); /* the slot was handed over: active already counts it */
  }
  private releaser(): () => void {
    let done = false;
    return () => { if (!done) { done = true; this.release(); } };
  }
  private release() {
    let next: Waiter | undefined;
    const last = (w: Waiter) => this.served.get(w.owner) ?? 0;
    for (const w of this.queue) if (!next || w.prio < next.prio || (w.prio === next.prio && last(w) < last(next))) next = w;
    if (!next) { this.active--; return; }
    this.queue.splice(this.queue.indexOf(next), 1);
    this.serve(next.owner);
    next.go();
  }
}

function busyMessage(waiting: number): string {
  const s = Math.min(120, Math.max(10, waiting * 15));
  return `the render engine is busy, retry in ${s} s`;
}

export class RenderEngine {
  private browser: Browser | null = null;
  private launching: Promise<Browser> | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  /** the RENDER lane: background render_video jobs (VFX_SYNTECH_MAX_JOBS) */
  private readonly sem: Semaphore;
  /** the INTERACTIVE lane: tool calls waiting for their answer (previews, inspect, variants, check, stills;
   *  VFX_SYNTECH_MAX_INTERACTIVE). A long render never holds one of these slots, so one customer's 4-hour render
   *  cannot starve everyone's previews (review 2026-12-08). Own bounded, prioritised wait list. */
  private readonly interactiveSem: Semaphore;
  /** short, cheap jobs (the up-front probe of render_video) never queue behind a long render */
  private readonly lightSem = new Semaphore(LIGHT_SLOTS);
  /** owners with an interactive task queued or running */
  private readonly interactive = new Set<string>();
  private running = 0;
  readonly tmpDir: string;

  constructor(private cfg: Config) {
    this.sem = new Semaphore(cfg.limits.maxConcurrentJobs);
    this.interactiveSem = new Semaphore(cfg.limits.maxInteractiveJobs);
    this.tmpDir = path.join(cfg.dataDir, 'tmp');
  }

  get queueLength(): number { return this.sem.waiting; }

  /** the most browser contexts this engine ever has open at once: render lane + interactive lane + light lane */
  get maxContexts(): number { return this.cfg.limits.maxConcurrentJobs + this.cfg.limits.maxInteractiveJobs + LIGHT_SLOTS; }

  private async launch(): Promise<Browser> {
    if (this.browser?.isConnected()) return this.browser;
    if (this.launching) return this.launching;
    this.launching = (async () => {
      await fsp.mkdir(this.tmpDir, { recursive: true, mode: 0o700 });
      const base = {
        headless: true,
        chromiumSandbox: sandboxOn(this.cfg),
        downloadsPath: this.tmpDir,
        args: [
          '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required',
          '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
          '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
          '--disable-component-update', '--disable-domain-reliability', '--metrics-recording-only', '--disable-breakpad',
        ],
      };
      const attempts: { label: string; opts: Parameters<typeof chromium.launch>[0] }[] = [];
      if (this.cfg.browser.executablePath) attempts.push({ label: 'VFX_SYNTECH_CHROMIUM', opts: { ...base, executablePath: this.cfg.browser.executablePath } });
      if (this.cfg.browser.channel) attempts.push({ label: `channel ${this.cfg.browser.channel}`, opts: { ...base, channel: this.cfg.browser.channel } });
      if (!attempts.length) {
        attempts.push({ label: 'bundled Chromium', opts: base });
        attempts.push({ label: 'Google Chrome', opts: { ...base, channel: 'chrome' } });
        attempts.push({ label: 'Microsoft Edge', opts: { ...base, channel: 'msedge' } });
      }
      const errors: string[] = [];
      for (const a of attempts) {
        try {
          const b = await chromium.launch(a.opts);
          log.info('render engine started', { browser: a.label, version: b.version(), sandbox: base.chromiumSandbox });
          b.on('disconnected', () => { if (this.browser === b) this.browser = null; });
          this.browser = b;
          return b;
        } catch (e) {
          errors.push(`${a.label}: ${(e as Error).message.split('\n')[0]}`);
        }
      }
      throw new Error('no Chromium-based browser found for the render engine. Install Google Chrome or Microsoft Edge, ' +
        'or set VFX_SYNTECH_CHROMIUM to a Chromium executable. Tried: ' + errors.join(' | '));
    })().finally(() => { this.launching = null; });
    return this.launching;
  }

  private armIdle() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.running === 0 && this.browser) { void this.browser.close().catch(() => {}); this.browser = null; }
    }, 10 * 60_000);
    this.idleTimer.unref();
  }

  async close(): Promise<void> {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    const b = this.browser;
    this.browser = null;
    if (b) await b.close().catch(() => {});
  }

  /** Throws EngineBusy when no more work can be queued (render_video asks BEFORE reserving a quota-limited render). */
  assertCapacity(): void {
    if (this.sem.busy && this.sem.waiting >= MAX_WAITING) throw new EngineBusy(busyMessage(this.sem.waiting));
  }

  /** Runs `fn` with a fresh, locked-down job page. Concurrency-limited, time-limited, always cleaned up.
   *  Three lanes, so the browser contexts open at once are bounded by maxContexts:
   *  light: a short job that loads no effect (probe) — its own small lane, so it never waits for a long render.
   *  interactive: a tool call waiting for its answer — the INTERACTIVE lane (never occupied by a render), at most ONE
   *  per owner at a time, a bounded wait list and a bounded wait; `signal` (the MCP request's) drops it from the
   *  queue, or stops it, when the caller goes away.
   *  otherwise: the RENDER lane (render_video's background jobs, doctor).
   *  owner: who it is for (the local user and the HTTP owner first, then customers in turns, in every lane). */
  async run<T>(fn: (job: EngineJob) => Promise<T>, opts: { signal?: AbortSignal; timeoutMs?: number; light?: boolean; owner?: string; interactive?: boolean } = {}): Promise<T> {
    const gate = opts.interactive && opts.owner !== undefined ? opts.owner : null;
    if (gate !== null) {
      if (this.interactive.has(gate)) throw new EngineBusy('busy: one preview at a time, retry in a few seconds');
      this.interactive.add(gate);
    }
    let release: () => void;
    try {
      const lane = opts.light ? this.lightSem : opts.interactive ? this.interactiveSem : this.sem;
      release = await lane.acquire({
        signal: opts.signal, prio: priorityOf(opts.owner), owner: opts.owner,
        ...(opts.interactive ? { maxWaiting: MAX_WAITING, maxWaitMs: MAX_WAIT_MS } : {}),
      });
    } catch (e) {
      if (gate !== null) this.interactive.delete(gate);
      throw e;
    }
    this.running++;
    let ctx: BrowserContext | null = null;
    let timer: NodeJS.Timeout | null = null;
    let job: EngineJob | null = null;
    const onAbort = () => job?.abort();
    try {
      if (opts.signal?.aborted) throw new Error('cancelled');
      const browser = await this.launch();
      ctx = await browser.newContext({
        acceptDownloads: true,
        viewport: { width: 1280, height: 800 },
        serviceWorkers: 'block',
        permissions: [],
      });
      job = new EngineJob(this.cfg, ctx, this.tmpDir);
      await job.open();
      const timeoutMs = opts.timeoutMs ?? this.cfg.limits.jobTimeoutMs;
      const stop = new Promise<never>((_, reject) => {
        timer = setTimeout(() => { job?.abort(); reject(new EngineTimeout(`the render took longer than the limit (${Math.round(timeoutMs / 60000)} min) and was stopped`)); }, timeoutMs);
        const cancel = () => { onAbort(); reject(new Error('cancelled')); };
        if (opts.signal?.aborted) cancel(); /* cancelled while the browser was opening: the event has already gone by */
        else opts.signal?.addEventListener('abort', cancel, { once: true });
      });
      stop.catch(() => {});
      if (opts.signal?.aborted) await stop; /* do not even start */
      return await Promise.race([fn(job), stop]);
    } finally {
      if (timer) clearTimeout(timer);
      if (job) await job.dispose();
      if (ctx) await ctx.close().catch(() => {});
      this.running--;
      release();
      if (gate !== null) this.interactive.delete(gate);
      this.armIdle();
    }
  }
}

export class EngineJob {
  private page!: Page;
  private files: string[] = [];
  private attached = 0;
  private temps: string[] = [];
  private roots: { effects: string; runner: string };

  constructor(cfg: Config, private ctx: BrowserContext, private tmpDir: string) {
    this.roots = { effects: fs.realpathSync(cfg.effectsDir), runner: fs.realpathSync(cfg.runnerDir) };
  }

  async open(): Promise<void> {
    await this.ctx.route('**/*', (route) => this.serve(route));
    this.ctx.on('page', (p) => { if (this.page && p !== this.page) void p.close().catch(() => {}); });
    this.page = await this.ctx.newPage();
    this.page.on('pageerror', (e) => log.debug('runner page error', { message: e.message }));
    this.page.on('console', (m) => { if (m.type() === 'error') log.debug('runner console', { text: m.text() }); });
    await this.page.goto(ORIGIN + '/', { waitUntil: 'load', timeout: 60_000 });
    await this.page.waitForFunction(() => (window as unknown as { MCPRunner?: { ready?: boolean } }).MCPRunner?.ready === true, undefined, { timeout: 60_000 });
  }

  /** maps a URL path of the virtual origin to a real file inside runner/ or effects/, or null */
  private fileFor(pathname: string): string | null {
    let rel: string;
    let base: string;
    if (pathname === '/' || pathname === '/index.html') return path.join(this.roots.runner, 'index.html');
    if (pathname.startsWith('/runner/')) { base = this.roots.runner; rel = pathname.slice('/runner/'.length); }
    else if (pathname.startsWith('/effects/')) { base = this.roots.effects; rel = pathname.slice('/effects/'.length); }
    else return null;
    if (!rel || rel.includes('\0')) return null;
    const full = path.resolve(base, rel);
    if (!isInside(base, full)) return null;
    let real: string;
    try { real = fs.realpathSync(full); } catch { return null; }
    if (!isInside(base, real)) return null;
    try {
      const st = fs.statSync(real);
      if (st.isDirectory()) {
        const idx = path.join(real, 'index.html');
        return fs.existsSync(idx) ? idx : null;
      }
      return st.isFile() ? real : null;
    } catch { return null; }
  }

  private async serve(route: Route): Promise<void> {
    const req = route.request();
    let url: URL;
    try { url = new URL(req.url()); } catch { await route.abort('blockedbyclient'); return; }
    if (url.origin !== ORIGIN) {
      log.debug('blocked request', { scheme: url.protocol, host: url.host });
      await route.abort('blockedbyclient');
      return;
    }
    if (req.method() !== 'GET' && req.method() !== 'HEAD') { await route.fulfill({ status: 405, body: '' }); return; }
    let pathname: string;
    try { pathname = decodeURIComponent(url.pathname); } catch { await route.fulfill({ status: 400, body: '' }); return; }
    const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' };
    const file = this.fileFor(pathname);
    if (!file) { await route.fulfill({ status: 404, body: '' }); return; }
    const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    await route.fulfill({ status: 200, path: file, headers: { ...headers, 'content-type': type } });
  }

  /** Makes a resolved input readable by the page for this job only; returns the runner's reference to it
   *  (`input:<index>:<sniffed mime>`). The file is attached before the next page action (attachInputs). */
  input(media: ResolvedMedia): string {
    this.files.push(media.path);
    return `input:${this.files.length - 1}:${media.mime}`;
  }

  /** Attaches every registered input to the runner's hidden file input (all at once: setInputFiles replaces). */
  private async attachInputs(): Promise<void> {
    if (this.attached === this.files.length) return;
    await this.page.setInputFiles('#in', this.files);
    this.attached = this.files.length;
  }

  async load(chain: ChainNode[]): Promise<NodeReport[]> {
    const spec = chain.map((n) => ({
      id: n.effect, params: n.params ?? {},
      ...(n.from !== undefined ? { from: n.from } : {}), ...(n.to !== undefined ? { to: n.to } : {}),
      ...(n.fade !== undefined ? { fade: n.fade } : {}), ...(n.cues?.length ? { cues: n.cues } : {}),
    }));
    return this.page.evaluate((s) => (window as any).MCPRunner.load(s), spec) as Promise<NodeReport[]>;
  }

  async params(id: EffectId): Promise<unknown[]> {
    return this.page.evaluate((i) => (window as any).MCPRunner.params(i), id) as Promise<unknown[]>;
  }

  /** time: seconds into a video (null = the middle); frame: output framing (null = the source's own).
   *  A VIDEO is previewed like the MP4 renders it: Lab mode, warmed up on the frames just before `time`.
   *  audio: the video's own soundtrack may drive the effects (false when it is too long to decode — musicSkip);
   *  audioMaxSeconds: the runner re-checks the element's duration against it. watermark: drawn last (video, coded). */
  async preview(o: {
    input: string; kind: string; time: number | null; maxSide: number; frame?: Framing | null;
    audio?: boolean; audioMaxSeconds?: number; watermark?: boolean;
  }): Promise<PreviewResult> {
    await this.attachInputs();
    return this.page.evaluate((x) => (window as any).MCPRunner.preview(x), o) as Promise<PreviewResult>;
  }

  /** size / duration / frame rate / frame count / soundtrack of an input; nothing rendered */
  async probe(o: { input: string; kind: string }): Promise<ProbeResult> {
    await this.attachInputs();
    return this.page.evaluate((x) => (window as any).MCPRunner.probe(x), o) as Promise<ProbeResult>;
  }

  /** contact sheet of a video (N labelled frames) or the photo itself, as one JPEG */
  async sheet(o: { input: string; kind: string; frames: number; sheetWidth: number }): Promise<SheetResult> {
    await this.attachInputs();
    return this.page.evaluate((x) => (window as any).MCPRunner.sheet(x), o) as Promise<SheetResult>;
  }

  /** SOURCE | OUTPUT at `time` + image statistics (+ one timed full-size frame when timing) */
  async check(o: {
    input: string; kind: string; time: number | null; maxSide: number; frame: Framing | null; timing: boolean;
    audioInput?: string; fps?: number; seconds?: number; watermark?: boolean; audio?: boolean; audioMaxSeconds?: number;
  }): Promise<CheckResult> {
    await this.attachInputs();
    return this.page.evaluate((x) => (window as any).MCPRunner.check(x), o) as Promise<CheckResult>;
  }

  /** beat grid of the input's soundtrack (BPM, beats, bars, energy sections) */
  async analyzeAudio(o: { input: string }): Promise<unknown> {
    await this.attachInputs();
    return this.page.evaluate((x) => (window as any).MCPRunner.analyze(x), o);
  }

  async progress(): Promise<Progress> {
    try {
      const p = await this.page.evaluate(() => (window as any).MCPRunner.progress()) as Progress;
      return { phase: p.phase, done: p.done, total: p.total };
    } catch {
      return { phase: 'unknown', done: 0, total: 0 };
    }
  }

  abort(): void {
    void this.page?.evaluate(() => (window as any).MCPRunner.abort()).catch(() => {});
  }

  /** Runs a page action that ends in ONE download; writes that download to a private temp file. */
  private async withDownload<R>(action: () => Promise<R>, failed: (r: R) => boolean): Promise<{ result: R; file: string | null }> {
    await this.attachInputs();
    const dl = this.page.waitForEvent('download', { timeout: 0 });
    dl.catch(() => {});
    const result = await action();
    if (failed(result)) return { result, file: null };
    let t: NodeJS.Timeout | undefined;
    const d: Download = await Promise.race([
      dl,
      new Promise<never>((_, rej) => { t = setTimeout(() => rej(new Error('the render finished but no file was produced')), 60_000); }),
    ]).finally(() => clearTimeout(t));
    const file = path.join(this.tmpDir, `out-${crypto.randomBytes(12).toString('hex')}`);
    this.temps.push(file);
    /* moved, not copied: a long MP4 is GBs, and a second copy could fill the disk */
    await fsp.rename(await d.path(), file).catch(() => d.saveAs(file));
    await fsp.chmod(file, 0o600).catch(() => {});
    await d.delete().catch(() => {});
    return { result, file };
  }

  async still(o: { input: string; kind: string; format: string; quality: number; time: number; frame?: Framing | null; watermark?: boolean }): Promise<{ result: StillResult; file: string }> {
    const r = await this.withDownload(
      () => this.page.evaluate((x) => (window as any).MCPRunner.still(x), o) as Promise<StillResult>,
      () => false,
    );
    if (!r.file) throw new Error('no image was produced');
    return { result: r.result, file: r.file };
  }

  private async mp4(fn: string, o: object): Promise<{ result: VideoResult; file: string }> {
    const r = await this.withDownload(
      () => this.page.evaluate(([f, x]) => (window as any).MCPRunner[f as string](x), [fn, o] as const) as Promise<VideoResult>,
      (res) => !!res.error || !!res.stopped,
    );
    if (r.result.error) throw new Error(r.result.error);
    if (r.result.stopped || !r.file) throw new Error('the render was stopped');
    return { result: r.result, file: r.file };
  }

  video(o: { input: string; audioInput?: string; audio: boolean; quality: number; maxSeconds: number; frame?: Framing | null; watermark?: boolean }) {
    return this.mp4('video', o);
  }

  photoVideo(o: { input: string; audioInput?: string; seconds: number; fps: number; quality: number; frame?: Framing | null; watermark?: boolean }) {
    return this.mp4('photoVideo', o);
  }

  /** writes bytes (e.g. a preview JPEG) to a private temp file of this job, deleted when the job ends */
  async tempFile(data: Buffer): Promise<string> {
    const file = path.join(this.tmpDir, `out-${crypto.randomBytes(12).toString('hex')}`);
    this.temps.push(file);
    await fsp.writeFile(file, data, { mode: 0o600, flag: 'wx' });
    return file;
  }

  async dispose(): Promise<void> {
    this.files = [];
    for (const f of this.temps.splice(0)) await fsp.rm(f, { force: true }).catch(() => {});
  }
}

/** Removes stale temp files left by a crash (called at startup). */
export async function cleanTmp(cfg: Config): Promise<void> {
  const dir = path.join(cfg.dataDir, 'tmp');
  try {
    for (const n of await fsp.readdir(dir)) await fsp.rm(path.join(dir, n), { force: true, recursive: true }).catch(() => {});
  } catch { /* none yet */ }
}
