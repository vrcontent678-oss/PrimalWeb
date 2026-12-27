// Everyone in the room: poses, looks, and the tag / infection rules.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { EV } from './net.js';
import { Avatar } from './avatar.js';

const POS = 200, ROT = 32767, now = () => performance.now() / 1000;
const TAG_REACH = 0.42, NO_TAG_BACK = 2.5;

// 21 int16: head, left hand, right hand as position + rotation.
export function packPose(p) {
  const a = new Int16Array(21); let i = 0;
  for (const [v, q] of [[p.head, p.headQ], [p.hand[0], p.handQ[0]], [p.hand[1], p.handQ[1]]]) { a[i++] = v.x * POS; a[i++] = v.y * POS; a[i++] = v.z * POS; a[i++] = q.x * ROT; a[i++] = q.y * ROT; a[i++] = q.z * ROT; a[i++] = q.w * ROT; }
  return new Uint8Array(a.buffer);
}
function unpack(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== 42) return null;
  const a = new Int16Array(bytes.slice().buffer), out = { t: now(), v: [], q: [] };
  for (let i = 0; i < 21; i += 7) {
    out.v.push(new THREE.Vector3(a[i] / POS, a[i + 1] / POS, a[i + 2] / POS));
    const q = new THREE.Quaternion(a[i + 3] / ROT, a[i + 4] / ROT, a[i + 5] / ROT, a[i + 6] / ROT); if (q.lengthSq() < 0.1) q.identity(); out.q.push(q.normalize());
  }
  return out;
}
const cleanName = (s) => String(s ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 14) || 'Gorilla';

export class Game {
  constructor({ scene, net, voice, sound, shells }) {
    Object.assign(this, { scene, net, voice, sound, shells, players: new Map(), me: { name: 'Gorilla', hue: 30, playing: false }, it: [], mode: 'wait', since: 0, onChange: () => {}, onTagged: () => {} });
    this.sent = 0; this.tick = 0; this.lastReport = 0; this.pose = null;
    net.onJoin = (id) => { this.players.set(id, this.players.get(id) || { id, name: '…', hue: 30, playing: false, snaps: [], avatar: null }); this.hello(id); voice.connect(id); if (net.isMaster) this.net.send(EV.GAME, this.state(), id); this.onChange(); };
    net.onLeave = (id) => { const p = this.players.get(id); p?.avatar?.dispose(); this.players.delete(id); voice.close(id); this.onChange(); };
    net.on(EV.HELLO, (id, m) => {
      const p = this.players.get(id); if (!p) return;
      p.name = cleanName(m.n); p.hue = Math.min(360, Math.max(0, Number(m.h) || 0)); p.playing = !!m.p;
      if (p.playing && !p.avatar) p.avatar = new Avatar(scene, { hue: p.hue, name: p.name, shells });
      if (!p.playing && p.avatar) { p.avatar.dispose(); p.avatar = null; p.snaps = []; }
      p.avatar?.setLook(p.hue, p.name); this.paint(); this.onChange();
    });
    net.on(EV.POSE, (id, b) => { const p = this.players.get(id), s = p?.avatar && unpack(b); if (!s) return; p.snaps.push(s); if (p.snaps.length > 12) p.snaps.shift(); });
    net.on(EV.GAME, (id, m) => { if (!Array.isArray(m.it) || net.isMaster) return; const was = this.isIt(net.id); this.it = m.it.map(Number); this.mode = m.mode === 'infection' ? 'infection' : m.mode === 'tag' ? 'tag' : 'wait'; this.applied(was); });
    net.on(EV.TAG, (id, m) => { if (net.isMaster) this.judge(id, Number(m.t)); });
    net.on(EV.TAP, (id, m) => { const p = this.players.get(id); if (p?.avatar) sound.tap(p.avatar.pose.hand[m.h ? 1 : 0], Math.min(1, Math.max(0, Number(m.k) || 0))); });
  }
  hello(to) { this.net.send(EV.HELLO, { n: this.me.name, h: this.me.hue, p: this.me.playing }, to); }
  setMe(o) { Object.assign(this.me, o); this.me.name = cleanName(this.me.name); this.hello(); this.onChange(); }
  state() { return { it: this.it, mode: this.mode }; }
  isIt(id) { return this.it.includes(id); }
  playingIds() { const l = [...this.players.values()].filter((p) => p.playing).map((p) => p.id); if (this.me.playing) l.push(this.net.id); return l; }
  nameOf(id) { return id === this.net.id ? this.me.name : this.players.get(id)?.name ?? '?'; }
  position(id) { return id === this.net.id ? this.pose : this.players.get(id)?.avatar?.pose; }

