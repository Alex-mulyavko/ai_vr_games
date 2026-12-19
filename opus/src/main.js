import * as THREE from 'three';
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import { settings, GRAPHICS_OPTIONS, WORLD_OPTIONS, QUALITY_OPTIONS, COMFORT_OPTIONS, DEGRADE_ORDER } from './settings.js';
import { Track, RAIL_DROP } from './track/track.js';
import { TrackIndex } from './track/trackIndex.js';
import { buildTrackMeshes } from './track/trackMesh.js';
import { TrackExtras } from './track/trackExtras.js';
import { Terrain, WATER_LEVEL } from './world/terrain.js';
import { Atmosphere, PRESETS, buildScenery, HAS_COLOR_GRADE } from './world/environment.js';
import { Lake } from './world/water.js';
import { SoftClouds } from './world/clouds.js';
import { buildGrass } from './world/grass.js';
import { buildFoliageCards } from './world/foliageCards.js';
import { buildContactShadows } from './world/contactShadows.js';
import { WorldLife } from './world/life.js';
import { Landmarks } from './world/landmarks.js';
import { SkyFx } from './world/skyFx.js';
import { fxUniforms, updateFx } from './world/surfaceFx.js';
import { windUniforms, updateWind } from './world/wind.js';
import { buildStation, RIDE_NAME } from './world/station.js';
import { AirParticles, Emitter, SpeedLines } from './fx/particles.js';
import { RidePhysics, G } from './ride/physics.js';
import { Train, PLAYER_SEAT } from './ride/train.js';
import { RideAudio } from './audio/sound.js';
import { Vignette } from './ui/vignette.js';
import { Dashboard, InfoPanel } from './ui/hud.js';
import { SettingsMenu, buildDesktopSettings } from './ui/settingsMenu.js';
import { Controls } from './input/controls.js';

const TEMPOS = [0.6, 0.8, 1.0];
const PHYS_STEP = 1 / 240;
const COUNTDOWN = 3;
const HIRES_SCALE = 1.3;
const SEASONS = { summer: 0, autumn: 1, winter: 2 };

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local');
renderer.xr.setFoveation(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(80, window.innerWidth / window.innerHeight, 0.05, 6000);

// ---------------------------------------------------------------- world
const track = new Track();
const index = new TrackIndex(track);
const terrain = new Terrain(track, index);
const heightAt = (x, z) => terrain.heightAt(x, z);

const atmo = new Atmosphere(scene);
scene.add(terrain.buildMesh());
const lake = terrain.lake ? new Lake(terrain) : null;
if (lake) scene.add(lake.mesh);
const station = buildStation(track);
scene.add(station.group);
const trackGroup = buildTrackMeshes(track, index, heightAt);
scene.add(trackGroup);
const trackExtras = new TrackExtras(scene, track, trackGroup);
const landmarks = new Landmarks(scene, { terrain, index, track, station });   // before the forest
const scenery = buildScenery(terrain, index, [station.avoid]);
scene.add(scenery.group);
const foliage = buildFoliageCards(scenery.forest.items, index);
scene.add(foliage);
const softClouds = new SoftClouds({ x: terrain.cx, z: terrain.cz });
scene.add(softClouds.mesh);
const grass = buildGrass(terrain, index, [station.avoid]);
scene.add(grass);
const contact = buildContactShadows([
  ...scenery.forest.items,
  ...scenery.rocks,
  ...trackGroup.userData.feet,
  ...landmarks.contact,
  { x: station.avoid.x, z: station.info.zc, r: 5.5, sz: (station.info.L + 4) / 11 },
], heightAt);
scene.add(contact);
const life = new WorldLife(scene, { terrain, index, station, track });
const skyFx = new SkyFx(scene, camera, { terrain, forestItems: scenery.forest.items, index });
const air = new AirParticles(scene);
const spray = new Emitter(scene, { max: 320, gravity: -7, drag: 1.0 });
const dust = new Emitter(scene, { max: 220, gravity: 0.5, drag: 1.8 });
const sparks = new Emitter(scene, { max: 260, additive: true, gravity: -9.8, drag: 0.5 });
if (lake) lake.skipInReflection(grass, foliage, air.points, spray.points, dust.points, sparks.points, contact, skyFx.mist, skyFx.shafts);

// sky reflections (IBL): pre-filtered environment maps for every preset, made before any XR session
const envMaps = {};
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const skyClone = new THREE.Mesh(atmo.sky.geometry, atmo.sky.material);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(2500, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x4d6b35 }));
  ground.position.y = -30;
  envScene.add(skyClone, ground);
  for (const name of Object.keys(PRESETS)) {
    atmo.apply(name);
    ground.material.color.set(PRESETS[name].hemiGround).multiplyScalar(0.8);
    envMaps[name] = pmrem.fromScene(envScene, 0.02, 0.1, 5000).texture;
  }
  pmrem.dispose();
}

