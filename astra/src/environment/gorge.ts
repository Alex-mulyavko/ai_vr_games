import * as T from "three";
import type { Ride } from "../ride/ride";

const tau = Math.PI * 2,
  slices = 288;
const wrap = (i: number) => (i + slices) % slices;
const point = (a: number, r: number, h: number) =>
  new T.Vector3(r * Math.cos(a), h, -r * Math.sin(a));

// Include both laps and every inversion in the swept corridor.
export function gorge(parent: T.Group, path: Ride["path"]) {
  const bands = Array.from({ length: slices }, () => ({
    radii: [] as number[],
    lo: Infinity,
    hi: 0,
    top: 0,
  }));
  for (let s = 0; s < path.length; s += 2) {
    const { p } = path.at(s),
      r = Math.hypot(p.x, p.z);
    const i = Math.round((Math.atan2(-p.z, p.x) * slices) / tau);
    for (let d = -2; d <= 2; d++) {
      const b = bands[wrap(i + d)];
      if (path.mode === 2) b.radii.push(r);
      b.lo = Math.min(b.lo, r);
      b.hi = Math.max(b.hi, r);
      b.top = Math.max(b.top, p.y);
    }
  }
  const xyz: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  function vertex(p: T.Vector3, c: T.Color) {
    xyz.push(p.x, p.y, p.z);
    colors.push(c.r, c.g, c.b);
  }
  function quad(a: number, b: number, c: number, d: number) {
    indices.push(a, b, c, a, c, d);
  }
  const deep = new T.Color(0x103454),
    ice = new T.Color(0x65b4d6),
    snow = new T.Color(0xd9f5ff);
  const arches = [0.033, 0.134, 0.243, 0.456, 0.578, 0.86].map((t) =>
    Math.round(t * slices),
  );
  for (const sign of [-1, 1]) {
    const offset = xyz.length / 3;
    for (let i = 0; i < slices; i++) {
      const a = (i * tau) / slices,
        b = bands[i],
        phase = a * 11 + sign * 2;
      const radius = sign < 0 ? b.lo : b.hi;
      const gap = 12.5 + 1.8 * Math.sin(phase) + 1.5 * Math.sin(17 * a + sign);
      const crest =
        Math.max(78, b.top + 22) +
        42 +
        29 * Math.sin(phase * 0.999) +
        18 * Math.cos(23 * a + sign) +
        9 * Math.sin(i * 7);
      const opening = Math.pow(Math.max(0, Math.cos(9 * a + sign * 1.6)), 4);
      const height = arches.some((k) => Math.abs(i - k) < 5)
        ? Math.max(crest, b.top + 62)
        : crest * (1 - 0.78 * opening);
      for (let j = 0; j <= 12; j++) {
        const f = j / 10;
        const crack =
          Math.sin(i * 17.2 + sign + j * 0.45) +
          0.55 * Math.sin(i * 3 + j * 5.4);
        const setBack =
          gap +
          crack * 1.15 +
          2 * Math.sin(f * 7 + phase) +
          Math.max(0, f - 0.73) * 31;
        const r =
          j > 10 ? 245 + sign * (j === 11 ? 99 : 109) : radius + sign * setBack;
        const y =
          j === 12
            ? -23
            : j === 11
              ? height * 0.81
              : j === 0
                ? -24
                : height * f + crack * 2;
        const c = deep.clone().lerp(ice, 0.18 + 0.46 * f + 0.13 * crack);
        c.lerp(snow, T.MathUtils.smoothstep(f + 0.04 * crack, 0.77, 1));
        vertex(point(a, r, y), c);
        if (j) {
          const u = offset + i * 13 + j,
            v = offset + wrap(i + 1) * 13 + j;
          quad(u - 1, u, v, v - 1);
        }
      }
    }
  }
  // Only fill space between separate runs. Never bridge a gap across a bend.
  if (path.mode === 2) {
    const ridges = bands.map(({ radii, top }, i) => {
      radii.sort((a, b) => a - b);
      let left = 0,
        right = 0;
      for (let j = 1; j < radii.length; j++) {
        if (radii[j] - radii[j - 1] > right - left) {
          left = radii[j - 1];
          right = radii[j];
        }
      }
      if (right - left < 34) return;
      const base = xyz.length / 3;
      const a = (i * tau) / slices;
      const mid = (left + right) / 2;
      const width = (right - left) / 2 - 13;
      const h =
        top * (0.8 + 0.27 * Math.sin(15 * a)) + 18 + 6 * Math.sin(i * 1.93);
      for (const [x, y] of [
        [-1, -15],
        [-0.91, h * 0.48],
        [-0.7, h * 0.88],
        [-0.21, h],
        [0.36, h * 0.94],
        [0.84, h * 0.69],
        [1, -15],
      ]) {
        vertex(
          point(a, mid + x * width, y),
          y > h * 0.87 ? snow : deep.clone().lerp(ice, 0.24 + (0.41 * y) / h),
        );
      }
      return { base, mid };
    });
    ridges.forEach((ridge, i) => {
      if (!ridge) return;
      const { base, mid } = ridge;
      for (const d of [-1, 1]) {
        const next = ridges[wrap(i + d)];
        if (next && Math.abs(next.mid - mid) < 10) {
          if (d === 1)
            for (let j = 0; j < 6; j++)
              quad(base + j, base + j + 1, next.base + j + 1, next.base + j);
        } else {
          for (let j = 1; j < 6; j++)
            indices.push(base, base + j, base + j + 1);
        }
      }
    });
  }
  // Thick natural bridges with a vaulted underside and a snow lip.
  const lake = Math.round(0.722 * slices);
  if (path.mode === 2) arches.push(lake);
  for (const i of arches) {
    const a = (i * tau) / slices;
    const span = Array.from({ length: 9 }, (_, k) => bands[wrap(i + k - 4)]);
    const low = i === lake ? 235 : Math.min(...span.map((b) => b.lo)) - 11,
      high = i === lake ? 255 : Math.max(...span.map((b) => b.hi)) + 11;
    const roof = i === lake ? 2 : Math.max(...span.map((b) => b.top)) + 14;
    const start = xyz.length / 3;
    for (let k = 0; k <= 40; k++) {
      const u = (k - 20) / 20;
      const r = (low + high) / 2 + u * ((high - low) / 2 + 31);
      const inset = Math.max(0, low - r, r - high) / 31;
      const y =
        roof +
        9 * (1 - u * u) -
        inset * inset * (roof + 28) +
        Math.sin(k * 1.88) * 1.5;
      const crown = roof + 27 + 4 * Math.cos(k * 0.66) + 2 * Math.sin(k * 2.1);
      const width = 6 + inset * 10 + Math.sin(k * 2);
      const ring = [
        [-width, y + 4],
        [-width * 0.67, y],
        [width * 0.72, y + 1],
        [width, y + 6],
        [width * 0.87, crown - 3],
        [width * 0.5, crown],
        [-width * 0.72, crown + 1],
        [-width * 1.16, crown - 5],
      ];
      for (const [j, [d, h]] of ring.entries()) {
        vertex(
          point(a + d / r, r, h),
          j === 5 || j === 6
            ? snow
            : deep.clone().lerp(ice, 0.45 + 0.25 * Math.sin(k + j)),
        );
        if (k) {
          const v = start + k * 8 + j,
            w = start + k * 8 + ((j + 1) % 8);
          quad(v - 8, w - 8, w, v);
        }
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const walls = new T.Mesh(
    geo,
    new T.MeshPhongMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      flatShading: true,
      shininess: 16,
      specular: 0x50859d,
    }),
  );
  walls.material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec3 cliffPoint;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ncliffPoint=position;",
      );
    shader.fragmentShader =
      "varying vec3 cliffPoint;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `
    #include <color_fragment>
    vec3 p=cliffPoint;
    float stratum=p.y+.12*p.x+.08*p.z+2.*sin(.098*p.x+.12*p.z)+.4*sin(dot(p,vec3(.35,.16,-.49)));
    float band=sin(stratum*.55)+.55*sin(stratum*2.2);
    float seam=abs(sin(stratum*.28));
    float frost=1.-smoothstep(.015,.045+fwidth(stratum)*.2,seam);
    diffuseColor.rgb*=.98+.085*band;
    diffuseColor.rgb+=vec3(.10,.18,.21)*frost*(.5+.45*sin(p.z*.19+p.x*.08));
    `,
      );
  };
  walls.name = "gorge";
  walls.userData.archCount = arches.length;
  parent.add(walls);
}
