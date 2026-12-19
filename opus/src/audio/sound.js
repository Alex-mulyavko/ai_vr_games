// Procedural ride audio with WebAudio — no audio files.
// Soft pink/brown noise beds, gusty stereo wind, low "thunk" wheel joints, a harmonic launch hum,
// magnetic brake hum, chime countdown, meadow birds, and a reverb that opens up in the tunnel.
// Call unlock() from a user gesture (button click / XR session start).

function pinkNoise(ctx, seconds) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return buf;
}

function brownNoise(ctx, seconds) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = last * 3.5;
  }
  return buf;
}

function reverbImpulse(ctx, seconds, decay) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      lp = lp * 0.6 + (Math.random() * 2 - 1) * 0.4; // darker tail
      d[i] = lp * Math.pow(1 - t, decay);
    }
  }
  return buf;
}

export class RideAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this._clackDist = 0;
    this._birdTimer = 2;
  }

  unlock() {
    if (!this.ctx) this._init();
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  _init() {
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());

    // master chain: soft top-end roll-off + gentle compression
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 9000;
    tone.Q.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.25;
    this.master.connect(tone).connect(comp).connect(ctx.destination);

    // reverb send
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = reverbImpulse(ctx, 2.4, 3);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.12;
    this.reverbSend.connect(this.reverb).connect(this.master);

    const pink = pinkNoise(ctx, 4);
    const brown = brownNoise(ctx, 4);
    const loop = (buf) => {
      const s = ctx.createBufferSource();
      s.buffer = buf; s.loop = true; s.start(0, Math.random() * 3);
      return s;
    };
    const out = (node, pan = 0, send = 0) => {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      node.connect(p).connect(this.master);
      if (send) {
        const g = ctx.createGain();
        g.gain.value = send;
        node.connect(g).connect(this.reverbSend);
      }
    };

    // --- wind: two decorrelated pink noise beds, left/right, with slow gusts
    this.wind = [];
    for (const pan of [-0.6, 0.6]) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.Q.value = 0.4; lp.frequency.value = 400;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 90;
      const g = ctx.createGain(); g.gain.value = 0;
      const gust = ctx.createGain(); gust.gain.value = 1;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.15 + Math.random() * 0.2;
      const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 0.25;
      lfo.connect(lfoAmt).connect(gust.gain);
      lfo.start();
      loop(pink).connect(lp).connect(hp).connect(g).connect(gust);
      out(gust, pan);
      this.wind.push({ lp, g });
    }

    // --- rumble: brown noise, very low
    this.rumbleLP = ctx.createBiquadFilter();
    this.rumbleLP.type = 'lowpass'; this.rumbleLP.frequency.value = 120; this.rumbleLP.Q.value = 0.3;
    this.rumbleGain = ctx.createGain(); this.rumbleGain.gain.value = 0;
    loop(brown).connect(this.rumbleLP).connect(this.rumbleGain);
    out(this.rumbleGain, 0, 0.3);

    // --- launch: harmonic hum (root + fifth + octave) plus a rising airy swish
    this.motorGain = ctx.createGain(); this.motorGain.gain.value = 0;
    const motorLP = ctx.createBiquadFilter();
    motorLP.type = 'lowpass'; motorLP.frequency.value = 900; motorLP.Q.value = 0.7;
    this.motorOsc = [1, 1.5, 2].map((mul, i) => {
      const o = ctx.createOscillator();
      o.type = i === 0 ? 'triangle' : 'sine';
      const g = ctx.createGain(); g.gain.value = [0.5, 0.28, 0.16][i];
      o.connect(g).connect(motorLP);
      o.start();
      return { o, mul };
    });
    motorLP.connect(this.motorGain);
    this.swishBP = ctx.createBiquadFilter();
    this.swishBP.type = 'bandpass'; this.swishBP.Q.value = 1.2; this.swishBP.frequency.value = 500;
    const swishG = ctx.createGain(); swishG.gain.value = 0.5;
    loop(pink).connect(this.swishBP).connect(swishG).connect(this.motorGain);
    out(this.motorGain, 0, 0.6);

    // --- magnetic brakes: soft descending hum + faint air
    this.brakeGain = ctx.createGain(); this.brakeGain.gain.value = 0;
    this.brakeOsc = ctx.createOscillator();
    this.brakeOsc.type = 'sine';
    this.brakeOsc.start();
    const brakeOscG = ctx.createGain(); brakeOscG.gain.value = 0.6;
    this.brakeOsc.connect(brakeOscG).connect(this.brakeGain);
    const brakeBP = ctx.createBiquadFilter();
    brakeBP.type = 'bandpass'; brakeBP.frequency.value = 1600; brakeBP.Q.value = 0.7;
    const brakeAirG = ctx.createGain(); brakeAirG.gain.value = 0.35;
    loop(pink).connect(brakeBP).connect(brakeAirG).connect(this.brakeGain);
    out(this.brakeGain, 0, 0.4);

    // --- quiet meadow ambience
    const amb = ctx.createBiquadFilter();
    amb.type = 'lowpass'; amb.frequency.value = 600;
    this.ambGain = ctx.createGain(); this.ambGain.gain.value = 0.035;
    loop(pink).connect(amb).connect(this.ambGain);
    out(this.ambGain, 0);

    // wheel joint bus
    this.clackBus = ctx.createGain();
    this.clackBus.gain.value = 1;
    out(this.clackBus, 0, 0.5);
    this.clackNoise = brown;

    // --- rushing water (waterfall / flying low over the lake)
    const wBP = ctx.createBiquadFilter();
    wBP.type = 'bandpass'; wBP.frequency.value = 900; wBP.Q.value = 0.4;
    this.waterGain = ctx.createGain(); this.waterGain.gain.value = 0;
    loop(pink).connect(wBP).connect(this.waterGain);
    out(this.waterGain, 0, 0.3);
    this._liftDist = 0;
    this._cricketTimer = 1;
  }

  /** Chain-lift clicks, water rush, night crickets. */
  updateExtras({ v = 0, ds = 0, lift = false, water = 0, night = false, inTunnel = false, dt = 1 / 72 }) {
    if (!this.ctx) return;
    const on = this.enabled ? 1 : 0;
    this._set(this.waterGain.gain, on * water * 0.22, 0.3);
    if (lift) {
      this._liftDist += ds;
      if (this._liftDist > 0.9) { this._liftDist = 0; if (on) this._click(); }
    }
    if (night && !inTunnel) {
      this._cricketTimer -= dt;
      if (this._cricketTimer <= 0) {
        this._cricketTimer = 0.4 + Math.random() * 1.6;
        if (on && v < 12) this._cricket();
      }
    }
  }

  _click() {
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(1500 + Math.random() * 200, t);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.03);
    o.connect(bp).connect(g).connect(this.clackBus);
    o.start(t); o.stop(t + 0.04);
  }

  _cricket() {
    const ctx = this.ctx, t0 = ctx.currentTime;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const g = ctx.createGain();
    g.gain.value = 0;
    if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; g.connect(pan).connect(this.master); } else g.connect(this.master);
    const o = ctx.createOscillator();
    o.frequency.value = 4200 + Math.random() * 600;
    o.connect(g);
    const n = 3 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const t = t0 + i * 0.06;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.012, t + 0.01);
      g.gain.linearRampToValueAtTime(0, t + 0.04);
    }
    o.start(t0); o.stop(t0 + n * 0.06 + 0.05);
  }

  _set(param, value, tc = 0.1) {
    param.setTargetAtTime(value, this.ctx.currentTime, tc);
  }

  /**
   * @param v speed m/s
   * @param ds distance moved this frame
   * @param zone current physics zone type
   * @param accel current longitudinal acceleration
   * @param inTunnel whether the train is inside the tunnel
   */
  update(v, ds, zone, accel, inTunnel, dt = 1 / 72) {
    if (!this.ctx) return;
    const on = this.enabled ? 1 : 0;
    const vn = Math.min(1, v / 36);

    for (const w of this.wind) {
      this._set(w.g.gain, on * vn * vn * 0.55);
      this._set(w.lp.frequency, 220 + vn * 1800, 0.2);
    }
    this._set(this.rumbleGain.gain, on * (v > 0.3 ? 0.08 + vn * 0.5 : 0) * (inTunnel ? 1.5 : 1));
    this._set(this.rumbleLP.frequency, 80 + vn * 140);
    this._set(this.reverbSend.gain, inTunnel ? 0.9 : 0.12, 0.3);
    this._set(this.ambGain.gain, on * (inTunnel ? 0 : 0.035 * (1 - vn)), 0.5);

    const motor = (zone === 'launch' || zone === 'booster') && accel > 1 ? 1 : 0;
    this._set(this.motorGain.gain, on * motor * 0.22, motor ? 0.06 : 0.5);
    const f = 70 + v * 6;
    for (const m of this.motorOsc) this._set(m.o.frequency, f * m.mul, 0.03);
    this._set(this.swishBP.frequency, 300 + v * 60, 0.05);

    const braking = zone === 'brake' && accel < -1 ? 1 : 0;
    this._set(this.brakeGain.gain, on * braking * 0.16, braking ? 0.15 : 0.4);
    this._set(this.brakeOsc.frequency, 55 + v * 9, 0.05);

    // wheel joints every ~3 m: a soft low double "thunk"
    this._clackDist += ds;
    if (v > 0.5 && this._clackDist > 3) {
      this._clackDist = 0;
      if (on) this._thunk(0.1 + 0.12 * (1 - vn));
    }

    // birds while standing in the station
    this._birdTimer -= dt;
    if (this._birdTimer <= 0) {
      this._birdTimer = 2 + Math.random() * 5;
      if (on && v < 3 && !inTunnel) this._bird();
    }
  }

  _thunk(gain) {
    const ctx = this.ctx, t0 = ctx.currentTime;
    for (const delay of [0, 0.075]) {
      const t = t0 + delay;
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(65, t + 0.07);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.12);
      o.connect(g).connect(this.clackBus);
      o.start(t); o.stop(t + 0.14);

      const n = ctx.createBufferSource();
      n.buffer = this.clackNoise;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 700;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(gain * 0.8, t);
      ng.gain.exponentialRampToValueAtTime(0.0005, t + 0.05);
      n.connect(lp).connect(ng).connect(this.clackBus);
      n.start(t, Math.random() * 3, 0.06);
    }
  }

  _bird() {
    const ctx = this.ctx;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    const g = ctx.createGain();
    g.gain.value = 0.045;
    g.connect(pan).connect(this.master);
    const send = ctx.createGain();
    send.gain.value = 0.3;
    g.connect(send).connect(this.reverbSend);
    const base = 2600 + Math.random() * 1600;
    const notes = 2 + Math.floor(Math.random() * 4);
    let t = ctx.currentTime + 0.05;
    for (let i = 0; i < notes; i++) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      const f0 = base * (0.9 + Math.random() * 0.2);
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f0 * (1.3 + Math.random() * 0.4), t + 0.07);
      const e = ctx.createGain();
      e.gain.setValueAtTime(0, t);
      e.gain.linearRampToValueAtTime(1, t + 0.015);
      e.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      o.connect(e).connect(g);
      o.start(t); o.stop(t + 0.1);
      t += 0.11 + Math.random() * 0.08;
    }
  }

  /** Soft bell-like chime. */
  chime(freq = 880, dur = 0.8, gain = 0.2, delay = 0) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    g.connect(this.master);
    const send = ctx.createGain();
    send.gain.value = 0.5;
    g.connect(send).connect(this.reverbSend);
    [[1, 1], [2, 0.35], [3.01, 0.12]].forEach(([mul, amp]) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * mul;
      const a = ctx.createGain();
      a.gain.value = amp;
      o.connect(a).connect(g);
      o.start(t); o.stop(t + dur + 0.05);
    });
  }

  countdownTick() { this.chime(784, 0.7, 0.18); }

  go() {
    // bright major arpeggio
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.chime(f, 1.2, 0.16, i * 0.07));
  }
}
