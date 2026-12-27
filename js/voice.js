// Spatial voice chat over WebRTC. Photon only carries the connection handshake.
import { CONFIG } from './config.js';
import { EV } from './net.js';

export class Voice {
  constructor(net, audio) { this.net = net; this.audio = audio; this.peers = new Map(); this.track = null; this.muted = false; net.on(EV.SIGNAL, (from, m) => this.signal(from, m).catch((e) => console.warn('Voice handshake', e))); }

  get live() { return !!this.track && !this.muted; }

  async enableMic() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone needs an https:// page');
    const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    this.track = s.getAudioTracks()[0]; this.track.enabled = !this.muted;
    this.track.addEventListener('ended', () => { this.track = null; this.attach(); });
    this.attach();
  }
  attach() { for (const p of this.peers.values()) p.sender?.replaceTrack(this.track).catch(() => {}); }
  async toggle() { if (!this.track) { this.muted = false; await this.enableMic(); } else { this.muted = !this.muted; this.track.enabled = !this.muted; } return this.live; }

  // The lower id always makes the offer, so the two sides never collide.
  connect(id) { if (!this.peers.has(id) && this.net.id < id) this.offer(this.open(id)); }

  open(id) {
    this.close(id);
    const pc = new RTCPeerConnection({ iceServers: CONFIG.iceServers }), p = { id, pc, queue: [], sender: null, tries: 0 };
    this.peers.set(id, p);
    pc.onicecandidate = (e) => { if (e.candidate) this.net.send(EV.SIGNAL, { ice: e.candidate.toJSON() }, id); };
    pc.ontrack = (e) => this.play(p, e.track);
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' && this.net.id < id && p.tries++ < 4) this.offer(p, true); };
    return p;
  }
  async offer(p, restart = false) {
    if (!p.sender) p.sender = p.pc.addTransceiver(this.track || 'audio', { direction: 'sendrecv' }).sender;
    await p.pc.setLocalDescription(await p.pc.createOffer({ iceRestart: restart }));
    this.net.send(EV.SIGNAL, { sdp: p.pc.localDescription.toJSON() }, p.id);
  }
  async signal(from, m) {
    let p = this.peers.get(from);
    if (m.sdp?.type === 'offer') {
      if (this.net.id < from) return;
      if (!p || p.pc.signalingState === 'closed') p = this.open(from);
      await p.pc.setRemoteDescription(m.sdp);
      const t = p.pc.getTransceivers()[0]; t.direction = 'sendrecv'; p.sender = t.sender; await t.sender.replaceTrack(this.track);
      await p.pc.setLocalDescription(await p.pc.createAnswer());
      this.net.send(EV.SIGNAL, { sdp: p.pc.localDescription.toJSON() }, from);
    } else if (m.sdp?.type === 'answer' && p) await p.pc.setRemoteDescription(m.sdp);
    else if (m.ice && p) { if (!p.pc.remoteDescription) { p.queue.push(m.ice); return; } await p.pc.addIceCandidate(m.ice).catch(() => {}); return; }
    if (p) for (const c of p.queue.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
  }

  play(p, track) {
    const ctx = this.audio.ctx, stream = new MediaStream([track]);
    p.el = new Audio(); p.el.srcObject = stream; p.el.muted = true; p.el.play().catch(() => {}); // Chrome only decodes remote audio that an element plays
    p.src = ctx.createMediaStreamSource(stream);
    p.meter = ctx.createAnalyser(); p.meter.fftSize = 256; p.buf = new Uint8Array(128);
    p.pan = new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 2, rolloffFactor: 1.1, maxDistance: 80 });
    p.flat = ctx.createGain(); p.flat.gain.value = 0;
    p.src.connect(p.meter); p.src.connect(p.pan).connect(this.audio.out); p.src.connect(p.flat).connect(this.audio.out);
  }

  // Gorillas speak from their mouth; spectators have no body, so they are heard everywhere, quietly.
  update(id, position) {
    const p = this.peers.get(id); if (!p?.meter) return 0;
    p.flat.gain.value = position ? 0 : 0.6;
    if (position) { p.pan.positionX.value = position.x; p.pan.positionY.value = position.y; p.pan.positionZ.value = position.z; }
    else p.pan.positionY.value = -1e5;
    p.meter.getByteTimeDomainData(p.buf); let s = 0; for (const b of p.buf) s += (b - 128) ** 2;
    return Math.min(1, Math.sqrt(s / p.buf.length) / 18);
  }
  close(id) { const p = this.peers.get(id); if (!p) return; p.pc.close(); p.src?.disconnect(); p.pan?.disconnect(); p.flat?.disconnect(); if (p.el) p.el.srcObject = null; this.peers.delete(id); }
}