// ---------------------------------------------------------------- train + player rig
const train = new Train(scene);
const seat = new THREE.Group();    // recenter offset inside the lead car; controllers live here
seat.position.copy(PLAYER_SEAT);
train.lead.add(seat);
const shaker = new THREE.Group();  // camera shake (comfort option) between the seat and the head
seat.add(shaker);
shaker.add(camera);
const speedLines = new SpeedLines(camera);

const vignette = new Vignette(camera);
const dashboard = new Dashboard(train.lead, PLAYER_SEAT);
const panel = new InfoPanel(train.lead, PLAYER_SEAT);
const audio = new RideAudio();
const physics = new RidePhysics(track);

// spectator camera (desktop debugging)
const specCam = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 6000);
specCam.position.set(-120, 120, -80);
const orbit = new OrbitControls(specCam, renderer.domElement);
orbit.enabled = false;

// ---------------------------------------------------------------- state
const state = {
  phase: 'parked',        // parked | countdown | running
  countdown: 0,
  tempo: 2,
  horizonLock: false,
  spectator: false,
  stats: null,
  lastResults: null,
  gSmooth: 1,
  pendingHiRes: null,
  particles: true,
  shake: true,
  autoQuality: true,
  lowFpsTime: 0,
  autoCooldown: 0,
};

function newStats() {
  return { time: 0, maxV: 0, maxG: 1, minG: 1, airtime: 0, inversions: 0, inverted: false };
}

// ---------------------------------------------------------------- settings → effects
function applyToneMapping() {
  const on = settings.get('toneMapping');
  renderer.toneMapping = !on ? THREE.NoToneMapping
    : (settings.get('colorGrade') && HAS_COLOR_GRADE ? THREE.CustomToneMapping : THREE.ACESFilmicToneMapping);
  renderer.toneMappingExposure = on ? atmo.preset.exposure : 1;
}

function applyReflections() {
  const on = settings.get('reflections');
  scene.environment = on ? envMaps[settings.get('timeOfDay')] : null;
  scene.environmentIntensity = atmo.preset.envIntensity;
  trackGroup.userData.setPBR(on);
  // without an environment, fully metallic surfaces look black: tone metalness down
  train.cars.forEach((car) => car.traverse((o) => {
    const m = o.material;
    if (!m || !m.isMeshStandardMaterial) return;
    if (m.userData.baseMetal === undefined) m.userData.baseMetal = m.metalness;
    m.metalness = on ? m.userData.baseMetal : m.userData.baseMetal * 0.3;
  }));
}

function applyResolution(on) {
  // more pixels → more foveation at the edges to pay for them
  renderer.xr.setFoveation(on ? 1 : 0.6);
  if (renderer.xr.isPresenting) { state.pendingHiRes = on; return false; }
  renderer.xr.setFramebufferScaleFactor(on ? HIRES_SCALE : 1);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, on ? 2 : 1.25));
  return true;
}

