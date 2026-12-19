import {
  extreme,
  crossing,
  lakeEnd,
  skimHeight,
  tubes,
  coilRadius,
} from "../src/ride/extreme.ts";
import { Vector3 } from "three";
import { Ride } from "../src/ride/ride.ts";
import assert from "node:assert/strict";
for (let i = 0; i < 3; i++) {
  const ride = new Ride(i),
    { length, at } = ride.path;
  let inverted = false,
    flips = 0,
    boosting = false,
    launch = 0,
    arcs = 0;
  let arcStart = 0,
    maxBank = 0;
  let tunnels = 0,
    inside = false,
    entrySpeed = 0,
    topSpeed = 0;
  let hold = 0,
    dropGrade = 0;
  let skim = 0,
    slowest = Infinity;
  let peak = 0,
    radial = 0,
    turns = 0,
    prevSign = 0;
  let last = at(0),
    seconds = 0,
    min = 1;
  assert(last.p.distanceTo(at(length).p) < 1e-6);
  while (ride.s < length && seconds < 300) {
    ride.advance(1 / 90);
    seconds += 1 / 90;
    const now = at(ride.s);
    min = Math.min(min, Math.abs(now.q.dot(last.q)));

    const u = i === 2 ? extreme(now.t).u : 0;
    if (u >= crossing - 0.04 && u <= lakeEnd + 0.023) {
      assert(Math.abs(Math.hypot(now.p.x, now.p.z) - 245) < 12);
      assert(now.p.y >= skimHeight - 1e-5);
      if (u >= crossing && u <= lakeEnd) {
        assert(Math.abs(now.p.y - skimHeight) < 0.002);
        slowest = Math.min(slowest, ride.v * 3.6);
        skim += now.p.distanceTo(last.p);
      }
    } else assert(now.p.y >= 10.99, "Clear trees and shoreline rocks");
    peak = Math.max(peak, ride.v * 3.6);
    const radius = Math.hypot(now.p.x, now.p.z);
    radial = Math.max(radial, Math.abs(radius - 245));
    const change = radius - Math.hypot(last.p.x, last.p.z);
    if (Math.abs(change) > 0.0001) {
      if (prevSign && Math.sign(change) !== prevSign) turns++;
      prevSign = Math.sign(change);
    }

    if (i === 2) {
      if (ride.s === ride.lip && ride.v === 0) hold += 1 / 90;
      if (u >= 0.11 && u <= 0.17)
        dropGrade = Math.max(dropGrade, now.p.y - at(ride.s + 1).p.y);
      const up = new Vector3(0, 1, 0).applyQuaternion(now.q);
      if (!inverted && up.y < -0.9) {
        inverted = true;
        flips++;
      }
      if (up.y > 0.1) inverted = false;
      const { boost, tunnel, inward } = extreme(now.t);
      if (inward) {
        const tube = tubes.find((b) => Math.abs(u - b.u) < 0.061);
        const axis = tube.u * Math.PI * 2;
        const dx = now.p.x * Math.cos(axis) - now.p.z * Math.sin(axis) - tube.x;
        const dy = now.p.y - tube.y - coilRadius;
        assert(Math.abs(Math.hypot(dx, dy) - coilRadius) < 0.01);
        assert(up.dot(inward) > 0.999);
      }
      if (tunnel > 0.15) {
        if (!inside) {
          entrySpeed = ride.v;
          topSpeed = 0;
          tunnels++;
        }
        topSpeed = Math.max(topSpeed, ride.v);
      } else if (inside) {
        console.log({ entrySpeed, topSpeed });
        assert(topSpeed > 47 && topSpeed - entrySpeed > 8);
      }
      inside = tunnel > 0.15;
      if (boost) {
        if (!boosting) {
          arcStart = ride.s;
          maxBank = 0;
          launch = ride.v;
          arcs++;
        }
        maxBank = Math.max(maxBank, Math.acos(up.y));
        assert(Math.abs(now.p.y - last.p.y) < 0.01);
      } else if (boosting) {
        assert(ride.v - launch > 10);
        assert(ride.s - arcStart < 175);
        assert(maxBank > 1.3 && maxBank < 1.38);
      }
      boosting = boost;
    }
    last = now;
  }
  console.log({ i, length, seconds, min, peak, radial, turns });
  if (i === 2) {
    console.log({ skim, slowest, hold, dropGrade, flips });
    assert(hold >= 1.59 && hold < 1.63 && dropGrade > 0.99);
    assert(skim > 120 && slowest > 190);
    assert.equal(tunnels, 2);
    assert.equal(flips, 12);
    assert.equal(arcs, 3);
    assert(length > 4200 && length < 4600);
    assert(peak > 190);
    assert(seconds > 110 && seconds < 165);
  }
  assert.equal(ride.s, length);
  assert(min > 0.999);
  assert(radial < 45, "Stay inside the clear corridor between the waterfalls");
  assert(turns >= 12);
  assert(peak > [50.4, 86.4, 115.2][i]);
  assert(seconds < [173, 165, 230][i]);
}
