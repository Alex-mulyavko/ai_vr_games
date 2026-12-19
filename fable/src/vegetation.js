// Растительность: шесть пород деревьев, кусты, камни, трава и цветы.
// Каждая порода — один InstancedMesh (один draw call); разнообразие внутри
// породы дают поворот, наклон, пропорции и оттенок каждого экземпляра.
//
// Уровни детализации статические: зритель всегда едет по трассе, поэтому
// деревья дальше ~50 м от рельсов сразу строятся упрощёнными.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from './geo.js';
import { groundHeight, WORLD_CX, WORLD_CZ, WATER_Y } from './terrain.js';

/** Общий множитель количества: уменьшите, если на шлеме не хватает кадров. */
export const VEGETATION_DENSITY = 1;

const TREE_COUNT = 2800;
const BUSH_COUNT = 480;
const ROCK_COUNT = 240;
const GRASS_COUNT = 5500;
const FLOWER_COUNT = 900;

// ---------- помощники геометрии ----------

function hash(x, y, z, seed) {
  const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.19) * 43758.5453;
  return h - Math.floor(h);
}

/** Сдвигает вершины; совпадающие вершины сдвигаются одинаково, швов не появляется. */
export function jitter(geo, amount, seed) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = Math.round(p.getX(i) * 500) / 500;
    const y = Math.round(p.getY(i) * 500) / 500;
    const z = Math.round(p.getZ(i) * 500) / 500;
    p.setXYZ(
      i,
      x + (hash(x, y, z, seed) - 0.5) * 2 * amount,
      y + (hash(x, y, z, seed + 1) - 0.5) * 1.4 * amount,
      z + (hash(x, y, z, seed + 2) - 0.5) * 2 * amount,
    );
  }
  return geo;
}

/** Вертикальный градиент цвета + лёгкий шум: имитация затенения без теней. */
export function shade(geo, bottom, top, noise = 0.07, seed = 1) {
  const p = geo.attributes.position;
  geo.computeBoundingBox();
  const y0 = geo.boundingBox.min.y;
  const span = Math.max(geo.boundingBox.max.y - y0, 1e-4);
  const a = new THREE.Color(bottom);
  const b = new THREE.Color(top);
  const c = new THREE.Color();
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = Math.round(p.getX(i) * 100);
    const y = Math.round(p.getY(i) * 100);
    const z = Math.round(p.getZ(i) * 100);
    const k = 1 + (hash(x, y, z, seed) - 0.5) * 2 * noise;
    c.copy(a).lerp(b, (p.getY(i) - y0) / span);
    out[i * 3] = c.r * k;
    out[i * 3 + 1] = c.g * k;
    out[i * 3 + 2] = c.b * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return geo;
}

/** Геометрия из списка треугольников [x, y, z, ...]. */
function fromTriangles(verts) {
  const g = new THREE.BufferGeometry();
  const n = verts.length / 3;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

/** Конус без вырожденных треугольников: seg граней + (опционально) дно. */
function cone(r, h, seg, withBase) {
  const v = [];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const x0 = Math.cos(a0) * r;
    const z0 = Math.sin(a0) * r;
    const x1 = Math.cos(a1) * r;
    const z1 = Math.sin(a1) * r;
    v.push(0, h, 0, x1, 0, z1, x0, 0, z0);
    if (withBase) v.push(0, 0.25 * h, 0, x0, 0, z0, x1, 0, z1);
  }
  return fromTriangles(v);
}

function trunk(rTop, rBot, h, seg, bottom, top, hSeg = 1) {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, hSeg, true).toNonIndexed();
  g.translate(0, h / 2, 0);
  return shade(g, bottom, top, 0.1, 5);
}

function tier(r, h, y, seg, rot, withBase, bottom, top, seed) {
  const g = cone(r, h, seg, withBase);
  jitter(g, r * 0.11, seed);
  g.rotateY(rot);
  g.translate(0, y, 0);
  return shade(g, bottom, top, 0.08, seed);
}

export function blob(r, sx, sy, sz, x, y, z, bottom, top, seed, detail = 0) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  jitter(g, r * (detail ? 0.12 : 0.2), seed);
  g.scale(sx, sy, sz);
  g.rotateY(seed * 1.7);
  g.translate(x, y, z);
  return shade(g, bottom, top, 0.08, seed);
}

