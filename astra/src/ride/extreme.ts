import { polar } from "../environment/biome.ts";
import { MathUtils, Vector3 } from "three";
export const crossing = 1.675,
  lakeEnd = 1.755,
  skimHeight = 0.35;
const tau = Math.PI * 2,
  smooth = MathUtils.smootherstep;
// Two laps. Stunts consume time at fixed longitude between profile segments.
const stunts = polar
  ? [
      { u: 0.194, r: 27 },
      { u: 0.472, r: 24 },
      { u: 1.142, r: 28 },
      { u: 1.54, r: 23 },
      { u: 1.816, r: 24 },
    ]
  : [
      { u: 0.18, r: 25 },
      { u: 0.49, r: 22 },

      { u: 1.15, r: 25 },

      { u: 1.54, r: 23 },
      { u: 1.81, r: 26 },
    ];
const arcs = [
  [0.269, 0.337],
  [0.934, 1.002],
  [1.422, 1.48],
];
const profile = polar
  ? [
      [0, 30],
      [0.018, 30],
      [0.095, 143],
      [0.11, 143],
      [0.175, 26],
      [0.218, 26],
      [0.27, 54],
      [0.34, 54],
      [0.39, 96],
      [0.451, 21],
      [0.49, 21],
      [0.536, 74],
      [0.598, 30],
      [0.658, 107],
      [0.782, 107],
      [0.85, 42],
      [0.901, 90],
      [0.934, 70],
      [1.002, 70],
      [1.076, 22],
      [1.16, 22],
      [1.218, 64],
      [1.26, 100],
      [1.38, 100],
      [1.42, 45],
      [1.48, 45],
      [1.525, 25],
      [1.556, 25],
      [1.61, 113],
      [crossing - 0.01, skimHeight],
      [lakeEnd, skimHeight],
      [1.798, 22],
      [1.834, 22],
      [1.89, 45],
      [1.96, 30],
      [2, 30],
    ]
  : [
      [0, 30],
      [0.018, 30],
      [0.095, 120],
      [0.11, 120],
      [0.165, 22],
      [0.345, 22],
      [0.397, 73],
      [0.462, 25],
      [0.51, 25],
      [0.558, 63],
      [0.596, 39],
      [0.654, 107],
      [0.786, 107],
      [0.84, 48],
      [0.879, 78],
      [0.92, 66],
      [1.012, 66],
      [1.068, 24],
      [1.165, 24],
      [1.254, 100],
      [1.38, 100],
      [1.418, 51],
      [1.485, 51],
      [1.525, 23],
      [1.55, 23],
      [1.61, 97],
      [crossing - 0.01, skimHeight],
      [lakeEnd, skimHeight],
      [1.797, 20],
      [1.83, 20],
      [1.877, 61],
      [1.923, 19],
      [1.98, 30],
      [2, 30],
    ];
const duration = (s: (typeof stunts)[number]) => s.r / 245;
const total = 2 + stunts.reduce((sum, s) => sum + duration(s), 0);
export const timeAt = (u: number) =>
  (u +
    stunts.reduce(
      (sum, s) =>
        sum + (s.u < u ? duration(s) : s.u === u ? duration(s) * 0.5 : 0),
      0,
    )) /
  total;
export const curtainT = timeAt(crossing);
export const tubes = [
  { u: 0.72, x: 209, y: 107, lane: 215, sign: 1 },
  { u: 1.32, x: 260, y: 100, lane: 275, sign: -1 },
];
export const halfSpan = 0.06,
  coilRadius = 9;
