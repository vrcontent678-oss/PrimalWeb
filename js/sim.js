// A scripted gorilla for testing without a headset: open the page with ?sim
// It feeds fake controller positions into the same movement code VR uses.
import * as THREE from 'three';

export class SimPlayer {
  constructor(loco) { this.loco = loco; this.t = Math.random() * 3; this.headQ = new THREE.Quaternion(); this.handQ = [new THREE.Quaternion(), new THREE.Quaternion()]; loco.headLocal.set(0, 1.1, 0); this.turn = 0.4; }
  update(dt) {
    this.t += dt; const L = this.loco, ph = (this.t * 1.15) % 1;
    for (let i = 0; i < 2; i++) { // both arms swing down and back together, then recover forward
      const push = ph < 0.42, k = push ? ph / 0.42 : (ph - 0.42) / 0.58, s = i ? 1 : -1;
      const z = push ? THREE.MathUtils.lerp(-0.42, 0.42, k) : THREE.MathUtils.lerp(0.42, -0.42, k), y = push ? -0.52 - 0.24 * Math.sin(k * Math.PI) : -0.52 + 0.3 * Math.sin(k * Math.PI);
      L.hands[i].local.set(0.24 * s, 1.1 + y, z); L.hands[i].tracked = true;
    }
    const p = L.head, r = Math.hypot(p.x, p.z), facing = L.yaw, home = Math.atan2(p.x, p.z);
    let d = r > 26 ? home - facing : Math.sin(this.t * 0.35) * 0.6; d = Math.atan2(Math.sin(d), Math.cos(d)); L.turn(THREE.MathUtils.clamp(d, -1, 1) * dt * 1.4);
  }
}
