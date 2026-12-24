/*
 * THIRD_PARTY_NOTICES.txt: the notices of everything by other authors that the desktop app carries.
 *
 *   node tools/build/notices.mjs            writes the file (root of the repository)
 *   node tools/build/notices.mjs --check    exits 1 if the file is out of date
 *
 * Run it after `npm ci` at each release. Nothing is written except the notices file.
 *
 * What is listed comes from the build itself:
 *   · the pages' script and style: Vite's module list (vite.config.ts, built in memory);
 *   · the server and the shell of the desktop app: esbuild's metafile (desktop/server.ts, desktop/main.ts);
 *   · public/effects/vendor: every file must belong to a component below, or this script stops.
 * Copyright lines and licence texts are read from node_modules, from the font files and from the vendored files.
 * What no file on disk states (vendored builds without a licence file, code inside the MediaPipe binaries,
 * snippets inside the effects) is written in the tables below: check them when the vendored files change.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'THIRD_PARTY_NOTICES.txt');
const VENDOR = path.join(ROOT, 'public/effects/vendor');
const read = (p) => fs.readFileSync(path.resolve(ROOT, p), 'utf8').replace(/\r\n?/g, '\n');
const hash = (p) => createHash('sha256').update(fs.readFileSync(path.join(VENDOR, p))).digest('hex').slice(0, 16);
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/* ── licence texts that are not in any installed package ───────────────────────────────────────────────────────── */
const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const BSD3 = `Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors
   may be used to endorse or promote products derived from this software
   without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;

const OFL = `SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.`;

/* ── one component: { name, version, licence, copyright[], text, note? } ───────────────────────────────────────── */
const parts = [];
const add = (p) => {
  if (!parts.some((q) => q.name === p.name && q.version === p.version && q.text === p.text)) parts.push(p); // nested copies
};

/* ── npm packages that the bundlers really put in ──────────────────────────────────────────────────────────────── */
const COPY = /^[ \t*#/]*((?:Copyright|COPYRIGHT)[ \t]*(?:\([cC]\)|©|\d|[A-Z])(?!OLDER|OTICE).*|\([cC]\)[ \t]*\d{4}.*|©[ \t]*\d{4}.*)$/;
const isCopy = (l) => COPY.test(l) && !/\[yyyy\]|<year>|COPYRIGHT (HOLDER|OWNER|NOTICE)|Copyright (notice|holder|owner|and |statement|Holder|Owner|Notice)/.test(l);
const copyrightsIn = (text) => [...new Set(text.split('\n').filter(isCopy).map((l) => l.match(COPY)[1].trim()))];

function packageOf(file) {
  const f = file.replace(/\\/g, '/').replace(/^\0/, '').split('?')[0];
  const at = f.lastIndexOf('node_modules/');
  if (at < 0) return null;
  const seg = f.slice(at + 13).split('/');
  const name = seg[0].startsWith('@') ? `${seg[0]}/${seg[1]}` : seg[0];
  return path.resolve(ROOT, f.slice(0, at + 13) + name);
}

function addPackage(dir, sources = []) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const files = fs.readdirSync(dir).sort(byName);
  const licenceFiles = files.filter((f) => /^(licen[cs]e|copying)([.-].*)?$/i.test(f));
  const notices = files.filter((f) => /^notice([.-].*)?$/i.test(f));
  // Vite's LICENSE.md goes on with the licences of what it uses to build: none of that reaches the app.
  let text = licenceFiles.map((f) => read(path.join(dir, f)).split(/^#+ Licenses of bundled dependencies/m)[0].trim()).join('\n\n');
  const licence = typeof pkg.license === 'string' ? pkg.license : (pkg.license?.type ?? pkg.licenses?.map((l) => l.type).join(' OR '));
  if (!licence) throw new Error(`notices: ${pkg.name}@${pkg.version} declares no licence`);
  if (/\b(A?GPL|LGPL|SSPL|CC-BY-NC|UNLICENSED)\b/i.test(licence)) throw new Error(`notices: ${pkg.name} is ${licence}: it cannot go into a closed app as it is`);
  if (!text) {
    const readme = files.find((f) => /^readme/i.test(f));
    const section = readme && /^#+\s*licen[cs]e\b[\s\S]*/im.exec(read(path.join(dir, readme)))?.[0];
    if (section && section.includes('Permission is hereby granted')) text = section.trim();
    else if (licence === 'MIT') text = MIT;
    else if (licence === 'Apache-2.0') text = apache();
    else throw new Error(`notices: ${pkg.name}@${pkg.version} (${licence}) has no licence file`);
  }
  let copyright = copyrightsIn(text);
  for (const s of sources) {
    if (copyright.length) break;
    copyright = copyrightsIn(fs.readFileSync(s, 'utf8').slice(0, 1500)).slice(0, 2);
  }
  if (!copyright.length) {
    const who = (a) => (typeof a === 'string' ? a : a?.name);
    const author = who(pkg.author) ?? who(pkg.contributors?.[0]) ?? who(pkg.maintainers?.[0]);
    copyright = [author ? `Copyright (c) ${author.replace(/\s*[<(].*$/, '')} (author named in package.json)` : '(the package states no copyright line)'];
  }
  const note = notices.map((f) => read(path.join(dir, f)).trim()).join('\n\n');
  add({ name: pkg.name, version: pkg.version, licence, copyright, text, note });
}

const apache = () => read('node_modules/@google/genai/LICENSE').trim();

async function bundledPackages() {
  const found = new Map(); // folder -> source files bundled
  const see = (file) => {
    const dir = packageOf(file);
    if (!dir) return;
    if (!found.has(dir)) found.set(dir, []);
    const src = path.resolve(ROOT, file.replace(/^\0/, '').split('?')[0]);
    if (fs.existsSync(src) && fs.statSync(src).isFile()) found.get(dir).push(src);
  };

  process.env.NODE_ENV = 'production';
  const vite = await import('vite');
  const out = await vite.build({ root: ROOT, configFile: path.join(ROOT, 'vite.config.ts'), logLevel: 'silent', build: { write: false, sourcemap: false } });
  for (const o of (Array.isArray(out) ? out : [out]).flatMap((r) => r.output)) {
    if (o.type === 'chunk') {
      for (const id of o.moduleIds) {
        see(id);
        if (id.includes('vite/')) see('node_modules/vite/package.json'); // Vite's own helpers in the bundle
      }
    } else if (o.fileName.endsWith('.css') && /\btailwindcss v\d/.test(String(o.source))) see('node_modules/tailwindcss/package.json');
  }

  const esbuild = await import('esbuild');
  for (const entry of ['desktop/server.ts', 'desktop/main.ts']) {
    const r = await esbuild.build({ absWorkingDir: ROOT, entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', external: ['electron', 'vite'], minify: true, write: false, metafile: true, outfile: 'bundle.cjs', logLevel: 'silent' });
    for (const o of Object.values(r.metafile.outputs)) for (const [file, v] of Object.entries(o.inputs)) if (v.bytesInOutput > 0) see(file);
  }
  for (const [dir, sources] of [...found].sort((a, b) => byName(a[0], b[0]))) addPackage(dir, sources.sort(byName));
  return parts.length; // nested copies of one version count once
}

/* ── fonts: copyright, family and version from the name table of each woff2 ────────────────────────────────────── */
function fontNames(file) {
  const b = fs.readFileSync(file);
  const known = { 5: 'name', 10: 'glyf', 11: 'loca' };
  let at = 48;
  const num = () => {
    let v = 0;
    for (;;) {
      const c = b[at++];
      v = v * 128 + (c & 127);
      if (!(c & 128)) return v;
    }
  };
  const tables = [];
  for (let i = 0; i < b.readUInt16BE(12); i++) {
    const flags = b[at++];
    let tag = known[flags & 63];
    if ((flags & 63) === 63) {
      tag = b.toString('latin1', at, at + 4);
      at += 4;
    }
    let size = num();
    const transformed = tag === 'glyf' || tag === 'loca' ? flags >> 6 !== 3 : flags >> 6 !== 0;
    if (transformed) size = num();
    tables.push([tag, size]);
  }
  const data = zlib.brotliDecompressSync(b.subarray(at, at + b.readUInt32BE(20)));
  let from = 0;
  for (const [tag, size] of tables) {
    if (tag !== 'name') {
      from += size;
      continue;
    }
    const t = data.subarray(from, from + size);
    const names = {};
    for (let i = 0; i < t.readUInt16BE(2); i++) {
      const [platform, , , id, length, offset] = [0, 2, 4, 6, 8, 10].map((k) => t.readUInt16BE(6 + 12 * i + k));
      const raw = t.subarray(t.readUInt16BE(4) + offset, t.readUInt16BE(4) + offset + length);
      names[id] ??= platform === 1 ? raw.toString('latin1') : Buffer.from(raw).swap16().toString('utf16le');
    }
    return names;
  }
  throw new Error(`notices: ${file} has no name table`);
}

function fonts() {
  const families = new Map();
  for (const f of fs.readdirSync(path.join(VENDOR, 'fonts')).sort(byName)) {
    if (f.endsWith('.css')) continue;
    if (!f.endsWith('.woff2')) throw new Error(`notices: unknown file in vendor/fonts: ${f}`);
    const n = fontNames(path.join(VENDOR, 'fonts', f));
    const family = n[16] ?? n[1].replace(/ (Thin|ExtraLight|Light|Medium|SemiBold|Bold|ExtraBold|Black)$/, '');
    families.set(family, { version: String(n[5]).replace(/^Version |;.*$/g, ''), copyright: n[0] });
  }
  for (const [name, f] of families) add({ name: `${name} (font)`, version: f.version, licence: 'SIL Open Font License 1.1', copyright: [f.copyright], text: OFL });
}

/* ── vendored files ────────────────────────────────────────────────────────────────────────────────────────────── */
const PINNED = {
  'three.min.js': '9274bbcec8d96168', 'three160/three.module.js': '3e690ac7d180b0aa', 'mp4-muxer.min.js': '033071368709645b',
  'mediapipe/tasks-vision/vision_bundle.mjs': 'a229ff5bd4b6cf33', 'mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm': '3431f70071f3980b',
  'mediapipe/selfie_segmentation/selfie_segmentation_solution_simd_wasm_bin.wasm': 'd93e73677ef1fe79',
};
const COVERED = /^(three\.min\.js|three160\/|mp4-muxer\.min\.js|mediapipe\/(tasks-vision|selfie_segmentation)\/|fonts\/)/;

function vendored() {
  for (const e of fs.readdirSync(VENDOR, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const rel = path.relative(VENDOR, path.join(e.parentPath ?? e.path, e.name)).split(path.sep).join('/');
    if (!COVERED.test(rel)) throw new Error(`notices: public/effects/vendor/${rel} belongs to no component: add it to tools/build/notices.mjs`);
  }
  for (const [file, want] of Object.entries(PINNED)) {
    if (hash(file) !== want) throw new Error(`notices: vendor/${file} changed (${hash(file)}): update its version and notices in tools/build/notices.mjs`);
  }
  const three128 = read('node_modules/three/LICENSE').trim();
  const three160 = read(path.join(VENDOR, 'three160/LICENSE')).trim();
  add({ name: 'three.js (vendored build, used by Blob Tracker)', version: 'r128', licence: 'MIT', copyright: copyrightsIn(three128), text: three128 });
  add({ name: 'three.js and its post-processing add-ons (vendored)', version: 'r160', licence: 'MIT', copyright: copyrightsIn(three160), text: three160 });
  add({ name: 'mp4-muxer (vendored)', version: '5.2.2', licence: 'MIT', copyright: ['Copyright (c) 2023 Vanilagy'], text: MIT });

  const mp = (name, version, note) => add({ name, version, licence: 'Apache-2.0', copyright: ['Copyright The MediaPipe Authors'], text: apache(), note });
  mp('@mediapipe/tasks-vision (vendored: vision_bundle.mjs, wasm)', '0.10.3');
  mp('@mediapipe/selfie_segmentation (vendored: script, wasm, models)', '0.1.1675465747', 'The script contains parts of the Closure Library, Copyright The Closure Library Authors, Apache-2.0.');
  mp('MediaPipe models: face_landmarker, hand_landmarker, pose_landmarker_lite, selfie_segmenter, selfie_multiclass_256x256', 'as vendored', 'Distributed by Google under the Apache License 2.0, as stated on their model cards. Copyright Google LLC.');
}

/* Code compiled into the MediaPipe .wasm files (their build paths and OpenCV build report name it). The npm
   packages carry no notices for it, so names and copyright lines are written here. */
function insideMediaPipe() {
  const inside = (name, version, licence, copyright, text, note) => add({ name: `${name} (inside the MediaPipe .wasm files)`, version, licence, copyright: [copyright], text, note });
  inside('TensorFlow Lite, ruy, gemmlowp', 'as built', 'Apache-2.0', 'Copyright The TensorFlow Authors; Copyright Google LLC', apache());
  inside('Abseil', 'as built', 'Apache-2.0', 'Copyright The Abseil Authors', apache());
  inside('OpenCV', '4.7.0 / 4.8.0', 'Apache-2.0', 'Copyright (C) OpenCV team and contributors', apache());
  inside('FlatBuffers', 'as built', 'Apache-2.0', 'Copyright Google LLC', apache());
  inside('SentencePiece', 'as built', 'Apache-2.0', 'Copyright Google Inc.', apache());
  inside('XNNPACK', 'as built', 'BSD-3-Clause', 'Copyright (c) Facebook, Inc. and its affiliates. Copyright 2019 Google LLC', BSD3);
  inside('Protocol Buffers', 'as built', 'BSD-3-Clause', 'Copyright 2008 Google Inc.  All rights reserved.', BSD3);
  inside('Eigen', 'as built', 'MPL-2.0', 'Copyright the Eigen authors', read('node_modules/lightningcss/LICENSE').trim(), 'The source code of Eigen is available at https://gitlab.com/libeigen/eigen');
  inside('General purpose FFT package (fft2d)', 'as built', 'permissive, notice below', 'Copyright Takuya OOURA, 1996-2001', 'You may use, copy, modify and distribute this code for any purpose (include commercial use) and without fee. Please refer to this package when you modify this code.');
}

/* Short pieces of other people's code inside our own effect files. */
function snippets() {
  add({ name: 'Simplex noise 3D shader, webgl-noise (Point Cloud effect)', version: '-', licence: 'MIT', copyright: ['Copyright (C) 2011 by Ashima Arts (Simplex noise)', 'Copyright (C) 2011-2016 by Stefan Gustavson'], text: MIT });
  add({ name: 'SimplexNoise, as in the three.js examples (Blob Tracker effect)', version: '-', licence: 'MIT', copyright: copyrightsIn(read('node_modules/three/LICENSE')), text: read('node_modules/three/LICENSE').trim() });
  add({ name: '"Hash without Sine" shader function (Quadtree effect)', version: '-', licence: 'MIT', copyright: ['Copyright (c) 2014 David Hoskins'], text: MIT });
}

/* ── the file ──────────────────────────────────────────────────────────────────────────────────────────────────── */
const body = (text) =>
  text
    .split('\n')
    .filter((l) => !isCopy(l) && !/^\s*(\(?(the )?(MIT|ISC) licen[cs]e( \((MIT|ISC)\))?\)?|all rights reserved\.?|#+.*)\s*$/i.test(l))
    .join('\n')
    .trim();
const key = (text) => (/Apache License\s+Version 2\.0, January 2004/.test(text) ? 'apache-2.0' : body(text).toLowerCase().replace(/[“”"'`*]/g, '').replace(/\s+/g, ' '));

