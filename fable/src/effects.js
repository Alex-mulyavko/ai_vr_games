// Эффекты: частицы (искры, брызги, пыль, листья, туман, салют), линии
// скорости, виньетка, капли на «стекле», дождь, тряска.

import * as THREE from 'three';
import { WATER_Y, groundHeight } from './terrain.js';

const MAX_PARTICLES = 900;

function createParticles() {
  const pos = new Float32Array(MAX_PARTICLES * 3);
  const col = new Float32Array(MAX_PARTICLES * 4);
  const size = new Float32Array(MAX_PARTICLES);
  const vel = new Float32Array(MAX_PARTICLES * 3);
  const life = new Float32Array(MAX_PARTICLES);
  const maxLife = new Float32Array(MAX_PARTICLES);
  const grav = new Float32Array(MAX_PARTICLES);
  const drag = new Float32Array(MAX_PARTICLES);
  const baseSize = new Float32Array(MAX_PARTICLES);
  const growth = new Float32Array(MAX_PARTICLES);
  const alpha = new Float32Array(MAX_PARTICLES);
  let cursor = 0;

  const geo = new THREE.BufferGeometry();
  const aPos = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const aCol = new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage);
  const aSize = new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', aPos);
  geo.setAttribute('pcolor', aCol);
  geo.setAttribute('size', aSize);
  const uniforms = { halfHeight: { value: 500 } };
  const points = new THREE.Points(
    geo,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float size;
        attribute vec4 pcolor;
        uniform float halfHeight;
        varying vec4 vColor;
        void main() {
          vColor = pcolor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * projectionMatrix[1][1] * halfHeight / max(-mv.z, 0.1);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vColor;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = (1.0 - smoothstep(0.12, 0.5, d)) * vColor.a;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor.rgb, a);
          #include <colorspace_fragment>
        }`,
    }),
  );
  points.frustumCulled = false;

  return {
    points,
    uniforms,
    /** o: { life, size, grow, gravity, drag, alpha, r, g, b } */
    emit(x, y, z, vx, vy, vz, o) {
      const i = cursor;
      cursor = (cursor + 1) % MAX_PARTICLES;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      vel[i * 3] = vx;
      vel[i * 3 + 1] = vy;
      vel[i * 3 + 2] = vz;
      life[i] = maxLife[i] = o.life;
      baseSize[i] = o.size;
      growth[i] = o.grow || 0;
      grav[i] = o.gravity === undefined ? 9.81 : o.gravity;
      drag[i] = o.drag || 0;
      alpha[i] = o.alpha === undefined ? 1 : o.alpha;
      col[i * 4] = o.r;
      col[i * 4 + 1] = o.g;
      col[i * 4 + 2] = o.b;
    },
    update(dt) {
      for (let i = 0; i < MAX_PARTICLES; i++) {
        if (life[i] <= 0) {
          size[i] = 0;
          continue;
        }
        life[i] -= dt;
        const k = Math.max(0, 1 - drag[i] * dt);
        vel[i * 3] *= k;
        vel[i * 3 + 1] = vel[i * 3 + 1] * k - grav[i] * dt;
        vel[i * 3 + 2] *= k;
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        const f = Math.max(life[i], 0) / maxLife[i];
        size[i] = baseSize[i] + growth[i] * (1 - f);
        col[i * 4 + 3] = alpha[i] * Math.min(1, f * 2.2);
      }
      aPos.needsUpdate = true;
      aCol.needsUpdate = true;
      aSize.needsUpdate = true;
    },
  };
}

/** Светлые штрихи, летящие мимо пассажира на большой скорости. */
function createSpeedLines() {
  const COUNT = 46;
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, COUNT);
  mesh.frustumCulled = false;
  mesh.visible = false;
  const lines = [];
  for (let i = 0; i < COUNT; i++) {
    lines.push({
      a: -0.5 + Math.random() * (Math.PI + 1.0), // сверху и по бокам, не под полом
      r: 1.7 + Math.random() * 3.6,
      z: -30 + Math.random() * 40,
      k: 0.7 + Math.random() * 0.6,
    });
  }
  const m = new THREE.Matrix4();
  const X = new THREE.Vector3();
  const Y = new THREE.Vector3();
  const Z = new THREE.Vector3();
  return {
    mesh,
    update(dt, v) {
      const strength = THREE.MathUtils.clamp((v - 15) / 13, 0, 1);
      mat.opacity = strength * 0.32;
      mesh.visible = strength > 0.01;
      if (!mesh.visible) return;
      const len = 0.6 + v * 0.11;
      for (let i = 0; i < COUNT; i++) {
        const l = lines[i];
        l.z += v * dt * 1.15 * l.k;
        if (l.z > 9) {
          l.z = -30 - Math.random() * 6;
          l.a = -0.5 + Math.random() * (Math.PI + 1.0);
          l.r = 1.7 + Math.random() * 3.6;
        }
        const ca = Math.cos(l.a);
        const sa = Math.sin(l.a);
        X.set(-sa * 0.014, ca * 0.014, 0); // ширина — поперёк радиуса
        Y.set(0, 0, len); // длина — вдоль движения
        Z.set(ca, sa, 0);
        m.makeBasis(X, Y, Z).setPosition(ca * l.r, 1.3 + sa * l.r, l.z);
        mesh.setMatrixAt(i, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Затемнение периферии на резких манёврах: меньше видимого потока — меньше укачивает. */
function createVignette() {
  const RINGS = 10;
  const SEG = 28;
  const R = 0.35;
  const P = [];
  const A = [];
  const I = [];
  for (let r = 0; r <= RINGS; r++) {
    const phi = 0.2 + (r / RINGS) * 1.9;
    for (let s = 0; s < SEG; s++) {
      const th = (s / SEG) * Math.PI * 2;
      P.push(R * Math.sin(phi) * Math.cos(th), R * Math.sin(phi) * Math.sin(th), -R * Math.cos(phi));
      A.push(phi);
    }
  }
  for (let r = 0; r < RINGS; r++) {
    for (let s = 0; s < SEG; s++) {
      const a = r * SEG + s;
      const b = r * SEG + ((s + 1) % SEG);
      I.push(a, b, a + SEG, b, b + SEG, a + SEG);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('ang', new THREE.Float32BufferAttribute(A, 1));
  geo.setIndex(I);
  const uniforms = { inner: { value: 1.2 }, strength: { value: 0 } };
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute float ang;
        varying float vAng;
        void main() {
          vAng = ang;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float inner;
        uniform float strength;
        varying float vAng;
        void main() {
          gl_FragColor = vec4(0.0, 0.0, 0.0, smoothstep(inner, inner + 0.38, vAng) * strength);
        }`,
    }),
  );
  mesh.renderOrder = 999;
  mesh.frustumCulled = false;
  mesh.visible = false;
  let level = 0;
  return {
    mesh,
    update(dt, turnRate, enabled) {
      // turnRate — угловая скорость вагонетки, рад/с
      const target = enabled ? THREE.MathUtils.clamp((turnRate - 0.55) / 1.3, 0, 1) : 0;
      level += (target - level) * Math.min(1, dt / (target > level ? 0.18 : 0.7));
      mesh.visible = level > 0.01;
      uniforms.strength.value = Math.min(1, level * 2.5) * 0.96;
      uniforms.inner.value = 1.15 - 0.6 * level;
    },
  };
}

