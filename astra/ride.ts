import { Vector3, Matrix4, Quaternion, MathUtils } from "three";
export const modes = ["Comfort", "Normal", "Extreme"];
const N = 5000,
  tau = Math.PI * 2;
export function track(mode: number) {
  const samples: { p: Vector3; q: Quaternion; d: number }[] = [];
  function point(t: number) {
    const a = t * tau,
      smooth = (l: number, r: number) => MathUtils.smootherstep(t, l, r);
    const wave =
      Math.sin(a * 4) * smooth(0.25, 0.34) * (1 - smooth(0.84, 0.98));
    const r = 245 + wave * (mode ? 48 : 26);
    const loop = mode === 2 ? tau * smooth(0.48, 0.528) : 0;
    const b = a + 0.1 * Math.sin(loop);
    const h =
      30 +
      (mode ? 106 : 54) * (smooth(0.02, 0.17) - smooth(0.195, 0.255)) +
      wave * (mode ? 19 : 10) +
      24 * (1 - Math.cos(loop));
    return new Vector3(r * Math.cos(b), h, -r * Math.sin(b));
  }
  let length = 0;
  for (let i = 0; i <= N; i++) {
    const t = i / N,
      p = point(t),
      back = point(t - 0.00001)
        .sub(point(t + 0.00001))
        .normalize();
    const right = new Vector3(Math.cos(t * tau), 0, -Math.sin(t * tau));
    right.addScaledVector(back, -right.dot(back)).normalize();
    const up = back.clone().cross(right);
    const bank =
      (mode ? 0.48 : 0.16) *
      Math.sin(4 * t * tau) *
      MathUtils.smoothstep(t, 0.26, 0.34) *
      (1 - MathUtils.smoothstep(t, 0.85, 0.98));
    const q = new Quaternion().setFromRotationMatrix(
      new Matrix4().makeBasis(right, up, back),
    );
    q.multiply(
      new Quaternion().setFromAxisAngle(
        new Vector3(0, 0, 1),
        bank * MathUtils.smoothstep(Math.abs(t - 0.504), 0.025, 0.065),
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
  s = 0;
  v = 0;
  path: ReturnType<typeof track>;
  constructor(mode: number) {
    this.path = track(mode);
  }
  advance(dt: number) {
    const { at, length, mode } = this.path;
    const { t, p } = at(this.s);
    const grade = at(this.s + 1).p.y - p.y;
    const target =
      t < 0.17
        ? 6
        : t < 0.19
          ? 2.5
          : t > 0.91
            ? Math.min(11, Math.sqrt(3 * (length - this.s)))
            : mode === 0
              ? 12
              : mode === 1
                ? 15
                : 18;
    const accel =
      t < 0.19 || t > 0.91
        ? target - this.v
        : -9.81 * grade -
          0.009 * this.v * this.v +
          Math.max(0, target - this.v) * 2;
    this.v = MathUtils.clamp(
      this.v + MathUtils.clamp(accel, -6, 6) * dt,
      1,
      mode === 0 ? 14 : mode === 1 ? 24 : 32,
    );
    this.s = Math.min(length, this.s + dt * this.v);
    if (this.s === length) this.v = 0;
  }
}
