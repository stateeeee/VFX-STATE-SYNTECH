/*
 * Makes the key that signs the app's updates (desktop/updater.ts, docs/workflow/DESKTOP.md "La firma").
 *
 *   node tools/desktop/update-key.cjs <folder>
 *
 * Writes two files into <folder> (which must not be inside the repository):
 *   SYNTECH_UPDATE_KEY.txt   the PRIVATE half, one line. It goes into the repository secret of the same
 *                            name (GitHub → Settings → Secrets and variables → Actions) and into a safe
 *                            place of your own: GitHub never shows it again. Whoever has it can sign
 *                            updates that every installed app accepts.
 *   public-key.txt           the PUBLIC half, one line. It goes into UPDATE_KEYS in desktop/updater.ts.
 * The keys are never printed. The automatic tests use this too, to make a throw-away key of their own.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const dir = path.resolve(process.argv[2] || '');
if (!process.argv[2]) { console.error('usage: node tools/desktop/update-key.cjs <folder outside the repository>'); process.exit(1); }
const rel = path.relative(path.join(__dirname, '../..'), dir);
if (!rel || (!rel.startsWith('..') && !path.isAbsolute(rel))) { console.error('the folder must be outside the repository'); process.exit(1); }

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const priv = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
const pub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
fs.writeFileSync(path.join(dir, 'SYNTECH_UPDATE_KEY.txt'), priv + '\n', { mode: 0o600, flag: 'wx' });
fs.writeFileSync(path.join(dir, 'public-key.txt'), pub + '\n', { flag: 'wx' });
console.log(`written in ${dir}: SYNTECH_UPDATE_KEY.txt (private, keep it secret), public-key.txt`);
