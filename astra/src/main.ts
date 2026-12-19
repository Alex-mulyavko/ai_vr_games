import { expedition } from "./environment/expedition";
import { caveSectors } from "./rendering/caveSectors";
import { tunnelMix } from "./ride/extreme";
import { mountAssets } from "./embedded";
import { snowfall } from "./environment/ice";
import { polar } from "./environment/biome";
import { graphics, fx } from "./rendering/graphics";
import { trim, flock, accelerators } from "./environment/extras";
import { waterEffects } from "./environment/waterEffects";
import { mouseLook } from "./input/mouse";
import * as T from "three";
import { Ride, modes } from "./ride/ride";
import { cockpit, gates } from "./ride/details";
import { soundscape, mixerControls } from "./audio/audio";
import { landscape, rails } from "./ride/world";
if (import.meta.env.MODE === "standalone") mountAssets();
const el = (id: string) => document.getElementById(id)!;
const main = document.querySelector("main")!,
  aside = document.querySelector("aside")!;
const renderer = new T.WebGLRenderer({ antialias: true });
document.body.append(renderer.domElement);
const look = mouseLook(renderer.domElement, el("look"));
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType("local");
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(72, 1, 0.045, 1800);
const cart = new T.Group(),
  head = new T.Group();
cart.name = "vehicle";
scene.add(cart);
cart.add(head);
head.add(camera);
head.position.y = 1.44;
const {
  cut,
  waterPass,
  exposure,
  water,
  lighting,
  passage,
  applyLandscape,
  altitude,
} = landscape(scene);

const snow = polar ? snowfall(scene) : null;
const dashboard = cockpit(cart);
const cabin = trim(cart),
  birds = flock(scene);
let timeInMotion = 0;
let magnets: (time: number) => void;
const updateSpray = waterEffects(cart, camera);
lighting.prepare(scene);
let fps = 0,
  elapsed = 0,
  frames = 0;
let ride = new Ride(0),
  road = rails(ride.path),
  running = false,
  vr = false,
  calibrate = false;
scene.add(road);
const canvas = document.createElement("canvas");
canvas.width = 1024;
canvas.height = 320;
const ctx = canvas.getContext("2d")!,
  map = new T.CanvasTexture(canvas);
map.colorSpace = T.SRGBColorSpace;
const panel = new T.Mesh(
  new T.PlaneGeometry(1.8, 0.5625),
  new T.MeshBasicMaterial({ map, fog: false }),
);
panel.position.set(0, 1.49, -1.85);
cart.add(panel);
let showSupports = true,
  supportPressed = false;
try {
  showSupports = localStorage.getItem("astra.supports") !== "off";
} catch {}
const controls =
  document.querySelectorAll<HTMLButtonElement>("[data-supports]");
