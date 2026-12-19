import { fx } from "../rendering/graphics.ts";
import * as T from "three";

// Tileable ice. Pack cloudy inclusions, fractures and two scales of grain.
let shared: T.DataTexture | undefined;
function iceMap() {
  if (shared) return shared;
  const n = 512,
    pixels = new Uint8Array(n * n * 4);
  let seed = 41;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const values = Float32Array.from({ length: n * n }, random);
  function noise(x: number, y: number, k: number) {
    const a = Math.floor(x * k),
      b = Math.floor(y * k);
    const at = (u: number, v: number) =>
      values[(u & (k - 1)) + n * (v & (k - 1))];
    const dx = x * k - a,
      dy = y * k - b;
    return T.MathUtils.lerp(
      T.MathUtils.lerp(at(a, b), at(a + 1, b), dx),
      T.MathUtils.lerp(at(a, b + 1), at(a + 1, b + 1), dx),
      dy,
    );
  }
  for (let i = 0; i < n * n; i++) {
    const u = (i % n) / n,
      v = Math.floor(i / n) / n;
    const m =
      noise(u, v, 8) * 0.49 +
      noise(u, v, 16) * 0.25 +
      noise(u, v, 32) * 0.14 +
      noise(u, v, 64) * 0.08 +
      noise(u, v, 128) * 0.04;
    const x = u * 8 + m * 0.39,
      y = v * 8 + noise(u, v, 32) * 0.075;
    let near = 8,
      next = 8;
    for (let a = Math.floor(x) - 1; a <= Math.floor(x) + 1; a++) {
      for (let b = Math.floor(y) - 1; b <= Math.floor(y) + 1; b++) {
        const id = (a & 7) + (b & 7) * 8;
        const d = (x - a - values[id]) ** 2 + (y - b - values[id + 64]) ** 2;
        if (d < near) {
          next = near;
          near = d;
        } else if (d < next) next = d;
      }
    }
    pixels[i * 4] = m * 255;
    pixels[i * 4 + 1] =
      255 * Math.exp(-47 * (next - near)) * (0.25 + 0.75 * noise(u, v, 16));
    pixels[i * 4 + 2] = noise(u, v, 128) * 255;
    pixels[i * 4 + 3] = random() * 255;
  }
  const map = new T.DataTexture(pixels, n, n);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return (shared = map);
}

const field = `
uniform sampler2D iceField;
vec4 strata(vec3 p){
 vec2 st=vec2(p.x+.63*p.z,p.y+.32*p.z-.21*p.x);
 vec4 cloud=texture2D(iceField,st*.039);
 vec4 flake=texture2D(iceField,vec2(p.z-p.x*.4,p.y*.72+p.x*.23)*.17+cloud.r*.045);
 return vec4(cloud.r*.65+flake.r*.35,cloud.g+.32*flake.g,flake.b,flake.a);
}
// Bright ceiling apertures, blue rock and dark floor in a local section.
vec3 cavern(vec3 p,vec3 d){
 vec4 f=strata(p);
 float ceiling=smoothstep(.23,.98,d.y);
 float split=pow(max(0.,1.-abs(d.x+.24*d.z)),14.)*ceiling;
 vec3 sky=mix(vec3(.008,.045,.11),vec3(.16,.55,.74),smoothstep(.18,.86,f.x));
 return sky*(.38+.74*ceiling)+vec3(.46,.86,1.)*(f.y+split*2.4);
}
`;