atmo.onChange((p) => {
  fxUniforms.uNight.value = p.night || 0;
  if (lake) lake.applyPreset(p);
  softClouds.applyPreset(p);
  life.applyPreset(p);
  landmarks.applyPreset(p);
  skyFx.applyPreset(p);
  air.applyPreset(p);
  scenery.blobClouds.material.emissive.set(p.cloudShade).multiplyScalar(0.75);
  scenery.blobClouds.material.color.set(p.cloudLit);
});

settings.on('timeOfDay', (v) => { atmo.apply(v); applyToneMapping(); applyReflections(); });
settings.on('season', (v) => { fxUniforms.uSeason.value = SEASONS[v] ?? 0; });
settings.on('autoQuality', (v) => { state.autoQuality = v; });
settings.on('toneMapping', applyToneMapping);
settings.on('colorGrade', applyToneMapping);
settings.on('reflections', applyReflections);
settings.on('waterReflections', (v) => { if (lake) lake.setReflect(v); });
settings.on('atmosphere', (v) => atmo.setAerial(v));
settings.on('mist', (v) => skyFx.setMist(v));
settings.on('sunRays', (v) => skyFx.setRays(v));
settings.on('lensFlare', (v) => skyFx.setFlare(v));
settings.on('water', (v) => { if (lake) lake.setFancy(v); });
settings.on('grass', (v) => { grass.visible = v; });
settings.on('foliageCards', (v) => { foliage.visible = v; });
settings.on('wind', (v) => { windUniforms.uWindStrength.value = v ? 1 : 0; });
settings.on('terrainDetail', (v) => { terrain.detail.uDetail.value = v ? 1 : 0; });
settings.on('rockDetail', (v) => { fxUniforms.uRockDetail.value = v ? 1 : 0; });
settings.on('cloudShadows', (v) => { fxUniforms.uCloudShadow.value = v ? 1 : 0; });
settings.on('contactShadows', (v) => { contact.visible = v; });
settings.on('clouds', (v) => { softClouds.mesh.visible = v; scenery.blobClouds.visible = !v; });
settings.on('particles', (v) => { state.particles = v; air.points.visible = v; });
settings.on('leds', (v) => trackExtras.setLeds(v));
settings.on('hiRes', (v) => {
  if (!applyResolution(v)) panel.showToast('Чёткость: со следующего входа в VR', 2.5);
});
settings.on('farShadows', (v) => atmo.sun.setQuality(v));
settings.on('detailedTrain', (v) => { train.setDetailed(v); applyReflections(); });
settings.on('life', (v) => life.setVisible(v));
settings.on('speedLines', (v) => { speedLines.enabled = v; });
settings.on('shake', (v) => { state.shake = v; });

// ---------------------------------------------------------------- menu + controls
const toggleHorizon = () => {
  state.horizonLock = !state.horizonLock;
  return state.horizonLock;
};
const changeTempo = (d) => {
  state.tempo = d === 0 ? (state.tempo + 1) % TEMPOS.length : THREE.MathUtils.clamp(state.tempo + d, 0, TEMPOS.length - 1);
};
const optionItems = (options, section) => options.map((o, i) => ({
  label: o.label,
  section: i === 0 ? section : null,
  value: () => (o.choices ? settings.label(o.key) : settings.get(o.key)),
  activate: (d) => (o.choices ? settings.cycle(o.key, d || 1) : settings.toggle(o.key)),
}));

const menu = new SettingsMenu(train.lead, PLAYER_SEAT, [
  { label: 'Виньетка комфорта', section: 'Комфорт', value: () => vignette.levelName, activate: () => vignette.cycle() },
  { label: 'Без крена', value: () => state.horizonLock, activate: toggleHorizon },
  { label: 'Темп', value: () => `${Math.round(TEMPOS[state.tempo] * 100)}%`, activate: (d) => changeTempo(d) },
  { label: 'Звук', value: () => audio.enabled, activate: () => { audio.enabled = !audio.enabled; } },
  ...optionItems(COMFORT_OPTIONS),
  ...optionItems(WORLD_OPTIONS, 'Мир'),
  ...optionItems(QUALITY_OPTIONS, 'Качество'),
  ...optionItems(GRAPHICS_OPTIONS, 'Графика'),
]);
settings.on('*', () => menu.refresh());

