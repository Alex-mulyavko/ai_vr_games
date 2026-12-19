import { polar } from "./biome";
import { archipelago } from "./islands";
import { fx } from "../rendering/graphics";
import { airShader, ringsShader, reflections, cloudsLayer } from "./atmosphere";
import { foliage, cliffs } from "./extras";
import { sunlightRig, sunShader } from "../rendering/lighting";
import { nature, basins } from "./nature";
import { createForest, deciduous, shorePlants } from "./forest";
import { materials, materialCode, terrainCode } from "../rendering/materials";
import * as T from "three";

const smooth = T.MathUtils.smoothstep;
function hash(x: number, y: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, z: number, period = 65536) {
  const i = Math.floor(x),
    j = Math.floor(z),
    a = smooth(x - i, 0, 1),
    b = smooth(z - j, 0, 1);
  const v = (u: number, w: number) => hash(u & (period - 1), w & (period - 1));
  return T.MathUtils.lerp(
    T.MathUtils.lerp(v(i, j), v(i + 1, j), a),
    T.MathUtils.lerp(v(i, j + 1), v(i + 1, j + 1), a),
    b,
  );
}
function texture() {
  const size = 512,
    data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = (i % size) / size,
      y = Math.floor(i / size) / size;
    let f = 0;
    for (let k = 8; k <= 512; k *= 2)
      f += (noise(x * k, y * k, k) - 0.5) * Math.pow(8 / k, 0.58);
    data[4 * i] = T.MathUtils.clamp(128 + 155 * f, 0, 255);
    data[4 * i + 1] = hash(i, 19) * 255;
    data[4 * i + 2] = noise(x * 32, y * 32, 32) * 255;
    data[4 * i + 3] = 255;
  }
  const map = new T.DataTexture(data, size, size);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}
