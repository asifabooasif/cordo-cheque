// CORDO Cheque :: reader.js  CORDO's own cheque reader. Runs inside the phone; photos do not leave it.
//  1. find the bank line at the bottom (special printed font) -> cheque number, bank, branch, account
//  2. use it as a ruler to find the date and amount boxes, whose places are learned once per bank
//  3. read the handwriting there, and learn from every correction
import { BANKS, validDate, addDays } from './logic.js';
import { MODELS } from './models.js';
export const VERSION = MODELS.version; // lessons and learning belong to one version of the trained network

// ---------- small neural network ----------
const cache = {};
function model(name) {
  if (cache[name]) return cache[name];
  const m = MODELS[name], raw = Uint8Array.from(atob(m.data), c => c.charCodeAt(0)), q = new Int8Array(raw.buffer), p = {}; let at = 0;
  for (const [k, shape, scales] of m.parts) { const n = shape.reduce((a, b) => a * b, 1), last = shape[shape.length - 1], a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = q[at + i] * scales[i % last]; at += n; p[k] = a; p[k + 's'] = shape; }
  for (const k in m.bias) p[k] = Float32Array.from(m.bias[k]);
  return (cache[name] = { p, classes: m.classes, n: m.classes.length + 1 });
}
function conv(x, H, W, Ci, w, s, b, ph, pw) { // x[h][w][c]; output rows H-kh+1+2ph
  const [kh, kw, , Co] = s, oh = H - kh + 1 + 2 * ph, ow = W - kw + 1 + 2 * pw, o = new Float32Array(oh * ow * Co);
  for (let y = 0; y < oh; y++) for (let k = 0; k < kh; k++) { const sy = y + k - ph; if (sy < 0 || sy >= H) continue;
    for (let q = 0; q < kw; q++) for (let c = 0; c < Ci; c++) { const wi = ((k * kw + q) * Ci + c) * Co, a0 = Math.max(0, pw - q), a1 = Math.min(ow, W + pw - q);
      for (let X = a0; X < a1; X++) { const v = x[(sy * W + X + q - pw) * Ci + c]; if (v === 0) continue; const oi = (y * ow + X) * Co; for (let d = 0; d < Co; d++) o[oi + d] += v * w[wi + d]; } } }
  for (let i = 0; i < o.length; i += Co) for (let d = 0; d < Co; d++) { const v = o[i + d] + b[d]; o[i + d] = v > 0 ? v : 0; }
  return [o, oh, ow, Co];
}
function pool(x, H, W, C, ph, pw) { const oh = Math.floor(H / ph), ow = Math.floor(W / pw), o = new Float32Array(oh * ow * C); for (let y = 0; y < oh; y++) for (let z = 0; z < ow; z++) for (let c = 0; c < C; c++) { let m = -1e9; for (let a = 0; a < ph; a++) for (let b = 0; b < pw; b++) { const v = x[((y * ph + a) * W + z * pw + b) * C + c]; if (v > m) m = v; } o[(y * ow + z) * C + c] = m; } return [o, oh, ow, C]; }
export function features(name, strip) { // strip {px: Float32Array 32*W, W}
  const { p } = model(name); let x = [strip.px, 32, strip.W, 1];
  for (let i = 0; i < 4; i++) { x = conv(...x, p['w' + i], p['w' + i + 's'], p['b' + i], 1, 1); x = pool(...x, 2, i < 2 ? 2 : 1); }
  x = conv(...x, p.w4, p.w4s, p.b4, 0, 1); x = conv(...x, p.w5, p.w5s, p.b5, 0, 2); return { f: x[0], T: x[2], D: x[3] };
}
export function scores(name, ft, head) { // log-probabilities per step
  const { p, n } = model(name), w = head?.w || p.w6, b = head?.b || p.b6, o = new Float32Array(ft.T * n);
  for (let t = 0; t < ft.T; t++) { let mx = -1e9; for (let k = 0; k < n; k++) { let v = b[k]; for (let d = 0; d < ft.D; d++) v += ft.f[t * ft.D + d] * w[d * n + k]; o[t * n + k] = v; if (v > mx) mx = v; } let z = 0; for (let k = 0; k < n; k++) z += Math.exp(o[t * n + k] - mx); z = Math.log(z) + mx; for (let k = 0; k < n; k++) o[t * n + k] -= z; }
  return o;
}
const ladd = (a, b) => (a === -Infinity ? b : b === -Infinity ? a : Math.max(a, b) + Math.log1p(Math.exp(-Math.abs(a - b))));
export function beam(name, lp, T, width = 40) { // the most likely texts with their probabilities
  const { classes, n } = model(name), B = n - 1; let cur = new Map([['', [0, -Infinity]]]);
  for (let t = 0; t < T; t++) {
    const nx = new Map(), add = (s, i, v) => { let e = nx.get(s); if (!e) nx.set(s, (e = [-Infinity, -Infinity])); e[i] = ladd(e[i], v); };
    for (const [s, [pb, pn]] of cur) { const all = ladd(pb, pn); add(s, 0, all + lp[t * n + B]); const last = s[s.length - 1];
      for (let k = 0; k < B; k++) { const v = lp[t * n + k]; if (v < -11) continue; const c = classes[k]; if (c === last) { add(s, 1, pn + v); add(s + c, 1, pb + v); } else add(s + c, 1, all + v); } }
    cur = new Map([...nx].map(([s, e]) => [s, e, ladd(e[0], e[1])]).sort((a, b) => b[2] - a[2]).slice(0, width).map(x => [x[0], x[1]]));
  }
  return [...cur].map(([s, [a, b]]) => ({ s, p: Math.exp(ladd(a, b)) })).sort((a, b) => b.p - a.p);
}
export function fits(name, lp, T, text) { // log-probability of exactly this text
  const { classes, n } = model(name), B = n - 1, L = [B]; for (const c of text) L.push(classes.indexOf(c), B); const S = L.length; let v = new Float64Array(S).fill(-Infinity); v[0] = lp[B]; v[1] = lp[L[1]];
  for (let t = 1; t < T; t++) { const u = new Float64Array(S); for (let s = 0; s < S; s++) { let a = v[s]; if (s > 0) a = ladd(a, v[s - 1]); if (s > 1 && s % 2 && L[s] !== L[s - 2]) a = ladd(a, v[s - 2]); u[s] = a + lp[t * n + L[s]]; } v = u; }
  return ladd(v[S - 1], v[S - 2]);
}
export function align(name, lp, T, text) { // which step belongs to which letter (needed for learning and for the ruler)
  const { classes, n } = model(name), B = n - 1, L = []; for (const c of text) { L.push(B, classes.indexOf(c)); } L.push(B); const S = L.length; if (S > 2 * T + 1 || L.includes(-1)) return null;
  let v = new Float64Array(S).fill(-Infinity); const back = new Int8Array(S * T); v[0] = lp[L[0]]; if (S > 1) v[1] = lp[L[1]];
  for (let t = 1; t < T; t++) { const u = new Float64Array(S).fill(-Infinity); for (let s = 0; s < S; s++) { let m = v[s], b = 0; if (s > 0 && v[s - 1] > m) { m = v[s - 1]; b = 1; } if (s > 1 && L[s] !== B && L[s] !== L[s - 2] && v[s - 2] > m) { m = v[s - 2]; b = 2; } u[s] = m + lp[t * n + L[s]]; back[t * S + s] = b; } v = u; }
  let s = S > 1 && v[S - 2] > v[S - 1] ? S - 2 : S - 1; if (v[s] === -Infinity) return null; const y = new Int16Array(T), pos = Array.from({ length: text.length }, () => []);
  for (let t = T - 1; t >= 0; t--) { y[t] = L[s]; if (s % 2) pos[(s - 1) / 2].push(t); s -= back[t * S + s]; }
  return { y, at: pos.map(a => (a.length ? (a[0] + a[a.length - 1]) / 2 : -1)) };
}

