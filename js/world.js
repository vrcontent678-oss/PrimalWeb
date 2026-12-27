// The forest: terrain, trees, rocks, tree platforms, pond, foliage, sky and light.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, clamp, lerp, smooth, noise, fbm } from './util.js';
import { Collision } from './collision.js';
import { planTunnel, buildTunnel, tunnelSigns } from './tunnel.js';
import { computerSolids } from './computer.js';

const POND = { x: 19, z: -15, r: 11, level: -0.55 };
export const SUN = new THREE.Vector3(0.55, 0.62, 0.42).normalize();
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

function rawGround(x, z) {
  const r = Math.hypot(x, z);
  let h = fbm(x * 0.045 + 9, z * 0.045 + 3, 4, 0, 0, 5) * 3.2 + fbm(x * 0.3, z * 0.3, 3, 0, 0, 8) * 0.28;
  h += 1.6 * Math.exp(-r * r / 70);
  const d = Math.hypot(x - POND.x, z - POND.z) + noise(x * 0.25, z * 0.25, 0, 0, 3) * 1.3;
  h = lerp(h, 0.15, smooth(19, 10, d));
  h -= smooth(9.5, 2.5, d) * 2.1;
  const rim = r + fbm(x * 0.06, z * 0.06, 3, 0, 0, 77) * 9;
  h += smooth(49, 53.5, rim) * (9 + noise(x * 0.08, z * 0.08, 0, 0, 12) * 3) + smooth(53, 61, rim) * 4 + Math.max(0, r - 60) * 0.12;
  h += smooth(48, 52, rim) * fbm(x * 0.5, z * 0.5, 3, 0, 0, 91) * 1.6;
  return h;
}

const TUNNEL = planTunnel(rawGround, { angle: 2.12, mouth: 36, length: 17, to: 'beach', label: 'Beach' }), COMPUTER = [-1.4, 9.2];
export const groundHeight = (x, z) => TUNNEL.carve(rawGround(x, z), x, z);

// World-space triplanar PBR: rock everywhere, ground cover blended in from vertex data or from the slope.
export function layeredMaterial(T, terrain) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  m.onBeforeCompile = (s) => {
    for (const k of ['rock', 'moss', 'litter']) { s.uniforms[k + 'C'] = { value: T[k].map }; s.uniforms[k + 'N'] = { value: T[k].normal }; }
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;' + (terrain ? 'attribute vec2 blend; varying vec2 vBlend;' : ''))
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vWP = (modelMatrix * vec4(transformed, 1.)).xyz; vWN = mat3(modelMatrix) * objectNormal;${terrain ? 'vBlend = blend;' : ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWP; varying vec3 vWN; ${terrain ? 'varying vec2 vBlend;' : ''}
        uniform sampler2D rockC, rockN, mossC, mossN, litterC, litterN;
        vec3 gN; float gR;`)
      .replace('#include <map_fragment>', `
        vec3 wN = normalize(vWN), bw = pow(abs(wN), vec3(5.)); bw /= bw.x + bw.y + bw.z;
        vec2 ux = vWP.zy * .22, uy = vWP.xz * .22, uz = vWP.xy * .22, ug = vWP.xz * .42;
        vec4 rk = texture2D(rockC, ux) * bw.x + texture2D(rockC, uy) * bw.y + texture2D(rockC, uz) * bw.z;
        vec4 ms = texture2D(mossC, ug), lt = texture2D(litterC, ug * .8);
        float macro = texture2D(rockC, vWP.xz * .021).g, detail = texture2D(rockC, vWP.xz * .11).g;
        float wl = ${terrain ? 'smoothstep(.35, .65, vBlend.y + (detail - .3) * 1.4)' : '.15'};
        float wr = ${terrain ? 'smoothstep(.3, .7, vBlend.x + (rk.g - .3) * 1.2)' : '1. - smoothstep(.62, .84, wN.y + (macro - .3) * 1.1 + (rk.g - .3) * .5)'};
        vec4 surf = mix(mix(ms, lt, wl), rk, wr);
        surf.rgb *= mix(.72, 1.4, smoothstep(.12, .55, macro));
        diffuseColor.rgb *= surf.rgb; gR = surf.a;
        vec3 a = texture2D(rockN, ux).xyz * 2. - 1., b = texture2D(rockN, uy).xyz * 2. - 1., c = texture2D(rockN, uz).xyz * 2. - 1.;
        vec3 g = mix(texture2D(mossN, ug).xyz, texture2D(litterN, ug * .8).xyz, wl) * 2. - 1.;
        vec3 rN = vec3(a.z * wN.x, a.y + wN.y, a.x + wN.z) * bw.x + vec3(b.x + wN.x, b.z * wN.y, b.y + wN.z) * bw.y + vec3(c.x + wN.x, c.y + wN.y, c.z * wN.z) * bw.z;
        vec3 sN = vec3(g.x + wN.x, g.z * wN.y, g.y + wN.z);
        gN = normalize(mix(normalize(sN), normalize(rN), wr));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness * gR, .3, 1.);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.)).xyz);');
  };
  m.customProgramCacheKey = () => 'layered' + terrain;
  return m;
}

