import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Track } from '../track/track.js';
import { mulberry32 } from './noise.js';
import { colorize } from './colorize.js';
import { WATER_LEVEL } from './terrain.js';
import { addRockDetail, addSeason, fxUniforms } from './surfaceFx.js';

// Landmarks around the ride: canyon walls, rock arches and timber "head-choppers" close to the
// track, a cliff with a waterfall (spray + rainbow) feeding the lake, the river with two bridges,
// castle ruins, a drop tower, footpaths with tents and benches, deer and ducks.
// Must be built BEFORE the forest: it registers keep-out spots on the terrain.

const ni = (g) => (g.index ? g.toNonIndexed() : g);

const rockGeo = (rnd, detail = 1) => {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.78 + rnd() * 0.4;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  return ni(g);
};

function rockMaterial(color = 0x8d877e) {
  const m = new THREE.MeshLambertMaterial({ color, flatShading: true });
  addRockDetail(m, { moss: true });
  addSeason(m, 'rock');
  return m;
}

export class Landmarks {
  constructor(scene, { terrain, index, track, station }) {
    this.terrain = terrain;
    this.index = index;
    this.track = track;
    this.group = new THREE.Group();
    this.group.name = 'landmarks';
    scene.add(this.group);
    this.rnd = mulberry32(4242);
    this.rockMat = rockMaterial();
    this.woodMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    addSeason(this.woodMat, 'rock');
    this.animated = [];
    this.contact = [];   // contact-shadow blobs {x, z, r}
    this.ducks = null;

    this._canyon();
    this._arches();
    this._choppers();
    if (terrain.cliff) this._waterfall(terrain.cliff);
    if (terrain.river) this._river(terrain.river);
    this._ruins();
    this._dropTower();
    this._parkLife(station);
    this._deer();

    this.group.traverse((o) => {
      if (o.isMesh && !o.userData.noShadow) { o.castShadow = true; o.receiveShadow = true; }
    });
  }

