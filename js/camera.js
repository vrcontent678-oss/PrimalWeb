// The camera mod: filming modes, path shots, photos and clips, and the tablet you hold in VR.
import * as THREE from 'three';
import { Touch } from './touch.js';

export const MODES = [
  ['free', 'Free'], ['eyes', 'Eyes'], ['third', 'Third person'], ['selfie', 'Selfie'],
  ['orbit', 'Orbit'], ['top', 'Top down'], ['tripod', 'Tripod'], ['path', 'Path'],
];
const VR_MODES = [['held', 'Handheld'], ...MODES.filter(([m]) => !['free', 'tripod', 'path'].includes(m))];
const DEFAULTS = { mode: 'free', fov: 68, distance: 2.2, height: 0.45, side: 0, smooth: 0.55, roll: 0, spin: 18, duration: 10, level: false, walls: true, loop: true };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), clamp = THREE.MathUtils.clamp;
const look = (from, to, out, up = UP) => out.setFromRotationMatrix(new THREE.Matrix4().lookAt(from, to, up));

export class CameraMod {
  constructor(shot, collision) {
    this.shot = shot; this.world = collision; this.target = null; this.points = []; this.spinAngle = 0; this.dYaw = 0; this.dPitch = 0; this.clock = 0; this.flip = false;
    this.pos = V(); this.quat = new THREE.Quaternion(); this.snap = true; this.yaw = 0; this.tablet = null; this.onChange = () => {};
    let saved = {}; try { saved = JSON.parse(localStorage.getItem('primalweb-camera') || '{}'); } catch { /* start fresh */ }
    this.s = { ...DEFAULTS }; for (const k in DEFAULTS) if (typeof saved[k] === typeof DEFAULTS[k]) this.s[k] = saved[k];
    this.s.mode = 'free';
  }
  set(k, v) { this.s[k] = v; localStorage.setItem('primalweb-camera', JSON.stringify(this.s)); this.onChange(); }
  setMode(m) { if (m === this.s.mode) return; this.dYaw = this.dPitch = 0; this.clock = 0; this.snap = m === 'path'; this.pos.copy(this.shot.position); this.quat.copy(this.shot.quaternion); this.set('mode', m); }
  drag(dx, dy) { if (!['third', 'orbit', 'selfie'].includes(this.s.mode)) return false; this.dYaw -= dx; this.dPitch = clamp(this.dPitch + dy, -1.1, 1.1); return true; }
  zoom(delta) { if (this.s.mode === 'free') return false; if (['third', 'orbit', 'selfie', 'top'].includes(this.s.mode)) this.set('distance', clamp(this.s.distance * Math.exp(delta * 0.0012), 0.6, 15)); else this.set('fov', clamp(this.s.fov + delta * 0.02, 20, 110)); return true; }

  addPoint() { this.points.push({ p: this.shot.position.clone(), q: this.shot.quaternion.clone(), fov: this.s.fov }); this.onChange(); }
  clearPoints() { this.points.length = 0; if (this.s.mode === 'path') this.setMode('free'); else this.onChange(); }