const controls = new Controls(renderer, seat, camera, renderer.domElement, {
  select: () => (menu.open ? menu.activate(0) : startRide()),
  start: () => startRide(),
  menu: () => {
    const open = menu.toggle();
    if (open) panel.hide();
    else if (state.phase === 'parked') showStationPanel();
  },
  menuOpen: () => menu.open,
  menuMove: (d) => menu.move(d),
  menuActivate: (d) => menu.activate(d),
  vignette: () => { panel.showToast(`Виньетка: ${vignette.cycle()}`); menu.refresh(); },
  recenter: () => { recenter(); panel.showToast('Взгляд отцентрирован'); },
  horizon: () => { panel.showToast(`Без крена: ${toggleHorizon() ? 'вкл' : 'выкл'}`); menu.refresh(); },
  tempo: (d) => {
    changeTempo(d);
    panel.showToast(`Темп: ${Math.round(TEMPOS[state.tempo] * 100)}%`);
    menu.refresh();
  },
  mute: () => { audio.enabled = !audio.enabled; panel.showToast(audio.enabled ? 'Звук включён' : 'Звук выключен'); menu.refresh(); },
  spectator: () => {
    state.spectator = !state.spectator;
    orbit.enabled = state.spectator;
  },
});

function recenter() {
  if (!renderer.xr.isPresenting) {
    controls.lookYaw = 0; controls.lookPitch = 0;
    return;
  }
  // camera.position/quaternion hold the head pose relative to `seat`
  const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  seat.rotation.set(0, -e.y, 0);
  const off = camera.position.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -e.y);
  seat.position.copy(PLAYER_SEAT).sub(off);
}

function showStationPanel() {
  if (menu.open) return;
  const lines = [
    'Курок — старт,  гриф — настройки',
    'A / X — виньетка комфорта',
    'B / Y — отцентрировать взгляд',
    'Стик ↑↓ — темп,  нажатие стика — без крена',
  ];
  let highlight = 'Нажми курок, чтобы поехать!';
  if (state.lastResults) {
    const r = state.lastResults;
    lines.splice(0, 4,
      `Время: ${r.time.toFixed(0)} с    Макс. скорость: ${Math.round(r.maxV * 3.6)} км/ч`,
      `Перегрузка: ${r.maxG.toFixed(1)} G    Невесомость: ${r.minG.toFixed(1)} G`,
      `Airtime: ${r.airtime.toFixed(1)} с    Переворотов: ${r.inversions}`,
      'Курок — ещё раз!  Гриф — настройки',
    );
    highlight = 'Ещё круг?';
  }
  panel.show(state.lastResults ? 'Финиш!' : RIDE_NAME, lines, highlight);
}

function startRide() {
  audio.unlock();
  if (state.phase !== 'parked' || physics.state !== 'parked') return;
  if (menu.open) menu.toggle();
  state.phase = 'countdown';
  state.countdown = COUNTDOWN;
  state.lastBeep = COUNTDOWN + 1;
  state.stats = newStats();
}

// ---------------------------------------------------------------- per-frame helpers
const frame = Track.tmpFrame();
const fA = Track.tmpFrame(), fB = Track.tmpFrame();
const tmpV = new THREE.Vector3();
const leadPos = new THREE.Vector3();
const leadQuat = new THREE.Quaternion();
const camPos = new THREE.Vector3();
const carFrame = Track.tmpFrame();
const pE = new THREE.Vector3(), vE = new THREE.Vector3();

/** Vertical G felt by the rider (along track-up), from curvature and longitudinal acceleration. */
function verticalG(s, v, a) {
  const h = 1.5;
  track.frameAt(s - h, fA);
  track.frameAt(s + h, fB);
  track.frameAt(s, frame);
  tmpV.subVectors(fB.tan, fA.tan).multiplyScalar((v * v) / (2 * h)); // centripetal
  tmpV.addScaledVector(frame.tan, a);
  tmpV.y += G;
  return tmpV.dot(frame.up) / G;
}

