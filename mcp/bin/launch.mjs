#!/usr/bin/env node
/* VFX SYNTECH MCP — zero-dependency launcher.
 *
 * Starts the MCP server from a fresh checkout / plugin install without any manual step:
 *   - checks Node (>= 20.11) and npm,
 *   - if node_modules or dist/ are missing: `npm ci --ignore-scripts` + `npm run build` (ALL output goes to stderr:
 *     stdout is the MCP wire and must stay clean),
 *   - then imports ../dist/index.js, forwarding the command line (stdio | http | doctor | invite ...).
 *
 * Extra options handled here (before the server sees the arguments):
 *   --roots <dir> [<dir> ...]   readable media folders; sets VFX_SYNTECH_ROOTS (used by the .mcpb extension, whose
 *                               "multiple folders" setting is expanded by Claude Desktop into separate arguments)
 *   --setup                     only install + build, then exit (no server)
 *   --setup-background          start --setup detached and return immediately (used by the Claude Code plugin hook)
 *
 * Environment values that Claude Desktop leaves empty or unresolved ("${user_config.x}") are dropped.
 */
import { spawn, spawnSync } from 'node:child_process';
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
if (roots.length && !process.env.VFX_SYNTECH_ROOTS) process.env.VFX_SYNTECH_ROOTS = roots.join(',');
for (const k of Object.keys(process.env)) {
  if (!k.startsWith('VFX_SYNTECH_')) continue;
  const v = process.env[k];
  if (v === undefined || v.trim() === '' || v.includes('${user_config.')) delete process.env[k];
}

const ready = () => fs.existsSync(sdkMarker) && fs.existsSync(distEntry);

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** runs npm with stdout redirected to stderr (fd 2) */
function npm(args, label) {
  err(`${label} (first start only, this can take a minute)...`);
  const r = spawnSync('npm', args, {
    cwd: mcpDir,
    stdio: ['ignore', 2, 2],
    shell: process.platform === 'win32',
    env: { ...process.env, npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false', NODE_ENV: 'development' },
  });
  if (r.error) {
    if (r.error.code === 'ENOENT') die('npm was not found. Install Node.js (it includes npm) from https://nodejs.org and try again.');
    die(`${label} failed: ${r.error.message}`);
  }
  if (r.status !== 0) die(`${label} failed (exit ${r.status}). ${label.startsWith('Install') ? 'Check your internet connection, then ' : ''}run "npm ci && npm run build" inside ${mcpDir} to see the full error.`);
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
      if (!fs.existsSync(sdkMarker)) npm([hasLock ? 'ci' : 'install', '--ignore-scripts', '--include=dev'], 'Installing dependencies');
      if (!fs.existsSync(distEntry)) npm(['run', 'build'], 'Building the server');
      if (!ready()) die('install finished but dist/index.js is still missing.');
      err('ready.');
    }
  } finally {
    release();
  }
}

if (setupBackground) {
  if (!ready()) {
    const c = spawn(process.execPath, [fileURLToPath(import.meta.url), '--setup'], { detached: true, stdio: 'ignore', windowsHide: true });
    c.unref();
  }
  process.exit(0);
}

install();
if (setupOnly) process.exit(0);

process.argv = [process.argv[0], distEntry, ...rest];
await import(pathToFileURL(distEntry).href);
