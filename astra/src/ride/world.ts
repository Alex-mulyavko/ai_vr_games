import { polar } from "../environment/biome";
import { glaciers } from "../environment/ice";
import { spiralTunnels } from "./tunnels";
import { steelwork } from "./steel";
import * as T from "three";
import type { Ride } from "./ride";

export function box(
  parent: T.Object3D,
  c: number,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
) {
  const m = new T.Mesh(
    new T.BoxGeometry(w, h, d),
    new T.MeshStandardMaterial({ color: c }),
  );
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
export { landscape } from "../environment/landscape";
export function rails({ length, at, mode }: Ride["path"]) {
  const group = new T.Group();
  const metal = new T.MeshStandardMaterial({ color: 0x203251 });
  const neon = new T.MeshBasicMaterial({ color: 0x4bfaff });
  const obj = new T.Object3D();
  function batch(
    step: number,
    mat: T.Material,
    draw: (
      s: number,
      add: (
        x: number,
        y: number,
        z: number,
        w: number,
        h: number,
        d: number,
      ) => void,
    ) => void,
  ) {
    const mesh = new T.InstancedMesh(
      new T.BoxGeometry(),
      mat,
      Math.ceil(length / step) * 4 + 8,
    );
    let i = 0;
    for (let s = 0; s < length; s += step) {
      const { p, q } = at(s);
      draw(s, (x, y, z, w, h, d) => {
        obj.position.set(x, y, z).applyQuaternion(q).add(p);
        obj.quaternion.copy(q);
        obj.scale.set(w, h, d);
        obj.updateMatrix();
        mesh.setMatrixAt(i++, obj.matrix);
      });
    }
    mesh.count = i;
    group.add(mesh);
  }
  if (polar) glaciers(group, { length, at, mode });
  steelwork(group, { length, at, mode });
  if (mode === 2) spiralTunnels(group);
  batch(4, neon, (s, add) => {
    const t = at(s).t;
    if (
      (!polar && mode !== 2 && t > 0.68 && t < 0.75) ||
      s < 15 ||
      s > length - 12
    ) {
      for (const x of [-2.5, 2.5]) add(x, 2, 0, 0.1, 5, 0.12);
      add(0, 4.5, 0, 5, 0.13, 0.12);
    }
  });
  batch(1, metal, (s, add) => {
    const t = at(s).t;
    if (!polar && mode !== 2 && t > 0.68 && t < 0.75) {
      for (const x of [-2.7, 2.7]) add(x, 2, 0, 0.26, 5.5, 1.35);
      add(0, 4.75, 0, 5.6, 0.32, 1.35);
      add(0, -0.53, 0, 5.6, 0.22, 1.35);
    }
  });
  box(group, 0x343855, 9, 0.6, 28, 245, 29.32, 0);
  return group;
}
