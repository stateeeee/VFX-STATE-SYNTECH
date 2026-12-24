/* VFX SYNTECH MCP — configuration.
 *
 * Every knob comes from an environment variable (MCP clients pass env in their server config) or a CLI flag
 * (`vfx-syntech-mcp http --port 8787`). Defaults are the SAFE choice: stdio, loopback only, small limits.
 * Nothing here is secret except VFX_SYNTECH_OWNER_PASSPHRASE / VFX_SYNTECH_SECRET (HTTP mode), which are only read
 * from the environment, never logged, and never echoed back by any tool.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type Mode = 'stdio' | 'http';

export interface Limits {
  /** largest input file the engine will open (bytes) */
  maxInputBytes: number;
  /** longest video (seconds) render_video accepts; also the cap on an animated photo */
  maxVideoSeconds: number;
  /** effects in one chain */
  maxChainLength: number;
  /** renders running at the same time (each is a sandboxed browser context) */
  maxConcurrentJobs: number;
  /** interactive tool calls (previews, inspect, variants, check, stills) running at the same time, in their OWN lane:
   *  a long render never holds one of these slots (each is one more browser context) */
  maxInteractiveJobs: number;
  /** renders one customer (access code) may have running and waiting together: 2 = one running, one next */
  maxCustomerRenders: number;
  /** a job that runs longer than this is aborted */
  jobTimeoutMs: number;
  /** finished jobs kept for get_job */
  maxJobsKept: number;
}

export interface HttpConfig {
  host: string;
  port: number;
  /** the public https URL clients use, e.g. https://mcp.example.com (OAuth issuer + resource id). Required off-loopback. */
  publicUrl: string;
  /** extra Host header names accepted (DNS-rebinding guard); the publicUrl host is always accepted */
  allowedHosts: string[];
  /** browser Origins accepted (hostnames); empty = no browser origins (MCP clients send none) */
  allowedOrigins: string[];
  /** trust X-Forwarded-For from a reverse proxy (only behind one you control) */
  trustProxy: boolean;
}

export interface Config {
  mode: Mode;
  version: string;
  /** public/effects of the app (the ten effects + shared engines + vendor) */
  effectsDir: string;
  /** mcp/runner (the headless runner page) */
  runnerDir: string;
  /** mcp/catalog (generated parameter snapshot) */
  catalogDir: string;
  /** private state: presets, jobs scratch, OAuth store, uploads */
  dataDir: string;
  /** where renders are written (stdio); HTTP keeps renders under dataDir */
  outputDir: string;
  /** folders the server may READ media from (stdio). Always includes outputDir. */
  inputRoots: string[];
  limits: Limits;
  browser: { executablePath?: string; channel?: string; sandbox: 'auto' | 'on' | 'off' };
  http: HttpConfig;
}

const here = path.dirname(fileURLToPath(import.meta.url));
/** mcp/ (works from src/ under tsx and from dist/ when built) */
export const PACKAGE_ROOT = path.resolve(here, '..');

