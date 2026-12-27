// Seeded random + noise that tiles (used for textures and terrain).
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export function hash(x, y, s) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const mod = (a, n) => ((a % n) + n) % n;

// Gradient noise, about -1..1. px/py = period (0 = no tiling).
const GX = new Float32Array(1024), GY = new Float32Array(1024);
for (let i = 0; i < 1024; i++) { GX[i] = Math.cos(i / 1024 * 6.2831853); GY[i] = Math.sin(i / 1024 * 6.2831853); }
function corner(ix, iy, s) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 22;
}
export function noise(x, y, px = 0, py = px, s = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  let ax = x0, bx = x0 + 1, ay = y0, by = y0 + 1;
  if (px) { ax = mod(ax, px); bx = mod(bx, px); }
  if (py) { ay = mod(ay, py); by = mod(by, py); }
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = corner(ax, ay, s), b = corner(bx, ay, s), c = corner(ax, by, s), d = corner(bx, by, s);
  const n0 = GX[a] * fx + GY[a] * fy, n1 = GX[b] * (fx - 1) + GY[b] * fy, n2 = GX[c] * fx + GY[c] * (fy - 1), n3 = GX[d] * (fx - 1) + GY[d] * (fy - 1);
  const t = n0 + (n1 - n0) * u; return 1.5 * (t + (n2 + (n3 - n2) * u - t) * v);
}
export function fbm(x, y, oct, px = 0, py = px, s = 0) {
  let a = 0.5, r = 0;
  for (let i = 0; i < oct; i++) { r += a * noise(x, y, px, py, s + i * 17); x *= 2; y *= 2; px *= 2; py *= 2; a *= 0.5; }
  return r;
}
// Cell noise: [distance to nearest, distance to second nearest, cell id]
export function cells(x, y, px, py, s = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  let a = 9, b = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = mod(x0 + i, px), cy = mod(y0 + j, py);
    const d = Math.hypot(x0 + i + hash(cx, cy, s) - x, y0 + j + hash(cx, cy, s + 1) - y);
    if (d < a) { b = a; a = d; id = hash(cx, cy, s + 2); } else if (d < b) b = d;
  }
  return [a, b, id];
}