export function build(parts) {
  const g = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

// ---------- породы ----------

function spruceGeo() {
  const parts = [trunk(0.12, 0.2, 1.6, 5, 0x4f3622, 0x6b4a2e)];
  const n = 5;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    parts.push(
      tier(1.9 - 1.35 * t, 1.9 - 0.4 * t, 0.9 + i * 0.95, 7, i * 0.9, i === 0,
        new THREE.Color(0x245c30).lerp(new THREE.Color(0x2f7038), t),
        new THREE.Color(0x3f8a42).lerp(new THREE.Color(0x62ab52), t), 10 + i),
    );
  }
  return build(parts);
}

function firGeo() {
  const parts = [trunk(0.1, 0.18, 1.8, 5, 0x3d2c20, 0x574030)];
  const n = 6;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    parts.push(
      tier(1.25 - 0.9 * t, 2.0 - 0.6 * t, 1.2 + i * 1.15, 6, i * 1.3, i === 0,
        new THREE.Color(0x1c4a3e).lerp(new THREE.Color(0x245a48), t),
        new THREE.Color(0x2f7458).lerp(new THREE.Color(0x4a9670), t), 30 + i),
    );
  }
  return build(parts);
}

function pineGeo() {
  const G0 = 0x2a6040;
  const G1 = 0x5f9e55;
  const t = trunk(0.12, 0.22, 5.2, 5, 0x6b4630, 0xb8733f, 2);
  jitter(t, 0.05, 3);
  return build([
    t,
    blob(1.5, 1, 0.5, 1, 0, 5.3, 0, G0, G1, 41),
    blob(1.1, 1, 0.55, 1, 0.8, 5.95, 0.2, G0, G1, 42),
    blob(1.0, 1, 0.55, 1, -0.7, 5.85, -0.4, G0, G1, 43),
    blob(0.8, 1, 0.6, 1, 0, 6.45, 0, G0, G1, 44),
    blob(0.6, 1, 0.5, 1, 0.85, 3.7, -0.1, G0, G1, 45),
  ]);
}

function oakGeo() {
  const G0 = 0x347a30;
  const G1 = 0x7fc45a;
  return build([
    trunk(0.2, 0.36, 2.6, 6, 0x4a3524, 0x6a4d33),
    blob(1.7, 1, 0.85, 1, 0, 3.7, 0, G0, G1, 51),
    blob(1.25, 1, 0.85, 1, 1.25, 3.15, 0.3, G0, G1, 52),
    blob(1.2, 1, 0.85, 1, -1.15, 3.35, -0.5, G0, G1, 53),
    blob(1.15, 1, 0.85, 1, 0.2, 3.05, -1.25, G0, G1, 54),
    blob(1.1, 1, 0.85, 1, 0.1, 3.1, 1.25, G0, G1, 55),
    blob(1.0, 1, 0.8, 1, -0.3, 4.55, 0.35, G0, G1, 56),
  ]);
}

function poplarGeo() {
  return build([
    trunk(0.12, 0.2, 1.8, 5, 0x5a4a38, 0x7a6850),
    blob(1.0, 0.95, 3.0, 0.95, 0, 4.3, 0, 0x3a8236, 0x93cc5e, 61, 1),
  ]);
}

