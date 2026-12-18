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
  let ridge = 0;
  for (let s = 160; s >= 5; s /= 2) {
    ridge += (1 - Math.abs(2 * noise(x / s + 37, z / s + 13) - 1)) * s * 0.67;
  }
  const shore = -12 + 18 * noise(x / 65, z / 65) + 4 * noise(x / 12, z / 12);
  return (
    shore + edge * Math.max(0, ridge - 48) * (0.75 + smooth(r, 345, 600) * 1.32)
  );
}
export function landscape(scene: T.Scene) {
  const map = texture();
  const sun = new T.Vector3(-0.86, 0.38, -0.45).normalize();
  scene.fog = new T.FogExp2(0xffc5af, 0.00225);
  scene.add(new T.HemisphereLight(0xffecff, 0x8561b4, 1.8));
  const light = new T.DirectionalLight(0xffc797, 3);
  light.position.copy(sun);
  scene.add(light);
  const common = `
 uniform sampler2D tex;
 uniform vec3 sun;
 varying vec3 p;
 varying vec3 norm;varying float sunlight;
 float grain(vec2 uv){return texture2D(tex,uv).r;}
 vec3 haze(vec3 c,vec3 ray){
 float d=length(ray);
 float fog=1.-exp(-d*d*.0000038);
 vec3 mist=mix(vec3(.62,.42,.46),vec3(1.,.56,.34),max(dot(normalize(ray),sun),0.));
 return mix(c,mist,fog);
 }`;
  function surface(geometry: T.BufferGeometry, fragment: string, sky = false) {
    const mat = new T.ShaderMaterial({
      uniforms: { tex: { value: map }, sun: { value: sun } },
      side: sky ? T.BackSide : T.FrontSide,
      depthWrite: !sky,
      vertexShader: `varying vec3 p;varying vec3 norm;varying float sunlight;void main(){
 p=(modelMatrix*vec4(position,1.)).xyz;norm=normal;sunlight=uv.x;
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      fragmentShader:
        common +
        "\nvoid main(){vec3 ray=p-cameraPosition;vec3 dir=normalize(ray);\n" +
        fragment +
        `
 gl_FragColor=vec4(c,1.);
 #include <colorspace_fragment>
 }`,
    });
    const mesh = new T.Mesh(geometry, mat);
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
 vec3 offset=n-axis;
 float d=length(offset)/.194;
 float rim=sqrt(max(0.,1.-d*d));
 float lat=offset.y+.28*offset.x+.03*rim;
 float bands=grain(vec2(lat*.18,lat*3.))+.09*sin(lat*230.);
 vec3 globe=mix(vec3(.08,.045,.17),vec3(1.,.57,.34),bands)*(.3+max(0.,dot(offset/.194-axis*rim,sun)));
 c=mix(c,globe+vec3(.9,.39,.21)*pow(1.-rim,3.),1.-smoothstep(.995,1.005,d));
 c+=vec3(.36,.15,.07)*exp(-abs(d-1.)*15.);
 vec2 uv=n.xz/max(.045,n.y)*vec2(.12,.21);
 float cloud=grain(uv)*.77+grain(uv*3.2)*.23;
 float opacity=smoothstep(.48,.81,cloud)*smoothstep(.04,.19,n.y)*(1.-smoothstep(.29,.72,n.y));
 c=mix(c,mix(vec3(.48,.32,.39),vec3(1.,.76,.56),cloud),opacity*.85);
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
    verts.setY(i, elevation(verts.getX(i), verts.getZ(i)));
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
 base=mix(base,vec3(.84,.86,.96),smoothstep(108.,134.,p.y+rock*32.+(slope-.6)*57.));
 base*=max(.28,1.+rock*.94);
 float lit=(.18+.82*sunlight)*max(0.,dot(N,sun)+.13*rock);
 vec3 c=base*(vec3(.34,.43,.68)+vec3(1.52,.91,.52)*lit);
 c*=.6+.4*smoothstep(-1.,10.,p.y);
 c=haze(c,ray);
 `,
  );
  const lake = surface(
    new T.PlaneGeometry(1500, 1500).rotateX(-Math.PI / 2),
    `
 vec2 uv=p.xz*vec2(.044,.16);
 float waves=grain(uv)+.42*grain(uv*3.1)-.71;
 float fres=pow(1.-abs(dir.y),4.);
 vec3 c=mix(vec3(.012,.093,.116),vec3(.41,.31,.34),clamp(fres+waves*.19,0.,1.));
 float glint=max(0.,dot(reflect(dir,normalize(vec3(.09*waves,1.,.23*waves))),sun));
 c+=vec3(1.,.59,.26)*pow(glint,135.)*1.6;
 c=haze(c,ray);
 `,
  );
  lake.position.y = -1;

  const pine = new T.ConeGeometry(1, 1, 5, 1, true);
  const colors = [];
  for (let i = 0; i < pine.attributes.position.count; i++) {
    const v = pine.attributes.position.getY(i) + 0.5;
    colors.push(0.13 + 0.68 * v, 0.18 + 0.77 * v, 0.21 + 0.6 * v);
  }
  pine.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  const forest = new T.InstancedMesh(
    pine,
    new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }),
    12000,
  );
  const obj = new T.Object3D();
  const stones = new T.InstancedMesh(
    new T.IcosahedronGeometry(1),
    new T.MeshLambertMaterial({ flatShading: true }),
    1300,
  );
  let stoneCount = 0;
  let k = 0;
  for (let i = 0; i < 38000 && k < 11998; i++) {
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
    if (stoneCount < 1300 && y > -2.3 && y < 3.5 && hash(i, 21) < 0.22) {
      const size = 0.4 + hash(i, 25) ** 2 * 2.5;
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
      y > 59 ||
      grid.attributes.normal.getY(id) < 0.73 ||
      noise(x / 34, z / 34) < 0.39
    )
      continue;
    const corridor = Math.abs(Math.hypot(x, z) - 245) < 57;
    const h = Math.min(corridor ? 7 - y : 14, 3 + hash(i, 5) * 8);
    if (h < 2) continue;
    const color = new T.Color().setHSL(
      0.39 + hash(i, 8) * 0.09,
      0.32,
      0.14 + hash(i, 9) * 0.13,
    );
    obj.rotation.y = hash(i, 6) * 6;
    for (const layer of [0, 1]) {
      const height = h * (layer ? 0.75 : 0.84);
      const radius = h * (layer ? 0.145 : 0.22);
      obj.scale.set(radius, height, radius);
      obj.position.set(x, y + height * 0.5 + (layer ? h * 0.25 : -0.36), z);
      obj.updateMatrix();
      forest.setMatrixAt(k, obj.matrix);
      forest.setColorAt(k++, color);
    }
  }
  forest.count = k;
  stones.count = stoneCount;
  scene.add(forest, stones);
}