/** Капли на «стекле» перед глазами: появляются после воды и стекают вниз. */
function createDroplets() {
  const COUNT = 18;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.05)');
  grad.addColorStop(0.7, 'rgba(210,230,255,0.22)');
  grad.addColorStop(0.92, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const hl = g.createRadialGradient(22, 22, 0, 22, 22, 9);
  hl.addColorStop(0, 'rgba(255,255,255,0.9)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hl;
  g.fillRect(8, 8, 28, 28);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }),
    COUNT,
  );
  mesh.renderOrder = 998;
  mesh.frustumCulled = false;
  mesh.visible = false;
  const drops = [];
  for (let i = 0; i < COUNT; i++) drops.push({ x: 0, y: 0, size: 0, life: 0, max: 1, fall: 0 });
  const m = new THREE.Matrix4();
  return {
    mesh,
    /** amount 0..1 — сколько капель добавить. */
    splash(amount) {
      for (const d of drops) {
        if (Math.random() > amount) continue;
        d.x = (Math.random() - 0.5) * 0.46;
        d.y = (Math.random() - 0.35) * 0.3;
        d.size = 0.012 + Math.random() * 0.03;
        d.max = d.life = 1.6 + Math.random() * 2.2;
        d.fall = 0.01 + Math.random() * 0.05;
      }
    },
    update(dt) {
      let alive = false;
      drops.forEach((d, i) => {
        if (d.life > 0) {
          d.life -= dt;
          d.y -= d.fall * dt;
          alive = true;
        }
        const k = d.life > 0 ? Math.min(1, (d.life / d.max) * 2.5) : 0;
        m.makeScale(d.size * k, d.size * k * 1.15, 1).setPosition(d.x, d.y, -0.3);
        mesh.setMatrixAt(i, m);
      });
      mesh.visible = alive;
      if (alive) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Дождь: штрихи в объёме вокруг пассажира, наклон учитывает скорость поезда. */
function createRain() {
  const COUNT = 340;
  const BOX = [26, 15, 26];
  const pos = new Float32Array(COUNT * 6);
  const off = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT * 3; i++) off[i] = Math.random();
  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attr);
  const lines = new THREE.LineSegments(
    geo,
    new THREE.LineBasicMaterial({ color: 0xc4d6ea, transparent: true, opacity: 0.4, depthWrite: false, fog: false }),
  );
  lines.frustumCulled = false;
  lines.visible = false;
  let fall = 0;
  return {
    lines,
    update(dt, strength, center, velocity) {
      lines.visible = strength > 0;
      if (!lines.visible) return;
      lines.material.opacity = Math.min(0.55, 0.3 * strength);
      fall = (fall + (dt * 17) / BOX[1]) % 1;
      // штрих вытянут вдоль скорости капли относительно пассажира
      const sx = -velocity.x * 0.035;
      const sy = -0.6 - velocity.y * 0.035;
      const sz = -velocity.z * 0.035;
      for (let i = 0; i < COUNT; i++) {
        const x = center.x + (((off[i * 3] + 100 - (center.x / BOX[0]) % 1) % 1) - 0.5) * BOX[0];
        const y = center.y + (((off[i * 3 + 1] + 1 - fall) % 1) - 0.4) * BOX[1];
        const z = center.z + (((off[i * 3 + 2] + 100 - (center.z / BOX[2]) % 1) % 1) - 0.5) * BOX[2];
        pos[i * 6] = x;
        pos[i * 6 + 1] = y;
        pos[i * 6 + 2] = z;
        pos[i * 6 + 3] = x + sx;
        pos[i * 6 + 4] = y + sy;
        pos[i * 6 + 5] = z + sz;
      }
      attr.needsUpdate = true;
    },
  };
}

