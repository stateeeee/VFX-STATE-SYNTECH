/*
 * Regression checks of the export fixes of 2026-12-23 (EXP-01 … EXP-26): syn-export.js and syn-still.js.
 *
 *   NODE_PATH=/opt/node22/lib/node_modules node tools/verify/verify-fixes-export.cjs [--public=DIR] [--only=rate,sound,…] [--keep]
 *
 * BASE=http://… uses a server that is running (else this script serves --public, default: the repo's public/). The test page and
 * the clips are given by the script itself. Needs ffmpeg / ffprobe and Playwright. The clips are made at the first run in
 * <os tmp>/syn-fixes-export; about four minutes in all, one group about a minute. On the code before the fixes every group fails.
 * Groups: rate (node, no browser) · sound · gpu · take · leave · hidden · notes · attach
 */
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), vm = require('vm'), { execFileSync } = require('child_process');
const arg = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=?(.*)$/); return m ? [m[1], m[2] || true] : [a, true]; }));
const PUBLIC = path.resolve(arg.public || path.join(__dirname, '..', '..', 'public')), DIR = path.join(os.tmpdir(), 'syn-fixes-export');
const ONLY = arg.only ? String(arg.only).split(',') : null, want = (g) => !ONLY || ONLY.includes(g);
fs.mkdirSync(DIR, { recursive: true });
let pass = 0, fail = 0;
const check = (name, ok, extra) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra !== undefined && extra !== '' ? '  (' + String(extra).slice(0, 220) + ')' : ''}`); };

/* ───────── clips ───────── */
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
const at = (n) => path.join(DIR, n);
const make = (name, ...a) => { if (!fs.existsSync(at(name))) { const t = at('tmp_' + name); ff(...a, t); fs.renameSync(t, at(name)); } return at(name); };
const pat = (r, d, s = '160x90') => ['-f', 'lavfi', '-i', `testsrc2=s=${s}:r=${r}:d=${d}`];
const X = ['-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30'];
const BARS = "geq=lum='if(between(Y,0.4*H,0.6*H-1)*between(X,0.1*W,0.9*W-1), if(mod(floor(N/pow(2,floor((X-0.1*W)/(0.08*W)))),2),235,16), 128)':cb=128:cr=128";
const bars = (r, d) => ['-f', 'lavfi', '-i', `color=c=gray:s=320x180:r=${r}:d=${d},${BARS}`];
function clips() {
  for (const [n, r] of [['24', '24'], ['2398', '24000/1001'], ['30', '30'], ['2997', '30000/1001'], ['60', '60'], ['5994', '60000/1001'], ['75', '75']]) {
    make(`obs${n}.mkv`, ...pat(r, 12), ...X); make(`obs${n}.mp4`, '-i', at(`obs${n}.mkv`), '-c', 'copy');       /* "remux to MP4": whole milliseconds */
  }
  make('drop.mp4', ...pat(30, 20), '-vf', "select='not(eq(mod(n,60),30))'", '-fps_mode', 'vfr', ...X);             /* 1 picture in 60 never stored */
  make('phone.mp4', ...pat(30, 20), '-vf', "settb=1/90000,setpts='PTS+round((random(0)-0.5)*12)'", '-fps_mode', 'passthrough', '-enc_time_base', '1/90000', '-video_track_timescale', '90000', ...X, '-bf', '0');
  make('screen.mp4', ...pat(60, 12), '-vf', "select='if(between(t,4,8),not(mod(n,6)),1)'", '-fps_mode', 'vfr', ...X);
  make('p2997.mp4', ...pat('30000/1001', 12), ...X); make('lastlong.mp4', ...pat(30, 3), '-vf', 'setpts=if(eq(N\\,0)\\,0\\,PTS+2/30/TB)', '-fps_mode', 'vfr', ...X);   /* one picture lasts three */
  make('trim.mp4', '-ss', '3.3', '-i', at('p2997.mp4'), '-t', '6', '-c', 'copy');
  make('frag.mp4', ...pat('30000/1001', 12), ...X, '-movflags', 'frag_keyframe+empty_moov');
  make('clicks.m4a', '-f', 'lavfi', '-i', "aevalsrc='if(lt(mod(t,1),0.05),0.8*sin(2*PI*1000*t),0)':s=48000:d=3", '-c:a', 'aac', '-b:a', '160k');
  make('bc30.mp4', ...bars(30, 2), '-f', 'lavfi', '-i', 'sine=440:r=48000', '-shortest', '-c:a', 'aac', ...X);
  make('bc60.webm', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=60:d=4', '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-metadata', 'x=1', '-fflags', '+bitexact');
  make('v30.mp4', ...bars(30, 3), ...X);
  for (const e of ['mp4', 'mkv']) make('late.' + e, '-i', at('v30.mp4'), '-itsoffset', '0.5', '-i', at('clicks.m4a'), '-c', 'copy');
  make('vlate.mp4', '-itsoffset', '0.5', '-i', at('v30.mp4'), '-i', at('clicks.m4a'), '-c', 'copy');
  make('ok.mp4', '-i', at('v30.mp4'), '-i', at('clicks.m4a'), '-c', 'copy');
  const tones = (hz, l) => ['-f', 'lavfi', '-i', `aevalsrc='${hz.map((h) => `0.2*sin(2*PI*${h}*t)`).join('|')}':s=48000:d=2:c=${l}`];
  make('s51.mkv', ...tones([200, 300, 400, 500, 600, 700], '5.1'), '-i', at('v30.mp4'), '-map', '1:v', '-map', '0:a', '-c:v', 'copy', '-c:a', 'flac', '-shortest');
  make('quad.mov', ...tones([200, 300, 400, 500], 'quad'), '-i', at('v30.mp4'), '-map', '1:v', '-map', '0:a', '-c:v', 'copy', '-c:a', 'pcm_s16le', '-shortest');
  make('two.mkv', '-i', at('ok.mp4'), '-map', '0:v', '-map', '0:a', '-map', '0:a', '-c', 'copy');
  make('ac3.mkv', '-i', at('ok.mp4'), '-c:v', 'copy', '-c:a', 'ac3');
}

/* ───────── measuring ───────── */
const probe = (f) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-of', 'json', f]).toString()).streams;
const codes = (f, W, H) => { const b = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-an', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 30 }), out = [];
  for (let o = 0; o + W * H <= b.length; o += W * H) { let N = 0; for (let k = 0; k < 8; k++) if (b[o + (H >> 1) * W + Math.round(W * (0.14 + 0.08 * k))] > 110) N |= 1 << k; out.push(N); } return out; };
const pcm = (f, ch) => { const b = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vn', '-f', 'f32le', '-ar', '48000', '-ac', String(ch), '-'], { maxBuffer: 1 << 28 }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
/* the time of the first click, where the file's own timeline starts at `start` */
const click = (f) => { const a = probe(f).find((s) => s.codec_type === 'audio'); if (!a) return NaN; const p = pcm(f, 1), k = p.findIndex((v) => Math.abs(v) > 0.2); return k / 48000 + Math.max(0, +a.start_time || 0); };
const level = (p, ch, c, hz) => { let re = 0, im = 0, n = 0; for (let i = 24000; i * ch + c < p.length && n < 48000; i++, n++) { re += p[i * ch + c] * Math.cos(2 * Math.PI * hz * i / 48000); im += p[i * ch + c] * Math.sin(2 * Math.PI * hz * i / 48000); } return 2 * Math.hypot(re, im) / n / 0.2; };

/* ───────── node: frame rates, damaged tables ───────── */
async function rates() {
  const file = path.join(PUBLIC, 'effects/shared/syn-export.js');
  const box = { console, Blob, URL, performance, setTimeout, clearTimeout, setInterval, clearInterval, navigator: {}, document: { currentScript: null, addEventListener() {}, createElement: () => ({ style: {} }) } };
  box.window = box; vm.createContext(box); vm.runInContext(fs.readFileSync(file, 'utf8'), box);
  const E = box.SynExport, blob = (n) => new Blob([fs.readFileSync(at(n))]);
  for (const [n, rate, frames] of [['obs24.mp4', 24, 288], ['obs2398.mp4', 23.976, 288], ['obs30.mp4', 30, 360], ['obs2997.mp4', 29.97, 360], ['obs60.mp4', 60, 720], ['obs5994.mp4', 59.94, 720], ['obs75.mp4', 75, 900],
    ['phone.mp4', 30, 600], ['screen.mp4', 60, 720], ['p2997.mp4', 29.97, 360], ['drop.mp4', 30, 600], ['frag.mp4', 29.97], ['obs2997.mkv', 29.97], ['obs60.mkv', 60]]) {
    const r = await E.probeFps(blob(n), null);
    check(`EXP-01/02/20 ${n}: ${rate} fps${frames ? `, ${frames} pictures` : ''}`, Math.abs(r.fps - rate) < 0.001 && r.source === 'container' && (!frames || r.frames === frames), `${r.fps.toFixed(4)} · ${r.frames} · ${r.source}`);
  }
  const src = fs.readFileSync(at('ok.mp4')), last = (b, t) => { let p = -1, q = -1; while ((q = b.indexOf(t, q + 1)) >= 0) p = q; return p; };
  const lie = Buffer.from(src), gaps = Buffer.from(src);
  lie.writeUInt32BE(1, last(lie, 'stsz') + 8); lie.writeUInt32BE(40000000, last(lie, 'stsz') + 12); lie.writeUInt32BE(0xffffffff, last(lie, 'stts') + 12); lie.writeUInt32BE(0x7fffffff, last(lie, 'stsc') + 16);
  gaps.writeUInt32BE(2, last(gaps, 'stsc') + 8); gaps.writeUInt32BE(0, last(gaps, 'stsc') + 16); gaps.writeUInt32BE(0x0fffffff, last(gaps, 'stsc') + 24);
  const m0 = process.memoryUsage(), a0 = m0.arrayBuffers, t0 = Date.now(); let top = 0; const F = box.Float64Array || Float64Array;
  await E._probeAacCopy(new Blob([lie]), 10).catch(() => null); top = (process.resourceUsage().maxRSS / 1024) | 0;
  check('EXP-16 a small file that claims 40 million samples is not believed', top < 500, `${Date.now() - t0} ms, peak ${top} MB, before ${(a0 / 1048576) | 0}`); void F;
  const t1 = Date.now(); await E._probeAacCopy(new Blob([gaps]), 10).catch(() => null);
  check('EXP-16 billions of empty chunks are refused at once', Date.now() - t1 < 500, `${Date.now() - t1} ms`);
}

/* ───────── the test page ───────── */
const PAGE = `<!doctype html><meta charset=utf-8><title>t</title><body><canvas id=cv></canvas><canvas id=two></canvas><canvas id=out></canvas><button id=btn>MP4</button><div id=st></div>
<script src="/effects/shared/syn-export.js"></script><script src="/effects/shared/syn-still.js"></script><script>
window.T={
  async load(name){ const b=await (await fetch('/__clips/'+name)).blob(), v=document.createElement('video'); v.muted=true; v.preload='auto'; v.src=URL.createObjectURL(b);
    await new Promise((r,j)=>{ v.onloadeddata=r; v.onerror=()=>j(new Error('cannot load '+name)); }); return {b,v}; },
  gl(w,h,id){ const c=document.getElementById(id||'cv'); c.width=w; c.height=h; const gl=c.getContext('webgl',{preserveDrawingBuffer:true,alpha:false}), s=(t,x)=>{const o=gl.createShader(t);gl.shaderSource(o,x);gl.compileShader(o);return o;}, p=gl.createProgram();
    gl.attachShader(p,s(gl.VERTEX_SHADER,'attribute vec2 a;varying vec2 v;void main(){v=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0,1);}')); gl.attachShader(p,s(gl.FRAGMENT_SHADER,'precision highp float;varying vec2 v;uniform sampler2D t;void main(){gl_FragColor=texture2D(t,v);}'));
    gl.linkProgram(p);gl.useProgram(p);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.NEAREST);for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
    gl.viewport(0,0,w,h); return {c,gl,lose(){gl.getExtension('WEBGL_lose_context').loseContext();},draw(x){gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,x);gl.drawArrays(gl.TRIANGLES,0,3);return {canvas:c};}}; },
  async render(name,o){ const {b,v}=await T.load(name), g=T.gl(v.videoWidth,v.videoHeight); T.v=v; T.g=g; T.b=b; o=typeof o==='function'?o({v,g,b}):o||{};
    return SynExport.render(Object.assign({video:v,file:b,quality:60,minLong:0,filename:'t.mp4',useFilePicker:false,getFrame:()=>g.draw(v)},o)); },
  /* a file handle: every write goes through on(bytes so far, how many) → may throw */
  handle(on){ const h={name:'picked.mp4',removed:false,bytes:null,async remove(){h.removed=true;},async getFile(){return h.f.getFile();},
    async createWritable(){ h.f=await (await navigator.storage.getDirectory()).getFileHandle('t'+Math.random(),{create:true}); const w=await h.f.createWritable(), wr=w.write, cl=w.close; let n=0,dead=null;
      w.write=async function(d){ if(dead) throw dead; const e=on?on(0,++n):null; if(e){ if(e.sticky) dead=e.error; throw e.error; } return wr.call(w,d); };
      w.close=async function(){ if(dead) throw dead; await cl.call(w); h.bytes=await (await h.f.getFile()).arrayBuffer(); }; return w; }}; return h; },
  pieces(n){ const M=window.Mp4Muxer, F=M.FileSystemWritableFileStreamTarget; window.Mp4Muxer=Object.assign({},M,{FileSystemWritableFileStreamTarget:class extends F{constructor(s,o){super(s,Object.assign({},o,{chunkSize:n}));}}}); return ()=>{window.Mp4Muxer=M;}; },
  muxer:()=>new Promise((r)=>{ const s=document.createElement('script'); s.src='/effects/vendor/mp4-muxer.min.js'; s.onload=r; document.head.appendChild(s); }),
  /* the encoder says "supported" and dies after \`at\` pictures; quiet: before it gave any */
  deadEncoder(at,quiet){ const V=window.VideoEncoder; window.VideoEncoder=class extends V{constructor(i){super(quiet?{output(){},error(){}}:i);this.left=at;this.init=i;}
    encode(f,o){super.encode(f,o);if(--this.left===0)setTimeout(async()=>{if(!quiet)await super.flush().catch(()=>{});this.close();this.init.error(new DOMException('hardware refused','OperationError'));},0);}}; return ()=>{window.VideoEncoder=V;}; },
  /* a canvas that moves, for live takes */
  live(){ const g=T.gl(320,180), s=document.createElement('canvas'); s.width=320; s.height=180; const x=s.getContext('2d'); let n=0,on=true; (function f(){ if(!on)return; x.fillStyle='#345'; x.fillRect(0,0,320,180); x.fillStyle='#fa0'; for(let i=0;i<40;i++) x.fillRect(Math.random()*320,Math.random()*180,30,20); n++; g.draw(s); requestAnimationFrame(f); })(); return {g,stop(){on=false;}}; },
  unload(){ const e=new Event('beforeunload',{cancelable:true}); window.dispatchEvent(e); return e.defaultPrevented; },
  wait:(ms)=>new Promise(r=>setTimeout(r,ms)), saved:[], b64(u){ u=new Uint8Array(u); let s=''; for(let k=0;k<u.length;k+=32768) s+=String.fromCharCode.apply(null,u.subarray(k,k+32768)); return btoa(s); },
  async file(i){ return T.b64(await T.saved[i<0?T.saved.length+i:i].p); }
};
{ const cl=HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click=function(){ if(this.download&&this.href.startsWith('blob:')){ T.saved.push({name:this.download,p:fetch(this.href).then(r=>r.arrayBuffer())}); return; } return cl.call(this); }; }
</script>`;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json' };
const serve = () => new Promise((ok) => { const srv = http.createServer((q, r) => { let f = path.join(PUBLIC, path.normalize(decodeURIComponent(q.url.split('?')[0]))); if (!f.startsWith(PUBLIC) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(r); }); srv.listen(+arg.port || 0, '127.0.0.1', () => ok({ base: 'http://127.0.0.1:' + srv.address().port, close: () => srv.close() })); });

(async () => {
  clips();
  if (want('rate')) await rates();
  if (!ONLY || ONLY.some((g) => g !== 'rate')) {
    const own = process.env.BASE ? { base: process.env.BASE, close() {} } : await serve(), { chromium } = require('playwright');
    const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
    const errors = [];
    /* one case in a fresh page; run in the page, at most `sec` seconds; an exception is a FAIL of that case */
    const at1 = async (name, fn, a, judge, sec = 25) => {
      const page = await browser.newPage(); page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
      await page.route('**/__t.html', (r) => r.fulfill({ contentType: 'text/html', body: PAGE }));
      await page.route('**/__clips/*', (r) => r.fulfill({ contentType: 'video/mp4', body: fs.readFileSync(at(r.request().url().split('/').pop())) }));
      let t; try {
        await page.goto(own.base + '/__t.html');
        const r = await Promise.race([page.evaluate(fn, a), new Promise((_, no) => { t = setTimeout(() => no(new Error('no answer in ' + sec + ' s')), sec * 1000); })]);
        await judge(r, async (i = -1) => { const f = at(`out_${name.replace(/\W+/g, '_').slice(0, 40)}.mp4`); fs.writeFileSync(f, Buffer.from(typeof i === 'string' ? i : await page.evaluate((k) => T.file(k), i), 'base64')); return f; });
      } catch (e) { check(name, false, e.message.split('\n')[0]); }
      clearTimeout(t); await page.close();
    };

    if (want('sound')) {
      for (const n of ['late.mp4', 'late.mkv']) await at1(`EXP-09 ${n}: the sound keeps its delay`, (x) => T.render(x), n, async (r, save) => { const t = click(await save()), s = click(at(n)); check(`EXP-09 ${n}: the sound keeps its delay`, Math.abs(t - s) < 0.0015, `click at ${t.toFixed(4)} s, in the source ${s.toFixed(4)}`); });
      await at1('EXP-09 ok.mp4', () => T.render('ok.mp4'), 0, async (r, save) => { const t = click(await save()); check('EXP-09 sound that starts with the picture is still copied, at 0', r.audioCodec === 'aac (copy)' && Math.abs(t) < 0.022, `${r.audioCodec}, click at ${t.toFixed(4)}`); });
      await at1('EXP-09 vlate.mp4', () => T.render('vlate.mp4'), 0, async (r, save) => { const c = codes(await save(), 320, 180); check('EXP-09 a picture that starts after the sound: nothing cut at the end, still in time', r.frames === 105 && c[104] === 89 && c[15] === 0 && c[16] === 1, `${r.frames} pictures, #16 = ${c[16]}, last = ${c[c.length - 1]}`); });
      await at1('EXP-08 5.1', () => T.render('s51.mkv'), 0, async (r, save) => { const p = pcm(await save(), 2), L = [200, 300, 400, 500, 600, 700].map((h) => level(p, 2, 0, h)), R = [200, 300, 400, 500, 600, 700].map((h) => level(p, 2, 1, h)), near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.06);
        check('EXP-08 5.1 → stereo: centre in both sides, surrounds each in its own (-3 dB), no LFE', near(L, [1, 0, 0.707, 0, 0.707, 0]) && near(R, [0, 1, 0.707, 0, 0, 0.707]), `L ${L.map((v) => v.toFixed(2))} R ${R.map((v) => v.toFixed(2))}`); });
      await at1('EXP-08 4 channels', () => T.render('quad.mov'), 0, async (r, save) => { const p = pcm(await save(), 2), a = [200, 300, 400, 500].map((h) => level(p, 2, 0, h).toFixed(2)).join(), b = [200, 300, 400, 500].map((h) => level(p, 2, 1, h).toFixed(2)).join();
        check('EXP-08 4 channels: 1+3 left, 2+4 right', [200, 400].every((h) => level(p, 2, 0, h) > 0.6) && [300, 500].every((h) => level(p, 2, 1, h) > 0.6), `L ${a} R ${b}`); });
      await at1('EXP-08 mix', () => { const f = (v) => new Float32Array(100).fill(v), g = { v: 1 }, m = SynExport._mixdown([f(1), f(1), f(1), f(1), f(1), f(1)], g); return [m.length, Math.max(...m[0]), g.v]; }, 0, (r) => check('EXP-08 the sum never clips', r[0] === 2 && Math.abs(r[1] - 1) < 1e-6, r));
      await at1('EXP-08 two tracks', () => T.render('two.mkv'), 0, (r) => check('EXP-08 a second audio track is mentioned', (r.warnings || []).some((w) => /2 audio tracks/.test(w)), r.warnings));
      await at1('EXP-12 ac3.mkv', () => T.render('ac3.mkv'), 0, (r) => check('EXP-12 MKV sound the browser cannot read: named, not silent', (r.warnings || []).some((w) => /AC-3/.test(w)), r.warnings));
      await at1('EXP-10', async () => { const { b } = await T.load('late.mp4'), q = (await T.load('quad.mov')).b, a = await SynExport.decodeFileAudio(b, 44100), L = SynExport._limits; L.decode = 1000; let said = ''; window.SynNotice = { show(t) { said = t; } };
        const c = await SynExport.decodeFileAudio(b.slice(0, b.size, 'x/y'), 48000), on = (x) => x.getChannelData(0).findIndex((v) => Math.abs(v) > 0.2) / x.sampleRate; await SynExport.offlineAnalyser({ file: q }); return { a: on(a), c: c && on(c), said }; }, 0,
      (r) => { check('EXP-10 over the size limit the AAC track alone is decoded, in time', r.c !== null && Math.abs(r.a - r.c) < 0.002, `${r.a} / ${r.c}`); check('EXP-10 other sound over the limit: said to the user', /over 2 GB/.test(r.said), r.said); });
    }

    if (want('gpu')) {
      const lose = (d) => T.render('v30.mp4', ({ v, g }) => { const h = T.handle(); T.h = h; const two = d === '2d' ? T.gl(64, 64, 'two') : null, o = document.getElementById('out'); o.width = 320; o.height = 180; const x = d === '2d' ? o.getContext('2d') : null;
        return { fileHandle: h, quality: d === 'q60' ? 60 : 100, getFrame(i) { if (i === 12) (two || g).lose(); const c = g.draw(v); if (!x) return c; x.drawImage(c.canvas, 0, 0); return { canvas: o }; } }; });
      for (const d of ['q100', 'q60', '2d']) await at1('EXP-03 ' + d, lose, d, (r) => check(`EXP-03 graphics card reset during EXPORT MP4 (${d === '2d' ? 'one of several canvases' : d}): stops, says so`, /graphics card was reset/.test(r.error || ''), r.error || `${r.frames} frames "saved"`));
      await at1('EXP-03 photo', async () => { const g = T.gl(64, 64), s = document.createElement('canvas'); s.width = s.height = 64; s.getContext('2d').fillRect(0, 0, 9, 9); return SynStill.exportStill({ format: 'png', useFilePicker: false, minLong: 0, render() { const r = g.draw(s); g.lose(); return r; } }); }, 0, (r) => check('EXP-03 photo: nothing saved, says so', /graphics card was reset/.test(r.error || ''), JSON.stringify(r)));
      await at1('EXP-03 live', async () => { await T.muxer(); const l = T.live(), h = T.handle(), c = SynExport.recordLive({ getCanvas: () => l.g.c, fps: 30, quality: 60, minLong: 0, fileHandle: h }); await T.wait(2500); l.g.lose(); const r = await Promise.race([c.done, T.wait(3000).then(() => null)]); if (!r) await c.stop(); return { r, b: h.bytes && T.b64(h.bytes) }; }, 0,
        async (r, save) => { const v = r.b && probe(await save(r.b)).find((s) => s.codec_type === 'video'); check('EXP-03 live take: ends by itself, saved up to the reset', !!(r.r && r.r.broken && /graphics card/.test(r.r.broken.why) && v && +v.nb_read_frames > 20), r.r ? `${JSON.stringify(r.r.broken)} ${v && v.nb_read_frames} frames` : 'still recording'); });
    }

    if (want('take')) {
      const take = async (o) => { await T.muxer(); let back = () => {}; if (o.dead !== undefined) back = T.deadEncoder(o.dead, o.quiet); if (o.piece) T.pieces(o.piece);
        const full = new DOMException('no space', 'QuotaExceededError'), l = T.live(), h = T.handle(o.failAt ? (end, n) => (n === o.failAt ? { error: full, sticky: o.sticky } : null) : null);
        const opts = { fps: 30, quality: 60, filename: 'x.mp4' }; let c;
        if (o.screen) { const s = document.getElementById('cv').captureStream(30); navigator.mediaDevices.getDisplayMedia = async () => s; c = SynExport.recordScreen(Object.assign(opts, { useFilePicker: false })); }
        else c = SynExport.recordLive(Object.assign(opts, { getCanvas: () => l.g.c, minLong: 0, fileHandle: h, removeHandle: true }));
        const t0 = performance.now(), r = await Promise.race([c.done, T.wait(9000).then(() => null)]), after = performance.now() - t0; if (!r) await Promise.race([c.stop(false), T.wait(3000)]); back(); l.stop();
        return { r, after, removed: h.removed, b: o.screen ? (T.saved.length ? await T.file(0) : null) : h.bytes && T.b64(h.bytes) }; };
      const kept = (name) => async (x, save) => { const v = x.b && probe(await save(x.b)).find((s) => s.codec_type === 'video'); check(name, !!(x.r && x.r.broken && x.r.notes && /ended by itself at 0:0\d/.test(x.r.notes[0]) && v && +v.nb_read_frames > 15), x.r ? `${x.r.error || x.r.notes} · ${v && v.nb_read_frames} frames` : 'still "recording" after 9 s'); };
      await at1('EXP-04 dead encoder', take, { dead: 45 }, kept('EXP-04 REC VIDEO, the encoder dies: ends at once, the pictures before are saved'));
      await at1('EXP-04 screen dead', take, { dead: 45, screen: true }, kept('EXP-04 REC SCREEN, the encoder dies: ends at once, the pictures before are saved'));
      await at1('EXP-04 never starts', take, { dead: 3, quiet: true }, (x) => check('EXP-04 an encoder that never starts: said within seconds, no empty file', !!x.r && x.after < 5000 && /nothing was recorded/.test(x.r.error || '') && x.removed, x.r ? x.r.error : 'still "recording" after 9 s'));
      await at1('EXP-04 disk once', take, { piece: 20000, failAt: 3 }, kept('EXP-04 simulated: a place that refuses one piece only gets it again, the file is whole'));
      await at1('EXP-04 disk full', take, { piece: 20000, failAt: 3, sticky: true }, (x) => check('EXP-04 full disk: ends at once, says when and that it is lost', !!x.r && /disk is full: the recording stopped at 0:0\d and could not be saved/.test(x.r.error || '') && x.removed, x.r ? x.r.error : 'still "recording" after 9 s'));
      await at1('EXP-04 place refuses', async () => { T.live(); await T.muxer(); const s = document.getElementById('cv').captureStream(30); navigator.mediaDevices.getDisplayMedia = async () => s; const h = T.handle(); h.createWritable = async () => { throw new DOMException('gone', 'NotFoundError'); }; window.showSaveFilePicker = async () => h;
        const c = SynExport.recordScreen({ fps: 30, quality: 60, filename: 'x.mp4' }); await T.wait(2500); const r = await c.stop(); return { r, n: T.saved.length }; }, 0, (x) => check('EXP-04 REC SCREEN, the chosen place refuses the file: it goes to Downloads', !x.r.error && x.n === 1 && /Downloads/.test((x.r.notes || []).join()), x.r.error || x.r.notes));
      await at1('EXP-18', async () => { const back = T.deadEncoder(2, true), r = await T.render('v30.mp4', { quality: 60 }); back(); return r; }, 0, async (r, save) => { const c = r.error ? [] : codes(await save(), 320, 180); check('EXP-18 below QUALITY 80, an encoder that never starts: the app encoder does the export', c.length === 90 && c.every((v, i) => v === i) && r.engine === 'syn-h264' && r.warnings.some((w) => /fallback/.test(w)), r.error || `${c.length} pictures, ${r.codec}, ${r.warnings}`); });
      await at1('EXP-17', async () => { const h = T.handle(); window.showSaveFilePicker = async () => h; const r = await SynStill.exportStill({ format: 'png', render() { throw new Error('no'); } }); return [r.error, h.removed]; }, 0, (r) => check('EXP-17 a photo that fails leaves no empty file', r[1] === true, r));
      const shot = async (o) => { const { v } = await T.load('v30.mp4'), a = document.createElement('i'), said = []; document.body.appendChild(a); let up = 0; const t0 = performance.now();
        Object.defineProperty(v, 'readyState', { get: () => (performance.now() - t0 < o.ms ? 1 : 4) }); if (o.broken) Object.defineProperty(v, 'error', { get: () => ({ code: 3 }) });
        const c = SynStill.attach({ label: 'T', anchorEl: a, panel: false, useFilePicker: false, toast: (m) => said.push(m) }); c.linkExport({ source: () => ({ kind: 'video', video: v }), owner: () => null, cfg: { sourceName: () => 'a.mp4' } });
        await c.run('png'); up = performance.now() - t0; return { r: window.__synStillLast, up, said }; };
      await at1('EXP-26 slow', shot, { ms: 5000 }, (x) => check('EXP-26 PNG from a video whose picture takes 5 s to decode: saved', !x.r.error && x.r.bytes > 100, x.r.error || x.r.bytes));
      await at1('EXP-26 broken', shot, { ms: 9e9, broken: true }, (x) => check('EXP-26 PNG from a damaged video: said at once', /not decoded/.test(x.r.error || '') && x.up < 2000, `${x.r.error} after ${Math.round(x.up)} ms`));
      await at1('EXP-23', async () => { const l = T.live(), h = T.handle(), c = SynExport.recordLive({ getCanvas: () => l.g.c, fps: 30, quality: 60, minLong: 0, fileHandle: h }); await T.wait(1800); await c.stop(); return T.b64(h.bytes); }, 0, async (b, save) => { const v = probe(await save(b)).find((s) => s.codec_type === 'video'); check('EXP-23 REC files have at least 1000 ticks per picture', +v.time_base.split('/')[1] >= 30000, v.time_base); });
    }

    if (want('leave')) {
      await at1('EXP-05', async () => { const out = { rest: T.unload() }, log = []; Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { log.push('on'); return { addEventListener() {}, release: async () => { log.push('off'); } }; } } });
        const st = () => [T.unload(), window.__synExportBusy === true];
        await T.render('v30.mp4', ({ v, g }) => ({ getFrame(i) { if (i === 5) out.render = st(); return g.draw(v); } })); out.renderEnd = st();
        const l = T.live(), s = SynExport.renderSequence({ frames: 10, minLong: 0, quality: 60, useFilePicker: false, getFrame(i) { if (i === 5) out.seq = st(); return { canvas: l.g.c }; } }); await s.done; out.seqEnd = st();
        const c = SynExport.recordLive({ getCanvas: () => l.g.c, fps: 30, quality: 60, minLong: 0, useFilePicker: false }); await T.wait(1200); out.live = st(); await c.stop(); out.liveEnd = st();
        const cs = document.getElementById('cv').captureStream(30); navigator.mediaDevices.getDisplayMedia = async () => cs; const q = SynExport.recordScreen({ fps: 30, quality: 60, useFilePicker: false }); await T.wait(1500); out.screen = st(); await q.stop(false); out.screenEnd = st();
        await SynStill.exportStill({ format: 'png', useFilePicker: false, minLong: 0, render() { out.photo = st(); return { canvas: l.g.c }; } }); out.photoEnd = st();
        await T.render('v30.mp4', { getFrame() { throw new Error('x'); } }); out.errorEnd = st(); await T.wait(50); out.log = log.join(' '); return out; }, 0, (r) => {
        for (const k of ['render', 'seq', 'live', 'screen', 'photo']) check(`EXP-05 ${k}: leaving the page asks first${k === 'photo' ? '' : ', __synExportBusy true'}`, r[k][0] && r[k][1] === (k !== 'photo'), r[k]);
        check('EXP-05 at rest, and after every job (also a failed one), nothing asks', !r.rest && ['renderEnd', 'seqEnd', 'liveEnd', 'screenEnd', 'photoEnd', 'errorEnd'].every((k) => !r[k][0] && !r[k][1]));
        check('EXP-06 the screen is kept on during each of the six jobs, and released', r.log === Array(6).fill('on off').join(' '), r.log || 'never asked');
      }, 45);
      await at1('EXP-06 refused', async () => { Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { window.asked = 1; throw new DOMException('no', 'NotAllowedError'); } } }); const r = await T.render('v30.mp4'); return [r.error || r.frames, window.asked]; }, 0, (r) => check('EXP-06 a refused wake lock changes nothing', r[0] === 90 && r[1] === 1, r));
    }

    if (want('hidden')) await at1('EXP-07', async () => { const { b, v } = await T.load('v30.mp4'), g = T.gl(320, 180), st = window.setTimeout; let said = '';
      const box = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'syn-notice' }));
      window.SynNotice = { show(t) { said = box.textContent = t; }, hide() { box.textContent = ''; } };
      /* what a hidden tab does: no frame callbacks, timers once a second */
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); v.requestVideoFrameCallback = () => 1; v.cancelVideoFrameCallback = () => {}; window.setTimeout = (f, ms) => st(f, Math.max(1000, ms || 0));
      const t0 = performance.now(), r = await SynExport.render({ video: v, file: b, quality: 60, minLong: 0, filename: 't.mp4', useFilePicker: false, getFrame: () => g.draw(v) }); return { r, ms: performance.now() - t0, said, left: box.textContent }; }, 0,
    async (x, save) => { const c = codes(await save(), 320, 180); check('EXP-07 hidden tab: every picture is the right one, without a second of waiting for each', c.length === 90 && c.every((v, i) => v === i) && x.ms < 15000, `${c.length} pictures in ${Math.round(x.ms)} ms`); check('EXP-07 hidden tab: the user is told', /Keep this tab in front/.test(x.said), x.said); check('EXP-07 … and the line goes away when the export ends', x.left === '', x.left); }, 30);

    if (want('notes')) {
      await at1('EXP-11', async () => { const { b, v } = await T.load('v30.mp4'), g = T.gl(320, 180); Object.defineProperty(v, 'duration', { get: () => Infinity }); return SynExport.render({ video: v, file: new Blob([b.slice(0, 8), new Uint8Array(99)]), rate: { fps: 30, num: 30, den: 1, source: 'estimate' }, quality: 60, minLong: 0, filename: 't.mp4', useFilePicker: false, getFrame: () => g.draw(v) }); }, 0, (r) => check('EXP-11 unknown length: an error, not a file with one picture', /length of this video/.test(r.error || ''), r.error || `${r.frames} frame "saved"`));
      await at1('EXP-12 unreadable', () => T.render('v30.mp4', () => ({ file: Promise.reject(new Error('gone')) })), 0, (r) => check('EXP-12 the source cannot be read back: said', (r.warnings || []).some((w) => /could not be read again: no audio/.test(w)), r.error || r.warnings));
      await at1('EXP-13', () => T.render('v30.mp4', ({ v }) => { const real = v.requestVideoFrameCallback.bind(v); v.requestVideoFrameCallback = (f) => real((n, m) => { const i = Math.floor(v.currentTime * 30); f(n, { mediaTime: i >= 20 && i < 23 ? 19 / 30 : m.mediaTime }); }); return {}; }), 0, (r) => check('EXP-13 wrong pictures are reported', (r.warnings || []).some((w) => /^3 frames may be repeated/.test(w)), r.error || `${r.frameMismatches} counted, warnings: ${r.warnings}`));
      for (const n of ['trim.mp4', 'drop.mp4', 'obs5994.mp4', 'lastlong.mp4']) await at1('EXP-13 ' + n, (x) => T.render(x), n, (r) => check(`EXP-13 ${n}: no false alarm`, !r.error && !(r.warnings || []).some((w) => /repeated/.test(w)), r.error || r.warnings), 60);
      await at1('EXP-21', () => T.render('v30.mp4', ({ v, g }) => ({ getFrame(i) { if (i === 45) { Object.defineProperty(v, 'error', { get: () => ({ code: 3 }) }); setTimeout(() => v.dispatchEvent(new Event('error')), 0); Object.defineProperty(v, 'currentTime', { get: () => 1.5, set() {} }); Object.defineProperty(v, 'seeking', { get: () => true }); } return g.draw(v); } })), 0, (r) => check('EXP-21 a clip damaged half-way: stops at once, says where', /cannot be read at 0:0[12]/.test(r.error || ''), r.error), 20);
      await at1('EXP-24', () => { const f = SynExport.safeName || ((x) => x.replace(/\.[^.]+$/, '').replace(/[^\w\-]+/g, '_').slice(0, 60) || 'video'); return ['東京 タワー.mp4', 'Città d’Arte.mov', 'Москва.mp4', 'my.clip.v2.mp4', 'CON.mp4', 'a/b\\c:d*?"<>|.mp4', '...', 'x'.repeat(300) + '.mp4', 'हिन्दी.mp4', 'IMG_0001.MOV'].map((n) => f(n)); }, 0, (r) => {
        check('EXP-24 names of every alphabet survive', r[0] === '東京_タワー' && r[1] === 'Città_d_Arte' && r[2] === 'Москва' && r[8] === 'हिन्दी' && r[9] === 'IMG_0001', r.slice(0, 3).concat(r[8]));
        check('EXP-24 nothing a file system refuses', r[4] === '_CON' && r[5] === 'a_b_c_d' && r[6] === 'video' && r[7].length === 120 && r[3] === 'my_clip_v2', [r[4], r[5], r[6], r[7].length, r[3]]); });
    }

    if (want('attach')) {
      const app = async (o) => { const toasts = [], states = [], { b, v } = await T.load(o.clip || 'v30.mp4'), l = T.live(); window.__synExportNoPicker = !o.picker; await T.muxer(); if (o.setup) (0, eval)('(' + o.setup + ')')();
        const real = SynExport.recordLive; let fps = null; void real;
        const ctl = SynExport.attach({ label: 'T', panel: false, statusId: 'st', renderBtnId: 'btn', toast: (m) => toasts.push(m), hasVideoFile: () => true, getVideo: () => v, getFile: () => (o.slow ? T.wait(o.slow).then(() => b) : b), sourceName: () => '東京.mp4', beforeRender() {}, getFrame: () => l.g.draw(v), afterRender() {}, getLiveCanvas: () => l.g.c, getLiveAudio: () => (o.silent ? new MediaStream([new AudioContext().createMediaStreamDestination().stream.getAudioTracks()[0]]) : null) });
        ctl.onState((s) => { states.push([s.text, performance.now()]); });
        await ctl[o.run](); const t0 = performance.now(); if (o.run !== 'exportMp4') { await T.wait(o.rec || 3000); ctl.stop(); } while (window.__synExportBusy) await T.wait(50); await T.wait(50);
        void fps; const L = window.__synExportLast; return { toasts, status: document.getElementById('st').textContent, last: L, zero: states.filter((s) => /STOP 0:0[1-9]/.test(s[0] || '')).map((s) => Math.round(s[1] - t0))[0], name: T.saved[0] && T.saved[0].name }; };
      await at1('EXP-12 attach', app, { run: 'exportMp4' }, (r) => { check('EXP-12 a file without sound says "(no audio)"', /\(no audio\)/.test(r.status), r.status); check('EXP-24 the suggested name keeps the clip\'s', /^東京_T_Q/.test(r.name || ''), r.name); }, 60);
      await at1('EXP-14', app, { run: 'recVideo', clip: 'bc60.webm', setup: "()=>{ const s=Blob.prototype.slice; Blob.prototype.slice=function(a,b,c){ const x=s.call(this,a,b,c); return this.size>20000&&a===0?new Blob([new Uint8Array(x.size)]):x; }; }" }, (r) => check('EXP-14 REC VIDEO of a clip whose rate cannot be read: 60, not 30', r.last && r.last.fps === 60, r.last && (r.last.error || r.last.fps)), 30);
      await at1('EXP-15', app, { run: 'recVideo', slow: 2500, rec: 5000 }, (r) => check('EXP-15 the counter starts with the first recorded picture', r.zero > 3000, `0:01 shown ${r.zero} ms after the click, the clip took 2500 to read; recorded ${r.last && r.last.seconds} s`), 30);
      await at1('EXP-19', app, { run: 'recVideo', silent: true, setup: "()=>{ const P=window.MediaStreamTrackProcessor; window.MediaStreamTrackProcessor=class{constructor(){this.readable={getReader:()=>({read:()=>new Promise(()=>{}),cancel(){}})};}}; }", rec: 3500 }, (r) => check('EXP-19 no sound arrives: said when the recording starts', /^⚠ the audio stream sent no data/.test(r.toasts[0] || ''), r.toasts), 30);
      await at1('EXP-22', app, { run: 'recScreen', picker: true, setup: "()=>{ window.showSaveFilePicker=async()=>{ throw new DOMException('x','AbortError'); }; const s=document.getElementById('cv').captureStream(30); navigator.mediaDevices.getDisplayMedia=async()=>s; }" }, (r) => check('EXP-22 the note "saved to the Downloads folder" reaches the user', /Downloads folder/.test(r.status), r.status), 30);
      await at1('EXP-04 attach', app, { run: 'recVideo', rec: 6000, setup: '()=>{ T.deadEncoder(8); }' }, (r) => check('EXP-04 the button goes back by itself with a warning, not a "✓"', /^⚠/.test(r.status) && r.toasts.some((t) => /ended by itself/.test(t)), r.status), 30);
    }
    check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
    await browser.close(); own.close();
  }
  if (!arg.keep) for (const f of fs.readdirSync(DIR)) if (/^out_/.test(f)) fs.unlinkSync(at(f));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
