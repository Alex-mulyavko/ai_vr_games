import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createGame } from './game.js';
import { TIMES, TIME_LABELS, WEATHERS, WEATHER_LABELS } from './env.js';
import { LAYOUTS } from './track.js';
import { EYE_HEIGHT } from './cart.js';
import { CoasterAudio } from './audio.js';

// ---------- настройки ----------
const SETTINGS_KEY = 'fable-coaster-settings';
const settings = { time: 'day', weather: 'clear', layout: 'extreme', vignette: true, shake: true, shadows: false, bloom: true };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'));
} catch {
  /* настройки по умолчанию */
}
if (!TIMES.includes(settings.time)) settings.time = 'day';
if (!WEATHERS.includes(settings.weather)) settings.weather = 'clear';
if (!LAYOUTS[settings.layout]) settings.layout = 'extreme';
const saveSettings = () => {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* приватный режим — не страшно */
  }
};

// ---------- рендерер ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(1);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 4500);

// ---------- содержимое ----------
const game = createGame({ scene, camera, renderer, settings });
const { track, ride, env, cart } = game;
const audio = new CoasterAudio();

// ---------- время суток, тени, постобработка ----------
function setTime(name) {
  settings.time = name;
  game.setTime(name);
  saveSettings();
  refreshSettingsUi();
}
function setWeather(name) {
  settings.weather = name;
  game.setWeather(name);
  saveSettings();
  refreshSettingsUi();
}
function cycleTime() {
  setTime(TIMES[(TIMES.indexOf(settings.time) + 1) % TIMES.length]);
}

const applyShadows = () => game.applyShadows(settings.shadows);

// Bloom работает только на обычном экране: в WebXR three.js рисует сразу в
// буфер шлема. В шлеме его заменяют ореолы фонарей и тональная коррекция.
let composer = null;
function buildComposer() {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.32, 0.55, 0.92));
  composer.addPass(new OutputPass());
}

// ---------- обзор мышью (режим без шлема) ----------
let yaw = 0;
let pitch = 0;
let dragging = false;
function applyDesktopCamera() {
  camera.position.set(0, EYE_HEIGHT, 0);
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
}
applyDesktopCamera();
renderer.domElement.addEventListener('pointerdown', (e) => {
  dragging = true;
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointerup', () => (dragging = false));
renderer.domElement.addEventListener('pointercancel', () => (dragging = false));
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!dragging || renderer.xr.isPresenting) return;
  yaw -= e.movementX * 0.004;
  pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.004, -1.4, 1.4);
  applyDesktopCamera();
});

// ---------- интерфейс ----------
const $ = (id) => document.getElementById(id);
const overlay = $('overlay');
const vrButton = $('enter-vr');
const status = $('status');
const hud = $('hud');
const hudSpeed = $('hud-speed');

function refreshUi() {
  const presenting = renderer.xr.isPresenting;
  overlay.classList.toggle('hidden', presenting || ride.state !== 'idle');
  hud.classList.toggle('hidden', presenting || ride.state === 'idle');
}
function refreshSettingsUi() {
  for (const b of document.querySelectorAll('[data-time]')) {
    b.classList.toggle('active', b.dataset.time === settings.time);
  }
  for (const b of document.querySelectorAll('[data-weather]')) {
    b.classList.toggle('active', b.dataset.weather === settings.weather);
  }
  for (const b of document.querySelectorAll('[data-layout]')) {
    b.classList.toggle('active', b.dataset.layout === settings.layout);
  }
  $('opt-shake').checked = settings.shake;
  $('opt-vignette').checked = settings.vignette;
  $('opt-shadows').checked = settings.shadows;
  $('opt-bloom').checked = settings.bloom;
}
for (const name of TIMES) {
  const b = document.createElement('button');
  b.textContent = TIME_LABELS[name];
  b.dataset.time = name;
  b.addEventListener('click', () => setTime(name));
  $('time-buttons').appendChild(b);
}
for (const name of WEATHERS) {
  const b = document.createElement('button');
  b.textContent = WEATHER_LABELS[name];
  b.dataset.weather = name;
  b.addEventListener('click', () => setWeather(name));
  $('weather-buttons').appendChild(b);
}
for (const name of Object.keys(LAYOUTS)) {
  const b = document.createElement('button');
  b.textContent = LAYOUTS[name];
  b.dataset.layout = name;
  b.addEventListener('click', () => {
    if (settings.layout === name) return;
    settings.layout = name;
    saveSettings();
    location.reload(); // трасса и весь мир строятся заново
  });
  $('layout-buttons').appendChild(b);
}
$('opt-shake').addEventListener('change', (e) => {
  settings.shake = e.target.checked;
  saveSettings();
});
$('opt-vignette').addEventListener('change', (e) => {
  settings.vignette = e.target.checked;
  saveSettings();
});
$('opt-shadows').addEventListener('change', (e) => {
  settings.shadows = e.target.checked;
  applyShadows();
  saveSettings();
});
$('opt-bloom').addEventListener('change', (e) => {
  settings.bloom = e.target.checked;
  saveSettings();
});

function startRide() {
  audio.init();
  if (ride.state !== 'idle') return;
  if (renderer.xr.isPresenting) cart.recenter(camera);
  if (ride.start()) {
    audio.ding(true);
    refreshUi();
  }
}
ride.onFinish = () => {
  audio.ding(false);
  refreshUi();
};

$('start-ride').addEventListener('click', startRide);
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'Enter') {
    e.preventDefault();
    startRide();
  } else if (e.code === 'KeyT') {
    cycleTime();
  } else if (e.code === 'KeyG') {
    setWeather(WEATHERS[(WEATHERS.indexOf(settings.weather) + 1) % WEATHERS.length]);
  } else if (e.code === 'KeyV') {
    settings.vignette = !settings.vignette;
    saveSettings();
    refreshSettingsUi();
  }
});

