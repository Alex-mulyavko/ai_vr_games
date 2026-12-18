export function soundscape() {
  const ctx = new AudioContext(),
    master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  noise.loop = true;
  noise.start();
  const echo = ctx.createDelay();
  echo.delayTime.value = 0.14;
  const wet = ctx.createGain();
  wet.gain.value = 0;
  echo.connect(wet).connect(master);
  function layer(type: BiquadFilterType, q: number) {
    const filter = ctx.createBiquadFilter(),
      gain = ctx.createGain();
    filter.type = type;
    filter.Q.value = q;
    gain.gain.value = 0;
    noise.connect(filter).connect(gain);
    gain.connect(master);
    gain.connect(echo);
    return (hz: number, value: number, fade = 0.04) => {
      filter.frequency.setTargetAtTime(hz, ctx.currentTime, 0.03);
      gain.gain.setTargetAtTime(value, ctx.currentTime, fade);
    };
  }
  const wind = layer("lowpass", 0),
    wheels = layer("bandpass", 1.8),
    chain = layer("bandpass", 3),
    brake = layer("bandpass", 4);
  let prev = 0;
  return {
    resume: () => ctx.resume(),
    stop: () => master.gain.setTargetAtTime(0, ctx.currentTime, 0.015),
    update(s: number, v: number, t: number) {
      const lift = t < 0.17,
        step = lift ? 0.47 : 3.5;
      const hit = Math.floor(s / step) !== Math.floor(prev / step);
      prev = s;
      master.gain.setTargetAtTime(0.65, ctx.currentTime, 0.04);
      wet.gain.setTargetAtTime(
        t > 0.68 && t < 0.75 ? 0.68 : 0,
        ctx.currentTime,
        0.12,
      );
      wind(150 + v * 56, 0.012 + v * 0.012);
      wheels(90 + v * 6, hit ? 0.48 : 0.15, hit ? 0.004 : 0.022);
      chain(
        lift ? 1850 : 760,
        hit ? (lift ? 0.28 : 0.12) : 0,
        hit ? 0.002 : 0.014,
      );
      brake(620 + v * 44, t > 0.91 ? 0.014 * v : 0);
    },
  };
}
