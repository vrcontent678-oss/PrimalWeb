// Arm-powered gorilla movement: hands stick to what they touch and the body moves the opposite way.
import * as THREE from 'three';
import { CONFIG } from './config.js';

const HAND_R = 0.05, HEAD_R = 0.15, BODY_R = 0.19, BODY_DROP = 0.36, SLIP = 0.03, UNSTICK = 1;
const hit = { position: new THREE.Vector3(), normal: new THREE.Vector3(), t: 0 };
const v = () => new THREE.Vector3();
const a = v(), b = v(), c = v(), n = v(), move = v();

class Hand {
  constructor() { this.local = v(); this.last = v(); this.touching = false; this.was = false; this.push = v(); this.normal = v(); this.tracked = false; }
}

export class Locomotion {
  constructor(collision) {
    this.world = collision;
    this.position = v();            // rig origin in the world
    this.yaw = 0;
    this.headLocal = new THREE.Vector3(0, 1.2, 0);
    this.head = v(); this.lastHead = v();
    this.hands = [new Hand(), new Hand()];
    this.velocity = v();
    this.sampled = v();             // body position at the last speed sample
    this.history = [];
    this.grounded = false;
    this.boosted = false;
    this.onTap = null;              // (handIndex, position, strength)
  }

  toWorld(local, out) {
    const s = Math.sin(this.yaw), k = Math.cos(this.yaw);
    return out.set(local.x * k + local.z * s, local.y, -local.x * s + local.z * k).add(this.position);
  }
  handTarget(h, out) {
    this.toWorld(h.local, out); this.toWorld(this.headLocal, c);
    const d = out.distanceTo(c), max = CONFIG.movement.maxArmLength;
    if (d > max) out.sub(c).multiplyScalar(max / d).add(c);
    return out;
  }

  teleport(p) { // puts the head at p
    this.position.set(0, 0, 0); this.toWorld(this.headLocal, a);
    this.position.copy(p).sub(a); this.velocity.set(0, 0, 0); this.history.length = 0;
    this.toWorld(this.headLocal, this.head); this.lastHead.copy(this.head); this.sampled.copy(this.position);
    for (const h of this.hands) { h.last.copy(this.head); h.touching = h.was = false; } // hands reach out from the head, never from inside a wall
  }

  turn(angle) { // turn around the head so the view doesn't swing
    this.toWorld(this.headLocal, a); this.yaw += angle; this.toWorld(this.headLocal, b); this.position.add(a.sub(b)); this.sampled.add(a);
    this.toWorld(this.headLocal, a);
    const up = THREE.Object3D.DEFAULT_UP;
    for (const h of this.hands) h.last.sub(a).applyAxisAngle(up, angle).add(a);
    this.velocity.applyAxisAngle(up, angle); for (const s of this.history) s.v.applyAxisAngle(up, angle);
  }

  clear(from, to) { return !this.world.sphereCast(from, HAND_R * 0.9, n.copy(to).sub(from), hit); }

  // Sphere-cast with a little slide along the surface. Result in `out`.
  reach(from, delta, out, normal) {
    if (!this.world.sphereCast(from, HAND_R, delta, hit)) { out.copy(hit.position); return false; }
    out.copy(hit.position); normal.copy(hit.normal);
    b.copy(delta).multiplyScalar(1 - hit.t); b.addScaledVector(normal, -b.dot(normal)).multiplyScalar(SLIP);
    this.world.sphereCast(out, HAND_R, b, hit); out.copy(hit.position);
    return true;
  }

