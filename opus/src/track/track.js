import * as THREE from 'three';
import { START, SECTIONS, ZONES } from './layout.js';

const DEG = Math.PI / 180;
export const STEP = 0.25; // metres between stored samples
/** Vertical distance from the rider's heartline (eyes) down to the rail centre. */
export const RAIL_DROP = 1.35;

const clamp01 = (x) => Math.min(1, Math.max(0, x));
// Quintic "smootherstep": the rate (curvature / roll speed) starts and ends at zero AND
// ramps in smoothly, so there is no jerk when entering or leaving an element.
const ease = (u) => u * u * u * (u * (u * 6 - 15) + 10);
const bankProfile = (u) => ease(clamp01(u / 0.38)) * ease(clamp01((1 - u) / 0.38));
// Normal banks follow the curvature profile of the quintic ease (tan(bank) ∝ curvature, like a
// real turn at constant speed); overbanked turns (> 90°) use a plateau with smooth ramps.
const bankAt = (bank, u) => {
  if (!bank) return 0;
  if (Math.abs(bank) < 89 * DEG) return Math.atan(Math.tan(bank) * 16 * u * u * (1 - u) * (1 - u));
  return bank * bankProfile(u);
};
const wrapAngle =(a) => Math.atan2(Math.sin(a), Math.cos(a));

const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _v = new THREE.Vector3();

function direction(yaw, pitch, out) {
  return out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
}

function upVector(yaw, pitch, roll, out) {
  _e.set(-pitch, yaw, roll, 'YXZ');
  return out.set(0, 1, 0).applyEuler(_e);
}

/** Advance the turtle state through one section; calls emit(point) for every sample. */
function runSection(st, sec, emit) {
  const n = Math.max(1, Math.round(sec.len / STEP));
  const dYaw = (sec.yaw || 0) * DEG;
  const dPitch = (sec.pitch || 0) * DEG;
  const dRoll = (sec.rollBy || 0) * DEG;
  const bank = (sec.bank || 0) * DEG * (dYaw > 0 ? -1 : 1);
  const drift = sec.drift || 0;
  const climb = sec.climb || 0;
  const d = _d;
  for (let k = 1; k <= n; k++) {
    const e0 = ease((k - 1) / n);
    const e1 = ease(k / n);
    const de = e1 - e0;
    const yawMid = st.yaw + dYaw * de * 0.5;
    const pitchMid = st.pitch + dPitch * de * 0.5;
    direction(yawMid, pitchMid, d);
    st.p.addScaledVector(d, STEP);
    if (drift) {
      // horizontal right of the heading
      st.p.x += -Math.cos(yawMid) * drift * de;
      st.p.z += Math.sin(yawMid) * drift * de;
    }
    if (climb) st.p.y += climb * de;
    st.yaw += dYaw * de;
    st.pitch += dPitch * de;
    st.rollBase += dRoll * de;
    st.roll = st.rollBase + bankAt(bank, k / n);
    if (emit) emit({ p: st.p.clone(), yaw: st.yaw, pitch: st.pitch, roll: st.roll });
  }
  // Canonical orientation: after a half loop + half roll (Immelmann, dive loop, cobra) the
  // turtle is at pitch ±180° and roll 180°, which is the same attitude as heading+180°, pitch 0,
  // roll 0. Normalising keeps 'yaw +' meaning 'turn left' and 'pitch +' meaning 'nose up'.
  const near = (a, b) => Math.abs(wrapAngle(a - b)) < 0.03;
  if (near(Math.abs(st.pitch), Math.PI) && near(st.rollBase, Math.PI)) {
    st.yaw += Math.PI;
    st.pitch -= Math.sign(st.pitch) * Math.PI;
    st.rollBase -= Math.PI;
  }
  if (near(st.pitch, 0)) st.pitch = wrapAngle(st.pitch);
  if (near(st.rollBase, 0)) st.rollBase = wrapAngle(st.rollBase);
}
const _d = new THREE.Vector3();
const cloneState = (st) => ({ ...st, p: st.p.clone() });

/**
 * 'home' section: a turn, a straight and a turn that bring the turtle to `target` (x, y, z, yaw)
 * — solved with Newton's method on the actual eased turtle path.
 */
