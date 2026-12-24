/* DARTSMIND-Pro – Kamera-Erkennung.
   Läuft komplett im Browser, kein Bild verlässt das Gerät.
   1. autoCalibrate(): findet das Board über Rot/Grün-Ringe und passt Homographie + Linsenverzerrung an die Drähte an.
   2. Detector: vergleicht ruhige Bilder mit dem letzten Zustand, isoliert den neuen Pfeil und sucht dessen Spitze. */
(function (root) {
'use strict';
const ORDER = [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
const R = { bull: 6.35, outer: 15.9, t0: 99, t1: 107, d0: 162, d1: 170, board: 225 };
const EVW = 3, RG = 2.6, RR = 2.5, VL = .7, SHA = 3, SHB = .035, SHC = .45;
const U = 170, SEG = Math.PI / 10;

function scoreAt(x, y) {                      // mm, y zeigt nach unten
  const r = Math.hypot(x, y);
  if (r <= R.bull) return { n: 25, m: 2 };
  if (r <= R.outer) return { n: 25, m: 1 };
  if (r > R.d1) return { n: 0, m: 0 };
  let a = Math.atan2(x, -y); if (a < 0) a += 2 * Math.PI;
  const n = ORDER[Math.floor((a + SEG / 2) / SEG) % 20];
  return { n, m: r >= R.d0 ? 2 : r >= R.t0 && r <= R.t1 ? 3 : 1 };
}
const polar = (r, a) => [r * Math.sin(a), -r * Math.cos(a)];

/* ---------- lineare Algebra ---------- */
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j;
    if (Math.abs(M[p][i]) < 1e-14) return null;
    [M[i], M[p]] = [M[p], M[i]];
    for (let j = i + 1; j < n; j++) { const f = M[j][i] / M[i][i]; if (f) for (let k = i; k <= n; k++) M[j][k] -= f * M[i][k]; }
  }
  const x = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let k = i + 1; k < n; k++) s -= M[i][k] * x[k]; x[i] = s / M[i][i]; }
  return x;
}
const mul = (a, b) => { const o = Array(9).fill(0); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i*3+j] += a[i*3+k] * b[k*3+j]; return o; };
function inv3(m) {
  const [a,b,c,d,e,f,g,h,i] = m, A = e*i-f*h, B = f*g-d*i, C = d*h-e*g, D = a*A+b*B+c*C;
  return [A,c*h-b*i,b*f-c*e,B,a*i-c*g,c*d-a*f,C,b*g-a*h,a*e-b*d].map(v => v / D);
}

/* ---------- Kameramodell: Board (mm) -> Pixel ---------- */
class Cam {
  constructor(h, k, cx, cy, S) { this.h = h.map(v => v / h[8]); this.k = k || 0; this.cx = cx; this.cy = cy; this.S = S; this.hi = inv3(this.h); }
  P(X, Y) {
    const h = this.h, x = X / U, y = Y / U, w = h[6]*x + h[7]*y + h[8];
    return this._d((h[0]*x + h[1]*y + h[2]) / w, (h[3]*x + h[4]*y + h[5]) / w);
  }
  _d(u, v) { const q = 1 + this.k * (u*u + v*v); return [this.cx + this.S*u*q, this.cy + this.S*v*q]; }
  B(px, py) {
    const a = (px - this.cx) / this.S, b = (py - this.cy) / this.S; let u = a, v = b;
    for (let i = 0; i < 6; i++) { const q = 1 + this.k * (u*u + v*v); u = a / q; v = b / q; }
    const h = this.hi, w = h[6]*u + h[7]*v + h[8];
    return [U * (h[0]*u + h[1]*v + h[2]) / w, U * (h[3]*u + h[4]*v + h[5]) / w];
  }
  crop(ox, oy, s) { return new Cam(this.h, this.k, (this.cx + .5 - ox) * s - .5, (this.cy + .5 - oy) * s - .5, this.S * s); }
  shift(dx, dy) { return new Cam(mul([1,0,dx/this.S,0,1,dy/this.S,0,0,1], this.h), this.k, this.cx, this.cy, this.S); }
  rotate(steps) { const a = steps * SEG, c = Math.cos(a), s = Math.sin(a); return new Cam(mul(this.h, [c,-s,0,s,c,0,0,0,1]), this.k, this.cx, this.cy, this.S); }
  get pose() {
    if (this._p) return this._p;
    const h = this.h, a = [h[0]*h[1]+h[3]*h[4], h[0]*h[0]+h[3]*h[3]-h[1]*h[1]-h[4]*h[4]], b = [-h[6]*h[7], h[7]*h[7]-h[6]*h[6]];
    const w0 = 1 / (1.6 * 1.6), n = (h[0]**2 + h[3]**2 + h[1]**2 + h[4]**2) / 2, l = 0.02 * n * n;
    let w = (a[0]*b[0] + a[1]*b[1] + l*w0) / (a[0]*a[0] + a[1]*a[1] + l);
    w = Math.min(1 / 0.81, Math.max(1 / 25, w)); const f = 1 / Math.sqrt(w);
    let r1 = [h[0]/f, h[3]/f, h[6]], r2 = [h[1]/f, h[4]/f, h[7]], t = [h[2]/f, h[5]/f, h[8]];
    const L = 2 / (Math.hypot(...r1) + Math.hypot(...r2)); r1 = r1.map(v => v*L); r2 = r2.map(v => v*L); t = t.map(v => v*L);
    let c = [r1[1]*r2[2]-r1[2]*r2[1], r1[2]*r2[0]-r1[0]*r2[2], r1[0]*r2[1]-r1[1]*r2[0]]; const q = Math.hypot(...c); c = c.map(v => -v/q);
    if (c[0]*t[0]+c[1]*t[1]+c[2]*t[2] > 0) c = c.map(v => -v);
    const d = Math.hypot(...t);
    return this._p = { f, r1, r2, t, n: c, dist: d * U, angle: Math.acos(Math.min(1, -(c[0]*t[0]+c[1]*t[1]+c[2]*t[2]) / d)) * 180 / Math.PI };
  }
  P3(X, Y, Z) {                               // Z mm vor dem Board
    const p = this.pose, x = X/U, y = Y/U, z = Z/U, v = [0,1,2].map(i => p.r1[i]*x + p.r2[i]*y + p.n[i]*z + p.t[i]);
    return this._d(p.f * v[0] / v[2], p.f * v[1] / v[2]);
  }
  get ppm() { const a = this.P(-100,0), b = this.P(100,0), c = this.P(0,-100), d = this.P(0,100); return (Math.hypot(a[0]-b[0],a[1]-b[1]) + Math.hypot(c[0]-d[0],c[1]-d[1])) / 400; }
  toJSON() { return { h: this.h, k: this.k, cx: this.cx, cy: this.cy, S: this.S }; }
  static from(o) { return new Cam(o.h, o.k, o.cx, o.cy, o.S); }
  static fromPoints(src, dst, w, h) {         // 4 Punkte: mm -> px
    const cx = w/2, cy = h/2, S = Math.max(w, h)/2, A = [], b = [];
    src.forEach(([X, Y], i) => { const x = X/U, y = Y/U, u = (dst[i][0]-cx)/S, v = (dst[i][1]-cy)/S;
      A.push([x,y,1,0,0,0,-u*x,-u*y]); b.push(u); A.push([0,0,0,x,y,1,-v*x,-v*y]); b.push(v); });
    const s = solve(A, b); return s && new Cam([...s, 1], 0, cx, cy, S);
  }
}

