import { Ride } from "./ride.ts";
import assert from "node:assert/strict";
for (let i = 0; i < 3; i++) {
  const ride = new Ride(i),
    { length, at } = ride.path;
  let last = at(0),
    seconds = 0,
    min = 1;
  assert(last.p.distanceTo(at(length).p) < 1e-6);
  while (ride.s < length && seconds < 300) {
    ride.advance(1 / 90);
    seconds += 1 / 90;
    const now = at(ride.s);
    min = Math.min(min, Math.abs(now.q.dot(last.q)));
    last = now;
  }
  console.log(i, length, seconds, min);
  assert.equal(ride.s, length);
  assert(min > 0.999);
}