const FIREWORK_COLORS = [[1, 0.35, 0.3], [1, 0.85, 0.3], [0.4, 0.8, 1], [0.6, 1, 0.5], [1, 0.5, 0.9], [1, 1, 1]];

export function createEffects(scene, track, cart, camera, scenery) {
  const particles = createParticles();
  scene.add(particles.points);
  const speedLines = createSpeedLines();
  cart.group.add(speedLines.mesh);
  const vignette = createVignette();
  camera.add(vignette.mesh);
  const droplets = createDroplets();
  camera.add(droplets.mesh);
  const rain = createRain();
  scene.add(rain.lines);

  const prevTan = new THREE.Vector3(1, 0, 0);
  const prevUp = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const vel = new THREE.Vector3();
  const size = new THREE.Vector2();
  let mistAcc = 0;
  let fireworks = 0; // сколько секунд ещё идёт салют
  let fireworkTimer = 0;
  let wasBrake = false;
  let lastS = 0;
  let wakeTimer = 0;
  const wake = []; // { x, z, age } — следы на воде
  const events = { pops: 0 }; // счётчики для звука
  const R = Math.random;

  return {
    vignette,
    events,
    wake,
    update(dt, ride, frame, renderer, settings, env) {
      // размер точек зависит от высоты кадра (в шлеме — высота одного глаза)
      if (renderer.xr.isPresenting) {
        const cams = renderer.xr.getCamera().cameras;
        if (cams.length) particles.uniforms.halfHeight.value = cams[0].viewport.w / 2;
      } else {
        particles.uniforms.halfHeight.value = renderer.getDrawingBufferSize(size).y / 2;
      }

      const v = ride.v;
      const running = ride.state === 'running';
      const { pos, tan, up, right } = frame;
      const inTunnel = running && track.inRegion('tunnel', ride.s);
      const inSkim = running && track.inRegion('skim', ride.s) && pos.y < WATER_Y + 3.2;

      // искры из-под колёс на тормозах
      if (ride.braking) {
        for (let k = 0; k < 5; k++) {
          const side = R() < 0.5 ? -1 : 1;
          p.copy(pos).addScaledVector(right, side * 0.55).addScaledVector(tan, (R() - 0.5) * 2);
          particles.emit(p.x, p.y, p.z,
            tan.x * v * 0.5 + (R() - 0.5) * 3 + right.x * side * 2,
            1 + R() * 3,
            tan.z * v * 0.5 + (R() - 0.5) * 3 + right.z * side * 2,
            { life: 0.25 + R() * 0.3, size: 0.07 + R() * 0.05, r: 1, g: 0.55 + R() * 0.35, b: 0.15 });
        }
      }
      // голубые искры на ускорителе и при запуске
      if (ride.boosting) {
        for (let k = 0; k < 4; k++) {
          const side = R() < 0.5 ? -1 : 1;
          p.copy(pos).addScaledVector(right, side * 0.4).addScaledVector(tan, (R() - 0.5) * 2.4).addScaledVector(up, -0.1);
          particles.emit(p.x, p.y, p.z,
            tan.x * v * 0.3 + (R() - 0.5) * 4, R() * 2.5, tan.z * v * 0.3 + (R() - 0.5) * 4,
            { life: 0.3 + R() * 0.25, size: 0.09, gravity: 3, r: 0.45, g: 0.75, b: 1 });
        }
      }
      // брызги и следы при проходе над водой
      if (inSkim) {
        for (let k = 0; k < 7; k++) {
          const side = R() < 0.5 ? -1 : 1;
          p.copy(pos).addScaledVector(right, side * (0.9 + R() * 0.5)).addScaledVector(tan, -1 - R() * 2.5);
          const out = 2.5 + R() * 4.5;
          particles.emit(p.x, WATER_Y + 0.1, p.z,
            tan.x * v * 0.45 + right.x * side * out, 3.5 + R() * 5, tan.z * v * 0.45 + right.z * side * out,
            { life: 0.7 + R() * 0.6, size: 0.3 + R() * 0.3, grow: 0.5, drag: 0.6, alpha: 0.8, r: 0.9, g: 0.96, b: 1 });
        }
        wakeTimer -= dt;
        if (wakeTimer <= 0) {
          wakeTimer = 0.14;
          wake.push({ x: pos.x - tan.x * 2, z: pos.z - tan.z * 2, age: 0 });
          if (wake.length > 6) wake.shift();
          droplets.splash(0.12);
        }
      }
      for (const w of wake) w.age += dt;
      while (wake.length && wake[0].age > 5) wake.shift();

      // водяная пыль у подножия водопада
      mistAcc += dt * 26;
      while (mistAcc > 1) {
        mistAcc -= 1;
        const f = scenery.fall;
        particles.emit(f.x + (R() - 0.5) * 4.5, WATER_Y + 0.2, f.z + 1 + R() * 1.5,
          (R() - 0.5) * 1.5, 1 + R() * 1.6, 0.4 + R() * 1.4,
          { life: 1.4 + R() * 0.9, size: 0.8, grow: 2.2, gravity: 0.5, drag: 0.5, alpha: 0.35, r: 1, g: 1, b: 1 });
      }

      // тоннель: клубы тумана впереди; на выезде — водяная завеса и капли на «стекле»
      if (inTunnel) {
        for (let k = 0; k < 2; k++) {
          p.copy(pos).addScaledVector(tan, 9 + R() * 20).addScaledVector(right, (R() - 0.5) * 4).addScaledVector(up, 0.4 + R() * 2.4);
          particles.emit(p.x, p.y, p.z, (R() - 0.5), 0.2, (R() - 0.5),
            { life: 0.6 + R() * 0.5, size: 1.2, grow: 1.6, gravity: 0, alpha: 0.16, r: 0.75, g: 0.78, b: 0.85 });
        }
      }
      const exit = scenery.curtain;
      if (running && exit && lastS < exit.s && ride.s >= exit.s && ride.s - lastS < 5) {
        droplets.splash(1);
        for (let k = 0; k < 40; k++) {
          p.copy(pos).addScaledVector(right, (R() - 0.5) * 3).addScaledVector(up, R() * 2.5);
          particles.emit(p.x, p.y, p.z, tan.x * v * 0.6 + (R() - 0.5) * 4, R() * 3, tan.z * v * 0.6 + (R() - 0.5) * 4,
            { life: 0.5 + R() * 0.5, size: 0.25, grow: 0.4, drag: 1, alpha: 0.7, r: 0.9, g: 0.96, b: 1 });
        }
      }
      lastS = ride.s;

      // пыль в каньоне и листья из-под поезда у земли
      if (running && v > 12 && !inTunnel && !inSkim) {
        const ground = groundHeight(pos.x, pos.z);
        const height = pos.y - ground;
        if (height < 7 && ground > WATER_Y + 0.3) {
          const canyon = track.inRegion('canyon', ride.s);
          const n = canyon ? 3 : R() < 0.5 ? 1 : 0;
          for (let k = 0; k < n; k++) {
            const side = R() < 0.5 ? -1 : 1;
            p.copy(pos).addScaledVector(right, side * (1 + R() * 2)).addScaledVector(tan, -1 - R() * 2);
            if (canyon) {
              particles.emit(p.x, ground + 0.3, p.z, tan.x * v * 0.2 + right.x * side * 2, 0.6 + R(), tan.z * v * 0.2 + right.z * side * 2,
                { life: 0.9 + R() * 0.6, size: 0.6, grow: 1.6, gravity: 0.2, drag: 1.2, alpha: 0.28, r: 0.78, g: 0.68, b: 0.52 });
            } else {
              const yellow = R() < 0.3;
              particles.emit(p.x, ground + 0.2 + R() * 0.5, p.z, tan.x * v * 0.35 + right.x * side * (1 + R() * 3), 1.5 + R() * 3, tan.z * v * 0.35 + right.z * side * (1 + R() * 3),
                { life: 1 + R() * 0.8, size: 0.13, gravity: 3.5, drag: 1.4, r: yellow ? 0.9 : 0.35, g: yellow ? 0.75 : 0.62, b: 0.2 });
            }
          }
        }
      }

      // салют над станцией при возвращении
      const braking = ride.zone === 'brake';
      if (braking && !wasBrake) fireworks = 7;
      wasBrake = braking;
      if (fireworks > 0) {
        fireworks -= dt;
        fireworkTimer -= dt;
        if (fireworkTimer <= 0) {
          fireworkTimer = 0.35 + R() * 0.4;
          events.pops++;
          const cx = (R() - 0.5) * 50;
          const cy = 20 + R() * 12;
          const cz = (R() < 0.5 ? -1 : 1) * (10 + R() * 14);
          const col = FIREWORK_COLORS[Math.floor(R() * FIREWORK_COLORS.length)];
          for (let k = 0; k < 46; k++) {
            const a = R() * Math.PI * 2;
            const b = Math.acos(2 * R() - 1);
            const sp = 6 + R() * 4;
            particles.emit(cx, cy, cz, Math.sin(b) * Math.cos(a) * sp, Math.cos(b) * sp, Math.sin(b) * Math.sin(a) * sp,
              { life: 1 + R() * 0.6, size: 0.28, gravity: 2.5, drag: 1.1, r: col[0], g: col[1], b: col[2] });
          }
        }
      }
      particles.update(dt);

      speedLines.update(dt, v);
      droplets.update(dt);
      vel.copy(tan).multiplyScalar(v);
      const rainK = env ? env.preset.rain || 0 : 0;
      rain.update(dt, inTunnel ? 0 : rainK, pos, vel);
      if (rainK > 0 && running && !inTunnel && R() < dt * 2.5 * rainK) droplets.splash(0.1);

      // тряска на тормозах, запуске и ускорителе
      const rough = settings.shake && (ride.braking || ride.boosting) ? 0.004 : 0;
      cart.setShake((R() - 0.5) * 2 * rough, (R() - 0.5) * 2 * rough);

      // угловая скорость вагонетки: тангаж/рысканье + крен
      const rate = dt > 0 ? (prevTan.angleTo(tan) + prevUp.angleTo(up) * 0.8) / dt : 0;
      prevTan.copy(tan);
      prevUp.copy(up);
      vignette.update(dt, running ? rate : 0, settings.vignette);
    },
  };
}
