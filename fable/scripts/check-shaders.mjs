// Проверка шейдеров без браузера. WebGL подменяется заглушкой: three.js сам
// собирает итоговые тексты шейдеров для каждого материала сцены, а мы
// компилируем их настоящим компилятором GLSL (glslang).
// Запуск: npm run shaders
import { createRequire } from 'module';
import * as THREE from 'three';
import { buildScene } from './scene.mjs';

const require = createRequire(import.meta.url);
// модуль emscripten сам «thenable»: без удаления then await зациклится
const glslang = await new Promise((resolve) =>
  require('@webgpu/glslang/dist/node-devel/glslang.js')().then((g) => {
    delete g.then;
    resolve(g);
  }),
);

// ---------- заглушка WebGL2 ----------
const sources = [];
let currentShaderType = 0;
const VERTEX_SHADER = 0x8b31;
const gl = new Proxy(
  {
    canvas: null,
    drawingBufferWidth: 1000,
    drawingBufferHeight: 1000,
    getContextAttributes: () => ({ alpha: true, antialias: true, depth: true, stencil: false }),
    getExtension: (name) => (/multiview|multi_draw|provoking|compressed|parallel/i.test(name) ? null : {}),
    getParameter: (p) => {
      if (p === 0x1f02) return 'WebGL 2.0 (mock)'; // VERSION
      if (p === 0x8b8c) return 'WebGL GLSL ES 3.00 (mock)'; // SHADING_LANGUAGE_VERSION
      if (p === 0x0c10 || p === 0x0ba2) return new Int32Array([0, 0, 1000, 1000]); // SCISSOR_BOX, VIEWPORT
      if (p === 0x0d3a) return new Int32Array([8192, 8192]); // MAX_VIEWPORT_DIMS
      return 16;
    },
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    createShader: (type) => ({ type }),
    shaderSource: (shader, src) => sources.push({ type: shader.type, src }),
    getShaderParameter: () => true,
    getProgramParameter: (prog, p) => (p === 0x8b82 || p === 0x8b81 ? true : 0), // LINK_STATUS, VALIDATE: ок; активных uniform — 0
    getShaderInfoLog: () => '',
    getProgramInfoLog: () => '',
    checkFramebufferStatus: () => 0x8cd5,
    getError: () => 0,
    isContextLost: () => false,
    getSupportedExtensions: () => [],
    getUniformBlockIndex: () => 0,
    getActiveUniformBlockParameter: () => 0,
  },
  { get: (t, k) => (k in t ? t[k] : typeof k === 'string' && /^[A-Z0-9_]+$/.test(k) ? glConst(k) : () => ({})) },
);
function glConst(name) {
  // значения констант не важны, кроме типов шейдеров
  if (name === 'VERTEX_SHADER') return VERTEX_SHADER;
  if (name === 'FRAGMENT_SHADER') return 0x8b30;
  if (name === 'VERSION') return 0x1f02;
  if (name === 'SHADING_LANGUAGE_VERSION') return 0x8b8c;
  if (name === 'SCISSOR_BOX') return 0x0c10;
  if (name === 'VIEWPORT') return 0x0ba2;
  if (name === 'MAX_VIEWPORT_DIMS') return 0x0d3a;
  if (name === 'LINK_STATUS') return 0x8b82;
  if (name === 'VALIDATE_STATUS') return 0x8b81;
  if (name === 'FRAMEBUFFER_COMPLETE') return 0x8cd5;
  let h = 7;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) & 0xffff;
  return 0x10000 + h;
}
const canvas = { width: 1000, height: 1000, style: {}, addEventListener() {}, removeEventListener() {}, getContext: () => gl };
gl.canvas = canvas;
globalThis.self ??= globalThis;

// ---------- перевод GLSL ES 3.00 в форму, которую принимает glslang ----------
function adapt(src, isVertex) {
  let out = src.replace('#version 300 es', '#version 310 es');
  out = out.replace(/^#define attribute in$/m, '').replace(/^#define varying (in|out)$/m, '');
  let loc = 1;
  let bind = 0;
  let depth = 0;
  const lines = out.split('\n').map((line) => {
    const code = line.replace(/\/\/.*$/, '');
    const atTop = depth === 0;
    for (const ch of code) {
      if (ch === '{' || ch === '(') depth++;
      else if (ch === '}' || ch === ')') depth--;
    }
    if (!atTop || /^\s*#/.test(line)) return line;
    let l = line.replace(/^(\s*)attribute\b/, '$1in').replace(/^(\s*)varying\b/, isVertex ? '$1out' : '$1in');
    if (/^\s*layout\s*\(/.test(l)) return l;
    if (/^\s*(flat\s+)?(in|out)\s+[\w\s]+\w(\s*\[[^\]]*\])?\s*;/.test(l)) {
      const n = loc;
      loc += 4;
      return l.replace(/^(\s*)/, `$1layout(location = ${n}) `);
    }
    const u = /^\s*uniform\s+(.*);\s*$/.exec(l);
    if (u) {
      const b = bind++;
      if (/sampler/.test(u[1])) return `layout(binding = ${b}) uniform ${u[1]};`;
      return `layout(binding = ${b}) uniform U${b}_ { ${u[1]}; };`;
    }
    return l;
  });
  return lines.join('\n').replace(/\baverage\b/g, 'average_').replace(/gl_VertexID/g, 'gl_VertexIndex').replace(/gl_InstanceID/g, 'gl_InstanceIndex');
}

// ---------- сцена ----------
console.log('creating renderer');
const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: true });
renderer.toneMapping = THREE.NeutralToneMapping;
let failures = 0;
let total = 0;
const seen = new Set();
function drain(label) {
  for (const s of sources.splice(0)) {
    if (seen.has(s.src)) continue;
    seen.add(s.src);
    total++;
    const isVertex = s.type === VERTEX_SHADER;
    try {
      glslang.compileGLSL(adapt(s.src, isVertex), isVertex ? 'vertex' : 'fragment', false);
    } catch (e) {
      failures++;
      const adapted = adapt(s.src, isVertex).split('\n');
      const name = (/#define SHADER_NAME (\S+)/.exec(s.src) || [])[1] || '?';
      console.log(`\n✗ ${label}: ${name} (${isVertex ? 'vertex' : 'fragment'})`);
      for (const m of String(e.message || e).split('\n')) {
        const r = /ERROR: \d+:(\d+): (.*)/.exec(m);
        if (r) console.log(`   строка ${r[1]}: ${r[2]}\n     > ${(adapted[r[1] - 1] || '').trim()}`);
      }
    }
  }
}

const origError = console.error;
console.error = (...a) => { if (!/WebGLProgram|WebGLState|WebGLRenderer: (Error|Context)/.test(String(a[0]))) origError(...a); };
for (const layout of ['extreme']) {
  const { scene, camera, game } = await buildScene(renderer, { layout, vignette: true });
  for (const [label, shadows, time] of [['день', false, 'day'], ['ночь', false, 'night'], ['тени', true, 'day']]) {
    game.setTime(time);
    game.applyShadows(shadows);
    game.update(1 / 72, false);
    console.log('compile', label); const t0 = Date.now(); renderer.compile(scene, camera); console.log('compiled', sources.length, 'sources in', Date.now() - t0, 'ms');
    drain(`${layout}/${label}`);
  }
}
console.log(failures ? `\nошибок: ${failures} из ${total} шейдеров` : `все ${total} шейдеров компилируются`);
process.exit(failures ? 1 : 0);