/* ---------- Bildzugriff ---------- */
function px(img, x, y, o) {                   // bilinear, RGB
  const w = img.width, h = img.height;
  if (x < 0 || y < 0 || x > w - 2 || y > h - 2) return false;
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = (y0*w + x0)*4, j = i + w*4, d = img.data;
  const a = (1-fx)*(1-fy), b = fx*(1-fy), c = (1-fx)*fy, e = fx*fy;
  for (let k = 0; k < 3; k++) o[k] = d[i+k]*a + d[i+4+k]*b + d[j+k]*c + d[j+4+k]*e;
  return true;
}
function shrink(img, max) {
  const f = Math.max(1, Math.ceil(Math.max(img.width, img.height) / max)), w = Math.floor(img.width/f), h = Math.floor(img.height/f);
  const o = new Uint8ClampedArray(w*h*4), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < f; j++) { let i = ((y*f+j)*img.width + x*f)*4; for (let k = 0; k < f; k++, i += 4) { r += d[i]; g += d[i+1]; b += d[i+2]; } }
    const q = (y*w+x)*4, n = f*f; o[q] = r/n; o[q+1] = g/n; o[q+2] = b/n; o[q+3] = 255;
  }
  return { data: o, width: w, height: h, f };
}

/* ---------- Übereinstimmung Board <-> Bild, -1..1 ---------- */
const TPL = [];
for (let i = 0; i < 20; i++) for (const da of [-0.27, 0, 0.27]) {
  const a = (i + da) * SEG, s = i % 2 ? -1 : 1;
  for (const r of [103, 166]) TPL.push([...polar(r, a), 0, s]);
  for (const r of [45, 75, 125, 145]) TPL.push([...polar(r, a), 1, -s]);
}
function match(cam, img, rot) {
  const c = rot ? Math.cos(rot) : 1, s = rot ? Math.sin(rot) : 0, o = [0,0,0];
  const n = [0,0], v = [0,0], vv = [0,0], e = [0,0], ev = [0,0];
  for (const [x, y, t, sg] of TPL) {
    const p = cam.P(c*x - s*y, s*x + c*y); if (!px(img, p[0], p[1], o)) continue;
    const f = t ? Math.sqrt(o[0]+o[1]+o[2]) : (o[0]-o[1]) / (o[0]+o[1]+o[2]+40);
    n[t]++; v[t] += f; vv[t] += f*f; e[t] += sg; ev[t] += sg*f;
  }
  if (n[0] < 90 || n[1] < 180) return -1;
  const q = t => { const V = vv[t]/n[t] - (v[t]/n[t])**2, E = 1 - (e[t]/n[t])**2; return (ev[t]/n[t] - v[t]*e[t]/n[t]/n[t]) / Math.sqrt(V*E + 1e-9); };
  return (q(0) + q(1)) / 2;
}

/* ---------- Feinausrichtung an den Drähten ---------- */
const FEAT = [];
for (let i = 0; i < 20; i++) {
  const s = i % 2 ? -1 : 1;
  for (const da of [-0.35, -0.12, 0.12, 0.35]) { const a = (i+da)*SEG, u = polar(1, a), t = [-u[1], u[0]];
    for (const [r, g] of [[R.t0, 1],[R.t1, -1],[R.d0, 1],[R.d1, -1]]) FEAT.push({ p: [u[0]*r, u[1]*r], n: u, t, c: 0, s: s*g }); }
  const a = (i - 0.5) * SEG, u = polar(1, a), t = [-u[1], u[0]];
  for (const r of [35, 50, 65, 80, 92, 114, 124, 134, 144, 155]) FEAT.push({ p: [u[0]*r, u[1]*r], n: t, t: u, c: 1, s: -s });
  for (const r of [103, 166]) FEAT.push({ p: [u[0]*r, u[1]*r], n: t, t: u, c: 0, s });
}
function refine(cam, img, windows) {
  const o = [0,0,0], STEP = 0.5;
  for (const W of windows || [11, 8, 6, 5, 4, 4, 3, 3]) {
    const N = Math.round(W / STEP), D = Math.round(2.2 / STEP), len = 2*(N+D)+1, line = new Float32Array(len);
    const q = [...cam.h.slice(0, 8), cam.k], rows = [];
    let gmax = [1e-6, 1e-6], obs = [];
    for (const F of FEAT) {
      const w = F.c ? Math.min(W, Math.hypot(F.p[0], F.p[1]) * 0.1) : W;
      let ok = true;
      for (let i = 0; i < len; i++) { const t = (i-N-D)*STEP, z = cam.P(F.p[0]+F.n[0]*t, F.p[1]+F.n[1]*t);
        if (!px(img, z[0], z[1], o)) { ok = false; break; } line[i] = F.c ? (o[0]+o[1]+o[2])/3 : o[0]-o[1]; }
      if (!ok) continue;
      let best = 0, bi = 0; const res = i => { let v = 0; for (let k = 1; k <= D; k++) v += line[i+k] - line[i-k]; return F.s * v / D; };
      for (let i = D; i < len - D; i++) { const t = (i-N-D)*STEP; if (Math.abs(t) > w) continue; const v = res(i) * (1 - 0.35*(t/W)**2); if (v > best) { best = v; bi = i; } }
      if (best < 6) continue;
      let sub = 0; if (bi > D && bi < len-D-1) { const a = res(bi-1), b = res(bi), c = res(bi+1), d = a-2*b+c; if (d < 0) sub = Math.max(-.5, Math.min(.5, .5*(a-c)/d)); }
      obs.push({ F, t: (bi-N-D+sub)*STEP, g: best }); gmax[F.c] = Math.max(gmax[F.c], best);
    }
    if (obs.length < 120) return null;
    const proj = (q, X, Y) => { const x = X/U, y = Y/U, w = q[6]*x+q[7]*y+1, u = (q[0]*x+q[1]*y+q[2])/w, v = (q[3]*x+q[4]*y+q[5])/w, d = 1+q[8]*(u*u+v*v); return [u*d, v*d]; };
    const A = Array.from({ length: 9 }, () => Array(9).fill(0)), b = Array(9).fill(0), med = [];
    for (const ob of obs) {
      const { F, t } = ob, X = F.p[0], Y = F.p[1], p0 = proj(q, X, Y), pt = proj(q, X+F.t[0], Y+F.t[1]), z = proj(q, X+F.n[0]*t, Y+F.n[1]*t);
      let nx = -(pt[1]-p0[1]), ny = pt[0]-p0[0]; const l = Math.hypot(nx, ny); nx /= l; ny /= l;
      ob.r = (z[0]-p0[0])*nx + (z[1]-p0[1])*ny; ob.n = [nx, ny]; ob.p0 = p0; med.push(Math.abs(ob.r));
    }
    med.sort((a, b) => a - b); const sg = Math.max(1.5 * med[med.length >> 1], 5e-4);
    for (const { F, r, n, p0, g } of obs) {
      const J = []; for (let k = 0; k < 9; k++) { const e = 1e-5, qq = q.slice(); qq[k] += e; const p = proj(qq, F.p[0], F.p[1]); J.push(((p[0]-p0[0])*n[0] + (p[1]-p0[1])*n[1]) / e); }
      const w = Math.min(1, g / (0.4*gmax[F.c])) / (1 + (r/sg)**2);
      for (let i = 0; i < 9; i++) { b[i] += w*J[i]*r; for (let j = 0; j < 9; j++) A[i][j] += w*J[i]*J[j]; }
    }
    A[8][8] += 0.02 * obs.length * 0.01; b[8] -= 0.02 * obs.length * 0.01 * q[8];
    for (let i = 0; i < 9; i++) A[i][i] += 1e-7 * obs.length;
    const dq = solve(A, b); if (!dq) return null;
    const nq = q.map((v, i) => v + dq[i]); if (Math.abs(nq[8]) > 0.5 || !nq.every(isFinite)) return null;
    cam = new Cam([...nq.slice(0, 8), 1], nq[8], cam.cx, cam.cy, cam.S);
  }
  return cam;
}

