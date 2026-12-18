import * as T from "three";
import assert from "node:assert/strict";
globalThis.location = { search: "?map=polar" };
const { Ride } = await import("../src/ride/ride.ts");
const { glaciers } = await import("../src/environment/ice.ts");
await import("./clearance.mjs");
for (let mode = 0; mode < 3; mode++) {
  const ride = new Ride(mode),
    group = new T.Group();
  glaciers(group, ride.path);
  const geo = group.children[0].geometry,
    tri = new T.Triangle(),
    v = new T.Vector3();
  let clearance = Infinity;
  for (let s = 0; s < ride.path.length; s += 1.5) {
    const { p, q } = ride.path.at(s);
    p.add(new T.Vector3(0, 1.44, 0).applyQuaternion(q));
    for (let i = 0; i < geo.index.count; i += 3) {
      tri.setFromAttributeAndIndices(
        geo.attributes.position,
        ...geo.index.array.subarray(i, i + 3),
      );
      if (tri.closestPointToPoint(p, v).distanceTo(p) < clearance)
        clearance = v.distanceTo(p);
    }
  }
  console.log(mode, clearance);
  assert(clearance > 2);
}
