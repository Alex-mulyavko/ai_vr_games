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
  polar ? [0.269, 0.337] : [0.394, 0.448],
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
      [0.371, 54],
      [0.405, 76],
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
      [0.17, 22],
      [0.345, 22],
      [0.394, 54],
      [0.448, 54],
      [0.486, 25],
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
      [1.895, 45],
      [1.96, 30],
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

export const diveStart = 0.11,
  subStart = 1.69,
  subEnd = 1.788;
export function subMix(u: number) {
  return smooth(u, subStart, 1.719) * (1 - smooth(u, 1.753, subEnd));
}
function turnRamp(x: number) {
  const ramp = 0.14;
  const edge = (v: number) => ramp * ((v / ramp) ** 3 - 0.5 * (v / ramp) ** 4);
  return (
    (x < ramp
      ? edge(x)
      : x > 1 - ramp
        ? 1 - ramp - edge(1 - x)
        : x - ramp * 0.5) /
    (1 - ramp)
  );
}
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

  let azimuth = u;
  if (!polar) offset *= smooth(u, 0.15, 0.18);
  const diveEnd = polar ? 0.175 : 0.17;
  // Compress the horizontal run at mid-drop while retaining tangent entries.
  if (u >= diveStart && u <= diveEnd) {
    const f = (u - diveStart) / (diveEnd - diveStart);
    azimuth +=
      (diveEnd - diveStart) *
      1.97 *
      f *
      (1 - f) *
      (1 - 2 * f) *
      smooth(f, 0, polar ? 0.29 : 0.33) *
      (1 - smooth(f, polar ? 0.71 : 0.67, 1));
  }

  weave *= polar ? smooth(u, 0.412, 0.48) : smooth(u, 0.45, 0.51);
  const rollStart = polar ? 0.202 : 0.19;
  if (u >= rollStart && u <= rollStart + 0.179) {
    const f = (u - rollStart) / 0.179,
      phi = (polar ? 2 : -2) * tau * turnRamp(f);

    bank = phi;
    offset += 4.1 * Math.sin(phi);
    y += 4.1 * (1 - Math.cos(phi));
  }
  if (u > 1.83 && u < 1.96) {
    // Ballistic crest, with 37 m/s nominal entry speed.
    const f = (u - 1.83) / 0.13;
    const x = (u - 1.895) * tau * 245;
    const w = smooth(f, 0, 0.28) * (1 - smooth(f, 0.72, 1));
    y += w * (45 - (4.905 * x * x) / (37 * 37) - y);
    weave *= 1 - w;
    bank = (polar ? -1 : 1) * tau * turnRamp(f);
  }
  if (polar) {
    if (u > lakeEnd) weave *= smooth(u, 1.78, 1.81);
    if (u >= subStart && u <= subEnd) {
      const deep = subMix(u);
      y += (-11 - y) * deep;

      tunnel = deep;
    }
  }
  const radius =
    lane +
    offset +
    weave *
      (polar
        ? 11 * Math.sin(tau * 7 * u + 0.56 * Math.sin(tau * 3 * u))
        : 8 * Math.sin(tau * 9 * u));
  const active = stunts.find((s) => Math.abs(s.u - u) < 1e-7);
  const a = azimuth * tau + (active ? (active.r * Math.sin(angle)) / lane : 0);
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
    [0.061, 0.099],
    [0.215, 0.249],
    [0.337, 0.382],
    [0.406, 0.439],
    [0.51, 0.552],
    [0.614, 0.659],
    [0.696, 0.739],
    [0.787, 0.824],
    [0.898, 0.937],
  ],
  [
    [0.052, 0.087],
    [0.167, 0.201],
    [0.325, 0.367],
    [0.39, 0.421],
    [0.478, 0.516],
    [0.59, 0.621],
    [0.646, 0.677],
    [0.713, 0.744],
    [0.803, 0.854],
    [0.904, 0.938],
  ],
  [
    [0.055, 0.09],
    [0.265, 0.303],
    [0.326, 0.357],
    [0.515, 0.551],
    [0.58, 0.614],
    [0.933, 0.968],
    [0.989, 1.019],
    [1.182, 1.214],
    [1.421, 1.459],
    [1.58, 1.616],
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
