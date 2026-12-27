// Rock tunnels that lead to the other maps, and the wooden signs that point to them.
import * as THREE from 'three';
import { clamp, lerp, smooth, fbm } from './util.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);

// A straight passage into the cliffs. `ground` is the map's height before the tunnel is cut into it.
export function planTunnel(ground, { angle, mouth, length, to, label }) {
  const dx = Math.cos(angle), dz = Math.sin(angle), floor = ground(dx * (mouth - 1), dz * (mouth - 1)), end = mouth + length;
  const along = (x, z) => x * dx + z * dz, side = (x, z) => Math.abs(x * dz - z * dx);
  return {
    dx, dz, floor, mouth, end, to, label, along, side,
    at: (d, y = 0, s = 0) => V(dx * d - dz * s, floor + y, dz * d + dx * s),
    carve(h, x, z) { const a = along(x, z), s = side(x, z); return s > 5 || a < mouth - 7 ? h : lerp(h, floor, smooth(4.7, 3, s) * smooth(mouth - 7, mouth - 1, a) * smooth(end + 4, end + 1, a)); },
    near: (x, z, r = 0) => { const a = along(x, z); return side(x, z) < 4 + r && a > mouth - 6 - r && a < end + 3; },
    shade(x, z) { return side(x, z) < 2.9 ? inner((along(x, z) - mouth) / length) : 1; },
    inside: (p) => along(p.x, p.z) > end - 4.5 && side(p.x, p.z) < 2.7 && p.y > floor - 1 && p.y < floor + 4.2,
    yawOut: Math.atan2(dx, dz),
  };
}
const inner = (k) => (k < 0 ? 1 : Math.max(lerp(0.85, 0.13, smooth(0, 0.5, k)), smooth(0.7, 1, k) * 0.9)); // dark in the middle, light from the far end

// Returns { shell, solids, mesh }: the shell uses the map's own rock material.
export function buildTunnel(root, t, material, tint, glow) {
  const L = t.end - t.mouth, C = 1.25, keys = [[L + 1, 3.3], [L * 0.6, 3.45], [L * 0.3, 3.35], [1, 3.3], [0.15, 3.05], [-0.15, 2.7], [0.2, 2.38], [1.1, 2.18], [L * 0.4, 2.1], [L * 0.7, 2.15], [L + 1, 2.1]], ring = [];
  keys.forEach(([d, r], i) => { if (i) { const [d0, r0] = keys[i - 1], n = Math.max(1, Math.round(Math.abs(d - d0) / 0.55)); for (let k = 1; k <= n; k++) ring.push([lerp(d0, d, k / n), lerp(r0, r, k / n), i > 5]); } else ring.push([d, r, false]); });
  const pos = [], col = [], idx = [], N = 44, half = ring.length;
  ring.forEach(([d, r, inn], i) => { for (let j = 0; j < N; j++) {
    const a = j / N * Math.PI * 2, p = t.at(t.mouth + d, C + Math.sin(a) * r, Math.cos(a) * r), n = fbm(p.x * 0.5 + p.y * 0.35 + 7, p.z * 0.5 - p.y * 0.4, 4, 0, 0, 61), k = r + n * (inn ? 0.3 : 0.95), q = t.at(t.mouth + d + n * (inn ? 0 : 0.5), C + Math.sin(a) * k, Math.cos(a) * k);
    pos.push(q.x, q.y, q.z); const s = inn ? inner(d / L) : 1, w = inn ? smooth(0.65, 1, d / L) : 0; col.push(s * lerp(1, glow[0], w), s * lerp(1, glow[1], w), s * lerp(1, glow[2], w));
    if (i < half - 1) { const A = i * N + j, B = i * N + (j + 1) % N, D = A + N, E = B + N; idx.push(A, D, B, B, D, E); }
  } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  if (g.attributes.normal.getY(2 * N + (N / 4 | 0)) < 0) { for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]]; g.setIndex(idx); g.computeVertexNormals(); } // outside faces out
  if (tint) material.color.set(...tint);
  const shell = new THREE.Mesh(g, material); shell.castShadow = shell.receiveShadow = true; root.add(shell);
  // daylight at the far end
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), gr = x.createRadialGradient(128, 128, 10, 128, 128, 128), rgb = (k) => `rgb(${glow.map((v) => Math.round(clamp(v * k) * 255)).join()})`;
  gr.addColorStop(0, '#fff'); gr.addColorStop(0.45, rgb(1)); gr.addColorStop(1, rgb(0.45)); x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const light = new THREE.Mesh(new THREE.CircleGeometry(2.7, 32), new THREE.MeshBasicMaterial({ map: tex, fog: false })); light.material.color.setScalar(1.5); light.position.copy(t.at(t.end - 0.5, C)); light.rotation.y = Math.atan2(-t.dx, -t.dz); root.add(light);
  const wall = new THREE.BoxGeometry(8, 8, 0.6).applyMatrix4(new THREE.Matrix4().compose(t.at(t.end - 0.2, 1), new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(t.dx, t.dz)), V(1, 1, 1)));
  return [g, wall];
}

export function lettering(root, text, w, h, matrix) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = Math.round(1024 * h / w); const g = c.getContext('2d'); g.fillStyle = '#f3e6c8'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${Math.round(c.height * 0.62)}px Georgia, serif`; g.fillText(text, 512, c.height * 0.54, 960);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.9 })); m.applyMatrix4(matrix); root.add(m);
}

// Name board over the mouth and a pointing plank near the spawn. Pushes its wood into `wood`.
export function tunnelSigns(root, t, wood, box, height, [px, pz]) {
  const m = (p, yaw) => new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromAxisAngle(UP, yaw), V(1, 1, 1)), face = Math.atan2(-t.dx, -t.dz);
  for (const s of [-1.3, 1.3]) wood.push(box(0.12, 1.5, 0.12, m(t.at(t.mouth - 0.35, 4.5, s), face), 0.7));
  wood.push(box(3.1, 0.72, 0.08, m(t.at(t.mouth - 0.45, 4.95), face), 0.8)); lettering(root, t.label.toUpperCase(), 2.9, 0.62, m(t.at(t.mouth - 0.5, 4.95), face));
  const y = height(px, pz), go = t.at(t.mouth).sub(V(px, 0, pz)), yaw = Math.atan2(-go.z, go.x), n = V(0, 0, 0.036).applyAxisAngle(UP, yaw), c = V(px, y + 1.25, pz);
  wood.push(box(0.11, 1.5, 0.11, m(V(px, y + 0.35, pz), yaw), 0.75), box(1.7, 0.34, 0.06, m(c, yaw), 0.9));
  lettering(root, `${t.label} →`, 1.6, 0.3, m(c.clone().add(n), yaw)); lettering(root, `← ${t.label}`, 1.6, 0.3, m(c.clone().sub(n), yaw + Math.PI));
}
