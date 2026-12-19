// Трасса: замкнутая кривая, равномерная выборка по длине и система координат
// (касательная / верх / право) в каждой точке.
//
// Свободные участки задаются редкими контрольными точками и сильно
// сглаживаются. Трюки (спуск, петли, иммельман, штопор, спираль, «кочки»)
// строятся точно — дугами заданного радиуса — и сглаживанием почти не трогаются.
//
// «Верх» вагонетки следует за ощущаемой силой (тяжесть + центростремительное
// ускорение): отсюда сами собой получаются наклон в виражах и переворот в
// петле и штопоре. Бочки и полубочки задаются явной закруткой.

import * as THREE from 'three';
import { Ride, G } from './physics.js';

export const GAUGE = 1.1; // расстояние между рельсами, м
export const LAYOUTS = { extreme: 'Экстрим', classic: 'Классика' };

const SMOOTH_STEP = 3; // шаг выборки для сглаживания, м
const SMOOTH_PASSES = 10;
const SAMPLE_STEP = 0.5; // шаг итоговой выборки, м
const ELEMENT_STEP = 2.5; // шаг точек внутри трюков, м
const FOLLOW_LAG = 2.5; // на какой длине «верх» догоняет ощущаемую силу, м
const HEART = 1.0; // высота оси вращения в бочке над рельсами, м
const TRAJ_STEP = 1 / 30; // шаг таблицы «время → путь», с
const UP = new THREE.Vector3(0, 1, 0);
const DEG = Math.PI / 180;

// ---------- построение трюков ----------

/**
 * Путь в вертикальной плоскости из прямых и дуг.
 * steps: { len } — прямая, { turn, R } — дуга (turn — изменение тангажа, рад;
 * R — радиус, число или функция доли пройденной дуги).
 * shift — суммарный боковой сдвиг вправо по ходу (разводит ветки петли).
 */
function verticalPath(x, y, z, hx, hz, steps, shift = 0) {
  const raw = [[0, 0, 0]];
  let px = 0;
  let py = 0;
  let pitch = 0;
  let len = 0;
  for (const st of steps) {
    if (st.len) {
      const n = Math.max(1, Math.round(st.len / ELEMENT_STEP));
      for (let k = 0; k < n; k++) {
        px += (Math.cos(pitch) * st.len) / n;
        py += (Math.sin(pitch) * st.len) / n;
        len += st.len / n;
        raw.push([px, py, len]);
      }
    } else {
      const sub = Math.ceil(Math.abs(st.turn) / 0.004);
      const dth = st.turn / sub;
      let acc = 0;
      for (let k = 0; k < sub; k++) {
        const R = typeof st.R === 'function' ? st.R((k + 0.5) / sub) : st.R;
        const ds = R * Math.abs(dth);
        pitch += dth / 2;
        px += Math.cos(pitch) * ds;
        py += Math.sin(pitch) * ds;
        pitch += dth / 2;
        len += ds;
        acc += ds;
        if (acc >= ELEMENT_STEP) {
          raw.push([px, py, len]);
          acc = 0;
        }
      }
      if (acc > 0.8) raw.push([px, py, len]);
      else raw[raw.length - 1] = [px, py, len];
    }
  }
  const lx = -hz;
  const lz = hx;
  return raw.map(([a, b, l]) => {
    const q = l / len;
    const f = shift * q * q * (3 - 2 * q); // сдвиг без излома на входе и выходе
    return new THREE.Vector3(x + hx * a + lx * f, y + b, z + hz * a + lz * f);
  });
}

/** Штопор: один оборот спирали вокруг прямой оси, с плавным входом и выходом. */
function corkscrew(x, y, z, hx, hz, length, r) {
  const n = Math.round(length / ELEMENT_STEP);
  const lx = -hz;
  const lz = hx;
  const out = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const e = Math.sin(Math.PI * u) ** 2;
    const a = Math.PI * 2 * u;
    const lat = e * r * Math.sin(a);
    out.push(
      new THREE.Vector3(
        x + hx * length * u + lx * lat,
        y - e * r * Math.cos(a),
        z + hz * length * u + lz * lat,
      ),
    );
  }
  return out;
}

