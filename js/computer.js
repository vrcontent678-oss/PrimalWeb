// The computer by the spawn: poke its keys (or click them) to change name, colour, game mode and room.
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), U = 0.09;
export const HUES = [0, 25, 45, 75, 120, 165, 200, 235, 280, 325];
const TABS = [['name', 'Name'], ['color', 'Colour'], ['mode', 'Mode'], ['room', 'Room']];
const KEYS = [];
TABS.forEach(([id, label], y) => KEYS.push({ id: 'tab:' + id, label, x: 0, y, w: 2 }));
['1234567890', 'QWERTYUIOP', 'ASDFGHJKL<', 'ZXCVBNM[]!'].forEach((row, y) => [...row].forEach((k, x) => KEYS.push({ id: { '<': 'back', '[': 'left', ']': 'right', '!': 'enter' }[k] || k, label: { '<': '⌫', '[': '◀', ']': '▶', '!': '⏎' }[k] || k, x: x + 2, y, w: 1 })));
const PANEL = new THREE.Matrix4().compose(V(0, 0.56, 0.13), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.95, 0, 0)), V(1, 1, 1));

const parts = () => [ // [w, h, d, matrix]
  [1.16, 0.44, 0.05, PANEL.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.026))],
  [1.05, 1.1, 0.32, new THREE.Matrix4().makeTranslation(0, -0.05, -0.12)],
  [1.02, 0.7, 0.42, new THREE.Matrix4().makeTranslation(0, 1.02, -0.36)], [0.4, 0.2, 0.25, new THREE.Matrix4().makeTranslation(0, 0.6, -0.36)],
];
// Collision shapes, placed in the world like the computer itself.
export function computerSolids({ pos, yaw }) { const at = new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw), V(1, 1, 1)); return parts().map(([w, h, d, m]) => new THREE.BoxGeometry(w, h, d).applyMatrix4(m).applyMatrix4(at)); }

