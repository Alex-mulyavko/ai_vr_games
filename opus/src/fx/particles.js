import * as THREE from 'three';
import { mulberry32 } from '../world/noise.js';
import { fxUniforms } from '../world/surfaceFx.js';

const rnd = mulberry32(99);

/**
 * Particles floating in the air around the rider: pollen and fluff in summer, falling leaves
 * in autumn, snow in winter. They are fixed in the world (wrapped in a box around the camera),
 * so at speed they rush past and sell the velocity.
 */
export class AirParticles {
  constructor(scene, { count = 700, box = 70 } = {}) {
    const pos = new Float32Array(count * 3), rand = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos.set([rnd() * box, rnd() * box * 0.5, rnd() * box], i * 3);
      rand[i] = rnd();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aRand', new THREE.BufferAttribute(rand, 1));
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uTime: { value: 0 }, uBox: { value: box }, uCam: { value: new THREE.Vector3() },
        uSeason: { value: 0 }, uLight: { value: new THREE.Color(1, 1, 1) },
      }]),
      vertexShader: /* glsl */`
        #include <fog_pars_vertex>
        attribute float aRand;
        uniform float uTime, uBox, uSeason; uniform vec3 uCam;
        varying float vRand; varying float vA;
        void main() {
          vec3 drift;
          if (uSeason > 1.5) drift = vec3(0.6 + sin(uTime * 0.7 + aRand * 30.0) * 0.4, -1.4 - aRand * 0.8, 0.3);   // snow
          else if (uSeason > 0.5) drift = vec3(1.2 + sin(uTime * 1.3 + aRand * 20.0) * 1.2, -0.9 - aRand * 0.6, sin(uTime * 0.9 + aRand * 11.0) * 0.8); // leaves
          else drift = vec3(0.5 + sin(uTime * 0.5 + aRand * 15.0) * 0.3, sin(uTime * 0.4 + aRand * 9.0) * 0.15, 0.25); // pollen
          vec3 half_ = vec3(uBox, uBox * 0.5, uBox) * 0.5;
          vec3 p = position + drift * uTime;
          p = mod(p - uCam + half_, vec3(uBox, uBox * 0.5, uBox)) - half_ + uCam;
          vec3 edge = abs(p - uCam) / half_;
          vA = 1.0 - smoothstep(0.75, 1.0, max(edge.x, max(edge.y, edge.z)));
          vRand = aRand;
          vec4 mvPosition = viewMatrix * vec4(p, 1.0);
          float sz = uSeason > 1.5 ? 0.09 : (uSeason > 0.5 ? 0.16 : 0.05);
          gl_PointSize = clamp(sz * 900.0 / -mvPosition.z, 1.0, 40.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <common>
        #include <fog_pars_fragment>
        uniform float uSeason; uniform vec3 uLight;
        varying float vRand; varying float vA;
        void main() {
          vec2 q = gl_PointCoord - 0.5;
          float a;
          vec3 c;
          if (uSeason > 0.5 && uSeason < 1.5) {
            // leaf: rotated ellipse
            float ang = vRand * 6.28;
            vec2 r = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * q;
            a = smoothstep(0.5, 0.4, length(r * vec2(1.0, 2.2)));
            c = mix(vec3(0.85, 0.35, 0.08), vec3(0.95, 0.7, 0.15), vRand);
          } else {
            a = smoothstep(0.5, 0.1, length(q));
            c = uSeason > 1.5 ? vec3(1.0) : vec3(1.0, 0.97, 0.85);
          }
          gl_FragColor = vec4(c * uLight, a * vA * (uSeason > 1.5 ? 0.9 : 0.75));
          #include <fog_fragment>
        }`,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }

  applyPreset(p) {
    this.material.uniforms.uLight.value.set(p.sunColor).lerp(new THREE.Color(p.hemiSky), 0.5).multiplyScalar(p.night ? 0.35 : 1);
  }

  update(dt, camPos) {
    const u = this.material.uniforms;
    u.uTime.value += dt;
    u.uCam.value.copy(camPos);
    u.uSeason.value = fxUniforms.uSeason.value;
  }
}

