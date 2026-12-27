// The rising lava of Floor is Lava.
import * as THREE from 'three';

const NOISE = `
  varying vec2 vP; uniform float time;
  vec2 h2(vec2 p) { p = mod(p, 251.); return fract(sin(vec2(dot(p, vec2(12.7, 31.1)), dot(p, vec2(26.9, 18.3)))) * 4375.5); }
  float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i).x, h2(i + vec2(1, 0)).x, f.x), mix(h2(i + vec2(0, 1)).x, h2(i + 1.).x, f.x), f.y); }
  float plates(vec2 p) { vec2 i = floor(p), f = fract(p); float a = 8., b = 8.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), o = h2(i + g); o = .5 + .38 * sin(time * .25 + 6.28 * o); float d = length(g + o - f); if (d < a) { b = a; a = d; } else b = min(b, d); } return b - a; }`; // 0 along the cracks

export function makeLava() {
  const time = { value: 0 }, m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.time = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position.xz + 100.;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + NOISE)
      .replace('#include <map_fragment>', `
        vec2 q = vP + vec2(time * .12, time * .05); float w = n2(q * 1.1), big = n2(q * .16 + 9.);
        float crack = plates(q * .42 + (vec2(w, n2(q * 1.1 + 31.)) - .5) * .55);
        float heat = 1. - smoothstep(0., .1 + .3 * big * big, crack), crust = .5 + .5 * n2(q * 5.) * n2(q * 13.);
        heat *= .8 + .2 * sin(time * 1.3 + big * 20.);
        diffuseColor.rgb = vec3(.05, .032, .027) * crust;`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vec3(.1, .009, .001) * (1. - smoothstep(0., .6, crack)) + vec3(1.5, .17, .012) * heat + vec3(1.3, .62, .1) * heat * heat * heat * heat;');
  };
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(88, 64).rotateX(-Math.PI / 2), m); mesh.visible = false; mesh.receiveShadow = true; mesh.renderOrder = 2;
  return { mesh, update(y, bottom, t) { mesh.visible = y > bottom + 0.02; mesh.position.y = y; time.value = t; } };
}
