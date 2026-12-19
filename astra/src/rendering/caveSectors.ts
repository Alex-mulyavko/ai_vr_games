import * as T from "three";
import { iceSections, tunnelMix } from "../ride/extreme";
import type { Ride } from "../ride/ride";
import { fx } from "./graphics";

// Cull each cave independently. Keep only the large crystals in the middle distance.
export function caveSectors(
  road: T.Group,
  path: Ride["path"],
  renderer: T.WebGLRenderer,
) {
  const original = road.getObjectByName("crystals") as T.Mesh<
    T.BufferGeometry,
    T.ShaderMaterial
  >;
  const geo = original.geometry,
    material = original.material,
    index = geo.index!;
  const starts = original.userData.sectors as number[];
  const walls = road.getObjectByName("glaciers") as T.Mesh;
  const capture = new T.Scene();
  capture.background = new T.Color(0xb8efff);
  const rock = new T.MeshBasicMaterial({
    vertexColors: true,
    side: T.DoubleSide,
  });
  capture.add(new T.Mesh(walls.geometry, rock));
  const steel = new T.MeshBasicMaterial({ color: 0x9eaabe });
  for (const item of road.children) {
    if (
      item instanceof T.Mesh &&
      !(item instanceof T.InstancedMesh) &&
      item.material.metalness > 0.65
    )
      capture.add(new T.Mesh(item.geometry, steel));
  }
  const sectors = starts.map((first, i) => {
    const end = starts[i + 1] ?? index.count;
    const [a, b] = iceSections[path.mode][i];
    let lo = 0,
      hi = path.length;
    for (let j = 0; j < 20; j++) {
      const s = (lo + hi) / 2;
      if (path.at(s).t < (a + b) / 2) lo = s;
      else hi = s;
    }
    const center = path.at(lo).p;
    center.y += 1.7;
    const lod = new T.LOD();
    lod.position.copy(center);
    const near: number[] = [],
      far: number[] = [];
    for (let k = first; k < end; k++) {
      const id = index.getX(k);
      near.push(id);
      if (geo.attributes.section.getW(id) > 0.69) far.push(id);
    }
    for (const [list, distance] of [
      [near, 0],
      [far, 93],
    ] as const) {
      const g = new T.BufferGeometry();
      for (const [key, value] of Object.entries(geo.attributes))
        g.setAttribute(key, value);
      g.setIndex(list);
      const mesh = new T.Mesh(g, material);
      mesh.frustumCulled = false;
      mesh.position.copy(center).negate();
      lod.addLevel(mesh, distance);
    }
    lod.addLevel(new T.Group(), 180);
    road.add(lod);
    return { center, a, b };
  });
  road.remove(original);
  geo.dispose();
  let current = -1;
  const target = new T.WebGLCubeRenderTarget(64);
  const camera = new T.CubeCamera(0.2, 82, target);
  return {
    dispose() {
      target.dispose();
      rock.dispose();
      steel.dispose();
    },
    update(t: number) {
      const i = sectors.findIndex(
        ({ a, b }) => t >= a - 0.006 && t <= b + 0.005,
      );
      material.uniforms.probeWeight.value = 0;
      if (!fx.probes.value || i < 0) return;
      if (i !== current) {
        camera.position.copy(sectors[i].center);
        camera.update(renderer, capture);
        material.uniforms.probe.value = target.texture;
        current = i;
      }
      material.uniforms.probeWeight.value = 0.86 * tunnelMix(t, path.mode);
    },
  };
}
