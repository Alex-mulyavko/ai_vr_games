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
  assert(group.getObjectByName("sunbeams").count > 0);
  for (const name of ["glaciers", "gorge", "crystals"]) {
    const geo = group.getObjectByName(name).geometry;
    const triangles = [];
    for (let i = 0; i < geo.index.count; i += 3) {
      const tri = new T.Triangle().setFromAttributeAndIndices(
        geo.attributes.position,
        ...geo.index.array.subarray(i, i + 3),
      );
      triangles.push({
        tri,
        box: new T.Box3()
          .setFromPoints([tri.a, tri.b, tri.c])
          .expandByScalar(12),
      });
    }
    const nearest = new T.Vector3();
    let clearance = 12;
    for (let s = 0; s < ride.path.length; s += 1.5) {
      const { p, q } = ride.path.at(s);
      p.add(new T.Vector3(0, 1.44, 0).applyQuaternion(q));
      for (const { tri, box } of triangles) {
        if (box.containsPoint(p))
          clearance = Math.min(
            clearance,
            tri.closestPointToPoint(p, nearest).distanceTo(p),
          );
      }
    }
    console.log(mode, name, clearance);
    assert(clearance > (name === "gorge" ? 5 : 2));
  }
}

const { extreme, timeAt, subStart, subEnd } =
  await import("../src/ride/extreme.ts");
const run = new Ride(2);
let paused = 0,
  grade = 0,
  seconds = 0,
  submerged = 0;
while (run.s < run.path.length && seconds < 170) {
  run.advance(1 / 90);
  seconds += 1 / 90;
  const { p, t } = run.path.at(run.s);
  const { u } = extreme(t);
  if (!run.v && run.s === run.lip) paused += 1 / 90;
  if (u >= 0.11 && u <= 0.175)
    grade = Math.max(grade, p.y - run.path.at(run.s + 1).p.y);
  if (u >= subStart && u <= subEnd && p.y < -7) submerged += run.v / 90;
}
assert(paused >= 1.55 && paused < 1.7);
assert(grade > 0.99 && submerged > 50 && seconds < 150);
assert(Math.abs(extreme(timeAt(0.2915)).bank - 2 * Math.PI) < 0.01);
assert(Math.abs(extreme(timeAt(1.895)).bank + Math.PI) < 0.01);
console.log({ paused, grade, seconds, submerged });
