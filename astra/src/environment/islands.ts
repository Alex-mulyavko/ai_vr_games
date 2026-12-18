import { polar } from "./biome";
import { floating, cascades } from "./skyfalls";
import * as T from "three";
import type { materials } from "../rendering/materials";
import { fx } from "../rendering/graphics";

type Island = {
  x: number;
  y: number;
  z: number;
  r: number;
  depth: number;
  green: boolean;
  station: boolean;
};
const tau = Math.PI * 2;
function randomStream() {
  let seed = 3019;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

// Distribute the largest islands first. Reserve the full track corridor
// regardless of which ride is currently selected.
export function layout(ground: (x: number, z: number, r: number) => number) {
  const rand = randomStream(),
    islands: Island[] = [];
  for (let i = 0; i < 126; i++) {
    const station = i < 36 && i % 2 === 1,
      green = !station && (i < 8 || i % 5 < 3);
    const r =
      i < 8
        ? 24 + rand() * 11
        : i < 36
          ? 13 + rand() * 10
          : i < 80
            ? 7 + rand() * 7
            : 3 + rand() * 4;
    const depth = r * (0.85 + rand() * 0.9);
    for (let attempt = 0; attempt < 500; attempt++) {
      const a = (i * 2.399963 + rand() * 0.32 + attempt * 0.89) % tau;
      const reach = r * 1.32;
      const radius =
        rand() < 0.5
          ? 190 - reach - rand() ** 2 * 87
          : 300 + reach + rand() ** 2 * 84;
      const x = radius * Math.cos(a),
        z = radius * Math.sin(a);
      const floor = ground(x, z, reach) + depth * 1.13 + 18;
      const y = Math.max(floor, 45 + rand() ** 1.3 * 174);
      if (
        y > 268 ||
        islands.some(
          (b) =>
            Math.abs(b.y - y) < Math.max(depth, b.depth) + 24 &&
            Math.hypot(x - b.x, z - b.z) < 1.25 * (r + b.r) + 6,
        )
      )
        continue;
      islands.push({ x, y, z, r, depth, station, green });
      break;
    }
  }
  return islands;
}
export function archipelago(
  scene: T.Scene,
  assets: ReturnType<typeof materials>,
  forest: T.InstancedMesh<T.BufferGeometry, T.MeshBasicMaterial>,
  clock: { value: number },
  noise: T.Texture,
  ground: (x: number, z: number, r: number) => number,
) {
  const rand = randomStream(),
    group = new T.Group();
  group.name = "archipelago";
  scene.add(group);
  const islands = layout(ground);
  group.userData.islands = islands;
  const obj = new T.Object3D();
  const sway = floating(clock),
    falls = cascades(group, clock, noise),
    seeds: number[] = [];
  let seed = 0;
  type Batch = { seeds: number[]; matrices: T.Matrix4[]; colors: T.Color[] };
  const batch = (): Batch => ({ seeds: [], matrices: [], colors: [] });
  const firs = batch(),
    rubble = batch(),
    shrubs = batch(),
    masts = batch(),
    lamps = batch(),
    roots = batch(),
    pads = batch();
  const xyz: number[] = [],
    uv: number[] = [],
    shades: number[] = [],
    ids: number[] = [],
    grass: number[] = [],
    bare: number[] = [];
  const stone = new T.MeshStandardMaterial({
    map: assets.cliff.value,
    normalMap: assets.cliffN.value,
    roughness: 0.94,
    vertexColors: true,
    flatShading: true,
  });
  const meadow = new T.MeshLambertMaterial({
    map: polar ? null : assets.soil.value,
    color: polar ? 0xb3dafa : 0x89cd61,
  });
  const metal = new T.MeshStandardMaterial({
    color: 0x8894aa,
    roughness: 0.39,
    metalness: 0.53,
  });
  const gold = new T.MeshBasicMaterial({ color: 0xffc277 });
  const foliage = new T.MeshLambertMaterial({
    color: polar ? 0xbcdfee : 0x68934d,
  });
  for (const { x, y, z, r, depth, station, green } of islands) {
    seed += 2.39996;
    const count = r > 18 ? 19 : r > 8 ? 14 : 9;
    const shape = Math.floor(rand() * 5);
    const stretch =
        shape === 2 && !station ? 0.39 + rand() * 0.17 : 0.68 + rand() * 0.31,
      angle = rand() * tau,
      rotation = rand() * tau;
    function local(a: number, d: number) {
      const u = Math.cos(a) * d * r,
        v = Math.sin(a) * d * r * stretch;
      return [
        u * Math.cos(rotation) - v * Math.sin(rotation),
        u * Math.sin(rotation) + v * Math.cos(rotation),
      ] as const;
    }
    function add(
      bucket: Batch,
      dx: number,
      h: number,
      dz: number,
      w: number,
      height: number,
      d: number,
      tint = 1,
    ) {
      obj.position.set(x + dx, y + h, z + dz);
      obj.rotation.set(0, rand() * tau, 0);
      obj.scale.set(w, height, d);
      obj.updateMatrix();
      bucket.seeds.push(seed);
      bucket.matrices.push(obj.matrix.clone());
      bucket.colors.push(new T.Color().setScalar(tint));
    }
    const outline = Array.from(
      { length: count },
      (_, j) =>
        0.89 +
        0.16 * rand() -
        (shape === 3 ? 0.26 : 0.12) *
          (0.5 +
            0.5 * Math.cos(((shape === 3 ? 3 : 5) * tau * j) / count + angle)),
    );
    if (!station && (shape === 2 || shape === 3 || !green)) {
      for (let k = -2; k <= 2; k++) {
        const [sx, sz] = local(0, k * 0.18);
        const peak = r * (0.25 + rand() * 0.52) * (1 - 0.23 * Math.abs(k));
        add(
          rubble,
          sx,
          peak * 0.32,
          sz,
          r * 0.21,
          peak * 0.72,
          r * 0.16,
          0.71 + rand() * 0.26,
        );
      }
    }
    const top = xyz.length / 3;
    // Shelf, needle, ridge, fluted buttresses and offset crag.
    const widths = [
      [0.85, 0.93, 1, 0.98, 0.91, 0.92, 0.77, 0.65, 0.44],
      [0.75, 0.84, 1, 0.72, 0.47, 0.41, 0.32, 0.15, 0.035],
      [0.88, 0.91, 1, 0.89, 0.66, 0.72, 0.59, 0.42, 0.13],
      [0.78, 0.83, 0.98, 0.85, 0.87, 0.66, 0.68, 0.54, 0.26],
      [0.83, 0.86, 1, 0.94, 0.76, 0.8, 0.54, 0.29, 0.04],
    ][shape];
    const drops = [0, 0.045, 0.075, 0.22, 0.29, 0.4, 0.59, 0.79, 1];
    const layers = widths.map((width, i) => [width, drops[i]]);
    const height = depth * [0.43, 1, 0.73, 0.91, 0.98][shape];
    const lean = shape === 4 ? 0.46 : 0.14 * rand();
    for (const [l, [width, drop]] of layers.entries()) {
      for (let j = 0; j <= count; j++) {
        const a = (j / count) * tau + angle;
        const [dx, dz] = local(
          a,
          width * outline[j % count] * (1 + 0.055 * Math.sin(5 * a + l * 2)),
        );
        const h =
          -drop *
          height *
          (1 + (shape === 3 ? 0.19 : 0.08) * Math.sin(4 * a + l));
        const shade = (1 - drop * 0.72) * (l === 4 ? 0.53 : 1);
        xyz.push(
          x + dx + r * lean * drop ** 2 * Math.cos(angle),
          y + h,
          z + dz + r * lean * drop ** 2 * Math.sin(angle),
        );
        uv.push((j / count) * r * 0.55, h * 0.12);
        shades.push(shade, shade * 0.94, shade * 0.97);
        if (l && j < count) {
          const b = xyz.length / 3 - 1,
            t = b - count - 1;
          ids.push(t, t + 1, b, b, t + 1, b + 1);
        }
      }
    }
    const center = xyz.length / 3;
    xyz.push(x, y, z);
    uv.push(0, 0);
    shades.push(1, 1, 1);
    const cap = green ? grass : bare;
    for (let j = 0; j < count; j++) {
      const v = top + j;
      // Dedicated UVs on top avoid pulling the cliff texture across the summit.
      const k = xyz.length / 3;
      for (const id of [v, v + 1]) {
        xyz.push(xyz[id * 3], y, xyz[id * 3 + 2]);
        uv.push((xyz[id * 3] - x) * 0.14, (xyz[id * 3 + 2] - z) * 0.14);
        shades.push(1, 1, 1);
      }
      cap.push(center, k + 1, k);
      const bottom = top + (layers.length - 1) * (count + 1);
      if (j > 0 && j < count - 1) ids.push(bottom, bottom + j, bottom + j + 1);
    }
    for (let j = 0; j < count; j++) {
      const a = (j / count) * tau + angle;
      const [dx, dz] = local(a, outline[j] * 0.84);
      const size = r * (0.07 + 0.12 * rand());
      add(
        rubble,
        dx,
        -size * 0.62,
        dz,
        size,
        size * (1 + rand()),
        size,
        0.54 + rand() * 0.48,
      );
      if (green) {
        add(
          shrubs,
          dx * 0.92,
          0,
          dz * 0.92,
          size * 0.84,
          size * 0.55,
          size * 0.78,
          0.43 + 0.68 * rand(),
        );
        if (j % 2 === 0) {
          const len = r * (0.18 + rand() * 0.59);
          add(
            roots,
            dx * 1.11,
            -len * 0.5 - size * 0.48,
            dz * 1.11,
            0.11 + size * 0.1,
            len,
            0.13 + size * 0.09,
            0.55,
          );
        }
      }
      if (j % 4 === 0) {
        const [bx, bz] = local(a, 0.49 + rand() * 0.47);
        add(
          rubble,
          bx,
          -height * (0.63 + 0.44 * rand()),
          bz,
          size * 0.66,
          size,
          size * 0.59,
          0.55,
        );
      }
    }
    if (green) {
      for (let j = 0; j < Math.round(r * 1.15); j++) {
        const [dx, dz] = local(
          j * 2.39996,
          (shape === 3 ? 0.42 : 0.51) * Math.sqrt(rand()),
        );
        const h = Math.min(13, r * 0.87) * (0.38 + 0.66 * rand());
        add(
          firs,
          dx,
          h * 0.475,
          dz,
          h * 0.57,
          h,
          h * 0.57,
          0.54 + 0.5 * rand(),
        );
      }
    } else if (station) {
      add(pads, 0, 0.045 * r, 0, r * 0.45, 0.095 * r, r * 0.45);
      add(lamps, 0, 0.063 * r, 0, r * 0.46, 0.018 * r, r * 0.46);
      for (let j = 0; j < 4; j++) {
        const a = j * 1.57 + angle,
          h = r * (0.34 + 0.56 * rand()),
          dx = Math.cos(a) * r * 0.24,
          dz = Math.sin(a) * r * 0.24;
        add(masts, dx, h / 2, dz, r * 0.093, h, r * 0.093);
        add(lamps, dx, h, dz, r * 0.08, 0.38, r * 0.08);
      }
    }

    while (seeds.length < xyz.length / 3) seeds.push(seed);
    if (green && r > 11) {
      let best = -Infinity,
        idx = top;
      for (let j = top; j < top + count; j++) {
        const score = (xyz[j * 3] - x) * x + (xyz[j * 3 + 2] - z) * z;
        const facing = Math.hypot(x, z) < 245 ? score : -score;
        if (facing > best) {
          best = facing;
          idx = j;
        }
      }
      const dx = xyz[idx * 3] - x,
        dz = xyz[idx * 3 + 2] - z;
      const length = Math.min(105, y - ground(x + dx, z + dz, 26) - 10);
      if (length > 18)
        falls.add(x, y, z, dx * 0.93, dz * 0.93, length, r * 0.105, seed);
    }
  }
  falls.finish();
  const geo = new T.BufferGeometry();
  geo.setAttribute("seed", new T.Float32BufferAttribute(seeds, 1));
  sway(stone);
  sway(meadow);
  geo.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setAttribute("color", new T.Float32BufferAttribute(shades, 3));
  geo.setIndex(ids.concat(bare, grass));
  geo.addGroup(0, ids.length + bare.length, 0);
  geo.addGroup(ids.length + bare.length, grass.length, 1);
  geo.computeVertexNormals();
  const bodies = new T.Mesh(geo, [stone, meadow]);
  bodies.receiveShadow = true;
  group.add(bodies);
  function draw(
    data: Batch,
    geometry: T.BufferGeometry,
    material: T.Material | T.Material[],
  ) {
    geometry.setAttribute(
      "seed",
      new T.InstancedBufferAttribute(new Float32Array(data.seeds), 1),
    );
    for (const m of [material].flat()) sway(m);
    const mesh = new T.InstancedMesh(geometry, material, data.matrices.length);
    data.matrices.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, data.colors[i]);
    });
    group.add(mesh);
    return mesh;
  }

  function treeAssets() {
    const geometry = forest.geometry.clone(),
      material = forest.material.clone();
    material.onBeforeCompile = forest.material.onBeforeCompile;
    return { geometry, material };
  }
  let source = forest.geometry;
  const initial = treeAssets();
  const tree = draw(firs, initial.geometry, initial.material);
  draw(
    rubble,
    new T.IcosahedronGeometry(1),
    new T.MeshLambertMaterial({
      map: assets.cliff.value,
      color: polar ? 0x94acce : 0x958177,
    }),
  );
  const bushes = draw(shrubs, new T.DodecahedronGeometry(1), foliage);
  const vines = draw(roots, new T.CylinderGeometry(1, 0.06, 1, 4), foliage);
  draw(masts, new T.CylinderGeometry(0.82, 1, 1, 7), metal);
  draw(pads, new T.CylinderGeometry(1, 0.86, 1, 14), metal);
  draw(lamps, new T.CylinderGeometry(1, 1, 1, 12), gold);
  return () => {
    if (source !== forest.geometry) {
      source = forest.geometry;
      const next = treeAssets();
      next.geometry.setAttribute("seed", tree.geometry.attributes.seed);
      sway(next.material);
      tree.geometry.dispose();
      (tree.material as T.Material).dispose();
      tree.geometry = next.geometry;
      tree.material = next.material;
    }

    bushes.visible = vines.visible = !!fx.firs.value;
  };
}
