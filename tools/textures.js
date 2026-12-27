// Source of the images in /assets (the game itself does not load this file).
// Colour + roughness go in one texture, normals in another.
import * as THREE from 'three';
import { rng, clamp, lerp, smooth, noise, fbm, cells } from '../js/util.js';

function toTexture(data, size, srgb, aniso) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

// fn(u, v, out) fills out = [height, r, g, b, roughness], all 0..1
function surface(size, strength, aniso, fn) {
  const H = new Float32Array(size * size), col = new Uint8Array(size * size * 4), nor = new Uint8Array(size * size * 4);
  const o = [0, 0, 0, 0, 0];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    fn(x / size, y / size, o, x, y);
    const i = y * size + x;
    H[i] = o[0];
    for (let k = 0; k < 4; k++) col[i * 4 + k] = clamp(o[k + 1]) * 255;
  }
  const at = (x, y) => H[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y - 1) - at(x, y + 1)) * strength;
    const l = 1 / Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
    nor[i] = (dx * l * 0.5 + 0.5) * 255; nor[i + 1] = (dy * l * 0.5 + 0.5) * 255; nor[i + 2] = (l * 0.5 + 0.5) * 255; nor[i + 3] = 255;
  }
  return { map: toTexture(col, size, true, aniso), normal: toTexture(nor, size, false, aniso) };
}

function litter(size, aniso) {
  const rand = rng(77), n = size * size, H = new Float32Array(n), C = new Float32Array(n * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, f = fbm(x / size * 12, y / size * 12, 5, 12, 12, 3) + 0.5;
    H[i] = f * 0.35;
    C[i * 3] = lerp(0.16, 0.3, f); C[i * 3 + 1] = lerp(0.115, 0.22, f); C[i * 3 + 2] = lerp(0.075, 0.14, f);
  }
  const tones = [[0.42, 0.27, 0.13], [0.33, 0.2, 0.1], [0.5, 0.36, 0.17], [0.27, 0.19, 0.11], [0.38, 0.33, 0.15], [0.3, 0.3, 0.13]];
  for (let k = 0; k < 850; k++) {
    const cx = rand() * size, cy = rand() * size, L = size * lerp(0.018, 0.042, rand()), W = L * lerp(0.3, 0.5, rand());
    const a = rand() * 6.283, ca = Math.cos(a), sa = Math.sin(a), t = tones[(rand() * tones.length) | 0], sh = lerp(0.65, 1.15, rand()), lift = 0.4 + k / 850 * 0.4;
    const R = Math.ceil(L);
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const u = (i * ca + j * sa) / L, v = (-i * sa + j * ca) / W, w = 1 - u * u;
      if (w <= 0 || Math.abs(v) > w) continue;
      const p = ((Math.round(cy + j) % size + size) % size) * size + ((Math.round(cx + i) % size + size) % size);
      const vein = Math.abs(v) < 0.09 ? 0.75 : 1 - 0.12 * (Math.sin((u * 9 + Math.abs(v) * 3) * 3) > 0.75);
      H[p] = lift + 0.12 * Math.abs(v) + 0.06 * u;
      for (let c = 0; c < 3; c++) C[p * 3 + c] = t[c] * sh * vein;
    }
  }
  return surface(size, 4, aniso, (u, v, o, x, y) => {
    const i = y * size + x;
    o[0] = H[i]; o[1] = C[i * 3]; o[2] = C[i * 3 + 1]; o[3] = C[i * 3 + 2]; o[4] = 0.9 - 0.15 * (H[i] > 0.4);
  });
}