/** Нисходящая спираль вокруг вертикальной оси: угол от a0 до a1, высота от y0 до y1. */
function helix(cx, cz, r, a0, a1, y0, y1) {
  const n = Math.round((Math.abs(a1 - a0) * r) / ELEMENT_STEP);
  const out = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const a = a0 + (a1 - a0) * u;
    const e = u * u * (3 - 2 * u); // без излома уклона на входе и выходе
    out.push(new THREE.Vector3(cx + Math.cos(a) * r, y0 + (y1 - y0) * e, cz + Math.sin(a) * r));
  }
  return out;
}

const loopRadius = (top, bottom, power) => (f) =>
  top + (bottom - top) * ((1 + Math.cos(Math.PI * 2 * f)) / 2) ** power;

// ---------- схемы трасс ----------

/** «Экстрим»: запуск с места, пауза на гребне, две петли, иммельман, спираль. */
function layoutExtreme(P, E) {
  // станция и прямая запуска
  P(-30, 4, 0);
  P(0, 4, 0, 'stop');
  P(30, 4, 0);
  P(66, 4, 0, 'launchOut');
  // широкая восходящая дуга к гребню — скорости запуска хватает ровно доверху
  P(88, 5.5, -7);
  P(101, 11, -25);
  P(105, 22, -50);
  P(102, 35, -78);
  P(93, 44.5, -103);
  P(80, 48.2, -124);
  P(65, 48.8, -139, 'holdIn'); // здесь поезд замирает над обрывом
  P(53, 48.2, -147.5, 'holdOut');

  // спуск 75° с невесомостью на гребне
  let e = E(
    verticalPath(44, 47.4, -150, -1, 0, [
      { turn: -75 * DEG, R: (f) => 6.5 + 31 * f * f },
      { len: 2.5 },
      { turn: 75 * DEG, R: 32 },
    ]),
    'drop',
  );
  // две мёртвые петли подряд
  e = E(verticalPath(e.x, e.y, e.z, -1, 0, [{ turn: 360 * DEG, R: loopRadius(8, 32, 2.2) }], -6).slice(1), 'loop');
  e = E(verticalPath(e.x - 7, e.y, e.z, -1, 0, [{ turn: 360 * DEG, R: loopRadius(7.5, 30, 2) }], -6), 'loop2');

  // тесный вираж с набором высоты и нырок в тоннель
  const row = e.z + 34;
  P(e.x - 9, e.y, e.z);
  P(e.x - 21, e.y + 0.6, e.z + 0.4);
  P(e.x - 38, 10.5, e.z + 6);
  P(e.x - 49, 18.5, e.z + 20);
  P(e.x - 40, 16.5, e.z + 34);
  P(e.x - 23, 8.5, row - 0.4);
  P(e.x - 6, 5.2, row, 'tunnelIn');
  P(e.x + 16, 4.8, row + 2.6); // изгиб в темноте
  P(e.x + 38, 5.2, row, 'tunnelOut');
  P(e.x + 44, 5.2, row);

  // иммельман: полупетля вверх и полубочка — разворот через переворот
  const top = E(
    verticalPath(e.x + 50, 5.2, row, 1, 0, [{ turn: 180 * DEG, R: (f) => 7 + 17 * (1 - f) ** 2 }]),
    'imm',
  );
  e = E(verticalPath(top.x, top.y, top.z, -1, 0, [{ len: 24 }]).slice(1), 'iroll');

  // пике с двумя виражами и бреющий проход над лугом
  P(e.x - 11, e.y - 0.6, row + 0.6);
  P(e.x - 24, e.y - 9, row + 9);
  P(e.x - 35, 12, row + 25);
  P(e.x - 44, 7, -67);
  P(e.x - 54, 5.2, -64, 'meadowIn');
  P(e.x - 72, 4.6, -64);
  P(e.x - 90, 5.2, -64, 'meadowOut');
  // тесный разворот с набором высоты
  const lx = e.x - 90;
  P(lx - 14, 8.5, -62);
  P(lx - 27, 14.5, -54);
  P(lx - 32, 20, -42);
  P(lx - 25, 22, -31);
  // ускоритель
  P(lx - 11, 21.6, -28, 'boostIn');
  P(lx + 14, 21.5, -28, 'boostOut', 'rollIn');
  // горка невесомости с быстрой бочкой
  P(lx + 36, 25, -28);
  P(lx + 58, 21.5, -28, 'rollOut');
  P(lx + 70, 21.8, -28);
  // штопор над рекой
  e = E(corkscrew(lx + 78, 21.8, -28, 1, 0, 72, 4.2), 'cork');
  // разворот восточнее станции
  P(e.x + 12, 22, -28);
  P(e.x + 30, 23.5, -24.5);
  P(e.x + 46, 24.5, -12);
  P(e.x + 51, 24.5, 4);
  P(e.x + 43, 21.5, 18);
  // нырок в каньон
  P(e.x + 27, 13, 24);
  P(e.x + 9, 6.5, 24, 'canyonIn');
  P(e.x - 13, 5.9, 24, 'canyonOut');
  // резкое притормаживание перед «кочками»
  P(e.x - 22, 7.4, 24, 'trimIn');
  P(e.x - 37, 12.6, 24);
  P(e.x - 51, 14.5, 24, 'trimOut');
  // три резкие «кочки» с невесомостью
  const hop = [
    { turn: 22 * DEG, R: 18 },
    { turn: -44 * DEG, R: 11 },
    { turn: 22 * DEG, R: 18 },
  ];
  e = E(verticalPath(e.x - 56, 14.5, 24, -1, 0, [...hop, ...hop, ...hop]), 'hops');
  // полтора витка нисходящей спирали вокруг скалы — и на тормоза
  const cx = e.x - 5;
  const spiral = { x: cx, z: 12, r: 12, y0: e.y - 0.2, y1: 6.4 };
  e = E(helix(cx, 12, 12, Math.PI / 2, Math.PI / 2 + Math.PI * 3, spiral.y0, spiral.y1), 'helix');
  P(e.x + 8, 6.3, 0);
  P(e.x + 21, 5.2, 0);
  P(e.x + 36, 4.4, 0, 'brake');

  return {
    zones: { launch: { target: 32.5, rate: 11 }, hold: { time: 2.4 }, boost: { target: 27, rate: 13 }, trim: { target: 14.5, rate: 11 } },
    features: { helix: spiral },
  };
}

