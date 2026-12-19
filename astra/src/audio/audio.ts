import { polar } from "../environment/biome";
import { fx } from "../rendering/graphics";
import { timeAt } from "../ride/extreme";
import { iceSections, curtainT, tunnelMix } from "../ride/extreme";
import { Vector3, Quaternion, DefaultLoadingManager, MathUtils } from "three";
export type Mix = { wind: number; cart: number; nature: number };

export function mixerControls(apply: (mix: Mix) => void) {
  const dialog = document.querySelector<HTMLDialogElement>("#mixer")!;
  const mix: Mix = { wind: 65, cart: 75, nature: 85 };
  for (const key of Object.keys(mix) as (keyof Mix)[]) {
    const input = dialog.querySelector<HTMLInputElement>("#volume-" + key)!;
    const output = input.parentElement!.querySelector("output")!;
    const storage = "astra.volume." + key;
    try {
      const saved = localStorage.getItem(storage);
      if (saved !== null && Number.isFinite(Number(saved)))
        mix[key] = MathUtils.clamp(Number(saved), 0, 100);
    } catch {}
    input.value = String(mix[key]);
    output.value = input.value + "%";
    input.oninput = () => {
      mix[key] = Number(input.value);
      output.value = input.value + "%";
      apply(mix);
      try {
        localStorage.setItem(storage, input.value);
      } catch {}
    };
  }
  document
    .querySelectorAll<HTMLButtonElement>("[data-mixer]")
    .forEach((b) => (b.onclick = () => dialog.showModal()));
  dialog.querySelector("button")!.onclick = () => dialog.close();
  return mix;
}

// Blend the head into the tail, then wrap to the first unblended sample.
async function recording(ctx: BaseAudioContext, file: string, gain: GainNode) {
  const response = await fetch(
    DefaultLoadingManager.resolveURL(
      import.meta.env.BASE_URL + "audio/" + file + ".ogg",
    ),
  );
  if (!response.ok) throw new Error(file + ": " + response.status);
  const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
  const n = Math.min(
    Math.floor(buffer.length / 5),
    Math.floor(0.65 * buffer.sampleRate),
  );
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const channel = buffer.getChannelData(c);
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 0.5,
        tail = channel.length - n + i;
      channel[tail] =
        channel[tail] * Math.cos(angle) + channel[i] * Math.sin(angle);
    }
  }
  const node = ctx.createBufferSource();
  node.buffer = buffer;
  node.loop = true;
  node.loopStart = n / buffer.sampleRate;
  node.loopEnd = buffer.duration;
  node.connect(gain);
  node.start(0, node.loopStart);
  return buffer.duration;
}