/* ---------- automatische Kalibrierung ---------- */
function components(m, w, h) {
  const lab = new Int32Array(w*h), out = [], st = new Int32Array(w*h);
  for (let s = 0; s < w*h; s++) if (m[s] && !lab[s]) {
    const id = out.length + 1; let n = 0, a = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, sx = 0, sy = 0; st[n++] = s; lab[s] = id;
    while (n) { const i = st[--n], x = i % w, y = (i / w) | 0; a++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x+dx, Y = y+dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y*w+X; if (m[j] && !lab[j]) { lab[j] = id; st[n++] = j; } } }
    out.push({ id, a, x0, x1, y0, y1, cx: sx/a, cy: sy/a });
  }
  return { lab, out };
}
function dilate(m, w, h, r) {
  const t = new Uint8Array(w*h), o = new Uint8Array(w*h);
  for (let y = 0; y < h; y++) { let c = -99; for (let x = 0; x < w; x++) { if (m[y*w+x]) c = x; if (x-c <= r) t[y*w+x] = 1; } c = 1e6; for (let x = w-1; x >= 0; x--) { if (m[y*w+x]) c = x; if (c-x <= r) t[y*w+x] = 1; } }
  for (let x = 0; x < w; x++) { let c = -99; for (let y = 0; y < h; y++) { if (t[y*w+x]) c = y; if (y-c <= r) o[y*w+x] = 1; } c = 1e6; for (let y = h-1; y >= 0; y--) { if (t[y*w+x]) c = y; if (c-y <= r) o[y*w+x] = 1; } }
  return o;
}
function erode(m, w, h, r) { const n = m.map(v => v ? 0 : 1), d = dilate(n, w, h, r); return d.map(v => v ? 0 : 1); }

function conic(pts) {                          // -> affine Abbildung Einheitskreis -> Ellipse
  let mx = 0, my = 0; for (const p of pts) { mx += p[0]; my += p[1]; } mx /= pts.length; my /= pts.length;
  let s = 0; for (const p of pts) s += Math.hypot(p[0]-mx, p[1]-my); s = s / pts.length || 1;
  const A = Array.from({ length: 5 }, () => Array(5).fill(0)), b = Array(5).fill(0);
  for (const p of pts) { const x = (p[0]-mx)/s, y = (p[1]-my)/s, v = [x*x, x*y, y*y, x, y]; for (let i = 0; i < 5; i++) { b[i] += v[i]; for (let j = 0; j < 5; j++) A[i][j] += v[i]*v[j]; } }
  const q = solve(A, b); if (!q) return null; const [a, B, c, d, e] = q, D = 4*a*c - B*B; if (D <= 0) return null;
  const x0 = (B*e - 2*c*d)/D, y0 = (B*d - 2*a*e)/D, F = 1 + a*x0*x0 + B*x0*y0 + c*y0*y0, th = .5*Math.atan2(B, a-c), C = Math.cos(th), S = Math.sin(th);
  const l1 = (a*C*C + B*C*S + c*S*S)/F, l2 = (a*S*S - B*C*S + c*C*C)/F; if (l1 <= 0 || l2 <= 0) return null;
  const r1 = s/Math.sqrt(l1), r2 = s/Math.sqrt(l2), cx = mx + s*x0, cy = my + s*y0;
  const res = p => { const x = p[0]-cx, y = p[1]-cy; return Math.abs(Math.hypot((x*C+y*S)/r1, (y*C-x*S)/r2) - 1); };
  return { cx, cy, r1, r2, th, res };
}
function ransac(pts, rnd) {
  let best = null, bn = 0;
  for (let k = 0; k < 160; k++) {
    const s = []; const n = pts.length, o = (rnd()*n) | 0; for (let i = 0; i < 5; i++) s.push(pts[(o + ((i + rnd()*.8) * n / 5 | 0)) % n]);
    const c = conic(s); if (!c || c.r2/c.r1 > 4 || c.r1/c.r2 > 4) continue;
    let q = 0; for (const p of pts) if (c.res(p) < .03) q++; if (q > bn) { bn = q; best = c; }
  }
  if (!best || bn < pts.length * .3) return null;
  for (let i = 0; i < 3; i++) { const inl = pts.filter(p => best.res(p) < .03); const c = inl.length > 8 && conic(inl); if (!c) break; best = c; }
  best.inl = bn / pts.length; return best;
}
function camFromEllipse(E, scale, bull, w, h) { // Ellipse = Kreis mit Radius scale(mm); bull = Bild des Mittelpunkts
  const cx = w/2, cy = h/2, S = Math.max(w, h)/2, C = Math.cos(E.th), N = Math.sin(E.th);
  const A = [C*E.r1/S, -N*E.r2/S, (E.cx-cx)/S, N*E.r1/S, C*E.r2/S, (E.cy-cy)/S, 0,0,1], Ai = inv3(A);
  const u = (bull[0]-cx)/S, v = (bull[1]-cy)/S, px = Ai[0]*u+Ai[1]*v+Ai[2], py = Ai[3]*u+Ai[4]*v+Ai[5], a = Math.hypot(px, py);
  if (a > .5) return null; const t = Math.atan2(py, px), c = Math.cos(t), s = Math.sin(t), g = Math.sqrt(1-a*a);
  const M = mul(mul([c,-s,0,s,c,0,0,0,1], [1,0,a,0,g,0,a,0,1]), [c,s,0,-s,c,0,0,0,1]), f = U/scale;
  const H = mul(mul(A, M), [f,0,0,0,f,0,0,0,1]); return Math.abs(H[8]) < 1e-9 ? null : new Cam(H, 0, cx, cy, S);
}
function upright(cam, img) {                   // beste Drehung, bei der die 20 möglichst oben liegt
  const c = cam.P(0, 0), t = []; let best = [-1, 0];
  for (let a = 0; a < 360; a += 2) { const r = a*Math.PI/180, p = cam.P(...polar(166, r)); t.push([Math.atan2(p[0]-c[0], -(p[1]-c[1])), r]); }
  t.sort((a, b) => Math.abs(a[0]) - Math.abs(b[0])); const up = t[0][1];
  for (let d = -18; d < 18; d += 1) { const r = up + d*Math.PI/180, m = match(cam, img, r); if (m > best[0]) best = [m, r]; }
  const k = best[1], C = Math.cos(k), N = Math.sin(k);
  return { m: best[0], cam: new Cam(mul(cam.h, [C,-N,0,N,C,0,0,0,1]), cam.k, cam.cx, cam.cy, cam.S) };
}
function autoCalibrate(full) {
  const im = shrink(full, 480), { data: d, width: w, height: h } = im, n = w*h; let seed = 7; const rnd = () => (seed = (seed*16807) % 2147483647) / 2147483647;
  const rg = new Float32Array(n), sat = new Float32Array(n), cand = [];
  for (let i = 0; i < n; i++) { const r = d[i*4], g = d[i*4+1], b = d[i*4+2]; rg[i] = (r-g)/(r+g+b+30); sat[i] = r+g+b; }
  for (const [tr, tg] of [[.12, -.035], [.17, -.015], [.09, -.06], [.2, .01]]) {
    const raw = new Uint8Array(n); for (let i = 0; i < n; i++) raw[i] = sat[i] > 45 && (rg[i] > tr || rg[i] < tg) ? 1 : 0;
    for (const cl of [1, 3]) {
      const m = erode(dilate(raw, w, h, cl), w, h, cl), { lab, out } = components(m, w, h);
      const big = out.filter(c => Math.max(c.x1-c.x0, c.y1-c.y0) > Math.max(w, h)*.09).sort((a, b) => (b.x1-b.x0)*(b.y1-b.y0) - (a.x1-a.x0)*(a.y1-a.y0)).slice(0, 7);
      for (const c of big) for (const own of [true, false]) {
        const ox = (c.x0+c.x1)/2, oy = (c.y0+c.y1)/2, mr = Math.hypot(c.x1-c.x0, c.y1-c.y0)*.6, far = [];
        for (let k = 0; k < 144; k++) { const a = k*Math.PI/72, dx = Math.cos(a), dy = Math.sin(a); let hit = 0;
          for (let r = 2; r < mr; r += .7) { const x = Math.round(ox+dx*r), y = Math.round(oy+dy*r); if (x < 0 || y < 0 || x >= w || y >= h) break; const j = y*w+x; if (own ? lab[j] === c.id : m[j]) hit = r; }
          if (hit) far.push([ox+dx*hit, oy+dy*hit]); }
        if (far.length < 50) continue; const E = ransac(far, rnd); if (!E || Math.min(E.r1, E.r2) < 14) continue;
        for (const rad of [170, 107]) {
          const bulls = [[E.cx, E.cy]], lim = Math.min(E.r1, E.r2) * 170/rad * .3;
          for (const q of out) if (q.a > 2 && Math.max(q.x1-q.x0, q.y1-q.y0) < lim*1.2 && Math.hypot(q.cx-E.cx, q.cy-E.cy) < lim) bulls.push([q.cx, q.cy]);
          for (const bl of bulls.slice(0, 5)) { const k = camFromEllipse(E, rad, bl, w, h); if (!k) continue; const u = upright(k, im); if (u.m > .3) cand.push(u); }
        }
      }
    }
    cand.sort((a, b) => b.m - a.m); if (cand[0] && cand[0].m > .75) break;
  }
  let best = null;
  for (const c of cand.slice(0, 5)) { const r = refine(c.cam, im); if (!r) continue; const m = match(r, im); if (!best || m > best.m) best = { m, cam: r }; }
  if (!best || best.m < .55) return null;
  const f = im.f, b = best.cam; let cam = new Cam(b.h, b.k, b.cx*f + (f-1)/2, b.cy*f + (f-1)/2, b.S*f);
  const dx = full.width/2 - cam.cx, dy = full.height/2 - cam.cy;            // Rest durch Abrunden beim Verkleinern
  if (dx || dy) { const S = Math.max(full.width, full.height)/2, s = cam.S/S; cam = new Cam(mul([s,0,-dx/S,0,s,-dy/S,0,0,1], cam.h), cam.k*s*s, full.width/2, full.height/2, S); }
  const fin = refine(cam, full, [4, 3, 3, 2.5, 2.5]) || cam, q = match(fin, full);
  return { cam: q >= best.m - .1 ? fin : cam, quality: Math.max(q, 0) };
}
function snap(cam, img) { const r = refine(cam, img, [9, 7, 5, 4, 3, 3]); if (!r) return null; const m = match(r, img); return m > .5 ? { cam: r, quality: m } : null; }

