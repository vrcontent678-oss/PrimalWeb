// Static world collision: exact triangle meshes in a BVH, queried with spheres.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SKIN = 1e-3;
const _p = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _target = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };

export class Collision {
  constructor(geometries) {
    const parts = geometries.map((g) => {
      const c = new THREE.BufferGeometry();
      c.setAttribute('position', g.attributes.position.clone());
      c.setIndex(g.index ? Array.from(g.index.array) : Array.from({ length: g.attributes.position.count }, (_, i) => i));
      return c;
    });
    this.floor = null; // height of a walkable flat surface, used on lava
    this.bvh = new MeshBVH(mergeGeometries(parts));
  }

  // Moves a sphere along `delta`. Fills hit.position / hit.normal / hit.t (0..1); returns true when blocked.
  sphereCast(origin, radius, delta, hit) {
    const len = delta.length();
    hit.position.copy(origin); hit.t = 0;
    if (len < 1e-7) return false;
    _d.copy(delta).divideScalar(len);
    let t = 0;
    for (let i = 0; i < 40; i++) {
      _p.copy(origin).addScaledVector(_d, t);
      let c = this.bvh.closestPointToPoint(_p, _target, 0, radius + (len - t) + 0.01);
      if (this.floor !== null && _d.y < 0) { const up = Math.max(1e-5, _p.y - this.floor); if (!c || up < c.distance) { c = _target; c.point.set(_p.x, _p.y - up, _p.z); c.distance = up; } }
      if (!c) { t = len; break; }
      const gap = c.distance - radius;
      if (gap < SKIN) {
        _n.copy(_p).sub(c.point);
        if (c.distance > 1e-6) _n.divideScalar(c.distance); else _n.copy(_d).negate();
        if (_d.dot(_n) < -1e-4) { hit.position.copy(_p); hit.normal.copy(_n); hit.t = t / len; return true; }
        t += 0.004;
      } else t += gap;
      if (t >= len) { t = len; break; }
    }
    hit.position.copy(origin).addScaledVector(_d, t); hit.t = t / len;
    return false;
  }

  // Pushes a sphere out of the world; returns the push distance and leaves the direction in `out`.
  pushOut(pos, radius, out) {
    if (this.floor !== null && pos.y - this.floor < radius) { out.set(0, 1, 0); return Math.min(0.12, radius - (pos.y - this.floor)); }
    const c = this.bvh.closestPointToPoint(pos, _target, 0, radius);
    if (!c || c.distance >= radius || c.distance < 1e-6) return 0;
    out.copy(pos).sub(c.point).divideScalar(c.distance);
    return radius - c.distance;
  }
}
