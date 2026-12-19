import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32, fbm } from './noise.js';
import { addWind } from './wind.js';
import { addSeason } from './surfaceFx.js';

function setColors(geo, fn) {
  const pos = geo.getAttribute('position');
  const arr = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    fn(pos.getY(i), c);
    arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  // grass is lit like a surface facing up: soft, even shading from any side
  const nor = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) nor[i * 3 + 1] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return geo;
}

function tuftGeometry(rnd, blades = 7) {
  const pos = [];
  for (let b = 0; b < blades; b++) {
    const a = rnd() * Math.PI * 2, d = rnd() * 0.22;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const h = 0.32 + rnd() * 0.35, w = 0.035 + rnd() * 0.03;
    const rot = rnd() * Math.PI;
    const ox = Math.cos(rot) * w, oz = Math.sin(rot) * w;
    const lean = (rnd() - 0.5) * 0.25;
    pos.push(x - ox, 0, z - oz, x + ox, 0, z + oz, x + lean, h, z + lean * 0.5);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const base = new THREE.Color(0x2c5420), tip = new THREE.Color(0xa6c95e);
  return setColors(g, (y, c) => c.copy(base).lerp(tip, Math.min(1, y / 0.6)));
}

function flowerGeometry() {
  const parts = [];
  // stem
  const stem = new THREE.BufferGeometry();
  stem.setAttribute('position', new THREE.Float32BufferAttribute([-0.012, 0, 0, 0.012, 0, 0, 0, 0.42, 0], 3));
  parts.push(setColors(stem, (y, c) => c.set(0x5d8a3a)));
  // flat 5-petal head, slightly cupped
  const head = [];
  const y = 0.42;
  for (let i = 0; i < 5; i++) {
    const a0 = (i / 5) * Math.PI * 2, a1 = a0 + 0.55, a2 = a0 - 0.55;
    head.push(0, y + 0.01, 0,
      Math.cos(a1) * 0.05, y + 0.02, Math.sin(a1) * 0.05,
      Math.cos(a0) * 0.085, y + 0.035, Math.sin(a0) * 0.085);
    head.push(0, y + 0.01, 0,
      Math.cos(a0) * 0.085, y + 0.035, Math.sin(a0) * 0.085,
      Math.cos(a2) * 0.05, y + 0.02, Math.sin(a2) * 0.05);
  }
  const hg = new THREE.BufferGeometry();
  hg.setAttribute('position', new THREE.Float32BufferAttribute(head, 3));
  parts.push(setColors(hg, (yy, c) => c.set(0xffffff)));
  return mergeGeometries(parts);
}

const FLOWER_COLORS = [0xffffff, 0xffe14a, 0xc77dff, 0xff7aa8, 0x6fa8ff, 0xff9a3c];

/**
 * Grass tufts and wildflowers along the track corridor (where the rider looks), one BatchedMesh
 * with per-instance culling. Instances shrink away with distance so there is no visible edge.
 */
export function buildGrass(terrain, index, avoid, { spacing = 2.1, corridor = 42 } = {}) {
  const rnd = mulberry32(777);
  const tufts = [tuftGeometry(rnd, 7), tuftGeometry(rnd, 9), tuftGeometry(rnd, 6)];
  const flower = flowerGeometry();
  const spots = [];

  const { minX, maxX, minZ, maxZ } = terrain.bounds;
  const lake = terrain.lake;
  for (let x = minX - corridor; x <= maxX + corridor; x += spacing) {
    for (let z = minZ - corridor; z <= maxZ + corridor; z += spacing) {
      const px = x + (rnd() - 0.5) * spacing, pz = z + (rnd() - 0.5) * spacing;
      if (index.distance(px, pz, corridor) >= corridor) continue;
      if (terrain.blocked(px, pz, -2)) continue;
      if (avoid.some((a) => Math.abs(px - a.x) < a.hx * 0.6 && Math.abs(pz - a.z) < a.hz * 0.8)) continue;
      const y = terrain.heightAt(px, pz);
      if (y > 6) continue;
      const patch = fbm(px * 0.06, pz * 0.06, 2);
      if (patch < 0.3) continue; // bare patches
      const isFlower = fbm(px * 0.03 + 9, pz * 0.03 - 2, 2) > 0.6 && rnd() < 0.35;
      spots.push({ x: px, y, z: pz, flower: isFlower, lush: patch });
    }
  }

  let verts = flower.getAttribute('position').count;
  for (const t of tufts) verts += t.getAttribute('position').count;
  const material = addWind(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), {
    height: 0.6, amount: 0.12, fadeStart: 38, fadeEnd: 58,
  });
  addSeason(material, 'foliage');
  const mesh = new THREE.BatchedMesh(spots.length, verts, undefined, material);
  const tuftIds = tufts.map((g) => mesh.addGeometry(g));
  const flowerId = mesh.addGeometry(flower);

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  for (const sp of spots) {
    const id = mesh.addInstance(sp.flower ? flowerId : tuftIds[Math.floor(rnd() * tuftIds.length)]);
    const sc = sp.flower ? 0.8 + rnd() * 0.6 : 0.8 + sp.lush * 0.9 + rnd() * 0.3;
    p.set(sp.x, sp.y - 0.03, sp.z);
    q.setFromAxisAngle(up, rnd() * Math.PI * 2);
    s.set(sc * (1 + rnd() * 0.6), sc, sc * (1 + rnd() * 0.6));
    mesh.setMatrixAt(id, m.compose(p, q, s));
    if (sp.flower) c.set(FLOWER_COLORS[Math.floor(rnd() * FLOWER_COLORS.length)]);
    else c.setHSL(0.22 + rnd() * 0.07, 0.3, 0.85 + rnd() * 0.15).lerp(new THREE.Color(1, 1, 1), 0.4);
    mesh.setColorAt(id, c);
  }
  mesh.sortObjects = false;     // opaque; sorting 30k instances per frame is wasted work
  mesh.receiveShadow = true;
  mesh.name = 'grass';
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}