function birchGeo() {
  const G0 = 0x76ad3a;
  const G1 = 0xbfe070;
  // белый ствол с тёмными «чечевичками»
  const t = new THREE.CylinderGeometry(0.07, 0.12, 4.6, 5, 4, true).toNonIndexed();
  t.translate(0, 2.3, 0);
  const p = t.attributes.position;
  const col = new Float32Array(p.count * 3);
  const white = new THREE.Color(0xece8dc);
  const dark = new THREE.Color(0x3b3833);
  for (let i = 0; i < p.count; i++) {
    const c = hash(Math.round(p.getX(i) * 100), Math.round(p.getY(i) * 100), Math.round(p.getZ(i) * 100), 7) < 0.22 ? dark : white;
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  t.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return build([
    t,
    blob(0.95, 1, 1.15, 1, 0, 4.6, 0, G0, G1, 71),
    blob(0.8, 1, 1.1, 1, 0.65, 3.9, 0.2, G0, G1, 72),
    blob(0.75, 1, 1.1, 1, -0.55, 4.1, -0.4, G0, G1, 73),
    blob(0.7, 1, 1.2, 1, 0.1, 5.4, 0.1, G0, G1, 74),
  ]);
}

// упрощённые деревья для дальнего плана: цвет породы задаёт оттенок экземпляра
function farConiferGeo() {
  return build([
    tier(1.7, 3.6, 0.7, 5, 0, true, 0x2a6636, 0x3f8a44, 101),
    tier(1.1, 3.2, 2.9, 5, 0.6, false, 0x33763c, 0x5aa24e, 102),
  ]);
}

function farBroadGeo() {
  return build([
    trunk(0.18, 0.3, 2.4, 3, 0x4a3524, 0x6a4d33),
    blob(1.9, 1, 0.95, 1, 0, 3.6, 0, 0x377d32, 0x82c45c, 103),
  ]);
}

function bushGeo() {
  const G0 = 0x2f6e2e;
  const G1 = 0x74b44c;
  return build([
    blob(0.62, 1, 0.75, 1, 0, 0.4, 0, G0, G1, 81),
    blob(0.46, 1, 0.75, 1, 0.5, 0.33, 0.2, G0, G1, 82),
    blob(0.42, 1, 0.75, 1, -0.4, 0.3, -0.32, G0, G1, 83),
  ]);
}

function rockGeo() {
  // серый камень с мхом на макушке
  return build([
    blob(0.7, 1.2, 0.7, 1, 0, 0.3, 0, 0x6a6a64, 0x9b9d8c, 91),
    blob(0.36, 1.1, 0.75, 1, 0.75, 0.14, 0.25, 0x66665f, 0x8f927f, 92),
  ]);
}

function grassGeo() {
  const rand = rng(5);
  const v = [];
  for (let i = 0; i < 9; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * 0.55;
    const cx = Math.cos(a) * d;
    const cz = Math.sin(a) * d;
    const dir = rand() * Math.PI;
    const w = 0.05 + rand() * 0.04;
    const h = 0.35 + rand() * 0.4;
    const lx = (rand() - 0.5) * 0.3;
    const lz = (rand() - 0.5) * 0.3;
    const dx = Math.cos(dir) * w;
    const dz = Math.sin(dir) * w;
    v.push(cx - dx, 0, cz - dz, cx + dx, 0, cz + dz, cx + lx, h, cz + lz);
  }
  const g = shade(fromTriangles(v), 0x3f8a36, 0xa5d867, 0.1, 3);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function flowerGeo() {
  const parts = [];
  const spots = [
    [0, 0, 0.42],
    [0.28, 0.12, 0.33],
    [-0.2, 0.25, 0.37],
  ];
  spots.forEach(([x, z, h], i) => {
    const stem = fromTriangles([x - 0.02, 0, z, x + 0.02, 0, z, x, h, z]);
    parts.push(shade(stem, 0x4d8f3a, 0x6fae48, 0, 1));
    const head = new THREE.OctahedronGeometry(0.085);
    head.scale(1, 0.6, 1);
    head.rotateY(i);
    head.translate(x, h, z);
    parts.push(shade(head, 0xe8e8e8, 0xffffff, 0, 1));
  });
  return build(parts);
}

// ---------- материалы ----------

/** Материал, вершины которого покачиваются на ветру тем сильнее, чем они выше. */
export function swayMaterial(timeUniform, strength, params = {}) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, ...params });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeUniform;
    shader.uniforms.uSway = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uSway;')
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float swayPhase = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.27;
        #else
          float swayPhase = 0.0;
        #endif
        float swayAmount = max(transformed.y, 0.0) * uSway;
        transformed.x += sin(uTime * 1.3 + swayPhase) * 0.02 * swayAmount;
        transformed.z += cos(uTime * 1.05 + swayPhase * 1.3) * 0.015 * swayAmount;`,
      );
  };
  mat.customProgramCacheKey = () => 'sway' + strength;
  return mat;
}

// ---------- расстановка ----------

/** Клетки сетки, занятые трассой (вместе с соседними). */
function trackGrid(track, cell) {
  const set = new Set();
  const key = (x, z) => Math.floor(x / cell) + ':' + Math.floor(z / cell);
  for (let i = 0; i < track.n; i += 2) {
    const p = track.pos[i];
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) set.add(key(p.x + dx * cell, p.z + dz * cell));
  }
  return (x, z) => set.has(key(x, z));
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

function instanced(geo, material, items) {
  const mesh = new THREE.InstancedMesh(geo, material, items.length);
  items.forEach((t, i) => {
    _e.set(t.tx || 0, t.rot, t.tz || 0, 'YXZ');
    _q.setFromEuler(_e);
    _m.compose(_p.set(t.x, t.y, t.z), _q, _s.set(t.s, t.s * (t.sy || 1), t.s));
    mesh.setMatrixAt(i, _m);
    mesh.setColorAt(i, _c.setRGB(t.tint[0], t.tint[1], t.tint[2]));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

const CHUNK = 48; // размер куска, м

/**
 * Мелкая растительность делится на куски по клеткам карты: каждый кусок —
 * отдельный меш, который показывается только рядом с поездом. Так травы
 * можно посадить больше, а рисуется её меньше.
 */
export function chunked(geo, material, items, chunks, group, make = instanced) {
  const cells = new Map();
  for (const t of items) {
    const key = Math.floor(t.x / CHUNK) + ':' + Math.floor(t.z / CHUNK);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(t);
  }
  for (const [key, list] of cells) {
    const mesh = make(geo, material, list);
    const [cx, cz] = key.split(':').map(Number);
    chunks.push({ mesh, x: (cx + 0.5) * CHUNK, z: (cz + 0.5) * CHUNK });
    group.add(mesh);
  }
}

/**
 * blocked(x, z, r) — занято ли место постройками и декорациями.
 * timeUniform — общий uniform времени для покачивания на ветру.
 */
export function createVegetation(track, blocked, timeUniform) {
  const rand = rng(42);
  const nearTrack8 = trackGrid(track, 8); // раскидистые деревья: не ближе ~8 м к рельсам
  const nearTrack6 = trackGrid(track, 6); // стройные хвойные могут стоять ближе
  const nearTrack3 = trackGrid(track, 3); // кусты и камни: не ближе ~3 м
  const detailZone = trackGrid(track, 50); // здесь деревья подробные, дальше — упрощённые

  const greenTint = () => {
    const b = 0.82 + rand() * 0.3;
    return [b * (0.94 + rand() * 0.12), b, b * (0.88 + rand() * 0.24)];
  };
  const leafTint = (autumn, yellow) => {
    const r = rand();
    if (r < autumn) return [1.75, 1.0, 0.42]; // рыжая крона
    if (r < autumn + yellow) return [1.45, 1.25, 0.5]; // желтеющая
    return greenTint();
  };
  // оттенки пород для упрощённых деревьев
  const FAR_TINT = {
    spruce: [1, 1, 1], fir: [0.72, 0.9, 1.05], pine: [0.85, 0.95, 0.95],
    oak: [1, 1, 1], poplar: [1.05, 1.08, 0.95], birch: [1.5, 1.35, 0.9],
  };
  const FAR_SHAPE = { spruce: 1, fir: 1.35, pine: 1.1, oak: 1, poplar: 1.9, birch: 1.15 };

  // --- деревья ---
  const trees = { spruce: [], fir: [], pine: [], oak: [], poplar: [], birch: [], farConifer: [], farBroad: [] };
  const shadows = []; // для пятен тени под кронами
  const target = Math.round(TREE_COUNT * VEGETATION_DENSITY);
  let placed = 0;
  for (let k = 0; k < 20000 && placed < target; k++) {
    const ang = rand() * Math.PI * 2;
    const rad = Math.pow(rand(), 0.75) * 430;
    const x = WORLD_CX + Math.cos(ang) * rad;
    const z = WORLD_CZ + Math.sin(ang) * rad;
    const h = groundHeight(x, z);
    if (h < WATER_Y + 0.5 || h > 52) continue;
    if (nearTrack6(x, z)) continue;
    // рощи и поляны
    const density = 0.5 + 0.5 * Math.sin(x * 0.021 + 1) * Math.cos(z * 0.024);
    if (rand() > 0.2 + density * 0.8) continue;
    // хвойные зоны и высокогорье против лиственных низин
    const biome = Math.sin(x * 0.013 + 2.1) * Math.cos(z * 0.016 - 0.7) + (h - 9) / 22 + (rand() - 0.5) * 0.7;
    const r = rand();
    let kind;
    if (h > 30 || biome > 0) kind = r < 0.5 ? 'spruce' : r < 0.8 ? 'fir' : 'pine';
    else kind = r < 0.4 ? 'oak' : r < 0.68 ? 'birch' : r < 0.86 ? 'poplar' : 'spruce';
    const wide = kind === 'oak' || kind === 'pine' || kind === 'spruce';
    if (wide && nearTrack8(x, z)) continue;
    const s = 0.75 + rand() * 0.75;
    if (blocked(x, z, 2.5 * s)) continue;
    const item = {
      x,
      y: h - 0.25 * s,
      z,
      s,
      sy: 0.85 + rand() * 0.4,
      rot: rand() * Math.PI * 2,
      tx: (rand() - 0.5) * 0.1,
      tz: (rand() - 0.5) * 0.1,
      tint:
        kind === 'oak' ? leafTint(0.07, 0.06)
        : kind === 'birch' ? leafTint(0.02, 0.16)
        : kind === 'poplar' ? leafTint(0.02, 0.08)
        : greenTint(),
    };
    if (detailZone(x, z)) {
      trees[kind].push(item);
      shadows.push({ x, z, r: (kind === 'oak' ? 2.6 : kind === 'fir' || kind === 'poplar' ? 1.5 : 2.0) * s, h: 6 * s });
    } else {
      const conifer = kind === 'spruce' || kind === 'fir' || kind === 'pine';
      const ft = FAR_TINT[kind];
      item.tint = [item.tint[0] * ft[0], item.tint[1] * ft[1], item.tint[2] * ft[2]];
      item.sy *= FAR_SHAPE[kind];
      if (kind === 'poplar') item.s *= 0.6;
      trees[conifer ? 'farConifer' : 'farBroad'].push(item);
    }
    placed++;
  }

  // --- мелочь вдоль трассы: её видно только вблизи ---
  const alongTrack = (minR, maxR) => {
    const p = track.pos[Math.floor(rand() * track.n)];
    const ang = rand() * Math.PI * 2;
    const r = minR + rand() * rand() * maxR;
    return [p.x + Math.cos(ang) * r, p.z + Math.sin(ang) * r];
  };
  const anywhere = () => {
    const ang = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 260;
    return [WORLD_CX + Math.cos(ang) * r, WORLD_CZ + Math.sin(ang) * r];
  };

  const bushes = [];
  const bushTarget = Math.round(BUSH_COUNT * VEGETATION_DENSITY);
  for (let k = 0; k < 8000 && bushes.length < bushTarget; k++) {
    const [x, z] = rand() < 0.65 ? alongTrack(3, 40) : anywhere();
    const h = groundHeight(x, z);
    if (h < WATER_Y + 0.3 || nearTrack3(x, z) || blocked(x, z, 1)) continue;
    const s = 0.7 + rand() * 1.1;
    bushes.push({ x, y: h - 0.1, z, s, sy: 0.8 + rand() * 0.5, rot: rand() * 6.28, tint: leafTint(0.05, 0.05) });
    shadows.push({ x, z, r: 1.0 * s, h: 0.6 });
  }

  const rocks = [];
  const rockTarget = Math.round(ROCK_COUNT * VEGETATION_DENSITY);
  for (let k = 0; k < 6000 && rocks.length < rockTarget; k++) {
    const [x, z] = rand() < 0.6 ? alongTrack(3, 45) : anywhere();
    const h = groundHeight(x, z);
    if (nearTrack3(x, z) || blocked(x, z, 1)) continue;
    const s = 0.5 + rand() * rand() * 2.2;
    const b = 0.85 + rand() * 0.3;
    rocks.push({ x, y: h - 0.12 * s, z, s, sy: 0.7 + rand() * 0.6, rot: rand() * 6.28, tx: (rand() - 0.5) * 0.4, tz: (rand() - 0.5) * 0.4, tint: [b, b, b * 0.97] });
    if (h > WATER_Y) shadows.push({ x, z, r: 1.1 * s, h: 0.4 });
  }

  const grass = [];
  const grassTarget = Math.round(GRASS_COUNT * VEGETATION_DENSITY);
  for (let k = 0; k < 30000 && grass.length < grassTarget; k++) {
    const [x, z] = alongTrack(0, 28);
    const h = groundHeight(x, z);
    if (h < WATER_Y + 0.12 || blocked(x, z, 0.3)) continue;
    const reed = h < WATER_Y + 0.55; // у воды — высокий камыш
    const b = 0.8 + rand() * 0.35;
    grass.push({
      x, y: h - 0.03, z,
      s: reed ? 1.1 + rand() * 0.5 : 0.8 + rand() * 0.9,
      sy: reed ? 2.2 + rand() : 0.8 + rand() * 0.6,
      rot: rand() * 6.28,
      tint: reed ? [b * 0.95, b * 0.9, b * 0.55] : [b * (0.9 + rand() * 0.25), b, b * 0.85],
    });
  }

  const PETALS = [
    [1.0, 1.0, 1.0],
    [1.0, 0.85, 0.2],
    [1.0, 0.5, 0.7],
    [0.72, 0.5, 1.0],
    [1.0, 0.38, 0.25],
  ];
  const flowers = [];
  const flowerTarget = Math.round(FLOWER_COUNT * VEGETATION_DENSITY);
  for (let k = 0; k < 12000 && flowers.length < flowerTarget; k++) {
    const [x, z] = alongTrack(0, 24);
    const h = groundHeight(x, z);
    if (h < WATER_Y + 0.5 || blocked(x, z, 0.3)) continue;
    // цветы растут пятнами одного цвета
    const patch = Math.sin(x * 0.09 + 1.7) * Math.cos(z * 0.11 + 0.4);
    if (patch < -0.15 && rand() < 0.8) continue;
    const colorIndex = Math.floor((Math.sin(x * 0.031) * Math.cos(z * 0.027) * 0.5 + 0.5) * PETALS.length * 0.999);
    flowers.push({ x, y: h - 0.02, z, s: 0.9 + rand() * 0.7, sy: 0.8 + rand() * 0.6, rot: rand() * 6.28, tint: PETALS[rand() < 0.75 ? colorIndex : Math.floor(rand() * PETALS.length)] });
  }

  // --- сборка ---
  const foliage = swayMaterial(timeUniform, 1);
  const low = swayMaterial(timeUniform, 2.5);
  const blades = swayMaterial(timeUniform, 9, { side: THREE.DoubleSide });
  const still = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const layers = [
    ['spruce', spruceGeo(), trees.spruce, foliage],
    ['fir', firGeo(), trees.fir, foliage],
    ['pine', pineGeo(), trees.pine, foliage],
    ['oak', oakGeo(), trees.oak, foliage],
    ['poplar', poplarGeo(), trees.poplar, foliage],
    ['birch', birchGeo(), trees.birch, foliage],
    ['farConifer', farConiferGeo(), trees.farConifer, still],
    ['farBroad', farBroadGeo(), trees.farBroad, still],
    ['bush', bushGeo(), bushes, low],
    ['rock', rockGeo(), rocks, still],
    ['grass', grassGeo(), grass, blades],
    ['flower', flowerGeo(), flowers, low],
  ];
  const group = new THREE.Group();
  const stats = {};
  let triangles = 0;
  const chunks = [];
  const SMALL = new Set(['bush', 'rock', 'grass', 'flower']);
  const DETAILED = new Set(['spruce', 'fir', 'pine', 'oak', 'poplar', 'birch']);
  for (const [name, geo, items, material] of layers) {
    if (!items.length) continue;
    if (SMALL.has(name)) {
      chunked(geo, material, items, chunks, group);
    } else {
      const mesh = instanced(geo, material, items);
      mesh.userData.shadowCaster = DETAILED.has(name); // тень — только при включённых динамических тенях
      group.add(mesh);
    }
    const tris = geo.attributes.position.count / 3;
    stats[name] = { count: items.length, tris };
    triangles += tris * items.length;
  }
  group.userData.stats = stats;
  group.userData.triangles = triangles;
  return { group, shadows, chunks };
}
