import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from './noise.js';
import { buildForest } from './trees.js';
import { addRockDetail, addSeason } from './surfaceFx.js';

/** Direction towards the sun. Mutated in place by the time-of-day presets (shared by sky + light). */
export const SUN_DIR = new THREE.Vector3(-0.55, 0.58, 0.6).normalize();

export const PRESETS = {
  day: {
    sunDir: [-0.55, 0.58, 0.6], sunColor: 0xfff0d6, sunIntensity: 2.4,
    hemiSky: 0xd6e8ff, hemiGround: 0x557a3a, hemiIntensity: 1.05,
    fog: 0xbfd6ea, skyTop: 0x2f6fc4, skyMid: 0x8fbbe8, skyHorizon: 0xbfd6ea,
    glow: 0xffd9a0, glowStrength: 0.35,
    cloudLit: 0xffffff, cloudShade: 0xa9b6c8,
    exposure: 1.2, lampGlow: 0.25, envIntensity: 0.9, night: 0,
  },
  sunset: {
    sunDir: [-0.66, 0.17, 0.73], sunColor: 0xffa060, sunIntensity: 2.3,
    hemiSky: 0x9a90c8, hemiGround: 0x4f4a32, hemiIntensity: 0.85,
    fog: 0xeab08e, skyTop: 0x2c3f7e, skyMid: 0xc48a9c, skyHorizon: 0xf4b07c,
    glow: 0xff8a40, glowStrength: 0.75,
    cloudLit: 0xffc49a, cloudShade: 0x8a6c88,
    exposure: 1.15, lampGlow: 1.0, envIntensity: 0.8, night: 0,
  },
  night: {
    // moonlight: the 'sun' light becomes the moon
    sunDir: [0.45, 0.55, -0.7], sunColor: 0x9fb6ff, sunIntensity: 0.55,
    hemiSky: 0x3a4f8a, hemiGround: 0x141c14, hemiIntensity: 0.45,
    fog: 0x0e1528, skyTop: 0x02050f, skyMid: 0x0a1430, skyHorizon: 0x1a2748,
    glow: 0x8fa8ff, glowStrength: 0.18,
    cloudLit: 0x47546f, cloudShade: 0x161c2c,
    exposure: 1.45, lampGlow: 1.8, envIntensity: 0.35, night: 1,
  },
};

// ------------------------------------------------------------------ fog / aerial perspective
// Replaces three's fog chunks once, globally. A NEGATIVE fog.near switches on the aerial
// perspective mode (exponential haze that is denser near the ground and cooler far away);
// a positive one gives plain linear fog. This lets us toggle it without recompiling shaders.
THREE.ShaderChunk.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
  varying float vFogDepth;
  varying float vFogWorldY;
#endif`;
THREE.ShaderChunk.fog_vertex = /* glsl */`
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  // world-space height from the view-space position: world = R^T (view - t), view matrix is rigid
  vFogWorldY = dot( viewMatrix[1].xyz, mvPosition.xyz - viewMatrix[3].xyz );
#endif`;
THREE.ShaderChunk.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying float vFogWorldY;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;
THREE.ShaderChunk.fog_fragment = /* glsl */`
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
  #else
    float fogFactor = smoothstep( abs( fogNear ), fogFar, vFogDepth );
    vec3 fogCol = fogColor;
    if ( fogNear < 0.0 ) {
      float hgt = max( vFogWorldY, 0.0 );
      float dens = 0.00105 * exp( - hgt * 0.0075 ) + 0.0001;
      float haze = 1.0 - exp( - vFogDepth * dens );
      fogCol = mix( fogColor, fogColor * vec3( 0.84, 0.93, 1.12 ), smoothstep( 150.0, 1400.0, vFogDepth ) );
      fogFactor = clamp( max( haze, fogFactor ), 0.0, 1.0 );
    }
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, fogFactor );
  #endif
#endif`;

const FOG_NEAR = 220, FOG_FAR = 1900;

