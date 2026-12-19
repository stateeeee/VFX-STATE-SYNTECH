/*
 * Packs the app code into the update the installed apps download by themselves
 * (desktop/updater.ts — read it for the whole story).
 *
 *   node tools/desktop/pack-update.cjs [out-dir] [notes]
 *
 * Reads dist/ (minus dist/server.cjs*, the browser-server build) and
 * dist-desktop/{server.cjs,build.json}; writes into out-dir (default release/):
 *   VFX-SYNTECH-update-<build>.pack   gzip("SYNPACK1\n" + u32 BE header length
 *                                     + JSON [{p,n}] + the files' bytes in order)
 *   latest.json                       { version, build, shell, file, size, sha256, notes }
 * Run after `npm run build && npm run desktop:bundle`.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '../..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'release'));
const NOTES = process.argv[3] || '';

const info = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist-desktop/build.json'), 'utf8'));
const files = []; // [pack path, absolute path]
const walk = (dir, rel) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const abs = path.join(dir, e.name);
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(abs, r);
    else if (e.isFile() && !/^server\.cjs(\.map)?$/.test(r)) files.push([`dist/${r}`, abs]);
  }
};
walk(path.join(ROOT, 'dist'), '');
if (!files.some(([p]) => p === 'dist/index.html')) throw new Error('dist/index.html missing — run npm run build first');
files.push(['server.cjs', path.join(ROOT, 'dist-desktop/server.cjs')]);
files.push(['build.json', path.join(ROOT, 'dist-desktop/build.json')]);

const bodies = files.map(([, abs]) => fs.readFileSync(abs));
const header = Buffer.from(JSON.stringify(files.map(([p], i) => ({ p, n: bodies[i].length }))), 'utf8');
const len = Buffer.alloc(4);
len.writeUInt32BE(header.length);
const pack = zlib.gzipSync(Buffer.concat([Buffer.from('SYNPACK1\n', 'latin1'), len, header, ...bodies]), { level: 9 });

fs.mkdirSync(OUT, { recursive: true });
const file = `VFX-SYNTECH-update-${info.build}.pack`;
fs.writeFileSync(path.join(OUT, file), pack);
const manifest = {
  ...info,
  file,
  size: pack.length,
  sha256: crypto.createHash('sha256').update(pack).digest('hex'),
  notes: NOTES,
};
fs.writeFileSync(path.join(OUT, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`${file}: ${files.length} files, ${(pack.length / 1e6).toFixed(1)} MB`);