  update(dt) {
    if (dt <= 0) return;
    const M = CONFIG.movement, [L, R] = this.hands;
    move.set(0, 0, 0);

    for (const h of this.hands) {
      h.touching = false; h.push.set(0, 0, 0);
      if (!h.tracked) { h.was = false; continue; }
      const target = this.handTarget(h, v()), final = v();
      a.copy(target).sub(h.last); a.y -= 2 * M.gravity * dt * dt;
      if (this.reach(h.last, a, final, h.normal)) {
        h.push.copy(h.was ? h.last : final).sub(target);
        this.velocity.set(0, 0, 0); h.touching = true;
      }
    }
    const both = (L.touching || L.was) && (R.touching || R.was);
    move.copy(L.push).add(R.push); if (both) move.multiplyScalar(0.5);

    // keep the head out of walls (also when leaning in real life)
    this.toWorld(this.headLocal, this.head);
    a.copy(this.head).add(move).sub(this.lastHead);
    if (this.world.sphereCast(this.lastHead, HEAD_R, a, hit)) {
      const stop = hit.position.clone(); n.copy(hit.normal);
      b.copy(a).multiplyScalar(1 - hit.t); b.addScaledVector(n, -b.dot(n));
      this.world.sphereCast(stop, HEAD_R, b, hit); move.copy(hit.position).sub(this.head);
    }
    this.position.add(move); this.toWorld(this.headLocal, this.head); this.lastHead.copy(this.head);

    for (const h of this.hands) {
      if (!h.tracked) { h.last.copy(this.head); continue; }
      const target = this.handTarget(h, v()), final = v();
      a.copy(target).sub(h.last);
      if (this.reach(h.last, a, final, n)) { h.touching = true; h.normal.copy(n); }
      h.last.copy(final);
    }

    // launch speed = average body speed over the last tenth of a second
    this.history.push({ v: this.position.clone().sub(this.sampled).divideScalar(dt), dt });
    this.sampled.copy(this.position);
    let time = 0; b.set(0, 0, 0);
    for (let i = this.history.length - 1; i >= 0; i--) { const s = this.history[i]; if (time > 0.1) { this.history.splice(0, i + 1); break; } b.addScaledVector(s.v, s.dt); time += s.dt; }
    b.divideScalar(time);
    if (L.touching || R.touching) {
      const speed = b.length();
      if (speed > M.velocityLimit) {
        const mult = this.boosted ? M.taggedJumpMultiplier : M.jumpMultiplier, cap = this.boosted ? M.taggedMaxJumpSpeed : M.maxJumpSpeed;
        this.velocity.copy(b).multiplyScalar(Math.min(speed * mult, cap) / speed);
      }
    }

    // a hand left far behind lets go once nothing is in the way
    for (const [i, h] of this.hands.entries()) {
      if (!h.tracked) continue;
      const target = this.handTarget(h, v());
      if (h.touching && target.distanceTo(h.last) > UNSTICK && this.clear(this.head, target)) { h.last.copy(target); h.touching = false; }
      if (h.touching && !h.was && this.onTap) this.onTap(i, h.last, Math.min(1, 0.25 + this.velocity.length() / 6));
      h.was = h.touching;
    }
    this.fall(dt);
  }

  // Gravity and sliding for the body: a head sphere with a body sphere underneath.
  fall(dt) {
    this.velocity.y -= CONFIG.movement.gravity * dt;
    this.toWorld(this.headLocal, this.head);
    const rem = this.velocity.clone().multiplyScalar(dt), h = v(), nn = v();
    this.grounded = false;
    for (let i = 0; i < 4 && rem.lengthSq() > 1e-10; i++) {
      let t = 1, blocked = false;
      if (this.world.sphereCast(this.head, HEAD_R, rem, hit)) { t = hit.t; nn.copy(hit.normal); blocked = true; }
      h.copy(this.head); h.y -= BODY_DROP;
      if (this.world.sphereCast(h, BODY_R, rem, hit) && hit.t < t) { t = hit.t; nn.copy(hit.normal); blocked = true; }
      this.position.addScaledVector(rem, t); this.head.addScaledVector(rem, t);
      if (!blocked) break;
      if (nn.y > 0.6) this.grounded = true;
      if (nn.y > 0.9 && Math.hypot(this.velocity.x, this.velocity.z) < 0.4 && this.velocity.y <= 0) { this.velocity.set(0, 0, 0); break; } // sit still on gentle slopes
      rem.multiplyScalar(1 - t); rem.addScaledVector(nn, -Math.min(0, rem.dot(nn)) + 1e-5);
      this.velocity.addScaledVector(nn, -Math.min(0, this.velocity.dot(nn)));
    }
    for (let i = 0; i < 3; i++) { // resolve overlaps, e.g. after crouching into the ground
      h.copy(this.head); h.y -= BODY_DROP;
      let d = this.world.pushOut(h, BODY_R - 0.002, nn);
      if (d) { nn.multiplyScalar(d); this.position.add(nn); this.head.add(nn); if (nn.y > d * 0.6) this.grounded = true; }
      const e = this.world.pushOut(this.head, HEAD_R - 0.002, nn);
      if (e) { nn.multiplyScalar(e); this.position.add(nn); this.head.add(nn); }
      if (!d && !e) break;
    }
    if (this.grounded) { const k = Math.exp(-7 * dt); this.velocity.x *= k; this.velocity.z *= k; }
    this.lastHead.copy(this.head);
  }
}