/** «Классика»: цепной подъём, плавные виражи, по одному разу каждый трюк. */
function layoutClassic(P, E) {
  P(-30, 4, 0);
  P(0, 4, 0, 'stop');
  P(30, 4, 0);
  P(58, 4.3, -8);
  P(80, 5, -22);
  P(90, 6.5, -44, 'liftIn');
  P(90, 26, -96);
  P(90, 45.5, -148);
  P(89, 48, -166);
  P(81, 48.6, -179, 'liftOut');
  P(70, 47.8, -184);
  let e = E(
    verticalPath(62, 47, -184, -1, 0, [
      { turn: -70 * DEG, R: (f) => 8 + 38 * f * f },
      { len: 1 },
      { turn: 70 * DEG, R: 36 },
    ]),
    'drop',
  );
  e = E(verticalPath(e.x, e.y, e.z, -1, 0, [{ turn: 360 * DEG, R: loopRadius(9, 40, 2.5) }], -6).slice(1), 'loop');
  P(e.x - 13, e.y, e.z);
  P(e.x - 28, e.y + 0.4, e.z + 0.3);
  P(e.x - 50, 10, e.z + 6);
  P(e.x - 66, 19, e.z + 24);
  P(e.x - 71, 23, e.z + 45);
  P(e.x - 61, 19, e.z + 65);
  P(e.x - 36, 9.5, -108);
  P(e.x - 8, 5.2, -108, 'tunnelIn');
  P(-22, 4.8, -108);
  P(12, 5.2, -108, 'tunnelOut');
  P(38, 6.2, -107.5);
  P(56, 9, -105);
  P(71, 15, -94);
  P(75, 20, -78);
  P(65, 22, -64);
  P(53, 20.6, -60);
  e = E(corkscrew(42, 20.5, -60, -1, 0, 58, 4.5), 'cork');
  P(-31, 20.3, -60.2);
  P(-50, 10.5, -62.5);
  P(-68, 5.4, -64, 'meadowIn');
  P(-88, 4.7, -64);
  P(-108, 5.2, -64, 'meadowOut');
  P(-124, 9, -62);
  P(-140, 16, -53);
  P(-146, 21, -40);
  P(-136, 22.5, -29);
  P(-114, 21.5, -28, 'boostIn');
  P(-78, 21.5, -28, 'boostOut', 'rollIn');
  P(-52, 26.5, -28);
  P(-26, 21.5, -28, 'rollOut');
  P(-2, 22.5, -28.5);
  P(24, 24, -28);
  P(47, 25, -19);
  P(58, 25, -1);
  P(54, 24, 17);
  P(40, 20, 28);
  P(22, 11.5, 32);
  P(2, 6.2, 32, 'canyonIn');
  P(-26, 5.8, 32, 'canyonOut');
  P(-44, 10.5, 32, 'trimIn');
  P(-58, 14, 32);
  P(-70, 15, 32, 'trimOut');
  const hop = [
    { turn: 19 * DEG, R: 30 },
    { turn: -38 * DEG, R: 17 },
    { turn: 19 * DEG, R: 30 },
  ];
  e = E(verticalPath(-76, 15, 32, -1, 0, [...hop, ...hop, ...hop]), 'hops');
  P(e.x - 9, e.y, 31.4);
  P(e.x - 19, e.y - 0.3, 24);
  P(e.x - 22, e.y - 1, 12);
  P(e.x - 14, e.y - 2.2, 2);
  P(e.x + 2, e.y - 4, 0);
  P(e.x + 26, 6.5, 0);
  P(e.x + 48, 4.3, 0, 'brake');

  return {
    zones: { dispatch: { target: 6, rate: 2 }, lift: { target: 7, rate: 3 }, boost: { target: 25, rate: 9 }, trim: { target: 14.5, rate: 9 } },
    features: {},
  };
}