function updateRide(dt) {
  if (state.phase === 'countdown') {
    state.countdown -= dt;
    const n = Math.ceil(state.countdown);
    if (n < state.lastBeep && n > 0) { state.lastBeep = n; audio.countdownTick(); controls.pulse(0.3, 60); }
    panel.show(String(Math.max(1, n)), ['Держись крепче!'], '');
    if (state.countdown <= 0) {
      audio.go();
      controls.pulse(0.8, 150);
      physics.start();
      state.phase = 'running';
      panel.hide();
    }
  }

  const s0 = physics.s;
  const wasHolding = physics.holding;
  if (state.phase === 'running') {
    let left = dt * TEMPOS[state.tempo];
    while (left > 1e-6) {
      const h = Math.min(PHYS_STEP, left);
      physics.step(h);
      left -= h;
      if (physics.state === 'parked') break;
    }
    if (wasHolding && !physics.holding) { audio.go(); controls.pulse(0.8, 150); }
    const st = state.stats;
    st.time += dt;
    st.maxV = Math.max(st.maxV, physics.v);
    if (physics.state === 'parked') {
      state.phase = 'parked';
      state.lastResults = st;
      showStationPanel();
    }
  }
  let ds = physics.s - s0;
  if (ds < -track.length / 2) ds += track.length;
  return ds;
}

/** Spray over water, dust over ground, sparks on the brakes and in hard turns. */
function emitParticles(v, dt) {
  if (!state.particles || state.phase !== 'running') return 0;
  let water = 0;
  const winter = fxUniforms.uSeason.value > 1.5;
  for (let i = 0; i < train.cars.length; i++) {
    track.frameAt(physics.s - i * 2.75, carFrame);
    const p = carFrame.pos;
    const railY = p.y - RAIL_DROP * carFrame.up.y;
    const overLake = lake && Math.hypot(p.x - terrain.lake.x, p.z - terrain.lake.z) < terrain.lake.r * 1.15;
    const overRiver = !overLake && terrain.riverDistance(p.x, p.z) < 6;
    const n = Math.min(4, Math.round(v * dt * 4));
    if ((overLake || overRiver) && !winter && railY - WATER_LEVEL < 7 && v > 8) {
      water = Math.max(water, 1 - (railY - WATER_LEVEL) / 7);
      for (let k = 0; k < n; k++) {
        const side = Math.random() < 0.5 ? -1 : 1;
        pE.set(p.x + carFrame.right.x * side * 1.2, WATER_LEVEL + 0.1, p.z + carFrame.right.z * side * 1.2);
        vE.copy(carFrame.right).multiplyScalar(side * (2 + Math.random() * 3)).addScaledVector(carFrame.tan, v * 0.25);
        vE.y = 3 + Math.random() * 4;
        spray.emit(pE, vE, { color: 0xe6f2fa, size: 0.35, life: 1.4, spread: 1.5 });
      }
    } else if (i === train.cars.length - 1 && v > 15) {
      const g = terrain.heightAt(p.x, p.z);
      if (railY - g < 4.5 && carFrame.up.y > 0.7) {
        for (let k = 0; k < n; k++) {
          pE.set(p.x + (Math.random() - 0.5) * 2, g + 0.2, p.z + (Math.random() - 0.5) * 2);
          vE.copy(carFrame.tan).multiplyScalar(v * 0.15);
          vE.y = 0.6 + Math.random();
          dust.emit(pE, vE, { color: winter ? 0xf4f6fa : 0xb29a74, size: 0.9, life: 2.2, spread: 1.2 });
        }
      }
    }
    // sparks at the wheels
    const braking = physics.zone === 'brake' && physics.a < -3 && v > 5;
    const hard = state.gSmooth > 4.3;
    if ((braking || hard) && Math.random() < (braking ? 0.9 : 0.5)) {
      const side = Math.random() < 0.5 ? -0.55 : 0.55;
      pE.copy(p).addScaledVector(carFrame.up, -RAIL_DROP).addScaledVector(carFrame.right, side);
      vE.copy(carFrame.tan).multiplyScalar(-v * 0.15).addScaledVector(carFrame.up, 1.5);
      sparks.emit(pE, vE, { color: braking ? 0xff9a30 : 0xffd060, size: 0.05, life: 0.45, spread: 3 });
    }
  }
  return water;
}

