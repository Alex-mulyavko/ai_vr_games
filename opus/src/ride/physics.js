import { Track } from '../track/track.js';

export const G = 9.81;
const AIR_DRAG = 0.00028; // per metre  (decel = k * v²)
const ROLLING = 0.12;     // m/s²
const MIN_SPEED = 1.2;    // anti-rollback: the train never stalls on the track

/**
 * 1D ride physics along the track: s = distance along the heartline, v = speed.
 * States: 'parked' (waiting in the station) → 'running' → back to 'parked'.
 */
export class RidePhysics {
  constructor(track) {
    this.track = track;
    this.frame = Track.tmpFrame();
    this.reset();
  }

  reset() {
    this.s = this.track.stationStop;
    this.v = 0;
    this.a = 0;
    this.state = 'parked';
    this.traveled = 0;
    this.zone = null;
    this.stalls = 0;
  }

  start() {
    if (this.state !== 'parked') return false;
    this.state = 'running';
    this.traveled = 0;
    this.relaunched = false;
    this.holdT = 0;
    this.holding = false;
    return true;
  }

  step(dt) {
    if (this.state === 'parked') { this.v = 0; this.a = 0; return; }
    const track = this.track;
    const f = track.frameAt(this.s, this.frame);
    let a = -G * f.tan.y - AIR_DRAG * this.v * this.v - (this.v > 0.1 ? ROLLING : 0);

    const z = track.zoneAt(this.s);
    this.zone = z ? z.type : null;
    const returning = this.traveled > track.length * 0.5;

    if (z) {
      switch (z.type) {
        case 'relaunch': {
          // brake to a stop inside the zone, hold, then launch again
          if (!this.relaunched) {
            const dist = z.stopAt - track.wrap(this.s - z.s0);
            if (this.holding) {
              this.holdT -= dt;
              this.v = 0; this.a = 0;
              if (this.holdT <= 0) { this.holding = false; this.relaunched = true; }
              return;
            }
            if (dist <= 0.05) {
              this.holding = true; this.holdT = z.hold;
              this.v = 0; this.a = 0;
              return;
            }
            const desired = Math.max(0.5, Math.sqrt(2 * z.decel * Math.max(0, dist)));
            a = this.v > desired ? -Math.min(z.decel * 1.8, (this.v - desired) / Math.max(dt, 1e-3) + z.decel) : 1.2;
          } else if (this.v < z.target) a = Math.max(a, z.accel);
          break;
        }
        case 'lift':
        case 'launch':
        case 'booster':
          if (this.v < z.target) a = Math.max(a, z.accel);
          break;
        case 'brake':
          if (this.v > z.target) a = -z.decel;
          else if (this.v < z.target * 0.7) a = 2.0; // drive tyres
          else a = 0;
          break;
        case 'station': {
          if (returning) {
            const sLocal = track.wrap(this.s);
            const dist = track.stationStop - sLocal;
            if (dist <= 0.03 && sLocal < track.stationStop + 5) {
              this.state = 'parked';
              this.s = track.stationStop;
              this.v = 0; this.a = 0;
              return;
            }
            const desired = Math.max(0.35, Math.sqrt(2 * 1.6 * Math.max(0, dist)));
            a = this.v > desired ? -(this.v - desired) / Math.max(dt, 1e-3) : 1.5;
            a = Math.max(a, -8);
          } else {
            a = this.v < 3 ? 2.2 : 0; // roll out of the station into the launch
          }
          break;
        }
      }
    }

    this.v += a * dt;
    if (this.v < MIN_SPEED && !(z && (z.type === 'station' || z.type === 'relaunch'))) {
      if (this.v < MIN_SPEED - 0.01) this.stalls++;
      this.v = MIN_SPEED;
    }
    if (this.v < 0) this.v = 0;
    this.a = a;
    const ds = this.v * dt;
    this.s = track.wrap(this.s + ds);
    this.traveled += ds;
  }
}