// ---------- picture ----------
export function toInk(rgba, w, h) { // paper = 0, ink = up to 1, whatever the light or the cheque colour
  const g = new Float32Array(w * h); for (let i = 0; i < w * h; i++) { const r = rgba[i * 4], v = .3 * r + .59 * rgba[i * 4 + 1] + .11 * rgba[i * 4 + 2]; g[i] = Math.min(r, v); }
  const B = Math.max(12, Math.round(w / 50)), bw = Math.ceil(w / B), bh = Math.ceil(h / B); let m = new Float32Array(bw * bh); const hist = new Uint16Array(256);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { hist.fill(0); let n = 0; for (let a = y * B; a < Math.min(h, y * B + B); a += 2) for (let b = x * B; b < Math.min(w, x * B + B); b += 2) { hist[g[a * w + b] | 0]++; n++; } let k = 255, c = 0; while (k > 0 && (c += hist[k]) < n * .3) k--; m[y * bw + x] = k; }
  const s = new Float32Array(bw * bh); for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { let mx = 0, t = 0, n = 0; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const Y = y + a, X = x + b; if (Y < 0 || X < 0 || Y >= bh || X >= bw) continue; const v = m[Y * bw + X]; t += v; n++; if (v > mx) mx = v; } s[y * bw + x] = Math.max(20, .5 * mx + .5 * t / n); }
  const ink = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { const fy = Math.min(bh - 1.001, Math.max(0, (y + .5) / B - .5)), y0 = fy | 0, ty = fy - y0, y1 = Math.min(bh - 1, y0 + 1); for (let x = 0; x < w; x++) { const fx = Math.min(bw - 1.001, Math.max(0, (x + .5) / B - .5)), x0 = fx | 0, tx = fx - x0, x1 = Math.min(bw - 1, x0 + 1); const bg = (s[y0 * bw + x0] * (1 - tx) + s[y0 * bw + x1] * tx) * (1 - ty) + (s[y1 * bw + x0] * (1 - tx) + s[y1 * bw + x1] * tx) * ty; const v = (bg - g[y * w + x]) / bg; ink[y * w + x] = v > 0 ? v : 0; } }
  return { ink, w, h };
}
const at = (I, x, y) => { if (x < 0 || y < 0 || x >= I.w - 1 || y >= I.h - 1) return 0; const a = x | 0, b = y | 0, u = x - a, v = y - b, i = b * I.w + a, k = I.ink; return (k[i] * (1 - u) + k[i + 1] * u) * (1 - v) + (k[i + I.w] * (1 - u) + k[i + I.w + 1] * u) * v; };
function warp(I, x0, y0, ang, step, W, H) { // rotated cut-out; averages 4 points when shrinking
  const c = Math.cos(ang) * step, s = Math.sin(ang) * step, o = new Float32Array(W * H), k = step > 1.15 ? .25 : 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const px = x0 + c * x - s * y, py = y0 + s * x + c * y; o[y * W + x] = k ? (at(I, px - k * step, py - k * step) + at(I, px + k * step, py - k * step) + at(I, px - k * step, py + k * step) + at(I, px + k * step, py + k * step)) / 4 : at(I, px, py); }
  return o;
}
function stretch(o, q = .985) { const s = Float32Array.from(o).sort(), hi = Math.max(.12, s[Math.min(s.length - 1, Math.floor(s.length * q))]), lo = s[Math.floor(s.length * .5)]; for (let i = 0; i < o.length; i++) o[i] = Math.min(1, Math.max(0, (o[i] - lo - .04) / (hi - lo - .02) * .95)); return o; }
function blobs(b, w, h, y0 = 0) { // connected pieces of ink
  const seen = new Uint8Array(w * h), st = new Int32Array(w * h), out = [];
  for (let y = y0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!b[i] || seen[i]) continue; let n = 1, x0 = x, x1 = x, a = y, z = y, c = 0; st[0] = i; seen[i] = 1; const id = out.length + 1;
    while (n) { const j = st[--n], X = j % w, Y = (j - X) / w; c++; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < a) a = Y; if (Y > z) z = Y; for (let p = -1; p < 2; p++) for (let q = -1; q < 2; q++) { const U = X + q, V = Y + p; if (U < 0 || V < y0 || U >= w || V >= h) continue; const k = V * w + U; if (b[k] && !seen[k]) { seen[k] = id > 254 ? 1 : 1; st[n++] = k; } } }
    out.push({ x0, x1, y0: a, y1: z, h: z - a + 1, w: x1 - x0 + 1, c, cx: (x0 + x1) / 2, cy: (a + z) / 2 }); }
  return out;
}