export function soundscape(ctx: BaseAudioContext = new AudioContext()) {
  const master = ctx.createGain(),
    limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -14;
  limiter.ratio.value = 4;
  limiter.knee.value = 12;
  master.gain.value = 0;
  master.connect(limiter).connect(ctx.destination);
  function bus(target: AudioNode) {
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(target);
    return g;
  }
  const wind = bus(master),
    cart = bus(master),
    nature = bus(master);
  const air = bus(wind),
    birds = bus(nature),
    brook = bus(nature),
    falls = bus(nature);

  const direction = new Vector3(),
    inverse = new Quaternion();
  function spatial(source: GainNode) {
    const pan = ctx.createPanner();
    pan.panningModel = "equalpower";
    pan.rolloffFactor = 0;
    source.disconnect();
    source.connect(pan).connect(nature);
    return pan;
  }
  const cascade = spatial(falls),
    river = spatial(brook),
    flock = spatial(birds);
  const ready = Promise.all([
    recording(ctx, "wind", air),
    recording(ctx, "birds", birds),
    recording(ctx, "stream", brook),
    recording(ctx, "Welling_rivulet_in_the_woods", falls),
  ]);
  function setMix(levels: Mix) {
    for (const [key, g] of [
      ["wind", wind],
      ["cart", cart],
      ["nature", nature],
    ] as const)
      g.gain.setTargetAtTime(levels[key] / 100, ctx.currentTime, 0.018);
  }
  setMix({ wind: 65, cart: 75, nature: 85 });
  const echo = ctx.createDelay(),
    wet = bus(cart);
  echo.delayTime.value = 0.126;

  echo.connect(wet);
  const reverb = ctx.createConvolver();
  const impulse = ctx.createBuffer(
    2,
    Math.floor(ctx.sampleRate * 1.45),
    ctx.sampleRate,
  );
  for (let ch = 0; ch < 2; ch++) {
    const a = impulse.getChannelData(ch);
    for (let j = 0; j < a.length; j++)
      a[j] = (Math.random() * 2 - 1) * Math.exp((-6 * j) / a.length);
  }
  reverb.buffer = impulse;
  const reflections = bus(cart);
  echo.connect(reverb).connect(reflections);
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  function layer(q: number) {
    const noise = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      gain = bus(cart);
    noise.buffer = buffer;
    noise.loop = true;
    noise.start(0, Math.random() * 2);
    filter.type = "bandpass";
    filter.Q.value = q;
    noise.connect(filter).connect(gain);
    gain.connect(echo);
    return (hz: number, level: number, fade = 0.09) => {
      filter.frequency.setTargetAtTime(hz, ctx.currentTime, 0.06);
      gain.gain.setTargetAtTime(level, ctx.currentTime, fade);
    };
  }
  const crack = layer(0.65),
    rumble = layer(0.8);
  const wheels = layer(1.35),
    track = layer(2);
  const motor = ctx.createOscillator(),
    motorGain = bus(cart);
  motor.connect(motorGain);
  motor.start();
  let prev = 0;
  return {
    ready,
    setMix,
    resume: () =>
      ctx instanceof AudioContext ? ctx.resume() : Promise.resolve(),
    stop: () => master.gain.setTargetAtTime(0, ctx.currentTime, 0.025),
    update(
      s: number,
      v: number,
      t: number,
      mode: number,
      y: number,
      position?: Vector3,
      orientation?: Quaternion,
    ) {
      const now = ctx.currentTime,
        tunnel = tunnelMix(t, mode);

      if (position && orientation) {
        inverse.copy(orientation).invert();
        function place(node: PannerNode, x: number, y: number, z: number) {
          direction
            .set(x, y, z)
            .sub(position!)
            .normalize()
            .applyQuaternion(inverse);
          node.positionX.setTargetAtTime(direction.x, now, 0.035);
          node.positionY.setTargetAtTime(direction.y, now, 0.035);
          node.positionZ.setTargetAtTime(direction.z, now, 0.035);
        }
        const angle = 1.675 * Math.PI * 2;
        place(
          cascade,
          245 * Math.cos(angle) - 7 * Math.sin(angle),
          12,
          -245 * Math.sin(angle) - 7 * Math.cos(angle),
        );
        place(river, position.x * 0.77, -1, position.z * 0.77);
        place(flock, 160 * Math.cos(t * 13), 85, -160 * Math.sin(t * 13));
      }
      const room = iceSections[mode].findIndex(([a, b]) => t >= a && t <= b);
      reflections.gain.setTargetAtTime(
        tunnel * (room >= 0 && room % 3 === 0 ? 0.57 : 0.28),
        now,
        0.17,
      );

      if (polar && mode === 2 && fx.debris.value) {
        const pulse = (u: number, width: number) =>
          Math.exp(-Math.abs(t - timeAt(u)) / width);
        crack(
          1750,
          0.32 * pulse(0.39, 0.0012) + 0.09 * pulse(0.533, 0.005),
          0.018,
        );
        rumble(110, 0.5 * pulse(0.914, 0.014) + 0.17 * pulse(0.392, 0.002));
      } else {
        crack(1750, 0);
        rumble(110, 0);
      }
      const low = 1 - MathUtils.smoothstep(y, 8, 87);
      const lift = t < (mode === 2 ? 0.038 : 0.17),
        spacing = lift ? 0.75 : 4.8;
      const hit = Math.floor(s / spacing) !== Math.floor(prev / spacing);
      prev = s;
      master.gain.setTargetAtTime(0.66, now, 0.08);
      const outside = 1 - tunnel;
      birds.gain.setTargetAtTime(outside * (0.56 + 0.59 * low), now, 0.17);
      brook.gain.setTargetAtTime(outside * (0.13 + 2.8 * low * low), now, 0.23);
      const delta = t - curtainT;
      falls.gain.setTargetAtTime(
        mode === 2
          ? 3.1 * Math.exp(-Math.abs(delta) * (delta < 0 ? 210 : 310))
          : 0,
        now,
        0.085,
      );
      air.gain.setTargetAtTime(
        (0.12 + v * 0.022) * (1 - 0.53 * tunnel),
        now,
        0.18,
      );
      wet.gain.setTargetAtTime(0.27 * tunnel, now, 0.09);
      wheels(92 + v * 3.4, Math.min(1, v / 2) * (0.098 + 0.0016 * v));
      track(lift ? 670 : 345, hit ? 0.098 : 0.012, hit ? 0.012 : 0.055);
      motor.frequency.setTargetAtTime(58 + v * 1.85, now, 0.13);
      motorGain.gain.setTargetAtTime(
        mode === 2 ? 0.036 * tunnel : 0,
        now,
        0.09,
      );
    },
  };
}
