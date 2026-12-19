import { crystalMaterial } from "./iceMaterials.ts";
import * as T from "three";

// Batch all mineral faces, including the pointed ends, in a single mesh.
export function minerals(parent: T.Group) {
  const xyz: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const tunnels: number[] = [],
    sections: number[] = [];
  const bore = new T.Vector4(),
    section = new T.Vector4();
  function setSection(p: T.Vector3, d: T.Vector3, r: number) {
    bore.set(p.x, p.y, p.z, r);
    section.set(d.x, d.y, d.z, 0);
  }
  const edgeUV: number[] = [];
  const sectors: number[] = [];
  const beams: T.Matrix4[] = [];
  function face(
    a: T.Vector3,
    b: T.Vector3,
    c: T.Vector3,
    color: T.Color,
    glint: number,
  ) {
    const base = xyz.length / 3;
    xyz.push(...a.toArray(), ...b.toArray(), ...c.toArray());
    for (const light of [glint * 0.5, glint * 0.82, glint * 1.6])
      colors.push(color.r * light, color.g * light, color.b * light);
    for (let i = 0; i < 3; i++) {
      tunnels.push(bore.x, bore.y, bore.z, bore.w);
      sections.push(section.x, section.y, section.z, section.w);
    }
    indices.push(base, base + 2, base + 1);
  }
  function shard(
    root: T.Vector3,
    axis: T.Vector3,
    r: number,
    tint: number,
    icicle = false,
  ) {
    section.w = r * 1.7;
    const dir = axis.clone().normalize();
    const right = new T.Vector3(1, 0, 0).cross(dir).normalize();
    const across = dir.clone().cross(right);
    const tip = root.clone().add(axis),
      color = new T.Color(tint);
    function edge(k: number, top: boolean) {
      const a = (k * Math.PI) / 3;
      const scale = top ? (icicle ? 0.34 : 0.8) : 1;
      return root
        .clone()
        .addScaledVector(axis, top ? 0.68 + 0.09 * Math.sin(a) : 0)
        .addScaledVector(right, scale * r * Math.sin(a))
        .addScaledVector(across, scale * r * Math.cos(a));
    }
    for (let k = 0; k < 6; k++) {
      const a = edge(k, false),
        b = edge(k + 1, false),
        c = edge(k, true),
        d = edge(k + 1, true);
      const light = 0.7 + 0.33 * Math.cos(4 * k + root.x);
      // Distance to the physical facet edges, excluding the triangulation diagonal.
      edgeUV.push(0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 1);
      face(a, b, c, color, light);
      face(b, d, c, color, light * 0.9);
      face(c, d, tip, color, light * 1.5);
    }
  }
  function shaft(from: T.Vector3, to: T.Vector3, r: number) {
    const axis = to.clone().sub(from);
    beams.push(
      new T.Matrix4().compose(
        from.clone().lerp(to, 0.5),
        new T.Quaternion().setFromUnitVectors(
          new T.Vector3(0, 1, 0),
          axis.clone().normalize(),
        ),
        new T.Vector3(r, axis.length(), r),
      ),
    );
  }
  function finish() {
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
    geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    geo.setAttribute("tunnel", new T.Float32BufferAttribute(tunnels, 4));
    geo.setAttribute("section", new T.Float32BufferAttribute(sections, 4));
    geo.setAttribute("uv", new T.Float32BufferAttribute(edgeUV, 2));
    geo.setIndex(indices);
    const rock = new T.Mesh(geo, crystalMaterial());
    rock.userData.sectors = sectors;
    rock.name = "crystals";
    parent.add(rock);
    // Tapered volumes, with soft edges calculated for each eye.
    const light = new T.InstancedMesh(
      new T.CylinderGeometry(0.23, 1, 1, 12, 1, true),
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        side: T.BackSide,
        vertexShader: `
     varying float level;
     varying vec3 radial,eye;
     void main(){
       mat4 mv=modelViewMatrix*instanceMatrix;
       vec4 p=mv*vec4(position,1.);
       radial=mat3(mv)*vec3(position.x,0.,position.z);
       eye=-p.xyz;
       level=uv.y;
       gl_Position=projectionMatrix*p;
     }`,
        fragmentShader: `
     varying float level;
     varying vec3 radial,eye;
     void main(){
       float facing=abs(dot(normalize(radial),normalize(eye)));
       float glow=facing*facing*smoothstep(0.,.6,level)*(.15+.68*level*level);
       gl_FragColor=vec4(.62,.89,1.,glow*smoothstep(.2,2.,length(eye)));
     }`,
      }),
      beams.length,
    );
    beams.forEach((m, i) => light.setMatrixAt(i, m));
    light.name = "sunbeams";
    parent.add(light);
  }
  return {
    begin: () => sectors.push(indices.length),
    setSection,
    shard,
    shaft,
    finish,
  };
}
