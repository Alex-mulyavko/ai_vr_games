import { glacierMaterial } from "./iceMaterials.ts";
import { minerals } from "./minerals.ts";
import { gorge } from "./gorge.ts";
import * as T from "three";
import type { Ride } from "../ride/ride";
import { iceSections, tunnelMix } from "../ride/extreme.ts";

export function glaciers(parent: T.Group, path: Ride["path"]) {
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [],
    decor = minerals(parent);
  const sides = 24;
  function vertex(p: T.Vector3, c: T.Color) {
    positions.push(p.x, p.y, p.z);
    colors.push(c.r, c.g, c.b);
  }
  function join(a: number, b: number, slit = -1) {
    for (let k = 0; k < sides; k++) {
      if (k === slit) continue;
      const j = (k + 1) % sides;
      indices.push(a + k, a + j, b + k, b + k, a + j, b + j);
    }
  }
  for (const [section, [a, b]] of iceSections[path.mode].entries()) {
    decor.begin();
    let last = -1,
      open = false;
    const kind = section % 3,
      slit = section % 2 ? 6 : 5;
    const tint = [0x38dffa, 0xa48aff, 0x4cfacd][kind];
    for (let s = 0; s <= path.length; s += 3) {
      const { p, q, t } = path.at(s);
      if (t < a || t > b) continue;
      const front = new T.Vector3(0, 0, -1).applyQuaternion(q);
      const side = front
        .clone()
        .cross(new T.Vector3(0, 1, 0))
        .normalize();
      const up = side.clone().cross(front);
      const origin = p.clone().addScaledVector(up, 1.55);
      const base = positions.length / 3;
      const progress = (t - a) / (b - a);
      const bulge = Math.sin(progress * Math.PI) ** 2;
      const hall = kind === 0;
      const vault = bulge * (hall ? 15 : kind === 1 ? 5 : 1);
      const radius =
        (path.mode === 2 && (section === 1 || section === 2) ? 8 : 6.6) +
        bulge * (hall ? 7 : kind === 1 ? 3.6 : 1.1) +
        0.45 * Math.sin(s * 0.21);
      decor.setSection(origin, front, radius);
      const lit = progress > 0.26 && progress < (hall ? 0.71 : 0.55);
      for (const outer of [false, true]) {
        for (let k = 0; k < sides; k++) {
          const split = k === slit || k === slit + 1;
          const theta =
              (k * 2 * Math.PI) / sides +
              (split
                ? (slit + 0.5 - k) * 0.18 + 0.038 * Math.sin(s * 1.43)
                : 0),
            x = Math.cos(theta),
            y = Math.sin(theta);
          const rough =
            Math.sin(k * 53 + s * 0.13) * 0.48 +
            Math.sin(3 * k + s * 0.43) * 0.34;
          const v = origin.clone();
          if (outer) {
            v.addScaledVector(side, x * (17 + 3 * rough + bulge * 4));
            v.y +=
              y *
              (y > 0
                ? 21 + rough * 3 + vault + bulge * 6
                : Math.max(18, v.y + 5));
          } else {
            v.addScaledVector(side, x * (radius + rough)).addScaledVector(
              up,
              y * (radius + rough) * (y > 0 ? 1.3 : 0.81),
            );
            if (y > 0) v.y += vault * y * y;
            if (k >= 3 && k <= 9 && !split && (k + Math.round(s)) % 2 === 0) {
              const h =
                (1.25 + 0.84 * rough + bulge * (kind === 2 ? 1.7 : 2.5)) *
                (k === 3 || k === 9 ? 0.63 : 1);
              const down = new T.Vector3(0.09 * rough, -1, 0.08 * Math.sin(s));
              decor.shard(
                v.clone().addScaledVector(down, -0.35),
                down.multiplyScalar(h),
                0.17 + h * 0.084,
                0x9feaff,
                true,
              );
            }
            if ((k === 14 || k === 22) && (Math.round(s / 3) + k) % 3 === 0) {
              const origin = v
                .clone()
                .addScaledVector(side, Math.sign(x) * 0.36);
              for (let j = -1; j <= 1; j++) {
                const h =
                  (2.6 + bulge * (kind === 2 ? 1 : 4.8)) *
                  (1 - 0.31 * Math.abs(j));
                const dir = up
                  .clone()
                  .multiplyScalar(h)
                  .addScaledVector(side, -Math.sign(x) * h * (0.26 + j * 0.12))
                  .addScaledVector(front, j * h * 0.35);
                decor.shard(origin, dir, h * 0.113, j === 1 ? 0x69beff : tint);
              }
            }
          }
          const c = new T.Color(outer ? 0x34689a : 0x074477).lerp(
            new T.Color(outer ? 0xf0fbff : 0x75ebff),
            T.MathUtils.clamp(
              0.35 +
                0.35 * y +
                rough * 0.29 +
                0.16 * Math.sin(k * 2 + s * 0.11),
              0,
              1,
            ),
          );
          if (!outer && lit && split) c.setRGB(2.4, 4, 5);
          vertex(v, c);
        }
      }
      if (last < 0) join(base, base + sides);
      else {
        join(last, base, lit ? slit : -1);
        join(last + sides, base + sides, lit ? slit : -1);
        if (lit !== open) {
          const u = last + slit;
          indices.push(u, u + 1, u + sides, u + sides, u + 1, u + sides + 1);
        }
        open = lit;
        if (lit) {
          for (const u of [slit, slit + 1]) {
            const i = last + u,
              j = base + u;
            indices.push(i, j, i + sides, i + sides, j, j + sides);
          }
          const source = new T.Vector3()
            .fromArray(positions, (base + slit) * 3)
            .lerp(
              new T.Vector3().fromArray(positions, (base + slit + 1) * 3),
              0.5,
            );
          const target = origin
            .clone()
            .addScaledVector(side, (slit === 5 ? -1 : 1) * radius * 0.53)
            .addScaledVector(up, -radius * 0.84)
            .addScaledVector(front, -3);
          decor.shaft(source, target, hall ? 2.6 : 1.7);
          if (Math.round(s / 3) % 2 === 0)
            decor.shaft(
              source,
              target.clone().addScaledVector(side, 2.6),
              0.65,
            );
        }
      }
      last = base;
    }
    if (last >= 0) join(last, last + sides);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const ice = new T.Mesh(geo, glacierMaterial());
  ice.name = "glaciers";
  parent.add(ice);
  decor.finish();
  gorge(parent, path);
}

// World-space flakes wrap around the vehicle, shared by both eyes.
export function snowfall(scene: T.Scene) {
  const center = new T.Vector3(),
    seconds = { value: 0 },
    visibility = { value: 1 };
  const geo = new T.BufferGeometry();
  geo.setAttribute(
    "position",
    new T.Float32BufferAttribute(
      Array.from({ length: 5400 }, () => Math.random() * 44),
      3,
    ),
  );
  const snow = new T.Points(
    geo,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { center: { value: center }, seconds, visibility },
      vertexShader: `
 uniform vec3 center;uniform float seconds,visibility;
 varying float alpha;
 void main(){
 float t=seconds;
 vec3 drift=vec3(t*.77+sin(position.y+t),-t*(1.1+.035*position.x),.43*t);
 vec3 offset=mod(position+drift-center+22.,44.)-22.;
 vec4 p=viewMatrix*vec4(center+offset,1.);
 float d=length(p.xyz);
 alpha=visibility*smoothstep(.9,3.,d)*(1.-smoothstep(14.,21.,length(offset)));
 gl_Position=projectionMatrix*p;
 gl_PointSize=clamp(24./max(1.,d),1.,5.);
 }`,
      fragmentShader: `
 varying float alpha;
 void main(){gl_FragColor=vec4(.88,.96,1.,alpha*(1.-smoothstep(.15,.5,length(gl_PointCoord-.5))));}`,
    }),
  );
  snow.frustumCulled = false;
  scene.add(snow);
  return (dt: number, p: T.Vector3, t: number, mode: number) => {
    seconds.value += dt;
    center.copy(p);
    visibility.value = 1 - tunnelMix(t, mode);
    snow.visible = visibility.value > 0.01;
  };
}
