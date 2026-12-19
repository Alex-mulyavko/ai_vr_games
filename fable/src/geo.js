// Мелкие помощники: цветные примитивы, которые потом сливаются в один меш
// (один меш = один draw call, это важно для Quest).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function paint(geo, color) {
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    a[i * 3] = c.r;
    a[i * 3 + 1] = c.g;
    a[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

/**
 * Цвет с затенением книзу: нижние вершины детали темнее верхних. Грубая, но
 * почти бесплатная замена затенению в углах и у пола.
 */
export function paintAO(geo, color, depth = 0.2) {
  const c = new THREE.Color(color);
  const p = geo.attributes.position;
  geo.computeBoundingBox();
  const y0 = geo.boundingBox.min.y;
  const span = Math.max(geo.boundingBox.max.y - y0, 1e-4);
  const k = Math.min(1, span / 0.6); // тонкие детали почти не затеняются
  const a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const f = 1 - depth * k * (1 - (p.getY(i) - y0) / span);
    a[i * 3] = c.r * f;
    a[i * 3 + 1] = c.g * f;
    a[i * 3 + 2] = c.b * f;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

/** Полосы по секторам вокруг оси Y (шатры, воздушные шары). Геометрия станет неиндексированной. */
export function stripes(geo, colorA, colorB, sectors) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position;
  const a = new THREE.Color(colorA);
  const b = new THREE.Color(colorB);
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) {
    const cx = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3;
    const cz = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    const sector = Math.floor(((Math.atan2(cz, cx) / (Math.PI * 2) + 1) % 1) * sectors);
    const c = sector % 2 ? a : b;
    for (let k = 0; k < 3; k++) {
      out[(i + k) * 3] = c.r;
      out[(i + k) * 3 + 1] = c.g;
      out[(i + k) * 3 + 2] = c.b;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return g;
}

export function place(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

export function box(w, h, d, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  return paintAO(place(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz), color);
}

export function cyl(rTop, rBot, h, seg, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  return paintAO(place(new THREE.CylinderGeometry(rTop, rBot, h, seg), x, y, z, rx, ry, rz), color);
}

export function ball(r, color, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, wSeg = 8, hSeg = 6) {
  const g = new THREE.SphereGeometry(r, wSeg, hSeg);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return paint(g, color);
}

/** Балка между двумя точками. */
export function beam(ax, ay, az, bx, by, bz, thickness, color) {
  const a = new THREE.Vector3(ax, ay, az);
  const b = new THREE.Vector3(bx, by, bz);
  const len = a.distanceTo(b);
  const g = new THREE.BoxGeometry(thickness, len, thickness);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    b.clone().sub(a).normalize(),
  );
  g.applyQuaternion(q);
  const mid = a.add(b).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return paint(g, color);
}

/** Сливает части в одну геометрию; индексированные и нет можно смешивать. */
export function merge(parts) {
  const mixed = parts.some((p) => p.index) && parts.some((p) => !p.index);
  const list = mixed ? parts.map((p) => (p.index ? p.toNonIndexed() : p)) : parts;
  for (const g of list) {
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color') g.deleteAttribute(name);
    }
  }
  const g = mergeGeometries(list, false);
  parts.forEach((p) => p.dispose());
  g.computeBoundingSphere();
  return g;
}

/** Детерминированный генератор случайных чисел. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