function buildLayout(name) {
  const pts = [];
  const marks = {};
  /** Свободная контрольная точка (с необязательными метками). */
  const P = (x, y, z, ...names) => {
    pts.push({ p: new THREE.Vector3(x, y, z), exact: false });
    for (const n of names) marks[n] = pts.length - 1;
  };
  /** Точный элемент (трюк): метки nameIn / nameOut ставятся на его концах. */
  const E = (list, name) => {
    marks[name + 'In'] = pts.length;
    for (const p of list) pts.push({ p, exact: true });
    marks[name + 'Out'] = pts.length - 1;
    return list[list.length - 1];
  };
  const info = (name === 'classic' ? layoutClassic : layoutExtreme)(P, E);
  return { pts, marks, ...info };
}

// ---------- трасса ----------

export class Track {
  constructor(layoutName = 'extreme') {
    this.layoutName = LAYOUTS[layoutName] ? layoutName : 'extreme';
    const { pts: layout, marks, zones: Z, features } = buildLayout(this.layoutName);
    this.features = features;
    const count = layout.length;

    // 1) черновой сплайн через все точки
    const raw = new THREE.CatmullRomCurve3(
      layout.map((q) => q.p),
      true,
      'centripetal',
    );
    raw.arcLengthDivisions = count * 40;

    // 2) сглаживание свободных участков: у сплайна пики кривизны в контрольных
    //    точках, а это рывки перегрузок. Трюки сглаживаются едва заметно,
    //    с плавным переходом на стыках.
    const m = Math.round(raw.getLength() / SMOOTH_STEP);
    let pts = raw.getSpacedPoints(m).slice(0, m);
    let weight = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      const t = raw.getUtoTmapping(i / m) * count;
      const seg = Math.min(count - 1, Math.floor(t));
      weight[i] = layout[seg].exact && layout[(seg + 1) % count].exact ? 0.08 : 1;
    }
    for (let pass = 0; pass < 6; pass++) {
      const w = new Float32Array(m);
      for (let i = 0; i < m; i++) {
        w[i] = Math.min(weight[i], (weight[(i + m - 1) % m] + weight[i] + weight[(i + 1) % m]) / 3);
      }
      weight = w;
    }
    for (let pass = 0; pass < SMOOTH_PASSES; pass++) {
      pts = pts.map((p, i) => {
        const avg = pts[(i + m - 1) % m].clone().add(pts[(i + 1) % m]).multiplyScalar(0.5);
        return p.clone().lerp(avg, 0.5 * weight[i]);
      });
    }

