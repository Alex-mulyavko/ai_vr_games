import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { SUN_DIR } from './environment.js';
import { fxUniforms } from './surfaceFx.js';

// Sky and light effects that work in WebXR without post-processing (all real geometry):
// stars + moon, crepuscular rays around the sun, light shafts through the forest,
// a lens flare / sun glare attached to the head, and low mist over water and hollows.

const rnd = mulberry32(777);

export class SkyFx {
  constructor(scene, camera, { terrain, forestItems, index }) {
    this.scene = scene;
    this.camera = camera;
    this.dome = new THREE.Group();          // follows the camera (stars, moon, sun rays)
    this.dome.name = 'sky-fx';
    scene.add(this.dome);
    this.night = 0;
    this.preset = null;
    this._stars();
    this._moon();
    this._sunRays();
    this._shafts(forestItems, terrain, index);
    this._mist(terrain);
    this._flare();
  }

  _stars() {
    const N = 1600;
    const pos = new Float32Array(N * 3), size = new Float32Array(N), ph = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const u = rnd(), v = rnd() * 0.95 + 0.05;
      const th = u * Math.PI * 2, y = v;
      const r = Math.sqrt(1 - y * y);
      pos.set([Math.cos(th) * r * 2400, y * 2400, Math.sin(th) * r * 2400], i * 3);
      size[i] = 1.5 + Math.pow(rnd(), 6) * 5;
      ph[i] = rnd() * 6.28;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
    this.starMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
      uniforms: { uNight: fxUniforms.uNight, uTime: fxUniforms.uFxTime },
      vertexShader: /* glsl */`
        attribute float aSize, aPhase; uniform float uTime; varying float vTw;
        void main() { vTw = 0.7 + 0.3 * sin(uTime * 2.3 + aPhase * 7.0);
          vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */`
        uniform float uNight; varying float vTw;
        void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(0.9, 0.95, 1.0) * vTw * uNight * smoothstep(0.5, 0.1, d), 1.0); }`,
    });
    this.starMat.toneMapped = false;
    const stars = new THREE.Points(g, this.starMat);
    stars.frustumCulled = false;
    stars.renderOrder = -9;
    this.dome.add(stars);
  }

  _moon() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, 'rgba(255,255,240,1)');
    grad.addColorStop(0.42, 'rgba(240,244,255,1)');
    grad.addColorStop(0.47, 'rgba(180,200,255,0.35)');
    grad.addColorStop(1, 'rgba(120,150,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 14; i++) {
      const a = rnd() * 6.28, r = rnd() * 40;
      g.fillStyle = `rgba(150,155,170,${0.15 + rnd() * 0.25})`;
      g.beginPath();
      g.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 4 + rnd() * 12, 0, 7);
      g.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    this.moon.scale.setScalar(260);
    this.moon.renderOrder = -8;
    this.dome.add(this.moon);
  }

  /** Crepuscular rays: a camera-facing radial streak billboard far away around the sun. */
  _sunRays() {
    this.raysMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: fxUniforms.uFxTime, uColor: { value: new THREE.Color(1, 0.8, 0.5) }, uStrength: { value: 0.3 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`
        uniform float uTime, uStrength; uniform vec3 uColor; varying vec2 vUv;
        float h(float x) { return fract(sin(x * 91.17) * 43758.5); }
        float n(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h(i), h(i + 1.0), f); }
        void main() {
          float r = length(vUv);
          float a = atan(vUv.y, vUv.x);
          float rays = n(a * 9.0 + uTime * 0.05) * 0.6 + n(a * 23.0 - uTime * 0.08) * 0.4;
          rays = smoothstep(0.45, 0.95, rays);
          float fall = exp(-r * 3.0) * smoothstep(1.0, 0.6, r);
          float core = exp(-r * 14.0) * 0.6;
          gl_FragColor = vec4(uColor * (rays * fall * 0.9 + core) * uStrength, 1.0);
        }`,
    });
    this.raysMat.toneMapped = false;
    this.rays = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.raysMat);
    this.rays.scale.setScalar(1500);
    this.rays.renderOrder = -7;
    this.dome.add(this.rays);
  }

  /** Light shafts slanting through the canopy near the track (axial billboards along the sun). */
  _shafts(items, terrain, index) {
    const list = [];
    for (const it of items) {
      if (it.bush || list.length >= 60) continue;
      const d = index.distance(it.x, it.z, 70);
      if (d < 18 || d > 65 || rnd() > 0.12) continue;
      list.push(it);
    }
    const N = list.length;
    if (!N) return;
    const geo = new THREE.PlaneGeometry(1, 1);
    const center = new Float32Array(N * 3), aRand = new Float32Array(N);
    list.forEach((it, i) => {
      center.set([it.x + (rnd() - 0.5) * 4, it.y + 4 + rnd() * 3, it.z + (rnd() - 0.5) * 4], i * 3);
      aRand[i] = rnd();
    });
    const ig = new THREE.InstancedBufferGeometry().copy(geo);
    ig.instanceCount = N;
    ig.setAttribute('aCenter', new THREE.InstancedBufferAttribute(center, 3));
    ig.setAttribute('aRand', new THREE.InstancedBufferAttribute(aRand, 1));
    this.shaftMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uSun: { value: SUN_DIR }, uColor: { value: new THREE.Color(1, 0.85, 0.6) }, uStrength: { value: 0.12 }, uTime: { value: 0 },
      }]),
      vertexShader: /* glsl */`
        #include <fog_pars_vertex>
        attribute vec3 aCenter; attribute float aRand;
        uniform vec3 uSun; uniform float uTime;
        varying vec2 vUv; varying float vR;
        void main() {
          vec3 axis = normalize(uSun);
          vec3 toCam = normalize(cameraPosition - aCenter);
          vec3 side = normalize(cross(axis, toCam));
          float len = 16.0 + aRand * 10.0, wid = 1.6 + aRand * 2.0;
          vec3 p = aCenter + axis * position.y * len + side * position.x * wid;
          vUv = uv; vR = aRand;
          vec4 mvPosition = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <common>
        #include <fog_pars_fragment>
        uniform vec3 uColor; uniform float uStrength, uTime;
        varying vec2 vUv; varying float vR;
        void main() {
          float a = smoothstep(0.0, 0.5, vUv.x) * smoothstep(1.0, 0.5, vUv.x);
          a *= smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
          a *= 0.75 + 0.25 * sin(uTime * 0.6 + vR * 20.0);
          gl_FragColor = vec4(uColor * a * uStrength, 1.0);
          #include <fog_fragment>
          gl_FragColor.rgb *= 1.0 - fogFactor;
        }`,
    });
    this.shaftMat.toneMapped = false;
    this.shafts = new THREE.Mesh(ig, this.shaftMat);
    this.shafts.frustumCulled = false;
    this.shafts.renderOrder = 3;
    this.scene.add(this.shafts);
  }

  /** Low mist banks over the lake, the river and hollows. */
  _mist(terrain) {
    const spots = [];
    if (terrain.lake) for (let i = 0; i < 16; i++) {
      const a = rnd() * 6.28, r = rnd() * terrain.lake.r;
      spots.push([terrain.lake.x + Math.cos(a) * r, terrain.lake.z + Math.sin(a) * r]);
    }
    if (terrain.river) for (let i = 4; i < terrain.river.length; i += 5) spots.push([terrain.river[i].x, terrain.river[i].z]);
    for (let i = 0; i < 24; i++) {
      const a = rnd() * 6.28, r = terrain.parkRadius * (0.6 + rnd() * 0.8);
      spots.push([terrain.cx + Math.cos(a) * r, terrain.cz + Math.sin(a) * r]);
    }
    const N = spots.length;
    const center = new Float32Array(N * 3), aRand = new Float32Array(N);
    spots.forEach(([x, z], i) => { center.set([x, terrain.heightAt(x, z) + 1.5 + rnd() * 2, z], i * 3); aRand[i] = rnd(); });
    const ig = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
    ig.instanceCount = N;
    ig.setAttribute('aCenter', new THREE.InstancedBufferAttribute(center, 3));
    ig.setAttribute('aRand', new THREE.InstancedBufferAttribute(aRand, 1));
    this.mistMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uColor: { value: new THREE.Color(0xe8eef5) }, uStrength: { value: 0.35 }, uTime: { value: 0 },
      }]),
      vertexShader: /* glsl */`
        #include <fog_pars_vertex>
        attribute vec3 aCenter; attribute float aRand; uniform float uTime;
        varying vec2 vUv; varying float vR; varying float vNear;
        void main() {
          vec3 c = aCenter + vec3(sin(uTime * 0.05 + aRand * 9.0), 0.0, cos(uTime * 0.04 + aRand * 7.0)) * 6.0;
          vec3 toCam = cameraPosition - c; toCam.y = 0.0;
          vec3 side = normalize(vec3(toCam.z, 0.0, -toCam.x) + 1e-4);
          float w = 40.0 + aRand * 40.0;
          vec3 p = c + side * position.x * w + vec3(0.0, (position.y + 0.3) * 7.0, 0.0);
          vUv = uv; vR = aRand;
          vNear = smoothstep(4.0, 25.0, length(cameraPosition - c));
          vec4 mvPosition = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <common>
        #include <fog_pars_fragment>
        uniform vec3 uColor; uniform float uStrength;
        varying vec2 vUv; varying float vR; varying float vNear;
        void main() {
          vec2 q = vUv * 2.0 - 1.0;
          float a = (1.0 - smoothstep(0.2, 1.0, abs(q.x))) * smoothstep(1.0, -0.2, q.y) * smoothstep(-1.0, -0.6, q.y);
          gl_FragColor = vec4(uColor, a * uStrength * vNear);
          #include <fog_fragment>
        }`,
    });
    this.mist = new THREE.Mesh(ig, this.mistMat);
    this.mist.frustumCulled = false;
    this.mist.renderOrder = 4;
    this.scene.add(this.mist);
  }

  /** Lens flare + glare: soft discs attached to the head, along the line through the sun. */
  _flare() {
    const disc = (color, size, soft) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false,
        uniforms: { uColor: { value: new THREE.Color(color) }, uA: { value: 0 }, uSoft: { value: soft } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */`
          uniform vec3 uColor; uniform float uA, uSoft; varying vec2 vUv;
          void main() { float r = length(vUv); float a = uSoft > 0.5 ? exp(-r * r * 5.0) : smoothstep(1.0, 0.85, r) * (0.4 + 0.6 * r);
            gl_FragColor = vec4(uColor * a * uA, 1.0); }`,
      }));
      m.material.toneMapped = false;
      m.scale.setScalar(size);
      m.renderOrder = 20;
      m.frustumCulled = false;
      return m;
    };
    this.flare = new THREE.Group();
    this.flareParts = [
      { m: disc(0xffe8c0, 2.4, 1), k: 1.0, a: 0.55 },    // glare around the sun
      { m: disc(0xffb060, 0.35, 0), k: 0.55, a: 0.12 },
      { m: disc(0x80c0ff, 0.22, 0), k: 0.25, a: 0.14 },
      { m: disc(0xa0ff90, 0.5, 0), k: -0.2, a: 0.08 },
      { m: disc(0xff80c0, 0.8, 0), k: -0.55, a: 0.06 },
    ];
    for (const p of this.flareParts) this.flare.add(p.m);
    this.camera.add(this.flare);
    this._v = new THREE.Vector3();
    this._q = new THREE.Quaternion();
  }

  applyPreset(p) {
    this.preset = p;
    this.night = p.night || 0;
    const sunset = p.glowStrength > 0.5 ? 1 : 0;
    this.raysMat.uniforms.uColor.value.set(p.glow);
    this.raysMat.uniforms.uStrength.value = this.night ? 0 : 0.18 + sunset * 0.35;
    if (this.shaftMat) {
      this.shaftMat.uniforms.uColor.value.set(p.sunColor);
      this.shaftMat.uniforms.uStrength.value = this.night ? 0.0 : 0.09 + sunset * 0.1;
    }
    this.mistMat.uniforms.uColor.value.set(p.fog).lerp(new THREE.Color(1, 1, 1), 0.35);
    this.mistMat.uniforms.uStrength.value = this.night ? 0.25 : 0.22 + sunset * 0.25;
    this.moon.visible = !!this.night;
  }

  setRays(on) { this.rays.visible = on; if (this.shafts) this.shafts.visible = on; }
  setMist(on) { this.mist.visible = on; }
  setFlare(on) { this.flare.visible = on; }

  /** dark: rider is in a tunnel (no flare). */
  update(dt, { dark = false } = {}) {
    const t = fxUniforms.uFxTime.value;
    this.camera.getWorldPosition(this._v);
    this.dome.position.copy(this._v);
    this.dome.updateMatrixWorld(true);
    this.moon.position.copy(SUN_DIR).multiplyScalar(2000);
    // ray billboard faces the camera
    this.rays.position.copy(SUN_DIR).multiplyScalar(2100);
    this.rays.lookAt(this._v);
    if (this.shaftMat) this.shaftMat.uniforms.uTime.value = t;
    this.mistMat.uniforms.uTime.value = t;

    // flare: sun direction in head space
    this.camera.getWorldQuaternion(this._q);
    const d = this._v.copy(SUN_DIR).applyQuaternion(this._q.invert());
    const facing = -d.z;
    let vis = (this.night || dark || facing <= 0) ? 0 : Math.pow(Math.max(0, facing), 6);
    const D = 3.5;
    const sx = (d.x / Math.max(0.05, -d.z)) * D, sy = (d.y / Math.max(0.05, -d.z)) * D;
    for (const p of this.flareParts) {
      p.m.position.set(sx * p.k, sy * p.k, -D);
      p.m.material.uniforms.uA.value = vis * p.a * (this.preset && this.preset.glowStrength > 0.5 ? 1.3 : 1);
    }
  }
}