function syncSupports() {
  lighting.invalidate();
  road.getObjectByName("supports")!.visible = showSupports;
  controls.forEach((button) => {
    button.textContent = showSupports ? "Опоры включены" : "Опоры скрыты";
    button.setAttribute("aria-pressed", String(showSupports));
  });
}
function toggleSupports() {
  showSupports = !showSupports;
  syncSupports();
  try {
    localStorage.setItem("astra.supports", showSupports ? "on" : "off");
  } catch {}
  if (vr && !running) status();
}
controls.forEach((button) => (button.onclick = toggleSupports));
function status() {
  if (!running) audio?.stop();
  main.hidden = vr || running || ride.s > 0;
  aside.hidden = vr || !main.hidden;
  look.show(!aside.hidden);
  const resumable = ride.s > 0 && ride.s < ride.path.length;
  el("pause").textContent = running
    ? "Пауза"
    : resumable
      ? "Продолжить"
      : "Ещё раз";
  panel.visible = vr && !running;
  ctx.fillStyle = "#101733";
  ctx.fillRect(0, 0, 1024, 320);
  ctx.textAlign = "center";
  ctx.fillStyle = "#76ffed";
  ctx.font = "bold 57px sans-serif";
  ctx.fillText("ASTRA   /   " + modes[ride.path.mode], 512, 92);
  ctx.fillStyle = "white";
  ctx.font = "38px sans-serif";
  ctx.fillText(
    "Курок  ·  " + (resumable ? "Продолжить" : ride.s ? "Ещё раз" : "Старт"),
    512,
    173,
  );
  ctx.font = "29px sans-serif";
  ctx.fillText(
    "Боковая кнопка  ·  Центрировать     /     B или Y  ·  Меню",
    512,
    238,
  );
  ctx.fillText(
    "A / X  ·  " + (showSupports ? "Скрыть опоры" : "Показать опоры"),
    512,
    288,
  );
  map.needsUpdate = true;
}
let sectors: ReturnType<typeof caveSectors> | undefined;
let adventure: ReturnType<typeof expedition> | undefined;
function choose(i: number) {
  sectors?.dispose();
  scene.remove(road);
  road.traverse((m) => {
    if (m instanceof T.Mesh) {
      if (m instanceof T.InstancedMesh) m.dispose();
      m.geometry.dispose();
      m.material.dispose();
    }
  });
  ride = new Ride(i);
  passage.visible = i === 2;
  road = rails(ride.path);
  gates(road, ride.path);
  magnets = accelerators(road, ride.path);
  magnets(timeInMotion);

  waterPass.value = Number(polar && i === 2);
  adventure = polar && i === 2 ? expedition(road, ride.path, cut) : undefined;
  sectors = polar ? caveSectors(road, ride.path, renderer) : undefined;
  lighting.prepare(road);
  const glacier = road.getObjectByName("glaciers");
  if (glacier) glacier.castShadow = false;
  syncSupports();
  syncRays();
  scene.add(road);
  el("info").textContent = polar
    ? [
        "Ледяные бухты · 2:05",
        "Северные перевалы · 1:42",
        "Ледниковый разлом · 2:18",
      ][i]
    : [
        "Плавные повороты и невысокие спуски · 2:06",
        "Крутой спуск и S-повороты · 1:43",
        "Двойной штопор, 5 петель и водопад · 2:11",
      ][i];
  Array.from(el("modes").children).forEach((b, j) =>
    b.classList.toggle("active", j === i),
  );
  status();
}
modes.forEach((name, i) => {
  const b = document.createElement("button");
  b.textContent = name;
  b.onclick = () => choose(i);
  el("modes").append(b);
});

let audio: ReturnType<typeof soundscape> | undefined,
  mute = false;
const mix = mixerControls((levels) => audio?.setMix(levels));

