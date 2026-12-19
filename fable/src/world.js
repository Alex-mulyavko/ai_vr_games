// Земля, станция, вывеска и «запечённые» тени.

import * as THREE from 'three';
import { box, cyl, ball, merge, rng } from './geo.js';
import { terrainGrid, terrainPatches, cellInPatch, groundHeight, WATER_Y } from './terrain.js';
import { terrainMaterial, detailMaterial } from './materials.js';
import { PLATFORM_TOP } from './scenery.js';

const STATION_Y = 4; // уровень рельсов на станции

// ---------- ландшафт ----------

/**
 * Меш земли: грубая сетка плюс подробные участки у воды. Освещение частично
 * «запечено» в цвет вершин: тени от склонов, затемнение в ложбинах и у
 * подножия скал, тоннеля и построек (occluders — круги { x, z, r }).
 */
export function createTerrain(env, timeUniform, occluders = []) {
  const { N, cell, x0, z0, h } = terrainGrid();
  const patches = terrainPatches();
  const P = [];
  const U = [];
  const I = [];
  const vertex = (x, y, z) => {
    P.push(x, y, z);
    U.push(x / 9, z / 9);
    return P.length / 3 - 1;
  };
  for (let iz = 0; iz < N; iz++)
    for (let ix = 0; ix < N; ix++) vertex(x0 + ix * cell, h[iz * N + ix], z0 + iz * cell);
  for (let iz = 0; iz < N - 1; iz++) {
    for (let ix = 0; ix < N - 1; ix++) {
      if (cellInPatch(ix, iz)) continue;
      const a = iz * N + ix;
      const b = (iz + 1) * N + ix;
      const c = (iz + 1) * N + ix + 1;
      const d = iz * N + ix + 1;
      I.push(a, b, d, b, c, d);
    }
  }
  for (const p of patches) {
    const base = P.length / 3;
    for (let j = 0; j < p.nz; j++)
      for (let i = 0; i < p.nx; i++) vertex(p.x0 + i * p.cell, p.h[j * p.nx + i], p.z0 + j * p.cell);
    for (let j = 0; j < p.nz - 1; j++) {
      for (let i = 0; i < p.nx - 1; i++) {
        const a = base + j * p.nx + i;
        const b = base + (j + 1) * p.nx + i;
        const c = base + (j + 1) * p.nx + i + 1;
        const d = base + j * p.nx + i + 1;
        I.push(a, b, d, b, c, d);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  geo.setIndex(I);
  geo.computeVertexNormals();

  const count = P.length / 3;
  const nrm = geo.attributes.normal;
  const colors = new Float32Array(count * 3);
  const rand = rng(7);
  const sand = new THREE.Color(0xe6d7a0);
  const wet = new THREE.Color(0xb09c66);
  const bed = new THREE.Color(0x8f8a68);
  const grassA = new THREE.Color(0x62ad4b);
  const grassB = new THREE.Color(0x8fcb63);
  const forest = new THREE.Color(0x44853f);
  const dirt = new THREE.Color(0x8a7a5c);
  const rock = new THREE.Color(0x8f9082);
  const snow = new THREE.Color(0xf4f7f9);
  const c = new THREE.Color();
  const sun = new THREE.Vector3(0.45, 0.8, 0.35).normalize();
  const STEPS = [5, 11, 20, 34, 55, 90];
  for (let k = 0; k < count; k++) {
    const x = P[k * 3];
    const y = P[k * 3 + 1];
    const z = P[k * 3 + 2];
    const r = rand();
    const d = y - WATER_Y;
    // берег полосами: дно → мокрый песок у кромки → сухой песок → трава
    if (d < -0.7) c.copy(bed);
    else if (d < 0.1) c.copy(bed).lerp(wet, (d + 0.7) / 0.8);
    else if (d < 0.45) c.copy(wet).lerp(sand, (d - 0.1) / 0.35);
    else if (d < 0.95) c.copy(sand).lerp(grassA, THREE.MathUtils.clamp((d - 0.45) / 0.5 + (r - 0.5) * 0.5, 0, 1));
    else if (y < 14) c.copy(grassA).lerp(grassB, r);
    else if (y < 38) c.copy(grassA).lerp(forest, Math.min(1, (y - 14) / 14 + r * 0.3));
    else if (y < 56) c.copy(forest).lerp(rock, Math.min(1, (y - 38) / 12 + r * 0.3));
    else c.copy(rock).lerp(snow, Math.min(1, (y - 56) / 6 + r * 0.3));
    // крутые склоны (выемки под трассой, берега, ущелье) — грунт и камень
    const steep = 1 - nrm.getY(k);
    if (steep > 0.06 && d > 0.95) c.lerp(y > 30 ? rock : dirt, Math.min(1, (steep - 0.06) * 5));

    // --- запечённый свет ---
    let light = 1;
    // тень: закрыт ли путь к дневному солнцу рельефом
    let shadow = 0;
    for (const t of STEPS) {
      if (groundHeight(x + sun.x * t, z + sun.z * t) > y + sun.y * t + 0.4) shadow += 1 / 3;
    }
    light *= 1 - 0.34 * Math.min(1, shadow);
    // ложбины темнее: сравниваем высоту с соседями
    const around =
      (groundHeight(x + 9, z) + groundHeight(x - 9, z) + groundHeight(x, z + 9) + groundHeight(x, z - 9)) / 4;
    light *= 1 - THREE.MathUtils.clamp((around - y) * 0.07, 0, 0.24);
    // у подножия скал, тоннеля и построек
    for (const o of occluders) {
      const dist = Math.hypot(o.x - x, o.z - z);
      if (dist < o.r * 1.3) light *= 1 - 0.3 * (1 - dist / (o.r * 1.3));
    }
    colors[k * 3] = c.r * light;
    colors[k * 3 + 1] = c.g * light;
    colors[k * 3 + 2] = c.b * light;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const cloud = { value: 0.25 };
  env.onChange((p) => (cloud.value = 0.26 * (1 - 0.7 * p.night)));
  const mesh = new THREE.Mesh(geo, terrainMaterial(timeUniform, cloud));
  mesh.receiveShadow = true;
  return mesh;
}

// ---------- станция ----------

export function createStation(lamps) {
  const WOOD = 0xc9a26b;
  const WOOD_DARK = 0x8a6a42;
  const WOOD_LIGHT = 0xe2c79a;
  const WHITE = 0xf1f3f5;
  const ROOF = 0xc7623a;
  const BED = 0x55595e;
  const LEN = 58;
  const TOP = PLATFORM_TOP;
  const parts = [];
  for (const side of [-1, 1]) {
    const z = side * 2.6;
    parts.push(box(LEN, 0.3, 3.1, WOOD, 0, TOP - 0.15, z)); // перрон
    parts.push(box(LEN, 0.5, 0.12, WOOD_DARK, 0, TOP - 0.25, side * 1.06)); // кромка
    parts.push(box(LEN, 0.04, 0.3, 0xf1c40f, 0, TOP + 0.005, side * 1.3)); // жёлтая линия
    parts.push(box(LEN, 0.07, 0.07, WHITE, 0, TOP + 1.05, side * 4.05)); // перила
    parts.push(box(LEN, 0.05, 0.05, WHITE, 0, TOP + 0.55, side * 4.05));
    for (let x = -LEN / 2 + 1; x <= LEN / 2 - 1; x += 8) {
      parts.push(box(0.4, 9, 0.4, WOOD_DARK, x, TOP - 0.3 - 4.5, z)); // сваи
      parts.push(box(0.2, 3.5, 0.2, WHITE, x, TOP + 1.75, side * 4.05)); // стойки крыши
      parts.push(box(0.12, 0.12, 1.5, WHITE, x, TOP + 3.1, side * 3.4, side * -0.7)); // подкос
    }
    // крыша: черепица снаружи, светлая обшивка изнутри
    parts.push(box(LEN + 3, 0.14, 4.9, ROOF, 0, TOP + 4.05, side * 2.3, side * 0.24));
    parts.push(box(LEN + 2.6, 0.06, 4.75, WOOD_LIGHT, 0, TOP + 3.93, side * 2.3, side * 0.24));
    // светильники над перроном
    for (let x = -LEN / 2 + 5; x <= LEN / 2 - 5; x += 8) {
      parts.push(cyl(0.015, 0.015, 0.7, 4, 0x33363b, x, TOP + 3.45, side * 2.5));
      parts.push(cyl(0.32, 0.1, 0.18, 8, 0x2b2d42, x, TOP + 3.12, side * 2.5));
      parts.push(ball(0.11, 0xfff3c4, x, TOP + 3.02, side * 2.5));
      lamps.push(new THREE.Vector3(x, TOP + 3.02, side * 2.5));
    }
    // посадочные калитки
    for (const x of [-1.5, 1.5]) parts.push(box(0.07, 1.0, 1.0, 0xf1c40f, x, TOP + 0.5, side * 1.75));
    // скамейки
    for (const x of [-18, 16]) {
      parts.push(box(2.2, 0.08, 0.5, WOOD_DARK, x, TOP + 0.45, side * 3.6));
      parts.push(box(2.2, 0.5, 0.06, WOOD_DARK, x, TOP + 0.75, side * 3.85));
      parts.push(box(0.08, 0.45, 0.45, 0x33363b, x - 0.9, TOP + 0.22, side * 3.6));
      parts.push(box(0.08, 0.45, 0.45, 0x33363b, x + 0.9, TOP + 0.22, side * 3.6));
    }
  }
  // стропила и конёк
  for (let x = -LEN / 2 + 1; x <= LEN / 2 - 1; x += 8) {
    parts.push(box(0.16, 0.22, 8.1, WOOD_DARK, x, TOP + 3.5, 0));
    parts.push(box(0.14, 1.05, 0.14, WOOD_DARK, x, TOP + 4.05, 0));
  }
  parts.push(box(LEN + 3, 0.2, 0.3, WHITE, 0, TOP + 4.64, 0));
  parts.push(box(LEN, 0.15, 2.0, BED, 0, STATION_Y - 0.85, 0)); // настил под рельсами
  // флаги на коньке
  [-24, 0, 24].forEach((x, k) => {
    parts.push(cyl(0.035, 0.035, 2.4, 4, 0x55595e, x, TOP + 5.9, 0));
    parts.push(box(1.2, 0.5, 0.04, [0xe63946, 0xf1c40f, 0x2f80ed][k], x + 0.62, TOP + 6.8, 0));
  });
  const mesh = new THREE.Mesh(merge(parts), detailMaterial({ kind: 'wood', scale: 0.55, strength: 0.5 }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function createSign() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 384;
  const g = canvas.getContext('2d');
  g.fillStyle = '#14213d';
  g.fillRect(0, 0, 1024, 384);
  g.strokeStyle = '#fca311';
  g.lineWidth = 12;
  g.strokeRect(10, 10, 1004, 364);
  g.textAlign = 'center';
  g.fillStyle = '#fca311';
  g.font = 'bold 118px system-ui, sans-serif';
  g.fillText('FABLE COASTER', 512, 140);
  g.fillStyle = '#ffffff';
  g.font = '50px system-ui, sans-serif';
  g.fillText('Триггер — поехать', 512, 222);
  g.fillStyle = '#b9c6d8';
  g.font = '38px system-ui, sans-serif';
  g.fillText('Боковая кнопка — время суток · A / X — виньетка', 512, 306);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 1.35),
    new THREE.MeshBasicMaterial({ map: tex, fog: false, toneMapped: false }),
  );
  // висит под крышей впереди по ходу, лицом к пассажиру
  sign.position.set(9, STATION_Y + 3.4, 0);
  sign.rotation.y = -Math.PI / 2;
  return sign;
}

// ---------- тени ----------

function blobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  // alphaMap читает яркость, поэтому градиент серый, а не прозрачный
  grad.addColorStop(0, 'rgb(255,255,255)');
  grad.addColorStop(0.55, 'rgb(190,190,190)');
  grad.addColorStop(1, 'rgb(0,0,0)');
  g.fillStyle = '#000';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function groundNormal(x, z, out) {
  const e = 1.2;
  return out
    .set(groundHeight(x - e, z) - groundHeight(x + e, z), 2 * e, groundHeight(x, z - e) - groundHeight(x, z + e))
    .normalize();
}

/**
 * «Запечённые» тени: пятно под каждым деревом, кустом и опорой, лента под
 * трассой и пятно под вагонеткой. Стоят почти ничего, а сцена перестаёт
 * выглядеть так, будто всё висит над землёй.
 */
export function createShadows(track, items, env) {
  const group = new THREE.Group();
  const day = new THREE.Vector3(0.45, 0.8, 0.35).normalize();
  const flat = new THREE.Vector3(day.x, 0, day.z).normalize();
  const mat = new THREE.MeshBasicMaterial({
    color: 0x0a1408,
    alphaMap: blobTexture(),
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  // --- пятна ---
  const quad = new THREE.PlaneGeometry(1, 1);
  quad.rotateX(-Math.PI / 2);
  const list = items.filter((it) => groundHeight(it.x, it.z) > WATER_Y + 0.1);
  const blobs = new THREE.InstancedMesh(quad, mat, list.length);
  const m = new THREE.Matrix4();
  const n = new THREE.Vector3();
  const ax = new THREE.Vector3();
  const az = new THREE.Vector3();
  list.forEach((it, k) => {
    // тень смещена от солнца и вытянута вдоль его направления
    const x = it.x - flat.x * it.h * 0.22;
    const z = it.z - flat.z * it.h * 0.22;
    groundNormal(x, z, n);
    ax.copy(flat).addScaledVector(n, -flat.dot(n)).normalize();
    az.crossVectors(ax, n);
    const len = it.r * 2.3 + it.h * 0.3;
    m.makeBasis(ax.clone().multiplyScalar(len), n, az.clone().multiplyScalar(it.r * 2.3));
    m.setPosition(x + n.x * 0.05, groundHeight(x, z) + 0.05, z + n.z * 0.05);
    blobs.setMatrixAt(k, m);
  });
  blobs.instanceMatrix.needsUpdate = true;
  blobs.computeBoundingSphere();
  group.add(blobs);

  // --- лента тени под трассой (для дневного солнца) ---
  const P = [];
  const C = [];
  const I = [];
  const [tunA, tunB] = track.regions.tunnel;
  const side = new THREE.Vector3();
  const q = new THREE.Vector3();
  let prev = -1;
  for (let i = 0; i <= track.n; i += 3) {
    const j = i % track.n;
    const s = j * track.ds;
    const p = track.pos[j];
    // проецируем точку вдоль солнечного луча на землю
    q.copy(p);
    let gy = 0;
    for (let it = 0; it < 5; it++) {
      gy = Math.max(groundHeight(q.x, q.z), WATER_Y);
      q.copy(p).addScaledVector(day, -(p.y - gy) / day.y);
    }
    const height = p.y - gy;
    const hidden = (s > tunA - 6 && s < tunB + 6) || height < 0.3;
    if (hidden) {
      prev = -1;
      continue;
    }
    side.crossVectors(track.tan[j], day).normalize();
    const w = 0.85 + height * 0.025; // полутень: чем выше трасса, тем шире и бледнее
    const a = 0.9 * Math.max(0.22, 1 - height / 42);
    const base = P.length / 3;
    for (const sg of [-1, 1]) {
      const x = q.x + side.x * w * sg;
      const z = q.z + side.z * w * sg;
      P.push(x, Math.max(groundHeight(x, z), WATER_Y) + 0.07, z);
      C.push(1, 1, 1, 0);
    }
    P.push(q.x, gy + 0.07, q.z);
    C.push(1, 1, 1, a);
    if (prev >= 0) I.push(prev, base, prev + 2, base, base + 2, prev + 2, prev + 2, base + 2, prev + 1, base + 2, base + 1, prev + 1);
    prev = base;
  }
  const ribbonGeo = new THREE.BufferGeometry();
  ribbonGeo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  ribbonGeo.setAttribute('color', new THREE.Float32BufferAttribute(C, 4));
  ribbonGeo.setIndex(I);
  const ribbonMat = new THREE.MeshBasicMaterial({
    color: 0x0a1408,
    vertexColors: true,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const ribbon = new THREE.Mesh(ribbonGeo, ribbonMat);
  group.add(ribbon);

  // --- пятно под вагонеткой ---
  const cartShadow = new THREE.Mesh(quad, mat.clone());
  cartShadow.matrixAutoUpdate = false;
  group.add(cartShadow);

  env.onChange((p, name) => {
    mat.opacity = p.shadow;
    ribbon.visible = name === 'day';
  });

  return {
    group,
    cartShadow,
    /** Тень вагонетки: проекция вдоль текущего солнца. */
    updateCart(pos, tan, enabled) {
      const sun = env.sunDir;
      q.copy(pos);
      let gy = 0;
      for (let it = 0; it < 4; it++) {
        gy = Math.max(groundHeight(q.x, q.z), WATER_Y);
        q.copy(pos).addScaledVector(sun, -(pos.y - gy) / sun.y);
      }
      const height = pos.y - gy;
      const dist = Math.hypot(q.x - pos.x, q.z - pos.z);
      cartShadow.visible = enabled && height > 0.2 && dist < 90;
      if (!cartShadow.visible) return;
      groundNormal(q.x, q.z, n);
      ax.copy(tan).addScaledVector(n, -tan.dot(n));
      if (ax.lengthSq() < 0.01) ax.set(1, 0, 0).addScaledVector(n, -n.x);
      ax.normalize();
      az.crossVectors(ax, n);
      const grow = 1 + height * 0.03;
      m.makeBasis(ax.clone().multiplyScalar(9.5 * grow), n, az.clone().multiplyScalar(2.4 * grow));
      m.setPosition(q.x, gy + 0.09, q.z);
      cartShadow.matrix.copy(m);
      cartShadow.material.opacity = env.preset.shadow * 1.1 * Math.max(0.25, 1 - height / 45);
    },
  };
}
