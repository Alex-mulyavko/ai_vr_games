import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Three intersecting planes keep the same orientation for both eyes.
export function createForest() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  let seed = 817;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function line(
    x: number,
    y: number,
    dx: number,
    dy: number,
    width: number,
    color: string,
  ) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.stroke();
  }
  line(128, 7, 0, 510, 6, "#695043");
  for (let i = 0; i < 175; i++) {
    const y = 445 - i * 2.5;
    const length = (0.42 + 0.55 * random()) * 116 * (y / 440) ** 0.76;
    const side = i % 2 ? 1 : -1;
    const bend = length * (random() * 0.68 - 0.21);
    const tone = 18 + random() * 22 + 12 * (1 - y / 445);
    line(128, y, length * side, bend, 3, "#344139");
    for (let j = 0; j < 44; j++) {
      const f = random();
      const x = 128 + length * side * f;
      const h = y + f * bend + Math.sin(f * Math.PI) * 9;
      const size = 3 + random() * (7 + length * 0.23) * (1 - f * 0.61);
      line(
        x,
        h,
        size * side * (random() + 0.15),
        size * (random() * 1.7 - 1.1),
        2 + random() * 5,
        "hsl(146,24%," + (tone + (random() - 0.5) * 14) + "%)",
      );
    }
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const planes = [0, 1, 2].map((i) =>
    new T.PlaneGeometry(1, 1).rotateY((i * Math.PI) / 3),
  );
  const material = new T.MeshBasicMaterial({
    map: texture,
    side: T.DoubleSide,
    alphaTest: 0.31,
  });
  return new T.InstancedMesh(mergeGeometries(planes), material, 8200);
}

// A shared cutout canopy keeps distant groves inexpensive in stereo.
export function deciduous() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 384;
  const ctx = canvas.getContext("2d")!;
  let seed = 173;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  ctx.lineCap = "round";
  ctx.strokeStyle = "#614634";
  function limb(x: number, y: number, dx: number, dy: number, w: number) {
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.stroke();
  }
  limb(192, 384, 0, -222, 13);
  for (let i = 0; i < 24; i++) {
    const angle = i * 2.4,
      d = Math.sqrt(rand());
    const x = 192 + Math.cos(angle) * d * 122,
      y = 149 + Math.sin(angle) * d * 94;
    limb(192, 261 + rand() * 49, x - 192, y - 284, 4 + rand() * 4);
  }
  for (let i = 0; i < 88; i++) {
    const a = i * 2.4,
      d = Math.sqrt(rand());
    const cx = 192 + Math.cos(a) * d * 133,
      cy = 151 + Math.sin(a) * d * 99;
    const light = 32 + (260 - cy) * 0.15 + rand() * 10;
    for (let j = 0; j < 155; j++) {
      const b = rand() * Math.PI * 2,
        r = rand() ** 0.6 * 47;
      const dy = Math.sin(b) * r;
      ctx.fillStyle = "hsl(76,33%," + (light - dy * 0.29 + rand() * 12) + "%)";
      ctx.beginPath();
      ctx.ellipse(
        cx + Math.cos(b) * r,
        cy + dy,
        3 + rand() * 6,
        2 + rand() * 4,
        b,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const mesh = new T.InstancedMesh(
    mergeGeometries(
      [0, 1, 2].map((i) =>
        new T.PlaneGeometry(1, 1).rotateY((i * Math.PI) / 3),
      ),
    ),
    new T.MeshBasicMaterial({
      map: texture,
      alphaTest: 0.42,
      side: T.DoubleSide,
    }),
    1100,
  );
  mesh.name = "deciduous";
  return mesh;
}

export function shorePlants(polar: boolean) {
  const vertices: number[] = [],
    colors: number[] = [];
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4,
      x = Math.cos(a),
      z = Math.sin(a),
      d = 0.33 * Math.sqrt(i / 16);
    const h = (polar ? 0.48 : 1.2) * (0.72 + 0.28 * Math.sin(i * 5));
    const w = polar ? 0.1 : 0.045;
    vertices.push(
      x * d - z * w,
      -0.08,
      z * d + x * w,
      x * d + z * w,
      -0.08,
      z * d - x * w,
      x * d * 1.75,
      h,
      z * d * 1.75,
    );
    colors.push(0.25, 0.29, 0.23, 0.25, 0.29, 0.23, 1, 1, 1);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  const mesh = new T.InstancedMesh(
    geo,
    new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }),
    2200,
  );
  mesh.name = "shorePlants";
  return mesh;
}
