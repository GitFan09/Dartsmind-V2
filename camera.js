/* DARTSMIND-Pro – Kamera: Videostream, Kalibrierung, Bildschleife und Vorschau. */
(function (root) {
'use strict';
const V = root.Vision;
class Eye {
  constructor(on) { this.on = on; this.mode = 'off'; this.busy = false; this.cam = null; this.rot = 0; this.quality = 0; this.darts = []; this.state = ''; this.manual = null; this.g = document.createElement('canvas'); this.cx = this.g.getContext('2d', { willReadFrequently: true }); this.good = 0; this.id = 0;
    this.video = document.createElement('video'); Object.assign(this.video, { muted: true, playsInline: true, autoplay: true }); this.video.setAttribute('playsinline', ''); this.video.className = 'src'; document.body.append(this.video); this.canvas = null; }
  async _worker() {
    if (this.send) return; const recv = m => this._recv(m);
    const local = () => { const h = V.engine(m => setTimeout(recv, 0, m)); this.send = m => setTimeout(h, 0, m); };
    try {
      const w = new Worker('vision.js'); const ok = await new Promise(r => { const t = setTimeout(r, 2500, false); w.onmessage = e => { if (e.data.t === 'pong') { clearTimeout(t); r(true); } }; w.onerror = () => { clearTimeout(t); r(false); }; w.postMessage({ t: 'ping' }); });
      if (!ok) { w.terminate(); return local(); }
      this.w = w; w.onmessage = e => recv(e.data); w.onerror = () => { this.busy = false; }; this.send = m => w.postMessage(m, m.buf ? [m.buf] : []);
    } catch (e) { local(); }
  }
  async start(deviceId) {
    this.stop(); const md = navigator.mediaDevices; if (!md || !md.getUserMedia) throw Object.assign(new Error(), { name: 'NoCamera' });
    const q = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }; if (deviceId) q.deviceId = { exact: deviceId }; else q.facingMode = { ideal: 'environment' };
    this.stream = await md.getUserMedia({ video: q, audio: false }); this.video.srcObject = this.stream; await this.video.play().catch(() => {});
    const tr = this.stream.getVideoTracks()[0]; this.device = tr.getSettings().deviceId; tr.onended = () => { this.stop(); this.on.change(); };
    try { const c = tr.getCapabilities ? tr.getCapabilities() : {}; if ((c.focusMode || []).includes('continuous')) await tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (e) { /* nicht unterstützt */ }
    try { this.list = (await md.enumerateDevices()).filter(d => d.kind === 'videoinput'); } catch (e) { this.list = []; }
    await this._worker(); this.calibrate(); this._loop(); this._lock();
  }
  async _lock() { this.lockOk = false; try { this.lock = await navigator.wakeLock.request('screen'); this.lockOk = true; } catch (e) { /* im eingebetteten Fenster oft gesperrt */ } }
  stop() { clearTimeout(this.tm); cancelAnimationFrame(this.raf); if (this.stream) this.stream.getTracks().forEach(t => t.stop()); this.stream = null; this.mode = 'off'; this.cam = null; this.busy = false; this.darts = []; try { this.lock && this.lock.release(); } catch (e) { /* egal */ } this.lock = null; }
  calibrate() { this.mode = 'cal'; this.cam = null; this.good = 0; this.manual = null; this.quality = 0; this.id++; this.darts = []; this.on.change(); }
  grab(x, y, w, h, W, H) { this.g.width = W; this.g.height = H; this.cx.imageSmoothingQuality = 'high'; this.cx.drawImage(this.video, x, y, w, h, 0, 0, W, H); return this.cx.getImageData(0, 0, W, H); }
  _loop() {
    clearTimeout(this.tm); const tick = () => { this.tm = setTimeout(tick, this.mode === 'cal' ? 350 : this.calm ? 150 : 80); const vw = this.video.videoWidth, vh = this.video.videoHeight; if (!vw || document.hidden) { this.t0 = Date.now(); return; } if (this.busy) { if (Date.now() - this.t0 > 9000) this._revive(); return; } this.t0 = Date.now();
      if (this.mode === 'cal' && !this.manual) { const s = Math.min(1, 1280 / Math.max(vw, vh)), W = Math.round(vw*s), H = Math.round(vh*s), im = this.grab(0, 0, vw, vh, W, H); this.busy = true; this.send({ t: 'cal', id: this.id, buf: im.data.buffer, W, H }); }
      if (this.mode === 'run') { if (vw !== this.vw || vh !== this.vh) return this.calibrate(); const r = this.reg, im = this.grab(r.x, r.y, r.w, r.h, r.W, r.H); this.busy = true; this.send({ t: 'f', buf: im.data.buffer, W: r.W, H: r.H }); } };
    tick(); let last = 0; const draw = t => { this.raf = requestAnimationFrame(draw); if (t - last > (this.calm && this.mode === 'run' ? 140 : 60)) { last = t; this.draw(); } }; this.raf = requestAnimationFrame(draw);
  }
  _recv(m) {
    if (m.t === 'ack') { this.busy = false; this.calm = m.calm; }
    if (m.t === 'cal') { this.busy = false; if (m.id !== this.id || this.mode !== 'cal') return; const vw = this.video.videoWidth, c = m.cam && V.Cam.from(m.cam).crop(0, 0, vw / m.W);
      if (this.manual) { this.quality = m.quality; if (c) { this.cam = c; this.manual = null; this.good = 3; } this.on.snap(!!c); return this.on.change(); }
      this.quality = m.quality; if (c && m.quality > .66) { this.cam = c.rotate(this.rot); this.good++; } else { this.good = 0; this.cam = null; } this.on.change(); }
    if (m.t === 'dart') { this.darts.push(m.d); if (m.len) this.len = m.len; this.on.dart(m.d); }
    if (m.t === 'out') { this.darts = []; this.on.takeout(); }
    if (m.t === 'state') { this.state = m.s; this.on.state(m.s); }
    if (m.t === 'cam') this.rc = V.Cam.from(m.cam);
    if (m.t === 'lost') { this.calibrate(); this.on.lost(); }
  }
  /* Auswertung antwortet nicht mehr (Handy hat sie im Hintergrund beendet): neu starten */
  async _revive() { if (this.rv) return; this.rv = true; try { this.w && this.w.terminate(); } catch (e) { /* egal */ } this.w = this.send = null; await this._worker(); this.busy = false; this.rv = false; if (this.mode !== 'off') { this.calibrate(); this.on.lost(); } }
  /* Zurück aus dem Hintergrund: läuft das Kamerabild wirklich noch? */
  async wake() { if (!this.stream) return; this._lock(); await this.video.play().catch(() => {}); const t = this.video.currentTime; await new Promise(r => setTimeout(r, 1500)); const tr = this.stream && this.stream.getVideoTracks()[0]; if (!this.stream || document.hidden || (tr && tr.readyState === 'live' && this.video.currentTime !== t)) return; const run = this.mode === 'run'; try { await this.start(this.device); if (run) this.on.lost(); } catch (e) { this.stop(); this.on.change(); } }
  turn(d) { this.rot = (this.rot + d + 20) % 20; if (this.cam) this.cam = this.cam.rotate(d); }
  /* Kalibrierung übernehmen und Würfe erkennen */
  run() { if (!this.cam) return false; this.vw = this.video.videoWidth; this.vh = this.video.videoHeight; this.reg = V.region(this.cam, this.vw, this.vh, 800); this.rc = this.cam.crop(this.reg.x, this.reg.y, this.reg.s); this.darts = []; this.manual = null; this.calm = false; this.mode = 'run'; this.send({ t: 'init', cam: this.rc.toJSON(), W: this.reg.W, H: this.reg.H, len: this.len }); this.on.change(); return true; }
  reset() { if (this.mode === 'run') { this.darts = []; this.state = 'start'; this.send({ t: 'reset' }); } }
  /* von Hand: vier Punkte auf der Außenkante des Doppelrings */
  static get PTS() { return [.5, 5.5, 10.5, 15.5].map(k => V.polar(170, k * V.SEG)); }
  manualStart() { const w = this.video.videoWidth, h = this.video.videoHeight, r = Math.min(w, h) * .36; this.manual = Eye.PTS.map(p => this.cam ? this.cam.P(...p) : [w/2 + p[0]/170*r, h/2 + p[1]/170*r]); this.mode = 'cal'; this.id++; this.busy = false; this.manualCam(); }
  manualCam() { this.cam = V.Cam.fromPoints(Eye.PTS, this.manual, this.video.videoWidth, this.video.videoHeight); }
  manualSnap() { const vw = this.video.videoWidth, vh = this.video.videoHeight, s = Math.min(1, 1280 / Math.max(vw, vh)), W = Math.round(vw*s), H = Math.round(vh*s), im = this.grab(0, 0, vw, vh, W, H); this.busy = true; this.send({ t: 'cal', id: this.id, cam: this.cam.crop(0, 0, s).toJSON(), buf: im.data.buffer, W, H }); }
  get info() { if (!this.cam) return null; const p = this.cam.pose; return { angle: p.angle, dist: p.dist, ppm: this.cam.ppm }; }
  draw() {
    const c = this.canvas; if (!c || !c.isConnected || !this.video.videoWidth) return; const vw = this.video.videoWidth, vh = this.video.videoHeight, run = this.mode === 'run', r = run ? this.reg : { x: 0, y: 0, w: vw, h: vh }, s = Math.min(1, 1000 / Math.max(r.w, r.h)), W = Math.round(r.w*s), H = Math.round(r.h*s);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } const g = c.getContext('2d'); g.drawImage(this.video, r.x, r.y, r.w, r.h, 0, 0, W, H); const cam = run ? this.rc && this.rc.crop(0, 0, W / r.W) : this.cam && this.cam.crop(0, 0, s); if (!cam) return;
    const path = (pts, close) => { g.beginPath(); pts.forEach(p => g.lineTo(...p)); if (close) g.closePath(); g.stroke(); }, seg = V.SEG; g.lineWidth = run ? 1 : 2; g.strokeStyle = run ? 'rgba(255,255,255,.35)' : 'rgba(255,255,255,.9)';
    for (const R of run ? [170] : [15.9, 99, 107, 162, 170]) path([...Array(72)].map((_, i) => cam.P(...V.polar(R, i * Math.PI / 36))), true);
    if (!run) { for (let i = 0; i < 20; i++) path([cam.P(...V.polar(15.9, (i-.5)*seg)), cam.P(...V.polar(170, (i-.5)*seg))]); g.font = `700 ${Math.max(18, 24*cam.ppm)}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; V.ORDER.forEach((n, i) => { if (i % 5) return; const p = cam.P(...V.polar(196, i*seg)); g.fillStyle = i ? '#fff' : '#ff3b41'; g.strokeStyle = '#000'; g.lineWidth = 5; g.strokeText(n, ...p); g.fillText(n, ...p); }); }
    if (run) this.darts.forEach((d, i) => { const p = cam.P(d.x, d.y); g.strokeStyle = '#000'; g.lineWidth = 6; g.beginPath(); g.arc(...p, 9, 0, 7); g.stroke(); g.strokeStyle = '#ff3b41'; g.lineWidth = 3; g.stroke(); });
    if (this.manual) this.manual.forEach(p => { g.strokeStyle = '#ff3b41'; g.lineWidth = 4; g.beginPath(); g.arc(p[0]*s, p[1]*s, 22, 0, 7); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(p[0]*s, p[1]*s, 3, 0, 7); g.fill(); });
  }
}
root.Eye = Eye;
})(window);