// ---------- the bank line ----------
export function parseMicr(s) { // 'C004521C7056D001A1000224455C' in the order Sri Lankan banks print it
  const tok = s.split(/[A-D]+/).filter(Boolean), out = { number: '', bank: '', branch: '', account: '' };
  for (let i = 0; i < tok.length; i++) { const c = tok[i].slice(0, 4); if (BANKS[c] && (tok[i].length === 4 || tok[i].length === 7) && i > 0 && tok[i - 1].length >= 5 && tok[i - 1].length <= 8) { out.number = tok[i - 1]; out.bank = c; const rest = tok[i].slice(4) || (tok[i + 1]?.length === 3 ? tok[i + 1] : ''); out.branch = rest; out.account = tok.slice(i + 1).filter(x => x !== rest || x.length > 3).sort((a, b) => b.length - a.length)[0] || ''; break; } }
  if (!out.bank) { const d = s.replace(/[A-D]/g, ''); if (BANKS[d.slice(6, 10)]) Object.assign(out, { number: d.slice(0, 6), bank: d.slice(6, 10), branch: d.slice(10, 13), account: d.slice(13) }); else if (tok[0]?.length === 6) out.number = tok[0]; }
  if (!out.bank) { const m = /(\d{4})D(\d{3})A(\d{5,})?/.exec(s); if (m && BANKS[m[1]]) { const n = /(\d+)C+$/.exec(s.slice(0, m.index)); Object.assign(out, { number: n && n[1].length === 6 ? n[1] : '', bank: m[1], branch: m[2], account: m[3] || '' }); } }
  if (out.account.length < 5) out.account = ''; return out;
}
export function readMicr(I, from = .4, tilt = 7) {
  const { ink, w, h } = I, y0 = Math.floor(h * from), b = new Uint8Array(w * h); for (let i = y0 * w; i < w * h; i++) b[i] = ink[i] > .33 ? 1 : 0;
  const all = blobs(b, w, h, y0), cand = all.filter(c => c.h > w * .0075 && c.h < w * .03 && c.w > c.h * .12 && c.w < c.h * 1.15 && c.c > 12); let best = null; const rows = [];
  for (let a = -tilt; a <= tilt; a += .35) { const tn = Math.tan(a * Math.PI / 180), v = cand.map(c => ({ c, k: c.cy - c.cx * tn })).sort((p, q) => p.k - q.k); for (let i = 0, j = 0; i < v.length; i++) { while (v[i].k - v[j].k > w * .0055) j++; const g = v.slice(j, i + 1); if (g.length < 9) continue; const hs = g.map(q => q.c.h).sort((p, q) => p - q), m = hs[hs.length >> 1], ok = g.filter(q => Math.abs(q.c.h - m) < m * .22), sp = ok.reduce((t, q) => t + Math.abs(q.c.h - m), 0) / m; if (ok.length >= 9) rows.push({ s: ok.length - sp * 1.5 + (v[i].k / h) * 5, ok: ok.map(q => q.c), ch: m, a }); } }
  rows.sort((p, q) => q.s - p.s); const tried = [];
  for (const r of rows) {
    if (tried.some(t => Math.abs(t.y - r.ok[0].cy) < r.ch && Math.abs(t.ch - r.ch) < 3)) continue; if (tried.length >= 4) break; tried.push({ y: r.ok[0].cy, ch: r.ch });
    const n = r.ok.length, mx = r.ok.reduce((t, c) => t + c.cx, 0) / n, my = r.ok.reduce((t, c) => t + c.cy, 0) / n; let xy = 0, xx = 0; for (const c of r.ok) { xy += (c.cx - mx) * (c.cy - my); xx += (c.cx - mx) ** 2; } const ang = Math.atan(xy / (xx || 1));
    // follow the letters from neighbour to neighbour, so a bent cheque still gives one straight strip
    const full = c => Math.abs(c.h - r.ch) < r.ch * .25, line = [...r.ok].sort((a, b) => a.cx - b.cx), small = all.filter(c => c.h < r.ch * 1.4 && c.h > r.ch * .15 && c.w < r.ch * 1.6 && !line.includes(c));
    for (const dir of [1, -1]) for (;;) { const end = dir > 0 ? line[line.length - 1] : line[0], near = line.filter(full).sort((a, b) => dir * (b.cx - a.cx)).slice(0, 6), m = near.reduce((t, c) => t + c.cx, 0) / near.length, q = near.reduce((t, c) => t + c.cy, 0) / near.length; let xy2 = 0, xx2 = 0; for (const c of near) { xy2 += (c.cx - m) * (c.cy - q); xx2 += (c.cx - m) ** 2; } const sl = near.length > 2 ? xy2 / (xx2 || 1) : Math.tan(ang);
      let nx = null; for (const c of small) { const g = dir * (c.cx - end.cx); if (g <= 0 || g > r.ch * 4.6 || line.includes(c) || Math.abs(c.cy - (q + sl * (c.cx - m))) > r.ch * (.5 + .09 * g / r.ch)) continue; if (!nx || g < nx.g) nx = { g, c }; } if (!nx || line.length > 90) break; dir > 0 ? line.push(nx.c) : line.unshift(nx.c); }
    const fl = line.filter(full), sig = r.ch * 5, F = x => { const X = Math.max(fl[0].cx, Math.min(fl[fl.length - 1].cx, x)); let w = 0, a = 0, b = 0, c2 = 0, d = 0; for (const c of fl) { const u = c.cx - X, e = Math.exp(-u * u / (2 * sig * sig)); w += e; a += e * u; b += e * c.cy; c2 += e * u * u; d += e * u * c.cy; } const det = w * c2 - a * a, sl = det > 1e-6 ? (w * d - a * b) / det : 0; return [(b - sl * a) / w + sl * (x - X), sl]; };
    const L = Math.min(...line.map(c => c.x0)), R = Math.max(...line.map(c => c.x1)), step = r.ch / 20, pad = 10, path = []; for (let x = L - pad * step; x < R + pad * step && path.length < 1500;) { const [y, sl] = F(x), n = Math.hypot(1, sl); path.push([x, y, -sl / n, 1 / n]); x += step / n; }
    const W = path.length, raw = new Float32Array(W * 32); for (let x = 0; x < W; x++) { const [X, Y, nx, ny] = path[x]; for (let y = 0; y < 32; y++) { const v = (y - 16) * step; raw[y * W + x] = step > 1.15 ? (at(I, X + nx * v - .25 * step, Y + ny * v - .25 * step) + at(I, X + nx * v + .25 * step, Y + ny * v - .25 * step) + at(I, X + nx * v - .25 * step, Y + ny * v + .25 * step) + at(I, X + nx * v + .25 * step, Y + ny * v + .25 * step)) / 4 : at(I, X + nx * v, Y + ny * v); } }
    const strip = { px: stretch(raw, .97), W }, ft = features('micr', strip), lp = scores('micr', ft), top = beam('micr', lp, ft.T, 12);
    let g = top[0]; for (const q of top) if (parseMicr(q.s).bank) { g = q; break; } const f = parseMicr(g.s), good = (f.bank ? 2 : 0) + (f.number ? 1 : 0) + g.p;
    if (!best || good > best.good) { const al = align('micr', lp, ft.T, g.s), k = f.bank ? g.s.replace(/[A-D]/g, '#').indexOf(f.bank, Math.max(0, g.s.replace(/[A-D]/g, '#').indexOf(f.number) + f.number.length)) : 0, u = al && k >= 0 ? al.at[k] * 4 + 2 : pad;
      // exact size: average distance between neighbouring digits along the whole line (they are printed at a fixed pitch)
      const gaps = []; if (al) for (let i = 1; i < g.s.length; i++) if (/\d/.test(g.s[i]) && /\d/.test(g.s[i - 1])) gaps.push((al.at[i] - al.at[i - 1]) * 4); const md = [...gaps].sort((a, b) => a - b)[gaps.length >> 1], fine = gaps.filter(v => Math.abs(v - md) < md * .25), size = fine.length > 7 ? fine.reduce((a, b) => a + b, 0) / fine.length * step / 1.07 : r.ch;
      best = { ...f, text: g.s, p: g.p, good, ang: Math.atan2(path[W - 1][1] - path[0][1], path[W - 1][0] - path[0][0]), ch: size > r.ch * .85 && size < r.ch * 1.8 ? size : r.ch, x: path[Math.min(W - 1, Math.round(u))][0], y: path[Math.min(W - 1, Math.round(u))][1], strip, path }; if (f.bank && g.p > .9) break; }
  }
  return best && best.good > .5 ? best : null;
}