    // 3) итоговая кривая и равномерная выборка
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
    this.curve.arcLengthDivisions = m * 8;
    this.length = this.curve.getLength();
    this.n = Math.round(this.length / SAMPLE_STEP);
    this.ds = this.length / this.n;
    this.pos = [];
    this.tan = [];
    for (let i = 0; i < this.n; i++) {
      const u = i / this.n;
      this.pos.push(this.curve.getPointAt(u));
      this.tan.push(this.curve.getTangentAt(u).normalize());
    }
    this._computeCurvature();

    // 4) метки → позиции вдоль трассы
    const M = (this.marks = {});
    for (const name of Object.keys(marks)) {
      const c = layout[marks[name]].p;
      let best = 0;
      let bd = Infinity;
      for (let i = 0; i < this.n; i++) {
        const d = this.pos[i].distanceToSquared(c);
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      M[name] = best * this.ds;
    }
    this.sStop = M.stop;
    const rel = (s) => (s - this.sStop + this.length) % this.length;

    /** Участки трассы по именам: [начало, конец] в координате s. */
    this.regions = {};
    for (const name of Object.keys(M)) {
      if (name.endsWith('In') && M[name.slice(0, -2) + 'Out'] !== undefined) {
        const key = name.slice(0, -2);
        this.regions[key] = [M[name], M[key + 'Out']];
      }
    }
    if (this.regions.roll) this.regions.roll[0] += 4;
    this.regions.brake = [M.brake, this.length];
    if (M.launchOut !== undefined) this.regions.launch = [this.sStop, M.launchOut];

    const R = this.regions;
    this.zones = [];
    if (R.lift) {
      this.zones.push({ type: 'dispatch', d0: 0, d1: rel(R.lift[0]), ...Z.dispatch });
      this.zones.push({ type: 'lift', d0: rel(R.lift[0]), d1: rel(R.lift[1]), ...Z.lift });
    }
    if (R.launch) this.zones.push({ type: 'launch', d0: 0, d1: rel(R.launch[1]), ...Z.launch });
    if (R.hold) this.zones.push({ type: 'hold', d0: rel(R.hold[0]), d1: rel(R.hold[1]), ...Z.hold });
    if (R.boost) this.zones.push({ type: 'boost', d0: rel(R.boost[0]), d1: rel(R.boost[1]), ...Z.boost });
    if (R.trim) this.zones.push({ type: 'trim', d0: rel(R.trim[0]), d1: rel(R.trim[1]), ...Z.trim });
    this.zones.push({ type: 'brake', d0: rel(M.brake), d1: this.length + 1 });

    // бочка в невесомости — закрутка поверх обычной ориентации;
    // полубочка иммельмана — ориентация задаётся целиком
    this.twists = R.roll ? [{ s0: R.roll[0], s1: R.roll[1], turns: 1 }] : [];
    this.overrides = R.iroll ? [{ s0: R.iroll[0], s1: R.iroll[1], turns: 0.5 }] : [];

    this.speed = this._simulateSpeeds();
    this._computeFrames();
  }

