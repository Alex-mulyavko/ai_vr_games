import { polar } from "../environment/biome.ts";
import { diveStart, timeAt, extreme, lakeEnd, curtainT } from "./extreme.ts";
import { Vector3, Matrix4, Quaternion, MathUtils } from "three";
export const modes = ["Comfort", "Normal", "Extreme"];
const tau = Math.PI * 2;
export function track(mode: number) {
  const N = mode === 2 ? 24000 : 5000;
  const samples: { p: Vector3; q: Quaternion; d: number }[] = [];
  function point(t: number) {
    if (mode === 2) return extreme(t).p;
    const a = t * tau,
      smooth = (l: number, r: number) => MathUtils.smootherstep(t, l, r);

    if (polar) {
      const free = smooth(0.02, 0.125) * (1 - smooth(0.875, 0.98));
      const fjord = Math.sin(a * 3 + 0.72 * Math.sin(2 * a));
      const r =
        245 +
        free *
          (mode
            ? 24 * fjord + 16 * Math.sin(8 * a) + 5 * Math.sin(13 * a)
            : 30 * Math.sin(a * 2) + 9 * Math.sin(a * 5));
      const climb = smooth(0.018, 0.17) - smooth(0.192, mode ? 0.265 : 0.32);
      const h =
        30 +
        (mode ? 92 : 40) * climb +
        free *
          (mode
            ? 13 * Math.sin(5 * a) + 8 * Math.cos(8 * a)
            : 9 * Math.cos(3 * a) + 5 * Math.sin(5 * a)) +
        (mode
          ? 48 * (smooth(0.4, 0.493) - smooth(0.51, 0.59)) +
            34 * (smooth(0.69, 0.77) - smooth(0.79, 0.865))
          : 18 * (smooth(0.51, 0.64) - smooth(0.71, 0.85)));
      return new Vector3(r * Math.cos(a), h, -r * Math.sin(a));
    }
    const wave =
      Math.sin(a * 4) * smooth(0.25, 0.34) * (1 - smooth(0.84, 0.98));
    const bends = smooth(0.025, 0.105) * (1 - smooth(0.86, 0.974));
    const weave =
      Math.sin(a * 7 + 0.48 * Math.sin(3 * a)) + 0.24 * Math.sin(a * 11);
    const r =
      245 +
      wave * (mode ? 48 : 26) * (1 - 0.53 * bends) +
      bends * weave * [9, 16, 19][mode];

    const b = a;
    const h =
      30 +
      (mode ? 106 : 54) * (smooth(0.02, 0.17) - smooth(0.195, 0.255)) +
      wave * (mode ? 19 : 10);

    return new Vector3(r * Math.cos(b), h, -r * Math.sin(b));
  }
  let length = 0;
  for (let i = 0; i <= N; i++) {
    const t = i / N,
      p = point(t),
      back = point(t - 0.00001)
        .sub(point(t + 0.00001))
        .normalize();
    const ex = mode === 2 ? extreme(t) : null;
    const a = ex?.a ?? t * tau;
    const right =
      ex && !ex.loop
        ? (ex.inward?.clone() ?? new Vector3(0, 1, 0)).cross(back).normalize()
        : new Vector3(Math.cos(a), 0, -Math.sin(a));
    right.addScaledVector(back, -right.dot(back)).normalize();
    const up = back.clone().cross(right);
    // Estimate lateral curvature over several metres, then lean into the turn.
    const before = point(t - (ex ? 0.001 : 0.005)),
      after = point(t + (ex ? 0.001 : 0.005));
    const incoming = p.clone().sub(before),
      outgoing = after.sub(p);
    const span = (incoming.length() + outgoing.length()) * 0.5;
    const curvature =
      incoming.normalize().sub(outgoing.normalize()).dot(right) / span;
    const bank =
      [0.21, 0.52, 0.64][mode] *
      Math.tanh(curvature * 43) *
      MathUtils.smootherstep(t, 0.025, 0.105) *
      (1 - MathUtils.smootherstep(t, 0.86, 0.974));
    const q = new Quaternion().setFromRotationMatrix(
      new Matrix4().makeBasis(right, up, back),
    );
    q.multiply(
      new Quaternion().setFromAxisAngle(
        new Vector3(0, 0, 1),
        ex
          ? ex.bank + (1 - Math.min(1, Math.abs(ex.bank))) * ex.blend * bank
          : bank,
      ),
    );
    if (i) length += p.distanceTo(samples[i - 1].p);
    samples.push({ p, q, d: length });
  }
  function at(s: number) {
    let l = 0,
      r = N;
    while (r - l > 1) {
      const m = (l + r) >> 1;
      if (samples[m].d < s) l = m;
      else r = m;
    }
    const a = samples[l],
      b = samples[r],
      u = MathUtils.clamp((s - a.d) / (b.d - a.d), 0, 1);
    return {
      p: a.p.clone().lerp(b.p, u),
      q: a.q.clone().slerp(b.q, u),
      t: (l + u) / N,
    };
  }
  return { length, at, mode };
}
export class Ride {
  wetTime = 0;
  hold = 0;
  lip = 0;
  s = 0;
  v = 0;
  path: ReturnType<typeof track>;
  constructor(mode: number) {
    this.path = track(mode);
    if (mode === 2) {
      let hi = this.path.length;
      for (let i = 0; i < 28; i++) {
        const mid = (this.lip + hi) / 2;
        if (this.path.at(mid).t < timeAt(diveStart)) this.lip = mid;
        else hi = mid;
      }
    }
  }
  advance(dt: number) {
    const { at, length, mode } = this.path;
    const { t, p } = at(this.s);
    const grade = at(this.s + 1).p.y - p.y;
    if (mode === 2) {
      this.wetTime = t >= curtainT ? this.wetTime + dt : 0;
      const { boost, u, spiral, loop, tunnel } = extreme(t);

      if (this.lip) {
        if (this.s === 0) this.hold = 0;
        if (this.s >= this.lip && this.hold < 1.6) {
          this.v = 0;
          this.hold += dt;
          return;
        }
      }
      const remaining = length - this.s;
      const launch = boost || tunnel > 0.65 || (u >= 1.602 && u <= lakeEnd);
      const target =
        u < 0.095
          ? 18
          : u < 0.11
            ? 13
            : launch
              ? spiral
                ? 48
                : 55
              : spiral
                ? 32
                : loop
                  ? 39
                  : 37;
      const accel =
        (target - this.v) * (launch ? 1.26 : 0.83) - (launch ? 0 : 10 * grade);
      this.v = Math.min(
        55,
        Math.sqrt(10 * remaining),
        Math.max(
          this.lip && this.hold > 0 && u < 0.17 ? 0 : 1,
          this.v + MathUtils.clamp(accel, -8, launch ? 14 : 7) * dt,
        ),
      );

      if (this.s < this.lip) {
        this.v = Math.min(this.v, Math.sqrt(13 * (this.lip - this.s)));
        this.s = Math.min(this.lip, this.s + dt * this.v);
      } else this.s = Math.min(length, this.s + dt * this.v);
      if (this.s === length) this.v = 0;
      return;
    }
    const target =
      t < 0.17
        ? 8 + mode * 2
        : t < 0.19
          ? 4 + mode
          : t > 0.91
            ? Math.min(14, Math.sqrt(4 * (length - this.s)))
            : mode === 0
              ? 16
              : mode === 1
                ? 23
                : 29;
    const accel =
      t < 0.19 || t > 0.91
        ? target - this.v
        : -9.81 * grade -
          0.0038 * this.v * this.v +
          Math.max(0, target - this.v) * 2;
    this.v = MathUtils.clamp(
      this.v + MathUtils.clamp(accel, -6, 6) * dt,
      1,
      mode === 0 ? 19 : mode === 1 ? 32 : 41,
    );
    this.s = Math.min(length, this.s + dt * this.v);
    if (this.s === length) this.v = 0;
  }
}
