// Материалы с процедурными текстурами. Текстура накладывается «трипланарно» —
// по мировым (или локальным) координатам с трёх сторон, поэтому не нужны
// развёртки и ничего не растягивается на длинных балках.

import * as THREE from 'three';
import { rng } from './geo.js';

const cache = {};

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Мягкие пятна с переносом через край — текстура повторяется без швов. */
function blotches(g, S, rand, count, rMin, rMax, alpha) {
  for (let k = 0; k < count; k++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = rMin + rand() * (rMax - rMin);
    const v = rand() < 0.5 ? 255 : 110;
    for (const ox of [-S, 0, S])
      for (const oy of [-S, 0, S]) {
        const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        grad.addColorStop(0, `rgba(${v},${v},${v},${alpha})`);
        grad.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = grad;
        g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
  }
}

function grain(g, S, rand, count, lo, hi) {
  for (let k = 0; k < count; k++) {
    const v = lo + Math.floor(rand() * (hi - lo));
    g.fillStyle = `rgba(${v},${v},${v},${0.25 + rand() * 0.4})`;
    g.fillRect(rand() * S, rand() * S, 1 + rand() * 2, 1 + rand() * 2);
  }
}

const DRAW = {
  // земля: пятна и мелкое зерно
  ground(g, S) {
    const rand = rng(11);
    g.fillStyle = 'rgb(200,200,200)';
    g.fillRect(0, 0, S, S);
    blotches(g, S, rand, 70, 14, 48, 0.16);
    grain(g, S, rand, 9000, 130, 255);
  },
  // дерево: доски с волокнами и тёмными стыками
  wood(g, S) {
    const rand = rng(12);
    const planks = 4;
    const h = S / planks;
    for (let p = 0; p < planks; p++) {
      const base = 170 + Math.floor(rand() * 50);
      g.fillStyle = `rgb(${base},${base},${base})`;
      g.fillRect(0, p * h, S, h);
      for (let k = 0; k < 90; k++) {
        const v = base - 50 + Math.floor(rand() * 90);
        g.fillStyle = `rgba(${v},${v},${v},0.35)`;
        g.fillRect(rand() * S, p * h + rand() * h, 30 + rand() * 120, 1 + rand() * 1.5);
      }
      g.fillStyle = 'rgba(40,40,40,0.75)';
      g.fillRect(0, p * h, S, 2);
      g.fillRect((p * 97 + 40) % S, p * h, 2, h); // торцевой стык
    }
  },
  // камень: крупные пятна, зерно и трещины
  stone(g, S) {
    const rand = rng(13);
    g.fillStyle = 'rgb(190,190,190)';
    g.fillRect(0, 0, S, S);
    blotches(g, S, rand, 60, 10, 40, 0.22);
    grain(g, S, rand, 7000, 90, 255);
    g.strokeStyle = 'rgba(40,40,40,0.5)';
    g.lineWidth = 1.2;
    for (let k = 0; k < 14; k++) {
      let x = rand() * S;
      let y = rand() * S;
      g.beginPath();
      g.moveTo(x, y);
      for (let j = 0; j < 6; j++) {
        x += (rand() - 0.5) * 50;
        y += (rand() - 0.5) * 50;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  },
  // металл: продольные штрихи шлифовки и редкие потёртости
  metal(g, S) {
    const rand = rng(14);
    g.fillStyle = 'rgb(210,210,210)';
    g.fillRect(0, 0, S, S);
    for (let k = 0; k < 900; k++) {
      const v = 150 + Math.floor(rand() * 105);
      g.fillStyle = `rgba(${v},${v},${v},0.3)`;
      g.fillRect(rand() * S, rand() * S, 20 + rand() * 90, 1);
    }
    blotches(g, S, rand, 25, 8, 26, 0.12);
  },
};

export function detailTexture(kind) {
  if (!cache[kind]) cache[kind] = canvasTexture(256, DRAW[kind]);
  return cache[kind];
}

/**
 * Материал с трипланарной детальной текстурой поверх цвета вершин.
 * kind — 'wood' | 'stone' | 'metal' | 'ground'; scale — повторов на метр;
 * world — брать мировые координаты (для неподвижных объектов) или локальные;
 * phong — блестящий материал с бликами (рельсы, вагон).
 */
export function detailMaterial({ kind, scale = 0.5, world = true, strength = 0.9, phong = false, ...params }) {
  const Material = phong ? THREE.MeshPhongMaterial : THREE.MeshLambertMaterial;
  const mat = new Material({ vertexColors: true, ...params });
  const uniforms = {
    uDetail: { value: detailTexture(kind) },
    uTriScale: { value: scale },
    uTriWorld: { value: world ? 1 : 0 },
    uTriStrength: { value: strength },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTriWorld;\nvarying vec3 vTriPos;\nvarying vec3 vTriN;')
      .replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
        #ifdef USE_INSTANCING
          vec4 triLocal = instanceMatrix * vec4( transformed, 1.0 );
        #else
          vec4 triLocal = vec4( transformed, 1.0 );
        #endif
        vTriPos = uTriWorld > 0.5 ? ( modelMatrix * triLocal ).xyz : transformed;
        vTriN = normal;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D uDetail;\nuniform float uTriScale;\nuniform float uTriStrength;\nvarying vec3 vTriPos;\nvarying vec3 vTriN;',
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
        vec3 triW = abs( vTriN ) + 0.001;
        triW /= triW.x + triW.y + triW.z;
        vec3 triP = vTriPos * uTriScale;
        float triD = texture2D( uDetail, triP.zy ).g * triW.x + texture2D( uDetail, triP.xz ).g * triW.y + texture2D( uDetail, triP.xy ).g * triW.z;
        diffuseColor.rgb *= 1.0 - uTriStrength + uTriStrength * triD * 1.35;`,
      );
  };
  mat.customProgramCacheKey = () => 'tri' + (phong ? 'P' : 'L');
  return mat;
}

/** Материал земли: детальная текстура, цвет вершин и плывущие тени облаков. */
export function terrainMaterial(timeUniform, cloudUniform) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: detailTexture('ground') });
  mat.map.colorSpace = THREE.SRGBColorSpace;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeUniform;
    shader.uniforms.uCloud = cloudUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCloudPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCloudPos = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uCloud;\nvarying vec2 vCloudPos;')
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
        float cloudN = 0.5 + 0.25 * ( sin( vCloudPos.x * 0.011 + uTime * 0.05 ) + sin( vCloudPos.y * 0.013 - uTime * 0.04 ) )
          + 0.25 * sin( ( vCloudPos.x + vCloudPos.y ) * 0.007 + uTime * 0.03 );
        diffuseColor.rgb *= 1.0 - uCloud * smoothstep( 0.5, 0.85, cloudN );`,
      );
  };
  mat.customProgramCacheKey = () => 'terrain';
  return mat;
}