const picker = el("biome") as HTMLSelectElement;
picker.value = polar ? "polar" : "valley";
picker.onchange = () => {
  const url = new URL(location.href);
  url.searchParams.set("map", picker.value);
  url.searchParams.set("ride", String(ride.path.mode));
  location.assign(url);
};
const selected = Number(new URLSearchParams(location.search).get("ride"));
choose(modes[selected] ? selected : 0);
function initAudio() {
  if (!audio) {
    audio = soundscape();
    audio.setMix(mix);
    audio.ready.catch((e) => {
      console.error(e);
      el("note").textContent = "Не удалось загрузить записи природы.";
    });
  }
  void audio.resume();
}
el("sound").onclick = () => {
  mute = !mute;
  if (mute) audio?.stop();
  el("sound").textContent = mute ? "Звук выключен" : "Звук включён";
};
function toggle() {
  initAudio();
  if (ride.s === ride.path.length) {
    ride.s = 0;
    look.reset();
  }
  running = !running;
  status();
}
function reset() {
  running = false;
  ride.s = ride.v = 0;
  head.position.set(0, 1.44, 0);
  head.rotation.set(0, 0, 0);
  camera.position.set(0, 0, 0);
  camera.quaternion.identity();
  status();
}
el("go").onclick = el("pause").onclick = toggle;
el("menu").onclick = reset;
window.onkeydown = (e) => {
  if (
    !vr &&
    !document.querySelector("dialog[open]") &&
    e.code === "Space" &&
    !e.repeat
  ) {
    e.preventDefault();
    toggle();
  }
};
function resize() {
  const k = Number((el("quality") as HTMLSelectElement).value);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * k);
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.xr.setFramebufferScaleFactor(k);
}
window.onresize = () => {
  if (!vr) resize();
};
function syncRays() {
  const beams = road.getObjectByName("sunbeams");
  if (beams) beams.visible = !!fx.rays.value;
}
graphics(() => {
  syncRays();
  resize();
  lighting.setQuality(
    renderer,
    Number((el("shadows") as HTMLSelectElement).value),
  );
  applyLandscape();
  cabin();
  magnets(timeInMotion);
  lighting.invalidate();
});
const enter = el("vr") as HTMLButtonElement;
async function check() {
  const ok = await navigator.xr
    ?.isSessionSupported("immersive-vr")
    .catch(() => false);
  enter.disabled = !ok;
  enter.textContent = ok ? "Войти в VR" : "VR недоступен";
}
void check();
enter.onclick = async () => {
  try {
    initAudio();
    const session = await navigator.xr!.requestSession("immersive-vr");
    session.addEventListener("select", toggle);
    session.addEventListener("squeeze", () => (calibrate = true));
    session.addEventListener("visibilitychange", () => {
      if (session.visibilityState !== "visible") {
        running = false;
        status();
      }
    });
    session.addEventListener("end", () => {
      vr = false;
      reset();
      resize();
    });
    await renderer.xr.setSession(session);
    vr = true;
    calibrate = true;
    status();
  } catch (e) {
    el("note").textContent = String(e);
  }
};
const ears = new T.Quaternion();
renderer.toneMapping = T.LinearToneMapping;
let last = 0;
renderer.setAnimationLoop((time, frame) => {
  const dt = Math.min(0.05, Math.max(0, (time - last) / 1000));
  last = time;
  if (vr && frame) {
    const pose = frame.getViewerPose(renderer.xr.getReferenceSpace()!);
    if (calibrate && pose) {
      const { position: p, orientation: o } = pose.transform;
      const yaw = new T.Euler().setFromQuaternion(
        new T.Quaternion(o.x, o.y, o.z, o.w),
        "YXZ",
      ).y;
      head.rotation.y = -yaw;
      head.position.set(-p.x, -p.y, -p.z).applyQuaternion(head.quaternion);
      head.position.y += 1.44;
      calibrate = false;
    }
    const pressed = Array.from(frame.session.inputSources).some(
      (source) => source.gamepad?.buttons[4]?.pressed,
    );
    if (pressed && !supportPressed) toggleSupports();
    supportPressed = pressed;
    for (const source of frame.session.inputSources)
      if (source.gamepad?.buttons[5]?.pressed) {
        void frame.session.end();
        return;
      }
  }
  if (running || !main.hidden) water(dt);
  if (running) {
    timeInMotion += dt;
    for (let d = dt; d > 0; d -= 1 / 90) ride.advance(Math.min(d, 1 / 90));
    if (ride.s === ride.path.length) {
      running = false;
      status();
    }
  }
  const { p, q, t } = ride.path.at(ride.s);
  snow?.(running || !main.hidden ? dt : 0, p, t, ride.path.mode);
  cart.position.copy(p);
  cart.quaternion.copy(q);
  if (!vr && !main.hidden) {
    camera.position.set(6 + Math.sin(time * 0.00025) * 2, 4, 10);
    camera.quaternion.setFromEuler(new T.Euler(-0.12, 0.65, 0, "YXZ"));
  } else if (!vr) {
    camera.position.set(0, 0, 0);
    look.apply(camera);
  }

  if (running && !mute) {
    (vr ? renderer.xr.getCamera() : camera).getWorldQuaternion(ears);
    audio?.update(ride.s, ride.v, t, ride.path.mode, p.y, p, ears);
  }
  sectors?.update(t);
  adventure?.(ride.s, timeInMotion);
  const darkness = tunnelMix(t, ride.path.mode);
  const targetExposure = fx.adapt.value ? 1 + 0.56 * darkness : 1;
  exposure.value = T.MathUtils.damp(
    exposure.value,
    targetExposure,
    darkness > 0.5 ? 1.85 : 3.65,
    dt,
  );
  renderer.toneMappingExposure = exposure.value;
  frames++;
  if (time - elapsed >= 500) {
    fps = (1000 * frames) / (time - elapsed);
    frames = 0;
    elapsed = time;
  }
  dashboard(ride, time, fps);
  updateSpray(ride, t, vr);
  magnets(timeInMotion);
  birds(timeInMotion);
  altitude(p.y);
  lighting.update(p, q, t, ride.path.mode);
  renderer.render(scene, camera);
});
