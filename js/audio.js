// Synthesised sound: hand slaps, tag hits, wind and birds.
export class Sound {
  constructor() {
    this.ctx = new (window.AudioContext || window.webkitAudioContext)(); this.out = this.ctx.createDynamicsCompressor(); this.out.connect(this.ctx.destination);
    const n = this.ctx.sampleRate * 2, b = this.noise = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }
  resume() { this.ctx.resume(); if (!this.amb) this.ambience(); }
  listener(p, f, u) {
    const l = this.ctx.listener;
    if (l.positionX) { l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z; l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; l.upX.value = u.x; l.upY.value = u.y; l.upZ.value = u.z; }
    else { l.setPosition(p.x, p.y, p.z); l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
  }
  at(p) { const n = new PannerNode(this.ctx, { panningModel: 'equalpower', refDistance: 1.5, rolloffFactor: 1.3, positionX: p.x, positionY: p.y, positionZ: p.z }); n.connect(this.out); return n; }
  env(g, v, len) { const t = this.ctx.currentTime; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0008, t + len); }
  tap(p, k = 0.5) {
    if (this.ctx.state !== 'running') return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), o = c.createOscillator(), h = c.createGain(), pan = this.at(p);
    s.buffer = this.noise; f.type = 'lowpass'; f.frequency.value = 700 + 1900 * k * (0.7 + Math.random() * 0.6); this.env(g, 0.55 * k, 0.09); s.connect(f).connect(g).connect(pan); s.start(t, Math.random(), 0.12);
    o.frequency.setValueAtTime(150 + Math.random() * 40, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.09); this.env(h, 0.7 * k, 0.12); o.connect(h).connect(pan); o.start(t); o.stop(t + 0.14); o.onended = () => pan.disconnect();
  }
  tagged(p) {
    if (this.ctx.state !== 'running') return;
    const c = this.ctx, t = c.currentTime, pan = this.at(p);
    for (const [f, d] of [[392, 0], [262, 0.09], [196, 0.18]]) { const o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + d); g.gain.linearRampToValueAtTime(0.4, t + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0008, t + d + 0.3); o.connect(g).connect(pan); o.start(t + d); o.stop(t + d + 0.32); }
  }
  ambience() {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = this.amb = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
    s.buffer = this.noise; s.loop = true; f.type = 'lowpass'; f.frequency.value = 420; g.gain.value = 0.045; lfo.frequency.value = 0.09; lg.gain.value = 0.02; lfo.connect(lg).connect(g.gain); lfo.start(); s.connect(f).connect(g).connect(this.out); s.start();
    const bird = () => {
      setTimeout(bird, 2500 + Math.random() * 7000); if (c.state !== 'running') return;
      const a = Math.random() * 6.28, pan = this.at({ x: Math.cos(a) * 14, y: 11, z: Math.sin(a) * 14 }), n = 2 + ((Math.random() * 5) | 0), base = 2300 + Math.random() * 1900;
      for (let i = 0; i < n; i++) { const t = c.currentTime + i * (0.1 + Math.random() * 0.05), o = c.createOscillator(), v = c.createGain(); o.frequency.setValueAtTime(base * (1 + Math.random() * 0.2), t); o.frequency.exponentialRampToValueAtTime(base * (0.75 + Math.random() * 0.6), t + 0.07); v.gain.setValueAtTime(0.0001, t); v.gain.linearRampToValueAtTime(0.28, t + 0.015); v.gain.exponentialRampToValueAtTime(0.0005, t + 0.085); o.connect(v).connect(pan); o.start(t); o.stop(t + 0.1); }
      setTimeout(() => pan.disconnect(), 3000);
    }; bird();
  }
}
