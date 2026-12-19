import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32, fbm, smoothstep } from './noise.js';
import { addWind } from './wind.js';
import { addSeason, addBark } from './surfaceFx.js';

// ------------------------------------------------------------------ geometry helpers
// Deterministic per-position hash, so vertices shared by several faces of a non-indexed
// geometry get identical displacement/colour (no cracks).
function hashPos(x, y, z, seed) {
  const s = Math.sin(Math.round(x * 1e3) * 12.9898 + Math.round(y * 1e3) * 78.233 + Math.round(z * 1e3) * 37.719 + seed * 4.7) * 43758.5453;
  return s - Math.floor(s);
}

function finish(geo) {
  geo = geo.index ? geo.toNonIndexed() : geo;
  if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  return geo;
}

/** Vertex colours: base colour, darker at the bottom of the part, small per-vertex jitter. */
function paint(geo, color, { y0 = null, y1 = null, dark = 0.55, jitter = 0.12, seed = 1, spots = null } = {}) {
  const pos = geo.getAttribute('position');
  const n = pos.count;
  if (y0 === null || y1 === null) {
    geo.computeBoundingBox();
    y0 = geo.boundingBox.min.y; y1 = geo.boundingBox.max.y;
  }
  const base = new THREE.Color(color);
  const c = new THREE.Color();
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const t = THREE.MathUtils.clamp((y - y0) / (y1 - y0 || 1), 0, 1);
    const h = hashPos(x, y, z, seed);
    const k = dark + (1 - dark) * t + (h - 0.5) * jitter;
    c.copy(base).multiplyScalar(k);
    if (spots && hashPos(x, y, z, seed + 9) < spots.amount) c.set(spots.color);
    arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Lumpy blob (foliage clump). */
function blob(r, detail, x, y, z, sx, sy, sz, rough, seed) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
    const k = 1 + (hashPos(vx, vy, vz, seed) - 0.5) * rough;
    p.setXYZ(i, vx * k * sx, vy * k * sy, vz * k * sz);
  }
  g.translate(x, y, z);
  return g;
}

/** Tapered limb between two points. */
function limb(a, b, r0, r1, segs = 6) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, segs, 1);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate(a.x, a.y, a.z);
  return g;
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const BARK = 0x6b4a2f;

// ------------------------------------------------------------------ species
function spruce(rnd, seed) {
  const parts = [];
  const H = 10 + rnd() * 5;
  parts.push(paint(finish(limb(V(0, -0.3, 0), V(0, H * 0.35, 0), 0.32, 0.2, 7)), BARK, { dark: 0.6 }));
  const tiers = 6 + Math.floor(rnd() * 3);
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const r = THREE.MathUtils.lerp(2.9, 0.55, t) * (0.9 + rnd() * 0.2);
    const h = THREE.MathUtils.lerp(3.0, 1.6, t);
    const y = 1.6 + t * (H - 3.2);
    const cone = new THREE.ConeGeometry(r, h, 10, 2, false);
    const p = cone.getAttribute('position');
    for (let k = 0; k < p.count; k++) {
      const vx = p.getX(k), vy = p.getY(k), vz = p.getZ(k);
      const rr = Math.hypot(vx, vz);
      const j = 1 + (hashPos(vx, vy, vz, seed + i) - 0.5) * 0.45;
      // drooping, ragged rim
      p.setXYZ(k, vx * j, vy - (rr / r) * 0.35 * (vy < 0 ? 1 : 0), vz * j);
    }
    cone.rotateY(rnd() * Math.PI);
    cone.translate(0, y + h / 2, 0);
    parts.push(paint(finish(cone), 0x2d6b3a, { dark: 0.45, jitter: 0.25, seed: seed + i }));
  }
  return mergeGeometries(parts);
}

function pine(rnd, seed) {
  const parts = [];
  const H = 8 + rnd() * 3;
  const lean = (rnd() - 0.5) * 0.8;
  const top = V(lean, H, lean * 0.5);
  parts.push(paint(finish(limb(V(0, -0.3, 0), top, 0.34, 0.16, 7)), 0x8a5a36, { dark: 0.7, jitter: 0.2, seed }));
  const n = 4 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd();
    const d = 1.2 + rnd() * 1.4;
    const y = H - 1.5 + rnd() * 2.2;
    const end = V(lean + Math.cos(a) * d, y, lean * 0.5 + Math.sin(a) * d);
    parts.push(paint(finish(limb(V(lean * (y / H), y - 1.2, lean * 0.5 * (y / H)), end, 0.1, 0.05, 5)), 0x7a5232, { dark: 0.8 }));
    parts.push(paint(finish(blob(1.3 + rnd() * 0.6, 1, end.x, end.y + 0.2, end.z, 1.25, 0.55, 1.25, 0.5, seed + i)), 0x3c6e34, { dark: 0.5, jitter: 0.25, seed: seed + i }));
  }
  parts.push(paint(finish(blob(1.6, 1, top.x, top.y + 0.3, top.z, 1.2, 0.6, 1.2, 0.5, seed + 20)), 0x3f7536, { dark: 0.5, jitter: 0.25, seed }));
  return mergeGeometries(parts);
}