// Painted cut-outs (leaves, ferns) with colour bled under the transparent pixels.
function cutout(size, aniso, paint) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true });
  paint(g, size);
  const d = g.getImageData(0, 0, size, size).data, out = new Uint8Array(size * size * 4);
  let r = 0, gg = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const s = ((size - 1 - y) * size + x) * 4, t = (y * size + x) * 4, a = d[s + 3] > 60;
    out[t] = a ? d[s] : r / n; out[t + 1] = a ? d[s + 1] : gg / n; out[t + 2] = a ? d[s + 2] : b / n; out[t + 3] = d[s + 3];
  }
  const tex = toTexture(out, size, true, aniso);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function leaf(g, x, y, a, L, W, hue, sat, light) {
  g.save(); g.translate(x, y); g.rotate(a);
  const gr = g.createLinearGradient(0, -W, 0, W);
  gr.addColorStop(0, `hsl(${hue},${sat}%,${light * 0.78}%)`); gr.addColorStop(0.48, `hsl(${hue},${sat}%,${light}%)`);
  gr.addColorStop(0.52, `hsl(${hue},${sat}%,${light * 1.15}%)`); gr.addColorStop(1, `hsl(${hue},${sat}%,${light * 0.92}%)`);
  g.fillStyle = gr;
  g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(L * 0.25, -W, L * 0.7, -W * 0.8, L, 0); g.bezierCurveTo(L * 0.7, W * 0.8, L * 0.25, W, 0, 0); g.fill();
  g.strokeStyle = `hsla(${hue - 8},${sat * 0.8}%,${light * 1.5}%,.55)`; g.lineWidth = Math.max(1, W * 0.07);
  g.beginPath(); g.moveTo(0, 0); g.lineTo(L * 0.95, 0); g.stroke();
  g.restore();
}

