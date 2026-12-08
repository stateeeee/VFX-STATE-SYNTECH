/* Bundles the app's beat-grid analyser (src/lab/beatgrid.ts) into mcp/runner/beatgrid.js for the headless runner.
 * Run: node mcp/scripts/build-runner.mjs   (uses the app's root devDependency esbuild; the output is committed) */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const esbuild = path.join(root, 'node_modules', '.bin', 'esbuild');
const out = path.join(here, '..', 'runner', 'beatgrid.js');
const tmp = out + '.tmp';

const entry = path.join(here, '.beatgrid-entry.ts');
fs.writeFileSync(entry, `import { analyzeBeatGrid } from '${path.join(root, 'src', 'lab', 'beatgrid.ts').replace(/\\/g, '/')}';\n(window as unknown as { SynBeatGrid: unknown }).SynBeatGrid = { analyzeBeatGrid };\n`);
try {
  execFileSync(esbuild, [entry, '--bundle', '--format=iife', '--target=es2020', '--platform=browser', `--outfile=${tmp}`, '--log-level=warning'], { stdio: 'inherit' });
} finally {
  fs.rmSync(entry, { force: true });
}
const header = '/* GENERATED from src/lab/beatgrid.ts by `node mcp/scripts/build-runner.mjs` — do not edit by hand. Sets window.SynBeatGrid = { analyzeBeatGrid }. */\n';
fs.writeFileSync(out, header + fs.readFileSync(tmp, 'utf8'));
fs.rmSync(tmp, { force: true });
console.log('wrote', path.relative(root, out), fs.statSync(out).size, 'bytes');
