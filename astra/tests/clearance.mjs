import { track } from "../src/ride/ride.ts";
import { extreme } from "../src/ride/extreme.ts";
const path = track(2);
const pts = [];
let min = 100,
  match,
  angle = 0;
for (let i = 0; i < path.length; i++) {
  const a = path.at(i);
  for (let j = 0; j < i - 14 && i - j < path.length - 14; j++) {
    const b = pts[j],
      d = a.p.distanceToSquared(b.p);
    if (d < min * min) {
      min = Math.sqrt(d);
      match = [i, j, extreme(a.t).u, extreme(b.t).u, a.p, b.p];
    }
  }
  if (i) angle = Math.max(angle, a.q.angleTo(pts[i - 1].q));
  pts.push(a);
}
console.log({ min, match, angle });
if (min < 9 || angle > 0.08)
  throw new Error("Extreme clearance or orientation regression");
