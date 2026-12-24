/*
 * Writes dist-desktop/build.json — which build of the app code this is.
 * The self-updater (desktop/updater.ts) compares these numbers.
 *
 *   version  package.json "version" (what people read)
 *   build    GitHub's run number of the Desktop workflow (always goes up),
 *            or SYNTECH_BUILD, or 0 for a local build (never offered as an update)
 *   shell    SHELL_API from desktop/updater.ts (which shell this code needs)
 *   testKey  only with SYNTECH_TEST_KEY=<public key>, i.e. only in the copy the
 *            automatic tests drive: it trusts that key instead of the operator's,
 *            and a debugger may be attached to it (desktop/main.ts, SEALED).
 *            tools/verify/verify-sealed.cjs fails if a published app carries it.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '../..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const updater = fs.readFileSync(path.join(ROOT, 'desktop/updater.ts'), 'utf8');
const m = updater.match(/export const SHELL_API = (\d+);/);
if (!m) throw new Error('SHELL_API not found in desktop/updater.ts');
const build = parseInt(process.env.SYNTECH_BUILD || process.env.GITHUB_RUN_NUMBER || '0', 10);
const info = { version: pkg.version, build, shell: Number(m[1]) };
if (process.env.SYNTECH_TEST_KEY) info.testKey = process.env.SYNTECH_TEST_KEY.trim();
fs.mkdirSync(path.join(ROOT, 'dist-desktop'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'dist-desktop/build.json'), JSON.stringify(info, null, 2) + '\n');
console.log('build.json', JSON.stringify(info));
