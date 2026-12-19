// Берег: галька и валуны у кромки воды, рогоз на мелководье, кувшинки,
// коряги на песке и деревянный причал на озере.

import * as THREE from 'three';
import { box, cyl, merge, paint, rng } from './geo.js';
import { jitter, shade, build, swayMaterial, chunked } from './vegetation.js';
import { groundHeight, riverZ, LAKE, WATER_Y } from './terrain.js';

const PEBBLES = 900;
const STONES = 110;
const CATTAILS = 420;
const PADS = 240;
const BLOSSOMS = 50;
const DRIFTWOOD = 50;

function tris(verts) {
  const g = new THREE.BufferGeometry();
  const n = verts.length / 3;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

function pebbleGeo() {
  const g = new THREE.IcosahedronGeometry(1, 0);
  jitter(g, 0.22, 17);
  g.scale(1, 0.62, 0.85);
  shade(g, 0x77726a, 0xbdb8aa, 0.1, 4);
  g.computeVertexNormals();
  return g;
}

/** Куст рогоза: узкие листья и три стебля с коричневыми початками. */
function cattailGeo() {
  const rand = rng(31);
  const leaves = [];
  for (let i = 0; i < 7; i++) {
    const a = rand() * Math.PI * 2;
    const d = rand() * 0.3;
    const cx = Math.cos(a) * d;
    const cz = Math.sin(a) * d;
    const dir = rand() * Math.PI;
    const w = 0.03 + rand() * 0.02;
    const h = 0.9 + rand() * 0.6;
    leaves.push(
      cx - Math.cos(dir) * w, 0, cz - Math.sin(dir) * w,
      cx + Math.cos(dir) * w, 0, cz + Math.sin(dir) * w,
      cx + (rand() - 0.5) * 0.35, h, cz + (rand() - 0.5) * 0.35,
    );
  }
  const parts = [shade(tris(leaves), 0x4a7a34, 0x9cc45c, 0.1, 2)];
  for (let i = 0; i < 3; i++) {
    const x = (rand() - 0.5) * 0.4;
    const z = (rand() - 0.5) * 0.4;
    const h = 1.25 + rand() * 0.45;
    parts.push(shade(tris([x - 0.015, 0, z, x + 0.015, 0, z, x, h, z]), 0x5c7a3a, 0x8aa050, 0, 1));
    const head = new THREE.CylinderGeometry(0.035, 0.04, 0.24, 5).toNonIndexed();
    head.translate(x, h - 0.02, z);
    parts.push(paint(head, 0x5a3b22));
  }
  return build(parts);
}

function padGeo() {
  const g = new THREE.CircleGeometry(0.5, 9, 0.25, Math.PI * 2 - 0.5); // лист с вырезом
  g.rotateX(-Math.PI / 2);
  shade(g, 0x3f8a3c, 0x3f8a3c, 0.12, 6);
  return g;
}

function blossomGeo() {
  const v = [];
  for (let k = 0; k < 7; k++) {
    const a0 = (k / 7) * Math.PI * 2;
    const a1 = a0 + 0.55;
    v.push(Math.cos(a0) * 0.05, 0.04, Math.sin(a0) * 0.05, Math.cos(a1) * 0.05, 0.04, Math.sin(a1) * 0.05,
      Math.cos(a0 + 0.27) * 0.2, 0.16, Math.sin(a0 + 0.27) * 0.2);
  }
  const petals = paint(tris(v), 0xffffff);
  const heart = new THREE.OctahedronGeometry(0.05).translate(0, 0.08, 0);
  return build([petals, paint(heart, 0xffd23f)]);
}

export function createShore(track, blocked, timeUniform) {
  const group = new THREE.Group();
  const rand = rng(77);

  // клетки рядом с рельсами — туда не ставим ничего выше травы
  const CELL = 3;
  const taken = new Set();
  const key = (x, z) => Math.floor(x / CELL) + ':' + Math.floor(z / CELL);
  for (let i = 0; i < track.n; i += 2) {
    const p = track.pos[i];
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) taken.add(key(p.x + dx * CELL, p.z + dz * CELL));
  }

  /** Случайная точка там, где может быть берег: озеро, река, окрестности трассы. */
  function candidate() {
    const r = rand();
    if (r < 0.5) {
      const a = rand() * Math.PI * 2;
      const e = 0.68 + rand() * 0.78;
      return [LAKE.x + Math.cos(a) * LAKE.rx * e, LAKE.z + Math.sin(a) * LAKE.rz * e];
    }
    if (r < 0.82) {
      const x = -62 + rand() * 250;
      return [x, riverZ(x) + (rand() < 0.5 ? -1 : 1) * (1 + rand() * 12)];
    }
    const p = track.pos[Math.floor(rand() * track.n)];
    const a = rand() * Math.PI * 2;
    const d = rand() * 34;
    return [p.x + Math.cos(a) * d, p.z + Math.sin(a) * d];
  }
  /** Собирает точки, высота которых над водой лежит в [lo, hi]. */
  function collect(count, lo, hi, clearance, make) {
    const out = [];
    for (let k = 0; k < count * 220 && out.length < count; k++) {
      const [x, z] = candidate();
      const h = groundHeight(x, z);
      const d = h - WATER_Y;
      if (d < lo || d > hi) continue;
      if (clearance && taken.has(key(x, z))) continue;
      if (blocked(x, z, clearance)) continue;
      out.push(make(x, h, z, d));
    }
    return out;
  }

  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const E = new THREE.Euler();
  const C = new THREE.Color();
  const chunks = [];
  const instanced = (geo, material, items) => chunked(geo, material, items, chunks, group, makeMesh);
  function makeMesh(geo, material, items) {
    const mesh = new THREE.InstancedMesh(geo, material, items.length);
    items.forEach((t, i) => {
      E.set(t.rx || 0, t.ry, t.rz || 0, 'YXZ');
      Q.setFromEuler(E);
      M.compose(new THREE.Vector3(t.x, t.y, t.z), Q, new THREE.Vector3(t.sx, t.sy, t.sz));
      mesh.setMatrixAt(i, M);
      mesh.setColorAt(i, C.setRGB(t.tint[0], t.tint[1], t.tint[2]));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    return mesh;
  }

  const stoneTint = () => {
    const b = 0.75 + rand() * 0.4;
    const warm = rand();
    return [b * (1 + warm * 0.12), b, b * (1 - warm * 0.12)];
  };
  const solid = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

  // галька: россыпью по песку и у самой кромки
  const stones = collect(PEBBLES, -0.35, 0.55, 0, (x, h, z) => {
    const s = 0.1 + rand() * rand() * 0.38;
    return { x, y: h + s * 0.15, z, sx: s, sy: s * (0.7 + rand() * 0.6), sz: s * (0.7 + rand() * 0.6), ry: rand() * 6.28, tint: stoneTint() };
  });
  // валуны: наполовину в воде
  stones.push(
    ...collect(STONES, -0.6, 0.45, 1.5, (x, h, z) => {
      const s = 0.55 + rand() * 0.9;
      return { x, y: h + s * 0.2, z, sx: s, sy: s * (0.8 + rand() * 0.5), sz: s * (0.8 + rand() * 0.5), ry: rand() * 6.28, rx: (rand() - 0.5) * 0.4, tint: stoneTint() };
    }),
  );
  instanced(pebbleGeo(), solid, stones);

  // рогоз: полосой по мелководью
  const reeds = collect(CATTAILS, -0.45, 0.03, 1, (x, h, z) => {
    const s = 0.9 + rand() * 0.6;
    const b = 0.8 + rand() * 0.35;
    return { x, y: h - 0.05, z, sx: s, sy: s * (0.9 + rand() * 0.4), sz: s, ry: rand() * 6.28, tint: [b, b, b * 0.85] };
  });
  instanced(cattailGeo(), swayMaterial(timeUniform, 3.5, { side: THREE.DoubleSide }), reeds);

  // кувшинки: на тихой воде чуть поодаль от берега
  const pads = collect(PADS, -1.7, -0.3, 0, (x, h, z) => {
    const s = 0.7 + rand() * 0.9;
    const b = 0.8 + rand() * 0.4;
    return { x, y: WATER_Y + 0.025, z, sx: s, sy: 1, sz: s, ry: rand() * 6.28, tint: [b * (0.85 + rand() * 0.3), b, b * 0.8] };
  });
  const padMat = new THREE.MeshLambertMaterial({
    vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  instanced(padGeo(), padMat, pads);
  const PETAL = [[1, 1, 1], [1, 0.72, 0.84], [1, 0.95, 0.7]];
  const blossoms = pads.slice(0, BLOSSOMS).map((p) => ({
    x: p.x + (rand() - 0.5) * 0.2, y: WATER_Y + 0.02, z: p.z + (rand() - 0.5) * 0.2,
    sx: 1.2, sy: 1.2, sz: 1.2, ry: rand() * 6.28, tint: PETAL[Math.floor(rand() * PETAL.length)],
  }));
  instanced(blossomGeo(), solid, blossoms);

  // коряги на песке
  const logGeo = new THREE.CylinderGeometry(0.08, 0.12, 1, 6).toNonIndexed();
  logGeo.rotateZ(Math.PI / 2);
  jitter(logGeo, 0.02, 9);
  shade(logGeo, 0x8a7a64, 0xb3a58c, 0.12, 5);
  logGeo.computeVertexNormals();
  const logs = collect(DRIFTWOOD, 0.05, 0.5, 1, (x, h, z) => {
    const b = 0.8 + rand() * 0.35;
    return { x, y: h + 0.07, z, sx: 1.1 + rand() * 2.2, sy: 0.8 + rand() * 0.7, sz: 0.8 + rand() * 0.7, ry: rand() * 6.28, rz: (rand() - 0.5) * 0.15, tint: [b, b * 0.97, b * 0.9] };
  });
  instanced(logGeo, solid, logs);

  // причал на южном берегу озера: от кромки воды в сторону середины
  {
    const px = LAKE.x + 13;
    let z = LAKE.z + LAKE.rz + 8;
    while (z > LAKE.z && groundHeight(px, z) > WATER_Y - 0.15) z -= 0.5; // ищем кромку
    const z0 = z + 2.5; // начало — на берегу
    const LEN = 13;
    const deck = WATER_Y + 0.6;
    const WOOD = 0xb9976a;
    const DARK = 0x6e5638;
    const parts = [];
    for (let k = 0; k < LEN / 0.42; k++) {
      parts.push(box(1.7, 0.06, 0.36, k % 3 ? WOOD : 0xa8885e, px, deck, z0 - 0.2 - k * 0.42));
    }
    parts.push(box(0.1, 0.14, LEN, DARK, px - 0.75, deck - 0.1, z0 - LEN / 2));
    parts.push(box(0.1, 0.14, LEN, DARK, px + 0.75, deck - 0.1, z0 - LEN / 2));
    for (let k = 0; k <= 4; k++) {
      const pz = z0 - 0.4 - (k / 4) * (LEN - 0.8);
      for (const side of [-1, 1]) parts.push(cyl(0.09, 0.1, 3.2, 6, DARK, px + side * 0.85, deck - 1.0 + (k === 4 ? 0.45 : 0), pz));
    }
    // швартовые тумбы и лесенка на конце
    parts.push(cyl(0.09, 0.09, 0.35, 6, 0x33363b, px - 0.6, deck + 0.2, z0 - LEN + 1.6));
    parts.push(cyl(0.09, 0.09, 0.35, 6, 0x33363b, px + 0.6, deck + 0.2, z0 - LEN + 4.5));
    parts.push(box(0.05, 1.3, 0.05, DARK, px - 0.25, deck - 0.5, z0 - LEN - 0.05), box(0.05, 1.3, 0.05, DARK, px + 0.25, deck - 0.5, z0 - LEN - 0.05));
    for (let k = 0; k < 3; k++) parts.push(box(0.5, 0.04, 0.05, DARK, px, deck - 0.2 - k * 0.35, z0 - LEN - 0.05));
    const pier = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
    group.add(pier);
  }

  group.userData.chunks = chunks;
  group.userData.counts = { stones: stones.length, cattails: reeds.length, pads: pads.length, logs: logs.length };
  return group;
}