function homeSections(st, sec, target) {
  const R = sec.radius || 42;
  const turnLen = (y) => Math.max(30, Math.abs(y) * DEG * R * 1.25);
  const make = ([y1, L, y2], climb) => [
    { name: sec.name + ' turn 1', len: turnLen(y1), yaw: y1, bank: sec.bank || 55, tags: sec.tags },
    { name: sec.name, len: Math.max(20, L), climb, tags: sec.tags },
    { name: sec.name + ' turn 2', len: turnLen(y2), yaw: y2, bank: sec.bank || 55, tags: sec.tags },
  ];
  const tYaw = target.yaw * DEG;
  const err = (x) => {
    const t = cloneState(st);
    for (const s of make(x, 0)) runSection(t, s, null);
    return [t.p.x - target.x, t.p.z - target.z, wrapAngle(t.yaw - tYaw) * 60];
  };
  // initial guess: point at the target, run straight, align at the end
  const dx = target.x - st.p.x, dz = target.z - st.p.z;
  const bearing = Math.atan2(dx, dz);
  let best = null;
  for (const spin of [-1, 0, 1]) {
    const y1 = (wrapAngle(bearing - st.yaw) + spin * 2 * Math.PI) / DEG;
    let x = [y1, Math.hypot(dx, dz) * 0.8, (wrapAngle(tYaw - bearing)) / DEG];
    for (let it = 0; it < 40; it++) {
      const f = err(x);
      const J = [];
      for (let j = 0; j < 3; j++) {
        const h = j === 1 ? 0.5 : 0.5;
        const xp = x.slice(); xp[j] += h;
        const fp = err(xp);
        J.push(fp.map((v, i) => (v - f[i]) / h));
      }
      // solve J^T columns: J[j][i] = df_i/dx_j
      const M = [[J[0][0], J[1][0], J[2][0]], [J[0][1], J[1][1], J[2][1]], [J[0][2], J[1][2], J[2][2]]];
      const dxv = solve3(M, f.map((v) => -v));
      if (!dxv) break;
      const lim = 25;
      for (let j = 0; j < 3; j++) x[j] += Math.max(-lim, Math.min(lim, dxv[j]));
      x[1] = Math.max(20, x[1]);
      if (Math.hypot(...f) < 0.05) break;
    }
    const f = err(x);
    const cost = Math.hypot(...f) * 100 + Math.abs(x[0]) + Math.abs(x[2]) + x[1] * 0.2;
    if (!best || cost < best.cost) best = { cost, x };
  }
  return make(best.x, target.y - st.p.y);
}

function solve3(M, b) {
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M);
  if (Math.abs(D) < 1e-9) return null;
  const col = (k) => M.map((row, i) => row.map((v, j) => (j === k ? b[i] : v)));
  return [det(col(0)) / D, det(col(1)) / D, det(col(2)) / D];
}

/** Walk the turtle over all sections and return raw samples. */
function walkSections() {
  const pts = [];
  const sections = [];
  const st = { p: new THREE.Vector3(START.x, START.y, START.z), yaw: START.yaw * DEG, pitch: 0, rollBase: 0, roll: 0 };
  pts.push({ p: st.p.clone(), yaw: st.yaw, pitch: 0, roll: 0 });
  const emit = (q) => pts.push(q);

  for (let si = 0; si < SECTIONS.length; si++) {
    const sec = SECTIONS[si];
    let list = [sec];
    if (sec.home) {
      // end so that the remaining (straight) sections finish `sec.gap` metres before the station
      const rest = SECTIONS.slice(si + 1).reduce((a, x) => a + x.len, 0) + (sec.gap || 24);
      const y0 = START.yaw * DEG;
      list = homeSections(st, sec, {
        x: START.x - Math.sin(y0) * rest, z: START.z - Math.cos(y0) * rest,
        y: START.y + (sec.endHeight || 0), yaw: START.yaw,
      });
    }
    for (const s of list) {
      const startIndex = pts.length - 1;
      runSection(st, s, emit);
      sections.push({ ...s, i0: startIndex, i1: pts.length - 1 });
    }
  }
  return { pts, sections };
}

