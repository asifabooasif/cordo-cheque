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
// Every real date in the allowed time, scored in one walk: dates that begin the same share the work.
let tree = null; function dateTree(today) {
  if (tree?.today === today) return tree; const root = { kids: {} }, list = []; for (let i = -200; i <= 800; i++) { const v = addDays(today, i), dm = v.slice(8) + v.slice(5, 7), k = list.push(v) - 1; for (const [t, long] of [[dm + v.slice(0, 4), 1], [dm + v.slice(2, 4), 0]]) { let q = root; for (const c of t) q = q.kids[c] ||= { kids: {} }; (q.end ||= []).push([k, long]); } } return (tree = { today, root, list });
}
export function dateFits(lp, T, today) { // -> [date, log-probability] for each, the same numbers as fits(), much faster
  const { classes, n } = model('hand'), B = n - 1, { root, list } = dateTree(today), P = new Float64Array(T * n); let off = 0; for (let t = 0; t < T; t++) { let m = -1e9; for (let k = 0; k < n; k++) if (lp[t * n + k] > m) m = lp[t * n + k]; off += m; for (let k = 0; k < n; k++) P[t * n + k] = Math.exp(lp[t * n + k] - m); }
  const A = Array.from({ length: 9 }, () => new Float64Array(T)), Z = Array.from({ length: 9 }, () => new Float64Array(T)), long = new Float64Array(list.length), short = new Float64Array(list.length); let q = 1; for (let t = 0; t < T; t++) Z[0][t] = q *= P[t * n + B];
  const walk = (node, d, last) => { for (const c in node.kids) { const kid = node.kids[c], k = classes.indexOf(c), a = A[d], z = Z[d], a2 = A[d + 1], z2 = Z[d + 1], same = c === last; let x = P[k] * (d ? 0 : 1), y = 0; a2[0] = x; z2[0] = 0; for (let t = 1; t < T; t++) { const nx = P[t * n + k] * (x + z[t - 1] + (same ? 0 : a[t - 1])), ny = P[t * n + B] * (y + x); a2[t] = x = nx; z2[t] = y = ny; } if (kid.end) for (const [i, l] of kid.end) (l ? long : short)[i] = x + y; walk(kid, d + 1, c); } };
  walk(root, 0, ''); return list.map((v, i) => [v, off + Math.log(long[i] + short[i] * Math.exp(-2) + 1e-320)]);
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
function warp(I, x0, y0, ang, step, W, H, lean = 0) { // rotated cut-out; averages 4 points when shrinking. lean: on a bent cheque the lines climb but the letters stay upright
  const c = Math.cos(ang) * step, s = Math.sin(ang) * step, C = Math.cos(ang - lean) * step, S = Math.sin(ang - lean) * step, o = new Float32Array(W * H), k = step > 1.15 ? .25 : 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const px = x0 + c * x - S * y, py = y0 + s * x + C * y; o[y * W + x] = k ? (at(I, px - k * step, py - k * step) + at(I, px + k * step, py - k * step) + at(I, px - k * step, py + k * step) + at(I, px + k * step, py + k * step)) / 4 : at(I, px, py); }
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
    const strip = { px: stretch(raw, .97), W }, d = decodeLine(strip), { lp } = d, ft = { T: d.T }, g = { s: d.text, p: d.p }, f = { number: d.number, bank: d.bank, branch: d.branch, account: d.account }, good = d.good;
    if (!best || good > best.good) { const al = align('micr', lp, ft.T, g.s), k = f.bank ? g.s.replace(/[A-D]/g, '#').indexOf(f.bank, Math.max(0, g.s.replace(/[A-D]/g, '#').indexOf(f.number) + f.number.length)) : 0, u = al && k >= 0 ? al.at[k] * 4 + 2 : pad;
      // exact size: average distance between neighbouring digits along the whole line (they are printed at a fixed pitch)
      const gaps = []; if (al) for (let i = 1; i < g.s.length; i++) if (/\d/.test(g.s[i]) && /\d/.test(g.s[i - 1])) gaps.push((al.at[i] - al.at[i - 1]) * 4); const md = [...gaps].sort((a, b) => a - b)[gaps.length >> 1], fine = gaps.filter(v => Math.abs(v - md) < md * .25), size = fine.length > 7 ? fine.reduce((a, b) => a + b, 0) / fine.length * step / 1.07 : r.ch;
      best = { ...f, text: g.s, p: g.p, good, ang: Math.atan2(path[W - 1][1] - path[0][1], path[W - 1][0] - path[0][0]), ch: size > r.ch * .85 && size < r.ch * 1.8 ? size : r.ch, x: path[Math.min(W - 1, Math.round(u))][0], y: path[Math.min(W - 1, Math.round(u))][1], strip, path }; if (f.bank && g.p > .9 && f.number) break; }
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
export const guess = (w, h, flat) => (flat ? { date: { x: w * 0.639, y: h * 0.286, w: w * 0.198, h: h * 0.049, ang: 0 }, amount: { x: w * 0.621, y: h * 0.464, w: w * 0.206, h: h * 0.091, ang: 0 } } : { date: { x: w * .66, y: h * .13, w: w * .29, h: h * .11, ang: 0 }, amount: { x: w * .66, y: h * .4, w: w * .29, h: h * .13, ang: 0 } });

// moves a roughly placed frame onto the printed box near it (a tilted photo shifts it, and fingers are not exact)
export function snap(I, r) {
  if (Math.abs(r.lean || 0) > .05) return r;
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
  const px = .12 * r.h, H = 72, step = (r.h * 1.24) / H, W = Math.min(900, Math.round((r.w + 2 * px) / step)), c = Math.cos(r.ang), s = Math.sin(r.ang), ln = r.lean || 0, C = Math.cos(r.ang - ln), S = Math.sin(r.ang - ln), o = warp(I, r.x - c * px + S * px, r.y - s * px - C * px, r.ang, step, W, H, ln); stretch(o, .97);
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
  return { ...make(k1), zoom: make(k2), cutL: x0 <= e + 1, cutR: x1 >= W - e - 2 }; // the same writing twice: normal and closer, for small joined zeros
}
export function amountOf(s) { // 's' = , . -   'e' = / =
  const m = /^s?(\d+(?:s\d+)*)(?:[es]*)$/.exec(s); if (!m) { const z = /^(\d+(?:s\d+)*)e+(\d\d)$/.exec(s); return z ? amountOf(z[1] + 's' + z[2]) : null; }
  const g = m[1].split('s'); let cents = 0; if (g.length > 1 && g[g.length - 1].length === 2 && !(g.length > 2 && g.slice(1, -1).every(x => x.length === 2))) cents = +g.pop();
  if (g.length > 1 && (g[0].length > (g.length === 2 ? 5 : 3) || g[g.length - 1].length !== 3 || g.slice(1, -1).some(x => x.length !== 3 && x.length !== 2))) return null;
  const n = +g.join(''); return n > 0 && n < 1e10 && !(g[0][0] === '0') ? n * 100 + cents : null;
}
export function dateOf(s, today) { const d = s.replace(/[se]/g, ''); if (d.length !== 8 && d.length !== 6) return ''; const y = d.length === 8 ? d.slice(4) : '20' + d.slice(4), r = `${y}-${d.slice(2, 4)}-${d.slice(0, 2)}`; return validDate(r) && r >= addDays(today, -200) && r <= addDays(today, 800) ? r : ''; }
export function readBox(I, r0, kind, head, today, byHand) {
  let r = snap(I, r0); if (byHand && !r.framed && kind === 'amount') { const g = r.h * .35, c = Math.cos(r.ang), s = Math.sin(r.ang); r = { ...r, x: r.x - c * g, y: r.y - s * g, w: r.w + 2 * g }; } // a finger-placed frame may touch the first digit
  let strip = boxStrip(I, r, kind); if (!strip) return { value: null, p: 0, strip: null, box: r };
  let open = false; if (kind === 'amount' && !r.framed) for (let n = 0; n < 3 && (strip.cutL || strip.cutR); n++) { // the writing runs past the edge: follow it, so no digit is lost
    const g = r.h * .8, L = strip.cutL ? g : 0, q = { ...r, x: r.x - Math.cos(r.ang) * L, y: r.y - Math.sin(r.ang) * L, w: r.w + L + (strip.cutR ? g : 0) }, s = q.w < r.h * 11 && boxStrip(I, q, kind); if (!s) break; r = { ...q, framed: false }; strip = s; open = strip.cutL || strip.cutR; }
  const cap = r.framed ? 1 : open ? .6 : .9; // without the whole printed frame, part of the writing could be cut off: always ask the owner to check
  const looks = [strip, strip.zoom].map(q => { const ft = features('hand', q), lp = scores('hand', ft, head); return { T: ft.T, lp, top: beam('hand', lp, ft.T, kind === 'date' ? 12 : 60) }; }), sums = new Map(), raw = looks[0].top[0].s;
  if (kind === 'date') { // compare the writing with every real date in the allowed time, instead of guessing digit by digit
    let loose = Infinity; for (const { T, lp, top } of looks) { const list = dateFits(lp, T, today); let hi = -Infinity; for (const q of list) if (q[1] > hi) hi = q[1];
      const gap = Math.log(top[0].p + 1e-30) - hi, trust = Math.exp(-Math.max(0, gap - 3) / 4); if (gap < loose) loose = gap; let sum = 0; for (const q of list) sum += Math.exp(q[1] - hi); for (const [v, l] of list) sums.set(v, (sums.get(v) || 0) + Math.exp(l - hi) / sum * trust / 2); } // gap: how far the best date is from what the writing says freely
    let value = null, p = 0; for (const [v, q] of sums) if (q > p) { p = q; value = v; } const odds = loose > 16 ? [] : [...sums].filter(q => q[1] > .002).sort((a, b) => b[1] - a[1]).slice(0, 12); return loose > 16 ? { value: null, p: 0, raw, strip, box: r, odds, cap } : { value, p: Math.min(p, cap), raw, strip, box: r, odds, cap };
  }
  for (const { top } of looks) { let all = 0; for (const q of top) all += q.p; for (const q of top) { const v = amountOf(q.s); if (v) { const e = sums.get(v) || { p: 0, s: q.s }; e.p += q.p / all / 2; sums.set(v, e); } } }
  const odds = [...sums].map(([v, e]) => [v, e.p]).filter(q => q[1] > .002).sort((a, b) => b[1] - a[1]).slice(0, 12); let best = null; for (const [value, e] of sums) if (!best || e.p > best.p) best = { value, ...e }; return best ? { odds, cap, value: best.value, p: Math.min(cap, best.p * (best.value < 10000 ? .2 : 1)), raw, text: best.s, strip, box: r } : { value: null, p: 0, raw, strip, box: r, odds, cap };
}
/** Several looks at the same writing -> one answer. A blur or a shadow spoils one look, seldom all of them. */
export function fuse(looks) { // [{ odds, cap, ... }] of one box; the first one is the main look
  const a = looks.filter(x => x?.odds?.length); if (!a.length) return looks[0]; const sum = new Map(); for (const x of a) for (const [v, p] of x.odds) sum.set(v, (sum.get(v) || 0) + p / a.length); let value = null, p = 0; for (const [v, q] of sum) if (q > p) { p = q; value = v; }
  const votes = a.filter(x => x.value === value), best = votes.sort((x, y) => y.p - x.p)[0] || a[0]; return { ...best, value, p: Math.min(p, Math.max(...a.map(x => x.cap ?? 1))), odds: [...sum].sort((x, y) => y[1] - x[1]).slice(0, 12), looks: a.length, votes: votes.length };
}
/** Does the writing in the box allow this known answer? 0 = exactly what it says; a large number = it says something else. */
export function apart(read, kind, value, head) {
  if (!read?.strip || !value) return null; let gap = Infinity; for (const q of [read.strip, read.strip.zoom].filter(Boolean)) { const ft = features('hand', q), lp = scores('hand', ft, head), top = Math.log(beam('hand', lp, ft.T, 12)[0].p + 1e-30); let best = -Infinity; for (const t of labelFor(kind, value)) best = Math.max(best, fits('hand', lp, ft.T, t)); gap = Math.min(gap, top - best); } return Math.max(0, gap);
}
/** cands: the shop's own records [{ id, n, a, d }]. Finds the one this cheque must be, and says whether the writing agrees. */
export function knownAs(res, cands, head) {
  const M = res.micr, num = M?.number; if (!num || !cands?.length) return null; const z = s => String(s || '').replace(/\D/g, '').replace(/^0+/, ''), look = c => ({ id: c.id, amount: apart(res.amount, 'amount', c.a, head), date: apart(res.date, 'date', c.d, head) }), ok = v => v !== null && v < 5, same = cands.filter(c => z(c.n) === z(num));
  if (same.length === 1 && M.p > .5) return { ...look(same[0]), n: same[0].n, exact: true };
  if (same.length !== 1 && M.p < .97) { const near = cands.filter(c => { const a = String(c.n).replace(/\D/g, '').padStart(6, '0'), b = num.padStart(6, '0'); return a.length === b.length && [...a].filter((x, i) => x !== b[i]).length === 1; }).map(c => ({ ...look(c), n: c.n })).filter(c => ok(c.amount) && ok(c.date)); if (near.length === 1) return { ...near[0], exact: false }; } // one digit unsure, but the amount and the date both fit only this cheque
  return null;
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

// ---------- find cheques in any photo: any side up, tilted, far away, more than one ----------
const SIZE = { l: -21.5, r: 39, t: -25.5, b: 4.4 }; // cheque edges, measured from the bank code in letter heights
const CODES = Object.keys(BANKS).map(String);
const SHAPE = (() => { // the fixed order of a Sri Lankan bank line: C number C bank D branch A account C
  const ok = new Map(); return t => { if (ok.has(t)) return ok.get(t); let v = false; const m = /^C(\d{0,6})(?:C(\d{0,4})(?:D(\d{0,3})(?:A(\d{0,14})(?:C(\d{0,3}))?)?)?)?$/.exec(t);
    if (t === '') v = true; else if (m) { const [, n, b, r, c, e] = m; v = (b === undefined || (n.length === 6 && CODES.some(k => k.startsWith(b)))) && (r === undefined || b.length === 4) && (c === undefined || r.length === 3) && (e === undefined || c.length >= 6); }
    if (ok.size > 60000) ok.clear(); ok.set(t, v); return v; }; })();
export function shaped(lp, T, width = 24) { // best reading that obeys that order
  const { classes, n } = model('micr'), B = n - 1; let cur = new Map([['', [0, -Infinity]]]);
  for (let t = 0; t < T; t++) { const nx = new Map(), add = (s, i, v) => { let e = nx.get(s); if (!e) nx.set(s, (e = [-Infinity, -Infinity])); e[i] = ladd(e[i], v); };
    for (const [s, [pb, pn]] of cur) { const all = ladd(pb, pn); add(s, 0, all + lp[t * n + B]); const last = s[s.length - 1];
      for (let k = 0; k < B; k++) { const v = lp[t * n + k]; if (v < -16) continue; const c = classes[k]; if (c === last) { add(s, 1, pn + v); if (SHAPE(s + c)) add(s + c, 1, pb + v); } else if (SHAPE(s + c)) add(s + c, 1, all + v); } }
    cur = new Map([...nx].map(([s, e]) => [s, e, ladd(e[0], e[1])]).sort((a, b) => b[2] - a[2]).slice(0, width).map(x => [x[0], x[1]])); }
  const all = [...cur].map(([s, [a, b]]) => ({ s, l: ladd(a, b) })).filter(q => /^C\d{6}C\d{4}D\d{3}A\d{6}/.test(q.s)).sort((a, b) => b.l - a.l); return all;
}
export function decodeLine(strip) { // text, fields and how sure the number and the bank are
  const ft = features('micr', strip), lp = scores('micr', ft), free = beam('micr', lp, ft.T, 10), sh = shaped(lp, ft.T), f0 = Math.log(free[0].p + 1e-300);
  if (sh.length && f0 - sh[0].l < 9) { let sum = 0; const num = {}, bk = {}; for (const q of sh) { const v = Math.exp(q.l - sh[0].l); sum += v; num[q.s.slice(1, 7)] = (num[q.s.slice(1, 7)] || 0) + v; bk[q.s.slice(8, 12)] = (bk[q.s.slice(8, 12)] || 0) + v; }
    const s = sh[0].s, m = /^C(\d{6})C(\d{4})D(\d{3})A(\d+)/.exec(s), trust = Math.exp(-Math.max(0, f0 - sh[0].l - 1.2) / 3); return { text: s, number: m[1], bank: m[2], branch: m[3], account: m[4], p: num[m[1]] / sum * trust, pb: bk[m[2]] / sum * trust, good: 3 + num[m[1]] / sum * trust, lp, T: ft.T }; }
  let g = free[0]; for (const q of free) if (parseMicr(q.s).bank) { g = q; break; } const f = parseMicr(g.s); return { ...f, text: g.s, p: g.p, pb: g.p, good: (f.bank ? 2 : 0) + (f.number ? .6 : 0) + g.p * .5, lp, T: ft.T };
}
function shrink(I, W, H) { const o = new Float32Array(W * H), fx = I.w / W, fy = I.h / H; for (let y = 0; y < H; y++) { const a = Math.floor(y * fy), b = Math.max(a + 1, Math.min(I.h, Math.floor((y + 1) * fy))); for (let x = 0; x < W; x++) { const c = Math.floor(x * fx), d = Math.max(c + 1, Math.min(I.w, Math.floor((x + 1) * fx))); let t = 0; for (let Y = a; Y < b; Y++) for (let X = c; X < d; X++) t += I.ink[Y * I.w + X]; o[y * W + x] = t / ((b - a) * (d - c)); } } return { ink: o, w: W, h: H }; }
function turnInk(I, deg) { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), W = Math.ceil(Math.abs(c) * I.w + Math.abs(s) * I.h), H = Math.ceil(Math.abs(s) * I.w + Math.abs(c) * I.h); // (x,y) here -> photo
  const ox = I.w / 2 - c * W / 2 + s * H / 2, oy = I.h / 2 - s * W / 2 - c * H / 2; if (!deg) return { ...I, back: (x, y) => [x, y], a: 0 }; const o = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = ox + c * x - s * y, Y = oy + s * x + c * y; if (X < 0 || Y < 0 || X >= I.w - 1 || Y >= I.h - 1) continue; o[y * W + x] = at(I, X, Y); }
  return { ink: o, w: W, h: H, a, back: (x, y) => [ox + c * x - s * y, oy + s * x + c * y] }; }
