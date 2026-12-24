#!/usr/bin/env node
/* VFX SYNTECH MCP — zero-dependency launcher.
 *
 * Starts the MCP server from a fresh checkout / plugin install without any manual step:
 *   - checks Node (>= 20.11) and npm,
 *   - if node_modules or dist/ are missing, or were made from other sources than the ones here now (an updated checkout
 *     or plugin): `npm ci --ignore-scripts` + `npm run build` (ALL output goes to stderr: stdout is the MCP wire and must
 *     stay clean). A packaged copy (.mcpb) has no src/: nothing to rebuild,
 *   - then imports ../dist/index.js, forwarding the command line (stdio | http | doctor | invite ...).
 *
 * Extra options handled here (before the server sees the arguments):
 *   --roots <dir> [<dir> ...]   readable media folders; sets VFX_SYNTECH_ROOTS (used by the .mcpb extension, whose
 *                               "multiple folders" setting is expanded by Claude Desktop into separate arguments)
 *   --setup                     only install + build, then exit (no server)
 *   --setup-background          start --setup detached and return immediately (used by the Claude Code plugin hook);
 *                               what it says goes to mcp/setup.log
 *
 * Environment values that Claude Desktop leaves empty or unresolved ("${user_config.x}") are dropped.
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MIN = [20, 11];
const here = path.dirname(fileURLToPath(import.meta.url));
const mcpDir = path.resolve(here, '..');
const distEntry = path.join(mcpDir, 'dist', 'index.js');
const sdkMarker = path.join(mcpDir, 'node_modules', '@modelcontextprotocol', 'server', 'package.json');
const lockDir = path.join(mcpDir, '.install.lock');
const err = (m) => process.stderr.write(`[vfx-syntech] ${m}\n`);

function die(m) {
  err(m);
  process.exit(1);
}

// ---- Node version ----
const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < MIN[0] || (maj === MIN[0] && min < MIN[1])) {
  die(`Node ${process.versions.node} is too old: VFX SYNTECH MCP needs Node ${MIN.join('.')} or newer (https://nodejs.org). Update Node and try again.`);
}

// ---- own options ----
const COMMANDS = new Set(['stdio', 'http', 'doctor', 'invite']);
const argv = process.argv.slice(2);
const rest = [];
const roots = [];
let setupOnly = false;
let setupBackground = false;
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--setup') setupOnly = true;
  else if (a === '--setup-background') setupBackground = true;
  else if (a === '--roots') {
    while (i + 1 < argv.length && !argv[i + 1].startsWith('--') && !COMMANDS.has(argv[i + 1])) {
      const v = argv[++i].trim();
      if (v && !v.startsWith('${')) roots.push(v);
    }
  } else rest.push(a);
}
if (roots.length && !process.env.VFX_SYNTECH_ROOTS) process.env.VFX_SYNTECH_ROOTS = JSON.stringify(roots); // a name may hold a comma
for (const k of Object.keys(process.env)) {
  if (!k.startsWith('VFX_SYNTECH_')) continue;
  const v = process.env[k];
  if (v === undefined || v.trim() === '' || v.includes('${user_config.')) delete process.env[k];
}

// ---- are node_modules and dist/ made from the sources that are here now? ----
const stampFile = path.join(mcpDir, 'dist', '.made-from.json');
const srcDir = path.join(mcpDir, 'src');
const hashOf = (files) => {
  const h = crypto.createHash('sha256');
  for (const f of files) h.update(path.relative(mcpDir, f).split(path.sep).join('/') + '\0').update(fs.readFileSync(f)).update('\0');
  return h.digest('hex');
};
const at = (...names) => names.map((n) => path.join(mcpDir, n)).filter((f) => fs.existsSync(f));
/** null = a packaged copy: only what is there counts */
const current = !fs.existsSync(srcDir) ? null : {
  deps: hashOf(at('package-lock.json')),
  code: hashOf([...at('package.json', 'tsconfig.json', 'tsconfig.build.json'),
    ...fs.readdirSync(srcDir, { recursive: true }).map((n) => path.join(srcDir, String(n))).filter((f) => fs.statSync(f).isFile()).sort()]),
};
const made = () => { try { return JSON.parse(fs.readFileSync(stampFile, 'utf8')); } catch { return {}; } };
const depsReady = () => fs.existsSync(sdkMarker) && (!current || made().deps === current.deps);
const codeReady = () => fs.existsSync(distEntry) && (!current || made().code === current.code);
const ready = () => depsReady() && codeReady();

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** runs npm with stdout redirected to stderr (fd 2) */
function npm(args, label) {
  err(`${label} (first start and after an update, this can take a minute)...`);
  const r = spawnSync('npm', args, {
    cwd: mcpDir,
    stdio: ['ignore', 2, 2],
    shell: process.platform === 'win32',
    env: { ...process.env, npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false', NODE_ENV: 'development' },
  });
  if (r.error) {
    if (r.error.code === 'ENOENT') throw new Error('npm was not found. Install Node.js (it includes npm) from https://nodejs.org and try again.');
    throw new Error(`${label} failed: ${r.error.message}`);
  }
  if (r.status !== 0) throw new Error(`${label} failed (exit ${r.status}). ${label.startsWith('Install') ? 'Check your internet connection, then ' : ''}run "npm ci && npm run build" inside ${mcpDir} to see the full error.`);
}

/** an update that cannot be installed (no internet) must not take away the version that works: it is put aside, and back */
function putAside(names) {
  const kept = [];
  const back = () => { for (const [from, to] of kept.splice(0)) { fs.rmSync(from, { recursive: true, force: true }); fs.renameSync(to, from); } };
  try {
    for (const n of names) {
      const from = path.join(mcpDir, n), to = path.join(mcpDir, `.old-${n}`);
      fs.rmSync(to, { recursive: true, force: true });
      fs.renameSync(from, to);
      kept.push([from, to]);
    }
  } catch { back(); return null; } // Windows, files in use: updated in place, as npm does
  return { back, drop: () => { for (const [, to] of kept) fs.rmSync(to, { recursive: true, force: true }); } };
}

function install() {
  if (ready()) return;
  // one installer at a time (the plugin hook and the server can start together)
  const deadline = Date.now() + 10 * 60_000;
  for (;;) {
    try {
      fs.mkdirSync(lockDir);
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') die(`cannot create ${lockDir}: ${e.message}`);
      try {
        // a lock older than 8 min was left by an install that died (npm ci + build take ~1-2 min); it must be
        // reclaimable before our own 10-min deadline, or a crashed install would block every later start
        if (Date.now() - fs.statSync(lockDir).mtimeMs > 8 * 60_000) fs.rmSync(lockDir, { recursive: true, force: true });
      } catch { /* gone */ }
      if (ready()) return;
      if (Date.now() > deadline) die('another install is taking too long; delete the folder ' + lockDir + ' and try again.');
      sleep(700);
    }
  }
  const release = () => fs.rmSync(lockDir, { recursive: true, force: true });
  process.on('exit', release); // also when die() exits the process
  try {
    if (!ready()) {
      const hasLock = fs.existsSync(path.join(mcpDir, 'package-lock.json'));
      const code = codeReady(); // asked first: the stamp is inside dist/, which a build rewrites
      const deps = depsReady();
      const works = current && fs.existsSync(sdkMarker) && fs.existsSync(distEntry);
      const old = works ? putAside([...(deps ? [] : ['node_modules']), ...(code ? [] : ['dist'])]) : null;
      try {
        if (!deps) npm([hasLock ? 'ci' : 'install', '--ignore-scripts', '--include=dev'], 'Installing dependencies');
        if (!code) {
          if (current) fs.rmSync(path.join(mcpDir, 'dist'), { recursive: true, force: true }); // no file of the old version stays
          npm(['run', 'build'], 'Building the server');
        }
        if (current) fs.writeFileSync(stampFile, JSON.stringify(current));
        if (!ready()) throw new Error('install finished but dist/index.js is still missing.');
      } catch (e) {
        if (!old) die(e.message);
        old.back();
        err(`${e.message} THE UPDATE IS NOT INSTALLED: going on with the version that was here; the next start tries again.`);
        return;
      }
      old?.drop();
      err('ready.');
    }
  } finally {
    release();
  }
}

if (setupBackground) {
  if (!ready()) {
    let out = 'ignore';
    try { out = fs.openSync(path.join(mcpDir, 'setup.log'), 'w'); } catch { /* read-only folder: the server's own start will say it */ }
    const c = spawn(process.execPath, [fileURLToPath(import.meta.url), '--setup'], { detached: true, stdio: ['ignore', out, out], windowsHide: true });
    c.unref();
  }
  process.exit(0);
}

install();
if (setupOnly) process.exit(0);

process.argv = [process.argv[0], distEntry, ...rest];
await import(pathToFileURL(distEntry).href);
