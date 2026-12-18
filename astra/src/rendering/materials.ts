import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import * as T from "three";

export function materials(scene: T.Scene) {
  const loader = new T.TextureLoader();
  const root = import.meta.env.BASE_URL + "materials/";
  const ready = { value: 0 };
  const skyReady = { value: 0 };
  let remaining = 6;
  function tile(name: string, type: string) {
    const map = loader.load(root + name + "_" + type + "_1k.jpg", () => {
      if (--remaining === 0) ready.value = 1;
    });
    map.wrapS = map.wrapT = T.RepeatWrapping;
    if (type === "diff") map.colorSpace = T.SRGBColorSpace;
    return { value: map };
  }
  const sky = new HDRLoader().load(
    root + "kloofendal_48d_partly_cloudy_puresky_2k.hdr",
    (map) => {
      map.mapping = T.EquirectangularReflectionMapping;
      scene.environment = map;
      scene.environmentIntensity = 0.26;
      skyReady.value = 1;
    },
  );
  return {
    ready,
    skyReady,
    panorama: { value: sky },
    cliff: tile("rock_face_03", "diff"),
    cliffN: tile("rock_face_03", "nor_gl"),
    cliffARM: tile("rock_face_03", "arm"),
    soil: tile("forest_floor", "diff"),
    soilN: tile("forest_floor", "nor_gl"),
    soilARM: tile("forest_floor", "arm"),
  };
}
export const materialCode = `
 uniform float ready,skyReady;
 uniform sampler2D cliff,cliffN,cliffARM,soil,soilN,soilARM,panorama;
 vec3 clouds(vec3 d){
 vec2 coord=vec2(.5+atan(d.z,d.x)*.159155,.5+asin(clamp(d.y,-1.,1.))*.31831);
 vec3 hdr=texture2D(panorama,coord).rgb;
 return hdr/(hdr+vec3(.85));
 }
 vec3 tri(sampler2D m,vec3 q,vec3 w){
 return texture2D(m,q.zy).rgb*w.x+texture2D(m,q.xz).rgb*w.y+texture2D(m,q.xy).rgb*w.z;
 }
`;
export const terrainCode = `
 float rough=.94;
 if(ready>.5){
 vec3 w=N*N;w*=w;w/=max(.001,w.x+w.y+w.z);
 vec3 q=p*.041;
 vec2 ground=p.xz*.105;
 float soilMix=smoothstep(.61,.87,slope)*(1.-smoothstep(24.,68.,p.y));
 vec3 stone=tri(cliff,q,w);
 vec3 arm=mix(tri(cliffARM,q,w),texture2D(soilARM,ground).rgb,soilMix);
 rough=arm.g;
 vec3 floorColor=texture2D(soil,ground).rgb*vec3(.76,1.18,.85);
 base=mix(stone*vec3(1.18,1.05,1.01),floorColor,soilMix)*mix(.42,1.,arm.r);
 vec2 x=texture2D(cliffN,q.zy).rg*2.-1.;
 vec2 y=texture2D(cliffN,q.xz).rg*2.-1.;
 vec2 z=texture2D(cliffN,q.xy).rg*2.-1.;
 vec3 bump=w.x*vec3(0.,x.y,x.x)+w.y*vec3(y.x,0.,y.y)+w.z*vec3(z,0.);
 vec2 g=texture2D(soilN,ground).rg*2.-1.;
 bump=mix(bump,vec3(g.x,0.,g.y),soilMix);
 N=normalize(N+(bump-N*dot(N,bump))*.85);
 slope+=.17*(N.y-slope);
 }
`;