// ---------- WebXR ----------
const SESSION_INIT = {
  requiredFeatures: ['local-floor'],
  optionalFeatures: ['hand-tracking'],
};
let xrSession = null;
let recenterFrames = 0;

async function setupVrButton() {
  if (!navigator.xr) {
    status.textContent = window.isSecureContext
      ? 'WebXR в этом браузере недоступен — можно прокатиться без шлема.'
      : 'Для VR откройте страницу по HTTPS в браузере шлема.';
    return;
  }
  let supported = false;
  try {
    supported = await navigator.xr.isSessionSupported('immersive-vr');
  } catch {
    supported = false;
  }
  if (!supported) {
    status.textContent = 'VR-шлем не найден — можно прокатиться без него.';
    return;
  }
  vrButton.classList.remove('hidden');
  vrButton.addEventListener('click', async () => {
    audio.init();
    if (xrSession) return;
    try {
      const session = await navigator.xr.requestSession('immersive-vr', SESSION_INIT);
      await renderer.xr.setSession(session);
    } catch (err) {
      status.textContent = 'Не удалось войти в VR: ' + err.message;
    }
  });
}
setupVrButton();

renderer.xr.addEventListener('sessionstart', () => {
  xrSession = renderer.xr.getSession();
  // Quest 3 умеет 90 Гц; просим максимум из 72/90
  const rates = xrSession.supportedFrameRates;
  if (rates && xrSession.updateTargetFrameRate) {
    const target = Array.from(rates).filter((r) => r <= 90).pop();
    if (target) xrSession.updateTargetFrameRate(target).catch(() => {});
  }
  recenterFrames = 30; // усадить пассажира, когда появятся первые позы головы
  refreshUi();
});
renderer.xr.addEventListener('sessionend', () => {
  xrSession = null;
  cart.resetOrigin();
  applyDesktopCamera();
  refreshUi();
});

for (const i of [0, 1]) {
  const controller = renderer.xr.getController(i);
  controller.addEventListener('selectstart', startRide); // триггер или щипок
  controller.addEventListener('squeezestart', cycleTime); // боковая кнопка
  cart.origin.add(controller);
  cart.attachGrip(renderer.xr.getControllerGrip(i));
}

// кнопка A / X переключает виньетку
let comfortHeld = false;
function pollButtons() {
  if (!xrSession) return;
  let pressed = false;
  for (const src of xrSession.inputSources) {
    const b = src.gamepad && src.gamepad.buttons[4];
    if (b && b.pressed) pressed = true;
  }
  if (pressed && !comfortHeld) {
    settings.vignette = !settings.vignette;
    saveSettings();
    refreshSettingsUi();
    pulse(0.4, 40);
  }
  comfortHeld = pressed;
}

// ---------- вибрация контроллеров ----------
function pulse(intensity, ms) {
  if (!xrSession) return;
  for (const src of xrSession.inputSources) {
    const act = src.gamepad && src.gamepad.hapticActuators && src.gamepad.hapticActuators[0];
    if (act && act.pulse) act.pulse(intensity, ms).catch(() => {});
  }
}
audio.onChainClick = () => pulse(0.25, 25);
let hapticTimer = 0;
function updateHaptics(dt) {
  hapticTimer -= dt;
  if (hapticTimer > 0) return;
  hapticTimer = 0.1;
  if (ride.braking) pulse(0.5, 100);
  else if (ride.boosting) pulse(0.6, 100);
  else if (ride.zone === 'hold') pulse(0.15, 100);
  else if (ride.zone === 'free' && ride.v > 12) pulse(Math.min(0.45, (ride.v - 12) / 38), 100);
}

// ---------- цикл ----------
let lastTime = 0;
let hudTimer = 0;
let heardBolts = 0;
let heardPops = 0;
renderer.setAnimationLoop((time) => {
  const dt = Math.min(Math.max((time - lastTime) / 1000, 0), 0.05);
  lastTime = time;
  const presenting = renderer.xr.isPresenting;

  if (recenterFrames > 0 && presenting && --recenterFrames === 0 && ride.state === 'idle') {
    cart.recenter(camera);
  }
  pollButtons();
  game.update(dt, presenting);

  const running = ride.state === 'running';
  audio.update(dt, ride, {
    tunnel: running && track.inRegion('tunnel', ride.s),
    skim: running && track.inRegion('skim', ride.s),
  });
  updateHaptics(dt);
  // звук событий: гром приходит чуть позже вспышки, салют хлопает сразу
  if (game.events.bolts !== heardBolts) {
    heardBolts = game.events.bolts;
    setTimeout(() => audio.thunder(), 300 + Math.random() * 1200);
  }
  if (game.events.pops !== heardPops) {
    heardPops = game.events.pops;
    audio.pop();
  }

  hudTimer -= dt;
  if (hudTimer <= 0) {
    hudTimer = 0.15;
    hudSpeed.textContent = Math.round(ride.v * 3.6);
  }

  if (!presenting && settings.bloom) {
    if (!composer) buildComposer();
    composer.render(dt);
  } else {
    renderer.render(scene, camera);
  }
});

window.addEventListener('resize', () => {
  if (renderer.xr.isPresenting) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (composer) composer.setSize(window.innerWidth, window.innerHeight);
});

setTime(settings.time);
setWeather(settings.weather);
applyShadows();
refreshUi();

// для отладки из консоли
window.__coaster = { game, renderer, scene, camera, settings, startRide, setTime };