// Standard material whose colour texture carries roughness in alpha.
export function packedMaterial(set, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ map: set.map, normalMap: set.normal, roughness: 1, vertexColors: true, ...opts });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * sampledDiffuseColor.a;');
  };
  m.customProgramCacheKey = () => 'packed';
  return m;
}

export function paint(g, fn) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const k = fn(p.getX(i), p.getY(i), p.getZ(i)); c.set(Array.isArray(k) ? k : [k, k, k], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

// Tube along points; radius(t, angle).
export function tube(points, radius, radial, texScale = 0.55, wrap = 1) {
  const pos = [], uv = [], idx = [], N = points.length, t = V(), a = V(), b = V();
  a.set(1, 0, 0);
  let len = 0;
  for (let i = 0; i < N; i++) {
    t.copy(points[Math.min(i + 1, N - 1)]).sub(points[Math.max(i - 1, 0)]).normalize();
    b.crossVectors(t, a).normalize(); a.crossVectors(b, t).normalize();
    if (i) len += points[i].distanceTo(points[i - 1]);
    for (let j = 0; j <= radial; j++) {
      const th = (j % radial) / radial * Math.PI * 2, r = radius(i / (N - 1), th);
      const ca = Math.cos(th) * r, sa = Math.sin(th) * r, p = points[i];
      pos.push(p.x + a.x * ca + b.x * sa, p.y + a.y * ca + b.y * sa, p.z + a.z * ca + b.z * sa);
      uv.push(j / radial * wrap, len * texScale);
      if (i < N - 1 && j < radial) { const q = i * (radial + 1) + j, w = q + radial + 1; idx.push(q, q + 1, w, q + 1, w + 1, w); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const n = g.attributes.normal;
  for (let i = 0; i < N; i++) { // close the seam
    const p = i * (radial + 1), q = p + radial;
    const x = n.getX(p) + n.getX(q), y = n.getY(p) + n.getY(q), z = n.getZ(p) + n.getZ(q), l = Math.hypot(x, y, z) || 1;
    n.setXYZ(p, x / l, y / l, z / l); n.setXYZ(q, x / l, y / l, z / l);
  }
  return g;
}

export function box(w, h, d, matrix, shade = 1) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, p = g.attributes.position, n = g.attributes.normal, o = Math.random();
  for (let i = 0; i < uv.count; i++) { // grain runs along the longest side
    const L = w >= d ? p.getX(i) : p.getZ(i), S = Math.abs(n.getY(i)) > 0.5 ? (w >= d ? p.getZ(i) : p.getX(i)) : p.getY(i);
    uv.setXY(i, L * 0.5 + o, S * 0.7 + o * 7);
  }
  g.applyMatrix4(matrix);
  return paint(g, () => shade);
}

// ── shared by every map ──
export function makeSky(scene, root, renderer, opts, look) {
  const o = { fog: 0x9db2c0, haze: 0.0068, clouds: 0.48, bounce: 0x2f3a1c, fill: 0.17, ...look };
  scene.fog = new THREE.FogExp2(o.fog, o.haze);

  // ── sky + image based light ──
  const sky = new Sky();
  sky.scale.setScalar(4000);
  const u = sky.material.uniforms;
  u.rayleigh.value = 1.5; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82;
  u.cloudCoverage.value = o.clouds; u.cloudDensity.value = 0.45; u.sunPosition.value.copy(SUN);
  const pm = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene();
  u.showSunDisc.value = 0; envScene.add(sky);
  const bounce = new THREE.Mesh(new THREE.CircleGeometry(900, 24).rotateX(-Math.PI / 2).translate(0, -30, 0), new THREE.MeshBasicMaterial({ color: o.bounce }));
  envScene.add(bounce);
  const env = root.userData.env = pm.fromScene(envScene, 0, 1, 5000); scene.environment = env.texture; pm.dispose();
  scene.environmentIntensity = o.fill;
  u.showSunDisc.value = 1; root.add(sky);
  sky.material.fragmentShader = sky.material.fragmentShader.replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( min( texColor * .3, vec3( 6. ) ), 1.0 );'); sky.material.needsUpdate = true;

  const sun = new THREE.DirectionalLight(0xffdcae, 5.4);
  sun.position.copy(SUN).multiplyScalar(110);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(opts.shadow);
  Object.assign(sun.shadow.camera, { left: -62, right: 62, top: 62, bottom: -62, near: 10, far: 220 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06; sun.shadow.radius = 2.5;
  root.add(sun);
  return { sky, sun };
}

export function makeRock(R, low, height, x, z, s, sink = 0.35, squash = 0.75) {
    let g = new THREE.IcosahedronGeometry(1, s > 1.6 ? (low ? 8 : 11) : low ? 4 : 6); g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g, 1e-4);
    const p = g.attributes.position, v = V(), k = R() * 99, cuts = Array.from({ length: 9 }, () => [V(R() - 0.5, R() - 0.4, R() - 0.5).normalize(), lerp(0.62, 0.9, R())]);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      for (const [n, d] of cuts) { const e = v.dot(n) - d; if (e > 0) v.addScaledVector(n, -e * 0.88); }
      v.multiplyScalar(1 + fbm(v.x * 1.7 + k, v.y * 1.7 + v.z * 1.3, 4, 0, 0, 7) * 0.24);
      p.setXYZ(i, v.x, v.y * squash, v.z);
    }
    const y = height(x, z);
    g.applyMatrix4(new THREE.Matrix4().compose(V(x, y + s * (0.5 - sink), z), new THREE.Quaternion().setFromEuler(new THREE.Euler(R() * 0.4, R() * 6.28, R() * 0.4)), V(s, s, s)));
    g.computeVertexNormals();
    paint(g, (px, py, pz) => lerp(0.5, 1, smooth(-0.1, 0.9, py - height(px, pz))));
    return g;
  }

export function carpentry(R) {
  const wood = [], plankM = (x, y, z, yaw, roll = 0) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, roll, 'YXZ')), V(1, 1, 1));
  const platform = (x, y, z, r, hole) => {
    for (let s = -r; s <= r; s += 0.27) {
      const half = Math.sqrt(Math.max(0, r * r - s * s)); if (half < 0.4) continue;
      const cut = Math.abs(s) < hole ? Math.sqrt(hole * hole - s * s) : 0;
      const parts = cut ? [[-(half + cut) / 2, half - cut], [(half + cut) / 2, half - cut]] : [[0, half * 2]];
      for (const [c, L] of parts) if (L > 0.1) wood.push(box(L + R() * 0.12, 0.07, 0.25, plankM(x + c, y + R() * 0.012, z + s, 0), lerp(0.75, 1.1, R())));
    }
    for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283 + 0.3; wood.push(box(r * 0.98, 0.14, 0.12, plankM(x + Math.cos(a) * r * 0.5, y - 0.1, z + Math.sin(a) * r * 0.5, -a), 0.6)); }
  };
  const ropes = [], bridge = (A, B) => {
    const dx = B.x - A.x, dz = B.z - A.z, D = Math.hypot(dx, dz), ux = dx / D, uz = dz / D, a = V(A.x + ux * (A.r - 0.1), A.y, A.z + uz * (A.r - 0.1)), b = V(B.x - ux * (B.r - 0.1), B.y, B.z - uz * (B.r - 0.1)), L = a.distanceTo(b);
    if (D < A.r + B.r + 0.5 || L > 19) return;
    const n = Math.floor(L / 0.34), sag = L * 0.055, yaw = -Math.atan2(uz, ux), P = (k) => a.clone().lerp(b, k).add(V(0, -Math.sin(k * Math.PI) * sag, 0));
    for (let i = 0; i <= n; i++) { const p = P(i / n); wood.push(box(0.27, 0.06, 1.25 + R() * 0.12, plankM(p.x, p.y, p.z, yaw, (P(Math.min(1, i / n + 0.02)).y - P(Math.max(0, i / n - 0.02)).y) / (0.04 * L)), lerp(0.7, 1.05, R()))); }
    for (const side of [-0.6, 0.6]) for (const h of [0, 0.85]) { const pts = []; for (let i = 0; i < 12; i++) { const p = P(i / 11); pts.push(V(p.x - uz * side, p.y + h, p.z + ux * side)); } ropes.push(tube(pts, () => 0.028, 6, 3, 1)); }
  };
  return { wood, ropes, platform, bridge, plankM };
}