  /** Smallest distance from any vertex of geo to the heartline (only checks up to 'limit'). */
  _clearance(geos, limit = 6) {
    let best = Infinity;
    const tp = this.track.pos;
    for (const geo of geos) {
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        this.index.forEachNear(x, z, limit, (k) => {
          const d = Math.hypot(x - tp[k * 3], y - tp[k * 3 + 1], z - tp[k * 3 + 2]);
          if (d < best) best = d;
          return true;
        });
      }
    }
    return best;
  }

  /** Spot near the park edge, `dmin..dmax` from the track, free of other features. */
  _findSpot(dmin, dmax, clear, tries = 400) {
    const t = this.terrain;
    for (let i = 0; i < tries; i++) {
      const a = this.rnd() * Math.PI * 2, r = this.rnd() * (t.parkRadius + 120);
      const x = t.cx + Math.cos(a) * r, z = t.cz + Math.sin(a) * r;
      const d = this.index.distance(x, z, dmax + 5);
      if (d < dmin || d > dmax) continue;
      if (t.blocked(x, z, clear)) continue;
      return { x, z, y: t.heightAt(x, z) };
    }
    return null;
  }

  // ------------------------------------------------------------------ close-to-track scenery
  _canyon() {
    const f = Track.tmpFrame();
    const parts = [];
    const side = new THREE.Vector3();
    for (const sec of this.track.tagged('canyon')) {
      for (let s = sec.s0 + 4; s < sec.s1 - 2; s += 4.5) {
        this.track.frameAt(s, f);
        side.set(f.right.x, 0, f.right.z).normalize();
        for (const sgn of [-1, 1]) {
          const off = 8.8 + this.rnd() * 1.6;
          const x = f.pos.x + side.x * off * sgn, z = f.pos.z + side.z * off * sgn;
          const g = this.terrain.heightAt(x, z);
          const h = 11 + this.rnd() * 9;
          const geo = rockGeo(this.rnd);
          geo.scale(3.2 + this.rnd() * 1.2, h * 0.5, 3.4 + this.rnd() * 1.5);
          geo.rotateY(this.rnd() * 3);
          geo.translate(x + side.x * sgn * 1.5, g + h * 0.42, z + side.z * sgn * 1.5);
          if (this._clearance([geo]) < 3.4) continue;
          parts.push(geo);
          if (this.rnd() < 0.5) {
            const top = rockGeo(this.rnd);
            top.scale(2.5, 1.6, 2.5);
            top.translate(x + side.x * sgn * 3, g + h * 0.85, z + side.z * sgn * 3);
            if (this._clearance([top]) >= 3.4) parts.push(top);
          }
          this.terrain.spots.push({ x, z, r: 5 });
        }
      }
    }
    if (parts.length) this.group.add(new THREE.Mesh(mergeGeometries(parts), this.rockMat));
  }

  /** Natural rock arches the train passes through (upright, low sections only). */
  _arches() {
    const f = Track.tmpFrame();
    const parts = [];
    const side = new THREE.Vector3();
    const spots = [];
    for (const sec of this.track.tagged('arch')) spots.push((sec.s0 + sec.s1) / 2);
    for (const sec of this.track.tagged('canyon')) spots.push(sec.s0 + (sec.s1 - sec.s0) * 0.7);
    for (const sec of this.track.tagged('chopper')) if (sec.s1 - sec.s0 > 150) spots.push(sec.s0 + (sec.s1 - sec.s0) * 0.3);
    for (const s of spots) {
      this.track.frameAt(s, f);
      const ground = this.terrain.heightAt(f.pos.x, f.pos.z);
      if (f.pos.y - ground > 10) continue;
      side.set(f.right.x, 0, f.right.z).normalize();
      const topY = f.pos.y + 4.4;
      const pil = [];
      for (const sgn of [-1, 1]) {
        const x = f.pos.x + side.x * 6 * sgn, z = f.pos.z + side.z * 6 * sgn;
        const g = this.terrain.heightAt(x, z);
        for (let y = g; y < topY + 1; y += 2.4) {
          const r = rockGeo(this.rnd);
          const w = 1.9 + this.rnd() * 0.5 - (y - g) * 0.02;
          r.scale(w, 1.6, w * 1.1);
          r.translate(x + side.x * sgn * 0.4, y + 1, z + side.z * sgn * 0.4);
          pil.push(r);
        }
        pil.push(new THREE.Vector3(x, topY + 1.2, z));
      }
      const a = pil.find((p) => p.isVector3), b = pil.filter((p) => p.isVector3)[1];
      const lintel = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        const p = new THREE.Vector3().lerpVectors(a, b, t);
        p.y += Math.sin(t * Math.PI) * 1.2;
        const r = rockGeo(this.rnd);
        r.scale(1.6, 1.25, 2.0);
        r.translate(p.x, p.y, p.z);
        lintel.push(r);
      }
      const arch = [...lintel, ...pil.filter((p) => !p.isVector3)];
      if (this._clearance(arch) < 3.2) continue;
      parts.push(...arch);
      this.terrain.spots.push({ x: f.pos.x, z: f.pos.z, r: 9 });
    }
    if (parts.length) this.group.add(new THREE.Mesh(mergeGeometries(parts), this.rockMat));
  }

  /** Timber gantries just over the riders' heads. */
  _choppers() {
    const f = Track.tmpFrame();
    const parts = [];
    const side = new THREE.Vector3();
    const wood = 0x7a5432, dark = 0x4a3220;
    for (const sec of this.track.tagged('chopper')) {
      const step = sec.s1 - sec.s0 > 150 ? 55 : 14;
      for (let s = sec.s0 + 6; s < sec.s1 - 6; s += step) {
        this.track.frameAt(s, f);
        if (f.up.y < 0.93) continue;
        const ground = this.terrain.heightAt(f.pos.x, f.pos.z);
        if (f.pos.y - ground > 11) continue;
        side.set(f.right.x, 0, f.right.z).normalize();
        const beamY = f.pos.y + f.up.y * 2.55;
        const yaw = Math.atan2(side.x, side.z);
        const posts = [];
        for (const sgn of [-1, 1]) {
          const x = f.pos.x + side.x * 3.7 * sgn, z = f.pos.z + side.z * 3.7 * sgn;
          const g = this.terrain.heightAt(x, z);
          const h = beamY + 0.4 - g;
          posts.push(colorize(new THREE.BoxGeometry(0.42, h, 0.42).translate(x, g + h / 2, z), wood));
        }
        const beam = new THREE.BoxGeometry(8.4, 0.42, 0.5);
        beam.rotateY(yaw - Math.PI / 2);
        beam.translate(f.pos.x, beamY + 0.21, f.pos.z);
        const gantry = [...posts, colorize(beam, dark)];
        if (this._clearance(gantry) < 2.4) continue;
        parts.push(...gantry);
        // diagonal braces
        for (const sgn of [-1, 1]) {
          const br = new THREE.BoxGeometry(2.0, 0.22, 0.22);
          br.rotateZ(sgn * 0.6);
          br.rotateY(yaw - Math.PI / 2);
          br.translate(f.pos.x + side.x * 2.9 * sgn, beamY - 0.45, f.pos.z + side.z * 2.9 * sgn);
          parts.push(colorize(br, wood));
        }
      }
    }
    if (parts.length) this.group.add(new THREE.Mesh(mergeGeometries(parts), this.woodMat));
  }

  // ------------------------------------------------------------------ waterfall + spray + rainbow
  _waterfall(c) {
    const t = this.terrain;
    // rock face around the lip
    const parts = [];
    for (let i = 0; i < 26; i++) {
      const a = Math.atan2(-c.dirZ, -c.dirX) + (this.rnd() - 0.5) * 2.4;
      const rr = 4 + this.rnd() * 18;
      const x = c.lipX + Math.cos(a) * rr * 0.6 - c.dirX * 3, z = c.lipZ + Math.sin(a) * rr * 0.6 - c.dirZ * 3;
      const y = t.heightAt(x, z);
      const g = rockGeo(this.rnd);
      const sc = 3 + this.rnd() * 5;
      g.scale(sc, sc * (0.8 + this.rnd() * 0.8), sc);
      g.translate(x, y - sc * 0.2, z);
      parts.push(g);
    }
    this.group.add(new THREE.Mesh(mergeGeometries(parts), this.rockMat));

    const top = t.heightAt(c.lipX, c.lipZ) + 1.5;
    const bottom = WATER_LEVEL;
    const H = top - bottom;
    this.waterfallInfo = { x: c.lipX + c.dirX * 3, y: bottom, z: c.lipZ + c.dirZ * 3, top };
    // falling sheet: a bent ribbon leaning out from the lip
    const W = 7, segsY = 24;
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= segsY; j++) {
      const v = j / segsY;
      const out = 1.2 + Math.pow(v, 1.6) * 4.5;
      for (let i = 0; i <= 6; i++) {
        const u = i / 6;
        const lat = (u - 0.5) * W * (1 + v * 0.25);
        pos.push(c.lipX + c.dirX * out - c.dirZ * lat, top - v * H, c.lipZ + c.dirZ * out + c.dirX * lat);
        uv.push(u, v);
        if (i < 6 && j < segsY) {
          const a = j * 7 + i;
          idx.push(a, a + 7, a + 1, a + 1, a + 7, a + 8);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const fall = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: fxUniforms.uFxTime, uTint: { value: new THREE.Color(1, 1, 1) } }]),
      vertexShader: /* glsl */`
        #include <fog_pars_vertex>
        varying vec2 vUv;
        void main() { vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <common>
        #include <fog_pars_fragment>
        uniform float uTime; uniform vec3 uTint;
        varying vec2 vUv;
        float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          vec2 q = vec2(vUv.x * 9.0, vUv.y * 3.0 - uTime * 2.6);
          float s = n(q) * 0.6 + n(q * 2.7 + 3.0) * 0.4;
          float edge = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
          float a = (0.45 + s * 0.5) * edge * (1.0 - smoothstep(0.9, 1.0, vUv.y) * 0.5);
          vec3 col = mix(vec3(0.62, 0.78, 0.86), vec3(1.0), s) * uTint;
          gl_FragColor = vec4(col, a);
          #include <fog_fragment>
        }`,
    }));
    fall.userData.noShadow = true;
    fall.renderOrder = 2;
    this.group.add(fall);
    this.waterfallMat = fall.material;

    // spray: soft sprites rising and fading at the plunge pool
    const N = 70;
    const sp = new Float32Array(N * 3), ph = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      sp[i * 3] = (this.rnd() - 0.5) * 9; sp[i * 3 + 1] = 0; sp[i * 3 + 2] = (this.rnd() - 0.5) * 6;
      ph[i] = this.rnd();
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    sg.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
    const spray = new THREE.Points(sg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false,
      uniforms: { uTime: fxUniforms.uFxTime, uTint: this.waterfallMat.uniforms.uTint },
      vertexShader: /* glsl */`
        attribute float aPhase; uniform float uTime; varying float vA;
        void main() {
          float t = fract(aPhase + uTime * 0.25);
          vec3 p = position * (0.6 + t * 1.2); p.y += t * 7.0;
          vA = sin(t * 3.14159) * 0.35;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (180.0 + t * 260.0) / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uTint; varying float vA;
        void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(uTint * 0.95, vA * smoothstep(0.5, 0.0, d)); }`,
    }));
    const wf = this.waterfallInfo;
    spray.position.set(wf.x + c.dirX * 2, WATER_LEVEL, wf.z + c.dirZ * 2);
    spray.userData.noShadow = true;
    spray.frustumCulled = false;
    this.group.add(spray);

    // rainbow arc in the spray
    const rb = new THREE.Mesh(new THREE.RingGeometry(9, 11.5, 48, 1, 0, Math.PI), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uStrength: { value: 0.35 } },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`
        uniform float uStrength; varying vec2 vP;
        vec3 spectrum(float t) { return clamp(vec3(abs(t * 6.0 - 3.0) - 1.0, 2.0 - abs(t * 6.0 - 2.0), 2.0 - abs(t * 6.0 - 4.0)), 0.0, 1.0); }
        void main() {
          float r = (length(vP) - 9.0) / 2.5;
          float a = smoothstep(0.0, 0.15, r) * smoothstep(1.0, 0.85, r) * smoothstep(0.0, 4.0, vP.y);
          gl_FragColor = vec4(spectrum(1.0 - r) * a * uStrength, 1.0);
        }`,
    }));
    rb.position.set(wf.x + c.dirX * 7, WATER_LEVEL, wf.z + c.dirZ * 7);
    rb.rotation.y = Math.atan2(c.dirX, c.dirZ);
    rb.userData.noShadow = true;
    this.rainbow = rb;
    this.group.add(rb);
  }

  // ------------------------------------------------------------------ river + bridges
  _river(P) {
    const W = 6.8;
    const pos = [], uv = [], idx = [];
    let along = 0;
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
      const nx = -dz / l, nz = dx / l;
      if (i > 0) along += Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z);
      pos.push(P[i].x + nx * W, WATER_LEVEL + 0.02, P[i].z + nz * W, P[i].x - nx * W, WATER_LEVEL + 0.02, P[i].z - nz * W);
      uv.push(0, along, 1, along);
      if (i < P.length - 1) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    this.riverMat = new THREE.ShaderMaterial({
      transparent: true, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uTime: fxUniforms.uFxTime, uSeason: fxUniforms.uSeason,
        uSky: { value: new THREE.Color(0xbfd6ea) }, uDeep: { value: new THREE.Color(0x1d5a6c) },
      }]),
      vertexShader: /* glsl */`
        #include <fog_pars_vertex>
        varying vec2 vUv; varying vec3 vW;
        void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <common>
        #include <fog_pars_fragment>
        uniform float uTime, uSeason; uniform vec3 uSky, uDeep;
        varying vec2 vUv; varying vec3 vW;
        void main() {
          float f = sin(vUv.y * 0.9 - uTime * 2.2 + sin(vUv.x * 6.0) * 1.5) * 0.5 + 0.5;
          float g = sin(vUv.y * 2.3 - uTime * 3.1 + vUv.x * 4.0) * 0.5 + 0.5;
          vec3 V = normalize(cameraPosition - vW);
          float fres = 0.04 + 0.96 * pow(1.0 - V.y, 4.0);
          vec3 col = mix(uDeep, uSky, clamp(fres + (f * g) * 0.15, 0.0, 1.0));
          float edge = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
          col = mix(col, vec3(0.9, 0.95, 1.0), (1.0 - edge) * 0.35 * (0.5 + 0.5 * f));
          if (uSeason > 1.5) col = mix(vec3(0.82, 0.9, 0.96), vec3(0.95, 0.97, 1.0), f * 0.3);
          gl_FragColor = vec4(col, 0.9);
          #include <fog_fragment>
        }`,
    });
    const river = new THREE.Mesh(geo, this.riverMat);
    river.userData.noShadow = true;
    river.receiveShadow = true;
    this.group.add(river);

    // stone arch bridge + wooden footbridge
    const stone = [], wood = [];
    const bridgeAt = (i, kind) => {
      const a = P[i - 1], b = P[i + 1], p = P[i];
      const ang = Math.atan2(b.x - a.x, b.z - a.z);
      const len = 24;
      if (kind === 'stone') {
        for (let k = 0; k <= 12; k++) {
          const t = k / 12 - 0.5;
          const y = WATER_LEVEL + 2.4 + Math.cos(t * Math.PI) * 1.6;
          const g = new THREE.BoxGeometry(len / 12 + 0.1, 0.8, 4);
          g.translate(t * len, y, 0);
          stone.push(g);
          const arch = new THREE.BoxGeometry(len / 12 + 0.1, 0.6, 4.2);
          arch.translate(t * len, y - 0.8 - Math.max(0, 1.6 - Math.abs(t) * 6), 0);
          if (Math.abs(t) > 0.3) stone.push(arch);
        }
        for (const sx of [-1, 1]) {
          const rail = new THREE.BoxGeometry(len, 0.6, 0.35);
          rail.translate(0, WATER_LEVEL + 4.6, sx * 1.9);
          stone.push(rail);
        }
        const all = mergeGeometries(stone.splice(0).map(ni));
        all.rotateY(ang + Math.PI / 2);
        all.translate(p.x, 0, p.z);
        stone.push(colorize(all, 0x9c958a));
      } else {
        for (let k = 0; k < 14; k++) {
          const t = k / 13 - 0.5;
          const g = new THREE.BoxGeometry(len / 14, 0.15, 2.4);
          g.translate(t * len, WATER_LEVEL + 1.6 + Math.cos(t * Math.PI) * 0.6, 0);
          wood.push(colorize(g, 0x8a6038));
        }
        for (const sx of [-1, 1]) for (let k = 0; k < 5; k++) {
          const t = k / 4 - 0.5;
          const post = new THREE.BoxGeometry(0.15, 2.2, 0.15);
          post.translate(t * len, WATER_LEVEL + 1.6, sx * 1.15);
          wood.push(colorize(post, 0x6a4628));
        }
        const all = mergeGeometries(wood.splice(0));
        all.rotateY(ang + Math.PI / 2);
        all.translate(p.x, 0, p.z);
        wood.push(all);
      }
    };
    if (P.length > 30) { bridgeAt(Math.min(P.length - 2, 26), 'stone'); bridgeAt(9, 'wood'); }
    if (stone.length) this.group.add(new THREE.Mesh(stone[0], this.woodMat));
    if (wood.length) this.group.add(new THREE.Mesh(wood[0], this.woodMat));

    // ducks on the lake and the river mouth
    const L = this.terrain.lake;
    const duck = mergeGeometries([
      colorize(new THREE.SphereGeometry(0.28, 8, 6).scale(1.3, 0.75, 0.9).toNonIndexed(), 0x7a6a50),
      colorize(new THREE.SphereGeometry(0.14, 8, 6).translate(0.32, 0.22, 0).toNonIndexed(), 0x2f6b3a),
      colorize(new THREE.ConeGeometry(0.05, 0.14, 5).rotateZ(-Math.PI / 2).translate(0.48, 0.2, 0).toNonIndexed(), 0xe0a020),
    ]);
    const count = 12;
    const mesh = new THREE.InstancedMesh(duck, new THREE.MeshLambertMaterial({ vertexColors: true }), count);
    mesh.frustumCulled = false;
    this.ducks = { mesh, list: [] };
    for (let i = 0; i < count; i++) {
      this.ducks.list.push({ cx: L.x + (this.rnd() - 0.5) * L.r, cz: L.z + (this.rnd() - 0.5) * L.r, r: 3 + this.rnd() * 9, w: (this.rnd() < 0.5 ? -1 : 1) * (0.05 + this.rnd() * 0.06), a: this.rnd() * 6 });
    }
    this.group.add(mesh);
  }

  // ------------------------------------------------------------------ ruins, drop tower
  _ruins() {
    const s = this._findSpot(55, 140, 18);
    if (!s) return;
    this.terrain.spots.push({ x: s.x, z: s.z, r: 16 });
    const parts = [];
    const stoneC = [0x8e887c, 0x9b9488, 0x7f7a70];
    // broken round tower: rings of blocks, missing blocks near the top
    for (let ring = 0; ring < 14; ring++) {
      const n = 16;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + (ring % 2) * 0.2;
        const broken = ring > 6 + Math.sin(a * 2 + 1) * 3 + this.rnd() * 2;
        if (broken) continue;
        const g = new THREE.BoxGeometry(1.5, 0.9, 0.9);
        g.rotateY(-a);
        g.translate(s.x + Math.cos(a) * 3.2, s.y + ring * 0.92 + 0.4, s.z + Math.sin(a) * 3.2);
        parts.push(colorize(g, stoneC[(ring + k) % 3]));
      }
    }
    // crumbling walls with an arched window
    for (const [dx, dz, ang, len] of [[9, 2, 0.3, 12], [-6, 8, 1.6, 9], [3, -9, 2.6, 7]]) {
      const h = 3 + this.rnd() * 3;
      for (let k = 0; k < len; k++) for (let y = 0; y < h; y++) {
        if (y > h - 1 - Math.abs(Math.sin(k * 0.8)) * 2) continue;
        const g = new THREE.BoxGeometry(1.0, 0.85, 0.8);
        g.translate(k - len / 2, y * 0.87 + 0.42, 0);
        g.rotateY(ang);
        g.translate(s.x + dx, this.terrain.heightAt(s.x + dx, s.z + dz), s.z + dz);
        parts.push(colorize(g, stoneC[(k + y) % 3]));
      }
    }
    const m = new THREE.MeshLambertMaterial({ vertexColors: true });
    addRockDetail(m, { moss: true, scale: 1.6 });
    addSeason(m, 'rock');
    this.group.add(new THREE.Mesh(mergeGeometries(parts), m));
    this.contact.push({ x: s.x, z: s.z, r: 6 });
  }

  _dropTower() {
    const s = this._findSpot(70, 170, 20);
    if (!s) return;
    this.terrain.spots.push({ x: s.x, z: s.z, r: 14 });
    const H = 58;
    const parts = [];
    parts.push(colorize(new THREE.CylinderGeometry(1.1, 1.4, H, 10).translate(0, H / 2, 0), 0xd23a26));
    for (let y = 4; y < H; y += 4) parts.push(colorize(new THREE.TorusGeometry(1.25, 0.08, 4, 12).rotateX(Math.PI / 2).translate(0, y, 0), 0xe8e8e8));
    parts.push(colorize(new THREE.ConeGeometry(1.8, 3.5, 10).translate(0, H + 1.7, 0), 0xffc21a));
    parts.push(colorize(new THREE.CylinderGeometry(4.5, 5, 0.8, 16).translate(0, 0.4, 0), 0x9a978f));
    const tower = new THREE.Mesh(mergeGeometries(parts.map(ni)), new THREE.MeshLambertMaterial({ vertexColors: true }));
    tower.position.set(s.x, s.y, s.z);
    this.group.add(tower);
    // gondola ring with seats, animated on the CPU (one object)
    const ring = [colorize(new THREE.TorusGeometry(2.4, 0.35, 6, 20).rotateX(Math.PI / 2), 0x1f8fff)];
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      ring.push(colorize(new THREE.BoxGeometry(0.6, 1.0, 0.5).translate(Math.cos(a) * 2.7, -0.5, Math.sin(a) * 2.7), 0xffc21a));
    }
    const gondola = new THREE.Mesh(mergeGeometries(ring.map(ni)), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x000000 }));
    gondola.position.set(s.x, s.y + 3, s.z);
    this.group.add(gondola);
    this.tower = { gondola, base: s.y + 3, top: s.y + H - 4, t: 0, mat: gondola.material };
    this.contact.push({ x: s.x, z: s.z, r: 6 });
  }

  // ------------------------------------------------------------------ paths, tents, benches
  _parkLife(station) {
    const t = this.terrain;
    const st = station.avoid;
    const parts = [];
    const pathParts = [];
    const ribbon = (pts, w) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz);
        const n = Math.max(1, Math.round(l / 3));
        for (let k = 0; k < n; k++) {
          const x = a.x + dx * (k + 0.5) / n, z = a.z + dz * (k + 0.5) / n;
          const g = new THREE.PlaneGeometry(l / n + 0.4, w, 1, 1);
          g.rotateX(-Math.PI / 2);
          g.rotateY(-Math.atan2(dz, dx));
          g.translate(x, t.heightAt(x, z) + 0.06, z);
          pathParts.push(colorize(g, 0xa58e66));
        }
      }
    };
    // path from the station to the lake shore (skipped if it would cross low track)
    if (t.lake) {
      const a = { x: st.x - st.hx - 3, z: st.z };
      const dx = t.lake.x - a.x, dz = t.lake.z - a.z, l = Math.hypot(dx, dz);
      const b = { x: t.lake.x - (dx / l) * (t.lake.r * 1.25), z: t.lake.z - (dz / l) * (t.lake.r * 1.25) };
      let ok = l < 600;
      for (let k = 1; k < 40 && ok; k++) {
        const x = a.x + (b.x - a.x) * k / 40, z = a.z + (b.z - a.z) * k / 40;
        this.index.forEachNear(x, z, 3, (i) => { if (this.track.pos[i * 3 + 1] < 7) ok = false; return ok; });
      }
      if (ok) {
        const mid = { x: (a.x + b.x) / 2 + (this.rnd() - 0.5) * 20, z: (a.z + b.z) / 2 + (this.rnd() - 0.5) * 20 };
        ribbon([a, mid, b], 2.6);
        // benches along the path
        for (const p of [mid, b]) {
          const g = new THREE.BoxGeometry(1.8, 0.1, 0.5).translate(0, 0.5, 0);
          const back = new THREE.BoxGeometry(1.8, 0.5, 0.08).translate(0, 0.8, -0.22);
          const legs = [-0.7, 0.7].map((x) => new THREE.BoxGeometry(0.08, 0.5, 0.45).translate(x, 0.25, 0));
          const bench = mergeGeometries([g, back, ...legs].map(ni));
          bench.rotateY(this.rnd() * 6);
          bench.translate(p.x + 2.4, t.heightAt(p.x + 2.4, p.z), p.z);
          parts.push(colorize(bench, 0x7a5432));
        }
      }
    }
    // striped tents and kiosks beside the station
    const colors = [0xd23a26, 0x1f8fff, 0xffc21a, 0x2fbf71];
    let n = 0;
    for (let k = 0; k < 10 && n < 5; k++) {
      const x = st.x - st.hx - 10 - this.rnd() * 18, z = st.z + (this.rnd() - 0.5) * st.hz * 1.6;
      if (this.index.distance(x, z, 8) < 8 || t.blocked(x, z, 4)) continue;
      const y = t.heightAt(x, z);
      const c = colors[n % 4];
      const tent = [];
      for (let s = 0; s < 8; s++) {
        const seg = new THREE.ConeGeometry(3, 2.2, 8, 1, true, (s / 8) * Math.PI * 2, Math.PI / 4).translate(0, 3.6, 0);
        tent.push(colorize(seg.toNonIndexed(), s % 2 ? 0xf6f1e6 : c));
      }
      tent.push(colorize(new THREE.CylinderGeometry(2.9, 2.9, 2.5, 8, 1, true).translate(0, 1.25, 0).toNonIndexed(), 0xf6f1e6));
      tent.push(colorize(new THREE.BoxGeometry(2.2, 1.0, 0.6).translate(0, 0.5, 2.6).toNonIndexed(), 0x8a6038));
      const g = mergeGeometries(tent);
      g.rotateY(this.rnd() * 6);
      g.translate(x, y, z);
      parts.push(g);
      t.spots.push({ x, z, r: 4.5 });
      this.contact.push({ x, z, r: 3.5 });
      n++;
    }
    if (pathParts.length) {
      const pm = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      addSeason(pm, 'rock');
      const pathMesh = new THREE.Mesh(mergeGeometries(pathParts), pm);
      pathMesh.userData.noShadow = true;
      pathMesh.receiveShadow = true;
      this.group.add(pathMesh);
    }
    if (parts.length) {
      const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
      addSeason(m, 'rock');
      this.group.add(new THREE.Mesh(mergeGeometries(parts), m));
    }
  }

  // ------------------------------------------------------------------ deer
  _deer() {
    const body = [];
    const brown = 0x8a5a32, light = 0xc89a6a, dark = 0x3a2616;
    body.push(colorize(new THREE.BoxGeometry(0.5, 0.55, 1.25).translate(0, 1.05, 0).toNonIndexed(), brown));
    body.push(colorize(new THREE.BoxGeometry(0.42, 0.2, 0.3).translate(0, 0.86, -0.55).toNonIndexed(), light));
    for (const [x, z] of [[-0.17, 0.5], [0.17, 0.5], [-0.17, -0.5], [0.17, -0.5]]) {
      body.push(colorize(new THREE.BoxGeometry(0.1, 0.8, 0.1).translate(x, 0.42, z).toNonIndexed(), brown));
    }
    // neck + head tagged with aHead = 1 so the shader can bob them
    const head = [
      colorize(new THREE.BoxGeometry(0.22, 0.6, 0.24).rotateX(-0.5).translate(0, 1.45, 0.6).toNonIndexed(), brown),
      colorize(new THREE.BoxGeometry(0.24, 0.26, 0.5).translate(0, 1.72, 0.85).toNonIndexed(), brown),
      colorize(new THREE.BoxGeometry(0.06, 0.4, 0.06).rotateZ(0.4).translate(-0.12, 2.0, 0.75).toNonIndexed(), dark),
      colorize(new THREE.BoxGeometry(0.06, 0.4, 0.06).rotateZ(-0.4).translate(0.12, 2.0, 0.75).toNonIndexed(), dark),
    ];
    const geo = mergeGeometries([...body, ...head]);
    const nb = body.reduce((a, g) => a + g.attributes.position.count, 0);
    const aHead = new Float32Array(geo.attributes.position.count);
    aHead.fill(1, nb);
    geo.setAttribute('aHead', new THREE.BufferAttribute(aHead, 1));
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = fxUniforms.uFxTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aHead;\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
          float graze = smoothstep(0.2, 0.8, sin(uTime * 0.35 + ph) * 0.5 + 0.5);
          if (aHead > 0.5) {
            vec3 pivot = vec3(0.0, 1.2, 0.45);
            float a = graze * 1.1 + sin(uTime * 2.0 + ph) * 0.04;
            vec3 q = transformed - pivot;
            transformed = pivot + vec3(q.x, q.y * cos(a) - q.z * sin(a), q.y * sin(a) + q.z * cos(a));
          }`);
    };
    mat.customProgramCacheKey = () => 'deer';
    const list = [];
    for (let herd = 0; herd < 4; herd++) {
      const s = this._findSpot(35, 130, 4, 200);
      if (!s) continue;
      const n = 2 + Math.floor(this.rnd() * 3);
      for (let k = 0; k < n; k++) {
        const x = s.x + (this.rnd() - 0.5) * 10, z = s.z + (this.rnd() - 0.5) * 10;
        if (this.terrain.blocked(x, z)) continue;
        list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, this.terrain.heightAt(x, z), z),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.rnd() * 6.28), new THREE.Vector3(1, 1, 1).multiplyScalar(0.9 + this.rnd() * 0.25)));
      }
    }
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    this.group.add(mesh);
  }

  // ------------------------------------------------------------------ per frame
  applyPreset(p) {
    if (this.waterfallMat) this.waterfallMat.uniforms.uTint.value.set(p.cloudLit).lerp(new THREE.Color(1, 1, 1), 0.5);
    if (this.rainbow) this.rainbow.visible = !p.night;
    if (this.riverMat) this.riverMat.uniforms.uSky.value.set(p.skyHorizon);
    if (this.tower) this.tower.mat.emissive.set(p.night ? 0x332200 : 0x000000);
  }

  update(dt) {
    if (this.tower) {
      // drop-tower cycle: slow lift, pause, free fall, brake, pause
      const T = this.tower;
      T.t = (T.t + dt) % 22;
      const t = T.t;
      let k;
      if (t < 9) k = t / 9;
      else if (t < 12) k = 1;
      else if (t < 13.6) { const u = (t - 12) / 1.6; k = 1 - u * u * 0.85; }
      else if (t < 15) k = 0.15 * (1 - (t - 13.6) / 1.4);
      else k = 0;
      T.gondola.position.y = T.base + (T.top - T.base) * k;
      T.gondola.rotation.y += dt * (t < 9 ? 0.2 : 0);
      T.gondola.updateMatrix();
      T.gondola.matrixWorldNeedsUpdate = true;
    }
    if (this.ducks) {
      const m = this.ducks.mesh, M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
      const s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
      this.ducks.list.forEach((d, i) => {
        d.a += d.w * dt * 3;
        p.set(d.cx + Math.cos(d.a) * d.r, WATER_LEVEL + 0.08 + Math.sin(d.a * 7) * 0.02, d.cz + Math.sin(d.a) * d.r);
        q.setFromAxisAngle(up, -d.a + (d.w > 0 ? -Math.PI / 2 : Math.PI / 2));
        m.setMatrixAt(i, M.compose(p, q, s));
      });
      m.instanceMatrix.needsUpdate = true;
      m.visible = fxUniforms.uSeason.value < 1.5; // the lake freezes in winter
    }
  }
}
