import { polar } from "./biome";
import * as T from "three";
import { curtainT, crossing, lakeEnd, extreme } from "../ride/extreme";
import type { Ride } from "../ride/ride";

// Fixed seeds keep both eyes and paused frames in sync.
export function waterEffects(cart: T.Group, camera: T.PerspectiveCamera) {
  const age = { value: 0 },
    strength = { value: 0 },
    opacity = { value: 1 };
  function particles(
    count: number,
    vertex: string,
    fragment: string,
    overlay = false,
  ) {
    const g = new T.InstancedBufferGeometry();
    const quad = new T.PlaneGeometry(1, 1);
    g.setIndex(quad.index);
    g.setAttribute("position", quad.attributes.position);
    let state = 813;
    const seeds = Float32Array.from(
      { length: count * 4 },
      () => (state = (state * 16807) % 2147483647) / 2147483647,
    );
    g.setAttribute("seed", new T.InstancedBufferAttribute(seeds, 4));
    g.instanceCount = count;
    const m = new T.ShaderMaterial({
      uniforms: { age, strength, opacity },
      transparent: true,
      depthWrite: false,
      depthTest: !overlay,
      vertexShader: `attribute vec4 seed; uniform float age,strength,opacity;
 varying vec2 v; varying float alpha;
 void main(){ v=position.xy*2.; ${vertex} }`,
      fragmentShader: `varying vec2 v; varying float alpha;
 void main(){ ${fragment}
 #include <colorspace_fragment>
 }`,
    });
    const mesh = new T.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = overlay ? 100 : 4;
    mesh.visible = false;
    return mesh;
  }
  // A small head-relative visor instead of a DOM layer, also visible in WebXR.
  const drops = particles(
    174,
    `
 float life=2.2+seed.w*3.6;
 float t=max(0.,age-.12*seed.z);
 float slide=max(0.,t-.18-seed.x*.9);
 vec2 center=(seed.xy-.5)*vec2(3.1,2.14);
 float speed=.06+.22*seed.z;
 center.y-=slide*speed*(.48+.16*slide);
 center.x+=.008*sin(slide*6.+seed.y*80.)*min(1.,slide);
 float r=.003+.021*pow(seed.z,3.);
 float stretch=1.+min(.6,slide*.42);
 alpha=opacity*smoothstep(0.,.07,t)*(1.-smoothstep(life*.38,life,t));
 alpha*=.44+.56*smoothstep(.05,.35,length(center));
 vec2 xy=center+v*r*vec2(1.,stretch);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(xy*1.45,-1.45,1.);
 `,
    `
 vec2 q=v;
 q.x*=1.+.2*q.y;
 float d=length(q);
 if(d>=1.)discard;
 float glint=1.-smoothstep(.025,.25,length(q-vec2(-.32,.43)));
 float lip=smoothstep(.53,.91,d)*smoothstep(.0,.72,-q.y);
 float rim=smoothstep(.63,.86,d);
 vec3 c=mix(vec3(.11,.21,.29),vec3(.82,.96,1.),min(1.,lip+glint));
 float a=(.09+.34*rim+.78*glint+.42*lip)*(1.-smoothstep(.86,1.,d));
 gl_FragColor=vec4(c,alpha*a);
 `,
    true,
  );
  camera.add(drops);
  // Two fans of spray, launched from the lake and swept behind the car.
  const spray = particles(
    1400,
    `
 float side=mod(float(gl_InstanceID),2.)*2.-1.;
 float t=fract(age*(2.4+seed.z*1.4)+seed.x);
 float h=4.*t*(1.-t)*(.45+2.35*seed.y);
 vec3 p=vec3(side*(.85+.45*seed.z+t*(.52+1.18*seed.w)),
 -1.35+h,-4.2+seed.w*1.4+5.6*t);
 vec4 eye=modelViewMatrix*vec4(p,1.);
 float size=.009+.065*pow(seed.z,4.);
 eye.xy+=v*size*vec2(.72,1.6);
 gl_Position=projectionMatrix*eye;
 alpha=strength*(1.-smoothstep(.46,1.,t))*(.9-.47*seed.z);
 `,
    `
 float d=dot(v,v);
 gl_FragColor=vec4(.72,.91,1.,alpha*(1.-smoothstep(.05,1.,d)));
 `,
  );
  cart.add(spray);
  return (ride: Ride, t: number, vr: boolean) => {
    age.value = ride.wetTime;
    opacity.value = vr ? 0.56 : 1;
    const passed = ride.path.mode === 2 && t >= curtainT && ride.wetTime > 0;
    drops.visible = passed && ride.wetTime < 6;
    spray.visible = false;
    if (!passed || age.value > 4) return;
    const { u } = extreme(t);
    strength.value =
      T.MathUtils.smoothstep(u, crossing, crossing + 0.004) *
      (1 -
        T.MathUtils.smoothstep(
          u,
          (polar ? 1.69 : lakeEnd) - 0.005,
          polar ? 1.69 : lakeEnd,
        )) *
      Math.min(1, ride.v / 50);
    spray.visible = strength.value > 0;
  };
}