export function foliage(wind) {
  const sway = (s, amount) => {
    s.uniforms.wind = wind; s.uniforms.sunDir = { value: SUN };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float wind;').replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec3 o = instanceMatrix[3].xyz; float w = sin(wind * 1.3 + o.x * .35 + o.z * .27) + .5 * sin(wind * 3.1 + o.x * 1.7 + position.x * 2.); ${amount} }`);
  };
  const translucent = (s, k) => {
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 sunDir;')
      .replace('#include <opaque_fragment>', `
        vec3 sv = normalize((viewMatrix * vec4(sunDir, 0.)).xyz);
        float back = pow(saturate(dot(-normalize(vViewPosition), sv) * .5 + .5), 3.);
        outgoingLight += diffuseColor.rgb * vec3(1.25, 1.15, .45) * back * ${k} * (dot(reflectedLight.directDiffuse, vec3(.33)) * 5. + .12);
        #include <opaque_fragment>`);
  };
  return { sway, translucent };
}

export function grassGeometry(R, low) {
  const blades = [], bn = [], bc = [], bi = [];
  for (let b = 0; b < (low ? 6 : 9); b++) {
    const a = R() * 6.28, ox = (R() - 0.5) * 0.42, oz = (R() - 0.5) * 0.42, H = lerp(0.6, 1, R()), bend = lerp(0.12, 0.5, R()), w = 0.011, s = blades.length / 3;
    for (let i = 0; i < 4; i++) { const k = i / 3, ww = w * (1 - k * k), out = bend * k * k; for (const sd of i === 3 ? [0] : [-1, 1]) { blades.push(ox + Math.cos(a) * out - Math.sin(a) * ww * sd, H * k * (1 - bend * k * 0.35), oz + Math.sin(a) * out + Math.cos(a) * ww * sd); bn.push(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35); const c = lerp(0.28, 1.1, k); bc.push(c, c, c * 0.9); } }
    bi.push(s, s + 1, s + 2, s + 1, s + 3, s + 2, s + 2, s + 3, s + 4, s + 3, s + 5, s + 4, s + 4, s + 5, s + 6);
  }
  const bladeGeo = new THREE.BufferGeometry();
  bladeGeo.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3)); bladeGeo.setAttribute('normal', new THREE.Float32BufferAttribute(bn, 3)); bladeGeo.setAttribute('color', new THREE.Float32BufferAttribute(bc, 3)); bladeGeo.setIndex(bi);
  return bladeGeo;
}

