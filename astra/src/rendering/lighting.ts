import { polar } from "../environment/biome";
import { tunnelMix } from "../ride/extreme";
import * as T from "three";

export function sunlightRig(scene: T.Scene, sun: T.Vector3) {
  const fill = new T.HemisphereLight(
    polar ? 0x98cdff : 0xc8dfff,
    polar ? 0x505583 : 0x887185,
    1.24,
  );
  const key = new T.DirectionalLight(polar ? 0x9dcfff : 0xffd1a2, 3.35);
  const tunnel = new T.PointLight(0x57eaff, 0, 7, 1.6);
  scene.add(fill, key, key.target, tunnel);
  const shadow = key.shadow;
  shadow.autoUpdate = false;
  const previous = new T.Vector3(Infinity, Infinity, Infinity);
  function invalidate() {
    shadow.needsUpdate = true;
  }
  const half = 36;
  Object.assign(shadow.camera, {
    left: -half,
    right: half,
    top: half,
    bottom: -half,
    near: 0.5,
    far: 220,
  });
  shadow.camera.updateProjectionMatrix();
  shadow.bias = -0.00016;
  shadow.normalBias = 0.038;
  shadow.intensity = 0.82;
  const right = new T.Vector3(0, 1, 0).cross(sun).normalize();
  const up = sun.clone().cross(right);
  const uniforms = {
    localDepth: { value: null as T.Texture | null },
    lightProjection: { value: shadow.matrix },
    pixelStep: { value: 0 },
  };
  function setQuality(renderer: T.WebGLRenderer, size: number) {
    renderer.shadowMap.enabled = key.castShadow = size > 0;
    invalidate();
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    uniforms.pixelStep.value = size ? 1 / size : 0;
    if (shadow.mapSize.x !== size) {
      shadow.map?.dispose();
      shadow.map = null;
      if (size) shadow.mapSize.setScalar(size);
    }
  }
  function prepare(root: T.Object3D) {
    root.traverse((obj) => {
      if (!(obj instanceof T.Mesh)) return;
      const m = obj.material;
      if (
        m instanceof T.MeshStandardMaterial ||
        m instanceof T.MeshLambertMaterial
      ) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
  }
  function update(p: T.Vector3, q: T.Quaternion, t: number, mode: number) {
    if (!previous.equals(p)) {
      invalidate();
      previous.copy(p);
    } // Keep the sun's projection aligned to shadow texels as the train moves.
    const target = key.target.position.copy(p);
    const step = 2 * half * uniforms.pixelStep.value;
    if (step)
      for (const axis of [right, up]) {
        const v = target.dot(axis);
        target.addScaledVector(axis, Math.round(v / step) * step - v);
      }
    key.position.copy(target).addScaledVector(sun, 110);
    const blend = tunnelMix(t, mode);
    fill.intensity = 1.24 - 0.85 * blend;
    key.intensity = 3.35 - 3.15 * blend;
    tunnel.position.set(0, 2, -1.5).applyQuaternion(q).add(p);
    tunnel.intensity = blend * (10 + 4 * Math.cos(t * 1800));
  }
  function bind() {
    uniforms.localDepth.value = key.castShadow
      ? (shadow.map?.texture ?? null)
      : null;
  }
  return { invalidate, uniforms, setQuality, prepare, update, bind };
}

// Three r180 stores directional shadow depth packed into RGBA.
export const sunShader = `
#include <packing>
uniform sampler2D localDepth;
uniform mat4 lightProjection;
uniform float pixelStep;
float shadeAt(vec3 pos){
 if(pixelStep==0.)return 1.;
 vec3 uv=(lightProjection*vec4(pos,1.)).xyz;
 float edge=max(abs(uv.x-.5),abs(uv.y-.5));
 if(edge>=.5||uv.z<=0.||uv.z>=1.)return 1.;
 float visible=0.;
 for(int i=0;i<4;i++){
 vec2 delta=vec2(float(i%2)-.5,float(i/2)-.5)*pixelStep;
 visible+=.25*step(uv.z-.00024,unpackRGBAToDepth(texture2D(localDepth,uv.xy+delta)));
 }
 return mix(.32+.68*visible,1.,smoothstep(.37,.5,edge));
}
`;