function rowsIn(I, lo, hi, cut = .3) { // straight rows of equal-sized marks at a fixed pitch
  const { ink, w, h } = I, b = new Uint8Array(w * h); for (let i = 0; i < b.length; i++) b[i] = ink[i] > cut ? 1 : 0; const all = blobs(b, w, h, 0), cand = all.filter(c => c.h >= lo && c.h <= hi && c.w > c.h * .1 && c.w < c.h * 1.2 && c.c > lo), rows = [];
  for (let a = -16; a <= 16; a += .5) { const tn = Math.tan(a * Math.PI / 180), v = cand.map(c => ({ c, k: c.cy - c.cx * tn })).sort((p, q) => p.k - q.k);
    for (let i = 0; i < v.length; i++) { const H = v[i].c.h, g = []; for (let j = i; j < v.length && v[j].k - v[i].k < H * .42; j++) if (Math.abs(v[j].c.h - H) < H * .24) g.push(v[j].c); if (g.length < 8) continue; g.sort((p, q) => p.cx - q.cx);
      // keep the longest part without a big hole, and count neighbours that stand one letter apart
      let st = 0, bs = 0, be = 0; for (let j = 1; j <= g.length; j++) if (j === g.length || g[j].cx - g[j - 1].cx > H * 6.5) { if (j - st > be - bs) { bs = st; be = j; } st = j; } const q = g.slice(bs, be); if (q.length < 8) continue;
      let pit = 0; for (let j = 1; j < q.length; j++) { const d = (q[j].cx - q[j - 1].cx) / H; if (d > .78 && d < 1.42) pit++; } if (pit < 5) continue; rows.push({ s: q.length + pit * 1.5, ok: q, ch: H }); } }
  rows.sort((p, q) => q.s - p.s); const out = []; for (const r of rows) { const m = r.ok[r.ok.length >> 1]; if (!out.some(t => Math.abs(t.ch - r.ch) < r.ch * .4 && t.ok.filter(c => r.ok.includes(c)).length > Math.min(t.ok.length, r.ok.length) * .5)) out.push(r); if (out.length >= 7) break; } return { all, rows: out };
}
function followRow(r, all) { // letter by letter, so a bent cheque still gives one line; returns a smooth curve through the letters
  const n = r.ok.length, mx = r.ok.reduce((t, c) => t + c.cx, 0) / n, my = r.ok.reduce((t, c) => t + c.cy, 0) / n; let xy = 0, xx = 0; for (const c of r.ok) { xy += (c.cx - mx) * (c.cy - my); xx += (c.cx - mx) ** 2; } const base = xy / (xx || 1), hs = r.ok.map(c => c.h).sort((a, b) => a - b), ch = hs[hs.length >> 1];
  const full = c => Math.abs(c.h - ch) < ch * .3, line = [...r.ok], small = all.filter(c => c.h < ch * 1.45 && c.h > ch * .15 && c.w < ch * 1.6 && !line.includes(c));
  for (const dir of [1, -1]) for (;;) { const end = dir > 0 ? line[line.length - 1] : line[0], near = line.filter(full).sort((a, b) => dir * (b.cx - a.cx)).slice(0, 6), m = near.reduce((t, c) => t + c.cx, 0) / near.length, q = near.reduce((t, c) => t + c.cy, 0) / near.length; let xy2 = 0, xx2 = 0; for (const c of near) { xy2 += (c.cx - m) * (c.cy - q); xx2 += (c.cx - m) ** 2; } const sl = near.length > 2 ? xy2 / (xx2 || 1) : base;
    let nx = null; for (const c of small) { const g = dir * (c.cx - end.cx); if (g <= 0 || g > ch * 4.6 || line.includes(c) || Math.abs(c.cy - (q + sl * (c.cx - m))) > ch * (.5 + .09 * g / ch)) continue; if (!nx || g < nx.g) nx = { g, c }; } if (!nx || line.length > 70) break; dir > 0 ? line.push(nx.c) : line.unshift(nx.c); }
  const fl = line.filter(full); if (fl.length < 6) return null; const sig = ch * 5, fit = (x, get) => { const X = Math.max(fl[0].cx, Math.min(fl[fl.length - 1].cx, x)); let w = 0, a = 0, b = 0, c2 = 0, d = 0; for (const c of fl) { const u = c.cx - X, e = Math.exp(-u * u / (2 * sig * sig)), v = get(c); w += e; a += e * u; b += e * v; c2 += e * u * u; d += e * u * v; } const det = w * c2 - a * a, sl = det > 1e-6 ? (w * d - a * b) / det : 0; return [(b - sl * a) / w + sl * (x - X), sl]; };
  const x0 = Math.min(...line.map(c => c.x0)), x1 = Math.max(...line.map(c => c.x1)), hh = fl.map(c => c.h), hm = hh.reduce((a, b) => a + b, 0) / hh.length; let a = 0, b = 0; const cx = fl.reduce((t, c) => t + c.cx, 0) / fl.length; for (const c of fl) { a += (c.cx - cx) * (c.h - hm); b += (c.cx - cx) ** 2; } const grow = Math.max(-.012, Math.min(.012, a / (b || 1))); // letters get smaller towards the far end
  return { y: x => fit(x, c => c.cy), size: x => Math.max(ch * .6, Math.min(ch * 1.6, hm + grow * (Math.max(x0, Math.min(x1, x)) - cx))), x0, x1, ch };
}
export function locate(rgba, w, h, max = 3, quick = false) { // -> [{number, bank, p, q: 4 corners 0..1}] upright corners: top left, top right, bottom right, bottom left
  const I = toInk(rgba, w, h), big = Math.max(w, h), found = [], seen = [];
  const near = (P, ch) => found.some(M => M.path.some(([x, y]) => Math.hypot(x - P[0], y - P[1]) < ch * 1.5));
  for (const [S, cut] of quick ? [[Math.min(big, 1200), .3]] : [[Math.min(big, 1300), .3], [Math.min(big, 2300), .3], [Math.min(big, 2300), .19]]) {
    if (found.some(M => M.good > 3.5)) break; if (seen.some(v => Math.abs(v[0] - S) < 200 && v[1] === cut)) continue; seen.push([S, cut]); const k = S / big, J = k < .97 ? shrink(I, Math.round(w * k), Math.round(h * k)) : I, z = I.w / J.w, list = [];
    for (const deg of [0, 90, 30, 60, 120, 150]) { const T = turnInk(J, deg), { all, rows } = rowsIn(T, 5.2, S * .03, cut); for (const r of rows) list.push({ r, all, T }); }
    list.sort((a, b) => b.r.s - a.r.s); let reads = 0;
    for (const { r, all, T } of list) { if (reads >= (quick ? 7 : 14)) break; const mid = r.ok[r.ok.length >> 1], c0 = T.back(mid.cx, mid.cy).map(v => v * z); if (near(c0, r.ch * z)) continue; const F = followRow(r, all); if (!F || F.x1 - F.x0 < F.ch * 14) continue; reads++;
      const path = [], len = []; for (let x = F.x0 - F.ch * .5; x < F.x1 + F.ch * .5 && path.length < 1400;) { const [y, sl] = F.y(x), n = Math.hypot(1, sl), sz = F.size(x), st = sz / 20, p = T.back(x, y).map(v => v * z), e = T.back(x - sl / n, y + 1 / n).map(v => v * z); path.push([p[0], p[1], (e[0] - p[0]) / z, (e[1] - p[1]) / z, st * z]); len.push(st); x += st / n; }
      const cut = flip => { const W = path.length, raw = new Float32Array(W * 32); for (let x = 0; x < W; x++) { const [X, Y, nx, ny, st] = path[flip ? W - 1 - x : x], g = flip ? -1 : 1, tx = ny, ty = -nx; for (let y = 0; y < 32; y++) { const v = (y - 16) * st * g; let t = 0; if (st > 1.15) { for (const i of [-.25, .25]) for (const j of [-.25, .25]) t += at(I, X + nx * (v + i * st) + tx * j * st, Y + ny * (v + i * st) + ty * j * st); t /= 4; } else t = at(I, X + nx * v, Y + ny * v); raw[y * W + x] = t; } } return { px: stretch(raw, .97), W }; };
      const A = [false, true].map(f => { const strip = cut(f), d = decodeLine(strip); return { ...d, flip: f, strip }; }).sort((a, b) => b.good - a.good)[0]; if (!A.bank || A.p < .02) continue;
      found.push({ ...A, path: A.flip ? [...path].reverse().map(([x, y, a, b, s]) => [x, y, -a, -b, s]) : path }); if (found.length >= max || (quick && A.good > 3.6)) break; }
  }
  const out = []; for (const M of found.sort((a, b) => b.good - a.good)) { let q = corners(M); if (q && !quick) q = edges(rgba, w, h, q.map(p => [p[0] / w, p[1] / h])).map(p => [p[0] * w, p[1] * h]); if (!q || out.some(o => o.number === M.number && M.number)) continue; out.push({ number: M.number, bank: M.bank, branch: M.branch, account: M.account, text: M.text, p: M.ch < 12.5 ? Math.min(.9, M.p) : M.p, pb: M.pb, good: M.good, at: M.at, ch: M.ch, line: [M.path[0], M.path[M.path.length - 1]].map(p => [p[0] / w, p[1] / h]), q: q.map(p => [p[0] / w, p[1] / h]) }); }
  return out;
}
function corners(M) { // where the edges of the cheque must be, from the place and size of every letter
  const al = align('micr', M.lp, M.T, M.text); if (!al) return null; const flat = M.text, k0 = flat.replace(/[A-D]/g, '#').indexOf(M.bank, M.number ? flat.indexOf(M.number) + 6 : 0); if (k0 < 0) return null; const at0 = i => M.path[Math.max(0, Math.min(M.path.length - 1, Math.round(al.at[i] * 4 + 2)))], dg = i => /\d/.test(flat[i] || ''), S = [0]; for (let i = 1; i < M.path.length; i++) S.push(S[i - 1] + Math.hypot(M.path[i][0] - M.path[i - 1][0], M.path[i][1] - M.path[i - 1][1])); const pos = i => S[Math.max(0, Math.min(S.length - 1, Math.round(al.at[i] * 4 + 2)))];
  // digits inside one group stand at a fixed distance; between the groups the printers leave different gaps
  let gaps = []; for (let i = 1; i < flat.length; i++) if (dg(i) && dg(i - 1)) gaps.push([(pos(i) + pos(i - 1)) / 2, pos(i) - pos(i - 1)]); if (gaps.length < 7) return null; const md = gaps.map(g => g[1]).sort((x, y) => x - y)[gaps.length >> 1]; gaps = gaps.filter(g => Math.abs(g[1] - md) < md * .3); const ms = gaps.reduce((t, g) => t + g[0], 0) / gaps.length, mp = gaps.reduce((t, g) => t + g[1], 0) / gaps.length; let n1 = 0, n2 = 0; for (const [x, y] of gaps) { n1 += (x - ms) * (y - mp); n2 += (x - ms) ** 2; } const p1 = n1 / (n2 * 1.35 + 1e-6), pit = x => Math.max(mp * .6, Math.min(mp * 1.6, mp + p1 * (x - ms))) / 1.07;
  const s0 = pos(k0), pts = []; for (let i = 0; i < flat.length; i++) if (dg(i)) { const s1 = pos(i); let u = 0; for (let j = 0; j < 16; j++) u += (s1 - s0) / 16 / pit(s0 + (s1 - s0) * (j + .5) / 16); pts.push([u, at0(i)]); }
  if (pts.length < 8) return null; // straight fit with foreshortening: position(u) = (P0 + u D) / (1 + u g)
  let bestG = 0, bestE = Infinity, B = null; for (let g = -.012; g <= .0121; g += .001) { let n = 0, a = 0, a2 = 0; const s = [0, 0], t = [0, 0]; for (const [u, p] of pts) { const c = 1 / (1 + u * g), d = u * c; n += c * c; a += c * d; a2 += d * d; for (const i of [0, 1]) { s[i] += c * p[i]; t[i] += d * p[i]; } } const det = n * a2 - a * a; if (Math.abs(det) < 1e-9) continue; const P = [0, 1].map(i => (a2 * s[i] - a * t[i]) / det), D = [0, 1].map(i => (n * t[i] - a * s[i]) / det); let e = 0; for (const [u, p] of pts) e += ((P[0] + u * D[0]) / (1 + u * g) - p[0]) ** 2 + ((P[1] + u * D[1]) / (1 + u * g) - p[1]) ** 2; e = e / pts.length / (D[0] ** 2 + D[1] ** 2) + (g / .006) ** 2 * .012; if (e < bestE) { bestE = e; bestG = g; B = { P, D }; } }
  const { P, D } = B, g = bestG, L = Math.hypot(...D), up = [D[1], -D[0]], pt = (u, v) => { const c = 1 + u * g; return [(P[0] + u * D[0] - v * up[0]) / c, (P[1] + u * D[1] - v * up[1]) / c]; };
  M.ch = L; M.at = [P, [P[0] + D[0], P[1] + D[1]]]; return [pt(SIZE.l, SIZE.t), pt(SIZE.r, SIZE.t), pt(SIZE.r, SIZE.b), pt(SIZE.l, SIZE.b)];
}
function grid(q, w, h) { // square (u, v) -> photo, and back
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q.map(p => [p[0] * w, p[1] * h]), dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, det = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / det, k = (dx1 * sy - sx * dy1) / det, a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, e = y1 - y0 + g * y1, f = y3 - y0 + k * y3;
  return { to: (u, v) => { const z = g * u + k * v + 1; return [(a * u + b * v + x0) / z, (e * u + f * v + y0) / z]; }, back: (X, Y) => { const A = a - g * X, B = b - k * X, C = e - g * Y, D = f - k * Y, d = A * D - B * C, U = X - x0, V = Y - y0; return [(U * D - B * V) / d, (A * V - U * C) / d]; } };
}
function edges(rgba, w, h, q) { // move each side onto the real edge of the paper, if one is clearly there
  const G = grid(q, w, h), W = 460, H = 230, mu = .24, mv = .22, L = new Float32Array(W * H * 3).fill(-1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let n = 0, r = 0, g = 0, b = 0; for (const i of [.25, .75]) for (const j of [.25, .75]) { const [X, Y] = G.to((x + i) / W * (1 + 2 * mu) - mu, (y + j) / H * (1 + 2 * mv) - mv), xi = X | 0, yi = Y | 0; if (X < 0 || Y < 0 || xi >= w || yi >= h) continue; const p = (yi * w + xi) * 4; r += rgba[p]; g += rgba[p + 1]; b += rgba[p + 2]; n++; } if (n > 2) { const o = (y * W + x) * 3; L[o] = r / n; L[o + 1] = g / n; L[o + 2] = b / n; } }
  const px = (x, y, c) => L[(y * W + x) * 3 + c], jump = (x, y, dx, dy) => { let t = 0; for (let c = 0; c < 3; c++) { let a = 0, b = 0; for (const k of [1, 2, 3]) { const X = x + dx * k, Y = y + dy * k, U = x - dx * k, V = y - dy * k; if (X < 0 || Y < 0 || X >= W || Y >= H || U < 0 || V < 0 || U >= W || V >= H) return 0; const m = px(X, Y, c), n = px(U, V, c); if (m < 0 || n < 0) return 0; a += m; b += n; } t += Math.abs(a - b) / 3; } return Math.min(60, t / 3); };
  const X0 = mu / (1 + 2 * mu) * W, X1 = (1 + mu) / (1 + 2 * mu) * W, Y0 = mv / (1 + 2 * mv) * H, Y1 = (1 + mv) / (1 + 2 * mv) * H, Jy = new Float32Array(W * H), Jx = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { Jy[y * W + x] = jump(x, y, 0, 1); Jx[y * W + x] = jump(x, y, 1, 0); }
  const best = (hor, at0, lo, hi, lo2 = lo, hi2 = hi) => { let top = null; const A = hor ? X0 : Y0, B = hor ? X1 : Y1, N = 48; for (let a = lo; a <= hi; a += 1) for (let b = Math.max(lo2, a - 48); b <= Math.min(hi2, a + 40); b += 1) { let t = 0; for (let i = 0; i < N; i++) { const f = (i + .5) / N, m = Math.round(at0 + a + (b - a) * f), k = Math.round(A + (B - A) * f); if (m < 0 || m >= (hor ? H : W)) continue; t += hor ? Jy[m * W + k] : Jx[k * W + m]; } t = t / N - (Math.abs(a) + Math.abs(b)) * .045 - Math.abs(a - b) * .035; if (!top || t > top.t) top = { t, a, b }; } return top && top.t > 6 ? [at0 + top.a, at0 + top.b] : [at0, at0]; };
  const T = best(true, Y0, -30, 26, -44, 26), B = best(true, Y1, -10, 14, -44, 16), Lf = best(false, X0, -44, 44), R = best(false, X1, -44, 60), ln = (hor, [a, b]) => (hor ? [[X0, a], [X1, b]] : [[a, Y0], [b, Y1]]), meet = (p, r) => { const [[x1, y1], [x2, y2]] = p, [[x3, y3], [x4, y4]] = r, d = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4), m = x1 * y2 - y1 * x2, n = x3 * y4 - y3 * x4; return [(m * (x3 - x4) - (x1 - x2) * n) / d, (m * (y3 - y4) - (y1 - y2) * n) / d]; };
  const t = ln(true, T), b = ln(true, B), l = ln(false, Lf), r = ln(false, R); return [meet(t, l), meet(t, r), meet(b, r), meet(b, l)].map(([x, y]) => { const [X, Y] = G.to(x / W * (1 + 2 * mu) - mu, y / H * (1 + 2 * mv) - mv); return [X / w, Y / h]; });
}

