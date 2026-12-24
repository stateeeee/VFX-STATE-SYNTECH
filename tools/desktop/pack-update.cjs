/*
 * Packs the app code into the update the installed apps download by themselves
 * (desktop/updater.ts — read it for the whole story).
 *
 *   node tools/desktop/pack-update.cjs [out-dir] [notes]     makes the two files
 *   node tools/desktop/pack-update.cjs --sign <out-dir>       signs a latest.json made before
 *
 * Reads dist-desktop/{dist/,server.cjs,build.json}; writes into out-dir (default release/):
 *   VFX-SYNTECH-update-<build>.pack   gzip("SYNPACK2\n" + u32 BE list length
 *                                     + JSON [{p,n,h}] + the files' bytes in order)
 *                                     p path, n size, h sha256 of the file
 *   latest.json                       { version, build, shell, file, size, sha256, tree, notes, signature }
 * Run after `npm run build && npm run desktop:bundle`.
 *
 * SYNTECH_UPDATE_KEY (the private key, tools/desktop/update-key.cjs) signs latest.json. It must be the
 * private half of a key the shell trusts (UPDATE_KEYS in desktop/updater.ts): a wrong key fails HERE, not on
 * people's computers. Without a key latest.json is not signed, and the installed apps only point to the
 * download page. On GitHub the pack is made by the job that builds, and signed by another one, which installs
 * nothing: no library of other people ever runs next to the key. This file needs only Node.
 *
 * tools/verify/verify-update.cjs uses the same functions to make its good, broken and forged updates.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '../..');
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** The app code of this checkout: [[path in the pack, bytes], …] */
function appCode() {
  const files = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) walk(abs, `${rel}${e.name}/`);
      else if (e.isFile() && !e.name.endsWith('.map')) files.push([rel + e.name, fs.readFileSync(abs)]);
    }
  };
  walk(path.join(ROOT, 'dist-desktop/dist'), 'dist/');
  if (!files.some(([p]) => p === 'dist/app.bin')) throw new Error('dist-desktop/dist/app.bin is missing — run npm run desktop:bundle first');
  files.push(['server.cjs', fs.readFileSync(path.join(ROOT, 'dist-desktop/server.cjs'))]);
  return files;
}

/** The private key from its text (SYNTECH_UPDATE_KEY), and its public half in the form of UPDATE_KEYS. */
function readKey(text) {
  try {
    const key = crypto.createPrivateKey({ key: Buffer.from(text.trim(), 'base64'), format: 'der', type: 'pkcs8' });
    return { key, pub: crypto.createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64') };
  } catch {
    throw new Error('SYNTECH_UPDATE_KEY is not a key made by tools/desktop/update-key.cjs');
  }
}

/** { pack, manifest } — signed when there is a key. */
function makeUpdate({ files, info, notes = '', key = null }) {
  const list = Buffer.from(JSON.stringify(files.map(([p, body]) => ({ p, n: body.length, h: sha256(body) }))), 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(list.length);
  const pack = zlib.gzipSync(Buffer.concat([Buffer.from('SYNPACK2\n', 'latin1'), len, list, ...files.map(([, body]) => body)]), { level: 9 });
  const manifest = {
    version: info.version, build: info.build, shell: info.shell,
    file: `VFX-SYNTECH-update-${info.build}.pack`, size: pack.length, sha256: sha256(pack), tree: sha256(list), notes,
  };
  return { pack, manifest: key ? sign(manifest, key) : manifest };
}

/* Same text, same order as signedText() in desktop/updater.ts. */
function sign(m, key) {
  const text = JSON.stringify(['vfx-syntech-update', 2, m.version, m.build, m.shell, m.file, m.size, m.sha256, m.tree, m.notes]);
  return { ...m, signature: crypto.sign(null, Buffer.from(text, 'utf8'), key).toString('base64') };
}

/** SYNTECH_UPDATE_KEY, if it is there and if it is one the installed apps trust. */
function keyFromEnv() {
  if (!(process.env.SYNTECH_UPDATE_KEY || '').trim()) {
    console.log(`${process.env.GITHUB_ACTIONS ? '::warning title=Update not signed::' : 'WARNING: '}SYNTECH_UPDATE_KEY is missing: installed apps will not install this build by themselves, they will only open the download page (docs/workflow/DESKTOP.md, "La firma").`);
    return null;
  }
  const { key, pub } = readKey(process.env.SYNTECH_UPDATE_KEY);
  const listed = (fs.readFileSync(path.join(ROOT, 'desktop/updater.ts'), 'utf8').match(/export const UPDATE_KEYS: string\[\] = \[([^\]]*)\]/) || [])[1];
  if (listed === undefined) throw new Error('UPDATE_KEYS not found in desktop/updater.ts');
  if (![...listed.matchAll(/"([^"]+)"/g)].some((x) => x[1] === pub)) throw new Error('SYNTECH_UPDATE_KEY is not the key the installed apps trust (UPDATE_KEYS in desktop/updater.ts)');
  return key;
}

module.exports = { appCode, readKey, makeUpdate };

if (require.main === module) {
  const signing = process.argv[2] === '--sign';
  const out = path.resolve(process.argv[signing ? 3 : 2] || path.join(ROOT, 'release'));
  const latest = path.join(out, 'latest.json');
  let m;
  if (signing) {
    m = JSON.parse(fs.readFileSync(latest, 'utf8'));
    const pack = fs.readFileSync(path.join(out, path.basename(m.file)));
    if (pack.length !== m.size || sha256(pack) !== m.sha256) throw new Error(`${m.file} is not the one latest.json describes`);
    const key = keyFromEnv();
    if (key) m = sign(m, key);
  } else {
    const info = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist-desktop/build.json'), 'utf8'));
    if (info.testKey) throw new Error('dist-desktop is a test copy (SYNTECH_TEST_KEY): run npm run desktop:bundle without it');
    const made = makeUpdate({ files: appCode(), info, notes: process.argv[3] || '', key: process.env.SYNTECH_UPDATE_KEY ? keyFromEnv() : null });
    m = made.manifest;
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, m.file), made.pack);
  }
  fs.writeFileSync(latest, JSON.stringify(m, null, 2) + '\n');
  console.log(`${m.file}: ${(m.size / 1e6).toFixed(1)} MB, ${m.signature ? 'signed' : 'NOT signed'}`);
}