/** Cubic Hermite segment from the end of the layout back to the start, resampled by arc length. */
function closingSegment(last, first) {
  const P1 = last.p;
  const P0 = first.p;
  const D1 = direction(last.yaw, last.pitch, new THREE.Vector3());
  const D0 = direction(first.yaw, first.pitch, new THREE.Vector3());
  const dist = P1.distanceTo(P0);
  const m = dist * 1.1;

  const hermite = (t, out) => {
    const t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    return out.set(0, 0, 0)
      .addScaledVector(P1, h00).addScaledVector(D1, h10 * m)
      .addScaledVector(P0, h01).addScaledVector(D0, h11 * m);
  };

  // dense polyline
  const N = 4000;
  const dense = [];
  for (let i = 0; i <= N; i++) dense.push(hermite(i / N, new THREE.Vector3()));
  const cum = [0];
  for (let i = 1; i <= N; i++) cum.push(cum[i - 1] + dense[i].distanceTo(dense[i - 1]));
  const total = cum[N];
  const n = Math.max(2, Math.round(total / STEP));

  const out = [];
  let j = 0;
  let prevYaw = last.yaw;
  const startRoll = wrapAngle(last.roll);
  for (let k = 1; k < n; k++) { // exclude both ends (they coincide with existing samples)
    const target = (k / n) * total;
    while (cum[j + 1] < target) j++;
    const t = (target - cum[j]) / (cum[j + 1] - cum[j]);
    const p = dense[j].clone().lerp(dense[j + 1], t);
    const tan = dense[j + 1].clone().sub(dense[j]).normalize();
    let yaw = Math.atan2(tan.x, tan.z);
    yaw = prevYaw + wrapAngle(yaw - prevYaw);
    prevYaw = yaw;
    const pitch = Math.asin(THREE.MathUtils.clamp(tan.y, -1, 1));
    const roll = startRoll * (1 - ease(clamp01((k / n) / 0.4)));
    out.push({ p, yaw, pitch, roll });
  }
  return { pts: out, length: total };
}

export class Track {
  constructor() {
    const { pts, sections } = walkSections();
    const closing = closingSegment(pts[pts.length - 1], pts[0]);
    const closeStart = pts.length - 1;
    const all = pts.concat(closing.pts);
    sections.push({ name: 'return', len: closing.length, zone: 'brake', i0: closeStart, i1: all.length });

    const n = all.length;
    this.count = n;
    this.pos = new Float32Array(n * 3);
    this.tan = new Float32Array(n * 3);
    this.up = new Float32Array(n * 3);
    this.right = new Float32Array(n * 3);
    this.upFlat = new Float32Array(n * 3);
    this.s =new Float32Array(n + 1);

    for (let i = 0; i < n; i++) {
      const q = all[i].p;
      this.pos[i * 3] = q.x; this.pos[i * 3 + 1] = q.y; this.pos[i * 3 + 2] = q.z;
    }
    // cumulative arc length (closed loop: s[n] is the full length)
    for (let i = 1; i <= n; i++) {
      const a = (i - 1) * 3, b = (i % n) * 3;
      const dx = this.pos[b] - this.pos[a], dy = this.pos[b + 1] - this.pos[a + 1], dz = this.pos[b + 2] - this.pos[a + 2];
      this.s[i] = this.s[i - 1] + Math.hypot(dx, dy, dz);
    }
    this.length = this.s[n];

    const T = new THREE.Vector3(), U = new THREE.Vector3(), R = new THREE.Vector3();
    const A = new THREE.Vector3(), B = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      this._raw(((i - 1) + n) % n, A);
      this._raw((i + 1) % n, B);
      T.subVectors(B, A).normalize();
      upVector(all[i].yaw, all[i].pitch, all[i].roll, U);
      U.addScaledVector(T, -U.dot(T)).normalize();
      R.crossVectors(T, U).normalize();
      T.toArray(this.tan, i * 3);
      U.toArray(this.up, i * 3);
      R.toArray(this.right, i * 3);
      // same frame without banking/rolls, used by the "horizon lock" comfort mode
      upVector(all[i].yaw, all[i].pitch, 0, U);
      U.addScaledVector(T, -U.dot(T)).normalize();
      U.toArray(this.upFlat, i * 3);
    }
    // gently low-pass the up vectors (±2.5 m) so roll never changes abruptly at section joints
    this._smoothUp(this.up, 10);
    this._smoothUp(this.upFlat, 10);
    for (let i = 0; i < n; i++) {
      T.fromArray(this.tan, i * 3);
      U.fromArray(this.up, i * 3);
      R.crossVectors(T, U).normalize().toArray(this.right, i * 3);
    }