const shakeT = { t: 0 };
function updateShake(dt, v) {
  if (!state.shake || state.phase !== 'running') { shaker.position.set(0, 0, 0); return; }
  shakeT.t += dt;
  const t = shakeT.t;
  const launching = (physics.zone === 'launch' || physics.zone === 'relaunch' || physics.zone === 'booster') && physics.a > 2;
  const amp = 0.0012 * Math.min(1, v / 30) + (launching ? 0.006 : 0) + Math.min(0.006, Math.max(0, state.gSmooth - 3) * 0.0025);
  shaker.position.set(
    (Math.sin(t * 37.1) + Math.sin(t * 23.7)) * amp,
    (Math.sin(t * 41.3) + Math.sin(t * 17.9)) * amp,
    0,
  );
}

function autoQuality(dt, fps) {
  if (!state.autoQuality || !renderer.xr.isPresenting) return;
  const session = renderer.xr.getSession();
  const target = (session && session.frameRate) || 72;
  state.autoCooldown -= dt;
  state.lowFpsTime = fps < target * 0.88 ? state.lowFpsTime + dt : 0;
  if (state.lowFpsTime > 3 && state.autoCooldown <= 0) {
    const key = DEGRADE_ORDER.find((k) => settings.get(k) && k !== 'hiRes');
    if (!key) return;
    settings.set(key, false);
    const o = GRAPHICS_OPTIONS.find((x) => x.key === key);
    panel.showToast(`Авто-качество: выкл. «${o ? o.label : key}»`, 2.5);
    state.lowFpsTime = 0;
    state.autoCooldown = 5;
  }
}

// ---------------------------------------------------------------- loop
const clock = new THREE.Clock();
let fpsAcc = 0, fpsFrames = 0, fps = 72;
let hapticTimer = 0;
const showFps = new URLSearchParams(location.search).has('fps');