export function extreme(t: number) {
  let u = t * total,
    angle = 0,
    loop = false,
    spiral = false,
    tunnel = 0,
    offset = 0,
    lift = 0,
    bank = 0;
  for (const s of stunts) {
    const span = duration(s);
    const f = MathUtils.clamp((u - s.u) / span, 0, 1);
    u -= span * f;
    {
      if (f > 0 && f < 1) {
        loop = true;
        angle = tau * f;
        lift = s.r * (1 - Math.cos(angle));
      }
      offset +=
        10 *
        (2 * smooth(f, 0, 1) - 1) *
        smooth(u, s.u - 0.052, s.u) *
        (1 - smooth(u, s.u, s.u + 0.052));
    }
  }
  let y = 30;
  for (let i = 1; i < profile.length; i++) {
    const [start, a] = profile[i - 1],
      [end, b] = profile[i];
    if (u <= end) {
      y = a + (b - a) * smooth(u, start, end);
      break;
    }
  }
  y += lift;
  const lane =
    245 -
    30 * smooth(u, 0.018, 0.095) +
    60 * smooth(u, 0.83, 0.923) -
    30 * smooth(u, 1.553, 1.627);
  let weave = smooth(u, 0.06, 0.13) * (1 - smooth(u, 1.9, 1.98));
  for (const s of stunts) {
    weave *= smooth(Math.abs(u - s.u), 0.018, 0.078);
  }
  weave *= 1 - smooth(u, 1.588, 1.626) * (1 - smooth(u, lakeEnd, 1.79));
  weave *= 1 - 0.82 * (1 - smooth(Math.abs(u - 0.844), 0.018, 0.069));
  let boost = false;
  for (const [l, r] of arcs) {
    const center = (l + r) * 0.5;
    const distance = Math.abs(u - center);
    // Keep the approach free of lateral weave. A compact C2 bulge
    // tightens the actual turn without a kink at either join.
    weave *= smooth(distance, 0.043, 0.076);
    const bump = Math.max(0, 1 - (distance / 0.055) ** 2);
    offset += 8.5 * bump ** 3;
    bank += 1.34 * (1 - smooth(distance, 0.009, 0.043));
    boost ||= u >= l && u <= r;
  }
  const tube = tubes.find((b) => Math.abs(u - b.u) < 0.112);
  let inward: Vector3 | undefined;
  if (tube) {
    const d = Math.abs(u - tube.u),
      blend = smooth(d, halfSpan, 0.112);
    weave *= blend * blend;
    bank *= blend;
  }
  const radius =
    lane +
    offset +
    weave *
      (polar
        ? 11 * Math.sin(tau * 7 * u + 0.56 * Math.sin(tau * 3 * u))
        : 8 * Math.sin(tau * 9 * u));
  const active = stunts.find((s) => Math.abs(s.u - u) < 1e-7);
  const a = u * tau + (active ? (active.r * Math.sin(angle)) / lane : 0);
  const p = new Vector3(radius * Math.cos(a), y, -radius * Math.sin(a));
  if (tube) {
    const d = u - tube.u,
      f = MathUtils.clamp((d + halfSpan) / (2 * halfSpan), 0, 1);
    const w = 1 - smooth(Math.abs(d), halfSpan, 0.112);
    const axis = tube.u * tau;
    const right = new Vector3(Math.cos(axis), 0, -Math.sin(axis));
    const forward = new Vector3(-Math.sin(axis), 0, -Math.cos(axis));
    // Ease the winding rate to zero at both portals.
    const ramp = 0.15;
    const ease = (x: number) =>
      (ramp * ((x / ramp) ** 3 - 0.5 * (x / ramp) ** 4)) / (1 - ramp);
    const turn =
      f < ramp
        ? ease(f)
        : f > 1 - ramp
          ? 1 - ease(1 - f)
          : (f - ramp * 0.5) / (1 - ramp);
    const phi = tube.sign * 2 * tau * turn;
    const center = right
      .clone()
      .multiplyScalar(tube.x)
      .addScaledVector(forward, tube.lane * Math.sin(tau * d));
    center.y = y + coilRadius;
    const normal = right.multiplyScalar(-Math.sin(phi));
    normal.y = Math.cos(phi);
    p.lerp(center.addScaledVector(normal, -coilRadius), w);
    spiral = Math.abs(d) <= halfSpan;
    if (spiral) inward = normal;
    tunnel = smooth(f, 0, 0.095) * (1 - smooth(f, 0.905, 1));
  }
  return { p, inward, a, loop, spiral, tunnel, bank, boost, u, blend: weave };
}

export const iceSections = [
  [
    [0.337, 0.43],
    [0.614, 0.739],
  ],
  [
    [0.325, 0.397],
    [0.59, 0.67],
    [0.803, 0.854],
  ],
  [
    [0.265, 0.34],
    [0.933, 1.002],
    [1.421, 1.481],
  ].map((pair) => pair.map(timeAt)),
];
export function iceMix(t: number, mode: number) {
  let value = 0;
  for (const [a, b] of iceSections[mode])
    value +=
      MathUtils.smoothstep(t, a, a + 0.003) *
      (1 - MathUtils.smoothstep(t, b - 0.003, b));
  return value;
}
export function tunnelMix(t: number, mode: number) {
  if (polar) return iceMix(t, mode) || (mode === 2 ? extreme(t).tunnel : 0);
  return mode === 2
    ? extreme(t).tunnel
    : MathUtils.smoothstep(t, 0.674, 0.685) *
        (1 - MathUtils.smoothstep(t, 0.745, 0.756));
}
