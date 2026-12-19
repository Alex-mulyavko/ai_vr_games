// Атмосфера: небо, солнце/луна, звёзды, свет, туман с дымкой в низинах,
// облака, вода и время суток.

import * as THREE from 'three';
import { rng } from './geo.js';
import { WORLD_CX, WORLD_CZ, WATER_Y, groundHeight } from './terrain.js';

export const TIMES = ['day', 'sunset', 'night'];
export const TIME_LABELS = { day: 'День', sunset: 'Закат', night: 'Ночь' };
export const WEATHERS = ['clear', 'fog', 'rain', 'storm'];
export const WEATHER_LABELS = { clear: 'Ясно', fog: 'Туман', rain: 'Дождь', storm: 'Гроза' };

// погода меняет освещение, заданное временем суток
const WEATHER = {
  clear: { grey: 0, sun: 1, hemi: 1, rain: 0 },
  fog: { grey: 0.6, sun: 0.55, hemi: 0.95, rain: 0, fogNear: 15, fogFar: 240 },
  rain: { grey: 0.65, sun: 0.4, hemi: 0.8, rain: 1, fogNear: 40, fogFar: 460 },
  storm: { grey: 0.85, dark: 0.5, sun: 0.2, hemi: 0.62, rain: 1.7, fogNear: 35, fogFar: 380, lightning: true },
};

const PRESETS = {
  day: {
    top: 0x2f74d0, horizon: 0xcfe6fa, sunDir: [0.45, 0.8, 0.35],
    sunColor: 0xfff1d6, sunIntensity: 2.3, disc: 0xfff6dd, glow: 0.18,
    hemiSky: 0xe6f3ff, hemiGround: 0x6f8f55, hemiIntensity: 1.7,
    fogNear: 220, fogFar: 900, stars: 0, exposure: 1.0,
    cloud: 0xffffff, cloudGlow: 0xa9b6c6, water: 0x1f5f8f, shallow: 0x55c4c2, foam: 0xffffff, bed: 0xcbb983, shadow: 0.4, night: 0, band: 0, moon: 0, sil: 0x2f4a33,
  },
  sunset: {
    top: 0x29356f, horizon: 0xffab73, sunDir: [-0.86, 0.13, -0.22],
    sunColor: 0xff9550, sunIntensity: 2.1, disc: 0xffd9a0, glow: 0.55,
    hemiSky: 0xffc3a0, hemiGround: 0x4f4458, hemiIntensity: 0.95,
    fogNear: 150, fogFar: 800, stars: 0.12, exposure: 1.05,
    cloud: 0xffc9a6, cloudGlow: 0x8a4a52, water: 0x3a3558, shallow: 0x8f7a8c, foam: 0xffdcc4, bed: 0x9c7a64, shadow: 0.3, night: 0.6, band: 0.9, moon: 0, sil: 0x2a2530,
  },
  night: {
    top: 0x040817, horizon: 0x1b2a4d, sunDir: [0.3, 0.72, -0.42],
    sunColor: 0x9db8ff, sunIntensity: 0.6, disc: 0xe8eeff, glow: 0.08,
    hemiSky: 0x40528a, hemiGround: 0x0e131d, hemiIntensity: 0.6,
    fogNear: 120, fogFar: 700, stars: 1, exposure: 1.1,
    cloud: 0x2c3a5e, cloudGlow: 0x141c33, water: 0x0a1428, shallow: 0x16324c, foam: 0x6c7da6, bed: 0x1a2230, shadow: 0.2, night: 1, band: 0, moon: 1, sil: 0x05080d,
  },
};

/**
 * Туман three.js зависит только от расстояния. Заменяем его шейдерные вставки:
 * добавляется дымка, которая гуще в низинах и редеет с высотой.
 */
