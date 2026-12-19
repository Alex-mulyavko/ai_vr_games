// Тематические детали и события: шахтные порталы тоннеля с водяной завесой
// на выезде, руины у петель, скала внутри спирали, карусель, канатная дорога,
// камнепад в каньоне, вспугнутая стая, дымка над озером, лучи света.

import * as THREE from 'three';
import { box, cyl, beam, merge, stripes, place, rng } from './geo.js';
import { jitter, shade } from './vegetation.js';
import { detailMaterial } from './materials.js';
import { groundHeight, LAKE, WATER_Y } from './terrain.js';

const UP = new THREE.Vector3(0, 1, 0);

export function createExtras({ scene, track, env, timeUniform, occluders, lamps }) {
  const group = new THREE.Group();
  scene.add(group);
  const rand = rng(909);
  const idx = (s) => Math.round(Math.max(0, s) / track.ds) % track.n;
  const animated = [];
  const resets = [];
  const triggers = {};
  const stone = detailMaterial({ kind: 'stone', scale: 0.35, strength: 0.6, flatShading: true });
  const wood = detailMaterial({ kind: 'wood', scale: 0.6, strength: 0.5 });

  /** Расстояние по горизонтали до ближайшей точки трассы. */
  function trackDistance(x, z) {
    let best = Infinity;
    for (let i = 0; i < track.n; i += 3) {
      const p = track.pos[i];
      const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }
  const frameAt = (i) => {
    const t = track.tan[i];
    const r0 = new THREE.Vector3().crossVectors(t, UP).normalize();
    return { p: track.pos[i], t, r0 };
  };

  // ======================= тоннель: шахтные порталы и водяная завеса =======================
  let curtain = null;
  if (track.regions.tunnel) {
    const [s0, s1] = track.regions.tunnel;
    const parts = [];
    for (const [s, sign] of [[s0 - 5.5, -1], [s1 + 5.5, 1]]) {
      const { p, t, r0 } = frameAt(idx(s));
      const o = p.clone().addScaledVector(t, sign * 0.4);
      const TIMBER = 0x6e5234;
      for (const side of [-1, 1]) {
        const b = o.clone().addScaledVector(r0, side * 4.1);
        parts.push(beam(b.x, o.y - 2.2, b.z, b.x - r0.x * side * 0.5, o.y + 5.5, b.z - r0.z * side * 0.5, 0.42, TIMBER));
        parts.push(beam(b.x - r0.x * side * 0.4, o.y + 3.6, b.z - r0.z * side * 0.4, o.x + r0.x * side * 2.2, o.y + 5.6, o.z + r0.z * side * 2.2, 0.26, TIMBER));
      }
      parts.push(beam(o.x - r0.x * 4.4, o.y + 5.7, o.z - r0.z * 4.4, o.x + r0.x * 4.4, o.y + 5.7, o.z + r0.z * 4.4, 0.46, TIMBER));
      lamps.push(new THREE.Vector3(o.x, o.y + 5.2, o.z));
    }
    group.add(new THREE.Mesh(merge(parts), wood));

    // на выезде поезд пробивает тонкую завесу воды
    const { p, t } = frameAt(idx(s1 + 4.5));
    const uniforms = { time: timeUniform, tint: { value: new THREE.Color(1, 1, 1) } };
    const sheet = new THREE.Mesh(
      new THREE.PlaneGeometry(6.6, 6.8),
      new THREE.ShaderMaterial({
        uniforms,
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
            float x = vUv.x * 18.0;
            float f = sin(x * 2.3 + sin(vUv.y * 7.0 + time * 7.0) * 1.2) * sin(vUv.y * 20.0 + time * 13.0 + x);
            f = 0.5 + 0.5 * f;
            vec3 col = mix(vec3(0.6, 0.8, 0.95), vec3(1.0), f) * tint;
            gl_FragColor = vec4(col, 0.28 + 0.4 * f);
            #include <colorspace_fragment>
          }`,
      }),
    );
    sheet.position.copy(p).addScaledVector(UP, 1.7);
    sheet.lookAt(sheet.position.clone().add(t));
    group.add(sheet);
    curtain = { s: s1 + 4.5 };
    env.onChange((pr) => uniforms.tint.value.set(pr.night >= 1 ? 0x5a6a90 : pr.night > 0 ? 0xffd2b0 : 0xffffff));
  }

  // ======================= руины у петель =======================
  if (track.regions.loop) {
    const { p, t, r0 } = frameAt(idx(track.regions.loop[0]));
    const parts = [];
    const STONE = 0xa39d8f;
    const tower = (x, z, h, r) => {
      if (trackDistance(x, z) < r + 5) return false;
      const y = groundHeight(x, z) - 0.6;
      parts.push(cyl(r * 0.9, r, h, 10, STONE, x, y + h / 2, z));
      for (let k = 0; k < 8; k++) {
        if (rand() < 0.3) continue; // часть зубцов обвалилась
        const a = (k / 8) * Math.PI * 2;
        parts.push(box(0.9, 1.1, 0.7, STONE, x + Math.cos(a) * r * 0.82, y + h + 0.5, z + Math.sin(a) * r * 0.82, 0, -a));
      }
      occluders.push({ x, z, r: r + 2 });
      return true;
    };
    const wall = (x0, z0, x1, z1, h) => {
      const n = Math.max(2, Math.round(Math.hypot(x1 - x0, z1 - z0) / 2.6));
      for (let k = 0; k < n; k++) {
        const x = x0 + ((x1 - x0) * (k + 0.5)) / n;
        const z = z0 + ((z1 - z0) * (k + 0.5)) / n;
        if (trackDistance(x, z) < 5.5) continue;
        const hh = h * (0.45 + rand() * 0.55); // неровный, осыпавшийся верх
        const y = groundHeight(x, z) - 0.5;
        parts.push(box(2.7, hh, 1.1, STONE, x, y + hh / 2, z, 0, Math.atan2(-(z1 - z0), x1 - x0)));
        occluders.push({ x, z, r: 2.2 });
      }
    };
    const at = (along, lateral) => [p.x + t.x * along + r0.x * lateral, p.z + t.z * along + r0.z * lateral];
    const A = at(6, 15);
    const B = at(44, 16);
    const C = at(70, 14);
    const D = at(24, -17);
    tower(A[0], A[1], 13, 3);
    tower(B[0], B[1], 9.5, 2.6);
    tower(C[0], C[1], 14.5, 3.1);
    tower(D[0], D[1], 11, 2.8);
    wall(A[0], A[1], B[0], B[1], 6);
    wall(B[0], B[1], C[0], C[1], 5);
    if (parts.length) {
      const mesh = new THREE.Mesh(merge(parts), stone);
      mesh.castShadow = false;
      group.add(mesh);
    }
  }

  // ======================= скала внутри финальной спирали =======================
  if (track.features.helix) {
    const h = track.features.helix;
    const geo = new THREE.IcosahedronGeometry(1, 1);
    jitter(geo, 0.16, 7);
    shade(geo, 0x6e675c, 0xa8a393, 0.1, 3);
    geo.computeVertexNormals();
    const base = groundHeight(h.x, h.z);
    const stack = [
      [0, 3, 0, 6.2, 5.5, 5.8],
      [1.2, 9, -0.8, 5, 5, 4.6],
      [-0.8, 14.5, 0.9, 3.9, 4.6, 3.8],
      [0.5, 19.5, 0.2, 2.6, 4, 2.7],
    ];
    const mesh = new THREE.InstancedMesh(geo, stone, stack.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    stack.forEach(([dx, y, dz, rx, ry, rz], k) => {
      q.setFromAxisAngle(UP, k * 1.3);
      m.compose(new THREE.Vector3(h.x + dx, base + y, h.z + dz), q, new THREE.Vector3(rx, ry, rz));
      mesh.setMatrixAt(k, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    occluders.push({ x: h.x, z: h.z, r: 8 });
  }

  // ======================= карусель =======================
  {
    const x = 6;
    const z = 78;
    if (trackDistance(x, z) > 14 && groundHeight(x, z) > WATER_Y + 0.5) {
      const y = groundHeight(x, z);
      const parts = [cyl(4.5, 4.5, 0.3, 16, 0xd94f4f, 0, 0.3, 0), cyl(0.28, 0.28, 4.2, 8, 0xf1c40f, 0, 2.4, 0)];
      parts.push(place(stripes(new THREE.ConeGeometry(5, 1.9, 16, 1, true), 0xe63946, 0xfdfdfd, 16), 0, 5.3, 0));
      const horse = [0xffffff, 0x8a5a35, 0x2b2d42, 0xf1c40f];
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const hx = Math.cos(a) * 3.4;
        const hz = Math.sin(a) * 3.4;
        const lift = 1.1 + (k % 2) * 0.5;
        parts.push(cyl(0.04, 0.04, 4, 5, 0xe8eaed, hx, 2.4, hz));
        parts.push(box(1.0, 0.45, 0.34, horse[k % 4], hx, lift, hz, 0, -a + Math.PI / 2));
        parts.push(box(0.24, 0.5, 0.26, horse[k % 4], hx - Math.sin(a) * 0.45, lift + 0.35, hz + Math.cos(a) * 0.45, 0, -a + Math.PI / 2));
      }
      const mesh = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
      mesh.position.set(x, y - 0.1, z);
      group.add(mesh);
      occluders.push({ x, z, r: 6 });
      lamps.push(new THREE.Vector3(x, y + 4.2, z));
      animated.push((dt) => (mesh.rotation.y += dt * 0.5));
    }
  }

  // ======================= канатная дорога =======================
  {
    const A = new THREE.Vector3(40, groundHeight(40, 62) + 27, 62);
    const B = new THREE.Vector3(150, groundHeight(150, -30) + 31, -30);
    const parts = [];
    for (const T of [A, B]) {
      const g = groundHeight(T.x, T.z) - 0.5;
      for (const [dx, dz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) {
        parts.push(beam(T.x + dx, g, T.z + dz, T.x + dx * 0.25, T.y, T.z + dz * 0.25, 0.3, 0x6c7a89));
      }
      parts.push(box(3.4, 0.5, 3.4, 0x4a5560, T.x, T.y + 0.3, T.z));
      occluders.push({ x: T.x, z: T.z, r: 4 });
    }
    const dir = B.clone().sub(A).normalize();
    const side = new THREE.Vector3().crossVectors(dir, UP).normalize().multiplyScalar(1.1);
    const SEG = 10;
    const sag = (u) => -6 * Math.sin(Math.PI * u);
    for (const sgn of [-1, 1]) {
      for (let k = 0; k < SEG; k++) {
        const a = A.clone().lerp(B, k / SEG).addScaledVector(side, sgn);
        const b = A.clone().lerp(B, (k + 1) / SEG).addScaledVector(side, sgn);
        parts.push(beam(a.x, a.y + sag(k / SEG), a.z, b.x, b.y + sag((k + 1) / SEG), b.z, 0.07, 0x2b2d42));
      }
    }
    group.add(new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true })));
    const cabin = merge([
      box(2.2, 1.9, 1.6, 0xffffff, 0, -3.1, 0),
      box(2.3, 0.2, 1.7, 0xdddddd, 0, -2.05, 0),
      box(0.08, 2, 0.08, 0x2b2d42, 0, -1, 0),
    ]);
    const cabins = new THREE.InstancedMesh(cabin, new THREE.MeshLambertMaterial({ vertexColors: true }), 4);
    const col = new THREE.Color();
    [0xe63946, 0xf1c40f, 0x2f80ed, 0x27ae60].forEach((c, k) => cabins.setColorAt(k, col.set(c)));
    cabins.instanceColor.needsUpdate = true;
    cabins.frustumCulled = false;
    group.add(cabins);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(-dir.z, dir.x));
    const pos = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    animated.push((dt, t) => {
      for (let k = 0; k < 4; k++) {
        // туда по одному тросу, обратно по другому
        const u = (t * 0.012 + k / 4) % 1;
        const there = u < 0.5;
        const f = there ? u * 2 : 2 - u * 2;
        pos.copy(A).lerp(B, f).addScaledVector(side, there ? 1 : -1);
        pos.y += sag(f);
        cabins.setMatrixAt(k, m.compose(pos, q, one));
      }
      cabins.instanceMatrix.needsUpdate = true;
    });
  }

  // ======================= камнепад в каньоне =======================
  if (track.regions.canyon) {
    const [c0, c1] = track.regions.canyon;
    const geo = new THREE.IcosahedronGeometry(1, 0);
    jitter(geo, 0.2, 21);
    shade(geo, 0x6a645a, 0x9c968a, 0.1, 2);
    geo.computeVertexNormals();
    const rocks = [];
    for (let k = 0; k < 6; k++) {
      const { p, r0 } = frameAt(idx(c0 + (c1 - c0) * (0.15 + 0.14 * k)));
      const side = k % 2 ? 1 : -1;
      const a = p.clone().addScaledVector(r0, side * (11 + rand() * 3));
      const b = p.clone().addScaledVector(r0, side * (6.8 + rand() * 1.2));
      a.y = groundHeight(a.x, a.z) + 10 + rand() * 4;
      b.y = groundHeight(b.x, b.z) + 0.7;
      rocks.push({ a, b, r: 0.7 + rand() * 0.5, delay: k * 0.22, spin: 5 + rand() * 6 });
    }
    const mesh = new THREE.InstancedMesh(geo, stone, rocks.length);
    mesh.frustumCulled = false;
    group.add(mesh);
    let clock = -1;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const axis = new THREE.Vector3(1, 0.3, 0.5).normalize();
    const layout = () => {
      rocks.forEach((r, k) => {
        const f = clock < 0 ? 0 : THREE.MathUtils.clamp((clock - r.delay) / 1.5, 0, 1);
        pos.copy(r.a).lerp(r.b, f);
        pos.y = r.a.y + (r.b.y - r.a.y) * f * f + Math.abs(Math.sin(f * Math.PI * 3)) * (1 - f) * 2.6; // падение с отскоками
        q.setFromAxisAngle(axis, f * r.spin);
        mesh.setMatrixAt(k, m.compose(pos, q, new THREE.Vector3(r.r, r.r * 0.8, r.r)));
      });
      mesh.instanceMatrix.needsUpdate = true;
    };
    layout();
    triggers.rockfall = () => {
      if (clock < 0) clock = 0;
    };
    resets.push(() => {
      clock = -1;
      layout();
    });
    animated.push((dt) => {
      if (clock < 0 || clock > 4) return;
      clock += dt;
      layout();
    });
  }

  // ======================= вспугнутая стая =======================
  if (track.regions.trim) {
    const { p, r0 } = frameAt(idx(track.regions.trim[0] + 6));
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, -0.22, -0.75, 0.28, 0.12, 0, 0, 0.2, 0, 0, -0.22, 0, 0, 0.2, 0.75, 0.28, 0.12], 3),
    );
    const birds = [];
    for (let k = 0; k < 12; k++) {
      const side = k % 2 ? 1 : -1;
      const b = p.clone().addScaledVector(r0, side * (7 + rand() * 5));
      b.x += (rand() - 0.5) * 8;
      b.z += (rand() - 0.5) * 3;
      b.y = groundHeight(b.x, b.z) + 0.15;
      birds.push({ b, dir: new THREE.Vector3(r0.x * side + (rand() - 0.5), 0, r0.z * side + (rand() - 0.5)).normalize(), ph: rand() * 6, sp: 7 + rand() * 4 });
    }
    const mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0x20242b, side: THREE.DoubleSide }), birds.length);
    mesh.frustumCulled = false;
    group.add(mesh);
    let clock = -1;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const layout = (time) => {
      birds.forEach((bird, k) => {
        const t = Math.max(0, clock - k * 0.05);
        pos.copy(bird.b).addScaledVector(bird.dir, t * bird.sp);
        pos.y += (1 - Math.exp(-t * 0.8)) * 16;
        q.setFromAxisAngle(UP, Math.atan2(-bird.dir.x, -bird.dir.z));
        // на земле крылья сложены, в полёте — машут
        sc.set(1.2, clock < 0 ? 0.25 : Math.sin(time * 14 + bird.ph) * 1.2, 1.2);
        mesh.setMatrixAt(k, m.compose(pos, q, sc));
      });
      mesh.instanceMatrix.needsUpdate = true;
    };
    layout(0);
    triggers.birds = () => {
      if (clock < 0) clock = 0;
    };
    resets.push(() => {
      clock = -1;
      layout(0);
    });
    animated.push((dt, time) => {
      if (clock < 0 || clock > 9) return;
      clock += dt;
      layout(time);
    });
  }

  // ======================= дымка над озером =======================
  const soft = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g2 = c.getContext('2d');
    const grad = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgb(255,255,255)');
    grad.addColorStop(0.5, 'rgb(150,150,150)');
    grad.addColorStop(1, 'rgb(0,0,0)');
    g2.fillStyle = '#000';
    g2.fillRect(0, 0, 64, 64);
    g2.fillStyle = grad;
    g2.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const mistMat = new THREE.MeshBasicMaterial({ color: 0xffffff, alphaMap: soft, transparent: true, opacity: 0, depthWrite: false });
  {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mist = new THREE.InstancedMesh(geo, mistMat, 7);
    const m = new THREE.Matrix4();
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      m.makeScale(58 + rand() * 30, 1, 40 + rand() * 20).setPosition(
        LAKE.x + Math.cos(a) * LAKE.rx * 0.55 * (k ? 1 : 0),
        WATER_Y + 0.9 + k * 0.45,
        LAKE.z + Math.sin(a) * LAKE.rz * 0.6 * (k ? 1 : 0),
      );
      mist.setMatrixAt(k, m);
    }
    mist.instanceMatrix.needsUpdate = true;
    mist.frustumCulled = false;
    mist.renderOrder = 5;
    group.add(mist);
    animated.push((dt, t) => {
      mist.position.x = Math.sin(t * 0.03) * 6;
      mist.position.z = Math.cos(t * 0.023) * 4;
    });
  }

  // ======================= лучи света =======================
  const shaftTex = (() => {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 64;
    const g2 = c.getContext('2d');
    const grad = g2.createLinearGradient(0, 0, 32, 0);
    grad.addColorStop(0, 'rgb(0,0,0)');
    grad.addColorStop(0.5, 'rgb(255,255,255)');
    grad.addColorStop(1, 'rgb(0,0,0)');
    g2.fillStyle = grad;
    g2.fillRect(0, 0, 32, 64);
    return new THREE.CanvasTexture(c);
  })();
  const shaftMat = new THREE.MeshBasicMaterial({
    color: 0xfff2c8, alphaMap: shaftTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  {
    const sun = new THREE.Vector3(0.45, 0.8, 0.35).normalize();
    const P = [];
    const U = [];
    const I = [];
    const add = (base, width, length, across) => {
      const top = base.clone().addScaledVector(sun, length);
      const w = across.clone().addScaledVector(sun, -across.dot(sun)).normalize().multiplyScalar(width / 2);
      const n = P.length / 3;
      for (const [pt, v] of [[base, 0], [top, 1]]) {
        P.push(pt.x - w.x, pt.y - w.y, pt.z - w.z, pt.x + w.x, pt.y + w.y, pt.z + w.z);
        U.push(0, v, 1, v);
      }
      I.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
    };
    // вдоль трассы — там, где она идёт низко среди деревьев
    for (let s = 40; s < track.length; s += 55 + rand() * 40) {
      const i = idx(s);
      const { p, t, r0 } = frameAt(i);
      if (track.up[i].y < 0.85 || track.inRegion('tunnel', s)) continue;
      const g = groundHeight(p.x, p.z);
      if (p.y - g > 14 || g < WATER_Y + 0.3) continue;
      for (let k = 0; k < 3; k++) {
        const side = rand() < 0.5 ? -1 : 1;
        const b = p.clone().addScaledVector(r0, side * (6 + rand() * 10)).addScaledVector(t, (rand() - 0.5) * 20);
        b.y = groundHeight(b.x, b.z) - 0.5;
        add(b, 2.5 + rand() * 3, 15 + rand() * 9, t);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    geo.setIndex(I);
    const shafts = new THREE.Mesh(geo, shaftMat);
    shafts.renderOrder = 6;
    group.add(shafts);
  }

  env.onChange((p) => {
    mistMat.opacity = (p.mist || 0) * 0.55;
    mistMat.color.set(p.night >= 1 ? 0x8fa2c8 : 0xffffff);
    shaftMat.opacity = (p.shafts || 0) * (p.night > 0 ? 0.2 : 0.11);
    shaftMat.color.set(p.night > 0 ? 0xffb070 : 0xfff2c8);
  });

  return {
    group,
    curtain,
    trigger(name) {
      if (triggers[name]) triggers[name]();
    },
    reset() {
      for (const fn of resets) fn();
    },
    update(dt, time) {
      for (const fn of animated) fn(dt, time);
    },
  };
}
