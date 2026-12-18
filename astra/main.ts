import { mouseLook } from "./mouse";
import * as T from "three";
import { Ride, modes } from "./ride";
import { cockpit, gates, outposts } from "./details";
import { soundscape } from "./audio";
import { landscape, rails } from "./world";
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
scene.add(cart);
cart.add(head);
head.add(camera);
head.position.y = 1.44;
landscape(scene);
outposts(scene);
const dashboard = cockpit(cart);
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
function status() {
  if (!running) audio?.stop();
  main.hidden = vr || running || ride.s > 0;
  aside.hidden = vr || !main.hidden;
  look.show(!aside.hidden);
  el("pause").textContent = running
    ? "Пауза"
    : ride.v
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
    "Курок  ·  " + (ride.v ? "Продолжить" : ride.s ? "Ещё раз" : "Старт"),
    512,
    173,
  );
  ctx.font = "29px sans-serif";
  ctx.fillText(
    "Боковая кнопка  ·  Центрировать     /     B или Y  ·  Меню",
    512,
    253,
  );
  map.needsUpdate = true;
}
function choose(i: number) {
  scene.remove(road);
  road.traverse((m) => {
    if (m instanceof T.Mesh) {
      if (m instanceof T.InstancedMesh) m.dispose();
      m.geometry.dispose();
      m.material.dispose();
    }
  });
  ride = new Ride(i);
  road = rails(ride.path);
  gates(road, ride.path);
  scene.add(road);
  el("info").textContent = [
    "Плавные повороты и невысокие спуски · 2:53",
    "Высокий подъём и крутой спуск · 2:45",
    "Вертикальная петля и резкие повороты · 2:37",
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
choose(0);
function initAudio() {
  audio ??= soundscape();
  void audio.resume();
}
el("sound").onclick = () => {
  mute = !mute;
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
  if (!vr && e.code === "Space" && !e.repeat) {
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
el("quality").onchange = resize;
resize();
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
    for (const source of frame.session.inputSources)
      if (source.gamepad?.buttons[5]?.pressed) {
        void frame.session.end();
        return;
      }
  }
  if (running) {
    for (let d = dt; d > 0; d -= 1 / 90) ride.advance(Math.min(d, 1 / 90));
    if (ride.s === ride.path.length) {
      running = false;
      status();
    }
  }
  const { p, q, t } = ride.path.at(ride.s);
  cart.position.copy(p);
  cart.quaternion.copy(q);
  if (!vr && !main.hidden) {
    camera.position.set(6 + Math.sin(time * 0.00025) * 2, 4, 10);
    camera.quaternion.setFromEuler(new T.Euler(-0.12, 0.65, 0, "YXZ"));
  } else if (!vr) {
    camera.position.set(0, 0, 0);
    look.apply(camera);
  }
  if (running && !mute) audio?.update(ride.s, ride.v, t);
  frames++;
  if (time - elapsed >= 500) {
    fps = (1000 * frames) / (time - elapsed);
    frames = 0;
    elapsed = time;
  }
  dashboard(ride, time, fps);
  renderer.render(scene, camera);
});
