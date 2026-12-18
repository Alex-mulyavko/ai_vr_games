import * as T from "three";
import type { Ride } from "../ride/ride";
import { iceSections, tunnelMix } from "../ride/extreme.ts";

export function glaciers(parent: T.Group, path: Ride["path"]) {
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [],
    spikes: T.Matrix4[] = [];
  const sides = 24;
  function vertex(p: T.Vector3, c: T.Color) {
    positions.push(p.x, p.y, p.z);
    colors.push(c.r, c.g, c.b);
  }
  function join(a: number, b: number) {
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      indices.push(a + k, a + j, b + k, b + k, a + j, b + j);
    }
  }
  for (const [section, [a, b]] of iceSections[path.mode].entries()) {
    let last = -1;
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
      const cavern = section % 2 === 0;
      const bulge = cavern ? Math.sin((Math.PI * (t - a)) / (b - a)) ** 2 : 0;
      const radius = 6.6 + bulge * 5 + 0.45 * Math.sin(s * 0.21);
      for (const outer of [false, true]) {
        for (let k = 0; k < sides; k++) {
          const theta = (k * 2 * Math.PI) / sides,
            x = Math.cos(theta),
            y = Math.sin(theta);
          const rough =
            Math.sin(k * 53 + s * 0.13) * 0.48 +
            Math.sin(3 * k + s * 0.43) * 0.34;
          const v = origin.clone();
          if (outer) {
            v.addScaledVector(side, x * (17 + 3 * rough + bulge * 4));
            v.y +=
              y * (y > 0 ? 21 + rough * 6 + bulge * 7 : Math.max(18, v.y + 5));
          } else {
            v.addScaledVector(side, x * (radius + rough)).addScaledVector(
              up,
              y * (radius + rough) * (y > 0 ? 1.3 : 0.81),
            );
            if (k >= 4 && k <= 8 && (k + Math.round(s)) % 4 === 0) {
              const h = 1.3 + 1.1 * rough + bulge * 1.8;
              spikes.push(
                new T.Matrix4().compose(
                  v.clone().addScaledVector(up, -h * 0.36),
                  new T.Quaternion().setFromUnitVectors(
                    new T.Vector3(0, 1, 0),
                    up,
                  ),
                  new T.Vector3(0.39, h, 0.39),
                ),
              );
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
          vertex(v, c);
        }
      }
      if (last < 0) join(base, base + sides);
      else {
        join(last, base);
        join(last + sides, base + sides);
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
  const ice = new T.Mesh(
    geo,
    new T.MeshPhongMaterial({
      vertexColors: true,
      flatShading: true,
      side: T.DoubleSide,
      specular: 0x6ccaff,
      shininess: 38,
      emissive: 0x06223c,
    }),
  );

  ice.material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec3 frost;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nfrost=position;",
      );
    shader.fragmentShader =
      "varying vec3 frost;\n" +
      shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `
      #include <emissivemap_fragment>
      float layer=frost.y*.88+dot(frost.xz,vec2(.31,.22))+.55*sin(frost.x*.57+frost.z*.69)+.16*sin(frost.z*2.6+frost.y);
      float edge=abs(sin(layer));
      float vein=1.-smoothstep(.015,.055+fwidth(layer),edge);
      totalEmissiveRadiance+=vec3(.032,.24,.32)*(.32+.28*sin(layer*.43)+vein*.55)*(.6+.4*sin(frost.x*.2+frost.z*.31));
    `,
      );
  };
  ice.name = "glaciers";
  parent.add(ice);
  const tips = new T.InstancedMesh(
    new T.CylinderGeometry(1, 0.018, 1, 5),
    new T.MeshPhongMaterial({
      color: 0xa7eaff,
      emissive: 0x236081,
      flatShading: true,
    }),
    spikes.length,
  );
  spikes.forEach((m, i) => tips.setMatrixAt(i, m));
  parent.add(tips);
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
