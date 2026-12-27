// Synthesised sound: hand slaps on each surface, tag hits, and the forest and beach ambience.
export class Sound {
  constructor() {
    this.ctx = new (window.AudioContext || window.webkitAudioContext)(); this.out = this.ctx.createDynamicsCompressor(); this.out.connect(this.ctx.destination);
    const n = this.ctx.sampleRate * 2, b = this.noise = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }
  resume() { this.ctx.resume(); this.started = true; if (!this.stopAmbience) this.setMap(this.map || 'forest', this.world); }
  setMap(map, world) { this.map = map; this.world = world; if (!this.started) return; this.stopAmbience?.(); this.stopAmbience = map === 'beach' ? this.beach() : this.forest(); }
  // filtered noise with a gain envelope: [time, level] points
  hiss(pan, type, f0, f1, len, points, Q = 0.8) {
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.loop = true; f.type = type; f.Q.value = Q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + len); g.gain.setValueAtTime(0.0001, t); for (const [at, v] of points) g.gain.linearRampToValueAtTime(v, t + at); g.gain.linearRampToValueAtTime(0, t + len);
    s.connect(f).connect(g).connect(pan); s.start(t, Math.random() * 1.5); s.stop(t + len + 0.02);
  }
  tone(pan, type, freqs, len, level, delay = 0) {
    const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type; freqs.forEach((f, i) => (i ? o.frequency.exponentialRampToValueAtTime(f, t + len * i / (freqs.length - 1)) : o.frequency.setValueAtTime(f, t)));
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(level, t + Math.min(0.02, len * 0.2)); g.gain.exponentialRampToValueAtTime(0.0005, t + len); o.connect(g).connect(pan); o.start(t); o.stop(t + len + 0.02);
  }
  listener(p, f, u) {
    const l = this.ctx.listener;
    if (l.positionX) { l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z; l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; l.upX.value = u.x; l.upY.value = u.y; l.upZ.value = u.z; }
    else { l.setPosition(p.x, p.y, p.z); l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
  }
  at(p) { const n = new PannerNode(this.ctx, { panningModel: 'equalpower', refDistance: 1.5, rolloffFactor: 1.3, positionX: p.x, positionY: p.y, positionZ: p.z }); n.connect(this.out); return n; }
  env(g, v, len) { const t = this.ctx.currentTime; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0008, t + len); }
  tap(p, k = 0.5) {
    if (this.ctx.state !== 'running') return;
    const on = this.world?.surface(p), done = (pan) => setTimeout(() => pan.disconnect(), 900), r = 0.85 + Math.random() * 0.3;
    if (on === 'sand') { const n = this.at(p); this.hiss(n, 'lowpass', 1500 * r, 300, 0.17, [[0.012, 1.5 * k]]); this.hiss(n, 'highpass', 3200 * r, 5200, 0.13, [[0.02, 0.2 * k], [0.05, 0.06 * k], [0.07, 0.14 * k]]); this.tone(n, 'sine', [95 * r, 50], 0.08, 0.4 * k); return done(n); }
    if (on === 'water') { const n = this.at(p); this.hiss(n, 'bandpass', 2600 * r, 480, 0.42, [[0.015, 1.7 * k], [0.12, 0.6 * k]]); for (let i = 0; i < 4; i++) this.tone(n, 'sine', [420 + Math.random() * 500, 900 + Math.random() * 900], 0.05 + Math.random() * 0.04, 0.12 * k, 0.09 + i * 0.06 + Math.random() * 0.04); return done(n); }
    if (on === 'wood') { const n = this.at(p); this.hiss(n, 'lowpass', 2600 * r, 900, 0.035, [[0.003, 0.5 * k]]); this.tone(n, 'sine', [235 * r, 205 * r], 0.16, 0.6 * k); this.tone(n, 'triangle', [545 * r, 520 * r], 0.07, 0.22 * k); this.tone(n, 'sine', [110 * r, 90 * r], 0.12, 0.4 * k); return done(n); }
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), o = c.createOscillator(), h = c.createGain(), pan = this.at(p);
    s.buffer = this.noise; f.type = 'lowpass'; f.frequency.value = 700 + 1900 * k * (0.7 + Math.random() * 0.6); this.env(g, 0.55 * k, 0.09); s.connect(f).connect(g).connect(pan); s.start(t, Math.random(), 0.12);
    o.frequency.setValueAtTime(150 + Math.random() * 40, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.09); this.env(h, 0.7 * k, 0.12); o.connect(h).connect(pan); o.start(t); o.stop(t + 0.14); o.onended = () => pan.disconnect();
  }
  key(p) { if (this.ctx.state !== 'running') return; const n = this.at(p); this.hiss(n, 'bandpass', 3400, 1800, 0.03, [[0.002, 0.7]], 2); this.tone(n, 'square', [1150, 900], 0.045, 0.08); setTimeout(() => n.disconnect(), 300); }
  alarm() { if (this.ctx.state === 'running') for (const d of [0, 0.32, 0.64]) this.tone(this.out, 'square', [520, 740], 0.24, 0.07, d); }
  cheer() { if (this.ctx.state === 'running') [523, 659, 784, 1047].forEach((f, i) => this.tone(this.out, 'triangle', [f, f], 0.3, 0.16, i * 0.11)); }
  burn(p) { if (this.ctx.state !== 'running') return; const n = this.at(p); this.hiss(n, 'highpass', 5200, 1400, 1.3, [[0.03, 0.8], [0.5, 0.3]]); this.tone(n, 'sawtooth', [210, 60], 0.5, 0.35); setTimeout(() => n.disconnect(), 2000); }
  lava(level) { // a low bubbling roar, louder the closer you are
    if (!this.started) return; const c = this.ctx;
    if (!this.roar) { if (level <= 0) return; const s = c.createBufferSource(), f = c.createBiquadFilter(), g = this.roar = c.createGain(), l = c.createOscillator(), d = c.createGain(); s.buffer = this.noise; s.loop = true; s.playbackRate.value = 0.35; f.type = 'lowpass'; f.frequency.value = 210; l.frequency.value = 2.3; d.gain.value = 70; l.connect(d).connect(f.frequency); g.gain.value = 0; s.connect(f).connect(g).connect(this.out); s.start(); l.start(); }
    this.roar.gain.setTargetAtTime(level * 0.55, c.currentTime, 0.3);
  }
  tagged(p) {
    if (this.ctx.state !== 'running') return;
    const c = this.ctx, t = c.currentTime, pan = this.at(p);
    for (const [f, d] of [[392, 0], [262, 0.09], [196, 0.18]]) { const o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + d); g.gain.linearRampToValueAtTime(0.4, t + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0008, t + d + 0.3); o.connect(g).connect(pan); o.start(t + d); o.stop(t + d + 0.32); }
  }
  forest() {
    let timer; const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
    s.buffer = this.noise; s.loop = true; f.type = 'lowpass'; f.frequency.value = 420; g.gain.value = 0.045; lfo.frequency.value = 0.09; lg.gain.value = 0.02; lfo.connect(lg).connect(g.gain); lfo.start(); s.connect(f).connect(g).connect(this.out); s.start();
    const bird = () => {
      timer = setTimeout(bird, 2500 + Math.random() * 7000); if (c.state !== 'running') return;
      const a = Math.random() * 6.28, pan = this.at({ x: Math.cos(a) * 14, y: 11, z: Math.sin(a) * 14 }), n = 2 + ((Math.random() * 5) | 0), base = 2300 + Math.random() * 1900;
      for (let i = 0; i < n; i++) { const t = c.currentTime + i * (0.1 + Math.random() * 0.05), o = c.createOscillator(), v = c.createGain(); o.frequency.setValueAtTime(base * (1 + Math.random() * 0.2), t); o.frequency.exponentialRampToValueAtTime(base * (0.75 + Math.random() * 0.6), t + 0.07); v.gain.setValueAtTime(0.0001, t); v.gain.linearRampToValueAtTime(0.28, t + 0.015); v.gain.exponentialRampToValueAtTime(0.0005, t + 0.085); o.connect(v).connect(pan); o.start(t); o.stop(t + 0.1); }
      setTimeout(() => pan.disconnect(), 3000);
    }; bird();
    return () => { clearTimeout(timer); s.stop(); lfo.stop(); g.disconnect(); };
  }
  beach() { // surf rolling in along the shore, sea wind, gulls overhead and a bell on the buoy line
    const c = this.ctx, nodes = [], timers = new Set(), out = c.createGain(); out.gain.setValueAtTime(0, c.currentTime); out.gain.linearRampToValueAtTime(0.42, c.currentTime + 2); out.connect(this.out);
    const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); };
    const place = (x, y, z, ref) => { const n = new PannerNode(c, { panningModel: 'equalpower', refDistance: ref, rolloffFactor: 1, positionX: x, positionY: y, positionZ: z }); n.connect(out); return n; };
    const loop = (type, hz, level, to, rate) => { const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.loop = true; s.playbackRate.value = rate; f.type = type; f.frequency.value = hz; g.gain.value = level; s.connect(f).connect(g).connect(to); s.start(0, Math.random() * 2); nodes.push(s); return g; };
    loop('lowpass', 260, 0.05, out, 0.7); // far-off rumble
    const gust = loop('bandpass', 700, 0.012, out, 0.9), lfo = c.createOscillator(), depth = c.createGain(); lfo.frequency.value = 0.07; depth.gain.value = 0.009; lfo.connect(depth).connect(gust.gain); lfo.start(); nodes.push(lfo);
    [-28, 0, 28].forEach((x, i) => { // each stretch of shore breaks in its own time: swell, crash, then the hiss of water running back
      const shore = place(x, 0, -17, 9), wave = () => {
        const size = 0.6 + Math.random() * 0.5; later(wave, 5200 + Math.random() * 3600); if (c.state !== 'running') return;
        this.hiss(shore, 'lowpass', 240, 950, 4.2, [[1.5, 0.22 * size], [2.1, 0.6 * size], [2.9, 0.26 * size]]); this.hiss(shore, 'highpass', 2100, 4600, 5.6, [[1.8, 0.004], [2.3, 0.11 * size], [3.6, 0.06 * size]]);
      }; later(wave, i * 1700 + 100);
    });
    const gull = () => {
      later(gull, 4000 + Math.random() * 9000); if (c.state !== 'running') return;
      const flock = this.world?.gulls?.() || [], p = flock[(Math.random() * flock.length) | 0] || { x: 0, y: 14, z: -10 }, n = place(p.x, p.y, p.z, 7), f = c.createBiquadFilter(), calls = 1 + ((Math.random() * 5) | 0), hz = 950 + Math.random() * 250;
      f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.9; f.connect(n);
      for (let i = 0; i < calls; i++) { const len = i ? 0.24 : 0.5, k = 1 - i * 0.03; this.tone(f, 'sawtooth', [hz * 0.8 * k, hz * 1.5 * k, hz * 1.35 * k, hz * 0.85 * k], len, 0.26, i ? 0.42 + i * 0.3 : 0); }
      later(() => n.disconnect(), 4000);
    }; later(gull, 1500);
    const bell = () => { later(bell, 11000 + Math.random() * 16000); if (c.state !== 'running') return; const n = place(20, 0.5, -37, 8); for (const d of [0, 0.75]) for (const [m, v] of [[1, 0.2], [2.41, 0.1], [3.9, 0.05]]) this.tone(n, 'sine', [618 * m, 616 * m], 2.6 / m ** 0.5, d ? v * 0.5 : v, d); later(() => n.disconnect(), 5000); }; later(bell, 6000);
    return () => { for (const id of timers) clearTimeout(id); out.gain.cancelScheduledValues(c.currentTime); out.gain.setTargetAtTime(0, c.currentTime, 0.2); setTimeout(() => { nodes.forEach((n) => n.stop()); out.disconnect(); }, 1200); };
  }
}
