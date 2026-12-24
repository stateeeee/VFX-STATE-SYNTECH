/*
 * Bundles the code that does not run in the page (esbuild).
 *
 *   node tools/build/bundle.mjs server    dist-server/server.cjs   the web server (`npm start`)
 *   node tools/build/bundle.mjs desktop   dist-desktop/main.cjs    the desktop shell
 *                                         dist-desktop/server.cjs  the same server, inside the app (desktop/server.ts)
 *                                         dist-desktop/dist/       dist/ with our code sealed in app.bin (seal.mjs)
 *
 * The web server is NOT written into dist/: that folder is what visitors can download, and the server's
 * code and the AI prompts are not for them. Both builds of the server take themselves for "production"
 * unless they are told otherwise, so a forgotten NODE_ENV never starts the development server in public.
 * The desktop bundles are minified and carry no comments and no source map.
 */
import { build } from 'esbuild';
import { randomBytes } from 'node:crypto';
import { copyFileSync, rmSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sealTree } from './seal.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const COPYRIGHT = '/*! VFX SYNTECH. Copyright (c) 2026 State. All rights reserved. */';
const PRODUCTION = "process.env.NODE_ENV ||= 'production';";
const common = { absWorkingDir: ROOT, bundle: true, platform: 'node', format: 'cjs', logLevel: 'info' };
const closed = { minify: true, keepNames: true, legalComments: 'none', metafile: true };

/* A module that is looked for at run time is looked for on the person's disk, next to an update and in the folders
   above it: whoever puts a file there would run inside the app. So the app's bundles ask for nothing of the kind. */
function onlyBuiltIns(result, allowed = []) {
  for (const [file, out] of Object.entries(result.metafile.outputs)) {
    const others = out.imports.filter((i) => i.external && !isBuiltin(i.path) && !allowed.includes(i.path)).map((i) => i.path);
    if (others.length) throw new Error(`${file} looks for modules outside the app: ${others.join(', ')}`);
  }
}

/* The licence and the notices go into dist/, so the web app and every update of the desktop app carry the ones of their own code. */
copyFileSync(path.join(ROOT, 'LICENSE'), path.join(ROOT, 'dist/LICENSE.txt'));
copyFileSync(path.join(ROOT, 'THIRD_PARTY_NOTICES.txt'), path.join(ROOT, 'dist/THIRD_PARTY_NOTICES.txt'));

const what = process.argv[2];
if (what === 'server') {
  rmSync(path.join(ROOT, 'dist-server'), { recursive: true, force: true });
  await build({
    ...common,
    entryPoints: ['server.ts'],
    outfile: 'dist-server/server.cjs',
    packages: 'external',
    sourcemap: true,
    banner: { js: `${COPYRIGHT}\n${PRODUCTION}` },
  });
} else if (what === 'desktop') {
  onlyBuiltIns(await build({
    ...common,
    ...closed,
    entryPoints: ['desktop/main.ts'],
    outfile: 'dist-desktop/main.cjs',
    external: ['electron'],
    banner: { js: COPYRIGHT },
  }), ['electron']);
  const key = randomBytes(32);
  const half = randomBytes(32);
  const other = key.map((x, i) => x ^ half[i]);
  onlyBuiltIns(await build({
    ...common,
    ...closed,
    entryPoints: ['desktop/server.ts'],
    outfile: 'dist-desktop/server.cjs',
    external: ['vite'], // the development server: with NODE_ENV fixed here, its import is not in the bundle at all
    define: {
      __SEAL_A__: JSON.stringify(half.toString('base64')),
      __SEAL_B__: JSON.stringify(Buffer.from(other).toString('base64')),
      'process.env.NODE_ENV': '"production"',
      // the optional native helpers of the `ws` library
      'process.env.WS_NO_BUFFER_UTIL': '"1"',
      'process.env.WS_NO_UTF_8_VALIDATE': '"1"',
    },
    banner: { js: `${COPYRIGHT}\n${PRODUCTION}` },
  }));
  const s = sealTree(path.join(ROOT, 'dist'), path.join(ROOT, 'dist-desktop/dist'), key);
  console.log(`sealed: ${s.sealed} files of ours in app.bin (${(s.bytes / 1024).toFixed(0)} kB), ${s.open} files as they are`);
} else {
  console.error('usage: node tools/build/bundle.mjs server | desktop');
  process.exit(1);
}
