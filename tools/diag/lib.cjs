/* TEMPORARY diagnostic (export fidelity on real Mac / Windows) — removed before main. */
const http = require('http'), fs = require('fs'), path = require('path'), { execFileSync, execFile, spawnSync } = require('child_process');
const REPO = path.join(__dirname, '../..'), PUBLIC = path.join(REPO, 'public'), HERE = __dirname;
const WORK = process.env.DIAG_DIR || path.join(require('os').tmpdir(), 'syn-diag'), OUT = path.join(WORK, 'out'), MEDIA = path.join(WORK, 'media');
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(MEDIA, { recursive: true });
const opt = (m, k) => { try { const x = require(m); return k ? x[k] : x; } catch { return null; } };
const FFMPEG = process.env.FFMPEG || opt('ffmpeg-static') || 'ffmpeg', FFPROBE = process.env.FFPROBE || opt('ffprobe-static', 'path') || 'ffprobe';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
function serve() {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'POST' && u.pathname === '/__up') {
      const f = path.join(OUT, path.basename(u.searchParams.get('name'))), w = fs.createWriteStream(f);
      req.pipe(w); w.on('finish', () => { res.writeHead(200); res.end(f); }); return;
    }
    let p = decodeURIComponent(u.pathname), file = p.startsWith('/__m/') ? path.join(MEDIA, p.slice(5)) : p.startsWith('/__h/') ? path.join(HERE, p.slice(5)) : path.join(PUBLIC, p);
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end('nf'); }
    const size = fs.statSync(file).size, h = { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    const m = req.headers.range && req.headers.range.match(/bytes=(\d*)-(\d*)/);
    if (m && (m[1] || m[2])) { const s = m[1] ? +m[1] : size - +m[2], e = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1; res.writeHead(206, { ...h, 'Content-Range': `bytes ${s}-${e}/${size}`, 'Content-Length': e - s + 1 }); return fs.createReadStream(file, { start: s, end: e }).pipe(res); }
    res.writeHead(200, { ...h, 'Content-Length': size }); fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, base: `http://127.0.0.1:${srv.address().port}` })));
}
async function openPage(url) {
  const pw = opt('playwright-core') || require('playwright');
  const env = { ...process.env, SYN_URL: 'about:blank' }; delete env.NODE_PATH;
  const app = await pw._electron.launch({ executablePath: require('electron'), args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), path.join(HERE, 'emain.cjs')], env, timeout: 90000 });
  const page = await app.firstWindow(); await page.goto(url, { waitUntil: 'load' });
  return { app, page, close: () => app.close() };
}
const probe = (f) => JSON.parse(execFileSync(FFPROBE, ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', f], { maxBuffer: 1 << 28 }).toString());
const FL = (n, sc = '') => { const t = `settb=1/1000,setpts=N${n ? `,trim=end_frame=${n}` : ''}`; return `[0:v]${t}${sc},format=yuv420p[a];[1:v]${t},format=yuv420p[b];[a][b]psnr;[0:v]${t}${sc},format=yuv420p[c];[1:v]${t},format=yuv420p[d];[c][d]ssim`; };
/* PSNR / SSIM of input A (args) against input B (args) */
function measure(a, b, n, sc) {
  const s = spawnSync(FFMPEG, ['-hide_banner', '-nostats', ...a, ...b, '-lavfi', FL(n, sc), '-an', '-f', 'null', '-'], { maxBuffer: 1 << 28 }).stderr.toString();
  const p = s.match(/PSNR y:([\d.inf]+) u:([\d.inf]+) v:([\d.inf]+)/), z = s.match(/SSIM Y:([\d.]+)/);
  return p ? { y: +(+p[1]).toFixed(2), u: +(+p[2]).toFixed(2), v: +(+p[3]).toFixed(2), ssimY: z && +(+z[1]).toFixed(4) } : { error: s.slice(-400) };
}
const raw = (f, W, H) => ['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`, '-r', '24', '-i', f];
/* one decoded frame as raw planes */
function frame(f, n, W, H) { return spawnSync(FFMPEG, ['-v', 'error', '-i', f, '-vf', `select=eq(n\\,${n})`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-'], { maxBuffer: 1 << 28 }).stdout; }
/* mean Y/U/V of every chart patch */
function patches(buf, W = 1920, H = 1080) {
  const cols = 16, rows = 9, cw = W / cols, ch = H / rows, out = [];
  for (let i = 0; i < cols * rows; i++) {
    const cx = (i % cols + 0.5) * cw, cy = ((i / cols | 0) + 0.5) * ch, r = [];
    for (const [off, w, s, d] of [[0, W, 1, 12], [W * H, W / 2, 2, 6], [W * H * 5 / 4, W / 2, 2, 6]]) { let t = 0, k = 0; for (let y = -d; y < d; y++) for (let x = -d; x < d; x++) { t += buf[off + (((cy / s) | 0) + y) * w + ((cx / s) | 0) + x]; k++; } r.push(t / k); }
    out.push(r);
  }
  return out;
}
module.exports = { REPO, PUBLIC, OUT, MEDIA, HERE, WORK, FFMPEG, FFPROBE, serve, openPage, probe, measure, raw, frame, patches };
