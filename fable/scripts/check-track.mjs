// Проверка трассы без браузера: скорости, перегрузки, зазоры.
// Запуск: npm run check

import { Track } from '../src/track.js';
import { Ride, G } from '../src/physics.js';
import { initTerrain, groundHeight } from '../src/terrain.js';

const track = new Track(process.argv.find((a) => a === 'classic' || a === 'extreme'));
initTerrain(track);
const { n, ds } = track;
console.log(`длина ${track.length.toFixed(0)} м, точек ${n}, поездка ${track.duration.toFixed(1)} с`);

// перегрузки считаем в точке, где сидит пассажир (метр над рельсами)
const heart = track.pos.map((p, i) => p.clone().addScaledVector(track.up[i], 1));
const heartCurv = heart.map((p, i) => {
  const W = 5; // база 2.5 м в каждую сторону: тело — не точка, а шум выборки не раздувается
  const a = heart[(i + n - W) % n], b = heart[(i + W) % n];
  return a.clone().add(b).addScaledVector(p, -2).multiplyScalar(1 / (W * ds * W * ds));
});
const regionOf = (s) => Object.keys(track.regions).find((k) => track.inRegion(k, s)) || '';

// --- прогон с записью перегрузок ---
const ride = new Ride(track);
ride.start();
const dt = 1 / 120;
let maxV = 0, minFree = 1e9, minFreeAt = 0;
const gv = { max: -9, maxAt: 0, min: 9, minAt: 0 };
const gl = { max: 0, at: 0 };
const glong = { max: -9, min: 9 };
let prevV = 0;
const rows = [];
let nextRow = 0;
const per = {};
while (ride.state !== 'idle') {
  const s = ride.s;
  const i = Math.floor(s / ds) % n;
  const v = ride.v;
  const acc = (v - prevV) / dt;
  prevV = v;
  // ощущаемое ускорение = кинематическое + g вверх
  const k = heartCurv[i], t = track.tan[i], up = track.up[i], right = track.right[i];
  const fx = v * v * k.x + acc * t.x, fy = v * v * k.y + acc * t.y + G, fz = v * v * k.z + acc * t.z;
  const vert = (fx * up.x + fy * up.y + fz * up.z) / G;
  const lat = (fx * right.x + fy * right.y + fz * right.z) / G;
  const lon = (fx * t.x + fy * t.y + fz * t.z) / G;
  if (vert > gv.max) { gv.max = vert; gv.maxAt = ride.d; }
  if (vert < gv.min) { gv.min = vert; gv.minAt = ride.d; }
  if (Math.abs(lat) > gl.max) { gl.max = Math.abs(lat); gl.at = ride.d; }
  if (ride.d > 1 && ride.d < track.length - 1) { glong.max = Math.max(glong.max, lon); glong.min = Math.min(glong.min, lon); }
  maxV = Math.max(maxV, v);
  if (ride.zone === 'free' && v < minFree) { minFree = v; minFreeAt = ride.d; }
  const name = regionOf(s) || ride.zone;
  const r = (per[name] ||= { vmin: 99, vmax: 0, gmin: 9, gmax: -9, lat: 0, upMin: 1, at: [0, 0, 0] });
  if (vert < r.gmin) r.at[0] = Math.round(ride.d);
  if (vert > r.gmax) r.at[1] = Math.round(ride.d);
  if (Math.abs(lat) > r.lat) r.at[2] = Math.round(ride.d);
  r.vmin = Math.min(r.vmin, v); r.vmax = Math.max(r.vmax, v);
  r.gmin = Math.min(r.gmin, vert); r.gmax = Math.max(r.gmax, vert);
  r.lat = Math.max(r.lat, Math.abs(lat)); r.upMin = Math.min(r.upMin, up.y);
  if (ride.d >= nextRow) {
    const p = track.pos[i];
    rows.push(`  d=${String(Math.round(ride.d)).padStart(4)} (${p.x.toFixed(0).padStart(4)},${p.y.toFixed(1).padStart(5)},${p.z.toFixed(0).padStart(4)}) v=${v.toFixed(1).padStart(5)} g=${vert.toFixed(2).padStart(5)} lat=${lat.toFixed(2).padStart(5)} up.y=${up.y.toFixed(2).padStart(5)} ${name}`);
    nextRow += 25;
  }
  ride.update(dt);
}
if (process.argv.includes('-v')) console.log(rows.join('\n'));
console.log('участок      v мин..макс    g мин..макс   бок  up.y мин');
for (const [name, r] of Object.entries(per)) {
  console.log(`  ${name.padEnd(10)} ${r.vmin.toFixed(1).padStart(5)}..${r.vmax.toFixed(1).padStart(4)}  ${r.gmin.toFixed(2).padStart(6)}..${r.gmax.toFixed(2).padStart(5)}  ${r.lat.toFixed(2)}  ${r.upMin.toFixed(2)}  d: ${r.at.join(', ')}`);
}
console.log(`макс. скорость ${maxV.toFixed(1)} м/с (${(maxV * 3.6).toFixed(0)} км/ч)`);
console.log(`мин. скорость на свободном участке ${minFree.toFixed(1)} м/с (d=${minFreeAt.toFixed(0)})`);
console.log(`вертикальная перегрузка: ${gv.min.toFixed(2)} (d=${gv.minAt.toFixed(0)}) .. ${gv.max.toFixed(2)} (d=${gv.maxAt.toFixed(0)}) g`);
console.log(`боковая перегрузка: до ${gl.max.toFixed(2)} g (d=${gl.at.toFixed(0)})`);
console.log(`продольная: ${glong.min.toFixed(2)} .. ${glong.max.toFixed(2)} g`);

// --- зазоры между ветками трассы ---
let worst = { dist: 1e9 };
for (let i = 0; i < n; i += 2) {
  for (let j = i + 80; j < n; j += 2) {
    if (n - j + i < 80) continue;
    const dist = track.pos[i].distanceTo(track.pos[j]);
    if (dist < worst.dist) worst = { dist, i, j, p: track.pos[i] };
  }
}
console.log(`мин. расстояние между ветками: ${worst.dist.toFixed(1)} м у (${worst.p.x.toFixed(0)}, ${worst.p.y.toFixed(0)}, ${worst.p.z.toFixed(0)}) [${regionOf(worst.i * ds)}]`);

// --- зазор до земли ---
let ground = 1e9, gp = null;
let lo = 1e9, hi = -1e9;
for (let i = 0; i < n; i++) {
  const p = track.pos[i];
  const c = p.y - groundHeight(p.x, p.z);
  if (c < ground) { ground = c; gp = p; }
  lo = Math.min(lo, p.y); hi = Math.max(hi, p.y);
}
console.log(`мин. высота рельсов над землёй: ${ground.toFixed(1)} м у (${gp.x.toFixed(0)}, ${gp.z.toFixed(0)}); высоты трассы ${lo.toFixed(1)}..${hi.toFixed(1)} м`);
const xs = track.pos.map((p) => p.x), zs = track.pos.map((p) => p.z);
console.log(`габариты: x ${Math.min(...xs).toFixed(0)}..${Math.max(...xs).toFixed(0)}, z ${Math.min(...zs).toFixed(0)}..${Math.max(...zs).toFixed(0)}`);
