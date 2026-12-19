import * as THREE from 'three';
import { mulberry32 } from './noise.js';

function cloudAtlas() {
  const rnd = mulberry32(91);
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  for (let f = 0; f < 4; f++) {
    const ox = (f % 2) * 256, oy = Math.floor(f / 2) * 256;
    const puffs = 16 + Math.floor(rnd() * 10);
    for (let i = 0; i < puffs; i++) {
      // flat-bottomed heap: wide at the base, piled up in the middle
      const t = rnd();
      const x = ox + 128 + (rnd() - 0.5) * 170 * (1 - t * 0.6);
      const y = oy + 170 - t * 90 - rnd() * 20;
      const r = 22 + rnd() * 38 * (1 - t * 0.4);
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.55)');
      grad.addColorStop(0.6, 'rgba(255,255,255,0.3)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Soft billboard clouds drifting with the wind (one instanced draw call). */
export class SoftClouds {
  constructor(center, { count = 70 } = {}) {
    const rnd = mulberry32(202);
    const geo = new THREE.PlaneGeometry(1, 1);
    const frames = new Float32Array(count);
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uMap: { value: cloudAtlas() },
        uTime: { value: 0 },
        uWind: { value: new THREE.Vector2(2.2, 0.9) },
        uCenter: { value: new THREE.Vector2(center.x, center.z) },
        uWrap: { value: 2300 },
        uLit: { value: new THREE.Color(0xffffff) },
        uShade: { value: new THREE.Color(0xa9b6c8) },
      },
      vertexShader: /* glsl */`
        attribute float aFrame;
        uniform float uTime, uWrap;
        uniform vec2 uWind, uCenter;
        varying vec2 vUv;
        varying float vHeight;
        varying float vFade;
        void main() {
          vec3 c = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float sc = length(instanceMatrix[0].xyz);
          c.xz += uWind * uTime;
          c.xz = uCenter + mod(c.xz - uCenter + uWrap, 2.0 * uWrap) - uWrap;
          // cylindrical billboard in world space: turns only around the vertical axis, so the
          // flat cloud bases stay parallel to the horizon however the rider's head rolls
          vec3 wc = (modelMatrix * vec4(c, 1.0)).xyz;
          vec2 toCam = cameraPosition.xz - wc.xz;
          toCam = length(toCam) > 1e-3 ? normalize(toCam) : vec2(0.0, 1.0);
          vec3 right = vec3(toCam.y, 0.0, -toCam.x);
          vec3 wp = wc + right * (position.x * sc) + vec3(0.0, position.y * sc * 0.5, 0.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
          vUv = uv * 0.5 + vec2(mod(aFrame, 2.0), floor(aFrame / 2.0)) * 0.5;
          vHeight = uv.y;
          // fade near the wrap edge so clouds don't pop
          vec2 d = abs(c.xz - uCenter) / uWrap;
          vFade = 1.0 - smoothstep(0.82, 1.0, max(d.x, d.y));
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uMap;
        uniform vec3 uLit, uShade;
        varying vec2 vUv;
        varying float vHeight;
        varying float vFade;
        void main() {
          vec4 t = texture2D(uMap, vUv);
          float a = t.a * vFade;
          if (a < 0.01) discard;
          float light = clamp(vHeight * 1.4 - 0.25 + a * 0.35, 0.0, 1.0);
          gl_FragColor = vec4(mix(uShade, uLit, light), a * 0.95);
        }`,
    });
    this.mesh = new THREE.InstancedMesh(geo, this.material, count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2, rr = 350 + rnd() * 1900;
      p.set(center.x + Math.cos(a) * rr, 230 + rnd() * 200, center.z + Math.sin(a) * rr);
      const sc = 170 + rnd() * 230;
      s.set(sc, sc, sc);
      this.mesh.setMatrixAt(i, m.compose(p, q, s));
      frames[i] = Math.floor(rnd() * 4);
    }
    geo.setAttribute('aFrame', new THREE.InstancedBufferAttribute(frames, 1));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -5;
    this.mesh.name = 'clouds-soft';
  }

  applyPreset(p) {
    this.material.uniforms.uLit.value.set(p.cloudLit);
    this.material.uniforms.uShade.value.set(p.cloudShade);
  }

  update(dt) { this.material.uniforms.uTime.value += dt; }
}
