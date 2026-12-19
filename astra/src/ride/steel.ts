import { extreme } from "./extreme";
import * as T from "three";
import type { Ride } from "./ride";
const V = T.Vector3;
export function steelwork(group: T.Group, path: Ride["path"]) {
  const steel = new T.MeshStandardMaterial({
    color: 0xd4dce2,
    metalness: 0.83,
    roughness: 0.26,
    envMapIntensity: 1.1,
  });
  const frame = new T.MeshStandardMaterial({
    color: 0x405368,
    metalness: 0.63,
    roughness: 0.42,
  });
  const collar = new T.MeshStandardMaterial({
    color: 0xbc602b,
    metalness: 0.52,
    roughness: 0.39,
  });
  const n = Math.ceil(path.length / (path.mode === 2 ? 1.65 : 1.25));
  const poses = Array.from({ length: n }, (_, i) =>
    path.at((i * path.length) / n),
  );
  // Add intermediate rings only where direction or banking changes appreciably.
  const rings = poses.flatMap((pose, i) => {
    const angle = pose.q.angleTo(poses[(i + 1) % n].q);
    const steps = Math.min(5, Math.max(1, Math.ceil(angle / 0.032)));
    return Array.from({ length: steps }, (_, j) =>
      j ? path.at(((i + j / steps) * path.length) / n) : pose,
    );
  });
  // Sweep the cross-section along the banked track, sharing vertices between rings.
  for (const x of [-0.67, 0.67, 0]) {
    const xyz: number[] = [],
      indices: number[] = [],
      segments = x ? 10 : 8;
    for (let i = 0; i < rings.length; i++) {
      const { p, q } = rings[i];
      for (let j = 0; j < segments; j++) {
        const angle = (j * 2 * Math.PI) / segments,
          r = x ? 0.103 : 0.22;
        const v = new V(
          x + r * Math.cos(angle),
          (x ? 0 : -0.47) + r * Math.sin(angle),
          0,
        )
          .applyQuaternion(q)
          .add(p);
        xyz.push(v.x, v.y, v.z);
        const a = i * segments + j,
          b = i * segments + ((j + 1) % segments),
          c = (a + segments) % (rings.length * segments),
          d = (b + segments) % (rings.length * segments);
        indices.push(a, c, b, b, c, d);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const material = x ? steel : frame;
    if (path.mode !== 2) group.add(new T.Mesh(geo, material));
    else {
      // Bound short sections separately for frustum culling on the headset.
      const stride = segments * 6 * 160;
      for (let start = 0; start < indices.length; start += stride) {
        const chunk = new T.BufferGeometry();
        chunk.setAttribute("position", geo.attributes.position);
        chunk.setAttribute("normal", geo.attributes.normal);
        const ids = indices.slice(start, start + stride);
        chunk.setIndex(ids);
        const box = new T.Box3(),
          point = new V();
        for (const id of ids)
          box.expandByPoint(
            point.fromBufferAttribute(geo.attributes.position, id),
          );
        chunk.boundingSphere = box.getBoundingSphere(new T.Sphere());
        group.add(new T.Mesh(chunk, material));
      }
    }
  }
  const supports = new T.Group();
  supports.name = "supports";
  group.add(supports);
  const postCollars: T.Matrix4[] = [];
  const posts: T.Matrix4[] = [],
    ties: T.Matrix4[] = [],
    joints: T.Matrix4[] = [];
  const obj = new T.Object3D(),
    vertical = new V(0, 1, 0);
  function beam(list: T.Matrix4[], a: T.Vector3, b: T.Vector3, r: number) {
    const axis = b.clone().sub(a);
    obj.position.lerpVectors(a, b, 0.5);
    obj.scale.set(r, axis.length(), r);
    obj.quaternion.setFromUnitVectors(vertical, axis.normalize());
    obj.updateMatrix();
    list.push(obj.matrix.clone());
  }
  for (let i = 0; i < n; i++) {
    const { p, q, t } = poses[i];
    const local = (x: number, y: number, z = 0) =>
      new V(x, y, z).applyQuaternion(q).add(p);
    for (const side of [-1, 1]) {
      beam(ties, local(0, -0.48), local(side * 0.67, -0.08), 0.082);
      if (i % 6 === 0)
        beam(
          joints,
          local(side * 0.67, 0, -0.065),
          local(side * 0.67, 0, 0.065),
          0.114,
        );
    }
    if (path.mode === 2 && i % 3 === 0 && extreme(t).spiral) {
      beam(ties, local(0, -0.48), local(0, -1.73), 0.18);
    }
    if (i % 10) continue;
    if (path.mode === 2) {
      const { loop, spiral, bank } = extreme(t);
      if (p.y < 0 || loop || spiral || Math.abs(bank) > 0.85) continue;
      // Reserve room for the lower train, rings and the flared support feet.
      if (
        poses.some(({ p: other }, j) => {
          const gap = Math.abs(j - i);
          return (
            Math.min(gap, n - gap) > 10 &&
            other.y < p.y + 6 &&
            (other.x - p.x) ** 2 + (other.z - p.z) ** 2 < 14 ** 2
          );
        })
      )
        continue;
    }
    const top = local(0, -0.51);
    const lateral = new V(1, 0, 0).applyQuaternion(q);
    lateral.y = 0;
    lateral.normalize();
    const foot = top.clone();
    foot.y = -14;
    const join = top.clone();
    join.y -= 3;
    beam(posts, foot, top, 0.33);
    beam(postCollars, join, join.clone().addScaledVector(vertical, 0.42), 0.44);
    for (const side of [-1, 1]) {
      beam(posts, join, local(0.6 * side, -0.15), 0.13);
      if (top.y > 19) {
        const base = foot
          .clone()
          .addScaledVector(lateral, side * Math.min(6, top.y * 0.09));
        beam(posts, base, join, 0.205);
        for (let y = 2; y < join.y - 6; y += 10) {
          const a = base.clone().lerp(join, (y + 14) / (join.y + 14));
          beam(posts, a, new V(top.x, y + 5, top.z), 0.115);
        }
      }
    }
  }
  for (const [list, material, sides] of [
    [posts, frame, 8],
    [postCollars, collar, 10],
    [ties, frame, 5],
    [joints, collar, 10],
  ] as const) {
    const mesh = new T.InstancedMesh(
      new T.CylinderGeometry(1, 1, 1, sides, 1, true),
      material,
      list.length,
    );
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    (list === posts || list === postCollars ? supports : group).add(mesh);
  }
}

export function fittings(cart: T.Group) {
  const alloy = new T.MeshStandardMaterial({
    color: 0xc3cbd2,
    metalness: 0.85,
    roughness: 0.28,
    envMapIntensity: 1.2,
  });
  const rubber = new T.MeshStandardMaterial({
    color: 0x111724,
    roughness: 0.86,
  });
  function parts(
    geo: T.BufferGeometry,
    mat: T.Material,
    positions: number[][],
  ) {
    const mesh = new T.InstancedMesh(geo, mat, positions.length);
    positions.forEach(([x, y, z], i) =>
      mesh.setMatrixAt(i, new T.Matrix4().makeTranslation(x, y, z)),
    );
    cart.add(mesh);
  }
  const sides = [-1, 1];
  parts(
    new T.CylinderGeometry(0.058, 0.058, 0.32, 24).rotateZ(Math.PI / 2),
    rubber,
    sides.map((s) => [s * 0.423, 1, -0.67]),
  );
  parts(
    new T.TorusGeometry(0.058, 0.004, 5, 18).rotateY(Math.PI / 2),
    rubber,
    sides.flatMap((s) =>
      Array.from({ length: 17 }, (_, i) => [s * (0.29 + i * 0.016), 1, -0.67]),
    ),
  );
  parts(
    new T.CylinderGeometry(0.064, 0.064, 0.024, 24).rotateZ(Math.PI / 2),
    alloy,
    sides.flatMap((s) => [0.27, 0.573].map((x) => [s * x, 1, -0.67])),
  );
  parts(
    new T.CylinderGeometry(0.012, 0.012, 0.016, 6).rotateX(Math.PI / 2 - 0.38),
    alloy,
    sides.flatMap((s) =>
      [-1, 1].map((y) => [s * 0.216, 1.033 + y * 0.065, -0.602 - y * 0.026]),
    ),
  );
  parts(
    new T.CylinderGeometry(0.022, 0.022, 1.68, 10).rotateX(Math.PI / 2),
    alloy,
    sides.map((s) => [s * 0.63, 0.893, 0]),
  );
}