// ---------- boxes: kept as distances from the bank code, measured in letter heights ----------
export const toWorld = (M, b) => { const c = Math.cos(M.ang) * M.ch, s = Math.sin(M.ang) * M.ch; return { x: M.x + c * b.x - s * b.y, y: M.y + s * b.x + c * b.y, w: b.w * M.ch, h: b.h * M.ch, ang: M.ang }; };
export const toLocal = (M, r) => { const c = Math.cos(M.ang), s = Math.sin(M.ang), dx = r.x - M.x, dy = r.y - M.y; return { x: (c * dx + s * dy) / M.ch, y: (-s * dx + c * dy) / M.ch, w: r.w / M.ch, h: r.h / M.ch }; };
// measured on real cheques; other banks start from the same places and are confirmed once
const COMMON = { date: { x: 22.6, y: -22, w: 14.3, h: 2 }, amount: { x: 21.3, y: -14.6, w: 14.8, h: 3.8 } };
export const LAYOUTS = { 7214: COMMON, 7083: COMMON };
// first guess when the bank line cannot be read: usual places on a cheque that fills the frame
export const guess = (w, h, flat) => (flat ? { date: { x: w * .717, y: h * .155, w: w * .229, h: h * .058, ang: 0 }, amount: { x: w * .697, y: h * .37, w: w * .238, h: h * .11, ang: 0 } } : { date: { x: w * .66, y: h * .13, w: w * .29, h: h * .11, ang: 0 }, amount: { x: w * .66, y: h * .4, w: w * .29, h: h * .13, ang: 0 } });

