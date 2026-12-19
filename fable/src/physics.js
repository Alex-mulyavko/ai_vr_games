// Движение вагонетки вдоль трассы: одна координата (пройденный путь) и скорость.
// Трасса делится на зоны: выезд со станции и цепной подъём (или запуск с
// места), пауза на гребне, ускоритель, притормаживание, финальные тормоза;
// всё остальное — свободный накат.

export const G = 9.81;

const FRICTION = 0.008; // трение качения
const DRAG = 0.00025; // сопротивление воздуха, 1/м
const CRAWL_SPEED = 3.5; // подъезд к станции, м/с
const BRAKE_DECEL = 8; // финальные тормоза, м/с²
const MIN_FREE_SPEED = 2; // страховка: вагонетка никогда не застревает

export class Ride {
  constructor(track) {
    this.track = track;
    this.state = 'idle'; // 'idle' | 'running'
    this.zone = 'station'; // 'station' | 'dispatch' | 'lift' | 'launch' | 'hold' | 'free' | 'boost' | 'trim' | 'brake'
    this.t = 0; // время с момента старта, с
    this.holdTime = 0;
    this.released = false;
    this.d = 0; // путь от точки остановки на станции
    this.v = 0;
    this.braking = false;
    this.boosting = false;
    this.onFinish = null;
  }

  /** Позиция вдоль трассы (0..length). */
  get s() {
    return (this.track.sStop + this.d) % this.track.length;
  }

  start() {
    if (this.state !== 'idle') return false;
    this.state = 'running';
    this.d = 0;
    this.v = 0;
    this.t = 0;
    this.holdTime = 0;
    this.released = false;
    return true;
  }

  update(dt) {
    this.braking = false;
    this.boosting = false;
    if (this.state === 'idle') {
      this.zone = 'station';
      return;
    }
    this.t += dt;
    const tr = this.track;
    const remaining = tr.length - this.d;
    const slope = tr.slopeAt(this.s);
    const v0 = this.v;
    let v = v0 + (-G * slope - FRICTION * G - DRAG * v0 * v0) * dt;

    const zone = tr.zoneAt(this.d);
    this.zone = zone ? zone.type : 'free';
    switch (this.zone) {
      case 'dispatch':
      case 'lift':
        v = Math.max(v, Math.min(zone.target, v0 + zone.rate * dt));
        break;
      case 'hold':
        // поезд замирает на гребне, несколько секунд висит над обрывом и срывается
        if (!this.released) {
          v = Math.max(0.7, v0 - 9 * dt);
          this.braking = v0 > 2;
          if (v <= 0.75) {
            this.holdTime += dt;
            if (this.holdTime > zone.time) this.released = true;
          }
        }
        break;
      case 'launch':
      case 'boost':
        v = Math.max(v, Math.min(zone.target, v0 + zone.rate * dt));
        this.boosting = v0 < zone.target - 0.3;
        break;
      case 'trim':
        if (v0 > zone.target) {
          v = Math.max(zone.target, v0 - zone.rate * dt);
          this.braking = v0 > zone.target + 0.5;
        }
        break;
      case 'brake':
        if (v0 > CRAWL_SPEED) {
          v = Math.max(CRAWL_SPEED, v0 - BRAKE_DECEL * dt);
          this.braking = v0 > CRAWL_SPEED + 0.5;
        } else {
          v = Math.min(CRAWL_SPEED, v0 + 2 * dt);
        }
        // плавная остановка точно в точке посадки
        if (remaining < 8) v = Math.min(v, Math.sqrt(2 * 1.2 * Math.max(remaining, 0)) + 0.05);
        break;
      default:
        v = Math.max(v, MIN_FREE_SPEED);
    }

    this.d += v * dt;
    this.v = v;

    if (this.d >= tr.length - 0.02) {
      this.state = 'idle';
      this.zone = 'station';
      this.d = 0;
      this.v = 0;
      this.t = 0;
      if (this.onFinish) this.onFinish();
    }
  }
}
