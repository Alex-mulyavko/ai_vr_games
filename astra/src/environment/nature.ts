import { polar } from "./biome.ts";
import { crossing, lakeEnd } from "../ride/extreme.ts";
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { materials } from "../rendering/materials";

export const falls = [
  [0.301, 314, 48],
  [0.436, 177, 36],
  [0.802, 314, 59],
].map(([t, r, h]) => {
  const angle = t * Math.PI * 2;
  return {
    x: r * Math.cos(angle),
    z: -r * Math.sin(angle),
    height: h,
    yaw: angle + ((r > 245 ? -1 : 1) * Math.PI) / 2,
  };
});

export function basins(x: number, z: number, height: number) {
  for (const f of falls) {
    const distance = Math.hypot(x - f.x, z - f.z);
    if (distance < 45)
      height = T.MathUtils.lerp(
        -6,
        height,
        T.MathUtils.smoothstep(distance, 21, 45),
      );
  }

  const u =
    Math.floor(crossing) + Math.atan2(-z, x) / (2 * Math.PI) + (z > 0 ? 1 : 0);
  const radial = Math.abs(Math.hypot(x, z) - 245);
  const edge =
    Math.max(0, crossing - 0.04 - u, u - lakeEnd - (polar ? 0.065 : 0.023)) *
    1540;
  return T.MathUtils.lerp(
    polar ? -21 : -7,
    height,
    T.MathUtils.smoothstep(Math.hypot(radial, edge), 28, 55),
  );
}

