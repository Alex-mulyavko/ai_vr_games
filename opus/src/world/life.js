import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from './noise.js';
import { colorize } from './colorize.js';
import { RAIL_DROP } from '../track/track.js';

const shared = { uTime: { value: 0 } };

/** Make a material animate in the vertex shader; `code` runs after begin_vertex. */
function animate(material, key, code) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${code}`);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

function haloTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,220,160,1)');
  grad.addColorStop(0.25, 'rgba(255,190,110,0.45)');
  grad.addColorStop(1, 'rgba(255,170,80,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Camera-facing additive glow sprites, one draw call. */
function buildHalos(points, size) {
  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uMap: { value: haloTexture() }, uStrength: { value: 0.3 }, uSize: { value: size } },
    vertexShader: /* glsl */`
      uniform float uSize;
      varying vec2 vUv;
      void main() {
        vec4 mvC = viewMatrix * modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        gl_Position = projectionMatrix * (mvC + vec4(position.xy * uSize, 0.0, 0.0));
        vUv = uv;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uMap;
      uniform float uStrength;
      varying vec2 vUv;
      void main() { gl_FragColor = texture2D(uMap, vUv) * uStrength; }`,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, points.length);
  const m = new THREE.Matrix4();
  points.forEach((p, i) => mesh.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)));
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Ambient life: bird flocks, station flags, lamps with glow, a Ferris wheel in the distance,
 * butterflies by the lake and brake dust behind the train.
 */
export class WorldLife {
  constructor(scene, { terrain, index, station, track }) {
    this.group = new THREE.Group();
    this.group.name = 'life';
    scene.add(this.group);
    this.rnd = mulberry32(555);
    this.track = track;
    this._lamps(terrain, station);
    this._flags(station);
    this._birds(terrain);
    this._wheel(terrain, index);
    if (terrain.lake) this._butterflies(terrain);
    this._dust(scene);
  }

  // ---------------------------------------------------------------- lamps
  _lamps(terrain, station) {
    const spots = [];
    const { z0, z1, deck } = station.info;
    for (let z = z0 + 2; z < z1; z += 6) spots.push({ x: -6.4, y: deck, z });
    if (terrain.lake) {
      const { x, z, r } = terrain.lake;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        const px = x + Math.cos(a) * r * 1.55, pz = z + Math.sin(a) * r * 1.55;
        spots.push({ x: px, y: terrain.heightAt(px, pz), z: pz });
      }
    }
    const parts = [];
    for (const s of spots) {
      parts.push(colorize(new THREE.CylinderGeometry(0.07, 0.1, 3.6, 6).translate(s.x, s.y + 1.8, s.z), 0x2d3238));
      parts.push(colorize(new THREE.CylinderGeometry(0.22, 0.12, 0.18, 6).translate(s.x, s.y + 3.75, s.z), 0x2d3238));
    }
    const poles = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
    poles.castShadow = true;
    this.group.add(poles);
    this.bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
    const bulbs = mergeGeometries(spots.map((s) => new THREE.SphereGeometry(0.16, 10, 8).translate(s.x, s.y + 3.55, s.z)));
    this.group.add(new THREE.Mesh(bulbs, this.bulbMat));
    this.lampHalos = buildHalos(spots.map((s) => ({ x: s.x, y: s.y + 3.55, z: s.z })), 2.2);
    this.group.add(this.lampHalos);
  }

  // ---------------------------------------------------------------- flags
  _flags(station) {
    const { roofY, z0, z1 } = station.info;
    const colors = [0xd23a26, 0xffc21a, 0x1f8fff, 0xffffff, 0x2fbf71];
    const poleParts = [];
    const flagParts = [];
    let i = 0;
    for (let z = z0 - 0.5; z <= z1 + 0.6; z += (z1 - z0 + 1) / 4, i++) {
      const x = -6.4;
      poleParts.push(colorize(new THREE.CylinderGeometry(0.04, 0.05, 4.5, 6).translate(x, roofY + 2.4, z), 0xdddddd));
      const flag = new THREE.PlaneGeometry(1.7, 1.0, 14, 4).toNonIndexed();
      flag.translate(0.85, 0, 0); // hinge on the pole at local x = 0
      const fp = flag.getAttribute('position');
      const along = new Float32Array(fp.count);
      for (let k = 0; k < fp.count; k++) along[k] = fp.getX(k) / 1.7;
      flag.rotateY(0.6 + (i % 2) * 0.25);
      flag.translate(x, roofY + 4.0, z);
      const colored = colorize(flag, colors[i % colors.length]);
      colored.setAttribute('aAlong', new THREE.BufferAttribute(along, 1)); // colorize keeps vertex order
      flagParts.push(colored);
    }
    const poles = new THREE.Mesh(mergeGeometries(poleParts), new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.group.add(poles);
    // wave amplitude grows from the pole (aAlong = 0) to the free end (1)
    const mat = animate(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'flag', `
      float k = aAlong * aAlong;
      transformed.y += sin(aAlong * 5.0 - uTime * 7.0 + position.z) * 0.07 * k;
      transformed.x += sin(aAlong * 4.0 - uTime * 6.0 + position.z * 0.5) * 0.16 * k;
      transformed.z += cos(aAlong * 4.0 - uTime * 6.0 + position.z * 0.5) * 0.16 * k;`);
    mat.onBeforeCompile = ((orig) => (shader) => {
      orig(shader);
      shader.vertexShader = shader.vertexShader.replace('uniform float uTime;', 'uniform float uTime;\nattribute float aAlong;');
    })(mat.onBeforeCompile);
    const flags = new THREE.Mesh(mergeGeometries(flagParts), mat);
    flags.castShadow = true;
    this.group.add(flags);
  }

  // ---------------------------------------------------------------- birds
  _birds(terrain) {
    const rnd = this.rnd;
    const body = new THREE.ConeGeometry(0.08, 0.45, 5).rotateX(Math.PI / 2);
    const wings = new THREE.BufferGeometry();
    wings.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, -0.1, -0.55, 0.02, 0.05, 0, 0, 0.12,
      0, 0, -0.1, 0, 0, 0.12, 0.55, 0.02, 0.05,
    ], 3));
    wings.computeVertexNormals();
    const geo = mergeGeometries([body, wings].map((g) => {
      g = g.index ? g.toNonIndexed() : g;
      if (g.getAttribute('uv')) g.deleteAttribute('uv');
      return g;
    }));
    const mat = animate(new THREE.MeshLambertMaterial({ color: 0x2a2a2e, side: THREE.DoubleSide }), 'bird', `
      float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
      transformed.y += sin(uTime * 9.0 + ph) * abs(position.x) * 0.9;`);
    this.flocks = [];
    const total = 3 * 11;
    this.birds = new THREE.InstancedMesh(geo, mat, total);
    this.birds.frustumCulled = false;
    for (let f = 0; f < 3; f++) {
      const a = rnd() * Math.PI * 2, rr = 60 + rnd() * terrain.parkRadius * 0.6;
      this.flocks.push({
        cx: terrain.cx + Math.cos(a) * rr, cz: terrain.cz + Math.sin(a) * rr,
        y: 55 + rnd() * 50, radius: 70 + rnd() * 80, speed: (0.08 + rnd() * 0.05) * (rnd() < 0.5 ? 1 : -1),
        phase: rnd() * 10,
        members: Array.from({ length: 11 }, () => ({ dx: (rnd() - 0.5) * 16, dy: (rnd() - 0.5) * 5, dz: (rnd() - 0.5) * 16, ph: rnd() * 6 })),
      });
    }
    this.group.add(this.birds);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(1.4, 1.4, 1.4);
  }

  // ---------------------------------------------------------------- Ferris wheel
  _wheel(terrain, index) {
    const rnd = this.rnd;
    let best = null;
    for (let k = 0; k < 400; k++) {
      const a = rnd() * Math.PI * 2, rr = terrain.parkRadius * (0.6 + rnd() * 0.35);
      const x = terrain.cx + Math.cos(a) * rr, z = terrain.cz + Math.sin(a) * rr;
      if (index.distance(x, z, 70) < 70) continue;
      if (terrain.blocked(x, z, 20)) continue;
      const y = terrain.heightAt(x, z);
      if (Math.abs(y) > 4) continue;
      best = { x, y, z };
      break;
    }
    if (!best) return;
    const R = 20, hubY = R + 4;
    const root = new THREE.Group();
    root.position.set(best.x, best.y, best.z);
    root.lookAt(terrain.cx, best.y, terrain.cz); // wheel faces the park
    this.group.add(root);

    // A-frame legs + hub
    const steel = 0xeeeeee;
    const legs = [];
    for (const side of [-1.6, 1.6]) {
      for (const lean of [-1, 1]) {
        const top = new THREE.Vector3(0, hubY, side), foot = new THREE.Vector3(lean * 9, 0, side * 1.8);
        const len = top.distanceTo(foot);
        const g = new THREE.CylinderGeometry(0.25, 0.35, len, 8);
        g.translate(0, len / 2, 0);
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(foot).normalize()));
        g.translate(foot.x, foot.y, foot.z);
        legs.push(colorize(g, steel));
      }
    }
    legs.push(colorize(new THREE.CylinderGeometry(0.6, 0.6, 3.6, 12).rotateX(Math.PI / 2).translate(0, hubY, 0), 0xb0b4ba));
    const frame = new THREE.Mesh(mergeGeometries(legs), new THREE.MeshLambertMaterial({ vertexColors: true }));
    frame.castShadow = true;
    root.add(frame);

    // rotating wheel
    const wheel = new THREE.Group();
    wheel.position.set(0, hubY, 0);
    root.add(wheel);
    const wheelParts = [];
    for (const side of [-1.5, 1.5]) {
      wheelParts.push(colorize(new THREE.TorusGeometry(R, 0.22, 6, 64).translate(0, 0, side), steel));
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const g = new THREE.CylinderGeometry(0.08, 0.08, R, 4);
        g.translate(0, R / 2, 0);
        g.rotateZ(a);
        g.translate(0, 0, side);
        wheelParts.push(colorize(g, steel));
      }
    }
    wheel.add(new THREE.Mesh(mergeGeometries(wheelParts), new THREE.MeshLambertMaterial({ vertexColors: true })));
    // rim lights
    const lightPts = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      lightPts.push(new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 1.75));
    }
    this.rimLightMat = new THREE.MeshBasicMaterial({ color: 0xfff1b0 });
    wheel.add(new THREE.Mesh(mergeGeometries(lightPts.map((p) => new THREE.SphereGeometry(0.22, 6, 4).translate(p.x, p.y, p.z))), this.rimLightMat));

    // gondolas hang from the rim and stay upright
    const gColors = [0xd23a26, 0x1f8fff, 0xffc21a, 0x2fbf71];
    this.gondolas = [];
    for (let i = 0; i < 16; i++) {
      const gp = [
        colorize(new THREE.BoxGeometry(2.0, 1.6, 2.4).translate(0, -2.0, 0), gColors[i % 4]),
        colorize(new THREE.BoxGeometry(2.2, 0.15, 2.6).translate(0, -1.15, 0), 0xffffff),
        colorize(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 4).translate(0, -0.6, 0), 0x888888),
      ];
      const g = new THREE.Mesh(mergeGeometries(gp), new THREE.MeshLambertMaterial({ vertexColors: true }));
      const a = (i / 16) * Math.PI * 2;
      g.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
      g.castShadow = true;
      wheel.add(g);
      this.gondolas.push(g);
    }
    this.wheel = wheel;
  }

  // ---------------------------------------------------------------- butterflies
  _butterflies(terrain) {
    const rnd = this.rnd;
    const count = 28;
    const wing = new THREE.BufferGeometry();
    wing.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, -0.04, -0.09, 0.0, -0.06, -0.08, 0, 0.06,
      0, 0, -0.04, 0.08, 0, 0.06, 0.09, 0.0, -0.06,
    ], 3));
    wing.computeVertexNormals();
    const mat = animate(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), 'butterfly', `
      vec3 base = instanceMatrix[3].xyz;
      float ph = base.x * 1.7 + base.z * 2.3;
      transformed.y += abs(position.x) * sin(uTime * 16.0 + ph) * 1.4;
      // wander (applied in local space; instances are not rotated)
      transformed += vec3(sin(uTime * 0.45 + ph) * 3.0, 0.6 + sin(uTime * 1.3 + ph) * 0.4, cos(uTime * 0.37 + ph * 1.3) * 3.0);`);
    const mesh = new THREE.InstancedMesh(wing, mat, count);
    const colors = [0xffd23f, 0xff7b39, 0xffffff, 0x7cc6ff, 0xff6fb5];
    const m = new THREE.Matrix4(), c = new THREE.Color();
    const { x, z, r } = terrain.lake;
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2, rr = r * (1.2 + rnd() * 0.6);
      const px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr;
      mesh.setMatrixAt(i, m.makeTranslation(px, terrain.heightAt(px, pz) + 0.6, pz));
      mesh.setColorAt(i, c.set(colors[i % colors.length]));
    }
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  // ---------------------------------------------------------------- brake dust
  _dust(scene) {
    const N = 220;
    this.dust = { N, pos: new Float32Array(N * 3), vel: new Float32Array(N * 3), life: new Float32Array(N), next: 0, acc: 0 };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.dust.pos, 3));
    geo.setAttribute('aLife', new THREE.BufferAttribute(this.dust.life, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false,
      vertexShader: /* glsl */`
        attribute float aLife;
        varying float vLife;
        void main() {
          vLife = aLife;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aLife > 0.0 ? (1.0 + (1.0 - aLife) * 2.5) * 220.0 / -mv.z : 0.0;
        }`,
      fragmentShader: /* glsl */`
        varying float vLife;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5 || vLife <= 0.0) discard;
          gl_FragColor = vec4(0.78, 0.72, 0.62, (1.0 - d * 2.0) * vLife * 0.35);
        }`,
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.dustPoints.frustumCulled = false;
    this.group.add(this.dustPoints);
    this._dv = new THREE.Vector3();
  }

  /** Spawn brake dust from the cars (world matrices) while braking hard. */
  _updateDust(dt, braking, cars) {
    const d = this.dust;
    if (braking && cars) {
      d.acc += dt * 90;
      while (d.acc > 1) {
        d.acc -= 1;
        const car = cars[Math.floor(Math.random() * cars.length)];
        const i = d.next; d.next = (d.next + 1) % d.N;
        this._dv.set((Math.random() - 0.5) * 1.2, -RAIL_DROP - 0.2, (Math.random() - 0.5) * 1.6).applyMatrix4(car.matrixWorld);
        d.pos.set([this._dv.x, this._dv.y, this._dv.z], i * 3);
        d.vel.set([(Math.random() - 0.5) * 1.5, 0.6 + Math.random() * 1.2, (Math.random() - 0.5) * 1.5], i * 3);
        d.life[i] = 1;
      }
    }
    for (let i = 0; i < d.N; i++) {
      if (d.life[i] <= 0) continue;
      d.life[i] = Math.max(0, d.life[i] - dt * 0.7);
      d.pos[i * 3] += d.vel[i * 3] * dt;
      d.pos[i * 3 + 1] += d.vel[i * 3 + 1] * dt;
      d.pos[i * 3 + 2] += d.vel[i * 3 + 2] * dt;
    }
    this.dustPoints.geometry.attributes.position.needsUpdate = true;
    this.dustPoints.geometry.attributes.aLife.needsUpdate = true;
  }

  applyPreset(p) {
    this.lampHalos.material.uniforms.uStrength.value = 0.15 + p.lampGlow * 0.85;
    const k = 0.55 + p.lampGlow * 0.45;
    this.bulbMat.color.setRGB(1.0 * k, 0.85 * k, 0.62 * k);
    if (this.rimLightMat) this.rimLightMat.color.setRGB(k, 0.95 * k, 0.7 * k);
  }

  setVisible(on) { this.group.visible = on; }

  update(dt, { braking = false, cars = null } = {}) {
    if (!this.group.visible) return;
    shared.uTime.value += dt;
    const t = shared.uTime.value;
    // birds
    let idx = 0;
    for (const f of this.flocks) {
      const a = t * f.speed + f.phase;
      const cx = f.cx + Math.cos(a) * f.radius, cz = f.cz + Math.sin(a) * f.radius;
      const heading = Math.atan2(-Math.sin(a) * f.speed, Math.cos(a) * f.speed); // tangent direction
      this._q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, heading);
      for (const b of f.members) {
        this._p.set(cx + b.dx, f.y + b.dy + Math.sin(t * 0.7 + b.ph) * 1.5, cz + b.dz);
        this.birds.setMatrixAt(idx++, this._m.compose(this._p, this._q, this._s));
      }
    }
    this.birds.instanceMatrix.needsUpdate = true;
    // Ferris wheel
    if (this.wheel) {
      this.wheel.rotation.z += dt * 0.06;
      for (const g of this.gondolas) g.rotation.z = -this.wheel.rotation.z;
    }
    this._updateDust(dt, braking, cars);
  }
}
