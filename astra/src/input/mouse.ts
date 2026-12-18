import { MathUtils, PerspectiveCamera } from "three";

export function mouseLook(canvas: HTMLCanvasElement, controls: HTMLElement) {
  const button = controls.querySelector("button")!;
  const center = controls.querySelectorAll("button")[1];
  const hint = controls.querySelector("span")!;
  let enabled = false,
    yaw = 0,
    pitch = -0.14;
  let drag: { id: number; x: number; y: number } | undefined;

  function release() {
    if (drag && canvas.hasPointerCapture(drag.id))
      canvas.releasePointerCapture(drag.id);
    drag = undefined;
    canvas.style.cursor = enabled && !controls.hidden ? "grab" : "";
  }
  function reset() {
    release();
    yaw = 0;
    pitch = -0.14;
  }
  function toggle() {
    enabled = !enabled;
    button.setAttribute("aria-pressed", String(enabled));
    button.classList.toggle("active", enabled);
    center.hidden = hint.hidden = !enabled;
    reset();
  }
  button.onclick = toggle;
  center.onclick = reset;
  window.addEventListener("keydown", (e) => {
    if (controls.hidden || e.repeat || e.ctrlKey || e.altKey || e.metaKey)
      return;
    if (e.code === "KeyM") toggle();
    if (enabled && e.code === "KeyR") reset();
  });
  canvas.addEventListener("pointerdown", (e) => {
    if (!enabled || controls.hidden || e.button !== 0 || drag) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.style.cursor = "grabbing";
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const sensitivity = Math.PI / Math.max(480, canvas.clientHeight);
    yaw -= (e.clientX - drag.x) * sensitivity;
    pitch = MathUtils.clamp(
      pitch - (e.clientY - drag.y) * sensitivity,
      -1.52,
      1.52,
    );
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  for (const event of [
    "pointerup",
    "pointercancel",
    "lostpointercapture",
  ] as const) {
    canvas.addEventListener(event, (e) => {
      if (drag?.id === e.pointerId) release();
    });
  }
  window.addEventListener("blur", release);
  return {
    show(visible: boolean) {
      controls.hidden = !visible;
      if (!visible) reset();
      else if (!drag) release();
    },
    reset,
    apply(camera: PerspectiveCamera) {
      camera.rotation.set(pitch, yaw, 0, "YXZ");
    },
  };
}
