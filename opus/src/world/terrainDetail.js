import * as THREE from 'three';
import { mulberry32 } from './noise.js';

// Procedural detail textures (no image files) mixed onto the terrain's vertex colours.
// uDetail = 0 turns the effect off without recompiling.

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.colorSpace = THREE.NoColorSpace; // used as a brightness multiplier
  return t;
}

function grassTexture() {
  const rnd = mulberry32(31);
  return canvasTexture(256, (g, S) => {
    g.fillStyle = 'rgb(150,150,150)';
    g.fillRect(0, 0, S, S);
    // soft blotches
    for (let i = 0; i < 90; i++) {
      const x = rnd() * S, y = rnd() * S, r = 10 + rnd() * 30;
      const v = 120 + rnd() * 70;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `rgba(${v},${v},${v},0.5)`);
      grad.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = grad;
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { g.save(); g.translate(ox, oy); g.fillRect(x - r, y - r, r * 2, r * 2); g.restore(); }
    }
    // blades
    g.lineCap = 'round';
    for (let i = 0; i < 2600; i++) {
      const x = rnd() * S, y = rnd() * S, len = 3 + rnd() * 7, a = -Math.PI / 2 + (rnd() - 0.5) * 1.2;
      const v = rnd() < 0.5 ? 90 + rnd() * 50 : 180 + rnd() * 60;
      g.strokeStyle = `rgba(${v},${v},${v},0.7)`;
      g.lineWidth = 0.8 + rnd() * 0.8;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      g.stroke();
    }
  });
}

function rockTexture() {
  const rnd = mulberry32(57);
  return canvasTexture(256, (g, S) => {
    g.fillStyle = 'rgb(160,160,160)';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 400; i++) {
      const x = rnd() * S, y = rnd() * S, r = 2 + rnd() * 14;
      const v = 110 + rnd() * 110;
      g.fillStyle = `rgba(${v},${v},${v},0.35)`;
      g.beginPath();
      g.ellipse(x, y, r, r * (0.4 + rnd() * 0.6), rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
    // cracks
    g.strokeStyle = 'rgba(60,60,60,0.6)';
    for (let i = 0; i < 26; i++) {
      let x = rnd() * S, y = rnd() * S;
      g.lineWidth = 0.6 + rnd() * 1.2;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (rnd() - 0.5) * 30; y += (rnd() - 0.3) * 20; g.lineTo(x, y); }
      g.stroke();
    }
  });
}

/** Patch the terrain material. The geometry needs an `aRock` attribute (0 grass … 1 rock). */
export function addTerrainDetail(material) {
  const uniforms = {
    uDetail: { value: 1 },
    uGrassTex: { value: grassTexture() },
    uRockTex: { value: rockTexture() },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aRock;
        varying float vRock;
        varying vec2 vGroundXZ;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRock = aRock;
        vGroundXZ = (modelMatrix * vec4(position, 1.0)).xz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uDetail;
        uniform sampler2D uGrassTex, uRockTex;
        varying float vRock;
        varying vec2 vGroundXZ;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 p = vGroundXZ;
          float g = texture2D(uGrassTex, p * 0.33).r * 0.65 + texture2D(uGrassTex, p * 0.041 + 0.37).r * 0.35;
          float r = texture2D(uRockTex, p * 0.12).r * 0.7 + texture2D(uRockTex, p * 0.023).r * 0.3;
          float d = mix(g, r, vRock) / 0.59; // ~1.0 on average
          diffuseColor.rgb *= mix(1.0, d, uDetail);
        }`);
  };
  material.customProgramCacheKey = () => 'terrain-detail';
  return uniforms;
}