/* ---------- Ausschnitt um das Board ---------- */
function region(cam, vw, vh, size) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let a = 0; a < 36; a++) for (const z of [0, 130]) { const [X, Y] = polar(z ? 175 : 215, a*Math.PI/18), p = z ? cam.P3(X, Y, z) : cam.P(X, Y); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(vw, Math.ceil(x1)); y1 = Math.min(vh, Math.ceil(y1));
  const w = x1-x0, h = y1-y0, s = Math.min(1, size / Math.max(w, h)); return { x: x0, y: y0, w, h, s, W: Math.round(w*s), H: Math.round(h*s) };
}

/* ---------- Pfeil-Erkennung ---------- */
class Detector {
  /* cam: Kalibrierung in Ausschnitt-Pixeln. Rückrufe: onDart({x,y,n,m,tip,tail,conf}), onTakeout(), onState(text), onCam(cam) */
  constructor(cam, W, H, cb) { Object.assign(this, { cam, W, H, cb: cb || {}, darts: [], ref: null, empty: null, still: 0, acc: null, na: 0, hand: false, state: '', noise: 2.5, prev: null, idle: 0, fails: 0 }); this.max = 3; }
  _st(s) { if (s !== this.state) { this.state = s; this.cb.onState && this.cb.onState(s); } }
  reset() { this.ref = this.empty = null; this.darts = []; this.hand = this.pull = false; this.still = this.na = this.fails = this.nb = 0; }