const PAD = { l: .04, r: .16, t: .27, b: .13 }; // a bent cheque bulges past its corners, so keep a little around them
export function flatten(rgba, w, h, q, W = 2300) { // cuts out the four corners and makes them a straight rectangle
  const d = (a, b) => Math.hypot((q[a][0] - q[b][0]) * w, (q[a][1] - q[b][1]) * h), ratio = Math.max(1.85, Math.min(2.4, (d(0, 1) + d(3, 2)) / (d(0, 3) + d(1, 2)))), PW = 1 + PAD.l + PAD.r, PH = 1 + PAD.t + PAD.b, H = Math.round(W / ratio * PH / PW);
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q.map(p => [p[0] * w, p[1] * h]), dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, det = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / det, k = (dx1 * sy - sx * dy1) / det;
  const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, e = y1 - y0 + g * y1, f = y3 - y0 + k * y3, o = new Uint8ClampedArray(W * H * 4), sub = d(0, 1) > W * 1.2 ? [-.25, .25] : [0], n = sub.length ** 2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let R = 0, G = 0, B = 0; for (const i of sub) for (const j of sub) { const u = (x + .5 + i) / W * PW - PAD.l, v = (y + .5 + j) / H * PH - PAD.t, z = g * u + k * v + 1, X = Math.max(0, Math.min(w - 1.001, (a * u + b * v + x0) / z - .5)), Y = Math.max(0, Math.min(h - 1.001, (e * u + f * v + y0) / z - .5)), X0 = X | 0, Y0 = Y | 0, s = X - X0, t = Y - Y0, p = (Y0 * w + X0) * 4, r = p + 4 * (X0 < w - 1), p2 = p + 4 * w * (Y0 < h - 1), r2 = p2 + (r - p), A = (1 - s) * (1 - t), C = s * (1 - t), D = (1 - s) * t, E = s * t; R += rgba[p] * A + rgba[r] * C + rgba[p2] * D + rgba[r2] * E; G += rgba[p + 1] * A + rgba[r + 1] * C + rgba[p2 + 1] * D + rgba[r2 + 1] * E; B += rgba[p + 2] * A + rgba[r + 2] * C + rgba[p2 + 2] * D + rgba[r2 + 2] * E; }
    const m = (y * W + x) * 4; o[m] = R / n; o[m + 1] = G / n; o[m + 2] = B / n; o[m + 3] = 255; }
  const back = grid(q, w, h).back; return { data: o, w: W, h: H, to: (X, Y) => { const [u, v] = back(X, Y); return [(u + PAD.l) / PW * W, (v + PAD.t) / PH * H]; } };
}