  _computeCurvature() {
    const n = this.n;
    this.curv = [];
    for (let i = 0; i < n; i++) {
      const a = this.tan[(i + n - 1) % n];
      const b = this.tan[(i + 1) % n];
      this.curv.push(b.clone().sub(a).multiplyScalar(1 / (2 * this.ds)));
    }
  }

  zoneAt(d) {
    for (const z of this.zones) if (d >= z.d0 && d < z.d1) return z;
    return null;
  }

  inRegion(name, s) {
    const r = this.regions[name];
    return !!r && s >= r[0] && s <= r[1];
  }

  /** Прогон физики «всухую»: скорость в каждой точке и таблица «время → путь». */
  _simulateSpeeds() {
    const speed = new Float32Array(this.n).fill(-1);
    const traj = [];
    const ride = new Ride(this);
    ride.start();
    const dt = 1 / 120;
    let t = 0;
    for (let k = 0; k < 600000 && ride.state !== 'idle'; k++) {
      if (k % 4 === 0) traj.push(ride.d);
      speed[Math.floor(ride.s / this.ds) % this.n] = ride.v;
      ride.update(dt);
      t += dt;
    }
    traj.push(this.length);
    this.duration = t;
    this.traj = traj;
    let last = 0;
    for (let k = 0; k < this.n * 2; k++) {
      const i = k % this.n;
      if (speed[i] < 0) speed[i] = last;
      else last = speed[i];
    }
    return speed;
  }

  /** Путь, пройденный за время t с момента старта (по эталонному прогону). */
  dAtTime(t) {
    const f = Math.min(Math.max(t, 0) / TRAJ_STEP, this.traj.length - 1);
    const i = Math.floor(f);
    const j = Math.min(i + 1, this.traj.length - 1);
    return this.traj[i] + (this.traj[j] - this.traj[i]) * (f - i);
  }

