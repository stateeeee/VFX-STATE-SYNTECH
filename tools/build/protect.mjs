/*
 * Protects the app's own code in a folder that is about to be distributed (docs/workflow/16-SECURITY.md §5).
 *
 *   node tools/build/protect.mjs dist             after `vite build`
 *   import { protectTree } from '…/protect.mjs'    await protectTree(dir, { esbuild, typescript })
 *
 * The files in public/effects are the source of truth and carry years of notes: how every look is made, why, which
 * bug was where. Copied as they are, they are a manual for whoever wants to clone the app. Here every page, script
 * and style sheet of ours is rewritten in place without comments, with short local names, on few lines, shaders
 * included, under a copyright line. What the code does is identical: ids, globals (window.SynLab, window.SynFx…),
 * top-level names (the pages' onclick="…" use them) and storage keys do not change, and
 * tools/verify/verify-protected.cjs compares the pictures of the ten effects before and after.
 *
 * It makes copying the code slow and unpleasant, not impossible: what runs on somebody's computer can always be
 * studied. The rest is done by the licence, the private repository and what stays on our servers.
 *
 * Left alone: vendor/ (other people's code, with its licences) and assets/ (already minified by Vite: only the
 * copyright line is added). Source maps are deleted.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OWNER = 'VFX SYNTECH. Copyright (c) 2026 State. All rights reserved.';
const BANNER = `/*! ${OWNER} */\n`;
const HTML_BANNER = `<!-- ${OWNER} -->\n`;

/* ── shaders: GLSL lives in template strings, where a minifier does not look ──────────────────────────────────── */
const GLSL =
  /\bvoid\s+main\s*\(|\bgl_[A-Z]\w+|\b(?:uniform|varying|attribute)\s+(?:(?:low|medium|high)p\s+)?\w+\s+\w+|\b(?:vec[234]|mat[234]|float)\s+\w+\s*(?:\(|=|;)/;
const MARKUP = /<\/?(?:div|span|button|svg|label|input|p|b|br)\b/i;

/* `parts` are the pieces of one template between its ${…}. Comments and indentation go; a line break stays wherever
   the preprocessor needs one, and next to every ${…} (it may stand for whole lines). */
function squeezeShader(parts) {
  const MARK = '\u0001';
  const src = parts.join(MARK);
  const marks = (s) => MARK.repeat(s.split(MARK).length - 1);
  let out = '';
  let i = 0;
  while (i < src.length) {
    if (src.startsWith('//', i)) {
      const stops = [src.indexOf('\n', i), src.indexOf('\\n', i)].filter((k) => k >= 0); // a real line break or a written "\n"
      const end = stops.length ? Math.min(...stops) : src.length;
      const kept = marks(src.slice(i, end));
      if (kept) out += '//' + kept; // a ${…} inside a comment stays inside one
      i = end;
    } else if (src.startsWith('/*', i)) {
      const close = src.indexOf('*/', i + 2);
      const end = close < 0 ? src.length : close + 2;
      const kept = marks(src.slice(i, end));
      out += kept ? `/*${kept}*/` : ' ';
      i = end;
    } else out += src[i++];
  }
  const free = (l) => !l.startsWith('#') && !l.includes(MARK) && !l.endsWith('\\') && !l.includes('//') && !l.includes('\\n');
  let text = /^\s*\n/.test(out) ? '\n' : '';
  let previous = null;
  for (const line of out.split('\n').map((l) => l.trim())) {
    if (line === '') continue;
    if (previous !== null) text += free(previous) && free(line) ? ' ' : '\n';
    text += line;
    previous = line;
  }
  if (/\n\s*$/.test(out)) text += '\n'; // what is joined after this string may start with a directive
  const done = text.split(MARK);
  if (done.length !== parts.length) throw new Error('shader: the ${…} do not match');
  return done;
}

function squeezeShaders(code, ts, name, count) {
  const file = ts.createSourceFile(name, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const edits = [];
  const inner = (node) => {
    // the raw text between the delimiters: `…` | `…${ | }…${ | }…`
    const open = node.kind === ts.SyntaxKind.TemplateHead || node.kind === ts.SyntaxKind.TemplateMiddle;
    return { from: node.getStart(file) + 1, to: node.getEnd() - (open ? 2 : 1) };
  };
  const visit = (node) => {
    let pieces = null;
    if (node.kind === ts.SyntaxKind.NoSubstitutionTemplateLiteral) pieces = [node];
    else if (node.kind === ts.SyntaxKind.TemplateExpression) pieces = [node.head, ...node.templateSpans.map((s) => s.literal)];
    if (pieces) {
      const spans = pieces.map(inner);
      const raw = spans.map((s) => code.slice(s.from, s.to));
      const all = raw.join(' ');
      if (GLSL.test(all) && !MARKUP.test(all)) {
        squeezeShader(raw).forEach((text, k) => edits.push({ ...spans[k], text }));
        count.shaders++;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  edits.sort((a, b) => b.from - a.from);
  for (const e of edits) code = code.slice(0, e.from) + e.text + code.slice(e.to);
  return code;
}

/* ── one script, one style sheet, one page ─────────────────────────────────────────────────────────────────────── */
function makeTools(esbuild, ts, count) {
  const js = async (code, name, module = false) => {
    const r = await esbuild.transform(squeezeShaders(code, ts, name, count), {
      loader: 'js',
      sourcefile: name,
      minify: true,
      legalComments: 'none',
      target: 'esnext',
      ...(module ? { format: 'esm' } : {}), // a classic script gets no format: its top-level names are global, they stay
    });
    return r.code.trimEnd();
  };
  const css = async (code, name) => {
    const r = await esbuild.transform(code, { loader: 'css', sourcefile: name, minify: true, legalComments: 'none', target: 'esnext' });
    return r.code.trimEnd();
  };

  const page = async (html, name) => {
    const TAG = /<\/?([a-zA-Z][\w-]*)(?:"[^"]*"|'[^']*'|[^'">])*>/y;
    let out = '';
    let i = 0;
    let n = 0;
    while (i < html.length) {
      const lt = html.indexOf('<', i);
      if (lt < 0) {
        out += html.slice(i);
        break;
      }
      out += html.slice(i, lt);
      i = lt;
      if (html.startsWith('<!--', i)) {
        const end = html.indexOf('-->', i + 4);
        if (end < 0) throw new Error(`${name}: a comment is not closed`);
        i = end + 3;
        continue;
      }
      TAG.lastIndex = i;
      const tag = TAG.exec(html);
      if (!tag) {
        out += '<';
        i++;
        continue;
      }
      out += tag[0];
      i += tag[0].length;
      const el = tag[1].toLowerCase();
      if (tag[0][1] === '/' || !['script', 'style', 'textarea', 'title'].includes(el)) continue;
      const CLOSE = new RegExp(`</${el}[\\s>]`, 'gi');
      CLOSE.lastIndex = i;
      const close = CLOSE.exec(html);
      if (!close) throw new Error(`${name}: <${el}> is not closed`);
      const body = html.slice(i, close.index);
      i = close.index;
      const where = `${name}#${el}${++n}`;
      const type = /\stype\s*=\s*["']?([^"'\s>]+)/i.exec(tag[0])?.[1]?.toLowerCase() ?? '';
      if (body.trim() === '') out += body;
      else if (el === 'style') out += await css(body, where);
      else if (el !== 'script') out += body;
      else if (type === '' || type === 'text/javascript') out += await js(body, where);
      else if (type === 'module') out += await js(body, where, true);
      else if (type === 'importmap' || type === 'application/json') out += JSON.stringify(JSON.parse(body));
      else throw new Error(`${name}: unknown script type "${type}"`);
    }
    out = out.replace(/[ \t]+$/gm, '').replace(/\n{2,}/g, '\n');
    const doctype = /^\s*<!doctype[^>]*>\s*/i.exec(out)?.[0] ?? '';
    return (doctype ? doctype.trim() + '\n' : '') + HTML_BANNER + out.slice(doctype.length);
  };
  return { js, css, page };
}

