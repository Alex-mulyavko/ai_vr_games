import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { SUN_DIR } from './environment.js';
import { WATER_LEVEL } from './terrain.js';
import { fxUniforms } from './surfaceFx.js';

const VERT = /* glsl */`
  #include <common>
  #include <fog_pars_vertex>
  uniform mat4 textureMatrix;
  varying vec3 vWorld;
  varying vec4 vRefl;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vRefl = textureMatrix * vec4(position, 1.0);
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const FRAG = (reflect) => /* glsl */`
  #include <common>
  #include <fog_pars_fragment>
  uniform float uTime, uRadius, uSeason;
  uniform vec3 uDeep, uShallow, uSkyTop, uSkyHorizon, uSunColor, uSunDir, uCenter, color;
  uniform sampler2D tDiffuse;
  varying vec3 vWorld;
  varying vec4 vRefl;

  float waves(vec2 p) {
    float h = 0.0;
    h += sin(dot(p, vec2(0.80, 0.60)) * 0.9 + uTime * 1.10) * 0.050;
    h += sin(dot(p, vec2(-0.50, 0.85)) * 1.7 + uTime * 1.70) * 0.030;
    h += sin(dot(p, vec2(0.95, -0.30)) * 3.1 + uTime * 2.30) * 0.014;
    h += sin(dot(p, vec2(-0.20, -0.98)) * 5.3 + uTime * 3.10) * 0.008;
    h += sin(dot(p, vec2(0.62, 0.78)) * 9.7 + uTime * 4.20) * 0.004;
    return h;
  }
  float hsh(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

  void main() {
    vec2 p = vWorld.xz;
    float ice = step(1.5, uSeason);
    float e = 0.08;
    float h0 = waves(p) * (1.0 - ice);
    vec3 n = normalize(vec3(-(waves(p + vec2(e, 0.0)) - waves(p)) / e * 2.5 * (1.0 - ice), 1.0,
                            -(waves(p + vec2(0.0, e)) - waves(p)) / e * 2.5 * (1.0 - ice)));
    vec3 V = normalize(cameraPosition - vWorld);
    float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
    vec3 R = reflect(-V, n);
    vec3 sky = mix(uSkyHorizon, uSkyTop, smoothstep(0.0, 0.5, R.y));
    ${reflect ? `
    vec4 rc = vRefl; rc.xy += n.xz * 0.9 * rc.w;
    vec3 mirror = texture2DProj(tDiffuse, rc).rgb;
    sky = mix(sky, mirror, 0.85);` : ''}
    float spec = pow(max(dot(R, normalize(uSunDir)), 0.0), 220.0) * 3.0 + pow(max(dot(R, normalize(uSunDir)), 0.0), 30.0) * 0.15;
    float r = length(vWorld.xz - uCenter.xz) / uRadius;
    float shore = smoothstep(0.62, 0.95, r);
    vec3 body = mix(uDeep, uShallow, shore);
    vec3 col = mix(body, sky, clamp(fres * 0.95 + ${reflect ? '0.12' : '0.0'}, 0.0, 1.0)) + uSunColor * spec * (1.0 - ice * 0.7);
    float foam = smoothstep(0.86, 0.95, r) * (0.55 + 0.45 * sin(r * 160.0 - uTime * 1.8 + h0 * 40.0));
    col = mix(col, vec3(0.92, 0.95, 0.97), foam * 0.55 * (1.0 - ice));
    // winter: frozen lake with cracks and frost
    vec2 cell = floor(p * 0.35);
    float crack = smoothstep(0.03, 0.0, abs(fract(p.x * 0.35 + hsh(cell) * 0.5) - 0.5) * abs(fract(p.y * 0.35 + hsh(cell + 3.0)) - 0.5));
    vec3 iceCol = mix(vec3(0.70, 0.82, 0.90), vec3(0.92, 0.96, 1.0), hsh(floor(p * 2.0)) * 0.3 + smoothstep(0.7, 1.0, r) * 0.7);
    iceCol = mix(iceCol, sky, fres * 0.4) - crack * 0.15;
    col = mix(col, iceCol, ice);
    gl_FragColor = vec4(col, mix(mix(0.94, 0.45, smoothstep(0.85, 1.0, r)), 1.0, ice));
    #include <fog_fragment>
  }`;

/**
 * Lake: animated shader water (ripples, fresnel, sun glint, shore foam), optional mirror
 * reflections rendered per eye (planar Reflector), cheap Phong fallback, ice in winter.
 */
export class Lake {
  constructor(terrain) {
    const { x, z, r } = terrain.lake;
    const radius = r * 1.35;
    this.center = new THREE.Vector3(x, WATER_LEVEL, z);
    const uniforms = () => THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uRadius: { value: radius }, uSeason: { value: 0 },
      uCenter: { value: this.center.clone() },
      uDeep: { value: new THREE.Color(0x0f4a63) }, uShallow: { value: new THREE.Color(0x3c8f8a) },
      uSkyTop: { value: new THREE.Color(0x2f6fc4) }, uSkyHorizon: { value: new THREE.Color(0xbfd6ea) },
      uSunColor: { value: new THREE.Color(0xfff0d6) }, uSunDir: { value: SUN_DIR.clone() },
      textureMatrix: { value: new THREE.Matrix4() }, tDiffuse: { value: null }, color: { value: new THREE.Color(1, 1, 1) },
    }]);

    this.simple = new THREE.MeshPhongMaterial({ color: 0x2c6f8f, specular: 0xffffff, shininess: 120, transparent: true, opacity: 0.88 });
    this.fancy = new THREE.ShaderMaterial({ transparent: true, fog: true, uniforms: uniforms(), vertexShader: VERT, fragmentShader: FRAG(false) });

    const geo = new THREE.CircleGeometry(radius, 64);   // XY plane, +Z normal (Reflector convention)
    this.plain = new THREE.Mesh(geo, this.fancy);
    this.plain.rotation.x = -Math.PI / 2;
    this.plain.receiveShadow = true;

    this.mirror = new Reflector(geo, {
      textureWidth: 512, textureHeight: 512, clipBias: 0.02,
      shader: { name: 'LakeMirror', uniforms: uniforms(), vertexShader: VERT, fragmentShader: FRAG(true) },
    });
    this.mirror.rotation.x = -Math.PI / 2;
    this.mirrorMat = this.mirror.material;
    this.mirrorMat.transparent = true;
    this.mirrorMat.fog = true;
    this.skip = [];
    const render = this.mirror.onBeforeRender;
    const cam = new THREE.Vector3();
    this.mirror.onBeforeRender = (renderer, scene, camera) => {
      camera.getWorldPosition(cam);
      if (cam.distanceTo(this.center) > 700) return;
      const hidden = [];
      for (const o of this.skip) if (o.visible) { o.visible = false; hidden.push(o); }
      render.call(this.mirror, renderer, scene, camera);
      for (const o of hidden) o.visible = true;
    };

    this.mesh = new THREE.Group();
    this.mesh.position.copy(this.center);
    this.mesh.add(this.plain, this.mirror);
    this.mesh.name = 'lake';
    this._fancy = true;
    this._reflect = true;
    this._sync();
  }

  _sync() {
    this.mirror.visible = this._fancy && this._reflect;
    this.plain.visible = !this.mirror.visible;
    this.plain.material = this._fancy ? this.fancy : this.simple;
  }

  setFancy(on) { this._fancy = on; this._sync(); }
  setReflect(on) { this._reflect = on; this._sync(); }
  /** Objects hidden while rendering the reflection (grass, particles…). */
  skipInReflection(...objs) { this.skip.push(...objs.filter(Boolean)); }

  applyPreset(p) {
    for (const m of [this.fancy, this.mirrorMat]) {
      const u = m.uniforms;
      u.uSkyTop.value.set(p.skyTop);
      u.uSkyHorizon.value.set(p.skyHorizon);
      u.uSunColor.value.set(p.sunColor).multiplyScalar(p.night ? 0.4 : 1);
      u.uDeep.value.set(p.night ? 0x05141c : 0x0f4a63);
      u.uShallow.value.set(p.night ? 0x10282c : 0x3c8f8a);
    }
  }

  update(dt) {
    const season = fxUniforms.uSeason.value;
    for (const m of [this.fancy, this.mirrorMat]) {
      m.uniforms.uTime.value += dt;
      m.uniforms.uSeason.value = season;
      m.uniforms.uSunDir.value.copy(SUN_DIR);
    }
    this.simple.color.set(season > 1.5 ? 0xcfe2ee : 0x2c6f8f);
  }
}
