// Loads the baked surface textures. Colour maps keep roughness in their alpha channel.
import * as THREE from 'three';

export async function loadTextures(anisotropy) {
  const loader = new THREE.TextureLoader(), jobs = [], T = {};
  const get = (file, srgb, clamp) => {
    const t = loader.loadAsync(new URL(`../assets/${file}.webp`, import.meta.url).href).then((tex) => {
      tex.flipY = false; tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; tex.anisotropy = anisotropy;
      tex.wrapS = tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; return tex;
    });
    jobs.push(t); return t;
  };
  for (const n of ['rock', 'moss', 'litter', 'bark', 'wood']) { T[n] = {}; get(n, true).then((t) => { T[n].map = t; }); get(n + '_n', false).then((t) => { T[n].normal = t; }); }
  T.water = {}; get('water_n', false).then((t) => { T.water.normal = t; });
  for (const n of ['leaves', 'fern']) { T[n] = {}; get(n, true, true).then((t) => { T[n].map = t; }); get(n + '_a', false, true).then((t) => { T[n].alphaMap = t; }); }
  await Promise.all(jobs);
  return T;
}