/** Simple CPU particle pool: water spray, dust, sparks. */
export class Emitter {
  constructor(scene, { max = 300, additive = false, gravity = -9.8, drag = 1.5 } = {}) {
    this.max = max;
    this.gravity = gravity;
    this.drag = drag;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max).fill(1);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, vertexColors: true, fog: !additive,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: additive ? {} : THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      vertexShader: /* glsl */`
        #include <fog_pars_vertex>
        attribute float aLife; attribute float aSize; varying float vL; varying vec3 vC;
        void main() { vL = aLife; vC = color;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aLife > 0.0 ? clamp(aSize * 900.0 / -mvPosition.z, 1.0, 64.0) : 0.0;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <common>
        #include <fog_pars_fragment>
        varying float vL; varying vec3 vC;
        void main() {
          if (vL <= 0.0) discard;
          float d = length(gl_PointCoord - 0.5);
          gl_FragColor = vec4(vC, smoothstep(0.5, 0.05, d) * min(1.0, vL * 2.0) * ${additive ? '1.0' : '0.55'});
          #include <fog_fragment>
        }`,
    });
    mat.toneMapped = !additive;
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    scene.add(this.points);
  }

  emit(p, v, { color = 0xffffff, size = 0.2, life = 1, spread = 1 } = {}) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    const c = _c.set(color);
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x + (rnd() - 0.5) * spread, v.y + (rnd() - 0.5) * spread, v.z + (rnd() - 0.5) * spread], i * 3);
    this.col.set([c.r, c.g, c.b], i * 3);
    this.size[i] = size * (0.6 + rnd() * 0.8);
    this.life[i] = this.maxLife[i] = life * (0.6 + rnd() * 0.8);
  }

  update(dt) {
    const lifeAttr = this.geo.attributes.aLife.array;
    const damp = Math.exp(-this.drag * dt);
    let alive = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { lifeAttr[i] = 0; continue; }
      alive++;
      this.life[i] -= dt;
      const k = i * 3;
      this.vel[k] *= damp; this.vel[k + 1] = this.vel[k + 1] * damp + this.gravity * dt; this.vel[k + 2] *= damp;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      lifeAttr[i] = this.life[i] / this.maxLife[i];
    }
    this.points.visible = alive > 0;
    const a = this.geo.attributes;
    a.position.needsUpdate = a.aLife.needsUpdate = a.color.needsUpdate = a.aSize.needsUpdate = true;
  }
}
const _c = new THREE.Color();

/** Streaks around the edge of view that grow with speed (head-attached, comfort option). */
export class SpeedLines {
  constructor(camera, count = 46) {
    const pos = [], aR = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd() * 0.1;
      const r = 1.3 + rnd() * 1.1;
      const len = 1.2 + rnd() * 2.2;
      const z0 = -2 - rnd() * 8;
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      const w = 0.012;
      const nx = -Math.sin(a) * w, ny = Math.cos(a) * w;
      const r0 = rnd();
      pos.push(x - nx, y - ny, z0, x + nx, y + ny, z0, x + nx, y + ny, z0 - len,
        x - nx, y - ny, z0, x + nx, y + ny, z0 - len, x - nx, y - ny, z0 - len);
      for (let k = 0; k < 6; k++) aR.push(r0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aR', new THREE.Float32BufferAttribute(aR, 1));
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uTime: { value: 0 }, uAmount: { value: 0 } },
      vertexShader: /* glsl */`
        attribute float aR; uniform float uTime, uAmount; varying float vA;
        void main() {
          vec3 p = position;
          float travel = fract(aR + uTime * (0.6 + aR));
          p.z += travel * 10.0;
          vA = uAmount * sin(travel * 3.14159) * (0.4 + aR * 0.6);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4(vec3(0.9, 0.95, 1.0) * vA * 0.35, 1.0); }',
    });
    this.material.toneMapped = false;
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 21;
    camera.add(this.mesh);
    this.enabled = true;
  }

  update(dt, speed) {
    const u = this.material.uniforms;
    const target = this.enabled ? THREE.MathUtils.clamp((speed - 22) / 14, 0, 1) : 0;
    u.uAmount.value += (target - u.uAmount.value) * (1 - Math.exp(-dt * 3));
    u.uTime.value += dt * (0.5 + speed / 25);
    this.mesh.visible = u.uAmount.value > 0.01;
  }
}
