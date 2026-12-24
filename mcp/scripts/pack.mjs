#!/usr/bin/env node
/* VFX SYNTECH MCP — builds the Claude Desktop extension (.mcpb). For the owner's own computers: customers get only the
 * address of the remote server (README.md), nothing that runs on their machine.
 *
 *   node scripts/pack.mjs            stage + pack  ->  build/vfx-syntech-<version>.mcpb
 *   node scripts/pack.mjs --stage    stage only    ->  build/mcpb/   (no packing)
 *   node scripts/pack.mjs --no-build skip `npm run build` (use the existing dist/)
 *
 * The stage (build/mcpb/) is a self-contained folder: compiled server, headless runner, catalog, skills, production
 * node_modules, the app's public/effects (as ./effects), the licences, manifest.json and the icon. Our own code in it is
 * protected (scripts/protect.mjs), on the copy. Nothing is downloaded at the
 * user's first start. Packing uses `npx @anthropic-ai/mcpb pack`; if that is not available the script prints how to
 * pack by hand (an .mcpb is a plain zip with manifest.json at its root).
 *
 * Run from anywhere; needs Node 20.11+, npm, and a checkout that contains ../public/effects.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { protectCopies } from './protect.mjs';

/** raised by hand, after a look at what changed: it runs on the machine that builds the extension */
const MCPB = '@anthropic-ai/mcpb@2.1.2';

const mcpDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = path.resolve(mcpDir, '..');
const buildDir = path.join(mcpDir, 'build');
const stage = path.join(buildDir, 'mcpb');
const args = new Set(process.argv.slice(2));
const win = process.platform === 'win32';

const log = (m) => process.stderr.write(`[pack] ${m}\n`);
function run(cmd, a, cwd, opts = {}) {
  const r = spawnSync(cmd, a, { cwd, stdio: 'inherit', shell: win, ...opts });
  if (r.error || r.status !== 0) throw new Error(`${cmd} ${a.join(' ')} failed${r.error ? `: ${r.error.message}` : ` (exit ${r.status})`}`);
}
const skipJunk = (src) => !/(^|[\\/])(\.DS_Store|Thumbs\.db|desktop\.ini|__MACOSX)$/.test(src);
const copy = (from, to) => fs.cpSync(from, to, { recursive: true, filter: skipJunk });

const pkg = JSON.parse(fs.readFileSync(path.join(mcpDir, 'package.json'), 'utf8'));
const effectsSrc = process.env.VFX_SYNTECH_EFFECTS_DIR ? path.resolve(process.env.VFX_SYNTECH_EFFECTS_DIR) : path.join(repoDir, 'public', 'effects');
if (!fs.existsSync(path.join(effectsSrc, 'shared', 'syn-lab.js'))) throw new Error(`effects not found in ${effectsSrc}`);

// 1. compiled server
if (!args.has('--no-build') || !fs.existsSync(path.join(mcpDir, 'dist', 'index.js'))) {
  if (!fs.existsSync(path.join(mcpDir, 'node_modules', 'typescript'))) run('npm', ['ci', '--ignore-scripts'], mcpDir);
  log('compiling the server');
  run('npm', ['run', 'build'], mcpDir);
}

// 2. stage
fs.mkdirSync(buildDir, { recursive: true });
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(path.join(stage, 'bin'), { recursive: true });
log('staging ' + stage);
for (const d of ['dist', 'runner', 'catalog', 'skills']) copy(path.join(mcpDir, d), path.join(stage, d));
copy(path.join(mcpDir, 'bin', 'launch.mjs'), path.join(stage, 'bin', 'launch.mjs'));
copy(path.join(mcpDir, 'package.json'), path.join(stage, 'package.json'));
copy(path.join(mcpDir, 'package-lock.json'), path.join(stage, 'package-lock.json'));
for (const f of ['README.md', 'SECURITY.md']) if (fs.existsSync(path.join(mcpDir, f))) copy(path.join(mcpDir, f), path.join(stage, f));
log('copying the effects (public/effects)');
copy(effectsSrc, path.join(stage, 'effects'));
for (const f of ['LICENSE', 'THIRD_PARTY_NOTICES.txt']) copy(path.join(repoDir, f), path.join(stage, f));
await protectCopies(['dist', 'runner', 'bin', 'effects'].map((d) => path.join(stage, d)));

// 3. manifest (version follows package.json) + icon
const manifest = JSON.parse(fs.readFileSync(path.join(mcpDir, 'mcpb', 'manifest.json'), 'utf8'));
manifest.version = pkg.version;
const iconCandidates = [path.join(mcpDir, 'mcpb', 'icon.png'), path.join(repoDir, 'desktop', 'icon.png'), path.join(repoDir, 'public', 'icon.png')];
const icon = iconCandidates.find((p) => fs.existsSync(p));
if (icon) {
  const out = path.join(stage, 'icon.png');
  // 512 px is plenty and keeps the bundle small; ImageMagick / macOS sips if present, else copy as is
  const tools = [['magick', [icon, '-resize', '512x512', out]], ['convert', [icon, '-resize', '512x512', out]], ['sips', ['-z', '512', '512', icon, '--out', out]]];
  const done = tools.some(([c, a]) => { const r = spawnSync(c, a, { stdio: 'ignore', shell: win }); return !r.error && r.status === 0 && fs.existsSync(out); });
  if (!done) fs.copyFileSync(icon, out);
} else {
  delete manifest.icon;
  log('no icon found: the extension will use the default one');
}
fs.writeFileSync(path.join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

// 4. production dependencies (no scripts: nothing runs at install time)
log('installing production dependencies');
run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], stage);

const sizeOf = (p) => {
  let n = 0;
  for (const e of fs.readdirSync(p, { withFileTypes: true })) {
    const f = path.join(p, e.name);
    n += e.isDirectory() ? sizeOf(f) : fs.statSync(f).size;
  }
  return n;
};
log(`stage ready: ${(sizeOf(stage) / 1048576).toFixed(1)} MB`);
if (args.has('--stage')) process.exit(0);

// 5. pack
const outFile = path.join(buildDir, `vfx-syntech-${pkg.version}.mcpb`);
fs.rmSync(outFile, { force: true });
try {
  run('npx', ['-y', MCPB, 'pack', stage, outFile], mcpDir);
  log(`done: ${outFile} (${(fs.statSync(outFile).size / 1048576).toFixed(1)} MB)`);
  log('Double-click the file (or drag it into Claude Desktop > Settings > Extensions) to install.');
} catch (e) {
  log(`packing failed: ${e.message}`);
  log('The stage in build/mcpb/ is complete. Pack it by hand with either:');
  log(`  npx -y ${MCPB} pack "${stage}" "${outFile}"`);
  log(`  (cd "${stage}" && zip -r -X "${outFile}" .)     # an .mcpb is a zip with manifest.json at the root`);
  process.exit(2);
}
