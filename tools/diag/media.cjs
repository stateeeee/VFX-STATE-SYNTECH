/* TEMPORARY diagnostic: builds the source clips (Big Buck Bunny + grain, a dark clip, a colour chart). */
const L = require('./lib.cjs'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const SRC = process.argv[2], M = (f) => path.join(L.MEDIA, f);
const ff = (...a) => execFileSync(L.FFMPEG, ['-v', 'error', '-y', ...a], { stdio: 'inherit' });
const X = ['-x264-params', 'colorprim=bt709:transfer=bt709:colormatrix=bt709:range=tv'], T = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv'];
const SP = 'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv', R = '24000/1001', TB = 'setpts=N/(24000/1001)/TB,fps=24000/1001';
const CAM = (mb) => ['-c:v', 'libx264', '-preset', 'fast', '-b:v', mb + 'M', '-maxrate', Math.round(mb * 1.2) + 'M', '-bufsize', mb + 'M', '-g', '24', ...X, ...T, '-an', '-movflags', '+faststart'];
ff('-ss', '12', '-i', SRC, '-vf', `${TB},noise=c0s=10:c0f=t+u:c1s=4:c1f=t:c2s=4:c2f=t,${SP},format=yuv420p`, '-r', R, '-frames:v', '14', ...CAM(50), M('nat_s.mp4'));
ff('-f', 'lavfi', '-i', `gradients=s=1920x1080:c0=0x050208:c1=0x1a0626:c2=0x04141f:c3=0x2b0514:n=4:x0=0:y0=0:x1=1919:y1=1079:speed=0.01:r=${R}:d=1`, '-ss', '16', '-t', '1', '-i', SRC,
  '-filter_complex', `[1:v]${TB},format=gbrp,eq=brightness=-0.28:contrast=0.75:saturation=0.6[b];[0:v]format=gbrp[a];[a][b]blend=all_mode=screen:all_opacity=0.55,format=yuv420p,noise=c0s=7:c0f=t+u:c1s=3:c1f=t:c2s=3:c2f=t,${SP}[v]`, '-map', '[v]', '-r', R, '-frames:v', '14', ...CAM(50), M('dark_s.mp4'));
ff('-ss', '16', '-i', SRC, '-vf', `${TB},scale=3840:2160:flags=lanczos,unsharp=5:5:0.8,noise=c0s=10:c0f=t+u:c1s=4:c1f=t:c2s=4:c2f=t,${SP},format=yuv420p`, '-r', R, '-frames:v', '6', ...CAM(100), M('nat4k.mp4'));
for (const c of ['nat_s', 'dark_s']) ff('-i', M(c + '.mp4'), '-frames:v', '8', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', M(c + '.yuv'));
ff('-i', M('nat4k.mp4'), '-frames:v', '4', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', M('nat4k.yuv'));
/* 16x9 patches of known Y'CbCr: 48 greys, then hues */
const W = 1920, H = 1080, buf = Buffer.alloc(W * H * 3 / 2), P = [];
const hsv = (h, s, v) => { const f = (n) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; };
for (let i = 0; i < 144; i++) {
  const g = i / 47, a = (i % 16) / 16, k = (i >> 4) - 3, [r, gg, b] = i < 48 ? [g, g, g] : hsv(a, [1, .6, .3, .8, .8, .8][k], [.9, .9, .9, .6, .35, .15][k]);
  const y = .2126 * r + .7152 * gg + .0722 * b, q = [Math.round(16 + 219 * y), Math.round(128 + 224 * (b - y) / 1.8556), Math.round(128 + 224 * (r - y) / 1.5748)]; P.push(q);
  const x0 = (i % 16) * 120, y0 = (i >> 4) * 120;
  for (let j = 0; j < 120; j++) buf.fill(q[0], (y0 + j) * W + x0, (y0 + j) * W + x0 + 120);
  for (let j = 0; j < 60; j++) for (const [o, v] of [[W * H, q[1]], [W * H * 5 / 4, q[2]]]) buf.fill(v, o + (y0 / 2 + j) * W / 2 + x0 / 2, o + (y0 / 2 + j) * W / 2 + x0 / 2 + 60);
}
fs.writeFileSync(M('chart.yuv'), Buffer.concat(Array(8).fill(buf))); fs.writeFileSync(M('chart.json'), JSON.stringify(P));
const RAW = ['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', '1920x1080', '-r', R, '-i', M('chart.yuv')], Q = ['-c:v', 'libx264', '-qp', '1', '-movflags', '+faststart'];
ff(...RAW, ...Q, ...X, ...T, M('chart709.mp4')); ff(...RAW, ...Q, M('chart_untagged.mp4'));
ff(...RAW, '-vf', 'scale=in_range=tv:out_range=pc:flags=neighbor', '-pix_fmt', 'yuv420p', ...Q, '-x264-params', 'colorprim=bt709:transfer=bt709:colormatrix=bt709:range=pc', ...T.slice(0, 6), '-color_range', 'pc', M('chart_full.mp4'));
for (const f of fs.readdirSync(L.MEDIA)) console.log(f, fs.statSync(M(f)).size);
