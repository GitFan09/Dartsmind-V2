/* DARTSMIND-Pro – Spielregeln. Ein Match ist nur { game, opts, players, seed, visits:[{d:[Dart], c:geschlossen}] };
   der komplette Spielstand wird daraus jedes Mal neu berechnet. Dadurch sind Rückgängig und Korrigieren immer korrekt. */
(function (root) {
'use strict';
const val = d => d.n * d.m;
const label = d => !d.m ? '0' : d.n === 25 ? (d.m === 2 ? 'Bull' : '25') : ['', '', 'D', 'T'][d.m] + d.n;
const rng = seed => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

/* ---------- Checkout-Wege ---------- */
const DBL = [20, 16, 8, 12, 10, 18, 4, 6, 14, 2, 9, 5, 15, 13, 11, 3, 17, 7, 19, 1, 25];
const ALL = []; for (let n = 1; n <= 20; n++) for (let m = 1; m <= 3; m++) ALL.push({ n, m }); ALL.push({ n: 25, m: 1 }, { n: 25, m: 2 });
const cost = d => d.m === 1 ? (d.n === 25 ? 3.4 : 1 + (20 - d.n) * .03) : d.m === 3 ? 2.6 + (20 - d.n) * .16 : d.n === 25 ? 5 : 4.6;
const last = (s, out) => ALL.filter(d => val(d) === s && (out === 'straight' || d.m === 2 || (out === 'master' && d.m === 3)));
const lastCost = d => d.m === 2 ? DBL.indexOf(d.n) * .17 : d.m === 3 ? 2 : .2;
const memo = {};
function route(score, darts, out = 'double') {
  const k = score + '/' + darts + out; if (k in memo) return memo[k];
  let best = null, bc = 1e9; const tryIt = (r, c) => { if (c < bc) { bc = c; best = r; } };
  if (score > 1 || out === 'straight') for (let n = 1; n <= darts && !best; n++) {
    if (n === 1) for (const a of last(score, out)) tryIt([a], lastCost(a));
    if (n === 2) for (const a of ALL) for (const b of last(score - val(a), out)) tryIt([a, b], cost(a) + lastCost(b));
    if (n === 3) for (const a of ALL) for (const b of ALL) { const r = score - val(a) - val(b); if (r > 0 && r <= 60) for (const c of last(r, out)) tryIt([a, b, c], cost(a) + cost(b) - val(a) * .003 + lastCost(c)); }
  }
  return memo[k] = best;
}

const base = p => ({ id: p.id, name: p.name, bot: p.bot || 0 });
const next = s => { s.cur = (s.cur + 1) % s.pl.length; if (s.cur === s.first) s.round++; };
const top = (s, f) => { let b = 0; s.pl.forEach((p, i) => { if (f(p) > f(s.pl[b])) b = i; }); return b; };
const t = (n, m) => ({ n, m });

const GAMES = {
  x01: {
    name: '501 & Co', desc: 'Runterspielen auf null, mit Legs und Sets', bot: true,
    opts: [
      { k: 'start', n: 'Punkte', v: [101, 301, 501, 701, 1001], d: 501 },
      { k: 'out', n: 'Beenden', v: [['double', 'Double Out'], ['master', 'Master Out'], ['straight', 'Straight Out']], d: 'double' },
      { k: 'in', n: 'Beginnen', v: [['straight', 'Straight In'], ['double', 'Double In']], d: 'straight' },
      { k: 'legs', n: 'Legs zum Sieg', v: [1, 2, 3, 4, 5, 7], d: 2 },
      { k: 'sets', n: 'Sets zum Sieg', v: [1, 2, 3, 5], d: 1 }],
    title: o => o.start + (o.in === 'double' ? ' Double In' : ''),
    init(s, m) { s.pl.forEach(p => Object.assign(p, { score: m.opts.start, legs: 0, sets: 0, in: m.opts.in !== 'double', darts: 0, pts: 0, legDarts: 0, f9d: 0, f9p: 0, coTry: 0, coHit: 0, t60: 0, t100: 0, t140: 0, t180: 0, hi: 0, best: 0, legList: [] })); s.legStart = 0; },
    begin(s, p) { s.v.start = p.score; s.v.in = p.in; },
    dart(s, p, d, o) {
      const v = s.v; p.darts++; p.legDarts++; let x = val(d);
      if (!p.in) { if (d.m === 2) p.in = true; else return; }
      if (o.out !== 'straight' && (p.score === 50 || (p.score <= 40 && p.score % 2 === 0))) p.coTry++;
      const r = p.score - x, ok = o.out === 'straight' || d.m === 2 || (o.out === 'master' && d.m === 3);
      if (r < 0 || (r === 1 && o.out !== 'straight') || (r === 0 && !ok)) { v.bust = true; v.done = true; p.score = v.start; p.in = v.in; return; }
      p.score = r; if (r === 0) { v.done = v.win = true; p.coHit++; }
    },
    live: p => p.pts, sum: (s, p) => s.v.bust ? 0 : s.v.start - p.score,
    end(s, p, o) {
      const v = s.v, got = v.bust ? 0 : v.start - p.score; p.pts += got; if (p.legDarts <= 9) { p.f9d += v.darts.length; p.f9p += got; }
      if (got === 180) p.t180++; else if (got >= 140) p.t140++; else if (got >= 100) p.t100++; else if (got >= 60) p.t60++;
      if (!v.win) return next(s);
      p.hi = Math.max(p.hi, got); p.best = p.best ? Math.min(p.best, p.legDarts) : p.legDarts; p.legList.push(p.legDarts); p.legs++; s.legNo++;
      if (p.legs >= o.legs) { p.sets++; if (p.sets >= o.sets) { s.winner = s.cur; return; } s.pl.forEach(q => q.legs = 0); }
      s.pl.forEach(q => { q.score = o.start; q.in = o.in !== 'double'; q.legDarts = 0; }); s.legStart = (s.legStart + 1) % s.pl.length; s.cur = s.first = s.legStart; s.round = 1;
    },
    main: p => p.score, avg: p => p.darts ? p.pts / p.darts * 3 : 0,
    sub: (p, o) => (o.sets > 1 ? `${p.sets} S · ` : '') + `${p.legs} L`,
    aim(s, p, o) { const left = 3 - s.v.darts.length; if (!p.in) return t(20, 2); const r = route(p.score, left, o.out) || (p.score <= 170 && route(p.score, 3, o.out)); if (r) return r[0];
      if (p.score > 180 || o.out === 'straight') return t(20, 3); for (let n = 20; n; n--) { const q = p.score - n; if (q > 1 && q <= 40 && q % 2 === 0) return t(n, 1); } return t(p.score > 60 ? 20 : 1, 1); },
    hint: (s, p, o) => p.in ? route(p.score, 3 - s.v.darts.length || 3, o.out) : null,
    stats: (p) => [['Average', GAMES.x01.avg(p).toFixed(1)], ['First 9', p.f9d ? (p.f9p / p.f9d * 3).toFixed(1) : '–'], ['Checkout', p.coTry ? Math.round(p.coHit / p.coTry * 100) + ' %' : '–'], ['Höchstes Finish', p.hi || '–'], ['Bestes Leg', p.best ? p.best + ' Darts' : '–'], ['180 / 140+ / 100+', `${p.t180} / ${p.t140} / ${p.t100}`]]
  },
  cricket: {
    name: 'Cricket', desc: '15 bis 20 und Bull schließen, dann punkten', bot: true,
    opts: [{ k: 'mode', n: 'Variante', v: [['std', 'Standard'], ['cut', 'Cut-Throat'], ['no', 'Ohne Punkte']], d: 'std' }, { k: 'max', n: 'Runden max.', v: [[15, '15'], [20, '20'], [99, 'Ohne Limit']], d: 20 }],
    title: o => 'Cricket' + ({ cut: ' Cut-Throat', no: ' ohne Punkte' }[o.mode] || ''), T: [20, 19, 18, 17, 16, 15, 25],
    init(s) { s.pl.forEach(p => Object.assign(p, { mk: { 20: 0, 19: 0, 18: 0, 17: 0, 16: 0, 15: 0, 25: 0 }, pt: 0, darts: 0, hits: 0 })); },
    begin(s) { s.v.h = 0; },
    dart(s, p, d, o) {
      p.darts++; if (!(d.n in p.mk) || !d.m) return; const need = 3 - p.mk[d.n], open = s.pl.some(q => q !== p && q.mk[d.n] < 3), use = Math.min(need, d.m), more = d.m - use;
      p.mk[d.n] += use; let c = use; if (more && open && o.mode !== 'no') { c += more; if (o.mode === 'cut') s.pl.forEach(q => { if (q !== p && q.mk[d.n] < 3) q.pt += more * d.n; }); else p.pt += more * d.n; }
      p.hits += c; s.v.h += c;
      if (Object.values(p.mk).every(x => x >= 3) && (o.mode === 'no' || s.pl.every(q => q === p || (o.mode === 'cut' ? p.pt <= q.pt : p.pt >= q.pt)))) s.v.done = s.v.win = true;
    },
    sum: s => s.v.h, sumLabel: 'Treffer',
    end(s, p, o) { if (s.v.win) { s.winner = s.cur; return; } next(s); if (s.round > o.max && s.cur === s.first) { const c = q => Object.values(q.mk).reduce((a, b) => a + b, 0) / 100; s.winner = top(s, q => (o.mode === 'cut' ? -q.pt : q.pt) + c(q)); } },
    main: p => p.pt, avg: p => p.darts ? p.hits / p.darts * 3 : 0, avgLabel: 'MPR', sub: p => `${GAMES.cricket.T.filter(n => p.mk[n] >= 3).length}/7 zu`,
    aim(s, p, o) { const T = GAMES.cricket.T, lead = Math.max(...s.pl.filter(q => q !== p).map(q => q.pt), -1); if (o.mode === 'std' && p.pt < lead) { const n = T.find(n => p.mk[n] >= 3 && s.pl.some(q => q.mk[n] < 3)); if (n) return t(n, n === 25 ? 2 : 3); } const n = T.find(n => p.mk[n] < 3) || T.find(n => s.pl.some(q => q.mk[n] < 3)) || 20; return t(n, n === 25 ? 2 : 3); },
    stats: p => [['Marks pro Runde', GAMES.cricket.avg(p).toFixed(2)], ['Punkte', p.pt], ['Darts', p.darts]]
  },
  clock: {
    name: 'Around the Clock', desc: 'Von 1 bis 20 der Reihe nach treffen', bot: true,
    opts: [{ k: 'ring', n: 'Zählt', v: [[0, 'Alles'], [2, 'Nur Double'], [3, 'Nur Triple']], d: 0 }, { k: 'jump', n: 'Double/Triple springen', v: [[0, 'Nein'], [1, 'Ja']], d: 0 }, { k: 'bull', n: 'Bull am Ende', v: [[0, 'Nein'], [1, 'Ja']], d: 1 }],
    title: () => 'Around the Clock', init(s) { s.pl.forEach(p => Object.assign(p, { at: 1, darts: 0, hits: 0 })); }, begin(s) { s.v.h = 0; },
    dart(s, p, d, o) { p.darts++; const want = p.at > 20 ? 25 : p.at; if (d.n !== want || !d.m || (o.ring && want !== 25 && d.m !== o.ring)) return; p.hits++; s.v.h++; p.at += o.jump && !o.ring && p.at <= 20 ? d.m : 1; const end = o.bull ? 21 : 20; if (want === 25 || p.at > end) { if (want === 25 || !o.bull) { s.v.done = s.v.win = true; } else p.at = 21; } },
    sum: s => s.v.h, sumLabel: 'Treffer', end(s) { if (s.v.win) s.winner = s.cur; else next(s); },
    main: p => p.at > 20 ? 'Bull' : p.at, avg: p => p.darts ? p.hits / p.darts * 100 : 0, avgLabel: '% Treffer', sub: p => p.darts + ' Darts',
    aim: (s, p, o) => p.at > 20 ? t(25, 1) : t(p.at, o.ring || 1), stats: p => [['Trefferquote', (p.darts ? p.hits / p.darts * 100 : 0).toFixed(0) + ' %'], ['Darts', p.darts]]
  },
  bobs: {
    name: "Bob's 27", desc: 'Das klassische Double-Training', bot: true, opts: [], title: () => "Bob's 27",
    init(s) { s.pl.forEach(p => Object.assign(p, { pt: 27, out: false, darts: 0, hits: 0 })); }, begin(s) { s.v.h = 0; s.v.T = s.round > 20 ? 25 : s.round; },
    dart(s, p, d) { p.darts++; if (d.n === s.v.T && d.m === 2) { p.hits++; s.v.h++; p.pt += 2 * s.v.T; } }, sum: s => s.v.h, sumLabel: 'Treffer',
    end(s, p) { if (!s.v.h) p.pt -= 2 * s.v.T; if (p.pt <= 0) p.out = true; let k = 0; do { next(s); } while (s.pl[s.cur].out && ++k <= s.pl.length); if (s.round > 21 || s.pl.every(q => q.out)) s.winner = top(s, q => q.pt); },
    main: p => p.pt, avg: p => p.darts ? p.hits / p.darts * 100 : 0, avgLabel: '% Double', sub: p => p.out ? 'raus' : p.hits + ' Doubles', aim: s => t(Math.min(s.round, 21) > 20 ? 25 : s.round, 2),
    stats: p => [['Endstand', p.pt], ['Double-Quote', (p.darts ? p.hits / p.darts * 100 : 0).toFixed(0) + ' %']]
  },
  checkout: {
    name: 'Checkout-Training', desc: 'Zufällige Finishes oder die 121-Leiter',
    opts: [{ k: 'mode', n: 'Modus', v: [['easy', '2 bis 40'], ['mid', '41 bis 100'], ['hard', '101 bis 170'], ['ladder', '121-Leiter']], d: 'mid' }, { k: 'n', n: 'Aufgaben', v: [5, 10, 20], d: 10 }, { k: 'tries', n: 'Aufnahmen je Aufgabe', v: [1, 2, 3], d: 3 }],
    title: o => o.mode === 'ladder' ? '121-Leiter' : 'Checkout-Training',
    init(s, m) { const r = rng(m.seed), [a, b] = { easy: [2, 40], mid: [41, 100], hard: [101, 170], ladder: [121, 121] }[m.opts.mode], L = []; while (L.length < m.opts.n) { const x = a + Math.floor(r() * (b - a + 1)); if (route(x, 3)) L.push(x); } s.list = L; s.pl.forEach(p => { Object.assign(p, { k: 0, hit: 0, used: 0, score: L[0], from: L[0], darts: 0, high: 121, done: false }); }); },
    begin(s, p) { s.v.start = p.score; },
    dart(s, p, d) { p.darts++; const r = p.score - val(d); if (r < 0 || r === 1 || (r === 0 && d.m !== 2)) { s.v.bust = s.v.done = true; p.score = s.v.start; return; } p.score = r; if (!r) s.v.done = s.v.win = true; },
    sum: (s, p) => s.v.bust ? 0 : s.v.start - p.score,
    end(s, p, o) { p.used++; const w = s.v.win; if (w) p.hit++; if (w || p.used >= o.tries) { p.k++; p.used = 0; if (o.mode === 'ladder') { let x = p.from + (w ? 1 : -1); while (!route(x, 3) && x < 171) x += w ? 1 : -1; p.from = Math.min(170, x); p.high = Math.max(p.high, w ? p.from : 0); } else p.from = s.list[p.k] || p.from; p.score = p.from; p.done = p.k >= o.n; }
      let k = 0; do { next(s); } while (s.pl[s.cur].done && ++k <= s.pl.length); if (s.pl.every(q => q.done)) s.winner = top(s, q => q.hit); },
    main: p => p.score, avg: p => p.k ? p.hit / p.k * 100 : 0, avgLabel: '% geschafft', sub: (p, o) => `${p.hit} von ${p.k} · ${Math.max(0, o.n - p.k)} offen`,
    hint: (s, p) => route(p.score, 3 - s.v.darts.length || 3), aim: (s, p) => (route(p.score, 3 - s.v.darts.length || 3) || route(p.score, 3) || [t(20, 1)])[0],
    stats: (p, o) => [['Geschafft', `${p.hit} von ${p.k}`], ['Darts', p.darts]].concat(o.mode === 'ladder' ? [['Höchste Stufe', p.high]] : [])
  },
  score: {
    name: 'Highscore', desc: 'So viele Punkte wie möglich sammeln', bot: true, opts: [{ k: 'rounds', n: 'Aufnahmen', v: [5, 10, 20, 33], d: 10 }], title: o => 'Highscore über ' + o.rounds,
    init(s) { s.pl.forEach(p => Object.assign(p, { pt: 0, darts: 0, hiV: 0 })); }, begin(s) { s.v.h = 0; }, dart(s, p, d) { p.darts++; p.pt += val(d); s.v.h += val(d); }, sum: s => s.v.h,
    end(s, p, o) { p.hiV = Math.max(p.hiV, s.v.h); next(s); if (s.round > o.rounds) s.winner = top(s, q => q.pt); }, main: p => p.pt, avg: p => p.darts ? p.pt / p.darts * 3 : 0, sub: p => 'Beste ' + p.hiV, aim: () => t(20, 3),
    stats: p => [['Punkte', p.pt], ['Average', (p.darts ? p.pt / p.darts * 3 : 0).toFixed(1)], ['Beste Aufnahme', p.hiV]]
  },
  shanghai: {
    name: 'Shanghai', desc: 'Jede Runde ein Feld. Single, Double, Triple gewinnt sofort', bot: true, opts: [{ k: 'rounds', n: 'Runden', v: [7, 10, 20], d: 7 }], title: () => 'Shanghai',
    init(s) { s.pl.forEach(p => Object.assign(p, { pt: 0, darts: 0, hits: 0 })); }, begin(s) { s.v.h = 0; s.v.set = [0, 0, 0, 0]; },
    dart(s, p, d) { p.darts++; if (d.n !== s.round || !d.m) return; p.hits++; p.pt += val(d); s.v.h += val(d); s.v.set[d.m] = 1; if (s.v.set[1] && s.v.set[2] && s.v.set[3]) s.v.done = s.v.win = true; }, sum: s => s.v.h,
    end(s, p, o) { if (s.v.win) { s.winner = s.cur; return; } next(s); if (s.round > o.rounds) s.winner = top(s, q => q.pt); }, main: p => p.pt, avg: p => p.darts ? p.hits / p.darts * 100 : 0, avgLabel: '% Treffer', sub: p => p.hits + ' Treffer', aim: s => t(s.round, 3),
    stats: p => [['Punkte', p.pt], ['Trefferquote', (p.darts ? p.hits / p.darts * 100 : 0).toFixed(0) + ' %']]
  },
  halve: {
    name: 'Halve It', desc: 'Kein Treffer in der Runde halbiert deine Punkte', bot: true, opts: [], title: () => 'Halve It', T: [[20], [19], ['D'], [18], [17], ['T'], [16], [15], [25]],
    init(s) { s.pl.forEach(p => Object.assign(p, { pt: 40, darts: 0, hits: 0 })); }, begin(s) { s.v.h = 0; s.v.T = (GAMES.halve.T[s.round - 1] || [20])[0]; },
    dart(s, p, d) { p.darts++; const T = s.v.T, ok = d.m && (T === 'D' ? d.m === 2 : T === 'T' ? d.m === 3 : d.n === T); if (ok) { p.hits++; p.pt += val(d); s.v.h += val(d); } }, sum: s => s.v.h,
    end(s, p) { if (!s.v.h) p.pt = Math.floor(p.pt / 2); next(s); if (s.round > 9) s.winner = top(s, q => q.pt); }, main: p => p.pt, avg: p => p.darts ? p.hits / p.darts * 100 : 0, avgLabel: '% Treffer', sub: p => p.hits + ' Treffer',
    aim: s => { const T = (GAMES.halve.T[s.round - 1] || [20])[0]; return T === 'D' ? t(20, 2) : T === 'T' ? t(20, 3) : t(T, T === 25 ? 1 : 3); }, goal: s => ({ D: 'Beliebiges Double', T: 'Beliebiges Triple', 25: 'Bull' })[s.v.T] || s.v.T,
    stats: p => [['Punkte', p.pt], ['Trefferquote', (p.darts ? p.hits / p.darts * 100 : 0).toFixed(0) + ' %']]
  },
  killer: {
    name: 'Killer', desc: 'Partyspiel ab zwei Leuten: Double treffen, Leben klauen', bot: true, min: 2, opts: [{ k: 'lives', n: 'Leben', v: [3, 5], d: 3 }], title: () => 'Killer',
    init(s, m) { const r = rng(m.seed), N = [...Array(20)].map((_, i) => i + 1); s.pl.forEach(p => Object.assign(p, { num: N.splice(Math.floor(r() * N.length), 1)[0], lives: m.opts.lives, kill: false, out: false, darts: 0, hits: 0 })); }, begin(s) { s.v.h = 0; },
    dart(s, p, d) { p.darts++; if (d.m !== 2) return; if (!p.kill) { if (d.n === p.num) { p.kill = true; p.hits++; s.v.h++; } return; } const q = s.pl.find(x => x.num === d.n && !x.out); if (!q) return; q.lives--; s.v.h++; if (q !== p) p.hits++; if (q.lives <= 0) q.out = true; if (s.pl.filter(x => !x.out).length < 2 || p.out) s.v.done = true; }, sum: s => s.v.h, sumLabel: 'Treffer',
    end(s) { const a = s.pl.filter(x => !x.out); if (a.length < 2) { s.winner = s.pl.indexOf(a[0]); return; } do next(s); while (s.pl[s.cur].out); }, main: p => p.lives, avg: p => p.hits, avgLabel: 'Treffer', sub: p => p.out ? 'raus' : `D${p.num}${p.kill ? ' · Killer' : ''}`,
    aim: (s, p) => t(p.kill ? s.pl.filter(x => x !== p && !x.out).sort((a, b) => b.lives - a.lives)[0].num : p.num, 2), stats: p => [['Leben', p.lives], ['Treffer', p.hits]]
  }
};

function play(m) {
  const g = GAMES[m.game], s = { pl: m.players.map(base), cur: 0, first: 0, round: 1, legNo: 1, winner: null, hist: [] }; g.init(s, m);
  const open = () => { s.v = { p: s.cur, darts: [], done: false, bust: false, win: false }; g.begin && g.begin(s, s.pl[s.cur]); };
  open();
  for (const v of m.visits) {
    if (s.winner !== null) break; const p = s.pl[s.cur];
    for (const d of v.d) { if (s.v.done || s.v.darts.length >= 3) break; g.dart(s, p, d, m.opts); s.v.darts.push(d); }
    if (s.v.darts.length >= 3) s.v.done = true;
    if (v.c) { s.hist.push({ p: s.cur, darts: s.v.darts, sum: g.sum(s, p), bust: s.v.bust, win: s.v.win, leg: s.legNo }); g.end(s, p, m.opts); s.lastV = s.v; if (s.winner === null) open(); }
  }
  return s;
}

/* ---------- Bot: zielt wie ein Mensch und streut je nach Stärke ---------- */
const SIG = [0, 62, 47, 37, 30, 25, 20.5, 17, 14, 11.5, 9];
function botThrow(s, m, rnd = Math.random) {
  const V = root.Vision, p = s.pl[s.cur], a = GAMES[m.game].aim(s, p, m.opts), i = V.ORDER.indexOf(a.n), r = a.n === 25 ? 0 : a.m === 3 ? 103 : a.m === 2 ? 166 : 132, q = i < 0 ? [0, 0] : V.polar(r, i * V.SEG);
  const g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd()), k = SIG[p.bot] * (a.m === 2 ? .92 : 1), x = q[0] + g() * k, y = q[1] + g() * k; return { ...V.scoreAt(x, y), x: Math.round(x), y: Math.round(y) };
}
root.Games = { GAMES, play, route, label, val, botThrow, SIG };
})(typeof window !== 'undefined' ? window : globalThis);
