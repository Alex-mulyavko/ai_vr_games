import * as THREE from 'three';

// Shader patches shared by many materials: seasons (autumn leaves, snow), rust streaks on steel,
// bumpy mossy rock, moving cloud shadows on the ground. All are driven by a few global uniforms,
// so switching a season or the time of day never recompiles a shader.

export const fxUniforms = {
  uFxTime: { value: 0 },
  uSeason: { value: 0 },        // 0 summer, 1 autumn, 2 winter
  uNight: { value: 0 },         // 0 day … 1 night
  uCloudShadow: { value: 1 },   // strength of moving cloud shadows (0 = off)
  uRockDetail: { value: 1 },    // bump + moss on rocks (0 = flat)
};

export function updateFx(dt) { fxUniforms.uFxTime.value += dt; }

const NOISE = /* glsl */`
float fxHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float fxNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fxHash(i), fxHash(i + vec3(1,0,0)), f.x), mix(fxHash(i + vec3(0,1,0)), fxHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(fxHash(i + vec3(0,0,1)), fxHash(i + vec3(1,0,1)), f.x), mix(fxHash(i + vec3(0,1,1)), fxHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fxFbm(vec3 p) { return fxNoise(p) * 0.55 + fxNoise(p * 2.03) * 0.28 + fxNoise(p * 4.11) * 0.17; }
`;

/**
 * Chain an extra onBeforeCompile on a material. `vert`/`frag` are lists of [anchor, code, where]
 * insertions ('before' | 'after' the anchor include).
 */
function patch(material, key, { uniforms = {}, vertPars = '', fragPars = '', vert = [], frag = [] }) {
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev.call(material, shader, renderer);
    Object.assign(shader.uniforms, fxUniforms, uniforms);
    if (!shader.vertexShader.includes('vFxWorld')) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFxWorld;\nvarying vec3 vFxObj;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvFxWorld = (vec4(mvPosition.xyz - viewMatrix[3].xyz, 0.0) * viewMatrix).xyz;\nvFxObj = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFxWorld;\nvarying vec3 vFxObj;\nuniform float uFxTime, uSeason, uNight, uCloudShadow, uRockDetail;\n' + NOISE);
    }
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n' + vertPars);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + fragPars);
    for (const [anchor, code, where] of vert) {
      const a = `#include <${anchor}>`;
      shader.vertexShader = shader.vertexShader.replace(a, where === 'before' ? code + '\n' + a : a + '\n' + code);
    }
    for (const [anchor, code, where] of frag) {
      const a = `#include <${anchor}>`;
      shader.fragmentShader = shader.fragmentShader.replace(a, where === 'before' ? code + '\n' + a : a + '\n' + code);
    }
  };
  material.customProgramCacheKey = () => (prevKey ? prevKey.call(material) : '') + '|' + key;
  material.needsUpdate = true;
  return material;
}

// world-space up-facing factor of the shaded normal (view → world via the transposed rotation)
const WORLD_UP = 'float fxUp = (vec4(normal, 0.0) * viewMatrix).y;';

/**
 * Seasons. kind: 'foliage' (trees, grass: green → autumn colours, snow on top in winter),
 * 'ground' (terrain: dry autumn grass, snow cover), 'rock' (snow caps).
 */
export function addSeason(material, kind) {
  const code = {
    foliage: /* glsl */`
      {
        ${WORLD_UP}
        vec3 c = diffuseColor.rgb;
        float leaf = smoothstep(0.01, 0.08, c.g - max(c.r, c.b * 1.1));
        float n = fxNoise(floor(vFxWorld * 0.35) + 0.5);
        vec3 autumn = mix(vec3(0.85, 0.32, 0.06), vec3(0.95, 0.68, 0.12), n);
        autumn = mix(autumn, vec3(0.62, 0.12, 0.05), step(0.82, n));
        float lum = dot(c, vec3(0.3, 0.6, 0.1));
        vec3 a = mix(c, autumn * (0.55 + lum * 1.6), leaf * step(0.5, uSeason) * step(uSeason, 1.5));
        float snow = smoothstep(0.15, 0.55, fxUp + (fxNoise(vFxWorld * 1.7) - 0.5) * 0.5);
        vec3 w = mix(mix(c, vec3(dot(c, vec3(0.33))) * vec3(0.8, 0.85, 0.8), leaf * 0.6), vec3(0.93, 0.95, 1.0), snow);
        diffuseColor.rgb = uSeason > 1.5 ? w : a;
      }`,
    ground: /* glsl */`
      {
        ${WORLD_UP}
        vec3 c = diffuseColor.rgb;
        float green = smoothstep(0.0, 0.06, c.g - c.r);
        float n = fxFbm(vFxWorld * 0.06);
        vec3 dry = mix(vec3(0.55, 0.45, 0.2), vec3(0.62, 0.38, 0.14), n) * (0.6 + dot(c, vec3(0.33)));
        vec3 a = mix(c, dry, green * 0.75);
        float snow = smoothstep(0.55, 0.8, fxUp) * smoothstep(0.25, 0.45, n + 0.2);
        vec3 w = mix(c, vec3(0.92, 0.94, 0.98) * (0.92 + n * 0.1), max(snow, green * 0.85));
        diffuseColor.rgb = uSeason > 1.5 ? w : (uSeason > 0.5 ? a : c);
      }`,
    rock: /* glsl */`
      {
        ${WORLD_UP}
        float snow = smoothstep(0.45, 0.75, fxUp + (fxNoise(vFxWorld * 0.9) - 0.5) * 0.4);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 1.0), snow * step(1.5, uSeason));
      }`,
  }[kind];
  return patch(material, 'season-' + kind, { frag: [['emissivemap_fragment', code, 'before']] });
}