function crag() {
  const geo = new T.IcosahedronGeometry(1, 3);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const r =
      1 +
      0.13 * Math.sin(7 * y + x) * Math.cos(z * 9) +
      0.07 * Math.cos(16 * y + 5 * z);
    p.setXYZ(i, x * r, Math.sign(y) * Math.pow(Math.abs(y), 0.72), z * r);
  }
  geo.computeVertexNormals();
  return geo;
}
export function nature(
  scene: T.Scene,
  assets: ReturnType<typeof materials>,
  noise: T.Texture,
  clock: { value: number },
) {
  const stone = new T.MeshStandardMaterial({
    map: assets.cliff.value,
    normalMap: assets.cliffN.value,
    roughness: 0.91,
    color: 0xbbaea4,
  });
  const rock = new T.InstancedMesh(crag(), stone, 200);
  const obj = new T.Object3D();
  let rocks = 0;
  function boulder(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw: number,
  ) {
    obj.position.set(x, y, z);
    obj.scale.set(w, h, d);
    obj.rotation.set(0, yaw, 0);
    obj.updateMatrix();
    rock.setMatrixAt(rocks++, obj.matrix);
  }
  const spray = new T.ShaderMaterial({
    uniforms: {
      noiseMap: { value: noise },
      time: clock,
      density: { value: 1 },
      foamStrength: { value: 1 },
    },
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float density,foamStrength;uniform sampler2D noiseMap;uniform float time;varying vec2 v;
 void main(){
 float travel=sqrt(max(.0,1.-v.y));
 float f=texture2D(noiseMap,vec2(v.x*1.6,travel*.62-time*.22)).r;
 float g=texture2D(noiseMap,vec2(v.x*4.,travel-time*.31)).r;
 float edge=1.-smoothstep(.27,.5,abs(v.x-.5)+.16*(f-.5));
 float foam=foamStrength*(1.-smoothstep(0.,.22,v.y));
 vec3 col=mix(vec3(.18,.42,.53),vec3(.97,.99,1.),clamp(f*.8+g*.46+foam,0.,1.));
 gl_FragColor=vec4(col,edge*density*clamp(.28+g*.62+foam,.0,.97));
 #include <colorspace_fragment>
 }`,
  });

  const veil = spray.clone();
  veil.uniforms = {
    ...spray.uniforms,
    density: { value: 0.38 },
    foamStrength: { value: 0.18 },
  };
  const angle = crossing * Math.PI * 2;
  const curtain = {
    x: 245 * Math.cos(angle) - 7 * Math.sin(angle),
    z: -245 * Math.sin(angle) - 7 * Math.cos(angle),
    height: 42,
    yaw: angle,
  };
  const passage = new T.Group();
  scene.add(passage);
  for (const location of [...falls, curtain]) {
    const { x, z, height, yaw } = location;
    const isPass = location === curtain;
    const group = new T.Group();
    (isPass ? passage : scene).add(group);
    group.position.set(x, -1, z);
    group.rotation.y = yaw;

    if (isPass) {
      // A hollow arch leaves the full train and the line of sight clear.
      for (const side of [-1, 1]) {
        for (let j = 0; j < 3; j++) {
          const buttress = new T.Mesh(crag(), stone);
          buttress.scale.set(5 + j, 23 - j * 2, 9);
          buttress.position.set(side * (10 + j * 3), 17, -j * 5);
          group.add(buttress);
        }
      }
      const ledge = new T.Mesh(crag(), stone);
      ledge.position.set(0, 32, -8);
      ledge.scale.set(17, 11, 8);
      group.add(ledge);
    } else {
      for (let j = -3; j <= 3; j++) {
        const h = height * (1 + 0.23 * Math.sin(j * 5));
        const pt = new T.Vector3(j * 7, h * 0.38, -10 - Math.cos(j) * 3)
          .applyQuaternion(group.quaternion)
          .add(group.position);
        boulder(pt.x, pt.y, pt.z, 9, h * 0.68, 11, yaw);
      }
      for (const side of [-1, 1]) {
        const pt = new T.Vector3(side * 8, height * 0.35, -2)
          .applyQuaternion(group.quaternion)
          .add(group.position);
        boulder(pt.x, pt.y, pt.z, 4, height * 0.72, 5, yaw);
      }
    }
    for (let j = 0; j < 3; j++) {
      const sheet = new T.PlaneGeometry(13, 1, 24, 32);
      const p = sheet.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i),
          v = p.getY(i) + 0.5,
          t = Math.sqrt(1 - v);
        p.setXYZ(
          i,
          u * (1 + t * 0.28) + j * 0.27,
          height * v - 0.28,
          -5 + 12 * t + Math.sin(u * 2 + j) * 0.47 + j * 0.6,
        );
      }
      group.add(new T.Mesh(sheet, isPass ? veil : spray));
    }
    const bubbles = new T.BufferGeometry();
    const dots = [];
    for (let i = 0; i < 450; i++)
      dots.push(
        16 * Math.sin(i * 19.13) * 0.5,
        (i % 37) / 37,
        7 + 4 * Math.cos(i * 3.77),
      );
    bubbles.setAttribute("position", new T.Float32BufferAttribute(dots, 3));
    const mist = new T.Points(
      bubbles,
      new T.ShaderMaterial({
        uniforms: { time: clock },
        transparent: true,
        depthWrite: false,
        vertexShader: `uniform float time;varying float fade;void main(){float a=fract(position.y+time*.59);vec3 p=position;p.y=a*5.;p.z+=2.*a;fade=(1.-a)*${isPass ? "0.17" : "1.0"};vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp(640./max(1.,-mv.z),1.,54.);}`,
        fragmentShader: `varying float fade;void main(){gl_FragColor=vec4(.9,.97,1.,fade*.29*(1.-smoothstep(.05,.5,length(gl_PointCoord-.5))));}`,
      }),
    );
    group.add(mist);
  }

  const trunk = new T.InstancedMesh(
    new T.CylinderGeometry(0.007, 0.026, 1, 7).translate(0, 0.5, 0),
    new T.MeshLambertMaterial({ color: 0x543627 }),
    360,
  );
  const branches = [];
  for (let j = 0; j < 38; j++) {
    const y = 0.19 + j * 0.021,
      r = 0.025 + 0.22 * (1 - y) * (0.88 + 0.12 * Math.sin(j * 4));
    const limb = new T.ConeGeometry(r * 0.36, r, 5, 1, true)
      .rotateZ(-1.39)
      .translate(r * 0.46, y, 0)
      .rotateY(j * 2.4);
    branches.push(limb);
  }
  const crown = new T.InstancedMesh(
    mergeGeometries(branches),
    new T.MeshLambertMaterial({ color: 0x2c5944, side: T.DoubleSide }),
    360,
  );

  let trees = 0;
  return {
    passage,
    tree(x: number, y: number, z: number, h: number, angle: number) {
      if (trees >= 360) return false;
      obj.position.set(x, y - 0.18, z);
      obj.scale.setScalar(h);
      obj.rotation.set(0, angle, 0);
      obj.updateMatrix();
      trunk.setMatrixAt(trees, obj.matrix);
      crown.setMatrixAt(trees++, obj.matrix);
      return true;
    },
    stone(x: number, y: number, z: number, size: number, angle: number) {
      if (rocks >= 200) return false;
      boulder(x, y, z, size * 1.2, size * 0.78, size, angle);
      return true;
    },
    finish() {
      trunk.count = crown.count = trees;
      rock.count = rocks;
      for (const mesh of [trunk, crown, rock]) sectors(scene, mesh);
    },
  };
}
// Group static models by azimuth so Three can cull distant sections independently.
function sectors(scene: T.Scene, source: T.InstancedMesh) {
  const bins = Array.from({ length: 10 }, () => [] as T.Matrix4[]);
  for (let i = 0; i < source.count; i++) {
    const m = new T.Matrix4();
    source.getMatrixAt(i, m);
    const a = Math.atan2(m.elements[14], m.elements[12]);
    bins[Math.floor((a / Math.PI + 1) * 5) % 10].push(m);
  }
  for (const matrices of bins) {
    if (!matrices.length) continue;
    const mesh = new T.InstancedMesh(
      source.geometry,
      source.material,
      matrices.length,
    );
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.computeBoundingSphere();
    scene.add(mesh);
  }
  source.dispose();
}