// moves a roughly placed frame onto the printed box near it (a tilted photo shifts it, and fingers are not exact)
export function snap(I, r) {
  const S = 40, step = r.h / S, my = 30, mx = 44, H = S + 2 * my, W = Math.round(r.w / step) + 2 * mx; if (W > 1400) return r; const c = Math.cos(r.ang), s = Math.sin(r.ang), ox = r.x - c * mx * step + s * my * step, oy = r.y - s * mx * step - c * my * step, o = warp(I, ox, oy, r.ang, step, W, H);
  const all = Float32Array.from(o).sort(), cut = Math.max(.1, all[Math.floor(all.length * .5)] + .09), dark = (x, y) => x >= 0 && x < W && y >= 0 && y < H && o[y * W + x] > cut, xa = mx + 24, xb = W - mx - 24, hl = [];
  for (let y = 1; y < H - 1; y++) for (let d = -14; d <= 14; d += 2) { let n = 0, t = 0, clear = 0; for (let x = xa; x < xb; x += 3) { const Y = Math.round(y + d * ((x - W / 2) / W)); t++; if (dark(x, Y)) { n++; if (!dark(x, Y - 4) || !dark(x, Y + 4)) clear++; } } if (clear / t > .62) hl.push({ y, d, c: clear / t }); }
  let best = null; for (const a of hl) for (const b of hl) { const g = b.y - a.y; if (g < S * .72 || g > S * 1.4 || Math.abs(a.d - b.d) > 5) continue; const v = a.c + b.c - Math.abs(a.y - my + b.y - my - S) * .004 - Math.abs(g - S) * .012; if (!best || v > best.v) best = { v, a, b }; }
  if (!best) { const l = hl.sort((p, q) => q.c - Math.min(Math.abs(q.y - my), Math.abs(q.y - my - S)) * .01 - p.c + Math.min(Math.abs(p.y - my), Math.abs(p.y - my - S)) * .01)[0]; if (!l || l.c < .85 || Math.min(Math.abs(l.y - my), Math.abs(l.y - my - S)) > S * .22) return r; const top = Math.abs(l.y - my) < Math.abs(l.y - my - S) ? l.y : l.y - S; best = { a: { y: top, d: l.d }, b: { y: top + S, d: l.d } }; }
  const pair = !!best.v, { a, b } = best, d = (a.d + b.d) / 2, vl = []; for (let x = 1; x < W - 1; x++) for (let k = -4; k <= 4; k++) { let n = 0, t = 0; for (let y = a.y + 3; y < b.y - 2; y++) { const X = x + k * ((y - a.y) / (b.y - a.y) - .5), Y = Math.round(y + d * ((X - W / 2) / W)); t++; if (dark(Math.round(X), Y)) n++; } if (n / t > .82) vl.push({ x, c: n / t }); }
  const w = r.w / step; let bx = null; for (const p of vl) if (p.x < mx * 2) for (const q of vl) { const g = q.x - p.x; if (Math.abs(g - w) > Math.max(8, w * .09)) continue; const v = p.c + q.c - Math.abs(p.x - mx) * .006 - Math.abs(g - w) * .01; if (!bx || v > bx.v) bx = { v, l: p.x, r: q.x }; }
  const l = bx ? bx.l : mx, wd = bx ? bx.r - bx.l : w, tl = a.y + d * ((l - W / 2) / W), ang = r.ang + Math.atan(d / W); return { x: ox + (c * l - s * tl) * step, y: oy + (s * l + c * tl) * step, w: wd * step, h: (b.y - a.y) * step, ang, framed: pair && !!bx };
}
export function boxStrip(I, r, kind) { // cut out the box, take away its printed lines, bring the writing to a standard size
  const px = .12 * r.h, H = 72, step = (r.h * 1.24) / H, W = Math.min(900, Math.round((r.w + 2 * px) / step)), c = Math.cos(r.ang), s = Math.sin(r.ang), o = warp(I, r.x - c * px + s * px, r.y - s * px - c * px, r.ang, step, W, H); stretch(o, .97);
  const b = new Uint8Array(W * H); for (let i = 0; i < b.length; i++) b[i] = o[i] > .38 ? 1 : 0;
  const wipe = (x, y) => { o[y * W + x] = 0; b[y * W + x] = 0; }, kill = [];
  // printed frame and date-cell lines: straight, may be slightly tilted
  const e = px / step, on3 = (x, y) => x >= 0 && x < W && y >= 0 && y < H && b[y * W + x], fitV = (x0, x1, need, lean, times) => { while (times-- > 0) { let top = null; const ya = Math.round(H * .16), yb = Math.round(H * .84); for (let x = Math.max(0, x0 | 0); x <= Math.min(W - 1, x1); x++) for (let d = -lean; d <= lean; d++) { let n = 0; for (let y = ya; y < yb; y++) { const X = Math.round(x + d * (y / H - .5)); if (on3(X, y)) n++; } const c = n / (yb - ya); if (c >= need && (!top || c > top.c)) top = { x, d, c }; } if (!top) return; let gone = 0; for (let y = 0; y < H; y++) { const X = Math.round(top.x + top.d * (y / H - .5)); let l = X, r = X; while (on3(l - 1, y) && X - l < 6) l--; while (on3(r + 1, y) && r - X < 6) r++; if (r - l < 6) for (let q = l - 1; q <= r + 1; q++) if (q >= 0 && q < W) { gone += b[y * W + q]; wipe(q, y); } } if (!gone) return; } };
  const fitH = (y0, y1) => { for (let k = 0; k < 2; k++) { let top = null; for (let y = Math.max(0, y0 | 0); y <= Math.min(H - 1, y1); y++) for (let d = -14; d <= 14; d++) { let n = 0, t = 0; for (let x = Math.round(e + 4); x < W - e - 4; x += 3) { t++; const Y = Math.round(y + d * (x / W - .5)); if (on3(x, Y)) n++; } if (n / t > .55 && (!top || n > top.n)) top = { y, d, n }; } if (!top) return; for (let x = 0; x < W; x++) { const Y = Math.round(top.y + top.d * (x / W - .5)); let u = Y, v = Y; while (on3(x, u - 1) && Y - u < 6) u--; while (on3(x, v + 1) && v - Y < 6) v++; if (v - u < 6) for (let q = u - 1; q <= v + 1; q++) if (q >= 0 && q < H) wipe(x, q); } } };
  fitH(0, e + 13); fitH(H - e - 13, H - 1); const lean = kind === 'date' ? 30 : 8; fitV(0, e + 4, .75, lean, 2); fitV(W - e - 4, W - 1, .75, lean, 2); if (kind === 'date') { const cw = (W - 2 * e) / 8; for (let i = 1; i < 8; i++) fitV(e + i * cw - cw * .2, e + i * cw + cw * .2, .85, 24, 1); } else fitV(e + 4, W - e - 4, .95, lean, 1);
  for (let y = 0; y < H; y++) { let run = 0, gap = 0, st = 0; for (let x = 0; x <= W; x++) { const on = x < W && (b[y * W + x] || (y > 0 && b[(y - 1) * W + x]) || (y < H - 1 && b[(y + 1) * W + x])); if (on) { if (!run) st = x; run = x - st + 1; gap = 0; } else if (run && ++gap > 3) { if (run > H * 1.7) kill.push([st, st + run, y]); run = 0; gap = 0; } } }
  for (const [a, z, y] of kill) for (let x = a; x < z; x++) { const up = y > 2 && b[(y - 3) * W + x], dn = y < H - 3 && b[(y + 3) * W + x]; if (!(up && dn)) wipe(x, y); }
  for (let x = 0; x < W; x++) { let n = 0; for (let y = 0; y < H; y++) if (b[y * W + x] || (x > 0 && b[y * W + x - 1]) || (x < W - 1 && b[y * W + x + 1])) n++; if (n > H * .8) for (let y = 0; y < H; y++) { const l = x > 2 && b[y * W + x - 3], q = x < W - 3 && b[y * W + x + 3]; if (!(l && q)) wipe(x, y); } }
  // side borders and cell lines: tall, thin, straight pieces. Near the ends of the box even a shorter one is a border, not a 1
  for (const q of blobs(b, W, H)) { const end = q.cx < e + 3 || q.cx > W - e - 3; if (q.h > H * (end ? .42 : .7) && q.w < H * (end ? .13 : .12)) for (let y = q.y0; y <= q.y1; y++) for (let x = q.x0 - 1; x <= q.x1 + 1; x++) if (x >= 0 && x < W) wipe(x, y); }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < e - 2 || x > W - e + 2) wipe(x, y);
  const bl = blobs(b, W, H).filter(q => q.c > 9), all = bl.filter(q => q.h > H * .1 && q.h < H * .95 && !((q.y0 === 0 || q.y1 === H - 1) && q.h < H * .3)); if (!all.length) return null;
  // size of the writing: count joined digits as several, and leave out the long end slash and small dots
  const each = q => all.filter(z => z === q).flatMap(z => Array(Math.max(1, Math.min(6, Math.round(z.w / z.h / .8)))).fill(z.h)), med = a => { const t = a.slice().sort((x, y) => x - y); return t[t.length >> 1]; }, m0 = med(all.flatMap(each)), digit = all.filter(q => q.h > m0 * .55 && !(q.h > m0 * 1.45 && q.w < q.h * .6 && all.some(z => z !== q && z.cx < q.cx && z.h > m0 * .55))), big = digit.length ? digit : all, tall = Math.max(...big.map(q => q.h)), hs = big.flatMap(each).sort((x, y) => x - y), dh = Math.max(hs[Math.floor(hs.length * .6)], tall * .6), ys = big.map(q => q.cy).sort((x, y) => x - y), cy = ys[ys.length >> 1];
  const keep = bl.filter(q => q.cy > cy - dh * 1.1 && q.cy < cy + dh * 1.2 && (q.h > dh * .12 || q.w > dh * .12)), x0 = Math.min(...keep.map(q => q.x0)), x1 = Math.max(...keep.map(q => q.x1));
  const J = { ink: o, w: W, h: H }, make = k => { const W2 = Math.min(560, Math.ceil((x1 - x0) / k) + 14); return { px: stretch(warp(J, x0 - 7 * k, cy - 16 * k, 0, k, W2, 32), .985), W: W2 }; };
  const len = x1 - x0, k1 = Math.max(dh / 17, len / 385), k2 = Math.max(dh / 23, len / 520); // long writing is made smaller, never cut off
  return { ...make(k1), zoom: make(k2) }; // the same writing twice: normal and closer, for small joined zeros
}
export function amountOf(s) { // 's' = , . -   'e' = / =
  const m = /^s?(\d+(?:s\d+)*)(?:[es]*)$/.exec(s); if (!m) { const z = /^(\d+(?:s\d+)*)e+(\d\d)$/.exec(s); return z ? amountOf(z[1] + 's' + z[2]) : null; }
  const g = m[1].split('s'); let cents = 0; if (g.length > 1 && g[g.length - 1].length === 2 && !(g.length > 2 && g.slice(1, -1).every(x => x.length === 2))) cents = +g.pop();
  if (g.length > 1 && (g[0].length > 3 || g[g.length - 1].length !== 3 || g.slice(1, -1).some(x => x.length !== 3 && x.length !== 2))) return null;
  const n = +g.join(''); return n > 0 && n < 1e10 && !(g[0][0] === '0') ? n * 100 + cents : null;
}
export function dateOf(s, today) { const d = s.replace(/[se]/g, ''); if (d.length !== 8 && d.length !== 6) return ''; const y = d.length === 8 ? d.slice(4) : '20' + d.slice(4), r = `${y}-${d.slice(2, 4)}-${d.slice(0, 2)}`; return validDate(r) && r >= addDays(today, -200) && r <= addDays(today, 800) ? r : ''; }
export function readBox(I, r0, kind, head, today, byHand) {
  let r = snap(I, r0); if (byHand && !r.framed && kind === 'amount') { const g = r.h * .35, c = Math.cos(r.ang), s = Math.sin(r.ang); r = { ...r, x: r.x - c * g, y: r.y - s * g, w: r.w + 2 * g }; } // a finger-placed frame may touch the first digit
  const strip = boxStrip(I, r, kind); if (!strip) return { value: null, p: 0, strip: null, box: r };
  const cap = r.framed ? 1 : .9; // without the whole printed frame, part of the writing could be cut off: always ask the owner to check
  const looks = [strip, strip.zoom].map(q => { const ft = features('hand', q), lp = scores('hand', ft, head); return { T: ft.T, lp, top: beam('hand', lp, ft.T, kind === 'date' ? 12 : 60) }; }), sums = new Map(), raw = looks[0].top[0].s;
  if (kind === 'date') { // compare the writing with every real date in the allowed time, instead of guessing digit by digit
    let loose = Infinity; for (const { T, lp, top } of looks) { let hi = -Infinity; const list = []; for (let i = -200; i <= 800; i++) { const v = addDays(today, i), t = v.slice(8) + v.slice(5, 7) + v.slice(0, 4), l = ladd(fits('hand', lp, T, t), fits('hand', lp, T, t.slice(0, 4) + t.slice(6)) - 2); list.push([v, l]); if (l > hi) hi = l; }
      const gap = Math.log(top[0].p + 1e-30) - hi, trust = Math.exp(-Math.max(0, gap - 3) / 4); if (gap < loose) loose = gap; let sum = 0; for (const q of list) sum += Math.exp(q[1] - hi); for (const [v, l] of list) sums.set(v, (sums.get(v) || 0) + Math.exp(l - hi) / sum * trust / 2); } // gap: how far the best date is from what the writing says freely
    let value = null, p = 0; for (const [v, q] of sums) if (q > p) { p = q; value = v; } return loose > 16 ? { value: null, p: 0, raw, strip, box: r } : { value, p: Math.min(p, cap), raw, strip, box: r };
  }
  for (const { top } of looks) { let all = 0; for (const q of top) all += q.p; for (const q of top) { const v = amountOf(q.s); if (v) { const e = sums.get(v) || { p: 0, s: q.s }; e.p += q.p / all / 2; sums.set(v, e); } } }
  let best = null; for (const [value, e] of sums) if (!best || e.p > best.p) best = { value, ...e }; return best ? { value: best.value, p: Math.min(cap, best.p * (best.value < 10000 ? .2 : 1)), raw, text: best.s, strip, box: r } : { value: null, p: 0, raw, strip, box: r };
}

