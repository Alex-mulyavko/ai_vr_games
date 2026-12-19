// Сборка всей сцены без браузера — общая часть для smoke.mjs и check-shaders.mjs.
import * as THREE from 'three';

const ctx2d = new Proxy({}, { get: (t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
if (!globalThis.document) {
  globalThis.document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d, style: {} }),
    createElementNS: () => ({ width: 0, height: 0, getContext: () => ctx2d, style: {} }),
  };
}

export async function buildScene(renderer, options = {}) {
  const { createGame } = await import('../src/game.js');
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, 1, 0.05, 4500);
  const game = createGame({ scene, camera, renderer, settings: { layout: 'extreme', ...options } });
  return { scene, camera, game };
}
