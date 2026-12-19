import * as THREE from 'three';
import { fbm, ridged, smoothstep } from './noise.js';
import { addTerrainDetail } from './terrainDetail.js';
import { addSeason, addCloudShadows } from './surfaceFx.js';
import { Track } from '../track/track.js';

export const WATER_LEVEL = -0.45;

const SIZE = 3600;
const SEGS = 300;

/**
 * Heightfield terrain: flat meadow under the coaster, rolling hills around, mountains on the horizon.
 * heightAt() bilinearly samples the same grid the mesh is built from, so supports/trees sit exactly on it.
 */
export class Terrain {
  constructor(track, index) {
    this.index = index;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < track.count; i++) {
      const x = track.pos[i * 3], z = track.pos[i * 3 + 2];
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    this.cx = (minX + maxX) / 2;
    this.cz = (minZ + maxZ) / 2;
    this.parkRadius = Math.hypot(maxX - minX, maxZ - minZ) / 2 + 90;
    this.bounds = { minX, maxX, minZ, maxZ };
    this.track = track;
    this.lake = this._findLake();
    this.spots = [];               // keep-out circles for scenery: {x, z, r}
    this.cliff = this.lake ? this._findCliff() : null;
    this.river = this.lake ? this._planRiver() : null;

    this.size = SIZE;
    this.segs = SEGS;
    this.x0 = this.cx - SIZE / 2;
    this.z0 = this.cz - SIZE / 2;
    this.cell = SIZE / SEGS;
    const n = SEGS + 1;
    this.heights = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        this.heights[j * n + i] = this._raw(this.x0 + i * this.cell, this.z0 + j * this.cell);
      }
    }
  }

  _findLake() {
    // the 'lake' section of the layout flies low over the water
    const run = this.track.tagged('lake')[0];
    if (run) {
      const f = Track.tmpFrame();
      this.track.frameAt((run.s0 + run.s1) / 2, f);
      return { x: f.pos.x, z: f.pos.z, r: 46 };
    }
    const R = 42;
    const { minX, maxX, minZ, maxZ } = this.bounds;
    let best = null, bestScore = Infinity;
    for (let x = minX - 60; x <= maxX + 60; x += 15) {
      for (let z = minZ - 60; z <= maxZ + 60; z += 15) {
        const d = this.index.distance(x, z, R + 30);
        if (d < R + 22) continue;
        // prefer spots near the track (visible from the ride) and close to the park centre
        const score = Math.hypot(x - this.cx, z - this.cz) * 0.4 + d;
        if (score < bestScore) { bestScore = score; best = { x, z, r: R }; }
      }
    }
    return best;
  }

  /** Cliff with a waterfall on the lake shore, as far from the track as possible. */
  _findCliff() {
    const L = this.lake;
    let best = null;
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      const x = L.x + Math.cos(a) * (L.r + 22), z = L.z + Math.sin(a) * (L.r + 22);
      const d = this.index.distance(x, z, 120);
      if (!best || d > best.d) best = { x, z, a, d };
    }
    if (best.d < 30) return null;
    const c = { x: best.x, z: best.z, r: 26, height: 30, dirX: -Math.cos(best.a), dirZ: -Math.sin(best.a) };
    // waterfall lip on the lake side of the cliff top
    c.lipX = L.x + Math.cos(best.a) * (L.r + 9);
    c.lipZ = L.z + Math.sin(best.a) * (L.r + 9);
    this.spots.push({ x: c.x, z: c.z, r: 34 });
    return c;
  }

  /** Meandering river from the lake out into the hills, away from the track and the cliff. */
  _planRiver() {
    const L = this.lake;
    let best = null;
    for (let k = 0; k < 24; k++) {
      const a0 = (k / 24) * Math.PI * 2;
      if (this.cliff && Math.cos(a0 - Math.atan2(this.cliff.z - L.z, this.cliff.x - L.x)) > 0.5) continue;
      const pts = [];
      let a = a0, x = L.x + Math.cos(a) * L.r * 0.8, z = L.z + Math.sin(a) * L.r * 0.8;
      let minD = Infinity;
      for (let i = 0; i < 70; i++) {
        pts.push({ x, z });
        a += Math.sin(i * 0.45 + k) * 0.12;
        x += Math.cos(a) * 11; z += Math.sin(a) * 11;
        if (i > 3) minD = Math.min(minD, this.index.distance(x, z, 60));
      }
      if (!best || minD > best.minD) best = { pts, minD };
    }
    return best.pts;
  }

  /** Distance from (x, z) to the river centre line. */
  riverDistance(x, z) {
    const P = this.river;
    if (!P) return Infinity;
    if (!this._rb) {
      this._rb = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
      for (const q of P) { this._rb.x0 = Math.min(this._rb.x0, q.x); this._rb.x1 = Math.max(this._rb.x1, q.x); this._rb.z0 = Math.min(this._rb.z0, q.z); this._rb.z1 = Math.max(this._rb.z1, q.z); }
    }
    const b = this._rb, M = 40;
    if (x < b.x0 - M || x > b.x1 + M || z < b.z0 - M || z > b.z1 + M) return M;
    let d = Infinity;
    for (let i = 0; i < P.length - 1; i++) {
      const ax = P[i].x, az = P[i].z, bx = P[i + 1].x - ax, bz = P[i + 1].z - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz)));
      d = Math.min(d, Math.hypot(x - ax - bx * t, z - az - bz * t));
    }
    return d;
  }

  /** Water, cliffs and other landmarks: no trees, rocks or grass here. */
  blocked(x, z, margin = 0) {
    if (this.lake && Math.hypot(x - this.lake.x, z - this.lake.z) < this.lake.r * 1.2 + margin) return true;
    for (const sp of this.spots) if (Math.hypot(x - sp.x, z - sp.z) < sp.r + margin) return true;
    if (this.river && this.riverDistance(x, z) < 11 + margin) return true;
    return false;
  }

  _raw(x, z) {
    let h = (fbm(x * 0.0055, z * 0.0055) - 0.45) * 14;
    h += (fbm(x * 0.035 + 11, z * 0.035 - 4, 3) - 0.5) * 1.6;
    const d = Math.hypot(x - this.cx, z - this.cz);
    const m = smoothstep(this.parkRadius, this.parkRadius + 550, d);
    if (m > 0) h += m * (ridged(x * 0.0022 + 7.3, z * 0.0022 + 3.1) * 300 + 25);

    if (d < this.parkRadius + 60) {
      const dt = this.index.distance(x, z, 45);
      const flat = smoothstep(9, 45, dt);
      h = -0.25 + (h + 0.25) * flat;
    }
    if (this.lake) {
      const dl = Math.hypot(x - this.lake.x, z - this.lake.z);
      const r = this.lake.r;
      if (dl < r * 1.5) h = THREE.MathUtils.lerp(-3.2, Math.max(h, -0.1), smoothstep(r * 0.75, r * 1.5, dl));
    }
    if (this.cliff) {
      // rocky hill behind the waterfall
      const c = this.cliff;
      const dc = Math.hypot(x - c.x, z - c.z);
      const k = 1 - smoothstep(c.r * 0.4, c.r * 1.15, dc);
      if (k > 0) h = Math.max(h, h + k * c.height * (0.85 + fbm(x * 0.05, z * 0.05, 2) * 0.3));
    }
    if (this.river) {
      const dr = this.riverDistance(x, z);
      if (dr < 16) h = THREE.MathUtils.lerp(WATER_LEVEL - 1.6, Math.max(h, WATER_LEVEL + 0.3), smoothstep(4.5, 16, dr));
    }
    return h;
  }

  heightAt(x, z) {
    const n = this.segs + 1;
    const fx = (x - this.x0) / this.cell, fz = (z - this.z0) / this.cell;
    const i = Math.min(this.segs - 1, Math.max(0, Math.floor(fx)));
    const j = Math.min(this.segs - 1, Math.max(0, Math.floor(fz)));
    const tx = Math.min(1, Math.max(0, fx - i)), tz = Math.min(1, Math.max(0, fz - j));
    const h = this.heights;
    const a = h[j * n + i], b = h[j * n + i + 1], c = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1];
    // match the triangle split used by PlaneGeometry (diagonal from (i,j+1) to (i+1,j))
    if (tx + tz <= 1) return a + (b - a) * tx + (c - a) * tz;
    return d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
  }

  buildMesh() {
    const n = this.segs + 1;
    const pos = new Float32Array(n * n * 3);
    const col = new Float32Array(n * n * 3);
    const rockW = new Float32Array(n * n);
    const grass = new THREE.Color(0x4f8a34), grass2 = new THREE.Color(0x7aa443), dirt = new THREE.Color(0x8b7a55);
    const rock = new THREE.Color(0x7d7870), snow = new THREE.Color(0xf4f6fa), sand = new THREE.Color(0xcbb98a);
    const c = new THREE.Color();
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const x = this.x0 + i * this.cell, z = this.z0 + j * this.cell;
        const y = this.heights[k];
        pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
        // slope from neighbours
        const hx = this.heights[j * n + Math.min(n - 1, i + 1)] - this.heights[j * n + Math.max(0, i - 1)];
        const hz = this.heights[Math.min(n - 1, j + 1) * n + i] - this.heights[Math.max(0, j - 1) * n + i];
        const slope = Math.hypot(hx, hz) / (2 * this.cell);
        c.copy(grass).lerp(grass2, fbm(x * 0.02, z * 0.02, 3));
        if (y < 3 && fbm(x * 0.05 + 5, z * 0.05, 2) > 0.62) c.lerp(dirt, 0.5);
        const rw = Math.min(1, smoothstep(0.45, 0.9, slope) + smoothstep(90, 200, y) * 0.7);
        rockW[k] = rw;
        c.lerp(rock, rw);
        if (this.lake) {
          const dl = Math.hypot(x - this.lake.x, z - this.lake.z);
          c.lerp(sand, 1 - smoothstep(this.lake.r * 0.9, this.lake.r * 1.25, dl));
        }
        c.lerp(snow, smoothstep(200, 260, y + fbm(x * 0.01, z * 0.01) * 40) * (1 - smoothstep(0.9, 1.4, slope) * 0.6));
        col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
      }
    }
    const idx = [];
    for (let j = 0; j < this.segs; j++) {
      for (let i = 0; i < this.segs; i++) {
        const a = j * n + i, b = a + 1, cc = a + n, d = cc + 1;
        idx.push(a, cc, b, b, cc, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aRock', new THREE.BufferAttribute(rockW, 1));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.detail = addTerrainDetail(material);
    addSeason(material, 'ground');
    addCloudShadows(material);
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = 'terrain';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }
}
