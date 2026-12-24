/*
 * The desktop app does not carry its pages in the clear (docs/workflow/16-SECURITY.md §5).
 *
 * An Electron package opens with one command, and the folder inside is a complete web app: put on any web server it
 * runs. So the desktop build keeps every page, script and style sheet of ours in one encrypted file, app.bin, and the
 * app's own server reads them from there (desktop/server.ts). Other people's libraries, fonts, pictures and models stay
 * as files. Each build has its own key, and the key is inside the app: this is a lock on the door, not a safe — it
 * stops who copies folders, not who takes the program apart.
 *
 * app.bin   "SYNSEAL1" + iv (12) + tag (16) + AES-256-GCM( deflate( u32 BE length + JSON [[path, size]…] + the files ) )
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OURS = (p) => /\.(html|js|mjs|css|json)$/.test(p) && !/(^|\/)vendor\//.test(p);

/** Copies `from` (a built, protected dist/) into the new folder `to`, our code sealed with `key`. */
export function sealTree(from, to, key) {
  if (!fs.existsSync(path.join(from, 'index.html'))) throw new Error(`${from}/index.html is missing — run npm run build first`);
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  const list = [];
  const bodies = [];
  let open = 0;
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const abs = path.join(dir, e.name);
      const p = rel + e.name;
      if (e.isDirectory()) walk(abs, p + '/');
      else if (OURS(p)) {
        const body = fs.readFileSync(abs);
        list.push([p, body.length]);
        bodies.push(body);
      } else if (!p.endsWith('.map')) {
        fs.mkdirSync(path.dirname(path.join(to, p)), { recursive: true });
        fs.copyFileSync(abs, path.join(to, p));
        open++;
      }
    }
  };
  walk(from, '');
  const index = Buffer.from(JSON.stringify(list), 'utf8');
  const size = Buffer.alloc(4);
  size.writeUInt32BE(index.length);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(zlib.deflateRawSync(Buffer.concat([size, index, ...bodies]), { level: 9 })), c.final()]);
  fs.writeFileSync(path.join(to, 'app.bin'), Buffer.concat([Buffer.from('SYNSEAL1', 'latin1'), iv, c.getAuthTag(), body]));
  return { sealed: list.length, open, bytes: body.length };
}
