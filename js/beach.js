// The beach: a cove with a sea, palms, a pier, stilt huts, a shipwreck and a lifeguard tower.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, clamp, lerp, smooth, noise, fbm } from './util.js';
import { Collision } from './collision.js';
import { planTunnel, buildTunnel, tunnelSigns } from './tunnel.js';
import { computerSolids } from './computer.js';
import { V, SUN, layeredMaterial, packedMaterial, paint, tube, box, makeSky, makeRock, makeBoard, carpentry, foliage, grassGeometry } from './world.js';

const EDGE = -37; // the buoy line: as far out as you can go
const inland = (x, z) => z + 14 + noise(x * 0.045, 2.5, 0, 0, 21) * 5 + noise(x * 0.16, 7, 0, 0, 22) * 1.2; // metres from the waterline

function rawBeach(x, z) {
  const s = inland(x, z), r = Math.hypot(x, z);
  let h = s > 0 ? Math.min(s, 14) * 0.035 + smooth(1, 17, s) * 1.1 + smooth(5, 22, s) * (fbm(x * 0.06 + 3, z * 0.06, 3, 0, 0, 23) * 2.4 + 0.4) : Math.max(-0.42, s * 0.05);
  h -= smooth(37, 58, -z) * 6;
  const rim = r + fbm(x * 0.06, z * 0.06, 3, 0, 0, 77) * 9, open = smooth(-47, -39, z);
  h += open * (smooth(49, 53.5, rim) * (9 + noise(x * 0.08, z * 0.08, 0, 0, 12) * 3) + smooth(53, 61, rim) * 4 + smooth(48, 52, rim) * fbm(x * 0.5, z * 0.5, 3, 0, 0, 91) * 1.6);
  return h;
}

const TUNNEL = planTunnel(rawBeach, { angle: 1.68, mouth: 35, length: 17, to: 'forest', label: 'Forest' }), COMPUTER = [-1.4, 9.2];
export const beachHeight = (x, z) => TUNNEL.carve(rawBeach(x, z), x, z);