/** Rust streaks and dirt at the bottom of painted steel (supports). */
export function addRust(material) {
  return patch(material, 'rust', {
    frag: [['emissivemap_fragment', /* glsl */`
      {
        float streak = fxNoise(vec3(vFxWorld.x * 2.5, vFxWorld.y * 0.18, vFxWorld.z * 2.5));
        float spots = fxFbm(vFxWorld * 0.9);
        float low = 1.0 - smoothstep(0.0, 3.5, vFxWorld.y);
        float rust = smoothstep(0.62, 0.9, streak * 0.6 + spots * 0.55) + low * 0.55;
        vec3 rc = mix(vec3(0.45, 0.22, 0.1), vec3(0.62, 0.36, 0.16), spots);
        diffuseColor.rgb = mix(diffuseColor.rgb, rc, clamp(rust, 0.0, 0.75));
      }`, 'before']],
  });
}

/**
 * Rock surface: procedural bump (normal perturbation from world-space noise), strata colour
 * variation and moss on the upward faces.
 */
export function addRockDetail(material, { moss = true, scale = 1 } = {}) {
  return patch(material, 'rock-' + moss + scale, {
    frag: [
      ['emissivemap_fragment', /* glsl */`
        {
          vec3 wp = vFxWorld * ${(0.8 * scale).toFixed(3)};
          float n = fxFbm(wp);
          float strata = fxNoise(vec3(wp.x * 0.2, wp.y * 3.0, wp.z * 0.2));
          diffuseColor.rgb *= mix(1.0, 0.78 + n * 0.4 + strata * 0.12, uRockDetail);
          ${moss ? `${WORLD_UP}
          float m = smoothstep(0.35, 0.8, fxUp + (fxFbm(wp * 1.7) - 0.5) * 0.7) * (1.0 - step(1.5, uSeason));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.36, 0.12) * (0.7 + n * 0.5), m * 0.75 * uRockDetail);` : ''}
        }`, 'before'],
      ['normal_fragment_maps', /* glsl */`
        if (uRockDetail > 0.0) {
          vec3 wp = vFxWorld * ${(1.6 * scale).toFixed(3)};
          float e = 0.12;
          float h0 = fxFbm(wp);
          vec3 g = vec3(fxFbm(wp + vec3(e, 0, 0)) - h0, fxFbm(wp + vec3(0, e, 0)) - h0, fxFbm(wp + vec3(0, 0, e)) - h0) / e;
          vec3 gv = (viewMatrix * vec4(g, 0.0)).xyz;
          normal = normalize(normal - (gv - dot(gv, normal) * normal) * 0.55 * uRockDetail);
        }`, 'after'],
    ],
  });
}

/** Large soft cloud shadows drifting over the ground with the wind. */
export function addCloudShadows(material) {
  return patch(material, 'cloudshadow', {
    frag: [['emissivemap_fragment', /* glsl */`
      {
        vec2 q = vFxWorld.xz * 0.0045 + vec2(uFxTime * 0.011, uFxTime * 0.0045);
        float c = fxFbm(vec3(q, 0.5));
        float sh = smoothstep(0.5, 0.68, c) * uCloudShadow * (1.0 - uNight);
        diffuseColor.rgb *= 1.0 - sh * 0.38;
      }`, 'before']],
  });
}

/** Bark: vertical ridges on brown trunk-coloured surfaces (normal perturbation only). */
export function addBark(material) {
  return patch(material, 'bark', {
    frag: [['normal_fragment_maps', /* glsl */`
      {
        vec3 c = diffuseColor.rgb;
        float bark = step(c.b + 0.04, c.g) * step(c.g + 0.02, c.r) * step(dot(c, vec3(0.33)), 0.42) * step(c.g, c.r * 0.9);
        if (bark > 0.5 && uRockDetail > 0.0) {
          vec3 wp = vFxWorld * vec3(6.0, 0.7, 6.0);
          float e = 0.1;
          float h0 = fxNoise(wp);
          vec3 g = vec3(fxNoise(wp + vec3(e, 0, 0)) - h0, 0.0, fxNoise(wp + vec3(0, 0, e)) - h0) / e;
          vec3 gv = (viewMatrix * vec4(g, 0.0)).xyz;
          normal = normalize(normal - (gv - dot(gv, normal) * normal) * 0.5);
          diffuseColor.rgb *= 0.8 + h0 * 0.35;
        }
      }`, 'after']],
  });
}