export function makeTextures(size, aniso) {
  const T = {};
  T.rock = surface(size, 7, aniso, (u, v, o) => {
    const wx = fbm(u * 4, v * 4, 3, 4, 4, 9) * 0.5, wy = fbm(u * 4, v * 4, 3, 4, 4, 23) * 0.5;
    const [a, b] = cells(u * 5 + wx, v * 5 + wy, 5, 5, 5), crack = 1 - (1 - smooth(0, 0.045, b - a)) * smooth(0, 0.3, fbm(u * 3, v * 3, 3, 3, 3, 88) + 0.05);
    const f = fbm(u * 6, v * 6, 6, 6, 6, 1), ridge = 1 - Math.abs(fbm(u * 3, v * 3, 5, 3, 3, 40)) * 2.2;
    const lichen = smooth(0.12, 0.3, fbm(u * 7, v * 7, 5, 7, 7, 60)), speck = noise(u * 128, v * 128, 128, 128, 7);
    const h = 0.45 + f * 0.6 + ridge * 0.18 - (1 - crack) * 0.25;
    const s = 0.33 + f * 0.2 + ridge * 0.05 + speck * 0.025;
    o[0] = h + speck * 0.015;
    const k = 0.7 + crack * 0.3;
    o[1] = lerp(s * 1.04, 0.42, lichen * 0.4) * k; o[2] = lerp(s, 0.43, lichen * 0.4) * k; o[3] = lerp(s * 0.93, 0.32, lichen * 0.4) * k;
    o[4] = 0.78 + f * 0.25;
  });
  T.moss = surface(size, 5, aniso, (u, v, o) => {
    const big = fbm(u * 5, v * 5, 4, 5, 5, 3), fine = fbm(u * 48, v * 48, 3, 48, 48, 8), [a] = cells(u * 40, v * 40, 40, 40, 2);
    const h = 0.4 + big * 0.5 + fine * 0.4 + (1 - a) * 0.3, dry = smooth(0.05, 0.35, fbm(u * 9, v * 9, 4, 9, 9, 31));
    const l = 0.55 + h * 0.6;
    o[0] = h;
    o[1] = lerp(0.17, 0.33, dry) * l; o[2] = lerp(0.25, 0.29, dry) * l; o[3] = lerp(0.075, 0.12, dry) * l; o[4] = 0.95;
  });
  T.litter = litter(size, aniso);
  T.bark = surface(size, 6, aniso, (u, v, o) => {
    // long, broken vertical ridges: two scales of stretched ridge noise on a warped grid
    const w = fbm(u * 4, v * 4, 4, 4, 4, 2) * 1.3;
    const r1 = 1 - Math.min(1, Math.abs(noise(u * 13 + w, v * 3 + w * 0.6, 13, 3, 21)) * 2.3), r2 = 1 - Math.min(1, Math.abs(noise(u * 27 + w * 1.7, v * 7, 27, 7, 33)) * 2.1);
    const f = fbm(u * 40, v * 10, 4, 40, 10, 19), flake = fbm(u * 12, v * 16, 4, 12, 16, 44);
    const fissure = Math.pow(r1, 5) * 0.75 + Math.pow(r2, 5) * 0.35, h = 0.62 + flake * 0.35 + f * 0.3 - fissure * 0.6;
    const moss = smooth(0.08, 0.34, fbm(u * 3, v * 3, 5, 3, 3, 71)) * 0.6, l = clamp(0.42 + h * 0.75, 0.12, 1.3);
    o[0] = h; o[1] = lerp(0.285 * l, 0.17 * l, moss); o[2] = lerp(0.235 * l, 0.22 * l, moss); o[3] = lerp(0.185 * l, 0.09 * l, moss);
    o[4] = 0.93;
  });
  T.wood = surface(size, 3, aniso, (u, v, o) => {
    const w = fbm(u * 2, v * 6, 4, 2, 6, 5), g = Math.sin((v * 14 + w * 3) * 6.283) * 0.5 + 0.5, f = fbm(u * 6, v * 90, 3, 6, 90, 8);
    const crack = smooth(0.32, 0.4, fbm(u * 3, v * 40, 3, 3, 40, 15)), l = 0.62 + g * 0.22 + f * 0.4 - crack * 0.4;
    o[0] = 0.5 + g * 0.12 + f * 0.35 - crack * 0.4;
    o[1] = 0.47 * l; o[2] = 0.36 * l; o[3] = 0.25 * l; o[4] = 0.8;
  });
  T.water = surface(256, 5, aniso, (u, v, o) => {
    o[0] = fbm(u * 5, v * 5, 5, 5, 5, 4); o[1] = o[2] = o[3] = 1; o[4] = 1;
  });
  T.leaves = cutout(512, aniso, (g, s) => {
    const r = rng(5);
    g.lineCap = 'round';
    for (let k = 0; k < 15; k++) {
      const a = k / 15 * 6.283 + r() * 0.5, L = s * lerp(0.26, 0.43, r());
      g.strokeStyle = '#3b2c1b'; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(s / 2, s / 2); g.lineTo(s / 2 + Math.cos(a) * L, s / 2 + Math.sin(a) * L); g.stroke();
      for (let i = 0; i < 21; i++) {
        const t = lerp(0.1, 1, i / 20), side = i % 2 ? 1 : -1;
        leaf(g, s / 2 + Math.cos(a) * L * t, s / 2 + Math.sin(a) * L * t, a + side * lerp(0.4, 1.1, r()), s * lerp(0.05, 0.08, r()), s * lerp(0.015, 0.022, r()), lerp(78, 108, r()), lerp(40, 60, r()), lerp(15, 28, r()));
      }
    }
  });
  T.fern = cutout(512, aniso, (g, s) => {
    const r = rng(9);
    g.strokeStyle = '#4a5a24'; g.lineWidth = 6; g.beginPath(); g.moveTo(s / 2, s); g.lineTo(s / 2, s * 0.03); g.stroke();
    for (let i = 0; i < 30; i++) {
      const t = i / 29, y = s * lerp(0.93, 0.05, t), L = s * 0.46 * Math.sin(Math.PI * Math.pow(1 - t, 0.75) * 0.93 + 0.12);
      for (const d of [-1, 1]) for (let k = 0; k < 12; k++) {
        const q = k / 12, px = s / 2 + d * L * q, py = y - L * q * 0.3;
        for (const e of [-1, 1]) leaf(g, px, py, (d > 0 ? 0 : Math.PI) + e * 1.05 - d * 0.3, s * 0.03 * (1.15 - q), s * 0.008, lerp(82, 98, r()), 48, lerp(22, 32, r()));
      }
    }
  });
  return T;
}
