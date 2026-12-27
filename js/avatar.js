// Gorilla avatar: head + torso + two arms solved from three tracked points, with shell fur.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0), time = { value: 0 };
export const avatarTime = time;

function furMaterial(color, it, len) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uFur: color, uIt: it, uLen: { value: len }, uTime: time });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      uniform float uLen; attribute float shell; varying float vShell; varying vec3 vBase;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vShell = shell; vBase = position; transformed += normalize(objectNormal) * shell * uLen + vec3(0., -.45, -.15) * shell * shell * uLen;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform vec3 uFur; uniform float uIt, uTime; varying float vShell; varying vec3 vBase;
      float h3(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <map_fragment>', `
        vec3 cell = vBase * vec3(260., 200., 260.); float strand = h3(floor(cell)), tip = length(fract(cell) - .5);
        if (vShell > 0. && (strand * 1.1 < vShell || tip > .75 * (1. - vShell * .7))) discard;
        float clump = n3(vBase * 28.);
        vec3 fur = uFur * mix(.3, 1.25, vShell) * mix(.7, 1.2, clump) * mix(.85, 1.15, strand);
        float crack = smoothstep(.8, 1., 1. - abs(2. * n3(vBase * 15. + vec3(0., uTime * .12, 0.)) - 1.)) * mix(.55, 1., n3(vBase * 5. - uTime * .4));
        diffuseColor.rgb = mix(fur, vec3(.05, .02, .015), uIt);`)
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += uIt * mix(vec3(.12, .008, 0.), vec3(3.2, .62, .06), crack * crack);`);
  };
  m.customProgramCacheKey = () => 'fur';
  return m;
}

function ball(x, y, z, sx, sy, sz, seg = 22) { return new THREE.SphereGeometry(1, seg, Math.round(seg * 0.7)).scale(sx, sy, sz).translate(x, y, z); }
// Limb along +Y from 0 to 1 metre; scaled to the bone length.
function limb(r0, r1, bulge) {
  const p = []; for (let i = 0; i <= 12; i++) { const k = i / 12; p.push(new THREE.Vector2((r0 + (r1 - r0) * k + bulge * Math.sin(k * Math.PI)) * Math.sqrt(Math.min(1, Math.min(k, 1 - k) * 9 + 0.02)), k)); }
  return new THREE.LatheGeometry(p, 18);
}
const GEO = {
  torso: mergeGeometries([ball(0, -0.32, 0.05, 0.215, 0.215, 0.17), ball(0, -0.5, 0.06, 0.175, 0.16, 0.16), ball(-0.14, -0.23, 0.05, 0.12, 0.11, 0.12), ball(0.14, -0.23, 0.05, 0.12, 0.11, 0.12), ball(0, -0.16, 0.06, 0.12, 0.12, 0.12)]),
  head: mergeGeometries([ball(0, 0.035, 0.07, 0.125, 0.14, 0.15), ball(0, 0.135, 0.09, 0.075, 0.08, 0.12), ball(0, -0.05, 0.05, 0.1, 0.08, 0.1)]),
  upper: limb(0.085, 0.064, 0.02), fore: limb(0.062, 0.05, 0.024),
  face: mergeGeometries([ball(0, 0.0, -0.045, 0.088, 0.075, 0.045), ball(0, 0.044, -0.068, 0.092, 0.02, 0.032), ball(0, -0.055, -0.082, 0.064, 0.048, 0.054), ball(-0.02, -0.03, -0.122, 0.021, 0.018, 0.017, 12), ball(0.02, -0.03, -0.122, 0.021, 0.018, 0.017, 12), ball(-0.132, 0.02, 0.05, 0.014, 0.034, 0.027, 12), ball(0.132, 0.02, 0.05, 0.014, 0.034, 0.027, 12)]),
  jaw: ball(0, -0.088, -0.068, 0.05, 0.022, 0.048),
  nostril: mergeGeometries([ball(-0.02, -0.03, -0.136, 0.008, 0.007, 0.006, 8), ball(0.02, -0.03, -0.136, 0.008, 0.007, 0.006, 8)]),
  eyes: mergeGeometries([ball(-0.037, 0.017, -0.083, 0.0145, 0.0135, 0.012, 14), ball(0.037, 0.017, -0.083, 0.0145, 0.0135, 0.012, 14)]),
  iris: mergeGeometries([ball(-0.037, 0.016, -0.0925, 0.0062, 0.0062, 0.0035, 10), ball(0.037, 0.016, -0.0925, 0.0062, 0.0062, 0.0035, 10)]),
};
// Right hand, palm down, fingers toward -Z; mirrored for the left.
const handGeo = (m) => {
  const parts = [ball(0, 0, 0.005, 0.047, 0.024, 0.054, 16)];
  for (let i = 0; i < 4; i++) { const x = (-0.033 + i * 0.022) * m, L = [0.032, 0.038, 0.036, 0.027][i]; parts.push(ball(x, -0.003, -0.058, 0.0125, 0.0135, L * 0.8, 10), ball(x * 1.08, -0.013, -0.058 - L, 0.0115, 0.012, L * 0.62, 10)); }
  parts.push(ball(-0.049 * m, -0.008, -0.014, 0.014, 0.0135, 0.03, 10));
  return mergeGeometries(parts);
};
const HANDS = [handGeo(-1), handGeo(1)];
const skinMat = new THREE.MeshStandardMaterial({ color: 0x2a2320, roughness: 0.52 });
skinMat.onBeforeCompile = (s) => { // fine leather wrinkles
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vB;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = position;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vB;').replace('#include <map_fragment>', 'float wr = sin(vB.x * 420. + sin(vB.y * 300.) * 1.6) * sin(vB.y * 520. + sin(vB.z * 260.) * 1.6); diffuseColor.rgb *= .9 + .16 * wr;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness + wr * .1;');
};
const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1d0f08, roughness: 0.06, envMapIntensity: 1.6 });
const irisMat = new THREE.MeshStandardMaterial({ color: 0x5a2c0c, roughness: 0.05 });
const holeMat = new THREE.MeshStandardMaterial({ color: 0x050404, roughness: 0.9 });