export function makeBoard(root, boardPos) {
  const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 512;
  const boardTex = new THREE.CanvasTexture(canvas); boardTex.colorSpace = THREE.SRGBColorSpace; boardTex.anisotropy = 8;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), new THREE.MeshStandardMaterial({ map: boardTex, transparent: true, roughness: 0.9 }));
  board.position.set(boardPos.x, boardPos.y + 1.15, boardPos.z + 0.04); root.add(board);
  const setBoard = (title, lines) => {
    const g = canvas.getContext('2d'); g.clearRect(0, 0, 1024, 512); g.fillStyle = '#f3e6c8'; g.textAlign = 'center';
    g.font = '700 92px Georgia, serif'; g.fillText(title, 512, 110, 960); g.font = '44px Georgia, serif';
    lines.slice(0, 6).forEach((l, i) => g.fillText(l, 512, 190 + i * 58, 940)); boardTex.needsUpdate = true;
  };
  return setBoard;
}

export async function buildForest(scene, renderer, T, opts) {
  const root = new THREE.Group(), R = rng(1234), solids = [], wind = { value: 0 }, step = opts.onStep || (async () => {});
  const { sky, sun } = makeSky(scene, root, renderer, opts);
  await step('Growing trees');

  // ── tree placement ──
  const trees = [{ x: 0, z: 0, r: 1.75, h: 25, giant: true }];
  const place = (count, r0, r1, gap, make) => {
    for (let n = 0, tries = 0; n < count && tries < 4000; tries++) {
      const a = R() * 6.283, d = Math.sqrt(lerp(r0 * r0, r1 * r1, R())), x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 2 || Math.hypot(x - 3, z - 11) < 4.5) continue;
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < gap + (t.giant ? 3 : 0))) continue;
      trees.push({ x, z, ...make() }); n++;
    }
  };
  place(34, 8, 45, 6.2, () => ({ r: lerp(0.34, 0.68, R()), h: lerp(12, 19, R()) }));
  place(opts.low ? 34 : 60, 58, 84, 4.8, () => ({ r: lerp(0.35, 0.6, R()), h: lerp(11, 17, R()), far: true }));

  for (let i = trees.length - 1; i > 0; i--) if (TUNNEL.near(trees[i].x, trees[i].z, 1.2) || Math.hypot(trees[i].x - COMPUTER[0], trees[i].z - COMPUTER[1]) < 3) trees.splice(i, 1);

  // ── terrain ──
  const size = 184, seg = opts.low ? 184 : 230, terrain = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
  const tp = terrain.attributes.position, blend = new Float32Array(tp.count * 2);
  for (let i = 0; i < tp.count; i++) tp.setY(i, groundHeight(tp.getX(i), tp.getZ(i)));
  terrain.computeVertexNormals();
  const occlusion = (x, z) => { let o = 1; for (const t of trees) { const d = Math.hypot(t.x - x, t.z - z); if (d < 6) o *= 1 - 0.55 * Math.exp(-Math.max(0, d - t.r) / 0.9); } return o; };
  paint(terrain, (x, y, z) => {
    const d = Math.hypot(x - POND.x, z - POND.z), wet = d < 13 ? smooth(POND.level - 0.1, POND.level + 0.35, y) : 1;
    return occlusion(x, z) * lerp(0.38, 1, wet) * TUNNEL.shade(x, z);
  });
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), z = tp.getZ(i), ny = terrain.attributes.normal.getY(i);
    blend[i * 2] = 1 - smooth(0.6, 0.86, ny);
    let near = 0; for (const t of trees) near = Math.max(near, 1 - clamp((Math.hypot(t.x - x, t.z - z) - t.r) / 3.2));
    const tx = TUNNEL.dx * TUNNEL.mouth - 3, tz = TUNNEL.dz * TUNNEL.mouth - 11, tk = clamp(((x - 3) * tx + (z - 11) * tz) / (tx * tx + tz * tz)), trail = Math.hypot(x - 3 - tx * tk, z - 11 - tz * tk) + noise(x * 0.3, z * 0.3, 0, 0, 8) * 0.8;
    const path = trail < 1.3 || TUNNEL.shade(x, z) < 1 ? 1.1 : Math.abs(noise(x * 0.05 + 4, z * 0.05, 0, 0, 55)) < 0.07 ? 0.75 : 0;
    blend[i * 2 + 1] = clamp(near * 0.9 + path + fbm(x * 0.12, z * 0.12, 3, 0, 0, 14) * 0.9 + 0.12);
  }
  terrain.setAttribute('blend', new THREE.BufferAttribute(blend, 2));
  const ground = new THREE.Mesh(terrain, layeredMaterial(T, true));
  ground.receiveShadow = ground.castShadow = true;
  root.add(ground); solids.push(terrain);

  // ── trees ──
  const bark = [], barkSolid = [], blobs = [];
  for (const t of trees) {
    const base = groundHeight(t.x, t.z) - 0.5, ph = R() * 6.28, lobes = 4 + ((R() * 3) | 0), lean = V((R() - 0.5) * 1.6, 0, (R() - 0.5) * 1.6);
    if (t.giant) lean.set(0, 0, 0);
    const n = t.giant ? 26 : t.far ? 8 : 15, pts = [];
    for (let i = 0; i < n; i++) {
      const k = Math.pow(i / (n - 1), 1.35), wob = t.giant ? 0.1 : 0.28;
      pts.push(V(t.x + lean.x * k * k + Math.sin(k * 5 + ph) * wob * k, base + k * t.h, t.z + lean.z * k * k + Math.cos(k * 4 + ph) * wob * k));
    }
    t.path = pts;
    const rad = (k, th) => {
      const y = Math.pow(k, 1.35) * t.h, root = Math.exp(-y * (t.giant ? 0.75 : 1.25)) * (0.95 + 0.6 * Math.cos(th * lobes + ph));
      return t.r * (1 - 0.72 * Math.pow(y / t.h, 0.9)) * (1 + root + 0.07 * Math.sin(th * 3 + y * 0.8 + ph) + 0.05 * Math.sin(th * 7 - y));
    };
    const trunk = tube(pts, rad, t.giant ? 30 : t.far ? 8 : 16, 0.38, Math.max(1, Math.round(t.r * 2.6)));
    paint(trunk, (x, y) => lerp(0.45, 1, smooth(0, 2.2, y - base - 0.4)));
    bark.push(trunk); barkSolid.push(trunk);
    const at = (y) => { const k = Math.pow(clamp(y / t.h), 1 / 1.35) * (n - 1), i = Math.min(n - 2, k | 0); return pts[i].clone().lerp(pts[i + 1], k - i); };
    const count = t.giant ? 13 : t.far ? 4 : 5 + ((R() * 4) | 0);
    for (let i = 0; i < count; i++) {
      const f = lerp(t.giant ? 0.42 : 0.36, 0.92, i / (count - 1)), a = i * 2.4 + ph, s = at(f * t.h), L = lerp(1, 0.5, f) * (t.giant ? 9.5 : lerp(4.2, 6, R())), up = lerp(0.18, 0.75, f);
      const bp = [];
      for (let q = 0; q < 6; q++) { const w = q / 5; bp.push(V(s.x + Math.cos(a + w * 0.35) * L * w, s.y + L * w * up + Math.sin(w * 3) * 0.25, s.z + Math.sin(a + w * 0.35) * L * w)); }
      const br = t.r * lerp(0.34, 0.2, f), g = tube(bp, (w) => br * (1 - 0.8 * w) + 0.02, t.far ? 5 : 8, 0.5, 1);
      paint(g, () => 0.92); bark.push(g); if (!t.far) barkSolid.push(g);
      blobs.push({ p: bp[5].clone().add(V(0, 0.4, 0)), r: L * 0.36 + 0.8, c: s, far: t.far });
      if (!t.far) blobs.push({ p: bp[3].clone().add(V(0, 0.9, 0)), r: L * 0.27 + 0.6, c: s });
    }
    blobs.push({ p: pts[n - 1].clone().add(V(0, 0.6, 0)), r: t.giant ? 4 : 2.6, c: pts[n - 3], far: t.far });
  }
  // fallen logs
  for (const [x, z, a, L, r] of [[-9, 17, 0.5, 8, 0.45], [12, 6, 2.2, 6.5, 0.38], [-22, -12, 1.2, 9, 0.5], [27, 12, -0.4, 7, 0.42], [9, -13.5, 0.25, 11, 0.4]]) {
    const pts = [];
    const y0 = groundHeight(x - Math.cos(a) * L / 2, z - Math.sin(a) * L / 2), y1 = groundHeight(x + Math.cos(a) * L / 2, z + Math.sin(a) * L / 2);
    for (let i = 0; i < 9; i++) { const k = i / 8; pts.push(V(x + Math.cos(a) * L * (k - 0.5), lerp(y0, y1, k) + r * 0.75, z + Math.sin(a) * L * (k - 0.5))); }
    const g = tube(pts, (k, th) => r * (k === 0 || k === 1 ? 0.02 : 1) * (1 + 0.07 * Math.sin(th * 5)), 14, 0.38, 2);
    paint(g, () => 0.85); bark.push(g); barkSolid.push(g);
  }
  const barkMesh = new THREE.Mesh(mergeGeometries(bark), packedMaterial(T.bark, { normalScale: new THREE.Vector2(1.5, 1.5) }));
  barkMesh.castShadow = barkMesh.receiveShadow = true;
  root.add(barkMesh); solids.push(...barkSolid);
  await step('Placing rocks');

  // ── rocks ──
  const rocks = [], rock = (x, z, s, sink, squash) => !TUNNEL.near(x, z, s) && Math.hypot(x - COMPUTER[0], z - COMPUTER[1]) > 2 + s && rocks.push(makeRock(R, opts.low, groundHeight, x, z, s, sink, squash));
  for (const [x, z, s, sq] of [[-14, 6, 3.6, 1.1], [-18, 8.5, 2.6, 0.9], [-12.5, 10, 1.7, 0.8], [15, 21, 3.4, 1.2], [18.5, 18.5, 2.2, 0.8], [-6, -21, 4, 1], [-1.5, -24, 2.7, 1.2], [31, -4, 3.8, 1.1], [-30, -22, 4.4, 1], [-33, 14, 4, 1.25], [8, 34, 4.2, 1], [30, 28, 4.6, 1.1], [12, -36, 4.4, 1.2]]) rock(x, z, s, 0.3, sq);
  for (let i = 0; i < 15; i++) { const a = i / 15 * 6.283 + R() * 0.3, d = POND.r - 1.3 + R() * 2; rock(POND.x + Math.cos(a) * d, POND.z + Math.sin(a) * d, lerp(0.35, 1.1, R()), 0.4, 0.7); }
  for (let i = 0; i < 34; i++) { const a = R() * 6.283, d = lerp(7, 47, Math.sqrt(R())); const x = Math.cos(a) * d, z = Math.sin(a) * d; if (Math.hypot(x - 3, z - 11) > 4) rock(x, z, lerp(0.3, 1.3, R() * R()), 0.42, 0.75); }
  for (const [d, s, k] of [[13, -2.4, 2.4], [14.5, 2.2, 2.6], [16.5, -0.4, 2.8], [18.5, -2.6, 2.6], [18.5, 2.4, 2.8]]) { const p = TUNNEL.at(TUNNEL.mouth + d, 0, s); rocks.push(makeRock(R, opts.low, () => TUNNEL.floor + 5.1, p.x, p.z, k, 0.35, 0.8)); }
  solids.push(...buildTunnel(root, TUNNEL, layeredMaterial(T, false), null, [0.62, 0.86, 1]));
  const rockGeo = mergeGeometries(rocks), rockMesh = new THREE.Mesh(rockGeo, layeredMaterial(T, false));
  rockMesh.castShadow = rockMesh.receiveShadow = true;
  root.add(rockMesh); solids.push(rockGeo);

  // ── wooden platforms, bridges, sign ──
  const { wood, ropes, platform, bridge, plankM } = carpentry(R), m4 = new THREE.Matrix4(), decks = [];
  const inner = trees.filter((t) => !t.far && !t.giant && Math.hypot(t.x, t.z) < 24).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z)).slice(0, 6).sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x));
  const trunkAt = (t, y) => t.path.reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a));
  const g0 = groundHeight(0, 0), main = { x: 0, y: g0 + 6.2, z: 0, r: 4.2 };
  platform(0, main.y, 0, main.r, 1.75);
  inner.forEach((t, i) => { const y = g0 + 4.2 + (i % 3) * 1.1, p = trunkAt(t, y), d = { x: p.x, y, z: p.z, r: 2.3 }; platform(d.x, d.y, d.z, d.r, t.r * 1.02); decks.push(d); });
  decks.forEach((d, i) => { if (i % 2 === 0) bridge(main, d); bridge(d, decks[(i + 1) % decks.length]); });
  // bracket fungi: a spiral ladder on the giant tree
  const shelf = [];
  for (let i = 0; i < 26; i++) {
    const y = 1 + i * 0.72, a = i * 0.95, tr = 1.75 * (1 - 0.72 * Math.pow(y / 25, 0.9)), g = new THREE.SphereGeometry(1, 14, 8);
    g.applyMatrix4(m4.compose(V(Math.cos(a) * tr, g0 + y, Math.sin(a) * tr), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -a, 0.12)), V(0.42, 0.09, 0.5)));
    paint(g, (x, yy, z) => { const e = clamp((Math.hypot(x, z) - tr) / 0.42), k = 0.7 + 0.3 * Math.sin(e * 22); return [lerp(1.0, 1.9, e) * k, lerp(0.7, 1.6, e) * k, lerp(0.5, 1.3, e) * k]; });
    shelf.push(g);
  }
  const boardPos = V(3, groundHeight(3, 7.2), 7.2);
  for (const s of [-1.05, 1.05]) wood.push(box(0.13, 2.1, 0.13, plankM(boardPos.x + s, boardPos.y + 0.8, boardPos.z, 0), 0.8));
  wood.push(box(2.4, 1.3, 0.07, plankM(boardPos.x, boardPos.y + 1.15, boardPos.z, 0), 0.75));
  tunnelSigns(root, TUNNEL, wood, box, groundHeight, [6.7, 10.2]);
  const woodGeo = mergeGeometries([...wood, ...shelf, ...ropes.map((g) => paint(g, () => 0.8))]);
  const woodMesh = new THREE.Mesh(woodGeo, packedMaterial(T.wood));
  woodMesh.castShadow = woodMesh.receiveShadow = true;
  root.add(woodMesh); solids.push(...wood, ...shelf);
  await step('Adding leaves');

  // ── leaf canopy ──
  const { sway, translucent } = foliage(wind), cards = [], nrm = [], tint = [], q = new THREE.Quaternion(), e = new THREE.Euler(), density = opts.low ? 0.55 : 1;
  for (const b of blobs) {
    const n = Math.round((b.far ? 20 : 52) * density * (b.r / 2.6) ** 1.6), shade = lerp(0.8, 1.15, R());
    for (let i = 0; i < n; i++) {
      const d = V(R() - 0.5, R() - 0.5, R() - 0.5).normalize(), rr = b.r * Math.cbrt(lerp(0.12, 1, R())), p = b.p.clone().add(V(d.x * rr, d.y * rr * 0.62, d.z * rr));
      const s = lerp(0.95, 1.6, R()) * (b.far ? 1.6 : density < 1 ? 1.3 : 1);
      q.setFromEuler(e.set((R() - 0.5) * 2.6, R() * 6.28, (R() - 0.5) * 2.6));
      cards.push(new THREE.Matrix4().compose(p, q, V(s, s, s)));
      const nn = p.clone().sub(b.c).normalize().add(d.multiplyScalar(0.9)).normalize(); nrm.push(nn.x, nn.y, nn.z);
      const k = shade * lerp(0.5, 1.1, clamp(rr / b.r * 0.7 + (d.y + 0.5) * 0.4)); tint.push(k * lerp(0.95, 1.15, R()), k, k * 0.9);
    }
  }
  const cardGeo = new THREE.PlaneGeometry(1, 1, opts.low ? 1 : 2, opts.low ? 1 : 2), cp = cardGeo.attributes.position;
  for (let i = 0; i < cp.count; i++) cp.setZ(i, -0.3 * (cp.getX(i) ** 2 + cp.getY(i) ** 2));
  cardGeo.setAttribute('aN', new THREE.InstancedBufferAttribute(new Float32Array(nrm), 3));
  const leafMat = new THREE.MeshStandardMaterial({ ...T.leaves, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.62, alphaToCoverage: true });
  leafMat.onBeforeCompile = (s) => {
    sway(s, 'transformed += vec3(w, w * .4, w * .7) * .035;'); translucent(s, '.9');
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aN;').replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\ntransformedNormal = normalize(normalMatrix * aN);');
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n{ vec2 px = vMapUv * 512.; float lod = .5 * log2(max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px)))); diffuseColor.a *= 1. + max(0., lod) * .28; }');
  };
  const leaves = new THREE.InstancedMesh(cardGeo, leafMat, cards.length);
  cards.forEach((m, i) => leaves.setMatrixAt(i, m));
  leaves.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(tint), 3);
  leaves.castShadow = leaves.receiveShadow = true; leaves.frustumCulled = false;
  root.add(leaves);

  // ── grass, in chunks so off-screen patches are skipped ──
  const bladeGeo = grassGeometry(R, opts.low), grassMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75 });
  grassMat.onBeforeCompile = (s) => {
    sway(s, 'float k = position.y * position.y; transformed.xz += vec2(w, w * .6) * .1 * k;'); translucent(s, '.7');
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  const chunks = new Map(), col = new THREE.Color(), grassMeshes = [];
  for (let i = 0; i < opts.grass; i++) {
    const a = R() * 6.283, d = Math.sqrt(R()) * 51, x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (fbm(x * 0.12, z * 0.12, 3, 0, 0, 14) + (R() - 0.5) * 0.5 > 0.24 || Math.abs(noise(x * 0.05 + 4, z * 0.05, 0, 0, 55)) < 0.05) continue;
    const y = groundHeight(x, z), slope = Math.abs(groundHeight(x + 0.4, z) - y) + Math.abs(groundHeight(x, z + 0.4) - y);
    if (slope > 0.42 || (TUNNEL.near(x, z, -1) && TUNNEL.along(x, z) > TUNNEL.mouth - 1) || Math.hypot(x - COMPUTER[0], z - COMPUTER[1]) < 0.9 || (Math.hypot(x - POND.x, z - POND.z) < 13 && y < POND.level + 0.1)) continue;
    const key = `${Math.floor(x / 17)},${Math.floor(z / 17)}`, s = lerp(0.14, opts.low ? 0.3 : 0.4, R() * R() + 0.1);
    if (!chunks.has(key)) chunks.set(key, []);
    chunks.get(key).push([new THREE.Matrix4().compose(V(x, y - 0.03, z), q.setFromEuler(e.set((R() - 0.5) * 0.3, R() * 6.28, (R() - 0.5) * 0.3)).clone(), V(1.2, s, 1.2)), col.setHSL(lerp(0.2, 0.27, R()), lerp(0.45, 0.62, R()), lerp(0.09, 0.16, R())).toArray()]);
  }
  for (const list of chunks.values()) {
    const m = new THREE.InstancedMesh(bladeGeo, grassMat, list.length), c = new Float32Array(list.length * 3);
    list.forEach(([mm, cc], i) => { m.setMatrixAt(i, mm); c.set(cc, i * 3); });
    m.instanceColor = new THREE.InstancedBufferAttribute(c, 3); m.receiveShadow = true; m.computeBoundingSphere(); m.userData.full = list.length;
    root.add(m); grassMeshes.push(m);
  }

  // ── ferns ──
  const fr = [], fernGeo = (() => {
    for (let i = 0; i < 8; i++) {
      const g = new THREE.PlaneGeometry(0.42, 1, 2, 5).translate(0, 0.5, 0), p = g.attributes.position;
      for (let k = 0; k < p.count; k++) { const y = p.getY(k), x = p.getX(k); p.setXYZ(k, x, Math.sin(y * 1.75) * 0.52 - Math.abs(x) * 0.25, y * 0.85); }
      g.computeVertexNormals(); g.rotateY(i / 8 * 6.283 + R() * 0.4); fr.push(g);
    }
    const g = mergeGeometries(fr), n = g.attributes.normal; for (let i = 0; i < n.count; i++) if (n.getY(i) < 0) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
    return g;
  })();
  const fernMat = new THREE.MeshStandardMaterial({ ...T.fern, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.7, alphaToCoverage: true });
  fernMat.onBeforeCompile = (s) => { sway(s, 'transformed += vec3(w, 0., w) * .025 * length(position.xz);'); translucent(s, '.8'); s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'); };
  const fm = [];
  for (const t of trees) for (let i = 0; i < (t.far ? 1 : 7); i++) { const a = R() * 6.28, d = t.r * 1.9 + R() * 2.4, x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d, s = lerp(0.7, 1.5, R()); fm.push(new THREE.Matrix4().compose(V(x, groundHeight(x, z) - 0.05, z), q.setFromEuler(e.set(0, R() * 6.28, 0)), V(s, s, s))); }
  const ferns = new THREE.InstancedMesh(fernGeo, fernMat, fm.length);
  fm.forEach((m, i) => { ferns.setMatrixAt(i, m); ferns.setColorAt(i, col.setScalar(lerp(0.75, 1.25, R()))); });
  ferns.receiveShadow = ferns.castShadow = true; root.add(ferns);

  // ── pond ──
  const water = new THREE.Mesh(new THREE.CircleGeometry(POND.r + 1.5, 48).rotateX(-Math.PI / 2).translate(POND.x, POND.level, POND.z),
    new THREE.MeshStandardMaterial({ color: 0x0f1f1a, roughness: 0.04, transparent: true, opacity: 0.8, normalMap: T.water.normal, normalScale: new THREE.Vector2(0.22, 0.22), envMapIntensity: 1.9 }));
  T.water.normal.repeat.set(5, 5); water.receiveShadow = true; root.add(water);

  // ── drifting pollen in the light ──
  const pc = opts.low ? 250 : 700, pp = new Float32Array(pc * 3);
  for (let i = 0; i < pc; i++) pp.set([(R() - 0.5) * 70, R() * 11, (R() - 0.5) * 70], i * 3);
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(pp, 3));
  const dustMat = new THREE.PointsMaterial({ color: 0xffe9bd, size: 0.035, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
  dustMat.onBeforeCompile = (s) => { s.uniforms.wind = wind; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float wind;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += vec3(sin(wind * .3 + position.z), sin(wind * .4 + position.x) * .6, cos(wind * .25 + position.y * 2.)) * .8;'); };
  const dust = new THREE.Points(dustGeo, dustMat); dust.frustumCulled = false; root.add(dust);

  // ── info board ──
  const setBoard = makeBoard(root, boardPos);
  await step('Building collision');

  let grassK = 1;
  const computer = { pos: V(COMPUTER[0], groundHeight(...COMPUTER), COMPUTER[1]), yaw: 1.09 }; solids.push(...computerSolids(computer));
  const collision = new Collision(solids);
  const spawns = Array.from({ length: 10 }, (_, i) => { const a = i * 0.62 + 0.4, x = 3 + Math.cos(a) * 2.4, z = 11.5 + Math.sin(a) * 1.8; return V(x, groundHeight(x, z) + 0.9, z); });
  return {
    root, collision, sun, spawns, setBoard, trees, decks, main, radius: 74, tunnel: TUNNEL, computer, lava: { from: -3.6, to: g0 + 2.7 }, view: [V(7.5, 3.6, 17), V(-0.5, 2.6, 5)],
    surface: (p) => (Math.hypot(p.x - POND.x, p.z - POND.z) < POND.r + 1 && p.y < POND.level + 0.06 ? 'water' : 'ground'),
    grassDensity(k) { grassK = k; },
    update(t, eye) {
      for (const m of grassMeshes) { const d = Math.max(0, m.boundingSphere.center.distanceTo(eye) - 13); m.count = Math.round(m.userData.full * grassK * clamp(1.25 - d / 34, 0.22, 1)); }
      wind.value = t; T.water.normal.offset.set(t * 0.012, t * 0.008); if (sky.material.uniforms.time) sky.material.uniforms.time.value = t; },
  };
}