function render() {
  const groups = new Map();
  for (const p of parts) {
    const k = key(p.text);
    if (!groups.has(k)) groups.set(k, { text: k === 'apache-2.0' ? apache() : body(p.text), members: [] });
    groups.get(k).members.push(p);
  }
  const RULE = '='.repeat(100);
  const sorted = [...groups.values()].map((g) => ({ ...g, members: g.members.sort((a, b) => byName(a.name, b.name) || byName(a.version, b.version)) }));
  sorted.sort((a, b) => byName(a.members[0].licence, b.members[0].licence) || b.members.length - a.members.length || byName(a.members[0].name, b.members[0].name));
  let out = `VFX SYNTECH: NOTICES OF SOFTWARE, FONTS AND MODELS BY OTHER AUTHORS

VFX SYNTECH is proprietary software (see its licence). It contains the works listed here, which remain under
their own licences. Nothing in the licence of VFX SYNTECH limits the rights those licences give you.

ELECTRON AND CHROMIUM
The desktop app runs on Electron (Copyright (c) Electron contributors; Copyright (c) 2013-2020 GitHub Inc.;
MIT licence), which contains Chromium (Copyright The Chromium Authors), Node.js, V8 and FFmpeg (LGPL 2.1 or
later, as a separate library) among many others. Their copyright notices and licence texts come in the file
LICENSES.chromium.html next to the app.

CONTENTS
${sorted.map((g, i) => g.members.map((m) => `  ${m.name} ${m.version}  [${m.licence}, section ${i + 1}]`).join('\n')).join('\n')}
`;
  sorted.forEach((g, i) => {
    const licences = [...new Set(g.members.map((m) => m.licence))].join(', ');
    out += `\n\n${RULE}\nSECTION ${i + 1}: ${licences}\n${RULE}\n\nUsed by:\n`;
    for (const m of g.members) {
      out += `\n- ${m.name} ${m.version}\n${m.copyright.map((c) => `    ${c}\n`).join('')}`;
      if (m.note) out += m.note.split('\n').map((l) => `    ${l}`.trimEnd()).join('\n') + '\n';
    }
    out += `\nLicence text:\n\n${g.text}\n`;
  });
  return out.replace(/[ \t]+$/gm, '');
}

const packages = await bundledPackages();
fonts();
vendored();
insideMediaPipe();
snippets();
const text = render();
const summary = `${parts.length} components (${packages} npm packages from the bundles)`;
if (process.argv.includes('--check')) {
  const have = fs.existsSync(OUT) ? read(OUT) : '';
  if (have !== text) {
    console.error('notices: THIRD_PARTY_NOTICES.txt is out of date: run node tools/build/notices.mjs');
    process.exit(1);
  }
  console.log(`notices: up to date, ${summary}`);
} else {
  fs.writeFileSync(OUT, text);
  console.log(`notices: wrote THIRD_PARTY_NOTICES.txt, ${summary}`);
}
