// Offline sanity check for the coaster layout: geometry, self-clearance, speeds and G-forces.
// Run: npm run track-report
import * as THREE from 'three';
import { Track } from '../src/track/track.js';
import { RidePhysics, G } from '../src/ride/physics.js';

const track = new Track();
const f = Track.tmpFrame();
const fmt = (x, d = 1) => x.toFixed(d).padStart(7);

console.log(`Track length: ${track.length.toFixed(1)} m, samples: ${track.count}`);
{
  const ret = track.sections[track.sections.length - 1];
  track.frameAt(ret.s0, f);
  const yawDeg = (Math.atan2(f.tan.x, f.tan.z) * 180) / Math.PI;
  console.log(`Layout end (before closing segment): (${f.pos.x.toFixed(1)}, ${f.pos.y.toFixed(1)}, ${f.pos.z.toFixed(1)}) heading ${yawDeg.toFixed(0)}°, closing length ${(ret.s1 - ret.s0).toFixed(0)} m`);
}

// --- geometry per section
let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
for (let i = 0; i < track.count; i++) {
  const x = track.pos[i * 3], y = track.pos[i * 3 + 1], z = track.pos[i * 3 + 2];
  minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  minX = Math.min(minX, x); maxX = Math.max(maxX, x);
  minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
}
console.log(`Heartline height: min ${minY.toFixed(1)}  max ${maxY.toFixed(1)}`);
console.log(`Bounds x: ${minX.toFixed(0)}..${maxX.toFixed(0)}  z: ${minZ.toFixed(0)}..${maxZ.toFixed(0)}`);

// --- self clearance (heartline points far apart along the track but close in space)
const pts = [];
for (let i = 0; i < track.count; i += 4) pts.push({ i, p: new THREE.Vector3().fromArray(track.pos, i * 3), s: track.s[i] });
const issues = [];
for (let a = 0; a < pts.length; a++) {
  for (let b = a + 1; b < pts.length; b++) {
    let ds = Math.abs(pts[a].s - pts[b].s);
    ds = Math.min(ds, track.length - ds);
    if (ds < 40) continue;
    const d = pts[a].p.distanceTo(pts[b].p);
    if (d < 6) issues.push({ d, A: track.sectionAt(pts[a].s).name, B: track.sectionAt(pts[b].s).name, p: pts[a].p });
  }
}
const seen = new Set();
for (const it of issues.sort((x, y) => x.d - y.d)) {
  const key = it.A + '|' + it.B;
  if (seen.has(key)) continue;
  seen.add(key);
  console.log(`  CLEARANCE ${it.d.toFixed(1)} m between "${it.A}" and "${it.B}" near (${it.p.x.toFixed(0)}, ${it.p.y.toFixed(0)}, ${it.p.z.toFixed(0)})`);
}
if (!issues.length) console.log('Self-clearance OK (> 6 m)');

// --- simulate a ride
const ride = new RidePhysics(track);
ride.start();
const dt = 1 / 120;
let t = 0;
const stats = new Map();
const prev = [];
let maxV = 0;
const pos = new THREE.Vector3();
while (ride.state !== 'parked' && t < 400) {
  ride.step(dt);
  t += dt;
  track.frameAt(ride.s, f);
  pos.copy(f.pos);
  prev.push(pos.clone());
  if (prev.length > 7) prev.shift();
  const sec = track.sectionAt(ride.s);
  let st = stats.get(sec.name);
  if (!st) { st = { vIn: ride.v, vMin: Infinity, vMax: 0, gzMin: Infinity, gzMax: -Infinity, gxMax: 0, yMax: -Infinity }; stats.set(sec.name, st); }
  st.vMin = Math.min(st.vMin, ride.v); st.vMax = Math.max(st.vMax, ride.v);
  st.yMax = Math.max(st.yMax, f.pos.y);
  maxV = Math.max(maxV, ride.v);
  if (prev.length === 7) {
    // acceleration by finite differences over 3 steps
    const h = 3 * dt;
    const acc = new THREE.Vector3().addVectors(prev[6], prev[0]).addScaledVector(prev[3], -2).multiplyScalar(1 / (h * h));
    const felt = acc.add(new THREE.Vector3(0, G, 0));
    track.frameAt(ride.s - ride.v * h, f);
    const gz = felt.dot(f.up) / G, gx = felt.dot(f.right) / G;
    st.gzMin = Math.min(st.gzMin, gz); st.gzMax = Math.max(st.gzMax, gz);
    st.gxMax = Math.max(st.gxMax, Math.abs(gx));
  }
}
console.log(`\nRide time: ${t.toFixed(1)} s, max speed ${(maxV * 3.6).toFixed(0)} km/h, stalls: ${ride.stalls}, finished: ${ride.state === 'parked'}`);
console.log('section'.padEnd(24) + '    s0  vIn km/h  vMin  vMax    y0     y1   yMax   Gz min  Gz max  |Gx|max');
for (const sec of track.sections) {
  const st = stats.get(sec.name);
  const y0 = track.frameAt(sec.s0, f).pos.y, y1 = track.frameAt(sec.s1 - 0.01, f).pos.y;
  if (!st) { console.log(sec.name.padEnd(24) + '  (not reached)'); continue; }
  const warn = st.gzMax > 6 || st.gzMin < -2 || st.gxMax > 1.6 || st.vMin < 4 ? '  <!>' : '';
  console.log(sec.name.padEnd(24) + fmt(sec.s0, 0) + fmt(st.vIn * 3.6, 0) + fmt(st.vMin * 3.6, 0) + fmt(st.vMax * 3.6, 0) + fmt(y0) + fmt(y1) + fmt(st.yMax) + fmt(st.gzMin) + fmt(st.gzMax) + fmt(st.gxMax) + warn);
}

// --- top-down ASCII map
const W = 100, H = 44;
const grid = Array.from({ length: H }, () => Array(W).fill(' '));
for (let i = 0; i < track.count; i += 2) {
  const x = track.pos[i * 3], y = track.pos[i * 3 + 1], z = track.pos[i * 3 + 2];
  const cx = Math.round(((x - minX) / (maxX - minX || 1)) * (W - 1));
  const cz = Math.round(((z - minZ) / (maxZ - minZ || 1)) * (H - 1));
  const ch = y > 40 ? '#' : y > 20 ? '+' : y > 8 ? '.' : '_';
  grid[H - 1 - cz][W - 1 - cx] = ch;
}
const s0 = track.pos;
grid[H - 1 - Math.round(((s0[2] - minZ) / (maxZ - minZ)) * (H - 1))][W - 1 - Math.round(((s0[0] - minX) / (maxX - minX)) * (W - 1))] = 'S';
console.log('\nTop view (S = station, _ <8m, . <20m, + <40m, # higher):');
console.log(grid.map((r) => r.join('')).join('\n'));
