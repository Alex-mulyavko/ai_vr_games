import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { fx } from "../rendering/graphics";
import type { Ride } from "../ride/ride";
import { extreme } from "../ride/extreme";

export function foliage(
  forest: T.InstancedMesh<T.BufferGeometry, T.MeshBasicMaterial>,
  clock: { value: number },
) {
  // Place clusters on the same terrain samples as the tree roots.
  const leaves: number[] = [];
  for (let i = 0; i < 18; i++) {
    const a = i * 2.39996,
      x = Math.sin(a),
      z = Math.cos(a),
      h = 0.42 + 0.26 * Math.sin(i * 4);
    leaves.push(
      0.12 * z,
      0,
      -0.12 * x,
      -0.12 * z,
      0,
      0.12 * x,
      x * 0.57,
      h,
      z * 0.57,
    );
  }
  const tuft = new T.BufferGeometry();
  tuft.setAttribute("position", new T.Float32BufferAttribute(leaves, 3));
  tuft.computeVertexNormals();
  const brush = new T.InstancedMesh(
    tuft,
    new T.MeshLambertMaterial({ color: 0x70874b, side: T.DoubleSide }),
    forest.count,
  );
  const tmp = new T.Matrix4(),
    root = new T.Vector3(),
    size = new T.Vector3(),
    rot = new T.Quaternion();
  let count = 0;
  for (let i = 0; i < forest.count; i++) {
    forest.getMatrixAt(i, tmp);
    tmp.decompose(root, rot, size);
    root.y -= size.y * 0.5 - 0.21;
    if (root.y > 19 || Math.abs(Math.hypot(root.x, root.z) - 245) > 68)
      continue;
    root.x += 0.51 * Math.sin(i);
    root.z += 0.51 * Math.cos(i);
    size.setScalar(1.1 + 0.48 * Math.cos(i * 4));
    brush.setMatrixAt(count++, tmp.compose(root, rot, size));
  }
  brush.count = count;
  forest.parent!.add(brush);
  const old = forest.material;
  const fir = old.clone();
  fir.map = new T.TextureLoader().load(
    import.meta.env.BASE_URL + "models/fir.webp",
  );
  fir.map.colorSpace = T.SRGBColorSpace;
  fir.alphaTest = 0.18;
  const detailed = forest.geometry.clone(),
    uv = detailed.attributes.uv;
  for (let i = 0; i < uv.count; i++)
    uv.setX(i, (uv.getX(i) + Math.floor(i / 4)) / 3);
  const base = forest.geometry;
  detailed.scale(1.45, 1, 1);
  for (const mat of [old, fir]) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.breeze = fx.wind;
      shader.uniforms.moment = clock;
      shader.vertexShader =
        "uniform float breeze,moment;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `
 #include <begin_vertex>
 float phase=instanceMatrix[3].x*.32+instanceMatrix[3].z*.13;
 transformed.x+=breeze*pow(uv.y,2.)*(.045*sin(phase+moment*1.7)+.018*sin(phase*2.+moment*3.6));`,
        );
    };
  }
  return () => {
    brush.visible = !!fx.firs.value;
    forest.material = fx.firs.value ? fir : old;
    forest.geometry = fx.firs.value ? detailed : base;
  };
}

export function cliffs(scene: T.Scene, invalidate: () => void) {
  const group = new T.Group();
  scene.add(group);
  let loaded = false;
  return () => {
    group.visible = !!fx.cliffs.value;
    if (!group.visible || loaded) return;
    loaded = true;
    void loadRocks();
  };
  async function loadRocks() {
    const loader = new GLTFLoader();
    if (import.meta.env.MODE === "standalone") {
      const { MeshoptDecoder } =
        await import("three/addons/libs/meshopt_decoder.module.js");
      loader.setMeshoptDecoder(MeshoptDecoder);
    }
    for (const [index, id] of ["rock_face_01", "rock_07"].entries()) {
      loader.load(
        import.meta.env.BASE_URL + "models/" + id + "/" + id + "_1k.gltf",
        (gltf) => {
          gltf.scene.updateMatrixWorld();
          const bounds = new T.Box3().setFromObject(gltf.scene);
          const size = bounds.getSize(new T.Vector3()),
            center = bounds.getCenter(new T.Vector3());
          gltf.scene.traverse((child) => {
            if (!(child instanceof T.Mesh)) return;
            const geo = child.geometry.clone().applyMatrix4(child.matrixWorld);
            geo.translate(-center.x, -center.y, -center.z);
            const mesh = new T.InstancedMesh(geo, child.material, 12),
              obj = new T.Object3D();
            for (let i = 0; i < 12; i++) {
              const a = ((i + 0.19 * index) * Math.PI) / 6;
              const r = i % 2 ? 171 : 323;
              const height = (index ? 14 : 27) + 7 * Math.sin(i * 6.92);
              obj.position.set(
                r * Math.cos(a),
                height * 0.28,
                -r * Math.sin(a),
              );
              obj.rotation.set(0, a + ((i % 2 ? 1 : -1) * Math.PI) / 2, 0);
              const horizontal = (index ? 17 : 22) / Math.max(size.x, size.z);
              obj.scale.set(horizontal, height / size.y, horizontal);
              obj.updateMatrix();
              mesh.setMatrixAt(i, obj.matrix);
            }
            mesh.castShadow = mesh.receiveShadow = true;
            group.add(mesh);
          });
          invalidate();
        },
      );
    }
  }
}

export function flock(scene: T.Scene) {
  const geo = new T.BufferGeometry();
  geo.setAttribute(
    "position",
    new T.Float32BufferAttribute(
      [
        -1, 0.13, 0.12, -0.43, 0.22, -0.22, 0, 0, 0, 0, 0, 0, -0.43, 0.22,
        -0.22, 0, 0, -0.17, 1, 0.13, 0.12, 0.43, 0.22, -0.22, 0, 0, 0, 0, 0, 0,
        0.43, 0.22, -0.22, 0, 0, -0.17, -0.13, 0, 0.34, 0, 0, -0.38, 0.13, 0,
        0.34,
      ],
      3,
    ),
  );
  const timer = { value: 0 };
  const mesh = new T.InstancedMesh(
    geo,
    new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { time: timer },
      vertexShader: `uniform float time;void main(){
 vec3 p=position;p.y+=pow(abs(p.x),2.)*.48*sin(time*5.4+float(gl_InstanceID)*2.);
 gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);}`,
      fragmentShader: `void main(){gl_FragColor=vec4(.12,.115,.17,1.);}`,
    }),
    72,
  );
  const obj = new T.Object3D();
  mesh.frustumCulled = false;
  scene.add(mesh);
  return (time: number) => {
    mesh.visible = !!fx.birds.value;
    if (!mesh.visible) return;
    timer.value = time;
    for (let i = 0; i < 72; i++) {
      const g = Math.floor(i / 9),
        j = i % 9,
        a = g * 0.785 + time * 0.043 - j * 0.017;
      const r = 245 + 24 * Math.sin(g * 3.8) + Math.abs(j - 4) * 3;
      obj.position.set(
        r * Math.cos(a),
        49 + (g % 3) * 37 + 6 * Math.sin(time * 0.48 + i * 0.51),
        -r * Math.sin(a),
      );
      obj.rotation.y = a;
      obj.scale.setScalar(1.32);
      obj.updateMatrix();
      mesh.setMatrixAt(i, obj.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
}

export function trim(cart: T.Group) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const a = (x + y) % 2 === 0;
      ctx.fillStyle = a ? "#8695a8" : "#3d4d66";
      ctx.fillRect(x * 8, y * 8, 8, 8);
      ctx.fillStyle = "#ffffff33";
      ctx.fillRect(x * 8, y * 8, a ? 8 : 2, a ? 2 : 8);
    }
  const weave = new T.CanvasTexture(canvas);
  weave.wrapS = weave.wrapT = T.RepeatWrapping;
  weave.repeat.set(14, 8);
  const changes: Array<() => void> = [];
  for (const mesh of cart.children) {
    if (
      !(mesh instanceof T.Mesh) ||
      !(mesh.material instanceof T.MeshStandardMaterial)
    )
      continue;
    const original = mesh.material,
      finish = original.clone();
    if (original.metalness > 0.6) {
      finish.metalness = 0.97;
      finish.roughness = 0.19;
      finish.envMapIntensity = 1.46;
    } else if (original.metalness > 0.37) {
      finish.roughness = 0.21;
      finish.metalness = 0.55;
    } else {
      finish.map = weave;
      finish.bumpMap = weave;
      finish.bumpScale = 0.0016;
      finish.roughness = 0.46;
      finish.color.multiplyScalar(2.3);
    }
    changes.push(() => (mesh.material = fx.cabin.value ? finish : original));
  }
  return () => changes.forEach((fn) => fn());
}

export function accelerators(group: T.Group, path: Ride["path"]) {
  const unit = new T.Group();
  unit.name = "accelerators";
  group.add(unit);
  const pads: T.Matrix4[] = [],
    strips: T.Matrix4[] = [],
    obj = new T.Object3D();
  for (let s = 0; s < path.length; s += 3) {
    const { p, q, t } = path.at(s);
    if (
      !(path.mode === 2
        ? extreme(t).boost || extreme(t).tunnel > 0.15
        : (t > 0.196 && t < 0.255) || (t > 0.76 && t < 0.82))
    )
      continue;
    for (const side of [-1, 1]) {
      obj.position
        .set(side * 1.05, -0.08, 0)
        .applyQuaternion(q)
        .add(p);
      obj.quaternion.copy(q);
      obj.updateMatrix();
      pads.push(obj.matrix.clone());
      obj.position.add(new T.Vector3(0, 0.16, 0).applyQuaternion(q));
      obj.updateMatrix();
      strips.push(obj.matrix.clone());
    }
  }
  const light = new T.MeshBasicMaterial({ color: 0x62fff5 });
  const phase = new T.InstancedMesh(
    new T.BoxGeometry(0.24, 0.05, 1.95),
    light,
    strips.length,
  );
  const timer = { value: 0 };
  light.onBeforeCompile = (s) => {
    s.uniforms.pulse = timer;
    s.vertexShader =
      "varying float band;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nband=floor(float(gl_InstanceID)*.5);",
      );
    s.fragmentShader =
      "uniform float pulse;varying float band;\n" +
      s.fragmentShader.replace(
        "#include <color_fragment>",
        "#include <color_fragment>\ndiffuseColor.rgb*=.32+.68*smoothstep(-.4,.93,cos(band*1.24-pulse*10.));",
      );
  };
  const blocks = new T.InstancedMesh(
    new T.BoxGeometry(0.43, 0.28, 2.75),
    new T.MeshStandardMaterial({
      color: 0x364457,
      metalness: 0.78,
      roughness: 0.32,
    }),
    pads.length,
  );
  pads.forEach((m, i) => {
    blocks.setMatrixAt(i, m);
    phase.setMatrixAt(i, strips[i]);
  });
  unit.add(blocks, phase);
  return (time: number) => {
    unit.visible = !!fx.magnets.value;
    timer.value = time;
  };
}
