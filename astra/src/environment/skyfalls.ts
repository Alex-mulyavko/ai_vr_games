import * as T from "three";

const drift = `
attribute float seed;
uniform float tide;
float lift(){
 return 1.35*sin(tide*(.39+.09*sin(seed))+seed)+.36*sin(.72*tide+seed*2.);
}
`;

export function floating(clock: { value: number }) {
  const installed = new WeakSet<T.Material>();
  return (m: T.Material) => {
    if (installed.has(m)) return;
    installed.add(m);
    const prior = m.onBeforeCompile.bind(m);
    m.onBeforeCompile = (shader, renderer) => {
      prior(shader, renderer);
      shader.uniforms.tide = clock;
      shader.vertexShader =
        drift +
        shader.vertexShader.replace(
          "#include <project_vertex>",
          `
     #ifdef USE_INSTANCING
       transformed.y+=lift()/instanceMatrix[1].y;
     #else
       transformed.y+=lift();
     #endif
     #include <project_vertex>`,
        );
    };
  };
}

export function cascades(
  group: T.Group,
  clock: { value: number },
  noise: T.Texture,
) {
  const pos: number[] = [],
    uv: number[] = [],
    seeds: number[] = [],
    indices: number[] = [];
  return {
    add(
      x: number,
      y: number,
      z: number,
      dx: number,
      dz: number,
      length: number,
      width: number,
      seed: number,
    ) {
      const norm = Math.hypot(dx, dz),
        nx = dx / norm,
        nz = dz / norm;
      // Two intersecting sheets retain depth when viewed along the cliff.
      for (const angle of [0, 1.57]) {
        const ax = nz * Math.cos(angle) + nx * Math.sin(angle),
          az = -nx * Math.cos(angle) + nz * Math.sin(angle);
        for (let i = 0; i <= 24; i++) {
          const t = i / 24,
            drop = t * t,
            reach = Math.min(8, norm * 0.48) * (1 - Math.exp(-t * 7));
          const spread = width * (1 + drop * 3.6) * (angle ? 0.58 : 1);
          const start = pos.length / 3;
          for (const side of [-1, 1]) {
            pos.push(
              x + dx + nx * reach + ax * side * spread,
              y + 0.24 - drop * length,
              z + dz + nz * reach + az * side * spread,
            );
            uv.push(side, t);
            seeds.push(seed);
          }
          if (i)
            indices.push(
              start - 2,
              start - 1,
              start,
              start,
              start - 1,
              start + 1,
            );
        }
      }
    },
    finish() {
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
      geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
      geo.setAttribute("seed", new T.Float32BufferAttribute(seeds, 1));
      geo.setIndex(indices);
      const mesh = new T.Mesh(
        geo,
        new T.ShaderMaterial({
          uniforms: { tide: clock, field: { value: noise } },
          transparent: true,
          depthWrite: false,
          side: T.DoubleSide,
          forceSinglePass: true,
          vertexShader:
            drift +
            `
 varying vec2 v;varying float phase;
 void main(){
 v=uv;phase=seed;
 vec3 p=position;p.y+=lift();p.x+=uv.y*uv.y*uv.y*(3.+1.6*sin(seed+tide+uv.y*8.));
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
 }`,
          fragmentShader: `
 varying vec2 v;varying float phase;uniform sampler2D field;uniform float tide;
 void main(){
 float n=texture2D(field,vec2(v.x*.46+phase,v.y*.24-tide*.105)).r;
 float fog=texture2D(field,vec2(v.x*.18+phase+tide*.012,v.y*.66-tide*.081)).r;
 float core=(1.-smoothstep(.08,.88,abs(v.x)*(1.+v.y*v.y*4.)))*(.42+n*.67);
 float mist=(1.-smoothstep(.05,1.,abs(v.x)))*fog*.67;
 float a=mix(core,mist,smoothstep(.34,.84,v.y))*(1.-smoothstep(.65,1.,v.y));
 gl_FragColor=vec4(mix(vec3(.34,.69,.84),vec3(.95,.98,1.),n),a);
 #include <colorspace_fragment>
 }`,
        }),
      );
      mesh.name = "skyfalls";
      group.add(mesh);
    },
  };
}