/* ── the folder ────────────────────────────────────────────────────────────────────────────────────────────────── */
export async function protectTree(dir, { esbuild, typescript } = {}) {
  dir = path.resolve(dir);
  const fromSources = path.relative(path.join(ROOT, 'public'), dir);
  if (!fs.existsSync(dir)) throw new Error(`protect: there is no ${dir}`);
  if (!fromSources.startsWith('..') || fs.existsSync(path.join(dir, '.git')) || fs.existsSync(path.join(dir, 'public/effects')))
    throw new Error(`protect: ${dir} holds the sources, not a copy made for distribution`);
  esbuild ??= await import('esbuild');
  typescript ??= (await import('typescript')).default;

  const report = { files: 0, before: 0, after: 0, shaders: 0, maps: 0 };
  const { js, css, page } = makeTools(esbuild, typescript, report);
  const found = fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath ?? e.path, e.name));
  for (const file of found) {
    const rel = path.relative(dir, file).split(path.sep).join('/');
    const ext = path.extname(file).toLowerCase();
    if (ext === '.map') {
      fs.rmSync(file);
      report.maps++;
      continue;
    }
    if (!['.html', '.js', '.mjs', '.css'].includes(ext) || /(^|\/)vendor\//.test(rel)) continue;
    const src = fs.readFileSync(file, 'utf8');
    if (src.slice(0, 300).includes(OWNER)) continue; // done already
    let out;
    if (/(^|\/)assets\//.test(rel)) out = BANNER + src.replace(/\n?\/\/# sourceMappingURL=.*\s*$/, '\n');
    else if (ext === '.html') out = await page(src, rel);
    else if (ext === '.css') out = BANNER + (await css(src, rel)) + '\n';
    else out = BANNER + (await js(src, rel, ext === '.mjs')) + '\n';
    fs.writeFileSync(file, out);
    report.files++;
    report.before += Buffer.byteLength(src);
    report.after += Buffer.byteLength(out);
  }
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const dirs = process.argv.slice(2);
  if (!dirs.length) {
    console.error('usage: node tools/build/protect.mjs <folder to distribute> …');
    process.exit(1);
  }
  for (const d of dirs) {
    const r = await protectTree(d);
    const kB = (n) => (n / 1024).toFixed(0);
    console.log(`protected ${d}: ${r.files} files, ${kB(r.before)} kB -> ${kB(r.after)} kB, ${r.shaders} shaders, ${r.maps} source maps removed`);
  }
}