function shelled(geo, mat, shells) {
  const g = geo.clone(), n = shells + 1, m = new THREE.InstancedMesh(g, mat, n), I = new THREE.Matrix4();
  g.setAttribute('shell', new THREE.InstancedBufferAttribute(Float32Array.from({ length: n }, (_, i) => (shells ? i / shells : 0)), 1));
  for (let i = 0; i < n; i++) m.setMatrixAt(i, I);
  m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
  return m;
}

function nameSprite() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false })); s.scale.set(0.64, 0.12, 1);
  s.set = (text) => { const g = c.getContext('2d'); g.clearRect(0, 0, 512, 96); g.font = '600 58px system-ui, sans-serif'; g.textAlign = 'center'; g.lineWidth = 10; g.lineJoin = 'round'; g.strokeStyle = 'rgba(10,14,8,.75)'; g.strokeText(text, 256, 68, 490); g.fillStyle = '#fff'; g.fillText(text, 256, 68, 490); t.needsUpdate = true; };
  return s;
}

export class Avatar {
  constructor(scene, { hue = 30, name = '', self = false, shells = 10 } = {}) {
    this.group = new THREE.Group(); scene.add(this.group);
    this.scene = scene; this.self = self;
    this.color = { value: new THREE.Color() }; this.it = { value: 0 }; this.itTarget = 0;
    this.mat = furMaterial(this.color, this.it, 0.032);
    const fur = (g) => { const m = shelled(g, this.mat, shells); this.group.add(m); return m; };
    const skin = (g, p = this.group, mt = skinMat) => { const m = new THREE.Mesh(g, mt); m.castShadow = true; m.receiveShadow = true; p.add(m); return m; };
    this.torso = fur(GEO.torso);
    this.arms = [0, 1].map((i) => ({ upper: fur(GEO.upper), fore: fur(GEO.fore), hand: skin(HANDS[i]) }));
    this.headGroup = new THREE.Group(); this.group.add(this.headGroup);
    this.headGroup.add(shelled(GEO.head, this.mat, shells));
    skin(GEO.face, this.headGroup); this.jaw = skin(GEO.jaw, this.headGroup); skin(GEO.nostril, this.headGroup, holeMat);
    this.eyes = skin(GEO.eyes, this.headGroup, eyeMat); this.iris = skin(GEO.iris, this.headGroup, irisMat);
    this.headGroup.visible = !self; // you are inside your own head
    this.tag = nameSprite(); this.tag.visible = !self; this.group.add(this.tag);
    this.yaw = null; this.blink = 2; this.mouth = 0;
    this.pose = { head: V(), headQ: new THREE.Quaternion(), hand: [V(), V()], handQ: [new THREE.Quaternion(), new THREE.Quaternion()] };
    this.setLook(hue, name);
  }
  setLook(hue, name) { this.color.value.setHSL(hue / 360, 0.5, 0.17); this.tag.set(name); }
  setIt(on) { this.itTarget = on ? 1 : 0; }

