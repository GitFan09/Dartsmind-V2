require('../vision.js'); require('../games.js'); const A = require('assert'); const { GAMES, play, route, label, botThrow } = globalThis.Games;
const D = s => s === '0' ? { n: 0, m: 0 } : s === 'Bull' ? { n: 25, m: 2 } : s === '25' ? { n: 25, m: 1 } : /^[DT]/.test(s) ? { n: +s.slice(1), m: s[0] === 'D' ? 2 : 3 } : { n: +s, m: 1 };
const def = g => Object.fromEntries(GAMES[g].opts.map(o => [o.k, o.d]));
const M = (game, opts, n, visits) => ({ game, opts: { ...def(game), ...opts }, seed: 12345, players: [...Array(n)].map((_, i) => ({ id: 'p' + i, name: 'P' + i })), visits: visits.map(v => typeof v === 'string' ? { d: v.split(' ').filter(Boolean).map(D), c: true } : { d: v[0].split(' ').map(D), c: false }) });
const r = (s, k = 3) => (route(s, k) || []).map(label).join(' ');
A.equal(r(170), 'T20 T20 Bull'); A.equal(r(167), 'T20 T19 Bull'); A.equal(r(100), 'T20 D20'); A.equal(r(40), 'D20'); A.equal(r(169), ''); A.equal(r(159), ''); A.equal(r(1), ''); A.equal(r(41, 1), '');
for (let s = 2; s <= 170; s++) { const q = route(s, 3); if (q) { A.equal(q.reduce((a, d) => a + d.n * d.m, 0), s); A.equal(q.at(-1).m, 2); } else A([159, 162, 163, 165, 166, 168, 169].includes(s), 'no route ' + s); }
let s = play(M('x01', { start: 501, legs: 1 }, 2, ['T20 T20 T20', '1 1 1', 'T20 T20 T20', '', 'T20 T19 D12'])); A.equal(s.winner, 0); A.equal(s.pl[0].best, 9); A.equal(s.pl[0].hi, 141); A.equal(s.pl[0].t180, 2); A.equal(GAMES.x01.avg(s.pl[0]), 167); A.equal(s.pl[1].score, 498);
s = play(M('x01', { start: 101 }, 1, ['T20 1 T20'])); A.equal(s.pl[0].score, 101); A(s.hist[0].bust);                 // 61->40->überworfen
s = play(M('x01', { start: 101 }, 1, ['T20 1 20', ['20']])); A.equal(s.pl[0].score, 20);      // auf 20, Single 20 = kein Double -> Bust
A(s.v.bust && s.v.done);
s = play(M('x01', { start: 101, out: 'straight' }, 1, ['T20 1 20', ['20']])); A(s.v.win);
s = play(M('x01', { start: 101, in: 'double', legs: 1 }, 1, ['20 D10 1'])); A.equal(s.pl[0].score, 80);
s = play(M('x01', { start: 101, legs: 2 }, 2, ['T20 9 D16', 'T20 9 D16', 'T20 9 D16'])); A.equal(s.winner, 0); A.equal(s.pl[1].legs, 1);      // Anwurf wechselt je Leg: P0, P1, P0
s = play(M('x01', { start: 101, legs: 1, sets: 2 }, 2, ['T20 9 D16', 'T20 9 D16'])); A.equal(s.winner, null); A.deepEqual(s.pl.map(p => p.sets), [1, 1]); A.equal(s.cur, 0);
s = play(M('cricket', {}, 2, ['T20 T20 19', 'T20 20 0'])); A.equal(s.pl[0].pt, 60); A.equal(s.pl[1].pt, 0); A.equal(s.pl[0].mk[19], 1); A.equal(s.pl[1].mk[20], 3);
s = play(M('cricket', { mode: 'cut' }, 2, ['T20 T20 19'])); A.equal(s.pl[1].pt, 60);
s = play(M('cricket', {}, 2, ['T20 T19 T18', '1', 'T17 T16 T15', '1', '25 Bull'])); A.equal(s.winner, 0);
s = play(M('clock', { bull: 1 }, 1, [...Array(7)].map((_, i) => [1, 2, 3].map(k => i * 3 + k).filter(x => x <= 20).join(' ')).concat('25'))); A.equal(s.winner, 0); A.equal(s.pl[0].darts, 21);
s = play(M('bobs', {}, 1, ['D1 0 D1', '0 0 0'])); A.equal(s.pl[0].pt, 27 + 4 - 4);
s = play(M('shanghai', {}, 2, ['1 D1 T1'])); A.equal(s.winner, 0);
s = play(M('halve', {}, 1, ['20 0 0', '0 0 0'])); A.equal(s.pl[0].pt, 30);
s = play(M('killer', {}, 2, [])); const [a, b] = s.pl.map(p => p.num); A.notEqual(a, b); s = play(M('killer', {}, 2, [`D${a} D${b} D${b}`, '0', `D${b}`])); A.equal(s.winner, 0);
s = play(M('checkout', { mode: 'ladder', n: 5, tries: 1 }, 1, ['T20 T11 D14', '0 0 0'])); A.equal(s.pl[0].hit, 1); A.equal(s.pl[0].score, 121);
// Jedes Spiel mit Bots bis zum Ende: darf nicht hängen
for (const g in GAMES) for (const n of [2, 4]) for (let k = 0; k < 6; k++) { const m = M(g, {}, n, []); m.seed = 999 + k * 77; m.players.forEach((p, i) => p.bot = 6 + i % 4); let c = 0; while (true) { let st = play(m); if (st.winner !== null) break; const v = { d: [], c: false }; m.visits.push(v); while (!(st = play(m)).v.done) v.d.push(botThrow(st, m)); v.c = true; A(++c < 1500, g + ' hängt'); } }
const lv = []; for (let L = 1; L <= 10; L++) { let P = 0, N = 0; for (let k = 0; k < 12; k++) { const m = M('x01', { legs: 1 }, 1, []); m.players[0].bot = L; let c = 0, st; while ((st = play(m)).winner === null && c++ < 150) { const v = { d: [], c: false }; m.visits.push(v); while (!(st = play(m)).v.done) v.d.push(botThrow(st, m)); v.c = true; } P += st.pl[0].pts; N += st.pl[0].darts; } lv.push((P / N * 3).toFixed(0)); }
console.log('Regeln ok. Bot-Averages Stufe 1–10:', lv.join(' '));
