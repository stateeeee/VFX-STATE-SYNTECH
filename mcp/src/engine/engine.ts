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
export interface ChainNode { effect: EffectId; params?: Record<string, ParamValue> }
export interface ParamReport { key: string; value?: number; note?: string; reason?: string }
export interface NodeReport { id: EffectId; applied: ParamReport[]; rejected: ParamReport[] }
export interface Progress { phase: string; done: number; total: number }

export interface PreviewResult { dataUrl: string; width: number; height: number; sourceWidth: number; sourceHeight: number; duration: number }
export interface StillResult { format: string; width: number; height: number; alpha: boolean; bytes: number; seconds: number }
export interface VideoResult {
  codec?: string; audioCodec?: string; width?: number; height?: number; fps?: number; frames?: number; bytes?: number;
  seconds?: number; renderFps?: number; warnings?: string[]; error?: string; stopped?: boolean; colour?: string;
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

class Semaphore {
  private queue: (() => void)[] = [];
  private active = 0;
  constructor(private max: number) {}
  get waiting() { return this.queue.length; }
  async acquire(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) throw new Error('cancelled');
    if (this.active < this.max) { this.active++; return () => this.release(); }
    await new Promise<void>((resolve, reject) => {
      const go = () => { signal?.removeEventListener('abort', onAbort); resolve(); };
      const onAbort = () => { this.queue = this.queue.filter((f) => f !== go); reject(new Error('cancelled while waiting')); };
      this.queue.push(go);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    this.active++;
    return () => this.release();
  }
  private release() {
    this.active--;
    const next = this.queue.shift();
    if (next) next();
  }
}

export class RenderEngine {
  private browser: Browser | null = null;
  private launching: Promise<Browser> | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private readonly sem: Semaphore;
  private running = 0;
  readonly tmpDir: string;

  constructor(private cfg: Config) {
    this.sem = new Semaphore(cfg.limits.maxConcurrentJobs);
    this.tmpDir = path.join(cfg.dataDir, 'tmp');
  }

  get queueLength(): number { return this.sem.waiting; }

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

  /** Runs `fn` with a fresh, locked-down job page. Concurrency-limited, time-limited, always cleaned up. */
  async run<T>(fn: (job: EngineJob) => Promise<T>, opts: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<T> {
    const release = await this.sem.acquire(opts.signal);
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
        timer = setTimeout(() => { job?.abort(); reject(new Error(`the render took longer than the limit (${Math.round(timeoutMs / 60000)} min) and was stopped`)); }, timeoutMs);
        opts.signal?.addEventListener('abort', () => { onAbort(); reject(new Error('cancelled')); }, { once: true });
      });
      stop.catch(() => {});
      return await Promise.race([fn(job), stop]);
    } finally {
      if (timer) clearTimeout(timer);
      if (job) await job.dispose();
      if (ctx) await ctx.close().catch(() => {});
      this.running--;
      release();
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
    const spec = chain.map((n) => ({ id: n.effect, params: n.params ?? {} }));
    return this.page.evaluate((s) => (window as any).MCPRunner.load(s), spec) as Promise<NodeReport[]>;
  }

  async params(id: EffectId): Promise<unknown[]> {
    return this.page.evaluate((i) => (window as any).MCPRunner.params(i), id) as Promise<unknown[]>;
  }

  async preview(o: { input: string; kind: string; time: number; maxSide: number }): Promise<PreviewResult> {
    await this.attachInputs();
    return this.page.evaluate((x) => (window as any).MCPRunner.preview(x), o) as Promise<PreviewResult>;
  }

  /** beat grid of the input's soundtrack (BPM, beats, bars, energy sections) */
  async analyzeAudio(o: { input: string }): Promise<unknown> {
    await this.attachInputs();
    return this.page.evaluate((x) => (window as any).MCPRunner.analyze(x), o);
  }

  async progress(): Promise<Progress> {
    try {
      return await this.page.evaluate(() => (window as any).MCPRunner.progress()) as Progress;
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
    await d.saveAs(file);
    await d.delete().catch(() => {});
    return { result, file };
  }

  async still(o: { input: string; kind: string; format: string; quality: number; time: number }): Promise<{ result: StillResult; file: string }> {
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

  video(o: { input: string; audioInput?: string; audio: boolean; quality: number; maxSeconds: number }) {
    return this.mp4('video', o);
  }

  photoVideo(o: { input: string; audioInput?: string; seconds: number; fps: number; quality: number }) {
    return this.mp4('photoVideo', o);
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
