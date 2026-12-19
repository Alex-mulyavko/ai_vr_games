// Сборка сцены и покадровое обновление. Не зависит от DOM и WebXR, поэтому
// тот же код запускается в проверках без браузера (scripts/).

import { Track } from './track.js';
import { Ride } from './physics.js';
import { initTerrain } from './terrain.js';
import { patchFog, createEnvironment } from './env.js';
import { buildTrackMesh } from './trackMesh.js';
import { createScenery } from './scenery.js';
import { createExtras } from './extras.js';
import { createTerrain, createStation, createSign, createShadows } from './world.js';
import { createVegetation } from './vegetation.js';
import { createShore } from './shore.js';
import { createCart, createGhostTrain } from './cart.js';
import { createEffects } from './effects.js';

const GHOST_LAG = 12; // второй состав идёт с отставанием на столько секунд
const CHUNK_RANGE = 150; // мелкая растительность видна в этом радиусе, м

export function createGame({ scene, camera, renderer, settings }) {
  patchFog();
  const timeUniform = { value: 0 };
  const track = new Track(settings.layout);
  initTerrain(track);
  const ride = new Ride(track);
  const env = createEnvironment(scene, renderer);

  const trackMesh = buildTrackMesh(track);
  scene.add(trackMesh.group);
  const scenery = createScenery(scene, track, env, timeUniform);
  const lamps = [];
  const extras = createExtras({ scene, track, env, timeUniform, occluders: scenery.occluders, lamps });
  scenery.curtain = extras.curtain;
  scene.add(createTerrain(env, timeUniform, scenery.occluders));
  scene.add(createStation(lamps), createSign());
  scenery.setLamps(lamps);
  const vegetation = createVegetation(track, scenery.blocked, timeUniform);
  scene.add(vegetation.group);
  const shore = createShore(track, scenery.blocked, timeUniform);
  scene.add(shore);
  const chunks = vegetation.chunks.concat(shore.userData.chunks);
  const shadows = createShadows(
    track,
    vegetation.shadows.concat(trackMesh.supportFeet.map((f) => ({ x: f.x, z: f.z, r: f.r, h: 1 }))),
    env,
  );
  scene.add(shadows.group);

  const cart = createCart(track);
  scene.add(cart.group, ...cart.rear);
  cart.origin.add(camera);
  const ghost = createGhostTrain(track);
  scene.add(...ghost.cars);
  const effects = createEffects(scene, track, cart, camera, scenery);

  env.onChange((p) => trackMesh.setNight(p.night));

  const [tunnel0, tunnel1] = track.regions.tunnel || [-1, -1];
  let tunnelGlow = 0;
  let frameCount = 0;
  let wasRunning = false;

  const game = {
    track, ride, env, cart, scenery, extras, vegetation, shore, effects, timeUniform,
    frame: cart.place(ride.s),
    /** Счётчики событий для звука: молнии и залпы салюта. */
    events: { bolts: 0, pops: 0 },

    setTime(name) {
      env.set(name);
    },
    setWeather(name) {
      env.setWeather(name);
    },

    /**
     * Динамические тени: карта теней вокруг поезда. Тень отбрасывают поезд,
     * станция, опоры и ближние деревья.
     */
    applyShadows(on) {
      renderer.shadowMap.enabled = on;
      env.sun.castShadow = on;
      scene.traverse((o) => {
        if (o.userData.shadowCaster) o.castShadow = on;
        if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true;
      });
    },

    update(dt, presenting) {
      timeUniform.value += dt;
      const time = timeUniform.value;
      ride.update(dt * 0.5);
      ride.update(dt * 0.5);
      const running = ride.state === 'running';
      const s = ride.s;
      const frame = (game.frame = cart.place(s));
      cart.updateHands(presenting);
      cart.setSpeed(ride.v * 3.6);

      // второй состав: тот же маршрут с отставанием; пока мы стоим — ждёт позади станции
      const t = running ? ride.t : 0;
      const gd = t >= GHOST_LAG ? track.dAtTime(t - GHOST_LAG) : track.dAtTime(track.duration - GHOST_LAG + t);
      ghost.place(track.sStop + gd);

      // события по ходу поездки
      if (running) {
        const canyon = track.regions.canyon;
        if (canyon && s > canyon[0] - 35 && s < canyon[1]) extras.trigger('rockfall');
        const trim = track.regions.trim;
        if (trim && s > trim[0] - 40 && s < trim[1]) extras.trigger('birds');
      } else if (wasRunning) {
        extras.reset();
      }
      wasRunning = running;

      // свет: фары в сумерках и ночью, в тоннеле — отсвет проносящихся ламп
      const inTunnel = running && s > tunnel0 - 4 && s < tunnel1 + 4;
      const pulse = Math.pow(0.5 + 0.5 * Math.cos(((s - tunnel0) / 8) * Math.PI * 2), 3);
      tunnelGlow += ((inTunnel ? 0.35 + 0.65 * pulse : 0) - tunnelGlow) * Math.min(1, dt * 14);
      cart.setLights(Math.max(env.preset.night, (env.preset.rain || 0) > 0 ? 0.4 : 0), tunnelGlow);

      env.update(dt, time, frame.pos);
      env.setWake(effects.wake);
      scenery.update(dt, time);
      extras.update(dt, time);
      shadows.updateCart(frame.pos, frame.tan, !settings.shadows);
      effects.update(dt, ride, frame, renderer, settings, env);

      // мелкая растительность — только рядом с поездом
      if (frameCount++ % 8 === 0) {
        for (const c of chunks) {
          c.mesh.visible = Math.hypot(c.x - frame.pos.x, c.z - frame.pos.z) < CHUNK_RANGE;
        }
      }

      game.events.bolts = env.bolts;
      game.events.pops = effects.events.pops;
    },
  };
  return game;
}