function seaMaterial(T, wind) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.09, transparent: true, depthWrite: false, normalMap: T.water.normal, envMapIntensity: 2.2 });
  m.onBeforeCompile = (s) => {
    s.uniforms.wind = wind;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float wind; attribute float depth; varying float vDepth; varying vec3 vSea;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float deep = smoothstep(.1, 2.5, depth);
        transformed.y += sin(position.z * .42 - wind * 1.15 + sin(position.x * .09) * 1.6) * mix(.025, .3, deep) + sin(position.x * .23 + position.z * .3 - wind * .8) * .12 * deep + sin(wind * .55) * .035;
        vDepth = depth; vSea = transformed;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float wind; varying float vDepth; varying vec3 vSea;')
      .replace('#include <map_fragment>', `
        vec2 p = vSea.xz; float d = max(0., vDepth + vSea.y);
        vec3 rA = texture2D(normalMap, p * .11 + vec2(wind * .012, wind * .03)).xyz * 2. - 1., rB = texture2D(normalMap, p * .037 - vec2(wind * .01, wind * -.012)).xyz * 2. - 1.;
        vec3 water = mix(vec3(.1, .47, .44), vec3(.012, .15, .2), smoothstep(.1, 2.4, d));
        float broken = rA.x * 1.1 + rB.y * 1.3;
        float swash = sin(p.y * .8 - wind * 1.15 + sin(p.x * .09) * 1.6 + broken * .8);
        float foam = smoothstep(.13, .0, d + broken * .05) + smoothstep(.72, 1., swash + broken * .35) * smoothstep(.55, .1, d) * .8;
        foam = clamp(foam * smoothstep(-.35, .35, rA.y + rB.x + .15), 0., 1.);
        diffuseColor.rgb = mix(water, vec3(.82, .86, .85), foam);
        diffuseColor.a = max(mix(.14, .95, smoothstep(0., .95, d)), foam * .9) * smoothstep(0., .03, d);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, .85, foam);')
      .replace('#include <normal_fragment_maps>', 'vec3 wn = normalize(vec3((rA.x + rB.x) * .16, 1., (rA.y + rB.y) * .16)); normal = normalize((viewMatrix * vec4(wn, 0.)).xyz);');
  };
  m.customProgramCacheKey = () => 'sea';
  return m;
}

export async function buildBeach(scene, renderer, T, opts) {
  const root = new THREE.Group(), R = rng(77), solids = [], wind = { value: 0 }, step = opts.onStep || (async () => {}), H = beachHeight, low = opts.low;
  const { sky, sun } = makeSky(scene, root, renderer, opts, { fog: 0xb4cad6, haze: 0.0042, clouds: 0.34, bounce: 0x8a7a58, fill: 0.2 });
  const sandy = { ...T, moss: T.sand, litter: T.sand };
  await step('Raking the sand');

  // ── terrain ──
  const size = 184, seg = low ? 184 : 230, terrain = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2), tp = terrain.attributes.position, blend = new Float32Array(tp.count * 2);
  for (let i = 0; i < tp.count; i++) tp.setY(i, H(tp.getX(i), tp.getZ(i)));
  terrain.computeVertexNormals();
  for (let i = 0; i < tp.count; i++) blend[i * 2] = 1 - smooth(0.62, 0.86, terrain.attributes.normal.getY(i));
  terrain.setAttribute('blend', new THREE.BufferAttribute(blend, 2));
  const col = new Float32Array(tp.count * 3);
  for (let i = 0; i < tp.count; i++) { const y = tp.getY(i), wet = lerp(0.52, 1, smooth(0.03, 0.3, y + noise(tp.getX(i) * 0.4, tp.getZ(i) * 0.4, 0, 0, 5) * 0.06)), rock = blend[i * 2]; const dim = TUNNEL.shade(tp.getX(i), tp.getZ(i)); col.set([wet * dim * lerp(1, 1.25, rock), wet * dim * lerp(1, 1.06, rock), wet * dim * lerp(1, 0.86, rock)], i * 3); }
  terrain.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const ground = new THREE.Mesh(terrain, layeredMaterial(sandy, true)); ground.receiveShadow = ground.castShadow = true; root.add(ground); solids.push(terrain);

  // ── sea: fine squares near the shore, huge ones at the horizon ──
  const sx = low ? 90 : 150, sz = low ? 80 : 130, seaGeo = new THREE.PlaneGeometry(2, 1, sx, sz).rotateX(-Math.PI / 2), sp = seaGeo.attributes.position, depth = new Float32Array(sp.count);
  for (let i = 0; i < sp.count; i++) {
    const u = sp.getX(i), w = 0.5 - sp.getZ(i), x = 75 * u + Math.sign(u) * 2400 * Math.max(0, Math.abs(u) - 0.55) ** 3 * 8, z = -4 - 50 * w - 2600 * Math.max(0, w - 0.5) ** 3 * 8;
    sp.setXYZ(i, x, 0, z); depth[i] = Math.abs(x) < 90 && z > -90 ? -H(x, z) : 6.5;
  }
  seaGeo.setAttribute('depth', new THREE.BufferAttribute(depth, 1)); seaGeo.computeVertexNormals();
  const sea = new THREE.Mesh(seaGeo, seaMaterial(T, wind)); sea.frustumCulled = false; sea.receiveShadow = true; root.add(sea);
  await step('Growing palms');

  // ── palms ──
  const decks = [[-8, 4, 3.4, 2.6], [4, 0, 4.4, 2.5], [15, 8, 3.8, 2.6], [10, 22, 5, 2.7], [-6, 23, 4.2, 2.6], [-19, 14, 5.2, 2.6]].map(([x, z, y, r]) => ({ x, z, r, y: H(x, z) + y }));
  const wreck = { x: -21, z: -9 }, keep = [[3, 11, 5], [...COMPUTER, 2.6], ...[28, 32, 36, 40, 44, 48].map((d) => [TUNNEL.dx * d, TUNNEL.dz * d, 5]), [wreck.x, wreck.z, 9], [22, -4, 4.5], [8, -8, 4], ...decks.map((d) => [d.x, d.z, d.r + 1.2])];
  const palms = [], add = (count, ok) => { for (let n = 0, tries = 0; n < count && tries < 5000; tries++) { const x = (R() - 0.5) * 150, z = lerp(-12, 76, R()); if (!ok(x, z, Math.hypot(x, z)) || keep.some(([a, b, d]) => Math.hypot(a - x, b - z) < d) || palms.some((p) => Math.hypot(p.x - x, p.z - z) < 4.6)) continue; palms.push({ x, z, h: lerp(6.5, 11.5, R()), r: lerp(0.17, 0.25, R()), far: Math.hypot(x, z) > 52 }); n++; } };
  add(32, (x, z, r) => r < 45 && r > 7 && inland(x, z) > 5); add(low ? 14 : 26, (x, z, r) => r > 62 && r < 80 && H(x, z) > 9);
  const bark = [], barkSolid = [], fronds = [], q = new THREE.Quaternion(), e = new THREE.Euler();
  for (const p of palms) {
    const base = H(p.x, p.z) - 0.4, a = -Math.PI / 2 + (R() - 0.5) * 2.6, L = p.h * lerp(0.12, 0.42, R()), n = p.far ? 9 : 26, pts = [];
    for (let i = 0; i < n; i++) { const k = i / (n - 1), out = L * k ** 1.7; pts.push(V(p.x + Math.cos(a) * out, base + p.h * (k - 0.06 * k * k), p.z + Math.sin(a) * out)); }
    const g = tube(pts, (k, th) => p.r * (1 - 0.34 * k) * (1 + 0.75 * Math.exp(-k * p.h * 1.7)) * (1 + 0.09 * ((k * (n - 1) * 0.5) % 1)) * (1 + 0.03 * Math.sin(th * 3)), p.far ? 6 : 11, 0.5, 1);
    paint(g, (x, y) => { const k = 1.5 * lerp(0.55, 1, smooth(0, 1.4, y - base - 0.3)); return [k * 1.1, k * 1.02, k * 0.95]; }); bark.push(g);
    const top = pts[n - 1]; if (!p.far) barkSolid.push(g);
    if (!p.far) for (let i = 0; i < 6; i++) { const c = i / 6 * 6.28 + a, b = new THREE.SphereGeometry(i ? 0.14 : 0.24, 12, 9).translate(top.x + (i ? Math.cos(c) * 0.26 : 0), top.y - (i ? 0.2 : 0), top.z + (i ? Math.sin(c) * 0.26 : 0)); paint(b, () => [0.75, 0.62, 0.36]); bark.push(b); barkSolid.push(b); }
    const f = p.far ? 9 : 17; for (let i = 0; i < f; i++) { const s = lerp(0.85, 1.2, R()) * (p.far ? 1.2 : 1); fronds.push([new THREE.Matrix4().compose(top, q.setFromEuler(e.set(lerp(-0.75, 0.55, (i * 0.618) % 1), i * 2.4 + a, (R() - 0.5) * 0.5, 'YXZ')), V(s, s, s)), lerp(0.75, 1.25, R())]); }
  }
  // stilts under the decks, pier posts and roofs share the bark mesh
  const post = (x, z, top, r = 0.13, foot = H(x, z) - 0.6) => { const g = tube([0, 0.33, 0.66, 1].map((k) => V(x, lerp(foot, top, k), z)), () => r, 9, 0.5, 1); paint(g, () => 1.05); bark.push(g); barkSolid.push(g); };
  const roof = (x, y, z, r) => { for (let i = 0; i < 3; i++) { const g = new THREE.ConeGeometry(r * (1 - i * 0.27), r * 0.42, 22, 2, true).translate(x, y + i * r * 0.23, z), p = g.attributes.position; for (let k = 0; k < p.count; k++) if (p.getY(k) < y + i * r * 0.23 - r * 0.2) p.setY(k, p.getY(k) - R() * 0.12); g.computeVertexNormals(); const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 11, uv.getY(k) * 0.45); paint(g, () => { const s = 2.1 + R() * 0.7; return [s * 1.5, s * 1.25, s * 0.8]; }); // stretched fibres read as straw
    bark.push(g); barkSolid.push(g); } };
  const { wood, ropes, platform, bridge, plankM } = carpentry(R);
  decks.forEach((d, i) => {
    platform(d.x, d.y, d.z, d.r, 0); const covered = i % 2 === 0;
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.78; post(d.x + Math.cos(a) * d.r * 0.8, d.z + Math.sin(a) * d.r * 0.8, d.y + (covered ? 2.3 : 0.9)); }
    if (covered) roof(d.x, d.y + 2.6, d.z, d.r * 1.25);
    bridge(d, decks[(i + 1) % decks.length]);
  });

  // ── pier ──
  const PX = 8, PY = 1.75, z0 = -9, z1 = -30;
  for (let z = z0; z >= z1; z -= 0.28) if (R() > 0.03) wood.push(box(2.5 + R() * 0.14, 0.07, 0.25, plankM(PX, PY + R() * 0.012, z, 0, (R() - 0.5) * 0.015), lerp(0.8, 1.15, R())));
  for (const s of [-0.95, 0.95]) { wood.push(box(0.16, 0.2, z0 - z1, plankM(PX + s, PY - 0.14, (z0 + z1) / 2, 0), 0.6)); for (let z = z0; z >= z1; z -= 4.2) post(PX + s * 1.2, z, PY + (z < z0 - 1 ? 0.9 : 0.1), 0.15); }
  platform(PX, PY + 0.02, -31.5, 2.9, 0); for (let k = 0; k < 5; k++) { const a = k / 5 * 6.283 + 0.3; post(PX + Math.cos(a) * 2.5, -31.5 + Math.sin(a) * 2.5, PY + 2.5, 0.15); } roof(PX, PY + 2.8, -31.5, 3.3);
  const rampA = V(PX, H(PX, -4.6), -4.6), rampB = V(PX, PY, z0), ramp = rampB.clone().sub(rampA);
  wood.push(box(2.3, 0.08, ramp.length() + 0.3, new THREE.Matrix4().compose(rampA.lerp(rampB, 0.5), q.setFromEuler(e.set(Math.atan2(ramp.y, -ramp.z), 0, 0, 'XYZ')).clone(), V(1, 1, 1)), 0.9));
  for (const [x, z, s, y] of [[10.6, -4, 0.8, 0], [11.5, -4.4, 0.7, 0], [10.9, -4.2, 0.62, 0.78], [-12, 9, 0.9, 0]]) wood.push(box(s, s, s, plankM(x, H(x, z) + s / 2 - 0.05 + y, z, R()), 0.85));

  // ── shipwreck ──
  const W = new THREE.Matrix4().compose(V(wreck.x, H(wreck.x, wreck.z) - 0.35, wreck.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0.55, 0.05)), V(1, 1, 1));
  const hull = (i, k, side) => { const w = 2.9 * (1 - (i / 7.2) ** 2) ** 0.7, up = 3 + (i / 7) ** 2 * 1.5; return V(i * 1.12, up * k ** 1.5, side * w * Math.sin(Math.min(1, k * 1.25) * Math.PI / 2) * (1 - 0.12 * k)).applyMatrix4(W); };
  const shaped = (g, shade) => { paint(g, () => shade); wood.push(g); };
  shaped(tube(Array.from({ length: 12 }, (_, i) => V(lerp(-7.9, 8.4, i / 11), (i / 11) ** 6 * 3.6, 0).applyMatrix4(W)), () => 0.2, 8, 0.5, 1), 0.55);
  for (let i = -6; i <= 6; i++) for (const s of [-1, 1]) { const end = R() < 0.3 ? lerp(0.5, 0.8, R()) : 1.08; shaped(tube(Array.from({ length: 9 }, (_, k) => hull(i, k / 8 * end, s)), (k) => 0.12 - 0.04 * k, 7, 0.5, 1), 0.6); }
  for (const s of [-1, 1]) for (let row = 0; row < 9; row++) for (let i = -6; i < 6; i++) {
    const k = 0.08 + row * 0.105; if (R() < (s > 0 ? 0.42 : 0.14) + (row > 6 ? 0.25 : 0)) continue;
    const a = hull(i - 0.04, k, s), b = hull(i + 1.04, k, s), X = b.clone().sub(a), len = X.length(), Y = hull(i + 0.5, k + 0.05, s).sub(hull(i + 0.5, k - 0.05, s)).normalize(), Z = new THREE.Vector3().crossVectors(X.normalize(), Y).normalize(); Y.crossVectors(Z, X);
    wood.push(box(len, 0.36, 0.06, new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(a.lerp(b, 0.5)), lerp(0.5, 0.85, R())));
  }
  const mast = Array.from({ length: 8 }, (_, i) => V(0.6 + i * 0.2, 0.1 + i * 1.25, 0).applyMatrix4(W)); shaped(tube(mast, (k) => 0.19 - 0.08 * k, 9, 0.5, 1), 0.75);
  platform(mast[6].x, mast[6].y, mast[6].z, 0.95, 0.2); shaped(tube([-2.4, -0.8, 0.8, 2.4].map((z) => V(1.45, 5.3, z).applyMatrix4(W)), () => 0.08, 7, 0.5, 1), 0.7);
  ropes.push(tube(Array.from({ length: 10 }, (_, i) => mast[7].clone().lerp(V(8.2, 3.4, 0).applyMatrix4(W), i / 9).add(V(0, -Math.sin(i / 9 * Math.PI) * 0.7, 0))), () => 0.03, 6, 3, 1));

  // ── painted things: lifeguard tower, parasols, towels, boards, ball ──
  const paintwork = [], paintBox = (w, h, d, m, c) => { const g = new THREE.BoxGeometry(w, h, d).toNonIndexed().applyMatrix4(m); g.deleteAttribute('uv'); paint(g, () => c); paintwork.push(g); };
  const RED = [0.62, 0.035, 0.03], WHITE = [0.8, 0.78, 0.72], TEAL = [0.02, 0.34, 0.36], YEL = [0.85, 0.5, 0.04];
  { const x = 22, z = -4, g = H(x, z), y = g + 2.7;
    platform(x, y, z, 2.1, 0); for (const a of [-1, 1]) for (const b of [-1, 1]) post(x + a * 1.35, z + b * 1.35, y + 0.05, 0.12);
    for (const s of [-1, 1]) paintBox(0.08, 1.9, 1.9, plankM(x + s * 0.95, y + 0.98, z + 0.2, 0), WHITE); paintBox(1.9, 1.9, 0.08, plankM(x, y + 0.98, z + 1.1, 0), RED); paintBox(1.9, 0.75, 0.08, plankM(x, y + 0.4, z - 0.72, 0), RED);
    paintBox(2.7, 0.1, 2.7, plankM(x, y + 2, z + 0.1, 0, 0.1), RED); const len = 5, dz = 4.1, drop = 2.7;
    wood.push(box(1.1, 0.08, len, new THREE.Matrix4().compose(V(x, y - drop / 2, z + 1.8 + dz / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.atan2(drop, dz), 0, 0)), V(1, 1, 1)), 0.9)); }
  const shadeC = [[RED, WHITE], [TEAL, WHITE], [YEL, WHITE], [TEAL, YEL], [RED, YEL]];
  [[-2, -6], [2.5, -8.5], [14, -5], [27, 4], [-13, -1]].forEach(([x, z], i) => {
    const y = H(x, z), g = new THREE.ConeGeometry(1.55, 0.55, 16, 1, true).toNonIndexed(), c = new Float32Array(g.attributes.position.count * 3), n = c.length / 9; g.deleteAttribute('uv');
    for (let f = 0; f < n; f++) { const p = g.attributes.position, ang = Math.atan2(p.getZ(f * 3) + p.getZ(f * 3 + 1) + p.getZ(f * 3 + 2), p.getX(f * 3) + p.getX(f * 3 + 1) + p.getX(f * 3 + 2)); for (let k = 0; k < 3; k++) c.set(shadeC[i][Math.floor((ang + Math.PI) / (Math.PI / 4) + 1e-3) & 1], f * 9 + k * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.applyMatrix4(new THREE.Matrix4().compose(V(x, y + 2.25, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.13, i, 0.1)), V(1, 1, 1))); paintwork.push(g);
    const pole = new THREE.CylinderGeometry(0.035, 0.035, 2.8, 8).toNonIndexed().translate(x, y + 1.1, z); pole.deleteAttribute('uv'); paint(pole, () => WHITE); paintwork.push(pole);
    for (let k = -2; k <= 2; k++) paintBox(0.19, 0.03, 1.8, plankM(x + 1.1 + k * 0.19, H(x + 1.1, z) + 0.035, z, 0), k & 1 ? WHITE : shadeC[i][0]);
  });
  [[-4.5, -4.5, TEAL], [-5.3, -4.2, YEL], [-6.1, -4.4, RED], [18.6, -2, TEAL]].forEach(([x, z, c], i) => { const g = new THREE.SphereGeometry(1, 18, 14).toNonIndexed(); g.deleteAttribute('uv'); paint(g, (a) => (Math.abs(a) < 0.16 ? WHITE : c)); g.applyMatrix4(new THREE.Matrix4().compose(V(x, H(x, z) + 0.85, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, i * 0.25, 0.06 * i)), V(0.29, 1.15, 0.045))); paintwork.push(g); });
  { const g = new THREE.SphereGeometry(0.34, 24, 16).toNonIndexed(); g.deleteAttribute('uv'); paint(g, () => WHITE); const p = g.attributes.position, c = g.attributes.color; for (let f = 0; f < p.count; f += 3) { const a = Math.atan2(p.getZ(f) + p.getZ(f + 1) + p.getZ(f + 2), p.getX(f) + p.getX(f + 1) + p.getX(f + 2)), k = [RED, WHITE, YEL, WHITE, TEAL, WHITE][Math.floor((a + Math.PI) / 6.2832 * 6 + 1e-3) % 6]; for (let j = 0; j < 3; j++) c.setXYZ(f + j, ...k); } g.translate(-0.5, H(-0.5, 6) + 0.32, 6); paintwork.push(g); }
  const paintGeo = mergeGeometries(paintwork), painted = new THREE.Mesh(paintGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide })); painted.castShadow = painted.receiveShadow = true; root.add(painted); solids.push(paintGeo);

  const boardPos = V(3, H(3, 7.2), 7.2);
  for (const s of [-1.05, 1.05]) wood.push(box(0.13, 2.1, 0.13, plankM(boardPos.x + s, boardPos.y + 0.8, boardPos.z, 0), 0.8));
  wood.push(box(2.4, 1.3, 0.07, plankM(boardPos.x, boardPos.y + 1.15, boardPos.z, 0), 0.75));
  tunnelSigns(root, TUNNEL, wood, box, H, [6.7, 10.2]);
  const barkMesh = new THREE.Mesh(mergeGeometries(bark.map((g) => (g.index ? g.toNonIndexed() : g))), packedMaterial(T.bark, { side: THREE.DoubleSide })); barkMesh.castShadow = barkMesh.receiveShadow = true; root.add(barkMesh); solids.push(...barkSolid);
  const woodMesh = new THREE.Mesh(mergeGeometries([...wood, ...ropes.map((g) => paint(g, () => 0.9))]), packedMaterial(T.wood, { color: 0xf2dfc4 })); woodMesh.castShadow = woodMesh.receiveShadow = true; root.add(woodMesh); solids.push(...wood);
  await step('Placing rocks');

  // ── rocks ──
  const rocks = [], spots = [], rock = (x, z, s, sink, sq) => { if (TUNNEL.near(x, z, s)) return; rocks.push(makeRock(R, low, H, x, z, s, sink, sq)); spots.push([x, z, s * 1.35]); };
  for (const [x, z, s, sq] of [[-33, -20, 4.6, 1.2], [-27, -27, 3, 1.3], [-36, -8, 3.6, 1.1], [33, -18, 4.8, 1.3], [28, -25, 3.4, 1.1], [23, -31, 2.4, 1.4], [36, -5, 3.8, 1], [32, 16, 4.2, 1.1], [27, 21, 2.4, 0.9], [-34, 6, 3.4, 1], [-30, 26, 4.4, 1.2], [6, 37, 4.4, 1.2], [-12, 36, 3.2, 1], [22, 33, 3.6, 1.1], [-4, -23, 2.6, 1], [-1.5, -25, 1.6, 0.9], [18, -17, 2, 0.9]]) rock(x, z, s, 0.3, sq);
  for (let i = 0; i < 30; i++) { const x = (R() - 0.5) * 80, z = lerp(-32, 40, R()); if (Math.hypot(x, z) < 45 && !keep.some(([a, b, d]) => Math.hypot(a - x, b - z) < d) && Math.abs(x - PX) > 2.4) rock(x, z, lerp(0.25, 0.9, R() * R()), 0.42, 0.75); }
  for (const [d, s, k] of [[13, -2.4, 2.4], [14.5, 2.2, 2.6], [16.5, -0.4, 2.8], [18.5, -2.6, 2.6], [18.5, 2.4, 2.8]]) { const p = TUNNEL.at(TUNNEL.mouth + d, 0, s); rocks.push(makeRock(R, low, () => TUNNEL.floor + 5.1, p.x, p.z, k, 0.35, 0.8)); }
  solids.push(...buildTunnel(root, TUNNEL, layeredMaterial(sandy, false), [1.2, 1.06, 0.9], [0.66, 0.92, 0.6]));
  const rockGeo = mergeGeometries(rocks), rockMat = layeredMaterial(sandy, false); rockMat.color.set(1.2, 1.06, 0.9);
  const rockMesh = new THREE.Mesh(rockGeo, rockMat); rockMesh.castShadow = rockMesh.receiveShadow = true; root.add(rockMesh); solids.push(rockGeo);
  await step('Adding palm leaves');

  // ── palm leaves ──
  const { sway, translucent } = foliage(wind), fp = [], fc = [], pairs = low ? 17 : 30, spine = (k) => V(0, Math.sin(k * 1.9) * 0.75 - k * k * 1.35, -3.1 * k * (1 - 0.1 * k)), tri = (a, b, c, s) => { for (const v of [a, b, c]) fp.push(v.x, v.y, v.z); for (const k of s) fc.push(k * 0.1, k * 0.2, k * 0.035); };
  for (let i = 0; i < 8; i++) { const a = spine(i / 8), b = spine((i + 1) / 8), w = 0.035 * (1 - i / 9); tri(a.clone().add(V(-w, 0, 0)), a.clone().add(V(w, 0, 0)), b, [1.3, 1.3, 1.3]); }
  for (let i = 0; i < pairs; i++) for (const s of [-1, 1]) {
    const k = 0.1 + 0.9 * i / (pairs - 1), a = spine(k), b = spine(Math.max(0, k - (low ? 0.045 : 0.028))), len = 0.95 * Math.sin(Math.PI * Math.min(1, 0.16 + k * 0.8)) + 0.12, mid = a.clone().add(V(s * len * 0.55, 0.05, -len * 0.3)), tip = a.clone().add(V(s * len * 0.86, -len * 0.42, -len * 0.62)), wide = mid.clone().add(V(0, -0.01, 0.055));
    tri(a, b, mid, [0.7, 0.7, 1]); tri(b, wide, mid, [0.7, 1, 1]); tri(mid, wide, tip, [1, 1, 1.55]);
  }
  const frondGeo = new THREE.BufferGeometry(); frondGeo.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); frondGeo.setAttribute('color', new THREE.Float32BufferAttribute(fc, 3)); frondGeo.computeVertexNormals();
  { const n = frondGeo.attributes.normal; for (let i = 0; i < n.count; i++) if (n.getY(i) < 0) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); }
  const soft = (m, amount, k) => { m.onBeforeCompile = (s) => { sway(s, amount); translucent(s, k); s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'); }; m.customProgramCacheKey = () => 'soft' + amount; return m; };
  const leafMat = soft(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.5 }), 'float k = position.z * position.z; transformed += vec3(w, w * .55, 0.) * .022 * k;', '.8');
  const leaves = new THREE.InstancedMesh(frondGeo, leafMat, fronds.length), c3 = new THREE.Color(); fronds.forEach(([m, k], i) => { leaves.setMatrixAt(i, m); leaves.setColorAt(i, c3.setRGB(k * 1.05, k, k * 0.9)); }); leaves.castShadow = leaves.receiveShadow = true; leaves.frustumCulled = false; root.add(leaves);

  // ── dune grass, shells and pebbles ──
  const tufts = [], bits = [];
  for (let tries = 0; tries < 60000 && tufts.length < (low ? 2400 : 9000); tries++) {
    const x = (R() - 0.5) * 100, z = lerp(-8, 50, R()), s = inland(x, z), h = H(x, z); if (Math.hypot(x, z) > 50 || s < 11 || fbm(x * 0.11, z * 0.11, 3, 0, 0, 31) + R() * 0.16 < 0.17 || Math.abs(H(x + 0.4, z) - h) > 0.25 || Math.hypot(x - 3, z - 11) < 4 || (TUNNEL.near(x, z, -1) && TUNNEL.along(x, z) > TUNNEL.mouth - 1)) continue;
    tufts.push([new THREE.Matrix4().compose(V(x, h - 0.03, z), q.setFromEuler(e.set((R() - 0.5) * 0.3, R() * 6.28, 0, 'XYZ')), V(1, lerp(0.25, 0.62, R()), 1)), R()]);
  }
  const grass = new THREE.InstancedMesh(grassGeometry(R, low), soft(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75 }), 'float k = position.y * position.y; transformed.xz += vec2(w, w * .6) * .13 * k;', '.6'), tufts.length);
  tufts.forEach(([m, k], i) => { grass.setMatrixAt(i, m); grass.setColorAt(i, c3.setHSL(lerp(0.13, 0.21, k), 0.42, lerp(0.16, 0.24, k))); }); grass.receiveShadow = true; grass.frustumCulled = false; root.add(grass);
  for (let i = 0; i < 3000 && bits.length < 420; i++) { const x = (R() - 0.5) * 84, z = lerp(-22, 6, R()), s = inland(x, z); if (s > -3 && s < 7 && R() > Math.abs(s - 1.5) / 8 && Math.hypot(x, z) < 46) bits.push([x, H(x, z), z]); }
  const shells = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 0.8, 7, 1).rotateX(1.25), new THREE.MeshStandardMaterial({ roughness: 0.45 }), bits.length);
  bits.forEach(([x, y, z], i) => { const s = lerp(0.018, 0.055, R() * R()); shells.setMatrixAt(i, new THREE.Matrix4().compose(V(x, y + s * 0.2, z), q.setFromEuler(e.set(R() * 0.6, R() * 6.28, R() * 0.6, 'XYZ')), V(s, s * 0.8, s * 1.25))); shells.setColorAt(i, c3.setHSL(lerp(0.03, 0.1, R()), 0.35, lerp(0.3, 0.8, R()))); }); shells.receiveShadow = true; root.add(shells);

  // ── buoys and gulls ──
  const buoys = new THREE.InstancedMesh(new THREE.SphereGeometry(0.26, 16, 12), new THREE.MeshStandardMaterial({ roughness: 0.4 }), 19), bm = new THREE.Matrix4();
  for (let i = 0; i < 19; i++) buoys.setColorAt(i, c3.setRGB(...(i & 1 ? WHITE : RED))); buoys.frustumCulled = false; root.add(buoys);
  const wing = new THREE.BufferGeometry(); wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.13, 0, 0, 0.13, 0.55, 0.06, -0.08, 0, 0, 0.13, 0.55, 0.06, 0.1, 0.55, 0.06, -0.08, 0.55, 0.06, -0.08, 0.55, 0.06, 0.1, 1.05, -0.03, 0.16], 3)); wing.computeVertexNormals();
  const gullMat = new THREE.MeshStandardMaterial({ color: 0xe9ecec, side: THREE.DoubleSide, roughness: 0.8 }), gulls = Array.from({ length: 6 }, (_, i) => {
    const g = new THREE.Group(), body = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8).scale(0.09, 0.085, 0.3), gullMat), l = new THREE.Mesh(wing, gullMat), r = new THREE.Mesh(wing, gullMat); r.scale.x = -1; g.add(body, l, r); root.add(g);
    return { g, l, r, R: 12 + i * 5, y: 13 + (i % 3) * 3, s: (i & 1 ? 1 : -1) * (0.14 + R() * 0.08), p: i * 1.7 };
  });

  const setBoard = makeBoard(root, boardPos);
  await step('Building collision');
  solids.push(new THREE.BoxGeometry(130, 80, 1).translate(0, 20, EDGE - 0.5)); // nobody swims past the buoys
  const computer = { pos: V(COMPUTER[0], H(...COMPUTER), COMPUTER[1]), yaw: 1.09 }; solids.push(...computerSolids(computer));
  const collision = new Collision(solids);
  const spawns = Array.from({ length: 10 }, (_, i) => { const a = i * 0.62 + 0.4, x = 3 + Math.cos(a) * 2.4, z = 11.5 + Math.sin(a) * 1.8; return V(x, H(x, z) + 0.9, z); });
  let grassK = 1;
  return {
    root, collision, sun, spawns, setBoard, decks, radius: 74, tunnel: TUNNEL, computer, lava: { from: -0.75, to: 4.2 }, view: [V(8.5, 4.4, 17.5), V(-1.5, 2.2, 3)],
    surface(p) {
      const h = H(p.x, p.z); if (p.y < 0.09 && h < 0.02) return 'water';
      if (p.y - h < 0.17) return Math.abs(H(p.x + 0.4, p.z) - h) + Math.abs(H(p.x, p.z + 0.4) - h) > 0.55 || TUNNEL.near(p.x, p.z, -1.2) ? 'rock' : 'sand';
      return Math.hypot(p.x, p.z) > 46 || TUNNEL.near(p.x, p.z) || spots.some(([x, z, r]) => Math.hypot(p.x - x, p.z - z) < r) ? 'rock' : 'wood';
    },
    gulls: () => gulls.map((g) => g.g.position),
    grassDensity(k) { grassK = k; },
    update(t) {
      grass.count = Math.round(tufts.length * grassK); wind.value = t; if (sky.material.uniforms.time) sky.material.uniforms.time.value = t;
      for (let i = 0; i < 19; i++) buoys.setMatrixAt(i, bm.makeTranslation(-36 + i * 4, 0.06 + Math.sin(EDGE * 0.42 - t * 1.15 + i * 0.5) * 0.06, EDGE + 0.4)); buoys.instanceMatrix.needsUpdate = true;
      for (const b of gulls) { const a = t * b.s + b.p, f = Math.sin(t * 5 + b.p) * smooth(-0.1, 0.5, Math.sin(t * 0.6 + b.p * 2)) * 0.55 + 0.12; b.g.position.set(Math.cos(a) * b.R, b.y + Math.sin(t * 0.4 + b.p), -12 + Math.sin(a) * b.R * 0.8); b.g.rotation.set(0, -a + (b.s > 0 ? Math.PI : 0), b.s > 0 ? 0.3 : -0.3, 'YXZ'); b.l.rotation.z = f; b.r.rotation.z = -f; }
    },
  };
}
