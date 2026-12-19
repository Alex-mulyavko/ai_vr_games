import * as T from "three";
import { fx } from "../rendering/graphics";
import { timeAt, subStart, subEnd } from "../ride/extreme";
import type { Ride } from "../ride/ride";

const V = T.Vector3;
function pose(path: Ride["path"], u: number) {
  const t = timeAt(u);
  let a = 0,
    b = path.length;
  for (let i = 0; i < 22; i++) {
    const m = (a + b) / 2;
    if (path.at(m).t < t) a = m;
    else b = m;
  }
  return { ...path.at(a), s: a };
}
function submerged(group: T.Group, path: Ride["path"], cut: T.Vector3[]) {
  const points = Array.from({ length: 110 }, (_, i) => {
    const { p, q } = pose(path, subStart + ((subEnd - subStart) * i) / 109);
    return p.add(new V(0, 1.5, 0).applyQuaternion(q));
  });
  const curve = new T.CatmullRomCurve3(points);
  // Supply the actual glass centreline to the water shader at both crossings.
  for (let i = 0; i < 24; i++)
    cut[i].copy(curve.getPoint(i < 12 ? i * 0.025 : 0.625 + (i - 12) * 0.032));
  const clock = { value: 0 };
  const glass = new T.Mesh(
    new T.TubeGeometry(curve, 140, 4.35, 28, false),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.BackSide,
      uniforms: { moment: clock, detail: fx.ripples },
      vertexShader: `
 varying vec3 world;
 void main(){world=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}
 `,
      fragmentShader: `
 varying vec3 world;uniform float moment,detail;
 void main(){
 vec3 ray=normalize(world-cameraPosition);
 float wet=1.-smoothstep(-6.,.2,world.y);
 float beam=pow(max(0.,ray.y*.7+.3),2.);
 float shimmer=0.;
 if(detail>.5){
 vec2 p=world.xz*.86+world.y*.14;
 for(int i=0;i<3;i++)p+=sin(p.yx*1.51+moment*.72+float(i))* .61;
 shimmer=pow(max(0.,1.-abs(sin(p.x+p.y))),6.);
 }
 vec3 c=mix(vec3(.004,.058,.14),vec3(.13,.76,.91),beam)+shimmer*vec3(.14,.31,.37);
 gl_FragColor=vec4(c,.09+.58*wet);
 #include <colorspace_fragment>
 }`,
    }),
  );
  glass.name = "submarine";
  group.add(glass);
  const hoop = new T.InstancedMesh(
    new T.TorusGeometry(4.32, 0.105, 6, 28),
    new T.MeshStandardMaterial({
      color: 0x466281,
      metalness: 0.72,
      roughness: 0.35,
      emissive: 0x073248,
    }),
    22,
  );
  const o = new T.Object3D();
  for (let i = 0; i < 22; i++) {
    const u = i / 21;
    o.position.copy(curve.getPointAt(u));
    o.quaternion.setFromUnitVectors(new V(0, 0, 1), curve.getTangentAt(u));
    o.updateMatrix();
    hoop.setMatrixAt(i, o.matrix);
  }
  group.add(hoop);
  const fish = new T.InstancedMesh(
    new T.SphereGeometry(1, 8, 5),
    new T.MeshPhongMaterial({ color: 0x60d2cf, emissive: 0x09646a }),
    32,
  );
  const tails = new T.InstancedMesh(
    new T.ConeGeometry(0.19, 0.28, 3).rotateZ(Math.PI / 2),
    fish.material,
    32,
  );
  const bubbles = new T.InstancedMesh(
    new T.IcosahedronGeometry(1),
    new T.MeshBasicMaterial({
      color: 0xc7ffff,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    }),
    240,
  );
  group.add(fish, tails, bubbles);
  const base = curve.getPointAt(0.47);
  return (time: number) => {
    clock.value = time;
    fish.visible = tails.visible = bubbles.visible = !!fx.fauna.value;
    if (!fish.visible) return;
    for (let i = 0; i < 32; i++) {
      const dir = i % 2 ? 1 : -1;
      o.position.set(
        base.x + dir * (6 * Math.sin(time * 0.4) + (i % 9) - 4) + 14,
        -5.5 + 1.2 * Math.sin(i + time),
        base.z + Math.sin(i * 7) * 4,
      );
      o.rotation.set(0, dir < 0 ? Math.PI : 0, 0.1 * Math.sin(time * 4 + i));
      o.scale.set(0.73, 0.24, 0.16);
      o.updateMatrix();
      fish.setMatrixAt(i, o.matrix);
      o.position.x -= dir * 0.79;
      o.position.z += 0.08 * Math.sin(time * 9 + i);
      o.scale.set(1, 1, 0.42);
      o.updateMatrix();
      tails.setMatrixAt(i, o.matrix);
    }
    for (let i = 0; i < 240; i++) {
      o.position.set(
        base.x + Math.sin(i * 57) * 32,
        -16 + ((i * 7.73 + time * 2) % 15),
        base.z + (i % 2 ? 1 : -1) * (5.5 + Math.sin(i * 0.9)),
      );
      o.scale.setScalar(0.025 + 0.064 * (0.5 + 0.5 * Math.sin(i)));
      o.updateMatrix();
      bubbles.setMatrixAt(i, o.matrix);
    }
    for (const m of [fish, tails, bubbles]) {
      m.instanceMatrix.needsUpdate = true;
      m.frustumCulled = false;
    }
  };
}