// looks for printed frames on the right side of the cheque and tries to read a date and an amount in each
export function findBoxes(I, ang, head, today, M, want) { // M + want: only accept frames near the usual place
  const X0 = I.w * .44, W = Math.round(I.w * .55), H = Math.round(I.h * .8), c = Math.cos(ang), s = Math.sin(ang), o = warp(I, X0, 0, ang, 1, W, H), D = new Uint8Array(W * H), runs = []; for (let i = 0; i < o.length; i++) D[i] = o[i] > .15 ? 1 : 0;
  for (let sl = -.024; sl <= .0241; sl += .004) for (let y = 2; y < H - 3; y++) { let st = -1, gap = 0, n = 0; for (let x = 0; x <= W; x++) { const Y = Math.round(y + sl * (x - W / 2)), on = x < W && Y > 0 && Y < H - 1 && (D[Y * W + x] || D[(Y + 1) * W + x]); if (on) { if (st < 0) { st = x; n = 0; } n++; gap = 0; } else if (st >= 0 && (++gap > 4 || x === W)) { const len = x - gap - st; if (len > I.w * .13 && len < I.w * .4 && n > len * .9) runs.push({ x: st, r: x - gap, len, sl, y0: y + sl * (st - W / 2) }); st = -1; } } }
  runs.sort((a, b) => b.len - a.len); const L = []; for (const r of runs) if (!L.some(q => Math.abs(q.y0 - r.y0) < 5 && Math.abs(q.x - r.x) < 25)) L.push(r);
  const R = []; for (const a of L.slice(0, 40)) for (const b of L.slice(0, 40)) { const h = b.y0 - a.y0; if (h < I.w * .02 || h > I.w * .08 || Math.abs(a.x - b.x) > 16 || Math.abs(a.r - b.r) > 16) continue; const x = (a.x + b.x) / 2, w = (a.r - a.x + b.r - b.x) / 2; if (!R.some(q => Math.abs(q.lx - x) < 20 && Math.abs(q.ly - a.y0) < 10 && Math.abs(q.h - h) < 12)) R.push({ lx: x, ly: a.y0, x: X0 + c * x - s * a.y0, y: s * x + c * a.y0, w, h, ang: ang + Math.atan((a.sl + b.sl) / 2) }); }
  const out = {}; for (const r of R.slice(0, 8)) for (const k of ['date', 'amount']) { if (k === 'date' && r.w / r.h < 4.5) continue; if (M && want) { const l = toLocal(M, r), q = want[k]; if (Math.abs(l.x - q.x) > 6 || Math.abs(l.y - q.y) > 5 || l.w < q.w * .7 || l.w > q.w * 1.4 || l.h < q.h * .6 || l.h > q.h * 1.6) continue; } const v = readBox(I, r, k, head, today); if (v.value && v.p > .2 && (!out[k] || v.p > out[k].v.p)) out[k] = { box: r, v }; }
  if (out.amount && out.date && Math.hypot(out.amount.box.x - out.date.box.x, out.amount.box.y - out.date.box.y) < 12) delete out.amount; return out;
}

