import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { Ride } from "./ride";

export function cockpit(cart: T.Group) {
  const dark = new T.MeshStandardMaterial({ color: 0x18283f, metalness: 0.35 });
  const amber = new T.MeshStandardMaterial({ color: 0xff722c });
  function shell(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    material = dark,
  ) {
    const m = new T.Mesh(new RoundedBoxGeometry(w, h, d, 2, 0.045), material);
    m.position.set(x, y, z);
    cart.add(m);
    return m;
  }
  shell(1.38, 0.18, 1.92, 0, 0.25, 0);
  shell(1.52, 0.58, 0.28, 0, 0.58, -0.94);
  for (const side of [-1, 1]) {
    shell(0.18, 0.59, 1.95, 0.71 * side, 0.57, 0);
    shell(0.19, 0.09, 1.89, 0.71 * side, 0.86, 0, amber);
    shell(0.09, 0.47, 0.11, 0.48 * side, 0.77, -0.62).rotation.x = -0.24;
    shell(0.27, 0.105, 0.12, 0.44 * side, 1, -0.67, amber);
  }
  shell(1.19, 0.09, 0.095, 0, 1, -0.67);
  shell(0.48, 0.193, 0.09, 0, 1.015, -0.647).rotation.x = -0.38;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 176;
  const ctx = canvas.getContext("2d")!,
    tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = T.LinearFilter;
  const dash = new T.Mesh(
    new T.PlaneGeometry(0.425, 0.146),
    new T.MeshBasicMaterial({ map: tex }),
  );
  dash.position.set(0, 1.035, -0.598);
  dash.rotation.x = -0.38;
  cart.add(dash);
  let next = 0;
  return (ride: Ride, time: number, fps: number) => {
    if (time < next) return;
    next = time + 125;
    ctx.fillStyle = "#061226";
    ctx.fillRect(0, 0, 512, 176);
    ctx.fillStyle = "#79fff1";
    ctx.font = "bold 88px monospace";
    ctx.fillText(
      Math.round(ride.v * 3.6)
        .toString()
        .padStart(3, "0"),
      20,
      110,
    );
    ctx.font = "bold 30px monospace";
    ctx.fillText("KM/H", 193, 108);
    ctx.fillStyle = "#fff";
    ctx.fillText("A S T R A", 310, 57);
    ctx.fillText(Math.round(fps) + " FPS", 310, 109);
    ctx.fillStyle = "#253347";
    ctx.fillRect(20, 137, 472, 12);
    ctx.fillStyle = "#ff8740";
    ctx.fillRect(20, 137, (472 * ride.s) / ride.path.length, 12);
    tex.needsUpdate = true;
  };
}

export function outposts(scene: T.Scene) {
  const obj = new T.Object3D();
  const stone = new T.MeshStandardMaterial({
    color: 0x665281,
    flatShading: true,
  });
  const hull = new T.MeshStandardMaterial({
    color: 0xb0bed6,
    flatShading: true,
  });
  const glow = new T.MeshBasicMaterial({ color: 0xffbd70 });
  function repeat(
    geo: T.BufferGeometry,
    mat: T.Material,
    n: number,
    place: (j: number) => void,
  ) {
    const mesh = new T.InstancedMesh(geo, mat, 18 * n);
    for (let i = 0; i < 18; i++) {
      const a = (i * 2 * Math.PI) / 18,
        r = i % 2 ? 167 : 327;
      const scale = 0.68 + 0.29 * Math.cos(i * 5);
      for (let j = 0; j < n; j++) {
        obj.position.set(0, 0, 0);
        obj.scale.setScalar(1);
        obj.rotation.set(0, a, 0);
        place(j);
        obj.position
          .multiplyScalar(scale)
          .add(
            new T.Vector3(
              r * Math.cos(a),
              73 + 38 * Math.cos(3 * a),
              -r * Math.sin(a),
            ),
          );
        obj.scale.multiplyScalar(scale);
        obj.updateMatrix();
        mesh.setMatrixAt(i * n + j, obj.matrix);
      }
    }
    scene.add(mesh);
  }
  repeat(
    new T.CylinderGeometry(20, 3, 33, 8),
    stone,
    1,
    () => (obj.position.y = -17),
  );
  repeat(new T.CylinderGeometry(21, 21, 2, 16), hull, 1, () => {});
  repeat(new T.CylinderGeometry(21.1, 21.1, 0.56, 16), glow, 1, () => {});
  repeat(new T.CylinderGeometry(3, 5, 1, 6), hull, 5, (j) => {
    obj.position.set(10 * Math.sin(j * 2.4), 0, 10 * Math.cos(j * 2.4));
    obj.scale.y = 11 + j * 6;
    obj.position.y = obj.scale.y / 2;
  });
  repeat(new T.CylinderGeometry(3.1, 3.1, 0.9, 6), glow, 5, (j) =>
    obj.position.set(
      10 * Math.sin(j * 2.4),
      11 + j * 6,
      10 * Math.cos(j * 2.4),
    ),
  );
}

export function gates(group: T.Group, path: Ride["path"]) {
  const frames = [];
  for (let s = 36; s < path.length; s += 19) {
    const { p, q, t } = path.at(s);
    if ((t > 0.195 && t < 0.31) || (t > 0.76 && t < 0.85) || t < 0.065) {
      frames.push(
        new T.Matrix4().compose(
          p.add(new T.Vector3(0, 1.55, 0).applyQuaternion(q)),
          q,
          new T.Vector3(1, 1, 1),
        ),
      );
    }
  }
  for (const [radius, tube, color] of [
    [4.45, 0.32, 0x27334e],
    [4.13, 0.074, 0xffaa50],
  ]) {
    const mesh = new T.InstancedMesh(
      new T.TorusGeometry(radius, tube, 6, 36),
      new T.MeshBasicMaterial({ color }),
      frames.length,
    );
    frames.forEach((m, i) => mesh.setMatrixAt(i, m));
    group.add(mesh);
  }
}