function oak(rnd, seed, leaf = 0x4b8b36, bark = BARK) {
  const parts = [];
  const H = 3 + rnd() * 1.2;
  parts.push(paint(finish(limb(V(0, -0.3, 0), V(0, H, 0), 0.48, 0.34, 8)), bark, { dark: 0.6, jitter: 0.2, seed }));
  const crownY = H + 2.4;
  const branches = 3 + Math.floor(rnd() * 2);
  for (let i = 0; i < branches; i++) {
    const a = (i / branches) * Math.PI * 2 + rnd() * 0.8;
    const end = V(Math.cos(a) * (1.6 + rnd()), crownY - 0.3 + rnd() * 1.2, Math.sin(a) * (1.6 + rnd()));
    parts.push(paint(finish(limb(V(0, H - 0.3, 0), end, 0.22, 0.1, 6)), bark, { dark: 0.75 }));
  }
  const blobs = 6 + Math.floor(rnd() * 3);
  for (let i = 0; i < blobs; i++) {
    const a = rnd() * Math.PI * 2, d = rnd() * 2.2;
    const r = 1.5 + rnd() * 1.0;
    parts.push(blob(r, 1, Math.cos(a) * d, crownY + (rnd() - 0.3) * 1.8, Math.sin(a) * d, 1.1, 0.85, 1.1, 0.45, seed + i));
  }
  const crown = finish(mergeGeometries(parts.splice(1 + branches)));
  crown.computeBoundingBox();
  paint(crown, leaf, { dark: 0.45, jitter: 0.22, seed, y0: crown.boundingBox.min.y, y1: crown.boundingBox.max.y });
  parts.push(crown);
  return mergeGeometries(parts);
}

function birch(rnd, seed) {
  const parts = [];
  const H = 8 + rnd() * 3;
  const lean = (rnd() - 0.5) * 0.6;
  const top = V(lean, H, 0);
  const trunk = finish(limb(V(0, -0.3, 0), top, 0.2, 0.09, 7));
  parts.push(paint(trunk, 0xeae6da, { dark: 0.85, jitter: 0.1, seed, spots: { amount: 0.22, color: 0x2a2622 } }));
  const n = 4 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const t = 0.45 + (i / n) * 0.55;
    const a = rnd() * Math.PI * 2;
    const c = V(lean * t + Math.cos(a) * 0.7, H * t + 0.8, Math.sin(a) * 0.7);
    parts.push(paint(finish(blob(0.9 + rnd() * 0.5, 1, c.x, c.y, c.z, 0.9, 1.45, 0.9, 0.5, seed + i)), 0x8fbf4c, { dark: 0.55, jitter: 0.25, seed: seed + i }));
  }
  return mergeGeometries(parts);
}

function poplar(rnd, seed) {
  const parts = [];
  const H = 11 + rnd() * 4;
  parts.push(paint(finish(limb(V(0, -0.3, 0), V(0, 3, 0), 0.35, 0.25, 7)), BARK, { dark: 0.6 }));
  const n = 5;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const r = THREE.MathUtils.lerp(1.5, 0.8, t);
    parts.push(blob(r, 1, (rnd() - 0.5) * 0.4, 3.2 + t * (H - 4), (rnd() - 0.5) * 0.4, 1, 1.7, 1, 0.4, seed + i));
  }
  const crown = finish(mergeGeometries(parts.splice(1)));
  paint(crown, 0x5d913a, { dark: 0.5, jitter: 0.2, seed });
  parts.push(crown);
  return mergeGeometries(parts);
}

function bush(rnd, seed, color = 0x4f7f32) {
  const parts = [];
  const n = 3 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, d = rnd() * 0.9;
    parts.push(blob(0.6 + rnd() * 0.5, 1, Math.cos(a) * d, 0.35 + rnd() * 0.4, Math.sin(a) * d, 1.2, 0.8, 1.2, 0.5, seed + i));
  }
  const g = finish(mergeGeometries(parts));
  return paint(g, color, { dark: 0.5, jitter: 0.25, seed });
}

// autumn trees: light, slightly warm crown; the final hue comes from the per-instance colour
const autumn = (rnd, seed) => oak(rnd, seed, 0xfff0d8, 0x9a7a5a);

// Species table. `where` gives a weight from the local biome values.
const SPECIES = [
  { name: 'spruce', make: spruce, variants: 3, scale: [0.8, 1.3], where: (b) => 0.4 + b.conifer * 2.2 + b.altitude * 2 },
  { name: 'pine', make: pine, variants: 3, scale: [0.85, 1.25], where: (b) => 0.3 + b.conifer * 1.4 },
  { name: 'oak', make: oak, variants: 3, scale: [0.8, 1.25], where: (b) => (1.6 - b.conifer * 1.2) * (1 - b.altitude) },
  { name: 'birch', make: birch, variants: 3, scale: [0.85, 1.2], where: (b) => (0.9 + b.wet) * (1 - b.altitude) },
  { name: 'poplar', make: poplar, variants: 2, scale: [0.9, 1.2], where: (b) => 0.35 * (1 - b.conifer) * (1 - b.altitude) },
  { name: 'autumn', make: autumn, variants: 3, scale: [0.8, 1.15], where: (b) => b.autumn * 1.4 * (1 - b.altitude), autumn: true },
  { name: 'bush', make: bush, variants: 4, scale: [0.7, 1.6], where: (b) => 0.9 + b.wet * 1.5, bush: true },
];