function readVersion(): string {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')) as { version?: string };
    return typeof p.version === 'string' ? p.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function num(v: string | undefined, def: number, min: number, max: number): number {
  if (v === undefined || v.trim() === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`invalid number "${v}"`);
  return Math.min(max, Math.max(min, Math.round(n)));
}

function list(v: string | undefined): string[] {
  return (v ?? '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
}

/** VFX_SYNTECH_ROOTS: folders separated by , ; or a new line, or a JSON list (["/a, b"]) for names that hold a comma. What
 *  is not a full path stops the start: half of a name cut at its comma would open another folder. */
export function parseRoots(v: string | undefined): string[] {
  let raw = list(v);
  if (v?.trim().startsWith('[')) {
    let j: unknown;
    try { j = JSON.parse(v); } catch { j = null; }
    if (!Array.isArray(j) || j.some((x) => typeof x !== 'string')) throw new Error('VFX_SYNTECH_ROOTS starts with [ but is not a JSON list of folders');
    raw = (j as string[]).filter((x) => x.trim());
  }
  return raw.map((r) => {
    const p = expandHome(r);
    if (!path.isAbsolute(p)) throw new Error(`VFX_SYNTECH_ROOTS: "${r.slice(0, 80)}" is not a full path. If a folder's name holds a comma, write the list like this: ["/path/one, two", "/path/three"]`);
    return path.resolve(p);
  });
}

export function expandHome(p: string): string {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return p;
}

function firstExisting(cands: string[]): string | undefined {
  return cands.find((c) => {
    try { return fs.statSync(c).isDirectory(); } catch { return false; }
  });
}

/** how many renders `owner` may have running and waiting together (the owner and the local user: 3) */
export function rendersFor(cfg: Config): (owner: string) => number {
  return (owner) => (owner.startsWith('guest:') ? cfg.limits.maxCustomerRenders : 3);
}

/** The media folders a videomaker keeps footage in, when VFX_SYNTECH_ROOTS is not set. Only those that exist. */
function defaultRoots(outputDir: string): string[] {
  const h = os.homedir();
  // Media folders only. Desktop / Downloads / Documents are NOT defaults: they often hold ID scans, contracts and
  // screenshots, and preview_frame shows the model whatever it reads. Users add them explicitly (VFX_SYNTECH_ROOTS).
  // Pictures stays, but security/paths.ts refuses *.photoslibrary / *.aplibrary / *.photolibrary and Screenshots folders below it.
  const names = ['Movies', 'Videos', 'Pictures', 'Music'];
  const roots = names.map((n) => path.join(h, n)).filter((d) => {
    try { return fs.statSync(d).isDirectory(); } catch { return false; }
  });
  return [...roots, outputDir];
}

function parseArgs(argv: string[]): { mode?: Mode; flags: Record<string, string> } {
  const flags: Record<string, string> = {};
  let mode: Mode | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? '';
    if (a === 'stdio' || a === 'http') { mode = a; continue; }
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(a);
    if (!m || !m[1]) throw new Error(`unknown argument "${a}" (usage: vfx-syntech-mcp [stdio|http] [--port N] [--host H])`);
    const val = m[2] ?? argv[i + 1];
    if (m[2] === undefined) i++;
    if (val === undefined) throw new Error(`--${m[1]} needs a value`);
    flags[m[1]] = val;
  }
  return { mode, flags };
}

export function loadConfig(argv: string[] = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env): Config {
  const { mode: argMode, flags } = parseArgs(argv);
  const mode: Mode = argMode ?? (env.VFX_SYNTECH_MODE === 'http' ? 'http' : 'stdio');

  const effectsDir = path.resolve(expandHome(env.VFX_SYNTECH_EFFECTS_DIR ?? '') ||
    firstExisting([path.join(PACKAGE_ROOT, 'effects'), path.join(PACKAGE_ROOT, '..', 'public', 'effects')]) ||
    path.join(PACKAGE_ROOT, 'effects'));

  const dataDir = path.resolve(expandHome(env.VFX_SYNTECH_DATA_DIR || path.join(os.homedir(), '.vfx-syntech-mcp')));
  const outputDir = path.resolve(expandHome(env.VFX_SYNTECH_OUTPUT_DIR || path.join(os.homedir(), 'VFX-Syntech-Renders')));
  const roots = parseRoots(env.VFX_SYNTECH_ROOTS);
  const inputRoots = roots.length ? [...roots, outputDir] : defaultRoots(outputDir);

  const http = mode === 'http';
  const host = flags.host ?? env.VFX_SYNTECH_HOST ?? '127.0.0.1';
  const port = num(flags.port ?? env.VFX_SYNTECH_PORT ?? env.PORT, 8787, 1, 65535);
  const publicUrl = (flags['public-url'] ?? env.VFX_SYNTECH_PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/+$/, '');

  const sandboxRaw = (env.VFX_SYNTECH_CHROMIUM_SANDBOX ?? 'auto').toLowerCase();
  const sandbox: 'auto' | 'on' | 'off' = sandboxRaw === 'on' || sandboxRaw === 'off' ? sandboxRaw : 'auto';

  const cfg: Config = {
    mode,
    version: readVersion(),
    effectsDir,
    runnerDir: path.join(PACKAGE_ROOT, 'runner'),
    catalogDir: path.join(PACKAGE_ROOT, 'catalog'),
    dataDir,
    outputDir,
    inputRoots,
    limits: {
      maxInputBytes: num(env.VFX_SYNTECH_MAX_INPUT_MB, 2048, 1, 16384) * 1024 * 1024,
      maxVideoSeconds: num(env.VFX_SYNTECH_MAX_VIDEO_SECONDS, 600, 1, 3600),
      maxChainLength: num(env.VFX_SYNTECH_MAX_CHAIN, 6, 1, 10),
      maxConcurrentJobs: num(env.VFX_SYNTECH_MAX_JOBS, 1, 1, 8),
      maxInteractiveJobs: num(env.VFX_SYNTECH_MAX_INTERACTIVE, 1, 1, 4),
      maxCustomerRenders: num(env.VFX_SYNTECH_MAX_CUSTOMER_RENDERS, 2, 1, 10),
      jobTimeoutMs: num(env.VFX_SYNTECH_JOB_TIMEOUT_MIN, http ? 240 : 120, 1, 1440) * 60_000,
      maxJobsKept: 50,
    },
    browser: {
      executablePath: env.VFX_SYNTECH_CHROMIUM ? path.resolve(expandHome(env.VFX_SYNTECH_CHROMIUM)) : undefined,
      channel: env.VFX_SYNTECH_BROWSER_CHANNEL || undefined,
      sandbox,
    },
    http: {
      host,
      port,
      publicUrl,
      allowedHosts: list(env.VFX_SYNTECH_ALLOWED_HOSTS).map((h) => h.toLowerCase()),
      allowedOrigins: list(env.VFX_SYNTECH_ALLOWED_ORIGINS).map((h) => h.toLowerCase()),
      trustProxy: env.VFX_SYNTECH_TRUST_PROXY === '1' || env.VFX_SYNTECH_TRUST_PROXY === 'true',
    },
  };
  validateConfig(cfg);
  return cfg;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);

export function validateConfig(cfg: Config): void {
  if (!fs.existsSync(path.join(cfg.effectsDir, 'shared', 'syn-lab.js'))) {
    throw new Error(`effects not found in ${cfg.effectsDir} (set VFX_SYNTECH_EFFECTS_DIR to the app's public/effects)`);
  }
  if (!fs.existsSync(path.join(cfg.runnerDir, 'runner.js'))) throw new Error(`runner not found in ${cfg.runnerDir}`);
  if (cfg.mode === 'http') {
    let u: URL;
    try { u = new URL(cfg.http.publicUrl); } catch { throw new Error('VFX_SYNTECH_PUBLIC_URL is not a valid URL'); }
    if (u.pathname !== '/' || u.search || u.hash) throw new Error('VFX_SYNTECH_PUBLIC_URL must be an origin (no path)');
    const loopback = LOOPBACK.has(u.hostname) || u.hostname === '[::1]';
    if (u.protocol !== 'https:' && !loopback) {
      throw new Error('VFX_SYNTECH_PUBLIC_URL must be https:// when the server is reachable from other machines (OAuth 2.1 requires TLS)');
    }
    if (!LOOPBACK.has(cfg.http.host) && u.protocol !== 'https:') {
      throw new Error('binding to a non-loopback address requires an https VFX_SYNTECH_PUBLIC_URL (put a TLS reverse proxy in front)');
    }
  }
}