  update(dt) {
    const p = this.pose, f = V(0, 0, -1).applyQuaternion(p.headQ);
    this.it.value += (this.itTarget - this.it.value) * Math.min(1, dt * 5);
    if (Math.hypot(f.x, f.z) > 0.25) {
      const want = Math.atan2(-f.x, -f.z);
      if (this.yaw === null) this.yaw = want;
      let d = want - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, dt * 9);
    }
    const bodyQ = new THREE.Quaternion().setFromAxisAngle(UP, this.yaw || 0);
    // lean the chest toward the hands a little
    const mid = p.hand[0].clone().add(p.hand[1]).multiplyScalar(0.5).sub(p.head).applyQuaternion(bodyQ.clone().invert());
    const lean = new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.clamp(mid.z * 0.55, -0.5, 0.2), 0, THREE.MathUtils.clamp(-mid.x * 0.3, -0.25, 0.25)));
    this.torso.position.copy(p.head); this.torso.quaternion.copy(bodyQ).multiply(lean);
    this.headGroup.position.copy(p.head); this.headGroup.quaternion.copy(p.headQ);
    this.jaw.position.y = -this.mouth * 0.024;
    this.blink -= dt; if (this.blink < 0) this.blink = 2 + Math.random() * 4;
    this.eyes.scale.y = this.iris.scale.y = this.blink < 0.12 ? 0.15 : 1; this.eyes.position.y = this.iris.position.y = this.blink < 0.12 ? 0.014 : 0;

    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, arm = this.arms[i], wrist = V(0, 0.005, 0.045).applyQuaternion(p.handQ[i]).add(p.hand[i]);
      const sh = V(0.195 * s, -0.215, 0.05).applyQuaternion(this.torso.quaternion).add(p.head);
      const dir = wrist.clone().sub(sh), d = Math.max(0.05, dir.length()), scale = Math.max(1, d / 0.7), A = 0.35 * scale, B = 0.36 * scale; dir.divideScalar(d);
      const x = THREE.MathUtils.clamp((A * A - B * B + d * d) / (2 * d), -A, A), h = Math.sqrt(Math.max(0, A * A - x * x));
      const pole = V(0.75 * s, -0.25, 0.65).applyQuaternion(bodyQ); pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      const el = sh.clone().addScaledVector(dir, x).addScaledVector(pole, h);
      const bone = (m, a, b) => { const t = b.clone().sub(a), L = t.length(); m.position.copy(a).addScaledVector(t, -0.05); m.scale.set(1, L * 1.1, 1); m.quaternion.setFromUnitVectors(UP, t.divideScalar(L || 1)); };
      bone(arm.upper, sh, el); bone(arm.fore, el, wrist);
      arm.hand.position.copy(p.hand[i]); arm.hand.quaternion.copy(p.handQ[i]);
    }
    this.tag.position.copy(p.head); this.tag.position.y += 0.36;
  }
  dispose() { this.scene.remove(this.group); this.group.traverse((o) => { if (o.isInstancedMesh) { o.geometry.dispose(); o.dispose(); } }); this.mat.dispose(); this.tag.material.map.dispose(); this.tag.material.dispose(); }
}