function onFrame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  fpsAcc += dt; fpsFrames++;
  if (fpsAcc > 0.5) { fps = fpsFrames / fpsAcc; fpsAcc = 0; fpsFrames = 0; }

  controls.poll(dt);
  const ds = updateRide(dt);

  // place train (lead car carries the player seat, dashboard, panel and menu)
  train.update(track, physics.s, frame, state.horizonLock);
  train.lead.updateMatrixWorld(true);
  leadQuat.setFromRotationMatrix(train.lead.matrixWorld);
  leadPos.setFromMatrixPosition(train.lead.matrixWorld);
  atmo.sun.follow(leadPos);

  // ride feedback
  const v = physics.v;
  const gz = state.phase === 'running' ? verticalG(physics.s, v, physics.a) : 1;
  state.gSmooth += (gz - state.gSmooth) * (1 - Math.exp(-dt * 8));
  if (state.phase === 'running') {
    const st = state.stats;
    st.maxG = Math.max(st.maxG, state.gSmooth);
    st.minG = Math.min(st.minG, state.gSmooth);
    if (state.gSmooth < 0.25) st.airtime += dt;
    track.frameAt(physics.s, frame);
    const inv = frame.up.y < -0.2;
    if (inv && !st.inverted) st.inversions++;
    st.inverted = inv;
    hapticTimer -= dt;
    if (hapticTimer <= 0 && v > 2) {
      hapticTimer = 0.11;
      controls.pulse(Math.min(0.35, 0.05 + v / 120 + Math.max(0, state.gSmooth - 2.5) * 0.15), 50);
    }
  }

  const sec = track.sectionAt(physics.s);
  audio.update(v, Math.max(0, ds), physics.zone, physics.a, sec.tunnel, dt);
  vignette.update(leadQuat, dt, v);
  updateShake(dt, v);

  // world animation
  updateFx(dt);
  updateWind(dt);
  if (lake) lake.update(dt);
  softClouds.update(dt);
  life.update(dt, { braking: physics.zone === 'brake' && physics.a < -2 && v > 4, cars: train.cars });
  landmarks.update(dt);
  trackExtras.update(dt, physics);
  camera.getWorldPosition(camPos);
  skyFx.update(dt, { dark: sec.tunnel });
  air.update(dt, camPos);
  let water = emitParticles(v, dt);
  spray.update(dt); dust.update(dt); sparks.update(dt);
  speedLines.update(dt, state.phase === 'running' ? v : 0);
  if (landmarks.waterfallInfo) {
    const w = landmarks.waterfallInfo;
    water = Math.max(water, 0.6 * (1 - Math.min(1, Math.hypot(leadPos.x - w.x, leadPos.z - w.z) / 140)));
  }
  audio.updateExtras({ v, ds: Math.max(0, ds), lift: physics.zone === 'lift', water, night: fxUniforms.uNight.value > 0.5, inTunnel: sec.tunnel, dt });
  autoQuality(dt, fps);

  let label;
  if (state.phase === 'running') {
    if (physics.holding) label = `Приготовься… ${Math.ceil(physics.holdT)}`;
    else label = { launch: 'ЗАПУСК!', booster: 'БУСТЕР!', brake: 'Торможение', lift: 'Цепной подъём', relaunch: 'ЗАПУСК!' }[physics.zone] || '';
  } else label = state.phase === 'countdown' ? 'Приготовься' : 'Станция';
  if (showFps) label = `${Math.round(fps)} fps`;
  dashboard.draw(v * 3.6, state.gSmooth, label);
  panel.update(dt);

  controls.applyDesktopLook();
  if (state.spectator && !renderer.xr.isPresenting) {
    orbit.target.copy(leadPos);
    orbit.update();
    renderer.render(scene, specCam);
  } else {
    renderer.render(scene, camera);
  }
}

// ---------------------------------------------------------------- startup
train.update(track, physics.s, frame, false);
showStationPanel();

renderer.xr.addEventListener('sessionstart', () => {
  audio.unlock();
  const session = renderer.xr.getSession();
  // prefer 90 Hz on Quest when available
  if (session && session.supportedFrameRates && session.updateTargetFrameRate) {
    const rates = Array.from(session.supportedFrameRates);
    if (rates.includes(90)) session.updateTargetFrameRate(90).catch(() => {});
  }
  seat.position.copy(PLAYER_SEAT);
  seat.rotation.set(0, 0, 0);
  camera.rotation.set(0, 0, 0);
  setTimeout(recenter, 400);
});
renderer.xr.addEventListener('sessionend', () => {
  seat.position.copy(PLAYER_SEAT);
  seat.rotation.set(0, 0, 0);
  camera.position.set(0, 0, 0);
  if (state.pendingHiRes !== null) { applyResolution(state.pendingHiRes); state.pendingHiRes = null; }
});

const vrButton = VRButton.createButton(renderer);
document.getElementById('vr-slot').appendChild(vrButton);
buildDesktopSettings(document.getElementById('overlay'), [
  ['Мир', WORLD_OPTIONS], ['Качество', QUALITY_OPTIONS], ['Графика', GRAPHICS_OPTIONS], ['Комфорт', COMFORT_OPTIONS],
], settings);
document.addEventListener('pointerdown', () => audio.unlock(), { once: true });
document.addEventListener('keydown', () => audio.unlock(), { once: true });

window.addEventListener('resize', () => {
  camera.aspect = specCam.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  specCam.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

document.body.classList.add('ready');
renderer.setAnimationLoop(onFrame);

// debug handle
window.coaster = { track, physics, state, scene, camera, renderer, settings };
