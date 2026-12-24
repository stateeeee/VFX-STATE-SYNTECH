/* VFX SYNTECH MCP — protects the copies of our code that go into a package (.mcpb, Docker image).
 *
 *   node scripts/protect.mjs <folder> [<folder> ...]
 *
 * The work is done by the app's own tools/build/protect.mjs (comments out, minified, copyright line; docs/workflow/
 * 16-SECURITY.md), given this package's esbuild and typescript. It rewrites the folders in place: only ever call it on a
 * COPY. Without that file nothing is packed: a package with the readable sources must not go out by accident.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function protectCopies(dirs) {
  const tool = path.resolve(here, '..', '..', 'tools', 'build', 'protect.mjs');
  if (!fs.existsSync(tool)) throw new Error(`${tool} is missing: the package would carry the readable sources. Nothing was packed.`);
  const { protectTree } = await import(pathToFileURL(tool).href);
  const esbuild = await import('esbuild');
  const typescript = (await import('typescript')).default;
  for (const dir of dirs) {
    /* "#!/usr/bin/env node" must be the first line and the copyright line comes first: these files are started with `node` */
    for (const e of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
      const f = path.join(e.parentPath ?? e.path, e.name);
      if (!e.isFile() || !/\.m?js$/.test(e.name)) continue;
      const src = fs.readFileSync(f, 'utf8');
      if (src.startsWith('#!')) fs.writeFileSync(f, src.slice(src.indexOf('\n') + 1));
    }
    const r = await protectTree(dir, { esbuild, typescript });
    process.stderr.write(`[protect] ${dir}: ${r.files} files, ${Math.round(r.before / 1024)} kB -> ${Math.round(r.after / 1024)} kB\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  protectCopies(process.argv.slice(2)).catch((e) => { process.stderr.write(`[protect] ${e.message}\n`); process.exit(1); });
}