  // Places the shot camera. `who` is { head, headQ } or null when nobody is playing.
  update(dt, who) {
    const s = this.s, cam = this.shot; let fov = s.fov, k = 1 - Math.exp(-dt * THREE.MathUtils.lerp(32, 2, s.smooth));
    if (s.mode === 'free') { if (s.roll) cam.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), s.roll * Math.PI / 180)); this.lens(fov); return; }
    const map = !who, head = map ? V(0, 5, 0) : who.head, dist = map ? s.distance * 6 : s.distance, p = V(), q = new THREE.Quaternion();
    const f = map ? V(0, 0, -1) : V(0, 0, -1).applyQuaternion(who.headQ); if (Math.hypot(f.x, f.z) > 0.2) this.yaw = Math.atan2(-f.x, -f.z);

    if (s.mode === 'held' && this.tablet) { q.copy(this.tablet.quaternion); if (this.flip) q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.PI)); p.copy(this.tablet.position).add(V(0, 0.045, -0.05).applyQuaternion(q)); k = 1 - Math.exp(-dt * THREE.MathUtils.lerp(60, 7, s.smooth)); }
    else if (s.mode === 'path') {
      if (this.points.length < 2) { this.setMode('free'); return; }
      this.clock += dt; let t = this.clock / Math.max(1, s.duration); t = s.loop ? t % 1 : Math.min(1, t);
      const pts = this.points, n = pts.length, x = t * (s.loop ? n : n - 1), i = Math.min(Math.floor(x), s.loop ? n - 1 : n - 2), b = pts[(i + 1) % n], e = x - i;
      new THREE.CatmullRomCurve3(pts.map((o) => o.p), s.loop, 'catmullrom').getPoint(t, p); q.slerpQuaternions(pts[i].q, b.q, e * e * (3 - 2 * e)); fov = THREE.MathUtils.lerp(pts[i].fov, b.fov, e);
      cam.position.copy(p); cam.quaternion.copy(q); this.lens(fov); return;
    } else if (s.mode === 'tripod') { p.copy(this.pos); if (map) q.copy(this.quat); else look(p, head, q); k = who ? k : 0; }
    else if (s.mode === 'eyes' && !map) { q.copy(who.headQ); p.copy(head).add(V(0, 0.02, -0.12).applyQuaternion(q)); k = 1 - Math.exp(-dt * THREE.MathUtils.lerp(60, 7, s.smooth)); }
    else if (s.mode === 'top') { p.copy(head); p.y += 2.5 + dist * 1.6; look(p, head, q, V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))); }
    else { // third person, selfie and orbit all circle the head
      if (s.mode === 'orbit' || map) this.spinAngle += dt * s.spin * Math.PI / 180;
      const a = (s.mode === 'orbit' || map ? this.spinAngle : this.yaw + (s.mode === 'selfie' ? Math.PI : 0)) + this.dYaw, up = clamp(Math.atan2(s.height, dist) + this.dPitch, -1.4, 1.4);
      const dir = V(Math.sin(a) * Math.cos(up), Math.sin(up), Math.cos(a) * Math.cos(up)), aim = head.clone().add(V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(s.side)).add(V(0, 0.05, 0));
      p.copy(dir).multiplyScalar(dist);
      if (s.walls && !map) { const hit = { position: V(), normal: V(), t: 1 }; this.world.sphereCast(head, 0.12, aim.clone().sub(head).add(p), hit); p.copy(hit.position); } else p.add(aim);
      look(p, s.side ? aim : head, q);
    }
    if (s.level && s.mode !== 'top') { const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'); e.z = 0; q.setFromEuler(e); }
    if (this.snap || this.pos.distanceTo(p) > (map ? 60 : 12)) { this.pos.copy(p); this.quat.copy(q); this.snap = false; }
    this.pos.lerp(p, k); this.quat.slerp(q, k);
    // keep the subject framed while the position is still catching up
    cam.position.copy(this.pos); cam.quaternion.copy(this.quat);
    if (s.roll) cam.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), s.roll * Math.PI / 180));
    this.lens(fov);
  }
  lens(fov) { if (Math.abs(this.shot.fov - fov) > 0.01) { this.shot.fov = fov; this.shot.updateProjectionMatrix(); } }
}

export function download(blob, ext) {
  const a = document.createElement('a'), d = new Date(), z = (n) => String(n).padStart(2, '0');
  a.href = URL.createObjectURL(blob); a.download = `PrimalWeb-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.${ext}`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}

// Silent video clips of whatever the page canvas shows.
export class Recorder {
  constructor(canvas) { this.canvas = canvas; this.rec = null; }
  get supported() { return !!(this.canvas.captureStream && window.MediaRecorder); }
  toggle(done) {
    if (this.rec) { this.rec.stop(); return false; }
    const type = ['video/mp4;codecs=avc1.640033', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)), stream = this.canvas.captureStream(60), parts = [];
    const r = this.rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 16e6 });
    r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    r.onstop = () => { this.rec = null; stream.getTracks().forEach((t) => t.stop()); download(new Blob(parts, { type: r.mimeType }), r.mimeType.includes('mp4') ? 'mp4' : 'webm'); done(); };
    r.start(1000); return true;
  }
}