    this.sections = sections.map((sec) => ({
      name: sec.name,
      zone: sec.zone || null,
      tunnel: !!sec.tunnel,
      dark: !!sec.dark,
      tags: sec.tags || [],
      params: sec.params || null,
      s0: this.s[sec.i0],
      s1: this.s[Math.min(sec.i1, n)],
    }));

    // physics zones as s-ranges
    this.zones = [];
    for (const sec of this.sections) {
      if (sec.zone) this.zones.push({ type: sec.zone, s0: sec.s0, s1: sec.s1, ...(ZONES[sec.zone] || {}), ...(sec.params || {}) });
    }
    this.stationStop = ZONES.station.stopAt;
  }

  /** Gaussian smoothing of a closed-loop vector array, re-orthogonalised against the tangent. */
  _smoothUp(arr, radius) {
    const n = this.count;
    const src = arr.slice();
    const w = [];
    for (let k = -radius; k <= radius; k++) w.push(Math.exp(-(k * k) / (2 * (radius / 2) ** 2)));
    const T = new THREE.Vector3(), U = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      let x = 0, y = 0, z = 0;
      for (let k = -radius; k <= radius; k++) {
        const j = ((i + k) % n + n) % n;
        const wk = w[k + radius];
        x += src[j * 3] * wk; y += src[j * 3 + 1] * wk; z += src[j * 3 + 2] * wk;
      }
      T.fromArray(this.tan, i * 3);
      U.set(x, y, z);
      U.addScaledVector(T, -U.dot(T));
      if (U.lengthSq() < 1e-8) U.fromArray(src, i * 3);
      U.normalize().toArray(arr, i * 3);
    }
  }

  _raw(i, out) {
    return out.fromArray(this.pos, i * 3);
  }

  wrap(s) {
    const L = this.length;
    return ((s % L) + L) % L;
  }

  /** Find sample index i and fraction t for distance s. */
  locate(s) {
    s = this.wrap(s);
    let lo = 0, hi = this.count; // s[lo] <= s < s[hi]
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.s[mid] <= s) lo = mid; else hi = mid;
    }
    const t = (s - this.s[lo]) / (this.s[lo + 1] - this.s[lo] || 1);
    return { i: lo, j: (lo + 1) % this.count, t };
  }

  _lerpArr(arr, loc, out) {
    const a = loc.i * 3, b = loc.j * 3, t = loc.t;
    return out.set(
      arr[a] + (arr[b] - arr[a]) * t,
      arr[a + 1] + (arr[b + 1] - arr[a + 1]) * t,
      arr[a + 2] + (arr[b + 2] - arr[a + 2]) * t,
    );
  }

  /** Heartline position + orthonormal frame at distance s. */
  frameAt(s, out, flat = false) {
    const loc = this.locate(s);
    this._lerpArr(this.pos, loc, out.pos);
    this._lerpArr(this.tan, loc, out.tan).normalize();
    this._lerpArr(flat ? this.upFlat : this.up, loc, out.up);
    out.up.addScaledVector(out.tan, -out.up.dot(out.tan)).normalize();
    out.right.crossVectors(out.tan, out.up);
    return out;
  }

  /** Object matrix whose local -Z is forward and +Y is track-up, origin at heartline + up*upOffset. */
  matrixAt(s, m, upOffset = 0, frame = Track.tmpFrame(), flat = false) {
    this.frameAt(s, frame, flat);
    _v.copy(frame.tan).negate();
    m.makeBasis(frame.right, frame.up, _v);
    m.setPosition(frame.pos.x + frame.up.x * upOffset, frame.pos.y + frame.up.y * upOffset, frame.pos.z + frame.up.z * upOffset);
    return m;
  }

  zoneAt(s) {
    s = this.wrap(s);
    for (const z of this.zones) if (s >= z.s0 && s < z.s1) return z;
    return null;
  }

  /** Sections carrying a tag (e.g. 'canyon', 'lake', 'arch'). */
  tagged(tag) { return this.sections.filter((x) => x.tags.includes(tag)); }

  sectionAt(s) {
    s = this.wrap(s);
    for (const sec of this.sections) if (s >= sec.s0 && s < sec.s1) return sec;
    return this.sections[this.sections.length - 1];
  }

  static tmpFrame() {
    return { pos: new THREE.Vector3(), tan: new THREE.Vector3(), up: new THREE.Vector3(), right: new THREE.Vector3() };
  }
}
