// Pressing flat panels with gorilla fingers. Used by the computer and the camera tablet.
import * as THREE from 'three';

const PRESS = 0.012, RELEASE = 0.03, REACH = 0.2, V = (x, y, z) => new THREE.Vector3(x, y, z);
// Where the drawn digits end (see handGeo in avatar.js): two fingers, thumb, and the palm for a flat slap.
const POINTS = [-1, 1].map((m) => [V(-0.027 * m, -0.018, -0.128), V(0.028 * m, -0.018, -0.123), V(-0.064 * m, -0.014, -0.058), V(0, -0.022, -0.02)]);

export class Touch {
  // The panel is centred on `plane` (an Object3D, facing its +Z). keyAt(x, y) returns { id, x, y, w, h } or undefined.
  constructor(plane, w, h, keyAt) {
    Object.assign(this, { plane, w, h, keyAt, hands: [0, 1].map(() => ({ armed: false, last: null, trigger: false, over: false })) });
    this.glow = [0, 1].map(() => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffd75e, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false })); m.position.z = 0.003; m.visible = false; m.renderOrder = 3; plane.add(m); return m; });
  }
  reset() { for (const i of [0, 1]) this.idle(i); }
  idle(i) { Object.assign(this.hands[i], { armed: false, last: null, over: false }); this.glow[i].visible = false; }

  // hand: { pos, quat, trigger }. Returns the key it pressed this frame, if any.
  update(i, hand) {
    const s = this.hands[i], glow = this.glow[i], pull = !!hand?.trigger && !s.trigger; s.trigger = !!hand?.trigger;
    if (!hand?.pos) { this.idle(i); return null; }
    const pts = POINTS[i].map((p) => this.plane.worldToLocal(p.clone().applyQuaternion(hand.quat).add(hand.pos))), last = s.last; s.last = pts;
    const on = (p) => Math.abs(p.x) < this.w / 2 + 0.015 && Math.abs(p.y) < this.h / 2 + 0.015 && p.z > -0.25;
    let k = -1; pts.forEach((p, j) => { if (on(p) && (k < 0 || p.z < pts[k].z - 0.05)) k = j; }); // the pointing finger, unless another digit is clearly further in
    const depth = k < 0 ? Math.min(...pts.map((p) => p.z)) : pts[k].z;
    s.over = k >= 0 && depth < REACH; glow.visible = false;
    let key = null, spot = k < 0 ? null : pts[k];
    if (spot && last && last[k].z > PRESS && spot.z < PRESS) spot = last[k].clone().lerp(spot, (last[k].z - PRESS) / (last[k].z - spot.z)); // where a fast jab went through
    const under = s.over && this.keyAt(THREE.MathUtils.clamp(spot.x, -this.w / 2 + 1e-4, this.w / 2 - 1e-4), THREE.MathUtils.clamp(spot.y, -this.h / 2 + 1e-4, this.h / 2 - 1e-4));
    if (under) {
      if ((s.armed && depth <= PRESS) || (pull && depth > -0.05)) { key = under; s.armed = false; }
      glow.visible = true; glow.position.x = under.x; glow.position.y = under.y; glow.scale.set(under.w, under.h, 1); glow.material.opacity = 0.12 + 0.4 * (1 - THREE.MathUtils.clamp(depth / REACH, 0, 1));
    }
    if (depth > RELEASE) s.armed = true; else if (depth <= PRESS) s.armed = false;
    return key;
  }
}