// The in-VR tablet: a live screen with buttons you poke. Grab it with grip; let go and it stays put.
const BW = 0.105, BH = 0.064; // one button, in metres
export class Tablet {
  constructor(scene, mod, actions) {
    Object.assign(this, { mod, actions, held: -1, offset: new THREE.Matrix4(), open: false });
    const g = this.group = new THREE.Group(); g.visible = false; scene.add(g); mod.tablet = g;
    this.body = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.405, 0.014), new THREE.MeshStandardMaterial({ color: 0x20261a, roughness: 0.55 })); g.add(this.body);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.022, 20).rotateX(Math.PI / 2).translate(0, 0.045, -0.016), new THREE.MeshStandardMaterial({ color: 0x07090a, roughness: 0.12 })); g.add(lens);
    this.screen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.236).translate(0, 0.07, 0.0078), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false })); g.add(this.screen);
    this.canvas = document.createElement('canvas'); this.canvas.width = 1024; this.canvas.height = 312;
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace;
    this.keys = new THREE.Mesh(new THREE.PlaneGeometry(BW * 4, BH * 2), new THREE.MeshBasicMaterial({ map: this.tex, fog: false, toneMapped: false })); this.keys.position.set(0, -0.121, 0.0078); g.add(this.keys);
    this.touch = new Touch(this.keys, BW * 4, BH * 2, (px, py) => { const x = px / BW + 2, y = 1 - py / BH, b = this.buttons.find(([, bx, by, w]) => x >= bx && x < bx + w && y >= by && y < by + 1); return b && { id: b[0], x: (b[1] + b[3] / 2 - 2) * BW, y: (0.5 - b[2]) * BH, w: b[3] * BW - 0.006, h: BH - 0.006 }; });
    this.buttons = [['mode', 0, 0, 2], ['who', 2, 0, 2], ['flip', 0, 1, 1], ['out', 1, 1, 1], ['in', 2, 1, 1], ['photo', 3, 1, 1]];
    this.draw();
  }
  draw(lit) {
    const c = this.canvas.getContext('2d'), m = this.mod, label = { mode: VR_MODES.find(([k]) => k === m.s.mode)?.[1] || 'Free', who: this.actions.name(), flip: m.flip ? 'Front' : 'Back', out: 'Wide', in: 'Zoom', photo: 'Photo' };
    c.fillStyle = '#20261a'; c.fillRect(0, 0, 1024, 312); c.font = '600 56px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const [k, x, y, w] of this.buttons) { c.fillStyle = k === lit ? '#c9dc7c' : '#3d4a2c'; c.beginPath(); c.roundRect(x * 256 + 6, y * 156 + 6, w * 256 - 12, 144, 22); c.fill(); c.fillStyle = k === lit ? '#1b230f' : '#f2efe0'; c.fillText(label[k], x * 256 + w * 128, y * 156 + 80, w * 256 - 40); }
    this.tex.needsUpdate = true;
  }
  toggle(head, headQ) {
    this.open = !this.open; this.group.visible = this.open; this.held = -1; this.touch.reset(); if (!this.open) return;
    const f = V(0, 0, -1).applyQuaternion(headQ); f.y = 0; if (f.lengthSq() < 0.01) f.set(0, 0, -1); f.normalize();
    this.group.position.copy(head).addScaledVector(f, 0.42); this.group.position.y -= 0.06; look(head, this.group.position, this.group.quaternion);
    this.mod.setMode('held'); this.mod.snap = true; this.draw();
  }
  press(k) {
    const m = this.mod;
    if (k === 'mode') { const i = VR_MODES.findIndex(([x]) => x === m.s.mode); m.setMode(VR_MODES[(i + 1) % VR_MODES.length][0]); }
    else if (k === 'who') this.actions.next(); else if (k === 'flip') m.flip = !m.flip;
    else if (k === 'out' || k === 'in') m.set('fov', clamp(m.s.fov + (k === 'in' ? -8 : 8), 20, 110)); else this.actions.photo();
  }
  // hands: [{ pos, quat, grip }]. Returns the hand index to buzz, or -1.
  update(dt, hands) {
    if (!this.open) return -1;
    const g = this.group;
    const M = (h) => new THREE.Matrix4().compose(h.pos, h.quat, V(1, 1, 1));
    if (this.held >= 0 && !hands[this.held].grip) this.held = -1;
    if (this.held < 0) for (let i = 0; i < 2; i++) {
      if (!hands[i].grip || hands[i].was || !hands[i].pos || this.touch.hands[i].over || g.worldToLocal(hands[i].pos.clone()).length() > 0.36) /* a fist pointing at the buttons is pressing, not grabbing */ continue;
      this.held = i; g.updateMatrix(); this.offset.copy(M(hands[i]).invert()).multiply(g.matrix); break;
    }
    if (this.held >= 0) M(hands[this.held]).multiply(this.offset).decompose(g.position, g.quaternion, V());
    g.updateMatrixWorld();
    let buzz = -1;
    for (let i = 0; i < 2; i++) {
      hands[i].was = hands[i].grip;
      const key = this.touch.update(i, i === this.held ? null : hands[i]);
      if (key) { this.press(key.id); this.draw(key.id); this.lit = 0.25; buzz = i; }
    }
    if (this.lit > 0 && (this.lit -= dt) <= 0) this.draw();
    return buzz;
  }
}