// ---------- the row of 8 printed date squares, the same on every bank's cheque ----------
export function findDate(I, M, head, today, bent = false) { // looks on the right side above the bank line, also tilted
  const k = 15 / M.ch, W = Math.round(I.w * k), H = Math.round(I.h * k); if (W < 300 || W > 2600) return null; const J = shrink(I, W, H), hor = new Float32Array(W * H), ver = new Float32Array(W * H), one = v => Math.min(1, Math.max(0, (v - .014) / .045)); // faint and strong lines count the same
  for (let y = 4; y < H - 4; y++) for (let x = 4; x < W - 4; x++) { const i = y * W + x, v = J.ink[i]; hor[i] = one(v - Math.max(J.ink[i - 3 * W], J.ink[i + 3 * W])); ver[i] = one(v - Math.max(J.ink[i - 3], J.ink[i + 3])); }
  const A = new Float32Array(W * H), B = new Float32Array(W * H); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; A[i] = Math.max(hor[i], hor[i - W], hor[i + W]); B[i] = Math.max(ver[i], ver[i - 1], ver[i + 1]); }
  const c0 = Math.cos(M.ang), s0 = Math.sin(M.ang), cx = (M.x + (c0 * 30 + s0 * 21.5) * M.ch) * k, cy = (M.y + (s0 * 30 - c0 * 21.5) * M.ch) * k; // middle of the usual place
  const shape = (a, w, h, ln = 0) => { const c = Math.cos(a), s = Math.sin(a), C = Math.cos(a - ln), Q0 = Math.sin(a - ln), off = (u, v) => Math.round(s * u * w + C * v * h) * W + Math.round(c * u * w - Q0 * v * h), T = [], U = [], V = [], N = [], Q = [-.38, -.19, 0, .19, .38]; for (let i = 0; i < 24; i++) { const u = (i + .5) / 24 - .5; T.push(off(u, -.5)); U.push(off(u, .5)); } for (let i = 0; i <= 8; i++) V.push(Q.map(q => off(i / 8 - .5, q))); for (let i = 0; i < 8; i++) for (const q of [-.3, 0, .3]) N.push(off((i + .5) / 8 - .5, q)); const O = [off(-.56, -.5), off(-.56, .5), off(.56, -.5), off(.56, .5), off(-.59, -.5), off(-.59, .5), off(.59, -.5), off(.59, .5)]; return { a, ln, w, h, T, U, V, N, O, rx: w * .62 + 4, ry: Math.abs(s) * w * .62 + h }; };
  const score = (S, x, y) => { x = Math.round(x); y = Math.round(y); if (x < S.rx || y < S.ry * .3 || x > W - S.rx || y > H - S.ry) return 0; const o = y * W + x, L = W * H, g = (F, i) => { const j = o + i; return j < 0 || j >= L ? 0 : F[j]; }; let t = 0, b = 0; for (let i = 1; i < 24; i += 4) { t += g(A, S.T[i]); b += g(A, S.U[i]); } if (t < 1.8 && b < 1.8) return 0; t = 0; b = 0; for (const i of S.T) t += g(A, i); for (const i of S.U) b += g(A, i); t /= 24; b /= 24; const hi = Math.max(t, b), lo = Math.min(t, b); if (hi < .45) return 0; let v = 0, bad = 0; for (const q of S.V) { let n = 0; for (const i of q) n += g(B, i); n /= 5; v += n; if (n < .5) bad++; } v /= 9; let m = 0; for (const i of S.N) m += g(B, i); m /= S.N.length; let e = 0; for (const i of S.O) e += g(A, i); return hi * .3 + lo * .5 + v * 1.1 - bad * .07 - m * .5 - e / 8 * .35; };
  const list = [], shapes = []; for (const w of bent ? [207, 223, 240, 259, 279, 300, 322] : [178, 192, 207, 223, 240, 259, 279]) if (!bent) for (let d = -24; d <= 14; d += 2) shapes.push(shape(M.ang + d * Math.PI / 180, w, w / 7.2)); else for (const d of [-34, -31, -28, -25, -22, -19, -16, -13, -10, 10, 13, 16, 19]) for (const f of [.55, 1]) shapes.push(shape(M.ang + d * Math.PI / 180, w, w / 6.6, d * Math.PI / 180 * f));
  for (let x = cx - 180; x <= cx + 200; x += 3) for (let y = cy - (bent ? 260 : 190); y <= cy + (bent ? 130 : 80); y += 2) { let b = null; for (const S of shapes) { const v = score(S, x, y); if (v > .55 && (!b || v > b.v)) b = { v, x, y, a: S.a, ln: S.ln, w: S.w, h: S.h }; } if (b) list.push(b); }
  list.sort((p, q) => q.v - p.v); const top = []; for (const c of list) { if (top.length >= 5) break; if (!top.some(t => Math.abs(t.x - c.x) < 14 && Math.abs(t.y - c.y) < 9)) top.push(c); }
  let best = null; for (const t of top) { let b = t; for (const f of [2, 1]) for (let n = 0; n < 2; n++) { const o = b; for (const da of [-f * .008, 0, f * .008]) for (const dw of [-f * 3, 0, f * 3]) for (const dh of [-f, 0, f]) { const S = shape(o.a + da, o.w + dw, o.h + dh, o.ln); for (const dx of [-f, 0, f]) for (const dy of [-f, 0, f]) { const v = score(S, o.x + dx, o.y + dy); if (v > b.v) b = { x: o.x + dx, y: o.y + dy, a: S.a, ln: S.ln, w: S.w, h: S.h, v }; } } }
    const { x, y, a, ln, w, h, v } = b, c = Math.cos(a), s = Math.sin(a), C = Math.cos(a - ln), S = Math.sin(a - ln), place = n => ({ x: (x + c * w * n / 8 - c * w / 2 + S * h / 2) / k, y: (y + s * w * n / 8 - s * w / 2 - C * h / 2) / k, w: w / k, h: h / k, ang: a, lean: ln, v, framed: v > 1.1 }); let box = place(0), r = readBox(I, box, 'date', head, today); if (r.p < .9) for (const n of [-1, 1, -2, 2]) { const q = place(n), t = readBox(I, q, 'date', head, today); if (t.value && t.p > r.p + .15) { r = t; box = q; } if (r.p > .9) break; } // the caption beside the squares can look like one more square
    const z = (r.value ? r.p * .5 : 0) + v; if (!best || z > best.z) best = { ...box, z, read: r, maps: { A, B, W, H, k } }; if (r.value && r.p > .9 && v > 1) break; }
  return best;
}

