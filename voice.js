/* DARTSMIND-Pro – Caller: spielt fertige Clips aus voice/<name>.mp3 (Lage der Clips in voice/<name>.json), sonst die Stimme des Geräts. */
(function (root) {
'use strict';
/* ?2 = Stand der Clips. Nach dem Neuerzeugen erhöhen, sonst spielt das Handy die alten aus dem Speicher. */
const packs = {}; let ctx = null, tok = 0, chain = Promise.resolve(), src = null;
const ac = () => { ctx = ctx || new (root.AudioContext || root.webkitAudioContext)(); if (ctx.state !== 'running') ctx.resume().catch(() => {}); return ctx; };
const load = v => packs[v] || (packs[v] = Promise.all(['json', 'mp3'].map(x => fetch(`voice/${v}.${x}?2`).then(r => { if (!r.ok) throw new Error(r.status); return x === 'json' ? r.json() : r.arrayBuffer(); }))).catch(() => { delete packs[v]; return null; }));
const phone = (text, lang) => { try { const u = new SpeechSynthesisUtterance(text); u.lang = lang; const v = speechSynthesis.getVoices().find(v => v.lang.replace('_', '-') === lang); if (v) u.voice = v; u.rate = 1.05; speechSynthesis.speak(u); } catch (e) { /* keine Stimme */ } };
function stop() { tok++; chain = Promise.resolve(); if (src) { try { src.stop(); } catch (e) { /* schon fertig */ } src = null; } try { root.speechSynthesis && speechSynthesis.cancel(); } catch (e) { /* egal */ } }
/* voice: Name des Pakets oder 'phone'; key: Clip; text/lang: Ersatz, falls es den Clip nicht gibt */
function say(voice, key, text, lang, cut) {
  if (cut) stop(); if (voice === 'phone') return phone(text, lang); const my = tok, t0 = Date.now();
  chain = chain.then(async () => {
    const p = await load(voice); if (my !== tok || Date.now() - t0 > 9000) return; const c = p && p[0][key]; if (!c) return phone(text, lang);
    const a = ac(), b = await a.decodeAudioData(p[1].slice(c[0], c[0] + c[1])); if (my !== tok) return; const s = src = a.createBufferSource(); s.buffer = b; s.connect(a.destination); s.start(); root.Caller.last = key;
    await new Promise(r => { s.onended = r; setTimeout(r, b.duration*1000 + 300); });
  }).catch(() => {});
}
root.Caller = { say, stop, load, ac, last: null };
})(window);
