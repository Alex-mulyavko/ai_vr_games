import { polar } from "./biome";
import * as T from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { fx } from "../rendering/graphics";

export const airShader = `
uniform float rays,planet,cloudFlight,mirror;
uniform sampler2D lakeImage;
uniform mat4 reflectionMatrix;
float altitudeMist(vec3 ray){
 float band=1.-smoothstep(2.,16.,abs(cameraPosition.y-96.));
 return cloudFlight*band*.73*(1.-exp(-length(ray)*.055));
}
vec3 shafts(vec3 n){
 float forward=max(0.,dot(n,sun));
 vec2 plane=n.xz/max(.08,n.y+.32);
 float stripes=grain(vec2(dot(plane,vec2(-sun.z,sun.x))*.58,seconds*.0009));
 return rays*vec3(1.,.65,.32)*(.04+.43*stripes*stripes)*pow(forward,5.);
}
`;
export const ringsShader = `
 if(planet>.5){
 vec3 pole=normalize(vec3(.36,1.,-.01));
 float denom=dot(n,pole);
 float hit=dot(axis,pole)/max(.001,denom);
 float r=length(n*hit-axis)/.194;
 float bands=.46+.2*sin(160.*r)+.12*sin(71.*r);
 float shape=smoothstep(1.22,1.31,r)*(1.-smoothstep(2.,2.11,r))*smoothstep(.008,.041,abs(r-1.74));
 if(denom>0.&&(d>1.||hit<1.-.194*rim)){
 c=mix(c,vec3(1.,.78,.51)*(.62+.38*max(0.,dot(n,sun))),shape*bands);
 }
 c+=vec3(.28,.48,.9)*exp(-abs(d-1.)*43.);
 }
 c+=shafts(n);
 c=mix(c,vec3(.82,.75,.73),altitudeMist(ray));`;

export function reflections(
  lake: T.Mesh<T.BufferGeometry, T.ShaderMaterial>,
  bind: () => void,
) {
  const mirror = new Reflector(new T.PlaneGeometry(1, 1), {
    textureWidth: 384,
    textureHeight: 384,
    multisample: 0,
  });
  mirror.position.y = -1;
  mirror.rotation.x = -Math.PI / 2;
  mirror.updateMatrixWorld();
  const matrix = new T.Matrix4(),
    inverse = mirror.matrixWorld.clone().invert();
  const uniforms = lake.material.uniforms;
  uniforms.reflectionMatrix = { value: matrix };
  uniforms.lakeImage = { value: mirror.getRenderTarget().texture };
  lake.onBeforeRender = (renderer, scene, camera, geo, mat, group) => {
    bind();
    if (!fx.mirror.value) return;
    lake.visible = false;
    const cart = scene.getObjectByName("vehicle")!;
    const wasVisible = cart.visible;
    cart.visible = false;
    try {
      mirror.onBeforeRender(renderer, scene, camera, geo, mat, group);
      matrix.multiplyMatrices(
        (mirror.material as T.ShaderMaterial).uniforms.textureMatrix.value,
        inverse,
      );
    } finally {
      lake.visible = true;
      cart.visible = wasVisible;
    }
  };
}

export function cloudsLayer(
  scene: T.Scene,
  map: T.Texture,
  clock: { value: number },
) {
  // Back faces cover the view even when the rider is inside a cloud.
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.BackSide,
    uniforms: { noiseField: { value: map }, time: clock },
    vertexShader: `
    varying vec3 eye, pointLocal;
    void main(){
      mat4 mv=modelViewMatrix*instanceMatrix;
      eye=(inverse(mv)*vec4(0.,0.,0.,1.)).xyz;
      pointLocal=position;
      gl_Position=projectionMatrix*mv*vec4(position,1.);
    }`,
    fragmentShader: `
    varying vec3 eye, pointLocal;
    uniform sampler2D noiseField;
    uniform float time;
    void main(){
      vec3 ray=normalize(pointLocal-eye);
      float mid=-dot(eye,ray);
      vec3 closest=eye+ray*mid;
      float span=sqrt(max(0.,1.-dot(closest,closest)));
      float start=max(0.,mid-span);
      float len=max(0.,mid+span-start);
      float mass=0.,light=0.;
      for(int i=0;i<4;i++){
        vec3 p=eye+ray*(start+len*(float(i)+.5)*.25);
        vec2 uv=p.xy*.32+p.z*vec2(.19,-.23)+time*.001;
        float n=texture2D(noiseField,uv).r;
        float d=smoothstep(.02,.68,1.-dot(p,p)+(n-.57)*1.35);
        mass+=d;
        light+=d*clamp(.49+p.y*.64-.22*p.x-.13*p.z+.35*(n-.5),0.,1.);
      }
      float alpha=(1.-exp(-mass*len*.25))*smoothstep(.08,.48,mid+span);
      vec3 color=mix(vec3(.33,.30,.42),vec3(1.,.89,.77),light/max(.001,mass));
      gl_FragColor=vec4(color*${polar ? "vec3(.34,.55,.86)" : "vec3(1.)"},alpha*.79*smoothstep(.22,.56,span));
      #include <colorspace_fragment>
    }`,
  });
  const cloud = new T.InstancedMesh(new T.SphereGeometry(1, 16, 12), mat, 96);
  const obj = new T.Object3D();
  for (let i = 0; i < 32; i++) {
    const a = i * 2.39996,
      r = 244 + 50 * Math.sin(i * 15);
    for (let j = 0; j < 3; j++) {
      const phase = i * 7.19 + j * 2.4;
      const u = a + (j - 1) * 0.096;
      obj.position.set(
        r * Math.cos(u),
        94 + 6 * Math.sin(i) + (j === 1 ? 10 : 0),
        -r * Math.sin(u),
      );
      obj.scale.set(
        25 + 7 * Math.cos(phase),
        j === 1 ? 19 + 7 * Math.sin(phase) : 10 + 3 * Math.cos(phase),
        23 + 6 * Math.sin(phase),
      );
      obj.updateMatrix();
      cloud.setMatrixAt(i * 3 + j, obj.matrix);
    }
  }
  scene.add(cloud);
  return cloud;
}