// the amount box stands under the date squares; its printed frame is used when there is one
export function findAmount(I, M, D, head, today) {
  const { A, B, W, H, k } = D.maps, w0 = D.w * k, h0 = D.h * k, ln = D.lean || 0, a0 = ln ? M.ang + (D.ang - M.ang) * .8 : (D.ang + M.ang) / 2, c = Math.cos(D.ang), s = Math.sin(D.ang), dC = Math.cos(D.ang - ln), dS = Math.sin(D.ang - ln), g = (F, x, y) => { x = Math.round(x); y = Math.round(y); return x < 0 || y < 0 || x >= W || y >= H ? 0 : F[y * W + x]; };
  const box = (u, v, w, h, a) => { const x = D.x * k + c * u * w0 - dS * v * h0, y = D.y * k + s * u * w0 + dC * v * h0; return { x, y, w: w * w0, h: h * h0, ang: a }; }, sc = (b, A = D.maps.A, B = D.maps.B) => { const C = Math.cos(b.ang), S = Math.sin(b.ang), P = (F, u, v) => g(F, b.x + C * u * b.w - S * v * b.h, b.y + S * u * b.w + C * v * b.h); const q = [0, 0, 0, 0]; for (let i = 0; i < 20; i++) { const f = (i + .5) / 20; q[0] += P(A, f, 0); q[1] += P(A, f, 1); if (i % 2) { q[2] += P(B, 0, f) * 2; q[3] += P(B, 1, f) * 2; } } return (q[0] + q[1] + q[2] + q[3]) / 80 + Math.min(q[2], q[3]) / 20 + Math.min(q[0], q[1]) / 40; };
  // first a rough look with thickened lines, so nothing falls between two steps; then the best few places are fitted exactly
  const fat = (F, dx, dy) => { const o = new Float32Array(W * H); for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) { let m = 0; for (let i = -2; i <= 2; i++) { const v = F[(y + i * dy) * W + x + i * dx]; if (v > m) m = v; } o[y * W + x] = m; } return o; }, FA = fat(A, 0, 1), FB = fat(B, 1, 0), list = [];
  for (let da = -6; da <= 6; da += 2) for (let w = .94; w < 1.24; w += .05) for (let h = 1.2; h < 2.25; h += .13) for (let u = -.2; u <= .12; u += .02) for (let v = 2.4; v <= 5.2; v += .13) { const b = box(u, v, w, h, a0 + da * Math.PI / 180), z = sc(b, FA, FB); if (z > 1.5) list.push({ ...b, z }); }
  list.sort((p, q) => q.z - p.z); const top = []; for (const b of list) { if (top.length >= 10) break; if (!top.some(t => Math.abs(t.x - b.x) + Math.abs(t.y - b.y) + Math.abs(t.w - b.w) * .5 + Math.abs(t.h - b.h) < 9)) top.push(b); }
  let best = null; for (let b of top) { b = { ...b, z: sc(b) }; for (const f of [3, 2, 1, 1]) { let c = b; for (const da of [-.008 * f, 0, .008 * f]) for (const dy of [-f, 0, f]) for (const dh of [-f, 0, f]) for (const dx of [-f, 0, f]) for (const dw of [-f, 0, f]) { const q = { x: b.x + dx, y: b.y + dy, w: b.w + dw, h: b.h + dh, ang: b.ang + da }, z = sc(q); if (z > c.z) c = { ...q, z }; } b = c; } if (!best || b.z > best.z) best = b; if (best.z > 2.3) break; }
  const ok = best && best.z > (ln ? 1.9 : 1.5); if (ok) { for (const f of [2, 1]) for (const dx of [-f, 0, f]) for (const dy of [-f, 0, f]) for (const dw of [-f, 0, f]) for (const dh of [-f, 0, f]) { const b = { ...best, x: best.x + dx, y: best.y + dy, w: best.w + dw, h: best.h + dh }, z = sc(b); if (z > best.z) best = { ...b, z }; } }
  const b = ok ? best : box(-.091, 3.75, 1.035, 1.9, a0), r = { x: b.x / k, y: b.y / k, w: b.w / k, h: b.h / k, ang: b.ang, lean: ok ? 0 : ln * .8 }; return { ...r, z: best?.z || 0, read: readBox(I, r, 'amount', head, today, !ok) };
}