let maps: Record<string, T.IUniform> | undefined;
function icePBR() {
  if (!maps) {
    maps = {};
    const loader = new T.TextureLoader();
    for (const channel of ["Color", "Roughness", "NormalGL", "Displacement"]) {
      const tex = loader.load(
        import.meta.env.BASE_URL +
          "materials/Ice002_1K-JPG_" +
          channel +
          ".jpg",
      );
      tex.wrapS = tex.wrapT = T.RepeatWrapping;
      if (channel === "Color") tex.colorSpace = T.SRGBColorSpace;
      maps["ice" + channel] = { value: tex };
    }
  }
  return maps;
}
export function glacierMaterial() {
  const mat = new T.MeshStandardMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.31,
    envMapIntensity: 0.17,
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, icePBR(), {
      icePbr: fx.icePbr,
      scatter: fx.scatter,
      relief: fx.relief,
    });
    shader.uniforms.iceField = { value: iceMap() };
    shader.vertexShader =
      "varying vec3 frost;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nfrost=position;",
      );
    shader.fragmentShader =
      "varying vec3 frost;\n" +
      "uniform sampler2D iceColor,iceRoughness,iceNormalGL,iceDisplacement;uniform float icePbr,scatter,relief;\n" +
      field +
      shader.fragmentShader.replace(
        "#include <normal_fragment_maps>",
        `
   #include <normal_fragment_maps>
   vec4 f=strata(frost);
   float rime=smoothstep(.49,.85,f.r+.09*f.b);
   vec3 n0=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
   normal=normalize(mix(normal,n0,.36)+vec3(f.r-.5,f.b-.5,f.a-.5)*.105);
   vec3 V=normalize(vViewPosition);

   vec2 st=vec2(frost.x+.51*frost.z,frost.y+.57*frost.z-.23*frost.x)*.113;
   vec3 incident=inverseTransformDirection(-V,viewMatrix);
   if(icePbr>.5){
     float height=texture2D(iceDisplacement,st).r;
     if(relief>.5) st+=incident.xy*(height-.5)*.063;
     vec3 colorIce=texture2D(iceColor,st).rgb;
     diffuseColor.rgb*=.54+1.4*vec3(dot(colorIce,vec3(.22,.67,.11)));
     roughnessFactor=clamp(.1+.48*texture2D(iceRoughness,st).r+.17*rime,.09,.85);
     vec3 tangentIce=texture2D(iceNormalGL,st).xyz*2.-1.;
     vec3 tx=dFdx(-vViewPosition),ty=dFdy(-vViewPosition);
     vec2 sx=dFdx(st),sy=dFdy(st);
     vec3 r1=cross(ty,normal),r2=cross(normal,tx);
     vec3 T=r1*sx.x+r2*sy.x,B=r1*sx.y+r2*sy.y;
     normal=normalize(normal+.57*(T*tangentIce.x+B*tangentIce.y)*inversesqrt(max(1.e-16,max(dot(T,T),dot(B,B)))));
   }
   vec3 bounce=inverseTransformDirection(reflect(-V,normal),viewMatrix);
   float rim=pow(1.-max(0.,dot(V,normal)),4.);
   vec3 sub=inverseTransformDirection(refract(-V,normal,.763),viewMatrix);
   vec4 trapped=f;
   if(relief>.5){
    trapped=strata(frost+sub*.52);
    for(int i=1;i<=3;i++){
     vec3 q=frost+sub*(.12*float(i));
     vec4 layer=texture2D(iceField,vec2(q.x+.46*q.z,q.y-.32*q.z)*.064);
     float bubble=smoothstep(.91,.998,layer.a)*smoothstep(.55,.85,layer.b);
     trapped.g+=layer.g*.32+bubble*.75;
    }
   }
   if(scatter>.5){
     float thickness=1.-smoothstep(.35,.94,trapped.r);
     float back=pow(max(0.,dot(incident,normalize(vec3(-.86,.38,-.45)))),4.);
     totalEmissiveRadiance+=vec3(.038,.32,.46)*exp(-thickness*2.3)*(.33+back+.36*rime);
   }
   float cracks=(f.g+.34*trapped.g)*smoothstep(.22,.68,f.r);
   diffuseColor.rgb=mix(diffuseColor.rgb*vec3(.5,.75,.94),vec3(.63,.83,.94),rime*.56);
   totalEmissiveRadiance+=vec3(.009,.068,.137)*(.24+f.r+trapped.r*.46)
    +vec3(.32,.68,.84)*(.39*cracks+.09*rime)
    +cavern(frost+bounce*9.,bounce)*(.055+.42*rim)*(1.-.73*rime);
   `,
      );
  };
  return mat;
}

export function crystalMaterial() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    vertexColors: true,
    uniforms: {
      iceField: { value: iceMap() },
      probe: { value: null },
      probeWeight: { value: 0 },
    },
    vertexShader: `
 attribute vec4 tunnel;
 attribute vec4 section;
 varying vec4 bore,axis;
 varying vec3 world,tint; varying vec2 facet;
 void main(){
   facet=uv;world=position;tint=color;bore=tunnel;axis=section;
   gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
 }`,
    fragmentShader:
      field +
      `
 varying vec4 bore,axis;
 varying vec3 world,tint; varying vec2 facet;
 uniform samplerCube probe;uniform float probeWeight;
 // Intersect rays with the local cave cylinder, separately for each eye.
 vec3 sampleWall(vec3 d){
   vec3 delta=world-bore.xyz;
   vec3 p=delta-axis.xyz*dot(delta,axis.xyz);
   vec3 ray=d-axis.xyz*dot(d,axis.xyz);
   float a=max(.001,dot(ray,ray)),b=dot(p,ray);
   float t=(sqrt(max(0.,b*b+a*(bore.w*bore.w-dot(p,p))))-b)/a;
   return cavern(world+d*clamp(t,.12,26.),d);
 }
 void main(){
   vec3 eye=normalize(cameraPosition-world);
   vec3 n=normalize(cross(dFdx(world),dFdy(world)));
   vec4 haze=strata(world*1.8);
   n=normalize(n+.024*(haze.zwx-.5));
   float cosine=clamp(dot(eye,n),0.,1.);
   float fresnel=.018+.982*pow(1.-cosine,5.);
   vec3 reflected=reflect(-eye,n);
   vec3 bent=refract(-eye,n,1./1.31);
   vec3 absorb=exp(-vec3(.98,.32,.1)*axis.w/max(.55,cosine));
   vec3 through=sampleWall(bent)*absorb;
   vec3 sheen=sampleWall(reflected);if(probeWeight>0.)sheen=mix(sheen,textureCube(probe,reflected).rgb*1.3,probeWeight);
   float glint=pow(max(0.,dot(reflected,normalize(vec3(.23,1.,-.28)))),40.);
   vec3 body=through*(.53+.7*tint)+tint*(.145+.32*haze.x);
   vec3 c=mix(body,sheen,.11+.12*probeWeight+.74*fresnel)+vec3(.63,.91,1.)*(glint+dot(haze.yz,vec2(.42,.05)));
   vec2 e=vec2(facet.x,1.-facet.x-facet.y);
   vec2 line=1.-smoothstep(vec2(0.),max(vec2(.002),fwidth(e)*.94),e);
   float rim=max(line.x,line.y)*(.16+.43*pow(1.-cosine,2.)+.31*glint+.12*haze.x);
   c+=vec3(.48,.85,1.)*rim;
   gl_FragColor=vec4(c,clamp(.56+.18*axis.w+.36*fresnel+.3*rim+.25*haze.y,.4,.97));
   #include <colorspace_fragment>
 }`,
  });
}