export class Computer {
  constructor(actions) {
    Object.assign(this, { actions, tab: 'name', draft: {}, poke: [false, false], cool: 0, lit: 0, note: '' });
    const g = this.group = new THREE.Group(), shell = new THREE.MeshStandardMaterial({ color: 0xb9ae93, roughness: 0.55 }), dark = new THREE.MeshStandardMaterial({ color: 0x23251f, roughness: 0.6 });
    parts().forEach(([w, h, d, m], i) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), i === 1 ? dark : shell); b.applyMatrix4(m); b.castShadow = b.receiveShadow = true; g.add(b); });
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.93, 0.6, 0.02), dark); bezel.position.set(0, 1.03, -0.148); g.add(bezel);
    const make = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return [c.getContext('2d'), t]; };
    [this.sg, this.st] = make(1024, 640); [this.kg, this.kt] = make(1152, 384);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.55).translate(0, 1.03, -0.136), new THREE.MeshBasicMaterial({ map: this.st, toneMapped: false })); g.add(screen);
    this.keys = new THREE.Mesh(new THREE.PlaneGeometry(U * 12, U * 4), new THREE.MeshStandardMaterial({ map: this.kt, roughness: 0.5 })); this.keys.applyMatrix4(PANEL); this.keys.translateZ(0.002); g.add(this.keys);
    this.drawKeys();
  }
  place(root, { pos, yaw }) { root.add(this.group); this.group.position.copy(pos); this.group.rotation.y = yaw; this.group.updateMatrixWorld(true); this.inv = this.keys.matrixWorld.clone().invert(); }

  drawKeys(lit) {
    const g = this.kg; g.fillStyle = '#23251f'; g.fillRect(0, 0, 1152, 384); g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const k of KEYS) {
      const on = k.id === lit, tab = k.w === 2, x = k.x * 96 + 6, y = k.y * 96 + 6, w = k.w * 96 - 12;
      g.fillStyle = '#11120e'; g.beginPath(); g.roundRect(x, y + 4, w, 84, 14); g.fill();
      g.fillStyle = on ? '#c9dc7c' : tab ? (k.id === 'tab:' + this.tab ? '#8ea34c' : '#59683a') : k.id === 'enter' ? '#a8512f' : '#e6dcc2'; g.beginPath(); g.roundRect(x, y, w, 80, 14); g.fill();
      g.fillStyle = tab || k.id === 'enter' ? '#fff' : '#23251f'; g.font = `600 ${tab ? 42 : 48}px system-ui, sans-serif`; g.fillText(k.label, x + w / 2, y + 43);
    }
    this.kt.needsUpdate = true;
  }
  draw() {
    const g = this.sg, a = this.actions, s = a.state(), line = (t, y, size = 44, c = '#cfe39a', x = 56) => { g.fillStyle = c; g.font = `600 ${size}px ui-monospace, Consolas, monospace`; g.fillText(t, x, y, 912); };
    g.fillStyle = '#10160c'; g.fillRect(0, 0, 1024, 640); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    line({ name: 'NAME', color: 'COLOUR', mode: 'GAME MODE', room: 'ROOM' }[this.tab], 84, 58, '#eef7cf');
    if (this.tab === 'name') { line((this.draft.name ?? s.name) + '_', 250, 92, '#fff'); line('Type a name, then press ⏎', 380); }
    if (this.tab === 'color') { HUES.forEach((h, i) => { const x = 56 + i * 91; g.fillStyle = `hsl(${h} 50% 32%)`; g.beginPath(); g.roundRect(x, 150, 78, 110, 12); g.fill(); line(String((i + 1) % 10), 310, 40, '#cfe39a', x + 27); }); g.fillStyle = `hsl(${s.hue} 50% 32%)`; g.beginPath(); g.roundRect(56, 350, 200, 90, 12); g.fill(); line('Your fur', 408, 44, '#fff', 290); line('Press a number, or ◀ ▶ to fine-tune', 510, 40); }
    if (this.tab === 'mode') { s.modes.forEach(([id, name], i) => { const on = id === s.mode; if (on) { g.fillStyle = '#8ea34c'; g.beginPath(); g.roundRect(40, 128 + i * 92, 944, 80, 12); g.fill(); } line(`${i + 1}  ${name}`, 184 + i * 92, 54, on ? '#10160c' : '#fff'); }); line(s.canMode ? 'Press 1, 2 or 3' : 'Only the host can change this room', 480); }
    if (this.tab === 'room') { line((this.draft.room ?? s.room) + '_', 250, 92, '#fff'); line('Type a code, then press ⏎', 360); line('Empty = public lobby', 420); }
    line(this.note || `${s.map} · ${s.room ? 'room ' + s.room : 'public'} · ${s.modes.find(([id]) => id === s.mode)[1]}`, 596, 36, this.note ? '#ffc59b' : '#91a066'); this.st.needsUpdate = true;
  }
  say(text) { this.note = text; this.draw(); clearTimeout(this.timer); this.timer = setTimeout(() => { this.note = ''; this.draw(); }, 5000); }

  press(id) {
    const a = this.actions, s = a.state(), t = this.tab, digit = '1234567890'.indexOf(id);
    if (id.startsWith('tab:')) { this.tab = id.slice(4); this.draft = {}; }
    else if (t === 'name' || t === 'room') {
      const max = t === 'name' ? 14 : 8, now = this.draft[t] ?? (t === 'name' ? s.name : s.room);
      if (id === 'back') this.draft[t] = now.slice(0, -1);
      else if (id === 'enter') { this.draft = {}; if (t === 'room') a.setRoom(now); else if (now) { a.setName(now); this.say('Name saved'); } else this.say('Type a name first'); }
      else if (id.length === 1) this.draft[t] = (now + id).slice(0, max);
    } else if (t === 'color') { if (digit >= 0) a.setHue(HUES[digit]); else if (id === 'left' || id === 'right') a.setHue((s.hue + (id === 'left' ? 350 : 10)) % 360); }
    else if (t === 'mode') { const i = s.modes.findIndex(([m]) => m === s.mode), n = s.modes.length, k = id === 'left' ? (i + n - 1) % n : id === 'right' ? (i + 1) % n : digit; if (k >= 0 && k < n && k !== i) a.setMode(s.modes[k][0]); }
    this.drawKeys(id); this.lit = 0.18; this.draw(); a.click(this.group.position.clone().setY(this.group.position.y + 0.6));
  }
  at(u, v) { return KEYS.find((k) => u >= k.x && u < k.x + k.w && v >= k.y && v < k.y + 1); }

  // hands: [{ pos, quat }]. Returns the hand that pressed something, or -1.
  update(dt, hands) {
    this.cool -= dt; if (this.lit > 0 && (this.lit -= dt) <= 0) this.drawKeys();
    let hit = -1; if (!hands || !this.inv) return hit;
    hands.forEach((h, i) => {
      if (!h.pos || h.pos.distanceTo(this.group.position) > 3) { this.poke[i] = false; return; }
      const tip = V(0, -0.012, -0.085).applyQuaternion(h.quat).add(h.pos).applyMatrix4(this.inv), palm = h.pos.clone().applyMatrix4(this.inv), p = tip.z < palm.z ? tip : palm, reach = p === tip ? 0.015 : 0.06;
      if (p.z < reach && p.z > -0.12 && !this.poke[i] && this.cool <= 0) { const k = this.at(p.x / U + 6, 2 - p.y / U); if (k) { this.press(k.id); this.cool = 0.12; hit = i; } }
      this.poke[i] = p.z < reach + 0.015 && p.z > -0.14;
    });
    return hit;
  }
  // Spectators click or tap the keys.
  click(ray) { const h = ray.intersectObject(this.keys)[0]; if (!h || h.distance > 14) return false; const p = this.keys.worldToLocal(h.point.clone()), k = this.at(p.x / U + 6, 2 - p.y / U); if (k) this.press(k.id); return true; }
}