export function patchFog() {
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying float vFogHeight;
#endif`;
  C.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogHeight = cameraPosition.y + dot( viewMatrix[ 1 ].xyz, mvPosition.xyz );
#endif`;
  C.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying float vFogHeight;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;
  C.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  float haze = ( 1.0 - smoothstep( -2.0, 40.0, vFogHeight ) ) * smoothstep( 30.0, 420.0, vFogDepth ) * 0.4;
  fogFactor = clamp( fogFactor + haze * ( 1.0 - fogFactor ), 0.0, 1.0 );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.12, 'rgba(255,255,255,0.75)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createEnvironment(scene, renderer) {
  const center = new THREE.Vector3(WORLD_CX, 0, WORLD_CZ);
  const sunDir = new THREE.Vector3();
  const listeners = [];

  scene.fog = new THREE.Fog(0xffffff, 200, 900);
  scene.background = new THREE.Color();

  const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -26;
  sun.shadow.camera.right = 26;
  sun.shadow.camera.top = 26;
  sun.shadow.camera.bottom = -26;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 140;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  // --- небо ---
  const skyUniforms = {
    top: { value: new THREE.Color() },
    horizon: { value: new THREE.Color() },
    disc: { value: new THREE.Color() },
    sunDir: { value: sunDir },
    glow: { value: 0.2 },
    stars: { value: 0 },
    band: { value: 0 },
    bandColor: { value: new THREE.Color(0xff6a3a) },
    moon: { value: 0 },
    flash: { value: 0 },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top;
        uniform vec3 horizon;
        uniform vec3 disc;
        uniform vec3 sunDir;
        uniform float glow;
        uniform float stars;
        uniform float band;
        uniform vec3 bandColor;
        uniform float moon;
        uniform float flash;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          vec3 col = mix(horizon, top, pow(h, 0.55));
          float s = max(dot(d, sunDir), 0.0);
          // ореол: широкий и узкий
          // закат: тёплая полоса у горизонта со стороны солнца
          float az = max(dot(normalize(d.xz + 1e-5), normalize(sunDir.xz + 1e-5)), 0.0);
          col = mix(col, bandColor, pow(az, 3.0) * pow(1.0 - h, 6.0) * band);
          // ореол: широкий и узкий
          col += disc * (pow(s, 6.0) * glow + pow(s, 60.0) * glow * 1.4);
          if (moon > 0.5) {
            // луна с фазой: диск минус сдвинутый диск тени
            vec3 mr = normalize(cross(sunDir, vec3(0.0, 1.0, 0.0)));
            vec3 mu = cross(mr, sunDir);
            vec2 q = vec2(dot(d, mr), dot(d, mu)) / 0.045;
            float inside = (1.0 - smoothstep(0.9, 1.0, length(q))) * step(0.0, dot(d, sunDir));
            float lit = smoothstep(0.85, 1.05, length(q - vec2(0.42, 0.12)));
            col = mix(col, disc * (0.12 + 1.0 * lit), inside);
          } else {
            col += disc * smoothstep(0.99925, 0.99965, s) * 1.5;
          }
          if (stars > 0.0) {
            vec3 p = d * 170.0;
            vec3 c = floor(p);
            float r = fract(sin(dot(c, vec3(127.1, 311.7, 74.7))) * 43758.5453);
            float st = step(0.9965, r) * (1.0 - smoothstep(0.15, 0.5, length(fract(p) - 0.5)));
            col += vec3(0.9, 0.95, 1.0) * st * stars * (0.4 + 0.6 * fract(r * 91.7)) * smoothstep(0.02, 0.25, d.y);
          }
          col += vec3(flash); // вспышка молнии
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.position.copy(center);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  // --- блик солнца: мягкое свечение, которое прячется за рельефом ---
  const flare = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture(),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      transparent: true,
    }),
  );
  flare.scale.setScalar(520);
  scene.add(flare);

  // --- облака ---
  const rand = rng(99);
  const puffs = [];
  for (let k = 0; k < 34; k++) {
    const ang = rand() * Math.PI * 2;
    const rad = 250 + rand() * 900;
    const cy = 150 + rand() * 110;
    const size = 16 + rand() * 22;
    const count = 3 + Math.floor(rand() * 3);
    for (let j = 0; j < count; j++) {
      puffs.push({
        x: Math.cos(ang) * rad + (j - count / 2) * size * 0.8 + rand() * 6,
        y: cy + rand() * size * 0.25,
        z: Math.sin(ang) * rad + (rand() - 0.5) * size * 0.8,
        sx: size * (0.7 + rand() * 0.5),
        sy: size * (0.35 + rand() * 0.2),
        sz: size * (0.6 + rand() * 0.4),
      });
    }
  }
  const cloudMat = new THREE.MeshLambertMaterial({ flatShading: true, fog: false });
  const cloudMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), cloudMat, puffs.length);
  const m = new THREE.Matrix4();
  puffs.forEach((p, i) => {
    m.makeScale(p.sx, p.sy, p.sz).setPosition(p.x, p.y, p.z);
    cloudMesh.setMatrixAt(i, m);
  });
  cloudMesh.frustumCulled = false;
  const clouds = new THREE.Group();
  clouds.position.copy(center);
  clouds.add(cloudMesh);
  scene.add(clouds);

  // --- вода: отражение неба по Френелю, рябь и солнечная дорожка; у берега —
  //     просвечивающее дно, бирюзовое мелководье и набегающая пена ---
  const WATER_SIZE = 820;
  const SHORE_RES = 1024;
  // карта глубин: по ней шейдер знает, где берег (корень из глубины — точнее у кромки)
  const depthData = new Uint8Array(SHORE_RES * SHORE_RES * 2);
  for (let j = 0; j < SHORE_RES; j++) {
    const z = WORLD_CZ - WATER_SIZE / 2 + ((j + 0.5) / SHORE_RES) * WATER_SIZE;
    for (let i = 0; i < SHORE_RES; i++) {
      const x = WORLD_CX - WATER_SIZE / 2 + ((i + 0.5) / SHORE_RES) * WATER_SIZE;
      const gh = groundHeight(x, z);
      const d = Math.min(1, Math.max(0, (WATER_Y - gh) / 4));
      const land = Math.min(1, Math.max(0, (gh - WATER_Y) / 40)); // высота берега — для силуэтов в отражении
      depthData[(j * SHORE_RES + i) * 2] = Math.round(Math.sqrt(d) * 255);
      depthData[(j * SHORE_RES + i) * 2 + 1] = Math.round(Math.sqrt(land) * 255);
    }
  }
  const shoreMap = new THREE.DataTexture(depthData, SHORE_RES, SHORE_RES, THREE.RGFormat, THREE.UnsignedByteType);
  shoreMap.minFilter = shoreMap.magFilter = THREE.LinearFilter;
  shoreMap.needsUpdate = true;
  const wakeUniform = [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector4());
  const waterUniforms = {
    time: { value: 0 },
    sil: { value: new THREE.Color() },
    wake: { value: wakeUniform },
    top: skyUniforms.top,
    horizon: skyUniforms.horizon,
    disc: skyUniforms.disc,
    sunDir: skyUniforms.sunDir,
    deep: { value: new THREE.Color() },
    shallow: { value: new THREE.Color() },
    foam: { value: new THREE.Color() },
    bed: { value: new THREE.Color() },
    shoreMap: { value: shoreMap },
    shoreOrigin: { value: new THREE.Vector2(WORLD_CX - WATER_SIZE / 2, WORLD_CZ - WATER_SIZE / 2) },
    shoreSize: { value: WATER_SIZE },
    fogColor: { value: new THREE.Color() },
    fogNear: { value: 200 },
    fogFar: { value: 900 },
  };
  const waterGeo = new THREE.PlaneGeometry(WATER_SIZE, WATER_SIZE);
  waterGeo.rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(
    waterGeo,
    new THREE.ShaderMaterial({
      uniforms: waterUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        varying float vDepth;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          vec4 mv = viewMatrix * w;
          vDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float time;
        uniform vec3 top;
        uniform vec3 horizon;
        uniform vec3 disc;
        uniform vec3 sunDir;
        uniform vec3 deep;
        uniform vec3 shallow;
        uniform vec3 foam;
        uniform vec3 bed;
        uniform sampler2D shoreMap;
        uniform vec2 shoreOrigin;
        uniform float shoreSize;
        uniform vec3 sil;
        uniform vec4 wake[6];
        uniform vec3 fogColor;
        uniform float fogNear;
        uniform float fogFar;
        varying vec3 vWorld;
        varying float vDepth;
        void main() {
          vec2 p = vWorld.xz;
          float t = time;
          float sd = texture2D(shoreMap, (p - shoreOrigin) / shoreSize).r;
          float depth = sd * sd * 4.0; // глубина в метрах, 0 — кромка
          vec2 g = 0.07 * vec2(cos(p.x * 0.9 + t * 1.1), cos(p.y * 1.1 - t * 0.9));
          g += 0.05 * vec2(cos(p.x * 2.3 - p.y * 1.1 + t * 1.7), cos(p.y * 2.7 + p.x * 0.7 + t * 1.3));
          g += 0.035 * vec2(cos((p.x + p.y) * 4.1 + t * 2.3), cos((p.x - p.y) * 3.7 - t * 2.1));
          g *= 1.0 - smoothstep(30.0, 260.0, vDepth); // вдали рябь сливается
          g *= 0.3 + 0.7 * smoothstep(0.0, 1.2, depth); // на мелководье вода спокойнее
          vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
          vec3 v = normalize(cameraPosition - vWorld);
          float fres = 0.1 + 0.9 * pow(1.0 - max(dot(n, v), 0.0), 3.0);
          vec3 r = reflect(-v, n);
          vec3 sky = mix(horizon, top, pow(max(r.y, 0.0), 0.55));
          // силуэты берега и гор: идём вдоль отражённого луча и смотрим, не упирается ли он в рельеф
          vec2 rd = normalize(r.xz + 1e-5);
          float rise = r.y / max(length(r.xz), 1e-3);
          float hit = 0.0;
          for (int k = 1; k <= 4; k++) {
            float t = float(k * k) * 6.0;
            float lh = texture2D(shoreMap, (p + rd * t - shoreOrigin) / shoreSize).g;
            hit = max(hit, step(rise * t, lh * lh * 40.0 - 0.3));
          }
          sky = mix(sky, sil, hit * 0.85);
          float sp = pow(max(dot(r, sunDir), 0.0), 220.0);
          // цвет толщи: бирюза у берега, тёмная глубина; на самой мели видно дно
          vec3 body = mix(shallow, deep, smoothstep(0.1, 2.4, depth));
          body = mix(bed, body, 0.25 + 0.75 * smoothstep(0.0, 0.8, depth));
          vec3 col = mix(body, sky, fres * (0.3 + 0.7 * smoothstep(0.0, 0.6, depth))) + disc * sp * 1.4;
          // пена: неровная кромка и полосы волн, набегающие на берег
          float nz = sin(p.x * 1.7 + t * 0.6) * sin(p.y * 1.3 - t * 0.5);
          float edge = 1.0 - smoothstep(0.03, 0.2 + 0.08 * nz, depth);
          float band = smoothstep(0.72, 1.0, sin(depth * 8.0 + t * 1.5 + nz * 1.6)) * (1.0 - smoothstep(0.2, 1.3, depth));
          float foamK = clamp(edge * 0.9 + band * 0.55, 0.0, 1.0) * (1.0 - 0.6 * smoothstep(120.0, 320.0, vDepth));
          // расходящиеся круги и пена за поездом
          for (int k = 0; k < 6; k++) {
            vec4 w = wake[k];
            float dd = length(p - w.xy);
            float ring = 1.0 - smoothstep(0.0, 0.45, abs(dd - w.z));
            float churn = 1.0 - smoothstep(0.0, max(w.z * 0.5, 0.01), dd);
            foamK = max(foamK, (ring * 0.75 + churn * 0.4) * w.w);
          }
          col = mix(col, foam, foamK);
          col = mix(col, fogColor, smoothstep(fogNear, fogFar, vDepth));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  water.position.set(WORLD_CX, WATER_Y, WORLD_CZ);
  scene.add(water);

  let baseHemi = 1;
  let flash = 0;
  let nextBolt = 3;
  const env = {
    time: 'day',
    weather: 'clear',
    bolts: 0, // счётчик молний — по нему main.js включает гром
    preset: PRESETS.day,
    sun,
    sunDir,
    /** cb(preset, name) вызывается при смене времени суток (и сразу при подписке). */
    onChange(cb) {
      listeners.push(cb);
      cb(env.preset, env.time);
    },
    /** Пересчитывает всё освещение из времени суток и погоды. */
    apply() {
      const base = PRESETS[env.time];
      const w = WEATHER[env.weather];
      // пасмурное небо: цвета уходят в серый, ночью — в тёмно-серый
      const grey = new THREE.Color(0x97a3b0).multiplyScalar((1 - (w.dark || 0)) * (1 - 0.8 * base.night));
      const top = new THREE.Color(base.top).lerp(grey, w.grey);
      const horizon = new THREE.Color(base.horizon).lerp(grey, w.grey);
      const clear = 1 - w.grey;
      const p = {
        ...base,
        rain: w.rain,
        lightning: !!w.lightning,
        shadow: base.shadow * clear,
        sunIntensity: base.sunIntensity * w.sun,
        hemiIntensity: base.hemiIntensity * w.hemi,
        fogNear: w.fogNear || base.fogNear,
        fogFar: w.fogFar || base.fogFar,
        mist: Math.max(base.night * 0.32, w.grey * 0.5), // дымка над водой
        shafts: (1 - base.night * 0.6) * clear, // лучи света сквозь кроны
      };
      env.preset = p;
      baseHemi = p.hemiIntensity;
      sunDir.set(p.sunDir[0], p.sunDir[1], p.sunDir[2]).normalize();
      skyUniforms.top.value.copy(top);
      skyUniforms.horizon.value.copy(horizon);
      skyUniforms.disc.value.set(p.disc).multiplyScalar(0.25 + 0.75 * clear);
      skyUniforms.glow.value = p.glow * clear;
      skyUniforms.stars.value = p.stars * clear;
      skyUniforms.band.value = p.band * clear;
      skyUniforms.moon.value = p.moon;
      scene.fog.color.copy(horizon);
      scene.fog.near = p.fogNear;
      scene.fog.far = p.fogFar;
      scene.background.copy(horizon);
      hemi.color.set(p.hemiSky).lerp(grey, w.grey * 0.6);
      hemi.groundColor.set(p.hemiGround);
      hemi.intensity = p.hemiIntensity;
      sun.color.set(p.sunColor).lerp(grey, w.grey * 0.7);
      sun.intensity = p.sunIntensity;
      cloudMat.color.set(p.cloud).lerp(grey, w.grey * 0.8);
      cloudMat.emissive.set(p.cloudGlow).lerp(grey, w.grey * 0.5).multiplyScalar(1 - 0.4 * w.grey);
      waterUniforms.deep.value.set(p.water).lerp(grey, w.grey * 0.35);
      waterUniforms.shallow.value.set(p.shallow).lerp(grey, w.grey * 0.4);
      waterUniforms.foam.value.set(p.foam);
      waterUniforms.bed.value.set(p.bed);
      waterUniforms.sil.value.set(p.sil);
      waterUniforms.fogColor.value.copy(horizon);
      waterUniforms.fogNear.value = p.fogNear;
      waterUniforms.fogFar.value = p.fogFar;
      flare.material.color.set(p.disc).multiplyScalar((env.time === 'night' ? 0.25 : 0.8) * clear);
      flare.position.copy(center).addScaledVector(sunDir, 1500);
      renderer.toneMappingExposure = p.exposure;
      for (const cb of listeners) cb(p, env.time);
    },
    set(name) {
      env.time = PRESETS[name] ? name : 'day';
      env.apply();
    },
    setWeather(name) {
      env.weather = WEATHER[name] ? name : 'clear';
      env.apply();
    },
    /** Следы на воде: список { x, z, age }. */
    setWake(list) {
      for (let k = 0; k < 6; k++) {
        const w = list[k];
        if (w) wakeUniform[k].set(w.x, w.z, 0.8 + w.age * 2.2, Math.max(0, 1 - w.age / 5));
        else wakeUniform[k].set(0, 0, 0, 0);
      }
    },
    /** Свет и карта теней следуют за вагонеткой; в грозу сверкают молнии. */
    update(dt, time, focus) {
      waterUniforms.time.value = time;
      clouds.rotation.y += dt * 0.004;
      sun.target.position.copy(focus);
      sun.position.copy(focus).addScaledVector(sunDir, 60);
      if (env.preset.lightning) {
        nextBolt -= dt;
        if (nextBolt <= 0) {
          nextBolt = 3.5 + Math.random() * 7;
          flash = 1;
          env.bolts++;
        }
      }
      if (flash > 0 || skyUniforms.flash.value > 0) {
        // двойная вспышка: яркий всплеск, провал и ещё один послабее
        const f = flash > 0.75 ? 1 : flash > 0.6 ? 0.15 : flash > 0.45 ? 0.7 : flash * 0.6;
        flash = Math.max(0, flash - dt * 2.2);
        const k = flash > 0 ? f : 0;
        skyUniforms.flash.value = k * 0.55;
        hemi.intensity = baseHemi + k * 3.5;
      }
    },
  };
  env.apply();
  return env;
}
