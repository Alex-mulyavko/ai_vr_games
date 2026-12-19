// Геометрия трассы: рельсы и хребет, шпалы, опоры с подкосами, цепь и мостки
// на подъёме, тормозные и разгонные пластины, рамы над «кочками», огни.

import * as THREE from 'three';
import { GAUGE } from './track.js';
import { groundHeight, riverZ, WATER_Y } from './terrain.js';
import { detailMaterial } from './materials.js';

const RAIL_R = 0.07;
const RAIL_Y = -RAIL_R; // верх рельса на уровне y = 0 системы трассы
const SPINE_R = 0.2;
const SPINE_Y = -0.5;
const TIE_SPACING = 1.25;
const SUPPORT_SPACING = 9;

const RAIL_COLOR = 0xe63946;
const SPINE_COLOR = 0xb5202d;
const TIE_COLOR = 0x8d1b25;
const SUPPORT_COLOR = 0xeef0f2;
const UP = new THREE.Vector3(0, 1, 0);

export function buildTrackMesh(track) {
  const group = new THREE.Group();
  const n = track.n;
  const idx = (s) => Math.round(s / track.ds) % n;

  // ---------- трубы: рельсы и хребет по всей трассе, цепь и поручень на подъёме ----------
  const P = [];
  const N = [];
  const C = [];
  const I = [];
  const c = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  function tube(samples, closed, ox, oy, r, seg, color) {
    const col = new THREE.Color(color);
    const base = P.length / 3;
    const count = samples.length;
    for (let k = 0; k < count; k++) {
      const i = samples[k];
      const right = track.right[i];
      const up = track.up[i];
      c.copy(track.pos[i]).addScaledVector(right, ox).addScaledVector(up, oy);
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * Math.PI * 2;
        nrm.copy(right).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
        P.push(c.x + nrm.x * r, c.y + nrm.y * r, c.z + nrm.z * r);
        N.push(nrm.x, nrm.y, nrm.z);
        C.push(col.r, col.g, col.b);
      }
      if (k === count - 1 && !closed) break;
      const k2 = (k + 1) % count;
      for (let j = 0; j < seg; j++) {
        const j2 = (j + 1) % seg;
        const va = base + k * seg + j;
        const vb = base + k * seg + j2;
        const vc = base + k2 * seg + j;
        const vd = base + k2 * seg + j2;
        I.push(va, vc, vb, vb, vc, vd);
      }
    }
  }
  const range = (s0, s1, step) => {
    const out = [];
    for (let i = idx(s0); i <= idx(s1); i += step) out.push(i);
    return out;
  };
  const all = [];
  for (let i = 0; i < n; i += 2) all.push(i);
  tube(all, true, -GAUGE / 2, RAIL_Y, RAIL_R, 5, RAIL_COLOR);
  tube(all, true, GAUGE / 2, RAIL_Y, RAIL_R, 5, RAIL_COLOR);
  tube(all, true, 0, SPINE_Y, SPINE_R, 6, SPINE_COLOR);
  const lift = track.regions.lift;
  if (lift) {
    const samples = range(lift[0], lift[1], 4);
    tube(samples, false, 0, -0.2, 0.055, 4, 0x33363b); // цепь
    tube(samples, false, -2.0, 0.95, 0.035, 4, 0xf1c40f); // поручень мостков
    tube(samples, false, -2.0, 0.45, 0.025, 4, 0xf1c40f);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  geo.setIndex(I);
  geo.computeBoundingSphere();
  // рельсы блестят: бликующий материал с металлической текстурой
  const rails = new THREE.Mesh(
    geo,
    detailMaterial({ kind: 'metal', scale: 1.5, strength: 0.35, phong: true, shininess: 70, specular: 0x777777 }),
  );
  rails.receiveShadow = true;
  group.add(rails);

  // ---------- коробки: шпалы, пластины, стойки, рамы ----------
  const boxes = [];
  const basis = new THREE.Matrix4();
  const back = new THREE.Vector3();
  /** Коробка в системе координат трассы в точке i. */
  function trackBox(i, ox, oy, sx, sy, sz, color) {
    back.copy(track.tan[i]).negate();
    const m = new THREE.Matrix4().makeBasis(track.right[i], track.up[i], back);
    const p = track.pos[i].clone().addScaledVector(track.right[i], ox).addScaledVector(track.up[i], oy);
    m.scale(new THREE.Vector3(sx, sy, sz)).setPosition(p);
    boxes.push({ m, color });
  }
  /** Коробка, выровненная по вертикали мира и курсу трассы. */
  function uprightBox(i, ox, y, sx, sy, sz, color) {
    const r0 = new THREE.Vector3().crossVectors(track.tan[i], UP).normalize();
    const b0 = new THREE.Vector3().crossVectors(r0, UP);
    const m = new THREE.Matrix4().makeBasis(r0, UP, b0);
    const p = track.pos[i].clone().addScaledVector(r0, ox);
    p.y = y;
    m.scale(new THREE.Vector3(sx, sy, sz)).setPosition(p);
    boxes.push({ m, color });
  }

  const tieCount = Math.floor(track.length / TIE_SPACING);
  for (let k = 0; k < tieCount; k++) {
    const i = Math.floor((k / tieCount) * n) % n;
    trackBox(i, 0, RAIL_Y - 0.05, GAUGE, 0.08, 0.14, TIE_COLOR);
    trackBox(i, 0, (RAIL_Y - 0.05 + SPINE_Y) / 2, 0.14, Math.abs(SPINE_Y - RAIL_Y), 0.14, TIE_COLOR);
  }

  // тормозные (медь) и разгонные (синие) пластины вдоль хребта
  const fins = (name, color, spacing) => {
    if (!track.regions[name]) return;
    const [a, b] = track.regions[name];
    for (let s = a; s < b; s += spacing) {
      const i = idx(s);
      trackBox(i, -0.3, -0.16, 0.04, 0.24, spacing * 0.7, color);
      trackBox(i, 0.3, -0.16, 0.04, 0.24, spacing * 0.7, color);
    }
  };
  fins('brake', 0xb87333, 1.4);
  fins('trim', 0xb87333, 1.4);
  fins('boost', 0x2f80ed, 1.2);
  fins('launch', 0x2f80ed, 1.2);
  fins('hold', 0xb87333, 1.0);

  // мостки вдоль подъёма: настил и стойки перил
  for (let s = lift ? lift[0] : 1; lift && s < lift[1]; s += 1.0) {
    const i = idx(s);
    trackBox(i, -1.5, -0.12, 1.0, 0.05, 0.86, 0x9aa0a6);
    if (Math.round(s - lift[0]) % 3 === 0) trackBox(i, -2.0, 0.42, 0.05, 1.1, 0.05, 0xf1c40f);
  }

  // мост: там, где трасса пересекает реку, под рельсами идёт ферма на каменных быках
  const bridgeSpans = [];
  for (let i = 0; i < n; i++) {
    const p = track.pos[i];
    const q = track.pos[(i + 1) % n];
    if (p.x < -200 || p.y > 40) continue;
    const a = p.z - riverZ(p.x);
    const b = q.z - riverZ(q.x);
    if (a * b > 0 || Math.abs(a) > 3) continue;
    if (groundHeight(p.x, riverZ(p.x)) > WATER_Y) continue; // реки здесь нет
    if (bridgeSpans.some((j) => Math.abs(j - i) < 80)) continue;
    bridgeSpans.push(i);
    const HALF = 34; // 17 м в каждую сторону
    for (let k = -HALF; k <= HALF; k += 4) {
      const j = (i + k + n) % n;
      for (const side of [-1, 1]) {
        trackBox(j, side * 0.8, -1.05, 0.14, 0.14, 2.1, 0x2f4f4f); // нижний пояс
        trackBox(j, side * 0.8, -0.3, 0.14, 0.14, 2.1, 0x2f4f4f); // верхний пояс
        trackBox(j, side * 0.8, -0.68, 0.1, 0.9, 0.1, 0x3d6464); // стойка
      }
      trackBox(j, 0, -1.05, 1.6, 0.1, 0.1, 0x3d6464); // поперечина
    }
    for (const k of [-HALF, HALF]) {
      const j = (i + k + n) % n;
      const pj = track.pos[j];
      const g = groundHeight(pj.x, pj.z) - 1.5;
      uprightBox(j, 0, (pj.y - 1.1 + g) / 2, 2.6, pj.y - 1.1 - g, 1.8, 0x9a958a);
    }
  }

  // рамы над «кочками» и зоной притормаживания — балка проходит в двух метрах над головой
  const [hopA, hopB] = track.regions.hops || [0, 0];
  for (let s = track.regions.trim ? track.regions.trim[0] + 4 : hopB; s < hopB; s += 8) {
    const i = idx(s);
    const p = track.pos[i];
    const r0 = new THREE.Vector3().crossVectors(track.tan[i], UP).normalize();
    const top = p.y + 3.7;
    for (const side of [-1, 1]) {
      const gx = p.x + r0.x * side * 2.2;
      const gz = p.z + r0.z * side * 2.2;
      const g = groundHeight(gx, gz) - 1;
      uprightBox(i, side * 2.2, (top + g) / 2, 0.22, top - g, 0.22, s < hopA ? 0x6c7a89 : 0x34495e);
    }
    uprightBox(i, 0, top, 4.62, 0.26, 0.26, s < hopA ? 0x6c7a89 : 0x34495e);
  }

  const boxMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    detailMaterial({ kind: 'metal', scale: 1.2, strength: 0.4, vertexColors: false }),
    boxes.length,
  );
  const col = new THREE.Color();
  boxes.forEach((b, k) => {
    boxMesh.setMatrixAt(k, b.m);
    boxMesh.setColorAt(k, col.set(b.color));
  });
  boxMesh.instanceMatrix.needsUpdate = true;
  boxMesh.instanceColor.needsUpdate = true;
  boxMesh.computeBoundingSphere();
  group.add(boxMesh);

  // ---------- опоры ----------
  const cyls = [];
  const q = new THREE.Quaternion();
  const DOWN = new THREE.Vector3(0, -1, 0);
  /** Цилиндр от точки from к точке to. */
  function strut(from, to, r) {
    const dir = to.clone().sub(from);
    const len = dir.length();
    q.setFromUnitVectors(DOWN, dir.normalize());
    cyls.push(new THREE.Matrix4().compose(from, q, new THREE.Vector3(r, len, r)));
  }
  const step = Math.round(SUPPORT_SPACING / track.ds);
  const [tunA, tunB] = track.regions.tunnel || [-99, -99];
  // опоры верхних веток не должны втыкаться в тоннель под ними
  const tunnelPts = [];
  for (let s = tunA - 6; s < tunB + 6; s += 3) tunnelPts.push(track.pos[idx(Math.max(0, s))]);
  const overTunnel = (x, z) => tunnelPts.some((t) => Math.hypot(t.x - x, t.z - z) < 7);
  const supportFeet = [];
  for (let i = 0; i < n; i += step) {
    const s = i * track.ds;
    if (track.up[i].y < 0.55) continue; // перевёрнутые участки держатся сами
    if (s > tunA - 6 && s < tunB + 6) continue;
    if (overTunnel(track.pos[i].x, track.pos[i].z)) continue;
    const p = track.pos[i].clone().addScaledVector(track.up[i], SPINE_Y);
    const ground = groundHeight(p.x, p.z) - 1.2;
    const h = p.y - ground;
    if (h < 1) continue;
    // опора не должна протыкать ветку трассы, проходящую ниже
    let blocked = false;
    for (let j = 0; j < n; j += 2) {
      const gap = Math.min(Math.abs(i - j), n - Math.abs(i - j));
      if (gap < 30) continue;
      const o = track.pos[j];
      if (o.y < p.y - 0.5 && Math.hypot(o.x - p.x, o.z - p.z) < 2.4) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    strut(p, new THREE.Vector3(p.x, ground, p.z), 1);
    supportFeet.push({ x: p.x, z: p.z, r: 0.9 });
    // высокие опоры — с подкосами в обе стороны
    if (h > 13) {
      const r0 = new THREE.Vector3().crossVectors(track.tan[i], UP).normalize();
      const from = p.clone();
      from.y -= h * 0.12;
      for (const side of [-1, 1]) {
        const reach = h * 0.26;
        const fx = p.x + r0.x * side * reach;
        const fz = p.z + r0.z * side * reach;
        strut(from, new THREE.Vector3(fx, groundHeight(fx, fz) - 1.2, fz), 0.6);
        supportFeet.push({ x: fx, z: fz, r: 0.7 });
      }
    }
  }
  const colGeo = new THREE.CylinderGeometry(0.2, 0.24, 1, 7, 1, true);
  colGeo.translate(0, -0.5, 0);
  const cols = new THREE.InstancedMesh(
    colGeo,
    new THREE.MeshLambertMaterial({ color: SUPPORT_COLOR }),
    cyls.length,
  );
  cyls.forEach((m, k) => cols.setMatrixAt(k, m));
  cols.instanceMatrix.needsUpdate = true;
  cols.computeBoundingSphere();
  cols.userData.shadowCaster = true; // отбрасывает тень, если включены динамические тени
  group.add(cols);

  // ---------- огни вдоль трассы (горят в сумерках и ночью) ----------
  const bulbs = [];
  for (let s = 0; s < track.length; s += 6) {
    const i = idx(s);
    const side = Math.round(s / 6) % 2 ? 1 : -1;
    bulbs.push(track.pos[i].clone().addScaledVector(track.right[i], side * 0.78).addScaledVector(track.up[i], -0.12));
  }
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, fog: false });
  const lights = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.09), bulbMat, bulbs.length);
  const m4 = new THREE.Matrix4();
  bulbs.forEach((b, k) => lights.setMatrixAt(k, m4.makeTranslation(b.x, b.y, b.z)));
  lights.instanceMatrix.needsUpdate = true;
  lights.computeBoundingSphere();
  group.add(lights);

  return {
    group,
    supportFeet,
    setNight(k) {
      lights.visible = k > 0;
    },
  };
}