// ---------- the whole cheque ----------
export function onFlat(F, o) { // the bank line found in the photo, expressed on the flat picture
  if (!F?.at) return null; const [a, b] = F.at.map(p => o.to(...p)), ch = Math.hypot(b[0] - a[0], b[1] - a[1]); return { number: F.number, bank: F.bank, branch: F.branch, account: F.account, text: F.text, p: F.p, pb: F.pb, good: F.good, ang: Math.atan2(b[1] - a[1], b[0] - a[0]), ch, x: a[0], y: a[1] };
}
export function readCheque(rgba, w, h, brain, today, flat, seen) { // brain {layouts, head}
  const I = toInk(rgba, w, h); let M = readMicr(I); if (seen) { if (!M?.bank || M.bank !== seen.bank) M = seen; else { const same = M.number === seen.number, best = seen.p >= M.p ? seen : M; M = { ...M, number: best.number || M.number, branch: best.branch, account: best.account, p: same ? Math.max(M.p, seen.p) : Math.min(.9, best.p) }; } }
  const lay = M?.bank && (brain?.layouts?.[M.bank] || LAYOUTS[M.bank]), near = M?.bank && COMMON, g = near ? { date: toWorld(M, near.date), amount: toWorld(M, near.amount) } : guess(w, h, flat), head = brain?.head?.v === VERSION ? brain.head : null;
  const res = { I, micr: M, known: !!lay, box: { date: lay?.date ? toWorld(M, lay.date) : g.date, amount: lay?.amount ? toWorld(M, lay.amount) : g.amount } };
  for (const k of ['date', 'amount']) res[k] = readBox(I, res.box[k], k, head, today);
  if (!lay || res.date.p < .5 || res.amount.p < .5) { const f = findBoxes(I, M?.ang || 0, head, today, M?.bank ? M : null, lay || COMMON); for (const k of ['date', 'amount']) if (f[k] && (!lay || f[k].v.p > res[k].p + .15)) { res[k] = f[k].v; res.moved = !!lay; } }
  if (flat && M?.bank && !(res.date.p > .9 && res.amount.p > .85 && lay && res.amount.box?.framed)) { let D = findDate(I, M, head, today); if (seen && seen !== M && !(D?.read.p > .9 && D.v > 1.4)) { const E = findDate(I, seen, head, today); if (E && (!D || E.z > D.z)) D = E; } // the second measuring stick sometimes fits better
    if (!D || D.v < 1.2 || (D.read.p < .3 && D.v < 1.5)) for (const m of [M, { ...M, ang: 0, ch: w / ((SIZE.r - SIZE.l) * (1 + PAD.l + PAD.r)) }]) { // measured on this cheque, and as it should be on a flat one
      const E = findDate(I, m, head, today, true); if (E && (E.v > 1.05 || (E.v > .6 && E.read.p > .6)) && (!D || E.z > D.z + .1)) D = { ...E, stick: m }; if (D?.stick && D.read.p > .85) break; } // a bent cheque
    if (D && (D.v > 1.1 || D.read.p > .5)) { // the date squares were found: trust them more than the usual places
    if (D.read.value && (D.read.p > res.date.p || !lay)) res.date = D.read; else if (!(res.date.p > .5)) res.date = D.read; const Q = findAmount(I, D.stick || M, D, head, today); const real = q => !!q.box?.framed; if (!lay || D.stick || (real(Q.read) && !real(res.amount) && Q.read.value) || (Q.read.p > res.amount.p + .05 && real(Q.read) >= real(res.amount))) res.amount = Q.read; if (!res.amount.box) res.amount.box = Q; res.found = true; if (Math.abs(D.ang - M.ang) < .06 && !D.stick) res.moved = true; } }
  for (const k of ['date', 'amount']) if (res[k].box) res.box[k] = res[k].box;
  if (flat && !res.found && Math.abs(M?.ang || 0) > .1) { const z = guess(w, h, true); for (const k of ['date', 'amount']) if (res[k].p < .5) res.box[k] = z[k]; } return res;
}

