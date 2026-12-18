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
  return new T.InstancedMesh(mergeGeometries(planes), material, 6000);
}
