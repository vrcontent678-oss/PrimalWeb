// Everyone in the room: poses, looks, and the rules of each game mode.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { EV } from './net.js';
import { Avatar } from './avatar.js';

export const RULES = { casual: 'Casual', infection: 'Infection', lava: 'Floor is Lava' };

const POS = 200, ROT = 32767, now = () => performance.now() / 1000;
const TAG_REACH = 0.42;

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
    Object.assign(this, { scene, net, voice, sound, shells, players: new Map(), me: { name: 'Gorilla', hue: 30, playing: false }, it: [], mode: 'wait', rule: 'infection', last: 0, n: 0, start: 0, lava: { from: -4, to: 4 }, lavaY: -99, onRound: () => {}, onTagged: () => {} });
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
    net.on(EV.GAME, (id, m) => { if (Array.isArray(m.it) && !net.isMaster) this.take(m); });
    net.on(EV.BURN, (id) => { if (net.isMaster) this.burned(id); });
    net.on(EV.TAG, (id, m) => { if (net.isMaster) this.judge(id, Number(m.t)); });
    net.on(EV.TAP, (id, m) => { const p = this.players.get(id); if (p?.avatar) sound.tap(p.avatar.pose.hand[m.h ? 1 : 0], Math.min(1, Math.max(0, Number(m.k) || 0))); });
  }
  hello(to) { this.net.send(EV.HELLO, { n: this.me.name, h: this.me.hue, p: this.me.playing }, to); }
  setMe(o) { Object.assign(this.me, o); this.me.name = cleanName(this.me.name); this.hello(); this.onChange(); }
  state() { return { it: this.it, mode: this.mode, rule: this.rule, last: this.last, n: this.n, age: now() - this.start }; }
  reset() { this.it = []; this.mode = 'wait'; this.last = 0; this.start = now(); this.lavaY = -99; }
  isIt(id) { return this.it.includes(id); }
  playingIds() { const l = [...this.players.values()].filter((p) => p.playing).map((p) => p.id); if (this.me.playing) l.push(this.net.id); return l; }
  nameOf(id) { return id === this.net.id ? this.me.name : this.players.get(id)?.name ?? '?'; }
  headOf(id) { return id === this.net.id ? this.pose?.head : this.players.get(id)?.snaps.at(-1)?.v[0]; }

  paint() { for (const p of this.players.values()) p.avatar?.setIt(this.isIt(p.id)); }
  take(m) {
    const was = this.isIt(this.net.id), mode = Object.hasOwn(RULES, m.mode) || m.mode === 'over' ? m.mode : 'wait', fresh = m.n !== this.n || mode !== this.mode;
    this.it = m.it.map(Number); this.mode = mode; this.last = Number(m.last) || 0; this.n = Number(m.n) || 0; if (Object.hasOwn(RULES, m.rule)) this.rule = m.rule;
    if (fresh) this.start = now() - (Number(m.age) || 0); // rounds are timed from here on every machine
    this.paint(); if (fresh) this.onRound(mode); if (!was && this.me.playing && this.isIt(this.net.id)) this.onTagged(); this.onChange();
  }
  publish(it, mode, fresh = false) { this.take({ ...this.state(), it, mode, n: fresh ? this.n + 1 : this.n, age: fresh ? 0 : now() - this.start }); this.net.send(EV.GAME, this.state()); }
  setRule(rule) { this.rule = rule; this.first = 0; this.publish([], 'wait', true); }

  // These run only on the room's master client.
  judge(from, to) {
    const ids = this.playingIds();
    if (this.mode !== 'infection' || !this.isIt(from) || this.isIt(to) || !ids.includes(from) || !ids.includes(to)) return;
    const a = this.headOf(from), b = this.headOf(to);
    if (!a || !b || a.distanceTo(b) > 3.5) return;
    const it = [...this.it, to]; if (ids.every((i) => it.includes(i))) { this.last = to; this.publish(it, 'over', true); } else this.publish(it, 'infection');
  }
  burned(id) { if (this.mode === 'lava' && !this.isIt(id) && this.playingIds().includes(id)) this.publish([...this.it, id], 'lava'); }
  begin(ids) {
    if (this.rule === 'lava') return this.publish([], 'lava', true);
    const l = ids.filter((i) => i !== this.first); this.first = l[(Math.random() * l.length) | 0]; this.publish([this.first], 'infection', true); // never the same starter twice
  }
  // Called from a timer, not the frame loop, so rounds go on while the host's tab is in the background.
  referee() {
    if (!this.net.connected || !this.net.isMaster || now() - this.tick < 0.5) return; this.tick = now();
    const ids = this.playingIds(), it = this.it.filter((i) => ids.includes(i)), age = now() - this.start;
    if (this.rule === 'casual') { if (this.mode !== 'casual') this.publish([], 'casual', true); return; }
    if (ids.length < (this.rule === 'infection' ? 2 : 1)) { if (this.mode !== 'wait') this.publish([], 'wait', true); return; }
    if (this.mode === 'over') { if (age > CONFIG.roundBreak) this.begin(ids); return; }
    if (this.mode !== this.rule) return this.begin(ids);
    if (this.rule === 'infection') { if (!it.length) return this.begin(ids); if (it.length === ids.length) { this.last = 0; return this.publish(it, 'over', true); } } // the last survivor left
    else { const left = ids.filter((i) => !it.includes(i)); if (!left.length || (ids.length > 1 && left.length === 1) || age > CONFIG.lavaCountdown + CONFIG.lavaRound) { this.last = left.length === 1 ? left[0] : 0; return this.publish(it, 'over', true); } }
    if (it.length !== this.it.length) this.publish(it, this.mode);
  }

  // Height of the lava: under the map until the countdown ends, then rising for most of the round.
  flow(dt) {
    const { from, to } = this.lava, k = (now() - this.start - CONFIG.lavaCountdown) / (CONFIG.lavaRound * 0.75), goal = this.mode === 'lava' && k > 0 ? from + (to - from) * Math.min(1, k) : from;
    this.lavaY = Math.max(from, this.lavaY) + THREE.MathUtils.clamp(goal - Math.max(from, this.lavaY), -5 * dt, 3 * dt);
    if (this.mode !== 'lava' || !this.pose || k <= 0 || this.isIt(this.net.id) || now() - this.lastReport < 0.5) return;
    if (this.pose.hand.some((h) => h.y - 0.05 < this.lavaY) || this.pose.head.y - 0.5 < this.lavaY) { this.lastReport = now(); if (this.net.isMaster) this.burned(this.net.id); else this.net.send(EV.BURN, {}); }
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
    this.flow(dt);
    if (this.pose && this.mode === 'infection' && this.isIt(this.net.id) && t - this.lastReport > 0.3) this.reach(t);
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