// ---------- a photo with the desk, or more than one cheque ----------
const SIZE = { l: -21.5, r: 39, t: -26, b: 4.6 }; // cheque edges, measured from the bank code in letter heights
export function findCheques(rgba, w, h, max = 3) { // corners (0..1) of each cheque whose bank line can be read, biggest writing first
  const I = toInk(rgba, w, h), found = [], bh = Math.min(h, Math.round(w * .55)), stepY = Math.round(bh * .5);
  for (let y0 = 0; ; y0 += stepY) { const top = Math.max(0, Math.min(y0, h - bh)), J = { ink: I.ink.slice(top * w, (top + bh) * w), w, h: bh };
    for (let n = 0; n < 2; n++) { const M = readMicr(J, 0, 24); if (!M || !M.bank || M.p < .15) break; for (const [x, y] of M.path) { const r = Math.ceil(M.ch * 1.1); for (let Y = Math.max(0, Math.round(y) - r); Y <= Math.min(bh - 1, Math.round(y) + r); Y++) for (let X = Math.max(0, Math.round(x) - 2); X <= Math.min(w - 1, Math.round(x) + 2); X++) J.ink[Y * w + X] = 0; } M.y += top; found.push(M); }
    if (top + bh >= h) break; }
  const out = []; for (const M of found.sort((a, b) => b.good - a.good)) { if (out.some(o => Math.hypot(o.M.x - M.x, o.M.y - M.y) < M.ch * 8) || out.length >= max) continue; const c = Math.cos(M.ang) * M.ch, s = Math.sin(M.ang) * M.ch, P = (x, y) => [(M.x + c * x - s * y) / w, (M.y + s * x + c * y) / h]; out.push({ M, number: M.number, bank: M.bank, q: [P(SIZE.l, SIZE.t), P(SIZE.r, SIZE.t), P(SIZE.r, SIZE.b), P(SIZE.l, SIZE.b)] }); }
  out.sort((a, b) => a.M.y - b.M.y);
  return out;
}
const PAD = { l: .02, r: .02, t: .06, b: .13 }; // a bent cheque bulges past its corners, so keep a little around them
export function flatten(rgba, w, h, q, W = 2000) { // cuts out the four corners and makes them a straight rectangle
  const d = (a, b) => Math.hypot((q[a][0] - q[b][0]) * w, (q[a][1] - q[b][1]) * h), ratio = Math.max(1.85, Math.min(2.4, (d(0, 1) + d(3, 2)) / (d(0, 3) + d(1, 2)))), PW = 1 + PAD.l + PAD.r, PH = 1 + PAD.t + PAD.b, H = Math.round(W / ratio * PH / PW);
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q.map(p => [p[0] * w, p[1] * h]), dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, det = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / det, k = (dx1 * sy - sx * dy1) / det;
  const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, e = y1 - y0 + g * y1, f = y3 - y0 + k * y3, o = new Uint8ClampedArray(W * H * 4), sub = d(0, 1) > W * 1.2 ? [-.25, .25] : [0], n = sub.length ** 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let R = 0, G = 0, B = 0; for (const i of sub) for (const j of sub) { const u = (x + .5 + i) / W * PW - PAD.l, v = (y + .5 + j) / H * PH - PAD.t, z = g * u + k * v + 1, X = Math.max(0, Math.min(w - 1.001, (a * u + b * v + x0) / z - .5)), Y = Math.max(0, Math.min(h - 1.001, (e * u + f * v + y0) / z - .5)), X0 = X | 0, Y0 = Y | 0, s = X - X0, t = Y - Y0, p = (Y0 * w + X0) * 4, r = p + 4 * (X0 < w - 1), p2 = p + 4 * w * (Y0 < h - 1), r2 = p2 + (r - p), A = (1 - s) * (1 - t), C = s * (1 - t), D = (1 - s) * t, E = s * t; R += rgba[p] * A + rgba[r] * C + rgba[p2] * D + rgba[r2] * E; G += rgba[p + 1] * A + rgba[r + 1] * C + rgba[p2 + 1] * D + rgba[r2 + 1] * E; B += rgba[p + 2] * A + rgba[r + 2] * C + rgba[p2 + 2] * D + rgba[r2 + 2] * E; }
    const m = (y * W + x) * 4; o[m] = R / n; o[m + 1] = G / n; o[m + 2] = B / n; o[m + 3] = 255; }
  return { data: o, w: W, h: H };
}