  _computeFrames() {
    const n = this.n;
    const ds = this.ds;
    const smoother = (x) => x * x * x * (x * (x * 6 - 15) + 10);

    // ощущаемое ускорение: куда «прижимает» пассажира
    const felt = [];
    for (let i = 0; i < n; i++) {
      const v2 = this.speed[i] * this.speed[i];
      felt.push(this.curv[i].clone().multiplyScalar(0.92 * v2).addScaledVector(UP, G));
    }

    // «верх» переносится вдоль трассы без закрутки и подтягивается к
    // ощущаемой силе. Слабую силу «в пол» (невесомость на горке) игнорируем —
    // иначе вагонетка перевернулась бы на каждой кочке; сильную — нет, иначе
    // после сбоя она осталась бы перевёрнутой навсегда.
    const np = new THREE.Vector3();
    const pass = (dir, fixed) => {
      const out = new Array(n);
      const u = UP.clone();
      let i = Math.round(this.sStop / ds) % n;
      for (let k = 0; k < 2 * n; k++) {
        i = (i + dir + n) % n;
        const t = this.tan[i];
        if (fixed && fixed.has(i)) {
          u.copy(fixed.get(i).rolled);
          out[i] = u.clone();
          continue;
        }
        u.addScaledVector(t, -u.dot(t)).normalize();
        np.copy(felt[i]).addScaledVector(t, -felt[i].dot(t));
        if (np.dot(u) > 0 || np.lengthSq() > 0.8 * G * (0.8 * G)) {
          u.addScaledVector(np, ds / (FOLLOW_LAG * G));
          if (u.lengthSq() < 1e-4) u.crossVectors(t, np); // точно навстречу — уходим вбок
          u.addScaledVector(t, -u.dot(t)).normalize();
        }
        out[i] = u.clone();
      }
      return out;
    };

    // участки с заданной ориентацией: от того, что было на входе, плавный
    // поворот вокруг оси движения на нужную долю оборота
    let fixed = null;
    if (this.overrides.length) {
      const first = pass(1, null);
      fixed = new Map();
      for (const o of this.overrides) {
        const i0 = Math.ceil(o.s0 / ds);
        const i1 = Math.floor(o.s1 / ds);
        const u = first[i0].clone();
        const side = new THREE.Vector3();
        for (let i = i0; i <= i1; i++) {
          const t = this.tan[i];
          u.addScaledVector(t, -u.dot(t)).normalize();
          const a = Math.PI * 2 * o.turns * smoother((i - i0) / (i1 - i0));
          side.crossVectors(t, u);
          fixed.set(i, {
            // ось вращения плавно опускается от груди пассажира к рельсам:
            // иначе после полуоборота путь оказался бы сдвинут на два метра
            lift: HEART * (1 - smoother((i - i0) / (i1 - i0))),
            base: u.clone(),
            rolled: u.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a)),
          });
        }
      }
    }

    const fwd = pass(1, fixed);
    const bwd = pass(-1, fixed);
    let up = fwd.map((f, i) => {
      const s = f.clone().add(bwd[i]);
      return s.lengthSq() < 0.25 ? f.clone() : s.normalize();
    });
    for (let p = 0; p < 2; p++) {
      up = up.map((_, i) => {
        const s = new THREE.Vector3();
        for (let k = -3; k <= 3; k++) s.add(up[(i + k + n) % n]);
        const t = this.tan[i];
        return s.addScaledVector(t, -s.dot(t)).normalize();
      });
    }

    // вращение идёт вокруг оси на уровне груди пассажира, а не вокруг рельсов
    if (fixed) {
      for (const [i, f] of fixed) {
        this.pos[i].addScaledVector(f.base, f.lift).addScaledVector(f.rolled, -f.lift);
        up[i] = f.rolled.clone();
      }
    }
    const side = new THREE.Vector3();
    for (const tw of this.twists) {
      const i0 = Math.ceil(tw.s0 / ds);
      const i1 = Math.floor(tw.s1 / ds);
      for (let i = i0; i <= i1; i++) {
        const a = Math.PI * 2 * tw.turns * smoother((i - i0) / (i1 - i0));
        const base = up[i];
        side.crossVectors(this.tan[i], base);
        const rolled = base.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a));
        this.pos[i].addScaledVector(base, HEART).addScaledVector(rolled, -HEART);
        up[i] = rolled;
      }
    }

    // касательные по итоговым позициям и ортонормированный базис
    const tan = [];
    for (let i = 0; i < n; i++) {
      tan.push(this.pos[(i + 1) % n].clone().sub(this.pos[(i + n - 1) % n]).normalize());
    }
    this.tan = tan;
    this._computeCurvature();
    this.up = [];
    this.right = [];
    for (let i = 0; i < n; i++) {
      const t = tan[i];
      const u = up[i].addScaledVector(t, -up[i].dot(t)).normalize();
      this.up.push(u);
      this.right.push(new THREE.Vector3().crossVectors(t, u).normalize());
    }
  }

  _index(s) {
    const L = this.length;
    const f = (((s % L) + L) % L) / this.ds;
    const i0 = Math.floor(f);
    return { i: i0 % this.n, j: (i0 + 1) % this.n, a: f - i0 };
  }

  /** Уклон (вертикальная составляющая касательной). */
  slopeAt(s) {
    const { i, j, a } = this._index(s);
    return this.tan[i].y * (1 - a) + this.tan[j].y * a;
  }

  /** Заполняет out = { pos, tan, up, right } для позиции s. */
  frameAt(s, out) {
    const { i, j, a } = this._index(s);
    out.pos.lerpVectors(this.pos[i], this.pos[j], a);
    out.tan.lerpVectors(this.tan[i], this.tan[j], a).normalize();
    out.up.lerpVectors(this.up[i], this.up[j], a);
    out.right.crossVectors(out.tan, out.up).normalize();
    out.up.crossVectors(out.right, out.tan);
    return out;
  }
}

export function makeFrame() {
  return {
    pos: new THREE.Vector3(),
    tan: new THREE.Vector3(),
    up: new THREE.Vector3(),
    right: new THREE.Vector3(),
  };
}
