// Ландшафт. Высоты считаются один раз на сетке; землю под трассой сетка
// «подрезает», чтобы рельсы нигде не уходили в грунт. Вдоль реки
// поверх грубой сетки лежат подробные участки — берег получается гладким.
// Стоячей воды нет: вся долина лежит выше уровня воды, кроме русла реки.
// Все модули спрашивают высоту через groundHeight(): она совпадает с видимой
// поверхностью.

export const WORLD_CX = -28; // центр долины, где стоит аттракцион
export const WORLD_CZ = -70;
export const WATER_Y = -0.9;
export const TERRAIN_SIZE = 1100;
export const TERRAIN_SEG = 176;
const CELL = TERRAIN_SIZE / TERRAIN_SEG;
const FINE = 4; // во сколько раз подробные участки мельче грубой сетки

const RIVER_START = -70; // здесь река выходит на поверхность

const TRACK_CLEARANCE = 2.6; // рельсы минимум на столько выше грунта
const CARVE_FLAT = 11.5; // ширина полки под трассой, м
const CARVE_REACH = 19;

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Осевая линия реки: z как функция x. Течёт на восток и уходит ущельем сквозь горы. */
export function riverZ(x) {
  return -46 + 9 * Math.sin(x * 0.045);
}

/** Рельеф без учёта трассы. */
export function baseHeight(x, z) {
  let h =
    1.6 * Math.sin(x * 0.031 + 0.5) * Math.cos(z * 0.027 - 1) +
    0.9 * Math.sin(x * 0.07 + z * 0.05 + 2) +
    0.4 * Math.sin(x * 0.17 - z * 0.13);
  // вся долина выше уровня воды: ни озёр, ни случайных прудов
  h = 1.5 + h * 0.75;

  const d = Math.hypot(x - WORLD_CX, z - WORLD_CZ);
  const m = smoothstep(215, 460, d);
  if (m > 0) {
    h +=
      m *
      (45 +
        18 * Math.sin(x * 0.011 + 1.3) * Math.cos(z * 0.013) +
        8 * Math.sin(x * 0.037 + z * 0.029));
  }

  // река: начинается ручьём, набирает глубину и уходит ущельем сквозь горы
  if (x > RIVER_START) {
    const width = 1 + 0.25 * Math.sin(x * 0.11);
    const dz = Math.abs(z - riverZ(x)) / width;
    if (dz < 13) {
      const source = smoothstep(RIVER_START, RIVER_START + 45, x); // у истока русло мелкое
      const bed = h + (-2.7 - h) * source + Math.max(0, h - 4) * 0.25; // в горах дно поднимается
      h = Math.min(h, bed + (h - bed) * smoothstep(3.5, 13, dz));
    }
  }
  return h;
}

let grid = null;
let patches = [];
let trackHash = null;

/** Насколько высоким может быть грунт в точке, чтобы не задеть трассу. */
function carveLimit(x, z) {
  let limit = Infinity;
  const cx = Math.floor(x / 10);
  const cz = Math.floor(z / 10);
  for (let ix = cx - 2; ix <= cx + 2; ix++) {
    for (let iz = cz - 2; iz <= cz + 2; iz++) {
      const list = trackHash.get(ix + ':' + iz);
      if (!list) continue;
      for (const p of list) {
        const d = Math.hypot(p.x - x, p.z - z);
        if (d > CARVE_REACH) continue;
        const allowed = p.y - TRACK_CLEARANCE + Math.max(0, d - CARVE_FLAT) * 0.9;
        if (allowed < limit) limit = allowed;
      }
    }
  }
  return limit;
}

function coarseHeight(x, z) {
  const { N, x0, z0, h } = grid;
  const fx = (x - x0) / CELL;
  const fz = (z - z0) / CELL;
  const ix = Math.min(N - 2, Math.max(0, Math.floor(fx)));
  const iz = Math.min(N - 2, Math.max(0, Math.floor(fz)));
  const u = fx - ix;
  const v = fz - iz;
  const a = h[iz * N + ix];
  const b = h[(iz + 1) * N + ix];
  const c = h[(iz + 1) * N + ix + 1];
  const d = h[iz * N + ix + 1];
  // разбиение клетки такое же, как у меша: треугольники (a, b, d) и (b, c, d)
  return u + v <= 1 ? a + u * (d - a) + v * (b - a) : c + (1 - u) * (b - c) + (1 - v) * (d - c);
}

