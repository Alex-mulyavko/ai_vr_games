// Сборка всей сцены и полный круг без браузера: ловит ошибки в коде сцены
// (шейдеры проверяет check-shaders.mjs). Запуск: npm run smoke
import { buildScene } from './scene.mjs';
import { TIMES } from '../src/env.js';

const renderer = { xr: { isPresenting: false }, shadowMap: {}, getDrawingBufferSize: (v) => v.set(1000, 1000) };
for (const layout of process.argv.slice(2).length ? process.argv.slice(2) : ['extreme']) {
  const { scene, game } = await buildScene(renderer, { layout, vignette: true });
  const { ride } = game;
  ride.start();
  let frames = 0;
  const dt = 1 / 72;
  while (ride.state !== 'idle' && frames < 30000) {
    game.update(dt, false);
    if (frames % 600 === 0) game.setTime(TIMES[(frames / 600) % 3]);
    frames++;
  }
  let tris = 0, calls = 0, bad = 0;
  scene.traverse((o) => {
    if (!o.geometry) return;
    const g = o.geometry;
    const count = (g.index ? g.index.count : g.attributes.position.count) / 3;
    const inst = o.isInstancedMesh ? o.count : 1;
    if (!o.isPoints) tris += count * inst;
    calls++;
    for (const v of g.attributes.position.array) if (!Number.isFinite(v)) { bad++; break; }
    if (o.isInstancedMesh) for (const v of o.instanceMatrix.array) if (!Number.isFinite(v)) { bad++; break; }
  });
  console.log(`[${layout}] круг ${(frames * dt).toFixed(0)} с, объектов ${calls}, треугольников ${Math.round(tris)}, объектов с NaN: ${bad}`);
}