// Colour grading on top of ACES, used when renderer.toneMapping = CustomToneMapping:
// a little more saturation, a gentle S-curve, cool shadows and warm highlights.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `vec3 CustomToneMapping( vec3 color ) {
    vec3 c = ACESFilmicToneMapping( color );
    float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    c = mix( vec3( l ), c, 1.12 );
    c = mix( c, c * c * ( 3.0 - 2.0 * c ), 0.22 );
    c += vec3( -0.006, 0.0, 0.014 ) * ( 1.0 - l );
    c *= mix( vec3( 1.0 ), vec3( 1.035, 1.0, 0.95 ), l );
    return clamp( c, 0.0, 1.0 );
  }`,
);
export const HAS_COLOR_GRADE = THREE.ShaderChunk.tonemapping_pars_fragment.includes('vec3 c = ACESFilmicToneMapping');

/** Sky, sun, hemisphere light and fog, switchable between day and sunset. */
export class Atmosphere {
  constructor(scene) {
    this.scene = scene;
    scene.fog = new THREE.Fog(0xbfd6ea, FOG_NEAR, FOG_FAR);
    scene.background = scene.fog.color;
    this.hemi = new THREE.HemisphereLight(0xd6e8ff, 0x557a3a, 1.05);
    scene.add(this.hemi);
    this.sun = new SunLight();
    scene.add(this.sun.light, this.sun.light.target);
    this.sky = buildSky();
    scene.add(this.sky);
    this.preset = PRESETS.day;
    this.listeners = [];
  }

  /** fn(preset) runs on every preset change (clouds, water, lamps…). */
  onChange(fn) { this.listeners.push(fn); fn(this.preset); }

  setAerial(on) {
    this.scene.fog.near = on ? -FOG_NEAR : FOG_NEAR;
  }

  apply(name) {
    const p = (this.preset = PRESETS[name]);
    SUN_DIR.set(...p.sunDir).normalize();
    this.sun.setDirection(SUN_DIR);
    this.sun.light.color.set(p.sunColor);
    this.sun.light.intensity = p.sunIntensity;
    this.hemi.color.set(p.hemiSky);
    this.hemi.groundColor.set(p.hemiGround);
    this.hemi.intensity = p.hemiIntensity;
    this.scene.fog.color.set(p.fog);
    const u = this.sky.material.uniforms;
    u.top.value.set(p.skyTop);
    u.mid.value.set(p.skyMid);
    u.horizon.value.set(p.skyHorizon);
    u.glow.value.set(p.glow);
    u.glowStrength.value = p.glowStrength;
    for (const fn of this.listeners) fn(p);
  }
}

/**
 * Warm directional sun with a shadow map that follows the train. The shadow box is snapped to
 * whole shadow-map texels so shadows don't shimmer while riding.
 */
export class SunLight {
  constructor() {
    const light = (this.light = new THREE.DirectionalLight(0xfff0d6, 2.4));
    light.castShadow = true;
    light.shadow.bias = -0.0004;
    light.shadow.normalBias = 0.06;
    this._c = new THREE.Vector3();
    this.setDirection(SUN_DIR);
    this.setQuality(false);
  }

  /** far = true: ±200 m shadow area with a 4096 map; false: ±70 m with 2048. */
  setQuality(far) {
    const size = far ? 200 : 70, mapSize = far ? 4096 : 2048;
    const sh = this.light.shadow;
    const cam = sh.camera;
    cam.left = -size; cam.right = size; cam.top = size; cam.bottom = -size;
    cam.near = 1; cam.far = 900;
    cam.updateProjectionMatrix();
    if (sh.mapSize.x !== mapSize) {
      sh.mapSize.set(mapSize, mapSize);
      if (sh.map) { sh.map.dispose(); sh.map = null; }
    }
    sh.normalBias = far ? 0.12 : 0.06;
    this.texel = (2 * size) / mapSize;
  }

  setDirection(dir) {
    this.zAxis = dir.clone().normalize();
    this.xAxis = new THREE.Vector3(0, 1, 0).cross(this.zAxis).normalize();
    this.yAxis = this.zAxis.clone().cross(this.xAxis).normalize();
  }

  /** Centre the shadow area on a world position (e.g. the train). */
  follow(center) {
    const t = this.texel;
    const x = Math.round(center.dot(this.xAxis) / t) * t;
    const y = Math.round(center.dot(this.yAxis) / t) * t;
    const z = center.dot(this.zAxis);
    this._c.set(0, 0, 0).addScaledVector(this.xAxis, x).addScaledVector(this.yAxis, y).addScaledVector(this.zAxis, z);
    this.light.target.position.copy(this._c);
    this.light.position.copy(this._c).addScaledVector(this.zAxis, 400);
    this.light.target.updateMatrixWorld();
  }
}

export function buildSky() {
  const geo = new THREE.SphereGeometry(3200, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      sunDir: { value: SUN_DIR },
      top: { value: new THREE.Color(0x2f6fc4) },
      mid: { value: new THREE.Color(0x8fbbe8) },
      horizon: { value: new THREE.Color(0xbfd6ea) },
      glow: { value: new THREE.Color(0xffd9a0) },
      glowStrength: { value: 0.35 },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * p;
        gl_Position.z = gl_Position.w; // keep on the far plane
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 sunDir, top, mid, horizon, glow;
      uniform float glowStrength;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.2, h));
        col = mix(col, top, smoothstep(0.2, 0.8, h));
        col = mix(col, horizon * 0.9, smoothstep(0.0, -0.2, h));
        float s = max(dot(d, sunDir), 0.0);
        // wide warm glow around the sun, stronger along the horizon
        col += glow * (pow(s, 6.0) * 0.6 + pow(s, 40.0)) * glowStrength * (1.0 - smoothstep(0.0, 0.6, h) * 0.5);
        col += vec3(1.0, 0.96, 0.88) * smoothstep(0.9993, 0.9997, s);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.name = 'sky';
  mesh.onBeforeRender = (renderer, scene, camera) => mesh.position.setFromMatrixPosition(camera.matrixWorld);
  return mesh;
}

/** Forest, rocks and the simple (low-cost) clouds. */
export function buildScenery(terrain, index, avoid) {
  const group = new THREE.Group();
  group.name = 'scenery';
  const rnd = mulberry32(1337);

  const okSpot = (x, z, clearance) => {
    if (index.distance(x, z, clearance) < clearance) return false;
    if (terrain.blocked(x, z, 3)) return false;
    for (const a of avoid) if (Math.abs(x - a.x) < a.hx && Math.abs(z - a.z) < a.hz) return false;
    return true;
  };

  const forest = buildForest(terrain, index, avoid);
  group.add(forest.mesh);

  // rocks
  const rocks = [];
  {
    const count = 260;
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const rockMat = addRockDetail(new THREE.MeshLambertMaterial({ color: 0x8a857d, flatShading: true }), { moss: true, scale: 1.4 });
    addSeason(rockMat, 'rock');
    const mesh = new THREE.InstancedMesh(geo, rockMat, count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const e = new THREE.Euler();
    let placed = 0, tries = 0;
    while (placed < count && tries < count * 20) {
      tries++;
      const rr = Math.sqrt(rnd()) * (terrain.parkRadius + 200);
      const a = rnd() * Math.PI * 2;
      const x = terrain.cx + Math.cos(a) * rr, z = terrain.cz + Math.sin(a) * rr;
      if (!okSpot(x, z, 6)) continue;
      const sc = 0.6 + Math.pow(rnd(), 3) * 4;
      const y = terrain.heightAt(x, z);
      p.set(x, y - sc * 0.35, z);
      q.setFromEuler(e.set(rnd() * 3, rnd() * 3, rnd() * 3));
      s.set(sc * (0.8 + rnd() * 0.6), sc * (0.5 + rnd() * 0.4), sc * (0.8 + rnd() * 0.6));
      mesh.setMatrixAt(placed++, m.compose(p, q, s));
      rocks.push({ x, y, z, r: sc * 1.3 });
    }
    mesh.count = placed;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // simple clouds: clusters of flattened blobs, one merged mesh
  let blobClouds;
  {
    const parts = [];
    for (let i = 0; i < 34; i++) {
      const a = rnd() * Math.PI * 2, rr = 300 + rnd() * 1700;
      const cx = terrain.cx + Math.cos(a) * rr, cz = terrain.cz + Math.sin(a) * rr, cy = 230 + rnd() * 160;
      const blobs = 4 + Math.floor(rnd() * 5);
      for (let b = 0; b < blobs; b++) {
        const r = 18 + rnd() * 26;
        const g = new THREE.IcosahedronGeometry(r, 1);
        g.scale(1.4, 0.55, 1);
        g.translate(cx + (rnd() - 0.5) * 90, cy + (rnd() - 0.5) * 12, cz + (rnd() - 0.5) * 50);
        parts.push(g);
      }
    }
    const geo = mergeGeometries(parts);
    blobClouds = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x8a96a6, fog: false }));
    blobClouds.name = 'clouds-simple';
    group.add(blobClouds);
  }

  group.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
  return { group, forest, rocks, blobClouds };
}