export function expedition(
  road: T.Group,
  path: Ride["path"],
  cut: T.Vector3[],
) {
  const o = new T.Object3D();
  const under = new T.Group();
  road.add(under);
  const animateSea = submerged(under, path, cut);
  const entry = pose(path, subStart).s,
    exit = pose(path, subEnd).s;
  function station(u: number) {
    const { p, q, s } = pose(path, u),
      g = new T.Group();
    g.position.copy(p);
    g.quaternion.copy(q);
    road.add(g);
    return { g, s };
  }
  const wall = station(0.392),
    fall = station(0.534),
    snow = station(0.927);

  // Voronoi cells share the same edges until the vehicle strikes the sheet.
  const xyz: number[] = [],
    seeds: number[] = [],
    edges: number[] = [];
  const sites = Array.from({ length: 106 }, (_, i) => {
    const a = i * 2.39996,
      r = (10 * (i + 0.5)) / 106;
    return new T.Vector2(Math.cos(a) * r, Math.sin(a) * r);
  });
  for (const [id, c] of sites.entries()) {
    let polygon = [
      new T.Vector2(-8, -4),
      new T.Vector2(8, -4),
      new T.Vector2(8, 8),
      new T.Vector2(-8, 8),
    ];
    for (const other of sites) {
      if (c === other) continue;
      const normal = other.clone().sub(c),
        limit = (other.lengthSq() - c.lengthSq()) * 0.5;
      const clipped: T.Vector2[] = [];
      polygon.forEach((v, i) => {
        const w = polygon[(i + 1) % polygon.length];
        const a = v.dot(normal) - limit,
          b = w.dot(normal) - limit;
        if (a <= 0) clipped.push(v);
        if (a <= 0 !== b <= 0) clipped.push(v.clone().lerp(w, a / (a - b)));
      });
      polygon = clipped;
    }
    if (!polygon.length) continue;
    const center = new T.Vector2();
    polygon.forEach((p) => center.add(p));
    center.divideScalar(polygon.length);
    polygon.forEach((v, i) => {
      for (const pt of [center, v, polygon[(i + 1) % polygon.length]]) {
        xyz.push(pt.x, pt.y, 0);
        seeds.push(center.x, center.y, id);
      }
      edges.push(1, 0, 0);
    });
  }
  const sheet = new T.BufferGeometry(),
    impact = { value: 0 };
  sheet.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
  sheet.setAttribute("seed", new T.Float32BufferAttribute(seeds, 3));
  sheet.setAttribute("edge", new T.Float32BufferAttribute(edges, 1));
  const shards = new T.Mesh(
    sheet,
    new T.ShaderMaterial({
      uniforms: { impact },
      transparent: true,
      side: T.DoubleSide,
      forceSinglePass: true,
      vertexShader: `
   attribute vec3 seed;attribute float edge;uniform float impact;varying vec4 uvIce;
   void main(){
    float id=seed.z,t=max(0.,impact-length(seed.xy)*.009);
    vec3 p=position-vec3(seed.xy,0.);
    float a=t*14.*sin(id*3.17),b=t*11.*cos(id*7.16);
    p.xy=mat2(cos(a),sin(a),-sin(a),cos(a))*p.xy;
    p.yz=mat2(cos(b),sin(b),-sin(b),cos(b))*p.yz;
    p.xy+=seed.xy+normalize(seed.xy)*t*(14.+5.*cos(id*3.));
    p.y+=1.54-4.905*t*t;p.z-=t*(7.+5.*sin(id));
    uvIce=vec4(position.xy,edge,id);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
   }`,
      fragmentShader: `
   varying vec4 uvIce;
   void main(){
    vec2 p=uvIce.xy;
    float line=1.-smoothstep(.0,min(.18,.012+fwidth(uvIce.z)),uvIce.z);
    float layer=sin(5.*p.y+1.6*sin(p.x*2.)+.32*sin(p.y*16.));
    vec3 c=mix(vec3(.025,.12,.25),vec3(.31,.71,.85),.49+.17*sin(uvIce.w*2.3)+.14*layer+.18*sin(p.y+p.x));
    gl_FragColor=vec4(c+vec3(.39,.48,.58)*line,.71+.23*line);
    #include <colorspace_fragment>
   }`,
    }),
  );
  wall.g.add(shards);
  const needles = new T.InstancedMesh(
    new T.CylinderGeometry(0.35, 0.01, 5, 6),
    new T.MeshPhongMaterial({ color: 0xb7ecff, emissive: 0x326387 }),
    28,
  );
  fall.g.add(needles);
  const slide = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 1),
    new T.MeshLambertMaterial({ color: 0xd0e7ff, emissive: 0x34455b }),
    160,
  );
  const powder = new T.InstancedMesh(
    new T.SphereGeometry(1, 8, 6),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `
 varying vec3 n,v;
 void main(){vec4 p=modelViewMatrix*instanceMatrix*vec4(position,1.);v=p.xyz;n=mat3(modelViewMatrix*instanceMatrix)*normal;gl_Position=projectionMatrix*p;}`,
      fragmentShader: `varying vec3 n,v;void main(){float d=max(0.,dot(normalize(n),normalize(-v)));gl_FragColor=vec4(.84,.93,1.,.36*d*d*smoothstep(1.,8.,length(v)));}`,
    }),
    50,
  );
  snow.g.add(slide, powder);
  for (const m of [slide, powder, needles, shards]) m.frustumCulled = false;
  return (s: number, time: number) => {
    under.visible = s > entry - 165 && s < exit + 85;
    if (under.visible) animateSea(time);
    const active = !!fx.debris.value;
    const hit = Math.max(0, (s - wall.s + 4) / 34);
    wall.g.visible = active && s > wall.s - 145 && hit < 1.6;
    impact.value = hit;
    fall.g.visible = active && Math.abs(s - fall.s) < 110;
    if (fall.g.visible) {
      for (let i = 0; i < 28; i++) {
        const a = Math.max(0, (s - fall.s + 62 - i * 1.16) / 35);
        o.position.set(
          (i % 2 ? 1 : -1) * (3.8 + 1.4 * Math.sin(i * 3)),
          13 + 3 * Math.cos(i) - 4.905 * a * a,
          13 - i,
        );
        o.rotation.set(a * 0.22, 0, 0.12 * Math.sin(i));
        o.scale.setScalar(1 + 0.43 * Math.cos(i * 2));
        o.updateMatrix();
        needles.setMatrixAt(i, o.matrix);
      }
      needles.instanceMatrix.needsUpdate = true;
    }
    snow.g.visible = active && s > snow.s - 154 && s < snow.s + 76;
    if (snow.g.visible) {
      for (let i = 0; i < 160; i++) {
        const age = Math.max(0, (s - snow.s + 145) / 37 - (i % 21) * 0.061);
        const x = Math.max(7, 28 - 3.9 * age * age);
        o.position.set(
          x + Math.sin(i * 3) * 3,
          44 - 4.9 * age * age + Math.cos(i * 7) * 8,
          34 * Math.sin(i * 11) - age * 5,
        );
        o.scale.set(
          1.13 + Math.sin(i) * 0.76,
          0.67 + 0.3 * Math.cos(i),
          1.32 + 0.43 * Math.cos(i),
        );
        o.rotation.set(age, i, age * 1.6);
        o.updateMatrix();
        slide.setMatrixAt(i, o.matrix);
        if (i < 50) {
          o.scale.setScalar(6 + (i % 6));
          o.updateMatrix();
          powder.setMatrixAt(i, o.matrix);
        }
      }
      slide.instanceMatrix.needsUpdate =
        powder.instanceMatrix.needsUpdate = true;
    }
  };
}