const AUTUMN_TINTS = [0xff8a3a, 0xffb02e, 0xe8502a, 0xffd25a, 0xc8402a];

/**
 * Forest as one BatchedMesh: many species/variants drawn together with per-tree frustum culling
 * (also for the shadow pass).
 */
export function buildForest(terrain, index, avoid, { count = 2200 } = {}) {
  const rnd = mulberry32(4242);

  // geometry variants
  const geos = [];
  for (const sp of SPECIES) {
    sp.ids = [];
    for (let v = 0; v < sp.variants; v++) geos.push({ sp, geo: sp.make(rnd, 100 * geos.length + 1) });
  }
  let maxVerts = 0;
  for (const g of geos) maxVerts += g.geo.getAttribute('position').count;

  const material = addWind(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { height: 10, amount: 0.35 });
  addSeason(material, 'foliage');
  addBark(material);
  for (const sp of SPECIES) sp.boxes = [];
  for (const g of geos) { g.geo.computeBoundingBox(); g.sp.boxes.push(g.geo.boundingBox); }
  const batched = new THREE.BatchedMesh(count, maxVerts, undefined, material);
  for (const g of geos) g.sp.ids.push(batched.addGeometry(g.geo));

  const okSpot = (x, z, clearance) => {
    if (index.distance(x, z, clearance) < clearance) return false;
    if (terrain.blocked(x, z, 2)) return false;
    for (const a of avoid) if (Math.abs(x - a.x) < a.hx && Math.abs(z - a.z) < a.hz) return false;
    return true;
  };

  const R = terrain.parkRadius + 650;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  const weights = new Array(SPECIES.length);
  const items = [];
  let placed = 0, tries = 0;

  while (placed < count && tries < count * 25) {
    tries++;
    const rr = Math.sqrt(rnd()) * R;
    const a = rnd() * Math.PI * 2;
    const x = terrain.cx + Math.cos(a) * rr, z = terrain.cz + Math.sin(a) * rr;
    const density = fbm(x * 0.007 + 3, z * 0.007 - 7, 3);
    if (density < 0.42 && rnd() > 0.12) continue; // clearings, with a few lone trees
    const y = terrain.heightAt(x, z);
    if (y > 175) continue;

    const biome = {
      conifer: smoothstep(0.35, 0.65, fbm(x * 0.004 - 11, z * 0.004 + 5, 3)),
      altitude: smoothstep(20, 150, y),
      wet: terrain.lake ? 1 - smoothstep(terrain.lake.r * 1.2, terrain.lake.r * 3, Math.hypot(x - terrain.lake.x, z - terrain.lake.z)) : 0,
      autumn: smoothstep(0.55, 0.7, fbm(x * 0.01 + 40, z * 0.01 - 40, 2)),
    };
    let total = 0;
    SPECIES.forEach((sp, i) => { weights[i] = Math.max(0, sp.where(biome)); total += weights[i]; });
    let pick = rnd() * total, si = 0;
    while (si < SPECIES.length - 1 && pick > weights[si]) { pick -= weights[si]; si++; }
    const sp = SPECIES[si];

    if (!okSpot(x, z, sp.bush ? 5 : 8)) continue;

    const sc = sp.scale[0] + rnd() * (sp.scale[1] - sp.scale[0]);
    p.set(x, y - 0.1, z);
    q.setFromAxisAngle(up, rnd() * Math.PI * 2);
    s.set(sc * (0.9 + rnd() * 0.2), sc * (0.85 + rnd() * 0.3), sc * (0.9 + rnd() * 0.2));
    const vi = Math.floor(rnd() * sp.ids.length);
    const id = batched.addInstance(sp.ids[vi]);
    const box = sp.boxes[vi];
    batched.setMatrixAt(id, m.compose(p, q, s));
    if (sp.autumn) c.set(AUTUMN_TINTS[Math.floor(rnd() * AUTUMN_TINTS.length)]);
    else c.setHSL(0.25 + (rnd() - 0.5) * 0.12, 0.35, 0.88 + rnd() * 0.12).lerp(new THREE.Color(1, 1, 1), 0.55);
    batched.setColorAt(id, c);
    items.push({
      x, y, z, r: (sp.bush ? 1.4 : 3.2) * sc, bush: !!sp.bush, conifer: sp.name === 'spruce' || sp.name === 'pine', tint: c.getHex(),
      crownY: y + box.max.y * s.y * 0.62, crownR: Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 0.42 * s.x, top: y + box.max.y * s.y,
    });
    placed++;
  }

  batched.castShadow = true;
  batched.receiveShadow = true;
  batched.name = 'forest';
  return { mesh: batched, items };
}