/** Подробный участок: прямоугольник из клеток грубой сетки, разбитых в FINE раз мельче. */
function addPatch(ix0, ix1, iz0, iz1) {
  const { N, x0, z0 } = grid;
  ix0 = Math.max(1, ix0);
  iz0 = Math.max(1, iz0);
  ix1 = Math.min(N - 2, ix1);
  iz1 = Math.min(N - 2, iz1);
  if (ix1 <= ix0 || iz1 <= iz0) return;
  const nx = (ix1 - ix0) * FINE + 1;
  const nz = (iz1 - iz0) * FINE + 1;
  const cell = CELL / FINE;
  const px0 = x0 + ix0 * CELL;
  const pz0 = z0 + iz0 * CELL;
  const h = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = px0 + i * cell;
      const z = pz0 + j * cell;
      const coarse = coarseHeight(x, z);
      // у края участок совпадает с грубой сеткой (без щелей), к середине — своя форма
      const edge = Math.min(i, nx - 1 - i, j, nz - 1 - j) / (FINE * 2);
      const w = smoothstep(0, 1, edge);
      const fine = Math.min(baseHeight(x, z), carveLimit(x, z));
      h[j * nx + i] = coarse + (fine - coarse) * w;
    }
  }
  patches.push({ ix0, ix1, iz0, iz1, nx, nz, cell, x0: px0, z0: pz0, x1: px0 + (nx - 1) * cell, z1: pz0 + (nz - 1) * cell, h });
}

/** Строит сетку высот, подрезает грунт под трассой и добавляет подробные участки у воды. */
export function initTerrain(track) {
  patches = [];
  trackHash = new Map();
  if (track) {
    for (let i = 0; i < track.n; i += 2) {
      const p = track.pos[i];
      const key = Math.floor(p.x / 10) + ':' + Math.floor(p.z / 10);
      if (!trackHash.has(key)) trackHash.set(key, []);
      trackHash.get(key).push(p);
    }
  }
  const N = TERRAIN_SEG + 1;
  const x0 = WORLD_CX - TERRAIN_SIZE / 2;
  const z0 = WORLD_CZ - TERRAIN_SIZE / 2;
  const h = new Float32Array(N * N);
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const x = x0 + ix * CELL;
      const z = z0 + iz * CELL;
      h[iz * N + ix] = Math.min(baseHeight(x, z), carveLimit(x, z));
    }
  }
  grid = { N, cell: CELL, x0, z0, h };

  // подробные участки вдоль реки там, где она видна с трассы; участки не перекрываются
  const col = (x) => Math.round((x - x0) / CELL);
  const rowOf = (z) => Math.round((z - z0) / CELL);
  for (let ix = col(RIVER_START - 6); ix < col(125); ix += 7) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k <= 7; k++) {
      const z = riverZ(x0 + (ix + k) * CELL);
      lo = Math.min(lo, z);
      hi = Math.max(hi, z);
    }
    addPatch(ix, ix + 7, rowOf(lo - 15), rowOf(hi + 15));
  }
  return grid;
}

export function terrainGrid() {
  return grid;
}

export function terrainPatches() {
  return patches;
}

/** Клетка грубой сетки закрыта подробным участком? */
export function cellInPatch(ix, iz) {
  for (const p of patches) if (ix >= p.ix0 && ix < p.ix1 && iz >= p.iz0 && iz < p.iz1) return true;
  return false;
}

/** Высота видимой поверхности земли. */
export function groundHeight(x, z) {
  if (!grid) return baseHeight(x, z);
  for (const p of patches) {
    if (x < p.x0 || x > p.x1 || z < p.z0 || z > p.z1) continue;
    const fx = (x - p.x0) / p.cell;
    const fz = (z - p.z0) / p.cell;
    const ix = Math.min(p.nx - 2, Math.floor(fx));
    const iz = Math.min(p.nz - 2, Math.floor(fz));
    const u = fx - ix;
    const v = fz - iz;
    const a = p.h[iz * p.nx + ix];
    const b = p.h[(iz + 1) * p.nx + ix];
    const c = p.h[(iz + 1) * p.nx + ix + 1];
    const d = p.h[iz * p.nx + ix + 1];
    return u + v <= 1 ? a + u * (d - a) + v * (b - a) : c + (1 - u) * (b - c) + (1 - v) * (d - c);
  }
  const { N, x0, z0 } = grid;
  if (x < x0 || z < z0 || x > x0 + (N - 1) * CELL || z > z0 + (N - 1) * CELL) return baseHeight(x, z);
  return coarseHeight(x, z);
}