  paint() { for (const p of this.players.values()) p.avatar?.setIt(this.isIt(p.id)); }
  applied(was) { this.paint(); this.since = now(); if (!was && this.me.playing && this.isIt(this.net.id)) this.onTagged(); this.onChange(); }
  publish(it, mode) { const was = this.isIt(this.net.id); this.it = it; this.mode = mode; this.applied(was); this.net.send(EV.GAME, this.state()); }

  // Runs only on the room's master client.
  judge(from, to) {
    const ids = this.playingIds();
    if (!this.isIt(from) || this.isIt(to) || !ids.includes(from) || !ids.includes(to)) return;
    const a = this.position(from), b = this.position(to);
    if (!a || !b || a.head.distanceTo(b.head) > 3.5) return;
    if (this.mode === 'infection') this.publish([...this.it, to], 'infection');
    else if (now() - this.since > NO_TAG_BACK || this.prev !== to) { this.prev = from; this.publish([to], 'tag'); }
  }
  referee() {
    const ids = this.playingIds(), it = this.it.filter((i) => ids.includes(i));
    if (ids.length < 2) { if (this.mode !== 'wait') this.publish([], 'wait'); return; }
    const mode = ids.length >= CONFIG.infectionPlayers ? 'infection' : 'tag', pick = () => ids[(Math.random() * ids.length) | 0];
    if (!it.length) return this.publish([pick()], mode);
    if (mode !== this.mode) return this.publish(mode === 'tag' ? [it[0]] : it, mode);
    if (it.length === ids.length) { if (now() - this.since > 4) this.publish([pick()], mode); return; } // everyone caught: new round
    if (it.length !== this.it.length) this.publish(it, mode);
  }

  update(dt, pose) {
    this.pose = this.me.playing ? pose : null; const t = now();
    if (this.pose) {
      const n = this.playingIds().length, rate = n <= 4 ? 20 : n <= 7 ? 14 : 10; // stays inside Photon's per-room message budget
      if (t - this.sent > 1 / rate) { this.sent = t; this.net.send(EV.POSE, packPose(this.pose)); }
    }
    for (const p of this.players.values()) {
      const av = p.avatar; let mouth = 0;
      if (av && p.snaps.length) {
        const s = p.snaps, gap = s.length > 1 ? (s.at(-1).t - s[0].t) / (s.length - 1) : 0.05, at = t - Math.min(0.3, gap * 1.8 + 0.02);
        let i = s.length - 1; while (i > 0 && s[i - 1].t > at) i--;
        const b = s[i], a = s[Math.max(0, i - 1)], k = b.t > a.t ? THREE.MathUtils.clamp((at - a.t) / (b.t - a.t), 0, 1.25) : 1, far = a.v[0].distanceTo(b.v[0]) > 4;
        const mix = (v, q, j) => { if (far) { v.copy(b.v[j]); q.copy(b.q[j]); } else { v.lerpVectors(a.v[j], b.v[j], k); q.slerpQuaternions(a.q[j], b.q[j], Math.min(1, k)); } };
        mix(av.pose.head, av.pose.headQ, 0); mix(av.pose.hand[0], av.pose.handQ[0], 1); mix(av.pose.hand[1], av.pose.handQ[1], 2);
        av.group.visible = true; mouth = this.voice.update(p.id, av.pose.head); av.mouth += (mouth - av.mouth) * 0.4; av.update(dt);
      } else { if (av) av.group.visible = false; mouth = this.voice.update(p.id, null); }
      p.talking = mouth > 0.12;
    }
    if (this.pose && this.isIt(this.net.id) && t - this.lastReport > 0.3) this.reach(t);
    if (this.net.connected && this.net.isMaster && t - this.tick > 0.5) { this.tick = t; this.referee(); }
  }
  reach(t) { // my hands against everyone's head and chest
    for (const p of this.players.values()) {
      if (!p.avatar || this.isIt(p.id) || !p.snaps.length) continue;
      const h = p.avatar.pose.head, chest = h.clone(); chest.y -= 0.35;
      if (this.pose.hand.some((v) => v.distanceTo(h) < TAG_REACH || v.distanceTo(chest) < TAG_REACH)) {
        this.lastReport = t; this.sound.tagged(h);
        if (this.net.isMaster) this.judge(this.net.id, p.id); else this.net.send(EV.TAG, { t: p.id }); return;
      }
    }
  }
}