// ---------- the whole cheque ----------
export function readCheque(rgba, w, h, brain, today, flat) { // brain {layouts, head}
  const I = toInk(rgba, w, h), M = readMicr(I), lay = M?.bank && (brain?.layouts?.[M.bank] || LAYOUTS[M.bank]), near = M?.bank && COMMON, g = near ? { date: toWorld(M, near.date), amount: toWorld(M, near.amount) } : guess(w, h, flat), head = brain?.head?.v === VERSION ? brain.head : null;
  const res = { I, micr: M, known: !!lay, box: { date: lay?.date ? toWorld(M, lay.date) : g.date, amount: lay?.amount ? toWorld(M, lay.amount) : g.amount } };
  for (const k of ['date', 'amount']) res[k] = readBox(I, res.box[k], k, head, today);
  if (!lay || res.date.p < .5 || res.amount.p < .5) { const f = findBoxes(I, M?.ang || 0, head, today, M?.bank ? M : null, lay || COMMON); for (const k of ['date', 'amount']) if (f[k] && (!lay || f[k].v.p > res[k].p + .15)) { res[k] = f[k].v; res.moved = !!lay; } }
  for (const k of ['date', 'amount']) if (res[k].box) res.box[k] = res[k].box; return res;
}

// ---------- learning from corrections ----------
export function labelFor(kind, value, guessText) { // the right letters for a strip, keeping commas and marks as they were read
  const want = kind === 'date' ? value.slice(8) + value.slice(5, 7) + value.slice(0, 4) : String(Math.floor(value / 100)), c = kind === 'date' ? '' : String(value % 100).padStart(2, '0'), opts = kind === 'date' ? [want, want.slice(0, 4) + want.slice(6)] : [];
  if (kind !== 'date') { const w = want.replace(/\B(?=(\d{3})+(?!\d))/g, 's'), i = want.length > 5 ? want.slice(0, -5).replace(/\B(?=(\d{2})+(?!\d))/g, 's') + 's' + want.slice(-5, -3) + 's' + want.slice(-3) : w; for (const a of new Set([w, want, i])) { if (c === '00') opts.push(a, a + 'e', a + 'ee', a + 's'); opts.push(a + 's' + c, a + 'e' + c, a + 's' + c + 'e'); } }
  return opts;
}
export function sampleFrom(strip, kind, value) { // best-fitting spelling of the right answer; null if the strip clearly shows something else
  if (!strip) return null; const ft = features('hand', strip), lp = scores('hand', ft), { n } = model('hand'); let best = null;
  for (const t of labelFor(kind, value)) { const a = align('hand', lp, ft.T, t); if (!a) continue; let v = 0; for (let i = 0; i < ft.T; i++) v += lp[i * n + a.y[i]]; if (!best || v > best.v) best = { v, t }; }
  if (!best || best.v / best.t.length < -7) return null; let k = 0; for (const v of ft.f) if (v > k) k = v; let s = ''; for (const v of ft.f) s += String.fromCharCode(Math.round(v / (k || 1) * 255)); return { v: VERSION, label: best.t, t: ft.T, k: +(k || 1).toFixed(4), f: btoa(s) }; // numbers the network worked out, not a picture
}
const unpack = s => { const b = atob(s.f), f = new Float32Array(b.length); for (let i = 0; i < b.length; i++) f[i] = b.charCodeAt(i) / 255 * s.k; return { f, T: s.t, D: b.length / s.t }; };
const rest = () => new Promise(r => setTimeout(r, 0));
export async function teach(samples, epochs = 30) { // adjusts only the last layer, held close to the original
  const { p, n } = model('hand'), D = p.w6.length / n, B = n - 1, set = [];
  for (const s of samples) { if (s.v !== VERSION) continue; const ft = unpack(s), a = align('hand', scores('hand', ft), ft.T, s.label); if (a) set.push({ ft, y: a.y, s }); await rest(); }
  const right = (list, head) => list.filter(q => beam('hand', scores('hand', q.ft, head), q.ft.T, 6)[0].s === q.s.label).length;
  const fit = async list => { const w = Float32Array.from(p.w6), b = Float32Array.from(p.b6); let lr = .02; for (let e = 0; e < epochs; e++, lr *= .93) { for (const q of list) { const o = scores('hand', q.ft, { w, b }); for (let t = 0; t < q.ft.T; t++) { const y = q.y[t], sure = Math.exp(o[t * n + y]); if (sure > .97) continue; const k0 = lr * (y === B ? .3 : 1) / Math.max(4, q.s.label.length); for (let k = 0; k < n; k++) { const g = (Math.exp(o[t * n + k]) - (k === y ? 1 : 0)) * k0; if (Math.abs(g) < 1e-6) continue; b[k] -= g; for (let d = 0; d < D; d++) w[d * n + k] -= g * q.ft.f[t * D + d]; } } } for (let i = 0; i < w.length; i++) w[i] += (p.w6[i] - w[i]) * .02; for (let i = 0; i < n; i++) b[i] += (p.b6[i] - b[i]) * .02; if (e % 3 === 2) await rest(); } return { w, b }; };
  if (set.length < 6) return null; // honest check: learn on some, test on others it has not seen
  let before = 0, after = 0; for (let k = 0; k < 3; k++) { const te = set.filter((_, i) => i % 3 === k), head = await fit(set.filter((_, i) => i % 3 !== k)); before += right(te); after += right(te, head); }
  const head = await fit(set); return { better: after > before, before, after, n: set.length, head: { v: VERSION, w: [...head.w].map(v => +v.toFixed(4)), b: [...head.b].map(v => +v.toFixed(4)) } };
}