// one job for the scan screen: find the cheques in a photo, or read one of them
export function scanJob(j) {
  if (j.op === 'find') return locate(j.data, j.w, j.h, j.max || 3, !!j.quick);
  const side = (q, a, b) => Math.hypot((q[a][0] - q[b][0]) * j.w, (q[a][1] - q[b][1]) * j.h), one = (q, F) => { const o = flatten(j.data, j.w, j.h, q), M = onFlat(F, o), res = readCheque(o.data, o.w, o.h, j.brain, j.today, true, M); if (res.micr) delete res.micr.path; delete res.box.date?.maps; return { flat: { data: o.data, w: o.w, h: o.h }, res }; };
  if (j.op === 'again') { // another camera picture of the same cheque: only the odds are needed
    const F = locate(j.data, j.w, j.h, 1, false)[0]; if (!F || F.number !== j.number) return null; const { res } = one(F.q, F), slim = x => x && { value: x.value, p: x.p, odds: x.odds, cap: x.cap, strip: x.strip, raw: x.raw }; return { date: slim(res.date), amount: slim(res.amount), p: res.micr?.number === j.number ? res.micr.p : 0 };
  }
  if (j.op === 'known') return knownAs(j.res, j.cands, j.head?.v === VERSION ? j.head : null);
  let q = j.q; if (j.found) return one(q, j.found); if (side(q, 0, 1) < side(q, 1, 2)) q = [...q.slice(1), q[0]]; // corners placed by hand: the cheque may stand on its side or upside down
  const a = one(q); if (a.res.micr?.bank) return a; const b = one([q[2], q[3], q[0], q[1]]); return b.res.micr?.bank ? b : a;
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
