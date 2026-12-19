// Декорации: тоннель, каньон со скальными арками, водопад, деревня с
// мельницей, парк с колесом обозрения и шатрами, воздушные шары,
// птицы, лодка, фонари.

import * as THREE from 'three';
import { box, cyl, ball, beam, merge, stripes, place, rng } from './geo.js';
import { jitter, shade } from './vegetation.js';
import { groundHeight, LAKE, WATER_Y } from './terrain.js';
import { detailMaterial } from './materials.js';

const UP = new THREE.Vector3(0, 1, 0);
const STATION_Y = 4;
export const PLATFORM_TOP = STATION_Y + 0.32;

function hash2(a, b) {
  const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

export function createScenery(scene, track, env, timeUniform) {
  const group = new THREE.Group();
  scene.add(group);
  const rand = rng(2024);
  const idx = (s) => Math.round(s / track.ds) % track.n;
  const circles = []; // места, занятые декорациями: туда не сажаем деревья
  const lamps = []; // точки свечения фонарей
  const animated = [];

  /** Не задевает ли эллипсоид габарит поезда на любой ветке трассы. */
  const q = new THREE.Vector3();
  function clearOfTrack(c, rx, ry, rz) {
    for (let i = 0; i < track.n; i += 2) {
      const p = track.pos[i];
      if (Math.abs(p.x - c.x) > rx + 6 || Math.abs(p.z - c.z) > rz + 6) continue;
      for (const h of [0.2, 1.3, 2.4]) {
        q.copy(p).addScaledVector(track.up[i], h);
        const dx = (q.x - c.x) / (rx + 1.6);
        const dy = (q.y - c.y) / (ry + 1.0);
        const dz = (q.z - c.z) / (rz + 1.6);
        if (dx * dx + dy * dy + dz * dz < 1) return false;
      }
    }
    return true;
  }

  // ======================= тоннель =======================
  {
    const [s0, s1] = track.regions.tunnel;
    const i0 = idx(s0 - 5);
    const i1 = idx(s1 + 5);
    const SEG = 14;
    const RI = 3.3;
    const inner = { p: [], c: [], i: [] };
    const outer = { p: [], c: [], i: [] };
    const rings = [];
    for (let i = i0; i <= i1; i += 4) rings.push(i);
    const total = (i1 - i0) * track.ds;
    const dark = new THREE.Color(0x14151a);
    const lamp = new THREE.Color(0xffc980);
    const rock = new THREE.Color(0x7c786c);
    const rockDark = new THREE.Color(0x5f5c54);
    const grass = new THREE.Color(0x5d9c45);
    const stone = new THREE.Color(0xa29d90);
    const col = new THREE.Color();
    rings.forEach((i, k) => {
      const t = track.tan[i];
      const r0 = new THREE.Vector3().crossVectors(t, UP).normalize();
      const u0 = new THREE.Vector3().crossVectors(r0, t);
      const c = track.pos[i].clone().addScaledVector(u0, 1.5);
      const along = (i - i0) * track.ds;
      let f = Math.min(1, Math.min(along, total - along) / 13);
      f = f * f * (3 - 2 * f);
      const rx = RI + 1.1 + (11 - RI - 1.1) * f;
      const ry = RI + 1.1 + (8.6 - RI - 1.1) * f;
      const lit = k % 4 === 2;
      for (let j = 0; j < SEG; j++) {
        const a = (j / SEG) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        inner.p.push(c.x + (r0.x * ca + u0.x * sa) * RI, c.y + (r0.y * ca + u0.y * sa) * RI, c.z + (r0.z * ca + u0.z * sa) * RI);
        col.copy(lit && sa > 0.2 && Math.abs(ca) > 0.5 ? lamp : dark);
        inner.c.push(col.r, col.g, col.b);
        const jit = 1 + (hash2(i, j) - 0.5) * 0.32 * f;
        const ex = ca * rx * jit;
        const ey = sa * ry * jit;
        outer.p.push(c.x + r0.x * ex + u0.x * ey, c.y + r0.y * ex + u0.y * ey, c.z + r0.z * ex + u0.z * ey);
        if (f < 0.12) col.copy(stone);
        else if (sa > 0.45) col.copy(grass).multiplyScalar(0.85 + hash2(j, i) * 0.3);
        else col.copy(rock).lerp(rockDark, hash2(i * 3, j * 7));
        outer.c.push(col.r, col.g, col.b);
      }
      if (k < rings.length - 1) {
        for (let j = 0; j < SEG; j++) {
          const j2 = (j + 1) % SEG;
          const a = k * SEG + j;
          const b = k * SEG + j2;
          const cc = (k + 1) * SEG + j;
          const d = (k + 1) * SEG + j2;
          inner.i.push(a, cc, b, b, cc, d);
          outer.i.push(a, cc, b, b, cc, d);
        }
      }
      if (k % 3 === 0) circles.push({ x: c.x, z: c.z, r: 13 });
    });
    // порталы: каменное кольцо между трубой и склоном
    const nOuter = outer.p.length / 3;
    for (const k of [0, rings.length - 1]) {
      for (let j = 0; j < SEG; j++) {
        const v = k * SEG + j;
        outer.p.push(inner.p[v * 3], inner.p[v * 3 + 1], inner.p[v * 3 + 2]);
        outer.c.push(stone.r * 0.8, stone.g * 0.8, stone.b * 0.8);
      }
      const base = nOuter + (k === 0 ? 0 : SEG);
      for (let j = 0; j < SEG; j++) {
        const j2 = (j + 1) % SEG;
        outer.i.push(k * SEG + j, k * SEG + j2, base + j, base + j, k * SEG + j2, base + j2);
      }
    }
    const mk = (d) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(d.p, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(d.c, 3));
      g.setIndex(d.i);
      g.computeVertexNormals();
      return g;
    };
    group.add(
      new THREE.Mesh(mk(inner), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false })),
      new THREE.Mesh(mk(outer), detailMaterial({ kind: 'stone', scale: 0.3, strength: 0.55, flatShading: true, side: THREE.DoubleSide })),
    );
  }

  // ======================= скалы: каньон, арки, утёс водопада =======================
  const boulders = [];
  function boulder(x, y, z, rx, ry, rz, rot, exactAxes) {
    const c = new THREE.Vector3(x, y, z);
    const r = Math.max(rx, rz);
    if (!clearOfTrack(c, exactAxes ? rx : r, ry, exactAxes ? rz : r)) return false;
    const b = 0.82 + rand() * 0.3;
    boulders.push({ c, rx, ry, rz, rot, tint: [b * (1 + rand() * 0.08), b, b * (0.92 + rand() * 0.1)] });
    circles.push({ x, z, r: r + 1 });
    return true;
  }
  {
    const [c0, c1] = track.regions.canyon;
    const from = c0 - 18;
    const to = c1 + 16;
    for (let s = from; s < to; s += 4.2) {
      const i = idx(s);
      const p = track.pos[i];
      const r0 = new THREE.Vector3().crossVectors(track.tan[i], UP).normalize();
      const edge = Math.min(1, Math.min(s - from, to - s) / 14); // к краям каньон понижается
      for (const side of [-1, 1]) {
        for (let row = 0; row < 2; row++) {
          const r = (2.6 + rand() * 2.4) * (row ? 1.5 : 1);
          const lat = 3.7 + r * 0.85 + rand() * 1.2 + row * r * 1.1;
          const x = p.x + r0.x * side * lat + (rand() - 0.5) * 2;
          const z = p.z + r0.z * side * lat + (rand() - 0.5) * 2;
          const ry = r * (1.3 + rand() * 1.0) * (0.45 + 0.55 * edge);
          boulder(x, groundHeight(x, z) + ry * 0.45, z, r, ry, r, rand() * 6.28);
        }
      }
    }
    // арки: перемычка проходит в полутора метрах над головой
    for (const f of [0.25, 0.72]) {
      const i = idx(c0 + (c1 - c0) * f);
      const p = track.pos[i];
      const ry = 1.6 + rand() * 0.5;
      boulder(p.x, p.y + 3.75 + ry, p.z, 2.4, ry, 6.4, 0, true);
    }
  }
  // утёс с водопадом на северном берегу озера
  const fall = { x: LAKE.x + 5, z: LAKE.z - LAKE.rz - 3, h: 12.5 };
  {
    const stack = [
      [-5, 0, -3, 5.5, 7, 5], [4.5, 0, -3.5, 5, 6.5, 5], [0, 0, -6.5, 6.5, 9, 5.5],
      [-9, 0, -1, 3.8, 4.5, 3.6], [9, 0, -1.5, 3.6, 4, 3.4],
      [-3.4, 8.5, -4.5, 3.6, 4.2, 3.4], [3.2, 8.3, -5, 3.8, 4.4, 3.6], [0, 11, -7.5, 4, 3.6, 3.8],
    ];
    for (const [dx, dy, dz, rx, ry, rz] of stack) {
      const x = fall.x + dx;
      const z = fall.z + dz;
      const base = Math.max(groundHeight(x, z), WATER_Y - 1);
      boulder(x, base + dy + ry * 0.45, z, rx, ry, rz, rand() * 6.28);
    }
    // камни в воде у самой трассы
    const [k0, k1] = track.regions.skim;
    for (const f of [0.12, 0.38, 0.63, 0.88]) {
      const i = idx(k0 + (k1 - k0) * f);
      const p = track.pos[i];
      const side = rand() < 0.5 ? -1 : 1;
      const r0 = new THREE.Vector3().crossVectors(track.tan[i], UP).normalize();
      const lat = 4.4 + rand() * 1.5;
      boulder(p.x + r0.x * side * lat, WATER_Y + 1.2, p.z + r0.z * side * lat, 1.5, 3.4 + rand() * 1.5, 1.5, rand() * 6.28);
    }
  }
  {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    jitter(geo, 0.16, 7);
    shade(geo, 0x6e675c, 0xa8a393, 0.1, 3);
    geo.computeVertexNormals();
    const mesh = new THREE.InstancedMesh(
      geo,
      detailMaterial({ kind: 'stone', scale: 0.3, strength: 0.55, flatShading: true }),
      boulders.length,
    );
    mesh.userData.shadowCaster = true;
    const m = new THREE.Matrix4();
    const qt = new THREE.Quaternion();
    const col = new THREE.Color();
    boulders.forEach((b, k) => {
      qt.setFromAxisAngle(UP, b.rot);
      m.compose(b.c, qt, new THREE.Vector3(b.rx, b.ry, b.rz));
      mesh.setMatrixAt(k, m);
      mesh.setColorAt(k, col.setRGB(b.tint[0], b.tint[1], b.tint[2]));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  // ======================= водопад =======================
  const fallUniforms = { time: timeUniform, tint: { value: new THREE.Color(1, 1, 1) } };
  {
    const geo = new THREE.PlaneGeometry(4.6, fall.h, 1, 1);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms: fallUniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float time;
          uniform vec3 tint;
          varying vec2 vUv;
          void main() {
            float x = vUv.x * 14.0;
            float f = sin(x * 2.3 + sin(vUv.y * 9.0 + time * 6.0) * 1.2) * sin(vUv.y * 24.0 + time * 11.0 + x);
            f = 0.55 + 0.45 * f;
            float edge = smoothstep(0.0, 0.2, vUv.x) * (1.0 - smoothstep(0.8, 1.0, vUv.x));
            vec3 col = mix(vec3(0.5, 0.75, 0.92), vec3(1.0), f) * tint;
            gl_FragColor = vec4(col, edge * 0.93);
            #include <colorspace_fragment>
          }`,
      }),
    );
    mesh.position.set(fall.x, WATER_Y + fall.h / 2 - 0.2, fall.z + 0.6);
    mesh.rotation.x = -0.1;
    group.add(mesh);
    circles.push({ x: fall.x, z: fall.z, r: 12 });
  }

  // ======================= деревня и мельница =======================
  const windowMat = new THREE.MeshBasicMaterial({ color: 0x35506b });
  {
    const WALL = 0xf2ead8;
    const body = merge([
      box(6, 3.2, 5, WALL, 0, 1.6, 0),
      box(5.9, 1.5, 2.2, WALL, 0, 3.8, 0),
      box(6.8, 0.2, 3.5, 0xa8452e, 0, 4.15, 1.32, 0.62),
      box(6.8, 0.2, 3.5, 0xa8452e, 0, 4.15, -1.32, -0.62),
      box(0.95, 1.9, 0.12, 0x6b4630, 0, 0.95, 2.5),
      box(0.6, 1.5, 0.6, 0x8a8078, 1.9, 4.7, -0.5),
    ]);
    const win = merge([
      box(1, 1, 0.08, 0xffffff, -1.9, 1.8, 2.52), box(1, 1, 0.08, 0xffffff, 1.9, 1.8, 2.52),
      box(1, 1, 0.08, 0xffffff, -1.9, 1.8, -2.52), box(1, 1, 0.08, 0xffffff, 1.9, 1.8, -2.52),
      box(0.08, 1, 1, 0xffffff, 3.02, 1.8, 0), box(0.08, 1, 1, 0xffffff, -3.02, 1.8, 0),
    ]);
    const spots = [
      [100, 40, 0.3], [116, 34, -0.2], [132, 44, 0.8], [106, 58, 1.6], [124, 62, 0.1],
      [140, 64, -0.5], [112, 78, 0.4], [130, 84, 1.2], [98, 74, -0.9], [-118, 60, 0.5], [-134, 72, -0.3],
    ].filter(([x, z]) => groundHeight(x, z) > WATER_Y + 0.6 && clearOfTrack(new THREE.Vector3(x, groundHeight(x, z) + 2, z), 5, 4, 5));
    const houses = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial({ vertexColors: true }), spots.length);
    const windows = new THREE.InstancedMesh(win, windowMat, spots.length);
    const m = new THREE.Matrix4();
    const qt = new THREE.Quaternion();
    const col = new THREE.Color();
    const tints = [[1, 1, 1], [1, 0.93, 0.8], [0.85, 0.95, 1], [1, 0.85, 0.82], [0.9, 1, 0.88]];
    spots.forEach(([x, z, rot], k) => {
      const s = 0.9 + rand() * 0.3;
      qt.setFromAxisAngle(UP, rot);
      m.compose(new THREE.Vector3(x, groundHeight(x, z) - 0.15, z), qt, new THREE.Vector3(s, s, s));
      houses.setMatrixAt(k, m);
      windows.setMatrixAt(k, m);
      const t = tints[k % tints.length];
      houses.setColorAt(k, col.setRGB(t[0], t[1], t[2]));
      circles.push({ x, z, r: 6.5 });
      lamps.push(new THREE.Vector3(x + Math.sin(rot) * 3.2, groundHeight(x, z) + 2.1, z + Math.cos(rot) * 3.2));
    });
    houses.instanceMatrix.needsUpdate = true;
    houses.instanceColor.needsUpdate = true;
    windows.instanceMatrix.needsUpdate = true;
    houses.computeBoundingSphere();
    windows.computeBoundingSphere();
    houses.castShadow = true;
    group.add(houses, windows);

    // мельница
    const mx = 146;
    const mz = 26;
    const my = groundHeight(mx, mz) - 0.2;
    const tower = new THREE.Mesh(
      merge([
        cyl(1.5, 2.6, 11, 8, 0xf0e9da, 0, 5.5, 0),
        cyl(0.2, 1.9, 2.4, 8, 0x7a4a34, 0, 12.2, 0),
        box(1, 2, 0.15, 0x6b4630, 0, 1, 2.45),
        cyl(0.25, 0.25, 1.6, 6, 0x4a3524, 0, 11.2, 2.0, Math.PI / 2),
      ]),
      new THREE.MeshLambertMaterial({ vertexColors: true }),
    );
    tower.position.set(mx, my, mz);
    tower.rotation.y = -2.2; // лицом к трассе
    const bladeParts = [];
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      bladeParts.push(place(box(0.22, 7.6, 0.12, 0x4a3524, 0, 4.2, 0), 0, 0, 0, 0, 0, a));
      bladeParts.push(place(box(1.5, 5.6, 0.06, 0xf5efe2, 0.86, 4.9, 0), 0, 0, 0, 0, 0, a));
    }
    const blades = new THREE.Mesh(merge(bladeParts), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    blades.position.set(0, 11.2, 2.85);
    tower.add(blades);
    group.add(tower);
    circles.push({ x: mx, z: mz, r: 10 });
    animated.push((dt) => (blades.rotation.z -= dt * 0.55));
  }

  // ======================= парк =======================
  const PARK = { x: -12, z: 82 };
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff0c0, fog: false });
  let wheelBulbs = null;
  {
    const parts = [];
    const py = (x, z) => groundHeight(x, z);

    // --- колесо обозрения ---
    const R = 14;
    const wx = PARK.x;
    const wz = PARK.z + 8;
    const wy = py(wx, wz) + R + 3.4;
    const rimParts = [];
    for (const z of [-1.1, 1.1]) {
      rimParts.push(paint2(new THREE.TorusGeometry(R, 0.17, 5, 32).translate(0, 0, z), 0xe8eaed));
      rimParts.push(paint2(new THREE.TorusGeometry(R * 0.55, 0.1, 4, 24).translate(0, 0, z), 0xe8eaed));
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        rimParts.push(beam(0, 0, z, Math.cos(a) * R, Math.sin(a) * R, z, 0.12, k % 2 ? 0xe63946 : 0xf1c40f));
      }
    }
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      rimParts.push(beam(Math.cos(a) * R, Math.sin(a) * R, -1.1, Math.cos(a) * R, Math.sin(a) * R, 1.1, 0.1, 0x9aa0a6));
    }
    rimParts.push(cyl(0.7, 0.7, 3.2, 10, 0x34495e, 0, 0, 0, Math.PI / 2));
    const wheel = new THREE.Mesh(merge(rimParts), new THREE.MeshLambertMaterial({ vertexColors: true }));
    wheel.position.set(wx, wy, wz);
    group.add(wheel);

    const cabinGeo = merge([
      box(1.7, 1.2, 1.5, 0xffffff, 0, -1.5, 0),
      box(1.9, 0.14, 1.7, 0xdddddd, 0, -0.7, 0),
      box(0.06, 0.9, 0.06, 0x9aa0a6, 0, -0.35, 0),
    ]);
    const cabins = new THREE.InstancedMesh(cabinGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), 16);
    const cabinColors = [0xe63946, 0xf1c40f, 0x2f80ed, 0x27ae60, 0xe67e22, 0x9b59b6];
    const col = new THREE.Color();
    for (let k = 0; k < 16; k++) cabins.setColorAt(k, col.set(cabinColors[k % cabinColors.length]));
    cabins.instanceColor.needsUpdate = true;
    cabins.frustumCulled = false;
    group.add(cabins);

    const bulbPos = [];
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2;
      bulbPos.push([Math.cos(a) * R, Math.sin(a) * R, 1.32]);
    }
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      for (const f of [0.3, 0.55, 0.8]) bulbPos.push([Math.cos(a) * R * f, Math.sin(a) * R * f, 1.2]);
    }
    wheelBulbs = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.16), bulbMat, bulbPos.length);
    const m = new THREE.Matrix4();
    bulbPos.forEach((b, k) => wheelBulbs.setMatrixAt(k, m.makeTranslation(b[0], b[1], b[2])));
    wheelBulbs.instanceMatrix.needsUpdate = true;
    wheel.add(wheelBulbs);

    let angle = 0;
    animated.push((dt) => {
      angle += dt * 0.12;
      wheel.rotation.z = angle;
      for (let k = 0; k < 16; k++) {
        const a = angle + (k / 16) * Math.PI * 2;
        cabins.setMatrixAt(k, m.makeTranslation(wx + Math.cos(a) * R, wy + Math.sin(a) * R, wz));
      }
      cabins.instanceMatrix.needsUpdate = true;
    });

    // опоры колеса и касса
    const gy = py(wx, wz) - 0.5;
    for (const z of [-2.1, 2.1]) {
      parts.push(beam(wx, wy, wz + z, wx - 7.5, gy, wz + z, 0.45, 0x34495e));
      parts.push(beam(wx, wy, wz + z, wx + 7.5, gy, wz + z, 0.45, 0x34495e));
    }
    parts.push(box(17, 0.5, 6, 0x8d99a6, wx, gy + 0.6, wz));
    circles.push({ x: wx, z: wz, r: 12 });

    // --- шатры ---
    const tents = [
      [PARK.x - 34, PARK.z - 14, 0xe63946], [PARK.x - 22, PARK.z + 6, 0x2f80ed], [PARK.x + 24, PARK.z - 10, 0xf1c40f],
      [PARK.x + 36, PARK.z + 8, 0x27ae60], [PARK.x + 6, PARK.z - 20, 0xe67e22],
    ];
    for (const [x, z, color] of tents) {
      const y = py(x, z) - 0.2;
      parts.push(place(stripes(new THREE.CylinderGeometry(4.2, 4.2, 2.6, 12, 1, true), color, 0xfdfdfd, 12), x, y + 1.3, z));
      parts.push(place(stripes(new THREE.ConeGeometry(4.8, 3.6, 12, 1, true), color, 0xfdfdfd, 12), x, y + 4.4, z));
      parts.push(cyl(0.05, 0.05, 2.2, 4, 0x55595e, x, y + 7.2, z));
      parts.push(box(1.3, 0.55, 0.04, color, x + 0.68, y + 7.95, z));
      circles.push({ x, z, r: 6.5 });
      lamps.push(new THREE.Vector3(x, y + 2.9, z + 4.5));
    }

    // --- фонари вдоль аллеи ---
    for (let k = 0; k < 9; k++) {
      const x = PARK.x - 40 + k * 10;
      const z = PARK.z - 26 + Math.sin(k * 0.9) * 3;
      const y = py(x, z);
      if (y < WATER_Y + 0.5) continue;
      parts.push(cyl(0.07, 0.1, 3.6, 5, 0x2b2d42, x, y + 1.8, z));
      parts.push(ball(0.22, 0xfff3c4, x, y + 3.75, z));
      lamps.push(new THREE.Vector3(x, y + 3.75, z));
      circles.push({ x, z, r: 1.5 });
    }
    const park = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    park.castShadow = false;
    group.add(park);
    circles.push({ x: PARK.x, z: PARK.z - 8, r: 9 });
  }

  // ======================= воздушные шары =======================
  {
    const envelope = stripes(new THREE.SphereGeometry(6, 12, 9).scale(1, 1.15, 1), 0xffffff, 0x8a8a8a, 12);
    const geo = merge([
      envelope,
      cyl(2.2, 1.0, 3.5, 12, 0x9a9a9a, 0, -7.2, 0),
      box(1.6, 1.3, 1.6, 0x8a5a35, 0, -10.6, 0),
    ]);
    const data = [
      { x: 60, z: -20, y: 78, r: 26, sp: 0.02, ph: 0, color: 0xff5964 },
      { x: -150, z: -120, y: 95, r: 34, sp: -0.015, ph: 2, color: 0xffd23f },
      { x: -60, z: 120, y: 66, r: 22, sp: 0.024, ph: 4, color: 0x3fa7ff },
    ];
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), data.length);
    const col = new THREE.Color();
    data.forEach((d, k) => mesh.setColorAt(k, col.set(d.color)));
    mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    const m = new THREE.Matrix4();
    animated.push((dt, t) => {
      data.forEach((d, k) => {
        const a = d.ph + t * d.sp;
        m.makeTranslation(d.x + Math.cos(a) * d.r, d.y + Math.sin(t * 0.3 + d.ph) * 2.5, d.z + Math.sin(a) * d.r);
        mesh.setMatrixAt(k, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
    });
  }

  // ======================= птицы =======================
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [0, 0, -0.22, -0.75, 0.28, 0.12, 0, 0, 0.2, 0, 0, -0.22, 0, 0, 0.2, 0.75, 0.28, 0.12],
        3,
      ),
    );
    const birds = [];
    for (const flock of [
      { x: -40, z: -90, y: 46, r: 95, sp: 0.11, n: 14 },
      { x: 20, z: 30, y: 34, r: 60, sp: -0.16, n: 10 },
    ]) {
      for (let k = 0; k < flock.n; k++) {
        birds.push({ flock, lag: k * 0.035 + rand() * 0.02, dr: (rand() - 0.5) * 14, dy: (rand() - 0.5) * 6, ph: rand() * 6.28, rate: 7 + rand() * 3 });
      }
    }
    const mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0x20242b, side: THREE.DoubleSide }), birds.length);
    mesh.frustumCulled = false;
    group.add(mesh);
    const m = new THREE.Matrix4();
    const qt = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    animated.push((dt, t) => {
      birds.forEach((b, k) => {
        const f = b.flock;
        const a = t * f.sp - b.lag * Math.sign(f.sp);
        const r = f.r + b.dr;
        p.set(f.x + Math.cos(a) * r, f.y + b.dy + Math.sin(t * 0.7 + b.ph) * 1.5, f.z + Math.sin(a) * r);
        // курс — по касательной к кругу
        qt.setFromAxisAngle(UP, -a + (f.sp > 0 ? Math.PI : 0));
        sc.set(1.3, Math.sin(t * b.rate + b.ph) * 1.3, 1.3);
        mesh.setMatrixAt(k, m.compose(p, qt, sc));
      });
      mesh.instanceMatrix.needsUpdate = true;
    });
  }

  // ======================= лодка =======================
  {
    const boat = new THREE.Mesh(
      merge([
        box(3.4, 0.55, 1.2, 0x8a5a35, 0, 0.1, 0),
        box(1.0, 0.5, 1.0, 0x8a5a35, 1.9, 0.18, 0, 0, Math.PI / 4),
        box(3.0, 0.08, 1.0, 0xc9a26b, 0, 0.36, 0),
        cyl(0.05, 0.06, 3.6, 5, 0x4a3524, 0.2, 2.1, 0),
        box(1.9, 2.6, 0.04, 0xfdfdf6, -0.75, 2.3, 0),
      ]),
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    );
    group.add(boat);
    const cx = LAKE.x + 12;
    const cz = LAKE.z - 12;
    animated.push((dt, t) => {
      const a = t * 0.1;
      boat.position.set(cx + Math.cos(a) * 6, WATER_Y + 0.12 + Math.sin(t * 1.3) * 0.05, cz + Math.sin(a) * 4);
      boat.rotation.set(Math.sin(t * 1.1) * 0.05, -a - Math.PI / 2, Math.sin(t * 0.9) * 0.04);
    });
  }

  // ======================= свечение фонарей (заменяет bloom в шлеме) =======================
  const halo = { points: null };
  function setLamps(extra) {
    const all = lamps.concat(extra || []);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(all.flatMap((v) => [v.x, v.y, v.z]), 3));
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    halo.points = new THREE.Points(
      g,
      new THREE.PointsMaterial({
        map: tex, size: 3.2, sizeAttenuation: true, color: 0xffc46b,
        blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false,
      }),
    );
    halo.points.frustumCulled = false;
    halo.points.visible = env.preset.night > 0;
    group.add(halo.points);
  }

  env.onChange((p) => {
    windowMat.color.set(p.night > 0 ? 0xffd98a : 0x35506b);
    bulbMat.color.set(p.night > 0 ? 0xfff0c0 : 0xd8d2c0);
    if (halo.points) {
      halo.points.visible = p.night > 0;
      halo.points.material.opacity = 0.35 + 0.65 * p.night;
    }
    fallUniforms.tint.value.set(p.night >= 1 ? 0x5a6a90 : p.night > 0 ? 0xffd2b0 : 0xffffff);
  });

  return {
    group,
    fall,
    occluders: circles,
    setLamps,
    blocked(x, z, r = 0) {
      for (const c of circles) if (Math.hypot(c.x - x, c.z - z) < c.r + r) return true;
      return false;
    },
    update(dt, time) {
      for (const fn of animated) fn(dt, time);
    },
  };
}

function paint2(geo, color) {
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