  push(img) {
    const { W, H } = this, B = 8, bw = (W/B)|0, bh = (H/B)|0, d = img.data, g = new Float32Array(bw*bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { let s = 0; for (let j = 1; j < B; j += 3) { let i = ((y*B+j)*W + x*B + 1)*4; for (let k = 0; k < 3; k++, i += 12) s += d[i] + 2*d[i+1] + d[i+2]; } g[y*bw+x] = s/36; }
    const p = this.prev; this.prev = g; if (!p) { this._st('start'); return; }
    let mg = 0, mp = 0; for (let i = 0; i < g.length; i++) { mg += g[i]; mp += p[i]; } const q = mg/(mp||1), df = new Float32Array(g.length);
    for (let i = 0; i < g.length; i++) df[i] = Math.abs(g[i] - q*p[i]);
    const med = df.slice().sort()[df.length >> 1], th = Math.max(5, 7*med); let mv = 0;
    for (let y = 1; y < bh-1; y++) for (let x = 1; x < bw-1; x++) { const i = y*bw+x; if (df[i] > th + .12*(Math.abs(p[i+1]-p[i-1]) + Math.abs(p[i+bw]-p[i-bw]))) mv++; }
    this.motion = mv / df.length;
    if (mv > Math.max(2, df.length*.0012)) { this.still = 0; this.na = 0; this.calm = 0; if (this.motion > .12) this.hand = true; this._st(this.motion > .12 ? 'busy' : 'moving'); return; }
    this.still++; if (this.still < 2) return;
    if (this.calm && this.calm < 48 && this._same(g, bw)) { this.calm++; return; } this.calm = 0;
    const N = W*H*3; if (!this.acc || !this.na) { this.acc = new Float32Array(N); this.na = 0; }
    const a = this.acc; for (let i = 0, j = 0; j < N; i += 4, j += 3) { a[j] += d[i]; a[j+1] += d[i+1]; a[j+2] += d[i+2]; }
    if (++this.na < 3) return;
    for (let j = 0; j < N; j++) a[j] /= 3; this.acc = null; this.na = 0;
    this.quiet = false; this._still(a); if (!this.quiet) this.qn = 0; else if (this.qn >= 4) { this.calm = 1; this.g0 = g; }   // erst viermal mitteln (rauscharmes Vergleichsbild), dann sparen
  }
  /* Strom sparen: Hat sich seit der letzten vollen Auswertung („nichts Neues“) irgendein 8x8-Feld auch nur leicht verändert? Wenn nicht, ist die teure Auswertung unnötig.
     Zur Sicherheit läuft sie trotzdem alle paar Sekunden. */
  _same(g, bw) {
    const o = this.g0; if (!o || o.length !== g.length) return false; let a = 0, b = 0; for (let i = 0; i < g.length; i++) { a += g[i]; b += o[i]; } const q = a/(b||1); if (Math.abs(q-1) > .03) return false;
    for (let i = bw+1; i < g.length-bw-1; i++) if (Math.abs(g[i] - q*o[i]) > 3 + .1*(Math.abs(o[i+1]-o[i-1]) + Math.abs(o[i+bw]-o[i-bw]))) return false; return true;
  }
  _still(cur) {
    if (!this.ref) { this.ref = this.empty = cur; this._recal(cur); this._st('ready'); return; }
    if (this.darts.length && (this.hand || this.pull) && this._gone(cur)) { this._out(cur); return; }
    if (this.darts.length) { this.nb = this._bare(cur) ? (this.nb || 0) + 1 : 0; if (this.nb >= 3) { this._out(cur); return; } }
    let r = this._diff(cur, this.ref);
    if (r.area > 60) { const s = this._shift(cur, this.ref); if (s) { this._move(s[0], s[1], cur); r = this._diff(cur, this.ref); } }
    const mm2 = this.cam.ppm**2;
    if (r.area > 16000*mm2) { this.hand = true; this._st('busy'); if (++this.fails > 14) { if (!this.darts.length) this._rebase(cur); else if (match(this.cam, this._img(cur)) > .5) { this.ref = cur; this.fails = 0; } } return; }
    if (r.area < 60*mm2) { this.fails = 0; this.quiet = true; this._blend(cur); this._st(this.darts.length >= this.max ? 'full' : 'ready'); return; }
    /* Wird gerade gezogen? Dann sieht die geänderte Stelle wieder aus wie das leere Board. */
    if (this.darts.length) {
      let back = 0, n = 0; const e = this._diff(cur, this.empty).D; for (let i = 0; i < r.mask.length; i++) if (r.mask[i]) { n++; if (e[i] < r.T) back++; }
      if (back > n*.7) { this.pull = true; if (this._gone(cur)) this._out(cur); else { this.ref = cur; this._st('pull'); } return; }
      const ch = []; for (let i = 0; i < r.mask.length; i++) if (r.mask[i]) ch.push(i);
      if (!this.pull && this._removed(ch, cur, this.ref)) this.pull = true;
      if (this.pull) {
        if (this._gone(cur)) { this._out(cur); return; }
        /* Steckt schon wieder ein neuer Pfeil? Dann wurde inzwischen gezogen, auch wenn noch einer als steckend gilt. */
        const nw = this._find(r, 1).filter(t => t.conf > .5 && !this._removed(t.pix, cur, this.ref) && this.darts.every(o => Math.hypot(o.x-t.x, o.y-t.y) > 25));
        if (!nw.length) { this.ref = cur; this._st('pull'); return; }
        this._out(this.ref); r = this._diff(cur, this.ref);
      } else if (this.darts.length >= this.max) { this._st('full'); return; }
    }
    let f = this._find(r, this.max - this.darts.length); const nf = f.length;
    /* Beim Start steckten noch Pfeile und werden jetzt gezogen: kein Wurf, sondern das neue leere Board. */
    f = f.filter(t => !this._removed(t.pix, cur, this.ref)); if (nf && !f.length) { if (this.darts.length) { this.ref = cur; this.fails = 0; } else this._rebase(cur); this._st('ready'); return; }
    const od = this._odd(cur, f.map(t => t.pix)); f.forEach((t, i) => t.odd = od[i]);
    if (!f.length) { if (++this.fails > 6) { this.fails = 0; if (!this.darts.length) this._rebase(cur); else this.ref = cur; } this._st('unsure'); return; }
    this.fails = 0; this.hand = false; this.ref = cur;
    for (const t of f) { if (t.L && t.conf > .55) { this.lens = (this.lens || []).concat(t.L).slice(-15); if (this.lens.length > 3) this.len = this.lens.slice().sort((a, b) => a-b)[this.lens.length >> 1]; } this.darts.push(t); this.cb.onDart && this.cb.onDart(t); }
    this._st(this.darts.length >= this.max ? 'full' : 'ready');
  }
  _rebase(cur) { this.ref = this.empty = cur; this.hand = false; this.fails = 0; this._recal(cur); }
  _out(cur) { this.darts = []; this.nb = 0; this.pull = this.hand = false; this.ref = this.empty = cur; this.fails = 0; this._recal(cur); this._st('ready'); this.cb.onTakeout && this.cb.onTakeout(); }
  _blend(cur) { const t = Date.now(); this.qn = (this.qn || 0) + 1; if (this.qn > 4 && ++this.idle % 4 && t - (this.tb || 0) < 2400) return; this.tb = t; const r = this.ref, same = this.ref === this.empty, o = new Float32Array(r.length); for (let i = 0; i < r.length; i++) o[i] = r[i]*.7 + cur[i]*.3; this.ref = o; if (same) this.empty = o; if (this.qn >= 4) this.hand = false; }
  _recal(cur) {                                 // leeres Board: Ausrichtung nachziehen (Handy verrutscht?)
    const im = this._img(cur), a = match(this.cam, im), c = refine(this.cam, im, a > .6 ? [4, 3, 3, 2.5] : [11, 8, 6, 4, 3, 3]); const b = c ? match(c, im) : -1;
    if (b > .5 && b >= a - .02) { this.cam = c; this.quality = b; this.cb.onCam && this.cb.onCam(c); } else this.quality = a;
    if (Math.max(a, b) < .45) this.cb.onLost && this.cb.onLost();
  }
  _img(a) { const o = new Uint8ClampedArray(this.W*this.H*4); for (let i = 0, j = 0; i < o.length; i += 4, j += 3) { o[i] = a[j]; o[i+1] = a[j+1]; o[i+2] = a[j+2]; o[i+3] = 255; } return { data: o, width: this.W, height: this.H }; }

  /* lokale Helligkeitsanpassung + Differenz, tolerant gegen 1 px Zittern */
  _gain(cur, ref) {
    const { W, H } = this, B = 32, bw = Math.ceil(W/B), bh = Math.ceil(H/B), S = Array.from({ length: bw*bh }, () => []);
    for (let y = 2; y < H; y += 4) for (let x = 2; x < W; x += 4) { const i = (y*W+x)*3, r = ref[i]+ref[i+1]+ref[i+2]; if (r > 75) S[((y/B)|0)*bw + ((x/B)|0)].push((cur[i]+cur[i+1]+cur[i+2]) / r); }
    const all = [].concat(...S).sort((a, b) => a-b), gm = all.length ? all[all.length >> 1] : 1, G = new Float32Array(bw*bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const v = []; for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) { const X = x+k, Y = y+j; if (X >= 0 && Y >= 0 && X < bw && Y < bh) v.push(...S[Y*bw+X]); }
      v.sort((a, b) => a-b); const m = v.length > 60 ? v[v.length >> 1] : gm; G[y*bw+x] = Math.min(gm*1.3, Math.max(gm*.75, m)); }
    return (x, y) => { const u = Math.min(bw-1.001, Math.max(0, x/B-.5)), v = Math.min(bh-1.001, Math.max(0, y/B-.5)), a = u|0, b = v|0, f = u-a, g = v-b, a1 = Math.min(bw-1, a+1), b1 = Math.min(bh-1, b+1);
      return (G[b*bw+a]*(1-f) + G[b*bw+a1]*f)*(1-g) + (G[b1*bw+a]*(1-f) + G[b1*bw+a1]*f)*g; };
  }
  _align(cur, ref) {                            // Referenz um Bruchteile eines Pixels nachführen (Zittern, Bildstabilisator)
    const { W, H } = this; let ox = 0, oy = 0, src = ref;
    for (let it = 0; it < 2; it++) {
      let a = 0, b = 0, c = 0, p = 0, q = 0; for (let y = 3; y < H-3; y += 2) for (let x = 3; x < W-3; x += 2) { const i = (y*W+x)*3+1, gx = (src[i+3]-src[i-3])/2, gy = (src[i+W*3]-src[i-W*3])/2; if (gx*gx+gy*gy < 60) continue; const e = cur[i]-src[i]; if (Math.abs(e) > 40) continue; const w = 1/(1+(e/12)**2); a += w*gx*gx; b += w*gx*gy; c += w*gy*gy; p += w*gx*e; q += w*gy*e; }
      const d = a*c-b*b; if (d < 1e3) return ref; const dx = -(c*p-b*q)/d, dy = -(a*q-b*p)/d; if (Math.hypot(dx, dy) > 1.5) return ref; ox += dx; oy += dy; if (Math.hypot(ox, oy) < .015) return ref;
      const o = new Float32Array(ref.length), fx = Math.floor(-ox), fy = Math.floor(-oy), u = -ox-fx, v = -oy-fy, k0 = (1-u)*(1-v), k1 = u*(1-v), k2 = (1-u)*v, k3 = u*v;   // Inhalt um (ox,oy) verschieben
      for (let y = 0; y < H; y++) { const y0 = Math.min(H-1, Math.max(0, y+fy)), y1 = Math.min(H-1, y0+1); for (let x = 0; x < W; x++) { const x0 = Math.min(W-1, Math.max(0, x+fx)), x1 = Math.min(W-1, x0+1), A = (y0*W+x0)*3, B = (y0*W+x1)*3, C = (y1*W+x0)*3, D = (y1*W+x1)*3, j = (y*W+x)*3; for (let k = 0; k < 3; k++) o[j+k] = ref[A+k]*k0+ref[B+k]*k1+ref[C+k]*k2+ref[D+k]*k3; } }
      src = o;
    }
    return src;
  }
  _diff(cur, ref) {
    ref = this._align(cur, ref);
    const { W, H } = this, G = this._gain(cur, ref), D = new Float32Array(W*H), O = [0,-1,1,-W,W,-W-1,-W+1,W-1,W+1].map(v => v*3), hist = new Uint32Array(256);
    for (let y = 1; y < H-1; y++) { let g = 1; for (let x = 1; x < W-1; x++) {
      if ((x & 7) === 1) g = G(x+3, y); const i = (y*W+x)*3, r = cur[i], gg = cur[i+1], b = cur[i+2]; let m = 1e9;
      for (let k = 0; k < 9; k++) { const j = i+O[k], a = Math.abs(r-g*ref[j]), c = Math.abs(gg-g*ref[j+1]), e = Math.abs(b-g*ref[j+2]), v = Math.max(a, c, e)*.6 + (a+c+e)*.1333; if (v < m) { m = v; if (m < 2) break; } }
      { const R3 = W*3, e = Math.abs(ref[i+4]-ref[i-2]) + Math.abs(ref[i+R3+1]-ref[i-R3+1]); m = Math.max(0, m - .09*e); } D[y*W+x] = m; hist[m > 255 ? 255 : m|0]++; } }
    let c = 0, p95 = 0; const tot = W*H*.9; while (c < tot && p95 < 255) c += hist[p95++];
    const T = Math.min(26, Math.max(11, 2.2*p95)), mask = new Uint8Array(W*H); let area = 0;
    for (let y = 1; y < H-1; y++) for (let x = 1; x < W-1; x++) { const i = y*W+x; if (D[i] > T && (D[i-1] > T) + (D[i+1] > T) + (D[i-W] > T) + (D[i+W] > T) > 1) { mask[i] = 1; area++; } }
    return { D, T, mask, area, G, cur, ref };
  }
  _shift(cur, ref) {                            // Kamera verrutscht?
    const { W, H } = this, P = [], M = 12; let sx = 5;
    for (let y = M; y < H-M; y += 3) for (let x = M + (y*7)%5; x < W-M; x += 5) { const i = (y*W+x)*3+1; if (Math.abs(ref[i+3]-ref[i-3]) + Math.abs(ref[i+W*3]-ref[i-W*3]) > 40) P.push(i); }
    if (P.length < 200) return null; const st = Math.max(1, (P.length/1800)|0);
    const c = (dx, dy) => { const v = []; for (let k = 0; k < P.length; k += st) v.push(Math.min(60, Math.abs(cur[P[k]+(dy*W+dx)*3] - ref[P[k]]))); let s = 0; for (const q of v) s += q; return s/v.length; };
    const z = c(0,0); let b = [z,0,0]; for (let y = -10; y <= 10; y += 2) for (let x = -10; x <= 10; x += 2) { const v = c(x,y); if (v < b[0]) b = [v,x,y]; }
    const [,bx,by] = b; for (let y = by-1; y <= by+1; y++) for (let x = bx-1; x <= bx+1; x++) { const v = c(x,y); if (v < b[0]) b = [v,x,y]; }
    return Math.hypot(b[1], b[2]) >= 1.4 && b[0] < z*.75 ? [b[1], b[2]] : null;
  }
  _move(dx, dy, cur) {
    const { W, H } = this, mv = a => { const o = new Float32Array(a.length); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = Math.min(W-1, Math.max(0, x-dx)), Y = Math.min(H-1, Math.max(0, y-dy)), i = (y*W+x)*3, j = (Y*W+X)*3; o[i] = a[j]; o[i+1] = a[j+1]; o[i+2] = a[j+2]; } return o; };
    const same = this.ref === this.empty; this.ref = mv(this.ref); this.empty = same ? this.ref : mv(this.empty); this.cam = this.cam.shift(dx, dy);
    for (const t of this.darts) if (t.pix) t.pix = t.pix.map(i => i + dy*W + dx).filter(i => i >= 0 && i < W*H);
    const c = refine(this.cam, this._img(cur), [4, 3, 3, 2.5]); if (c && match(c, this._img(cur)) > .5) this.cam = c; this.cb.onCam && this.cb.onCam(this.cam);
  }
  _gone(cur) {                                  // sind alle erkannten Pfeile weg?
    const { W, H } = this, e = this.empty, G = this._gain(cur, e); let gone = 0;
    for (const t of this.darts) {
      const P = t.pix || [], st = Math.max(1, (P.length/350)|0); let best = 1e9;
      const cost = (img, dx, dy, g) => { let s = 0, n = 0; for (let k = 0; k < P.length; k += st) { const i = P[k] + dy*W + dx; if (i < 0 || i >= W*H) continue; for (let c = 0; c < 3; c++) s += Math.min(70, Math.abs(cur[i*3+c] - g*img[P[k]*3+c])); n += 3; } return n ? s/n : 0; };
      const p0 = P[0]|0, g = G(p0%W, (p0/W)|0);
      for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) best = Math.min(best, cost(e, x, y, g));
      const was = P.length ? t.contrast : 30; if (best < was*.42) gone++;
    }
    return gone === this.darts.length;
  }

  /* Wie fremd sieht eine Stelle aus, verglichen mit den üblichen Farben des Feldes darunter? 0 = blankes Board, null = liegt neben dem Board. */
  _odd(img, lists) {
    const { W, H, cam } = this, cls = i => { const b = cam.B(i % W, (i/W)|0), r = Math.hypot(b[0], b[1]); if (r > 168 || r < 17) return -1; const k = ((Math.atan2(b[0], -b[1])/SEG + 20.5)|0) % 20, ring = r > 100 && r < 106 || r > 163, wire = r > 97 && r < 109 || r > 160; return wire && !ring ? -1 : (ring ? 2 : 0) + (k & 1); };
    const smp = [[], [], [], []]; for (let y = 3; y < H; y += 7) for (let x = 3; x < W; x += 7) { const i = y*W+x, c = cls(i); if (c >= 0) smp[c].push(i); }
    const med = smp.map(q => [0, 1, 2].map(k => { const v = q.map(i => img[i*3+k]).sort((m, n) => m-n); return v[v.length >> 1] || 0; }));
    return lists.map(pix => { const st = Math.max(1, (pix.length/500)|0); let d = 0, n = 0; for (let j = 0; j < pix.length; j += st) { const i = pix[j], c = cls(i); if (c < 0) continue; n++; let a = 0; for (let k = 0; k < 3; k++) a = Math.max(a, Math.abs(img[i*3+k] - med[c][k])); d += Math.min(70, a); } return n < 25 ? null : d/n; });
  }
  _removed(pix, cur, ref) { const a = this._odd(cur, [pix])[0], b = this._odd(ref, [pix])[0]; return a !== null && b - a > 8; }   // verschwand hier etwas?
  _bare(cur) {                                  // an allen gemerkten Stellen wieder blankes Board? Hilft, wenn der Vergleich mit dem alten Leerbild versagt
    const o = this._odd(cur, this.darts.map(t => t.pix || [])); let k = 0; for (let i = 0; i < o.length; i++) { if (o[i] === null || this.darts[i].odd == null) continue; if (o[i] > this.darts[i].odd*.45) return false; k++; } return k > 0 && k >= o.length-1;
  }

  /* Gewichtskarte: wie sicher gehört ein Pixel zu einem Pfeil? Schatten (nur dunkler, gleiche Farbe) zählen wenig. */
  _weights(r) {
    const { W, H } = this, { D, T, mask, cur, ref } = r, M = new Float32Array(W*H), hi = 2.2*T, B = this.base = new Float32Array(W*H), V = this.sig = new Float32Array(W*H), occ = new Uint8Array(W*H); for (const t of this.darts) for (const i of t.pix || []) occ[i] = 1;
    for (let y = 1; y < H-1; y++) for (let x = 1; x < W-1; x++) { const i = y*W+x; { const l = ref[i*3]+ref[i*3+1]+ref[i*3+2]; B[i] = occ[i] || l < 150 ? .06 : l < 230 ? .18 : .34; } V[i] = D[i]; if (D[i] < T*.7) continue; let q = Math.min(1, D[i]/hi);
      const j = i*3, g = r.G(x, y), a = ref[j]*g, b = ref[j+1]*g, c = ref[j+2]*g, k = (cur[j]+cur[j+1]+cur[j+2]) / (a+b+c+1);
      if (k > .33 && k < .97) { const e = Math.max(Math.abs(cur[j]-k*a), Math.abs(cur[j+1]-k*b), Math.abs(cur[j+2]-k*c)); if (e < SHA + SHB*(cur[j]+cur[j+1]+cur[j+2])/3) { q *= .3; if (k > .4) V[i] = Math.min(V[i]*.35, T*SHC); } }
      if (mask[i] || q > .3) M[i] = q; }
    return M;
  }
  /* 3D-Modell: Spitze (X,Y) im Board, Achse fast senkrecht (Neigung tx,ty), Barrel + Flight. */
  _model(M, X, Y, tx, ty, L) {
    const { W, H, cam } = this, at = (x, y) => { x = x|0; y = y|0; return x < 0 || y < 0 || x >= W || y >= H ? 0 : M[y*W+x]; };
    let s = 0; const a = cam.P(X, Y), e = cam.P3(X+tx*L, Y+ty*L, L), dx = e[0]-a[0], dy = e[1]-a[1], l = Math.hypot(dx, dy), nx = l ? -dy/l : 0, ny = l ? dx/l : 1, p = cam.ppm;
    let body = 0, fl = 0, out = 0;
    for (let k = 0; k < 14; k++) { const z = (k+.6)/14, x = a[0]+dx*z, y = a[1]+dy*z; const v = Math.max(at(x, y), at(x+nx*1.2*p, y+ny*1.2*p), at(x-nx*1.2*p, y-ny*1.2*p)); const bi = (y|0)*W+(x|0); body += (k < 2 ? .7 : 1) * (v - (this.base[bi] || .34)); }
    for (const z of [.8, .88, .96]) for (const o of [-13, -7, 7, 13]) fl += at(a[0]+dx*z+nx*o*p, a[1]+dy*z+ny*o*p) - .2;
    for (const z of [.3, .45, .6]) for (const o of [-9, 9]) out += at(a[0]+dx*z+nx*o*p, a[1]+dy*z+ny*o*p);
    for (const z of [6, 12]) out += 1.2*at(a[0]-dx/(l||1)*z*p, a[1]-dy/(l||1)*z*p);
    for (const z of [8, 16]) out += .5*at(e[0]+dx/(l||1)*z*p, e[1]+dy/(l||1)*z*p);
    const L0 = this.len || 148, sl = this.len ? 7 : 13; s = body*(.35 + .65*L/145) + .55*fl - .55*out - .9*(tx*tx+ty*ty)/.06 - .5*Math.min(6, ((L-L0)/sl)**2);
    return { s, a, e, l };
  }
  _find(r, max) {
    const { W, H, cam } = this, ppm = cam.ppm, M = this._weights(r), res = []; if (root._dbgOn) root._dbg = { M: M.slice(), D: r.D, T: r.T };
    while (res.length < max) {
      /* grobes Raster: nur Spitzen, in deren Nähe sich etwas geändert hat */
      const C = 10*ppm, cw = Math.ceil(W/C), ch = Math.ceil(H/C), cell = new Float32Array(cw*ch); let tot = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = M[y*W+x]; if (v) { cell[((y/C)|0)*cw + ((x/C)|0)] += v; tot += v; } }
      if (tot < 45*ppm*ppm) break;
      const top = [], lim = C*C*.05, L1 = this.len || 148;
      for (let Y = -235; Y <= 235; Y += 7) for (let X = -235; X <= 235; X += 7) { if (X*X+Y*Y > 235*235) continue;
        const q = cam.P(X, Y), h = cam.P3(X, Y, 60), hot = p => { const x = (p[0]/C)|0, y = (p[1]/C)|0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (x+i >= 0 && y+j >= 0 && x+i < cw && y+j < ch && cell[(y+j)*cw+x+i] > lim) return true; return false; };
        if (!hot(q) || !hot(h)) continue;
        for (let tx = -.3; tx <= .31; tx += .15) for (let ty = -.3; ty <= .31; ty += .15) { const m = this._model(M, X, Y, tx, ty, L1); if (m.s > .8) top.push([m.s, X, Y, tx, ty, L1]); } }
      if (!top.length) break; top.sort((a, b) => b[0]-a[0]);
      let best = null; const seen = [], fin = [];
      for (const c of top) { if (seen.length >= 6) break; if (seen.some(q => Math.hypot(q[1]-c[1], q[2]-c[2]) < 12 && Math.hypot(q[3]-c[3], q[4]-c[4]) < .2)) continue; seen.push(c);
        let b = c.slice(); for (const [d, t, l] of [[4, .08, 12], [2, .04, 8], [1, .02, 5]]) for (let it = 0; it < 4; it++) { let mv = false;
          for (const [i, st] of [[1, d], [2, d], [3, t], [4, t], [5, l]]) for (const sg of [-1, 1]) { const n = b.slice(); n[i] += sg*st; if (n[5] < 112 || n[5] > 180) continue; n[0] = this._model(M, ...n.slice(1)).s; if (n[0] > b[0]) { b = n; mv = true; } }
          for (const sg of [-1, 1]) for (const [i, j] of [[1, 3], [2, 4]]) { const n = b.slice(); n[i] += sg*d; n[j] -= sg*d/110; n[0] = this._model(M, ...n.slice(1)).s; if (n[0] > b[0]) { b = n; mv = true; } }
          if (!mv) break; }
        fin.push(b); }
      fin.sort((a, b) => b[0]-a[0]); let bt = null, bv = -1e9; for (const b of fin.slice(0, 4)) { if (b[0] < fin[0][0]-4) break; const t = this._tip(r, M, b), v = b[0] + (t ? EVW*t.ev : -3); if (v > bv) { bv = v; best = b; bt = t; } }
      if (best[0] < (res.length ? 6 : 2.4)) break;
      if (res.length) { const q = cam.P(best[1], best[2]); if (res.some(o => Math.hypot(o.tip[0]-q[0], o.tip[1]-q[1]) < 22*ppm) || this._shadowy(r, M, best)) break; }
      const t = bt; if (t) res.push(t);
      /* Pfeil samt Umgebung entfernen, dann nach weiterem suchen */
      const m = this._model(M, ...best.slice(1)), dx = m.e[0]-m.a[0], dy = m.e[1]-m.a[1], l2 = dx*dx+dy*dy+1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y*W+x; if (!M[i]) continue; const u = Math.max(-.05, Math.min(1.12, ((x-m.a[0])*dx+(y-m.a[1])*dy)/l2)), v = Math.hypot(x-m.a[0]-u*dx, y-m.a[1]-u*dy); if (v < (u > .6 ? 27 : 9)*ppm) M[i] = 0; }
      if (!t && !res.length) break;
    }
    return res;
  }
  _shadowy(r, M, b) {                          // zweiter Fund im selben Bild: nur dunkler als vorher? -> Schatten
    const m = this._model(M, ...b.slice(1)); let n = 0, d = 0; for (let k = 1; k < 20; k++) { const x = Math.round(m.a[0]+(m.e[0]-m.a[0])*k/20), y = Math.round(m.a[1]+(m.e[1]-m.a[1])*k/20), i = (y*this.W+x)*3; if (x < 0 || y < 0 || x >= this.W || y >= this.H || !M[y*this.W+x]) continue; n++; if (r.cur[i] < r.ref[i] && r.cur[i+1] < r.ref[i+1] && r.cur[i+2] < r.ref[i+2]*1.03) d++; }
    return !n || d > n*.75;
  }
  _tip(r, M, best) {
    const { W, H, cam } = this, { D, T } = r, ppm = cam.ppm, m = this._model(M, ...best.slice(1)), L = m.l; if (L < 6*ppm) return null;
    let q = { cx: m.a[0], cy: m.a[1], dx: (m.e[0]-m.a[0])/L, dy: (m.e[1]-m.a[1])/L }, u0 = 0; const use = [];
    for (let y = 1; y < H-1; y++) for (let x = 1; x < W-1; x++) { const i = y*W+x; if (!M[i]) continue; const u = (x-q.cx)*q.dx+(y-q.cy)*q.dy, v = Math.abs((x-q.cx)*q.dy-(y-q.cy)*q.dx); if (u > -8*ppm && u < L*1.12 && v < (u > L*.7 ? 24 : 9)*ppm) use.push([x, y, M[i], i]); }
    if (use.length < 40*ppm*ppm) return null;
    /* Achse aus Spitze + Barrel nachziehen */
    for (const wd of [5, 3.6, 3, 3]) {
      let sw = 0, mx = 0, my = 0; const sel = [];
      for (const p of use) { const u = (p[0]-q.cx)*q.dx + (p[1]-q.cy)*q.dy, v = (p[0]-q.cx)*q.dy - (p[1]-q.cy)*q.dx; if (u-u0 > L*.68 || Math.abs(v) > wd*ppm) continue; const g = p[2]/(1+(v/(wd*.5*ppm))**2); sel.push([p[0],p[1],g]); sw += g; mx += p[0]*g; my += p[1]*g; }
      if (sel.length < 25 || L < 25*ppm) break; mx /= sw; my /= sw; let xx = 0, xy = 0, yy = 0; for (const p of sel) { const x = p[0]-mx, y = p[1]-my; xx += p[2]*x*x; xy += p[2]*x*y; yy += p[2]*y*y; }
      const th = .5*Math.atan2(2*xy, xx-yy); let dx = Math.cos(th), dy = Math.sin(th); if (dx*q.dx+dy*q.dy < 0) { dx = -dx; dy = -dy; }
      if (dx*q.dx+dy*q.dy < .97) break; const nu = (q.cx + q.dx*u0 - mx)*dx + (q.cy + q.dy*u0 - my)*dy; q = { cx: mx, cy: my, dx, dy }; u0 = nu;
    }
    /* Entlang der Achse nach vorn laufen, solange die (dünne) Spitze sichtbar ist; dabei Winkel/Versatz fein absuchen */
    const S = .5, fw = L/best[5], us = u0 + L*.22, px0 = q.cx + q.dx*(u0+L*.42), py0 = q.cy + q.dy*(u0+L*.42), th0 = Math.atan2(q.dy, q.dx), DD = (x, y) => { x = Math.round(x); y = Math.round(y); return x < 1 || y < 1 || x >= W-1 || y >= H-1 ? 0 : this.sig[y*W+x]; };
    const walk = (dx, dy, ox, oy, tl) => { const nx = -dy*.6, ny = dx*.6; let last = null, gap = 0, run = 0, sum = 0, rs = 0, vis = 0, big = false; const from = L*.2, to = L*.42 + 58*fw;
      for (let u = from; u < to; u += S) { const x = ox-dx*u, y = oy-dy*u, v = Math.max(DD(x+nx, y+ny), DD(x-nx, y-ny)); if (v > (big ? RG*tl : tl)) { run += S; rs += Math.min(v/tl, 3); if (gap < 2*ppm || run > RR*ppm) { last = u; gap = 0; big = false; vis += run; sum += rs; run = rs = 0; } } else { run = rs = 0; const X = Math.round(x), Y = Math.round(y), dk = X > 0 && Y > 0 && X < W && Y < H && this.base[Y*W+X] < .15; if ((gap += dk ? S*.13 : S) > (last === null ? L*.25 : 6*fw+1.5)) break; if (u - (last === null ? from : last) > 2*ppm) big = true; } }
      if (last === null) return { last, v: -1 }; const z = (last + L*.58)/fw - (this.len || 150); return { last, v: VL*vis + (1-VL)*last + .12*sum - fw*(this.len ? .02 : .006)*z*z }; };
    const bg = []; for (let k = -1; k <= 1; k += .5) for (let u = L*.42+55*fw; u < L*.42+85*fw; u += 1) bg.push(DD(px0-q.dx*u-q.dy*k*3, py0-q.dy*u+q.dx*k*3)); bg.sort((a, b) => a-b);
    const tl = Math.max(T*.62, Math.min(T*1.1, bg[(bg.length*.8)|0]*1.3)); let W0 = { v: -1 };
    const tryAx = (t, o) => { const dx = Math.cos(t), dy = Math.sin(t), ox = px0 - dy*o, oy = py0 + dx*o, w = walk(dx, dy, ox, oy, tl), v = w.v - ppm*(Math.abs(t-th0)*7 + Math.abs(o)*.12); if (w.last !== null && v > W0.v) W0 = { v, last: w.last, dx, dy, ox, oy, t, o }; };
    for (let a = -8; a <= 8; a++) for (let o = -4; o <= 4; o++) tryAx(th0 + a*.02, o*1.1);
    if (W0.last) { const { t, o } = W0; for (let a = -3; a <= 3; a++) for (let k = -2; k <= 2; k++) tryAx(t + a*.006, o + k*.4); }
    const ev = W0.last === undefined ? 0 : Math.min(1.3, (L*.42 + W0.last - L*.42)/(L*.42)) - 1.5*Math.max(0, Math.abs((W0.last+L*.58)/fw - 148) - 15)/60;
    let last = u0; if (W0.last) { q = { cx: W0.ox, cy: W0.oy, dx: W0.dx, dy: W0.dy }; last = -W0.last + 1.3; u0 = -L*.42; }
    const tip = [q.cx+q.dx*last, q.cy+q.dy*last], B = cam.B(tip[0], tip[1]); if (Math.hypot(B[0], B[1]) > 260) return null;
    let c = 0; for (const p of use) for (let k = 0; k < 3; k++) c += Math.min(70, Math.abs(r.cur[p[3]*3+k] - r.ref[p[3]*3+k])); c /= use.length*3;
    const rr = Math.hypot(B[0], B[1]), an = ((Math.atan2(B[0], -B[1])/SEG + 20.5) % 1), ed = Math.min(...[R.bull,R.outer,R.t0,R.t1,R.d0,R.d1].map(v => Math.abs(v-rr)), rr > R.outer && rr < R.d1 ? Math.min(an, 1-an)*SEG*rr : 99);
    return { x: B[0], y: B[1], ...scoreAt(B[0], B[1]), tip, tail: m.e, L: best[5] + (u0-last)/fw, fit: best[0], conf: Math.min(1, best[0]/8, .3 + ed/4, 1.4 - Math.abs(last-u0)/(48*fw)), edge: ed, pix: use.map(p => p[3]), contrast: c, ev };
  }
}
/* ---------- Nachrichten-Schnittstelle: läuft im Worker, notfalls im Hauptthread ---------- */
function engine(post) {
  let det = null; const cl = t => { const { pix, ...r } = t; return r; };
  return m => {
    const im = m.buf && { data: new Uint8ClampedArray(m.buf), width: m.W, height: m.H };
    if (m.t === 'ping') post({ t: 'pong' });
    if (m.t === 'cal') { let r = null; try { r = m.cam ? snap(Cam.from(m.cam), im) : autoCalibrate(im); } catch (e) { /* Bild unbrauchbar */ } post({ t: 'cal', id: m.id, W: m.W, cam: r && r.cam.toJSON(), quality: r ? r.quality : 0 }); }
    if (m.t === 'init') { const len = det ? det.len : m.len; det = new Detector(Cam.from(m.cam), m.W, m.H, { onDart: d => post({ t: 'dart', d: cl(d), len: det.len }), onTakeout: () => post({ t: 'out' }), onState: s => post({ t: 'state', s }), onCam: c => post({ t: 'cam', cam: c.toJSON() }), onLost: () => post({ t: 'lost' }) }); det.len = len; }
    if (m.t === 'reset' && det) det.reset();
    if (m.t === 'f') { try { if (det && det.W === m.W && det.H === m.H) det.push(im); } catch (e) { post({ t: 'err', e: String(e) }); } post({ t: 'ack', calm: !!det && det.calm > 12 }); }
  };
}
if (typeof window === 'undefined' && typeof importScripts === 'function') { const h = engine(m => postMessage(m)); onmessage = e => h(e.data); }
root.Vision = { engine, ORDER, R, SEG, scoreAt, polar, Cam, autoCalibrate, snap, refine, match, region, Detector };
})(typeof window !== 'undefined' ? window : globalThis);