function elevation(x: number, z: number) {
  const r = Math.hypot(x, z);
  // Keep the entire swept track corridor clear, including the lowest turn.
  const edge = smooth(Math.abs(r - 245), 57, 144);
  x += 39 * (noise(x / 104, z / 104) - 0.5);
  z += 31 * (noise(z / 89, x / 89) - 0.5);
  let ridge = 0;
  for (let s = 160; s >= 5; s /= 2) {
    ridge += (1 - Math.abs(2 * noise(x / s + 37, z / s + 13) - 1)) * s * 0.67;
  }

  if (polar) {
    const fjord = noise(x / 105 + 4, z / 86 - 3);
    const ledges = Math.floor(ridge / 12) * 8 + ridge * 0.32;
    return (
      -15 +
      19 * fjord +
      3 * noise(x / 16, z / 16) +
      smooth(Math.abs(r - 245), 58, 97) *
        (84 + ledges * 0.62 + smooth(r, 355, 600) * ledges * 0.85)
    );
  }
  const shore = -12 + 18 * noise(x / 65, z / 65) + 4 * noise(x / 12, z / 12);
  return (
    shore + edge * Math.max(0, ridge - 48) * (0.68 + smooth(r, 345, 600) * 1.24)
  );
}
export function landscape(scene: T.Scene) {
  const map = texture();
  const assets = materials(scene);
  const exposure = { value: 1 };
  const clock = { value: 0 };
  const sun = new T.Vector3(-0.86, 0.38, -0.45).normalize();
  const fog = new T.FogExp2(polar ? 0x789ccc : 0xffc5af, 0.00225);
  scene.fog = fog;
  const lowColor = fog.color.clone(),
    mistColor = new T.Color(polar ? 0xabc9e6 : 0xede1dc);
  const lighting = sunlightRig(scene, sun);
  const common =
    sunShader +
    materialCode +
    ` uniform vec3 tubeCut[24];uniform float exposure,passOpen,ripples, seconds;varying float waterDepth;
 uniform sampler2D tex;
 uniform vec3 sun;
 varying vec3 p;
 varying vec3 norm;varying float sunlight;
 float grain(vec2 uv){return texture2D(tex,uv).r;}
 ${airShader} vec3 haze(vec3 c,vec3 ray){
 float d=length(ray);
 float fog=1.-exp(-d*d*.0000025);
 vec3 mist=mix(vec3(.62,.42,.46),vec3(1.,.56,.34),max(dot(normalize(ray),sun),0.));

 #ifdef POLAR
 return mix(mix(c,vec3(.14,.24,.41),fog),vec3(.46,.62,.79),altitudeMist(ray));
 #endif
 vec3 lit=mix(c,mist,fog)+shafts(normalize(ray))*min(1.,d/145.);return mix(lit,vec3(.82,.75,.73),altitudeMist(ray));
 }`;
  function surface(geometry: T.BufferGeometry, fragment: string, sky = false) {
    const mat = new T.ShaderMaterial({
      defines: polar ? { POLAR: 1 } : {},
      uniforms: {
        ...assets,
        exposure: exposure,
        ...fx,
        ...lighting.uniforms,
        seconds: clock,
        passOpen: { value: 0 },
        tex: { value: map },
        sun: { value: sun },
      },
      side: sky ? T.BackSide : T.FrontSide,
      depthWrite: !sky,
      vertexShader: `varying vec3 p;varying vec3 norm;varying float sunlight;attribute float depthToBed;varying float waterDepth;void main(){
 p=(modelMatrix*vec4(position,1.)).xyz;norm=normal;sunlight=uv.x;waterDepth=depthToBed;
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      fragmentShader:
        common +
        "\nvoid main(){vec3 ray=p-cameraPosition;vec3 dir=normalize(ray);\n" +
        fragment +
        `
 gl_FragColor=vec4(c*exposure,1.);
 #include <colorspace_fragment>
 }`,
    });
    const mesh = new T.Mesh(geometry, mat);
    mesh.onBeforeRender = lighting.bind;
    scene.add(mesh);
    return mesh;
  }
  const sky = surface(
    new T.SphereGeometry(1240, 48, 24),
    `
 vec3 n=dir;
 float s=max(0.,dot(n,sun));
 vec3 c=mix(vec3(1.,.52,.34),vec3(.105,.145,.32),smoothstep(.01,.48,n.y));
 c=mix(c,vec3(.008,.014,.063),smoothstep(.35,.88,n.y));
 c+=vec3(1.,.53,.21)*(pow(s,12.)*.68+pow(s,300.)*2.+smoothstep(.99945,.9996,s)*5.);
 c+=smoothstep(.3,.75,n.y)*smoothstep(.91,1.,texture2D(tex,n.xz/(1.1+n.y)).g)*.7;vec3 axis=normalize(vec3(-.32,.4,-1.));
 vec3 photo=clouds(n); c=mix(c,c*.4+photo*vec3(.94,.75,.68),skyReady*.85*smoothstep(.015,.19,n.y));vec3 offset=n-axis;
 float d=length(offset)/.194;
 float rim=sqrt(max(0.,1.-d*d));
 float lat=offset.y+.28*offset.x+.03*rim;
 float bands=grain(vec2(lat*.18,lat*3.))+.09*sin(lat*230.);
 vec3 globe=mix(vec3(.08,.045,.17),vec3(1.,.57,.34),bands)*(.3+max(0.,dot(offset/.194-axis*rim,sun)));
 c=mix(c,globe+vec3(.9,.39,.21)*pow(1.-rim,3.),1.-smoothstep(.995,1.005,d));
 c+=vec3(.36,.15,.07)*exp(-abs(d-1.)*15.);
 ${ringsShader} vec2 uv=n.xz/max(.065,n.y)*vec2(.092,.142);
 vec2 drift=vec2(seconds*.00085,seconds*.00031);
 float high=grain(uv*.61-drift*.42);
 float field=grain(uv+drift)*.64+grain(uv*2.8+drift*1.6)*.25+grain(uv*7.+drift)*.11;
 float horizon=smoothstep(.035,.19,n.y);
 float veil=smoothstep(.46,.76,high)*horizon*.38;
 c=mix(c,vec3(.71,.58,.62),veil);
 float opacity=smoothstep(.365,.67,field)*horizon*(1.-smoothstep(.68,1.,n.y)*.65);
 float edge=grain(uv+drift+sun.xz*.014);
 vec3 cloudColor=mix(vec3(.28,.215,.31),vec3(1.,.81,.65),clamp(.35+field*.64+(field-edge)*1.4,0.,1.));
 cloudColor+=vec3(1.,.51,.22)*pow(s,9.)*(1.-opacity);
 c=mix(c,cloudColor,opacity*.86);
 #ifdef POLAR
 vec3 night=mix(vec3(.115,.22,.38),vec3(.004,.009,.054),smoothstep(-.02,.55,n.y));
 c=night+c*vec3(.048,.086,.17);
 vec2 arc=n.xz/max(.2,n.y+.23);
 float fold=grain(arc*.098+vec2(seconds*.002,0.));
 float ribbon=n.y-.34-.12*sin(arc.x*3.+arc.y*2.+seconds*.09)-.16*(fold-.5);
 float beams=grain(vec2((arc.x+.48*arc.y)*1.55+seconds*.013,fold*.15));
 float glow=smoothstep(-.055,.01,ribbon)*exp(-max(0.,ribbon)*8.);
 c+=mix(vec3(.018,.86,.52),vec3(.42,.09,.78),smoothstep(.015,.22,ribbon))*glow*(.23+.91*beams)*smoothstep(.07,.22,n.y);
 c+=smoothstep(.961,1.,texture2D(tex,n.xz/(1.1+n.y)).g)*smoothstep(.24,.8,n.y);
 #endif
 `,
    true,
  );
  sky.onBeforeRender = (_r, _s, camera) => {
    sky.position.setFromMatrixPosition(camera.matrixWorld);
    sky.updateMatrixWorld();
  };
  sky.frustumCulled = false;
  const count = 288,
    step = 5,
    half = (count * step) / 2;
  const grid = new T.PlaneGeometry(half * 2, half * 2, count, count).rotateX(
    -Math.PI / 2,
  );
  const verts = grid.attributes.position;
  for (let i = 0; i < verts.count; i++)
    verts.setY(
      i,
      basins(
        verts.getX(i),
        verts.getZ(i),
        elevation(verts.getX(i), verts.getZ(i)),
      ),
    );
  grid.computeVertexNormals(); // Bake sun visibility into the otherwise unused first UV component.
  for (let i = 0; i < verts.count; i++) {
    const x = i % (count + 1),
      z = Math.floor(i / (count + 1));
    let visibility = 1;
    for (let dx = 2; dx <= Math.min(75, x); dx += 2) {
      const dz = Math.round((dx * sun.z) / sun.x);
      if (dz > z) break;
      const blocker = verts.getY(i - dx - dz * (count + 1));
      const clearance = verts.getY(i) - (dx * step * sun.y) / sun.x - blocker;
      visibility = Math.min(visibility, smooth(clearance, -6, 6));
      if (!visibility) break;
    }
    grid.attributes.uv.setX(i, visibility);
  }
  surface(
    grid,
    `
 vec3 N=normalize(norm);
 vec2 uv=vec2(p.x+.51*p.z,p.z*.63-p.x*.39+p.y);
 float rock=grain(uv*.012)+.45*grain(uv*.068)+.22*grain(uv*.28)-.84;
 float layer=grain(vec2(uv.x*.001,p.y*.016+rock*.04));
 float slope=N.y+.24*rock;
 vec3 base=mix(vec3(.058,.042,.066),vec3(.34,.197,.138),layer);
 base=mix(base,vec3(.055,.12,.088),smoothstep(.65,.91,slope)*(1.-smoothstep(26.,73.,p.y)));
 ${terrainCode} base=mix(base,vec3(.84,.86,.96),smoothstep(108.,134.,p.y+rock*32.+(slope-.6)*57.));
 base*=max(.28,1.+rock*.94);
 float lit=shadeAt(p)*(.18+.82*sunlight)*max(0.,dot(N,sun)+.13*rock);
 vec3 c=base*(vec3(.34,.43,.68)+vec3(1.52,.91,.52)*lit);
 c+=.09*(1.-rough)*lit*pow(max(0.,dot(reflect(dir,N),sun)),16.); c*=.6+.4*smoothstep(-1.,10.,p.y);

 #ifdef POLAR
 vec3 snow=mix(vec3(.07,.12,.22),vec3(.69,.86,1.),smoothstep(.38,.81,slope+rock*.12));
 c=snow*(vec3(.23,.33,.53)+vec3(.51,.69,.87)*lit)*(.95+rock*.37);
 #endif
 c=haze(c,ray);
 `,
  );
  // Interpolate signed depth on the terrain's exact triangles, including
  // land vertices. Omit dry cells and clip the waterline before shading.
  const waterGrid = new T.BufferGeometry();
  const flat = verts.clone();
  const depths = new Float32Array(verts.count);
  const wet: number[] = [];
  for (let i = 0; i < verts.count; i++) {
    depths[i] = -1 - verts.getY(i);
    flat.setY(i, -1);
  }
  const ids = grid.index!.array;
  for (let i = 0; i < ids.length; i += 3) {
    const a = ids[i],
      b = ids[i + 1],
      c = ids[i + 2];
    if (Math.max(depths[a], depths[b], depths[c]) > 0) wet.push(a, b, c);
  }
  waterGrid.setAttribute("position", flat);
  waterGrid.setAttribute("uv", grid.attributes.uv);
  waterGrid.setAttribute("normal", grid.attributes.normal);
  waterGrid.setAttribute("depthToBed", new T.BufferAttribute(depths, 1));
  waterGrid.setIndex(wet);
  const cut = Array.from({ length: 24 }, () => new T.Vector3());
  const waterPass = { value: 0 };
  const lake = surface(
    waterGrid,
    `
 
 #ifdef POLAR
 if(passOpen>.5){
   float u=1.+(atan(-p.z,p.x)/6.2831853+1.);
   if(u>1.68&&u<1.8&&abs(length(p.xz)-245.)<13.){
     int start=u<1.74?0:12;
     for(int j=0;j<11;j++){
       vec3 a=tubeCut[start+j],b=tubeCut[start+j+1]-a;
       vec3 d=p-a-b*clamp(dot(p-a,b)/max(.001,dot(b,b)),0.,1.);
       if(dot(d,d)<18.9)discard;
     }
   }
 }
 #endif
 float depth=waterDepth;
 if(depth<=0.)discard;
 vec2 uv=p.xz*vec2(.044,.16);
 float waves=grain(uv+vec2(seconds*.012,0.))+.42*grain(uv*3.1-seconds*.024)-.71;
 vec3 waterN=normalize(vec3(.09*waves,1.,.23*waves));
 if(ripples>.5){
 vec2 drift=vec2(.017,-.036)*seconds;
 vec2 chop=vec2(grain(p.xz*.082+drift),grain(p.zx*.17-drift*1.6))-.5;
 waterN=normalize(waterN+vec3(chop.x,0.,chop.y)*.31);
 waves+=dot(chop,vec2(.31,.24));
 }
 float fres=pow(1.-abs(dot(dir,waterN)),4.);
 vec3 c=mix(vec3(.012,.093,.116),vec3(.41,.31,.34),clamp(fres+waves*.19,0.,1.));
 vec3 reflected=reflect(dir,waterN); c=mix(c,clouds(reflected)*vec3(.7,.83,.94),skyReady*(.12+.51*fres));
 c=mix(vec3(.081,.26,.218)+waves*.06,c,smoothstep(.0,5.6,depth));
 c+=vec3(.26,.29,.28)*(1.-smoothstep(.0,.42,depth)) *smoothstep(.32,.72,grain(uv*.47+seconds*.01));
 if(mirror>.5){vec4 projected=reflectionMatrix*vec4(p,1.);vec2 xy=projected.xy/projected.w+vec2(waves*.011,waves*.025);vec3 image=texture2D(lakeImage,clamp(xy,.001,.999)).rgb;c=mix(c,image*vec3(.74,.88,.96),(.31+.52*fres)*smoothstep(.1,1.6,depth));} float glint=max(0.,dot(reflect(dir,waterN),sun));
 c+=vec3(1.,.59,.26)*pow(glint,135.)*1.6;c*=mix(1.,shadeAt(p),.48);
 #ifdef POLAR
 float ice=1.-smoothstep(1.8,3.2,depth+grain(p.xz*.021)*2.);
 float seam=1.-smoothstep(.0,.027,abs(grain(p.xz*.009)-.5));
 c=mix(c*vec3(.33,.66,.95),vec3(.21,.43,.61)+.17*seam+.14*waves,ice);
 #endif
 if(ripples>.5){float foam=1.-smoothstep(.1,1.2,depth+waves*.45); c+=foam*smoothstep(.35,.76,grain(p.xz*.24+seconds*.021))*vec3(.6,.78,.89);c+=vec3(.8,.93,1.)*pow(glint,355.)*.85;} c=haze(c,ray);
 `,
  );

  lake.material.uniforms.passOpen = waterPass;
  lake.material.uniforms.tubeCut = { value: cut };
  lake.material.polygonOffset = true;
  lake.material.polygonOffsetFactor = 0;
  lake.material.polygonOffsetUnits = -1;

  reflections(lake, lighting.bind);
  const cloud = cloudsLayer(scene, map, clock);
  const updateCliffs = cliffs(scene, lighting.invalidate);
  const close = nature(scene, assets, map, clock);
  const forest = createForest();
  const obj = new T.Object3D();
  const stones = new T.InstancedMesh(
    new T.IcosahedronGeometry(1),
    new T.MeshLambertMaterial({ flatShading: true }),
    1300,
  );
  let stoneCount = 0;
  forest.name = "conifers";
  const grove = polar ? null : deciduous(),
    shore = shorePlants(polar);
  let broad = 0,
    plants = 0;
  let k = 0;
  for (let i = 0; i < 72000; i++) {
    const x = hash(i, 1) * 840 - 420,
      z = hash(i, 2) * 840 - 420;
    const u = (x + half) / step,
      v = (z + half) / step,
      a = Math.floor(u),
      b = Math.floor(v);
    const id = b * (count + 1) + a,
      fx = u - a,
      fz = v - b;
    const y =
      fx + fz < 1
        ? verts.getY(id) * (1 - fx - fz) +
          verts.getY(id + 1) * fx +
          verts.getY(id + count + 1) * fz
        : verts.getY(id + count + 2) * (fx + fz - 1) +
          verts.getY(id + 1) * (1 - fz) +
          verts.getY(id + count + 1) * (1 - fx);
    if (
      plants < shore.instanceMatrix.count &&
      y > -0.68 &&
      y < 1.45 &&
      noise(x / 18, z / 18) > 0.49 &&
      grid.attributes.normal.getY(id) > 0.84
    ) {
      const size = 0.72 + hash(i, 42) * 1.13;
      obj.position.set(x, y - 0.06, z);
      obj.scale.set(size, size * 0.82, size);
      obj.rotation.set(0, i * 2.4, 0);
      obj.updateMatrix();
      shore.setMatrixAt(plants, obj.matrix);
      shore.setColorAt(
        plants++,
        new T.Color(
          polar ? 0xaaced8 : hash(i, 16) > 0.38 ? 0xb8b659 : 0x769747,
        ),
      );
    }
    if (stoneCount < 1300 && y > -2.3 && y < 3.5 && hash(i, 21) < 0.22) {
      const size = 0.4 + hash(i, 25) ** 2 * 2.5;
      if (
        size > 1.4 &&
        Math.abs(Math.hypot(x, z) - 245) < 57 &&
        close.stone(x, y - 0.2, z, size, hash(i, 27) * 6)
      )
        continue;
      obj.scale.set(size, size * 0.59, size * 0.87);
      obj.position.set(x, y - 0.16, z);
      obj.rotation.set(0, hash(i, 27) * 6, 0);
      obj.updateMatrix();
      stones.setMatrixAt(stoneCount, obj.matrix);
      stones.setColorAt(
        stoneCount++,
        new T.Color().setHSL(0.06, 0.14, 0.22 + hash(i, 28) * 0.18),
      );
      continue;
    }
    if (
      y < 0.3 ||
      y > (polar ? 52 : 72) ||
      grid.attributes.normal.getY(id) < 0.73 ||
      noise(x / 34, z / 34) < 0.34
    )
      continue;
    if (polar && hash(i, 39) > 0.56) continue;
    const corridor = Math.abs(Math.hypot(x, z) - 245) < 57;
    const h = Math.min(corridor ? 7 - y : 14, 3 + hash(i, 5) * 8);
    if (h < 2) continue;
    if (
      grove &&
      broad < grove.instanceMatrix.count &&
      y < 35 &&
      noise(x / 42 + 16, z / 42) > 0.58 &&
      hash(i, 33) < 0.67
    ) {
      obj.position.set(x, y + h * 0.5 - 0.18, z);
      obj.scale.set(h * 0.91, h, h * 0.91);
      obj.rotation.set(0, i * 2.4, 0);
      obj.updateMatrix();
      grove.setMatrixAt(broad, obj.matrix);
      grove.setColorAt(
        broad++,
        new T.Color(
          noise(x / 63, z / 63 + 4) > 0.64 ? 0xffab68 : 0xc8ec9f,
        ).multiplyScalar(0.64 + hash(i, 9) * 0.34),
      );
      continue;
    }
    if (k >= forest.instanceMatrix.count) continue;
    if (corridor && h > 3 && close.tree(x, y, z, h, hash(i, 6) * 6)) continue;
    const color = new T.Color().setHSL(
      0.39 + hash(i, 8) * 0.09,
      0.32,
      0.69 + hash(i, 9) * 0.28,
    );
    obj.rotation.y = hash(i, 6) * 6;

    const span = h * (0.42 + hash(i, 11) * 0.19);
    obj.scale.set(span, h, span);
    obj.position.set(x, y + h * 0.5 - 0.26, z);
    obj.updateMatrix();
    forest.setMatrixAt(k, obj.matrix);
    forest.setColorAt(k++, color);
  }
  close.finish();
  forest.count = k;
  shore.count = plants;
  scene.add(shore);
  if (grove) {
    grove.count = broad;
    scene.add(grove);
  }
  stones.count = stoneCount;
  scene.add(forest, stones);
  const trees = foliage(forest, clock);
  const islands = polar
    ? null
    : archipelago(scene, assets, forest, clock, map, (x, z, r) => {
        let high = 0;
        for (
          let row = Math.floor((z - r + half) / step);
          row <= Math.ceil((z + r + half) / step);
          row++
        ) {
          for (
            let col = Math.floor((x - r + half) / step);
            col <= Math.ceil((x + r + half) / step);
            col++
          )
            high = Math.max(high, verts.getY(row * (count + 1) + col));
        }
        return high;
      });
  return {
    cut,
    exposure,
    waterPass,
    lighting,
    altitude(y: number) {
      const band =
        fx.cloudFlight.value *
        (1 - T.MathUtils.smoothstep(Math.abs(y - 96), 2, 16));
      fog.density = 0.00225 + 0.016 * band;
      fog.color.copy(lowColor).lerp(mistColor, band);
    },
    applyLandscape() {
      trees();
      shore.visible = !!fx.firs.value;
      islands?.();
      updateCliffs();
      cloud.visible = !!fx.cloudFlight.value;
    },
    passage: close.passage,
    water: (dt: number) => {
      clock.value += dt;
    },
  };
}
