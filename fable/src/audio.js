// Процедурный звук на WebAudio: ветер, гул колёс, цепь подъёма, тормоза,
// вой ускорителя, плеск воды, гулкий тоннель.

export class CoasterAudio {
  constructor() {
    this.ctx = null;
    this.chainAcc = 0;
    this.onChainClick = null;
  }

  /** Вызывать из обработчика действия пользователя (иначе браузер не даст звук). */
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx());
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    this.master.connect(ctx.destination);

    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    this.wind = this._noiseLayer('bandpass', 400, 0.5);
    this.rumble = this._noiseLayer('lowpass', 120, 0.7);
    this.brake = this._noiseLayer('highpass', 3500, 0.7);
    this.splash = this._noiseLayer('bandpass', 1700, 0.4);

    // ускоритель: нарастающий электрический вой
    this.whine = ctx.createOscillator();
    this.whine.type = 'sawtooth';
    this.whine.frequency.value = 120;
    const wf = ctx.createBiquadFilter();
    wf.type = 'lowpass';
    wf.frequency.value = 1400;
    this.whineGain = ctx.createGain();
    this.whineGain.gain.value = 0;
    this.whine.connect(wf).connect(this.whineGain).connect(this.master);
    this.whine.start();
  }

  _noiseLayer(type, freq, q) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.master);
    src.start();
    return { filter, gain };
  }

  /** where: { tunnel, skim } — где сейчас вагонетка. */
  update(dt, ride, where = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const k = Math.min(ride.v / 30, 1);
    const boom = where.tunnel ? 1.9 : 1; // в тоннеле гул громче и ниже
    this.splash.gain.gain.setTargetAtTime(where.skim ? 0.4 : 0, t, 0.1);
    this.whineGain.gain.setTargetAtTime(ride.boosting ? 0.09 : 0, t, 0.08);
    this.whine.frequency.setTargetAtTime(110 + ride.v * 22, t, 0.05);
    this.wind.gain.gain.setTargetAtTime(k * k * 0.6, t, 0.12);
    this.wind.filter.frequency.setTargetAtTime(350 + k * 1500, t, 0.12);
    this.rumble.gain.gain.setTargetAtTime(Math.min(ride.v / 18, 1) * 0.55 * boom, t, 0.12);
    this.rumble.filter.frequency.setTargetAtTime(80 + k * 190, t, 0.12);
    this.brake.gain.gain.setTargetAtTime(ride.braking ? 0.22 : 0, t, 0.08);

    if (ride.zone === 'lift') {
      this.chainAcc += ride.v * dt;
      if (this.chainAcc > 0.42) {
        this.chainAcc = 0;
        this._click();
        if (this.onChainClick) this.onChainClick();
      }
    }
  }

  _click() {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(190 + Math.random() * 30, t);
    osc.frequency.exponentialRampToValueAtTime(90, t + 0.05);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.07);

    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 2600;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.2, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
    n.connect(f).connect(ng).connect(this.master);
    n.start(t, Math.random());
    n.stop(t + 0.04);
  }

  /** Раскат грома: долгий низкий рокот. */
  thunder() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    n.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(420, t);
    f.frequency.exponentialRampToValueAtTime(70, t + 2.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.5);
    g.gain.exponentialRampToValueAtTime(0.001, t + 3);
    n.connect(f).connect(g).connect(this.master);
    n.start(t, Math.random());
    n.stop(t + 3.1);
  }

  /** Хлопок салюта. */
  pop() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 500 + Math.random() * 700;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    n.connect(f).connect(g).connect(this.master);
    n.start(t, Math.random());
    n.stop(t + 0.5);
  }

  /** Сигнал отправления / прибытия. */
  ding(up = true) {
    const ctx = this.ctx;
    if (!ctx) return;
    const notes = up ? [660, 880] : [880, 660];
    notes.forEach((freq, i) => {
      const t = ctx.currentTime + i * 0.18;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
      osc.connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.65);
    });
  }
}
