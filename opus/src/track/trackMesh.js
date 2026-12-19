import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Track, RAIL_DROP } from './track.js';
import { addRust, addRockDetail } from '../world/surfaceFx.js';

export const RAIL_GAUGE = 0.55;          // half distance between rails
const RAIL_RADIUS = 0.075;
export const SPINE_DROP = RAIL_DROP + 0.5;
const SPINE_RADIUS = 0.24;

export const COLORS = {
  spine: 0xd23a26,
  rail: 0xd5d8de,
  tie: 0x3d434c,
  support: 0xe6e4dc,
  fin: 0xc07a3a,
};

export function circleProfile(radius, segs, cx, cy) {
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius, nx: Math.cos(a), ny: Math.sin(a) });
  }
  return pts;
}

/**
 * Sweep a 2D profile (in the track's right/up plane) along the track between s0 and s1.
 * `closed` joins the last ring to the first (full circuit).
 */
export function sweep(track, profile, { s0 = 0, s1 = track.length, step = 1, closed = false, rFn = null } = {}) {
  const span = s1 - s0;
  const rings = Math.max(2, Math.round(span / step)) + (closed ? 0 : 1);
  const P = profile.length;
  const pos = new Float32Array(rings * P * 3);
  const nor = new Float32Array(rings * P * 3);
  const f = Track.tmpFrame();
  for (let r = 0; r < rings; r++) {
    const s = s0 + (closed ? (r / rings) : (r / (rings - 1))) * span;
    track.frameAt(s, f);
    for (let j = 0; j < P; j++) {
      const p = rFn ? rFn(profile[j], s, j) : profile[j];
      const k = (r * P + j) * 3;
      pos[k] = f.pos.x + f.right.x * p.x + f.up.x * p.y;
      pos[k + 1] = f.pos.y + f.right.y * p.x + f.up.y * p.y;
      pos[k + 2] = f.pos.z + f.right.z * p.x + f.up.z * p.y;
      nor[k] = f.right.x * p.nx + f.up.x * p.ny;
      nor[k + 1] = f.right.y * p.nx + f.up.y * p.ny;
      nor[k + 2] = f.right.z * p.nx + f.up.z * p.ny;
    }
  }
  const idx = [];
  const segCount = closed ? rings : rings - 1;
  for (let r = 0; r < segCount; r++) {
    const a = r * P, b = ((r + 1) % rings) * P;
    for (let j = 0; j < P - 1; j++) {
      idx.push(a + j, b + j, a + j + 1, a + j + 1, b + j, b + j + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

function tint(geo, color) {
  const c = new THREE.Color(color);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function tieGeometry() {
  const parts = [];
  const bar = new THREE.BoxGeometry(RAIL_GAUGE * 2 + 0.2, 0.09, 0.16);
  bar.translate(0, -RAIL_DROP - RAIL_RADIUS - 0.04, 0);
  parts.push(bar);
  for (const side of [-1, 1]) {
    const dx = RAIL_GAUGE * side, dy = SPINE_DROP - RAIL_DROP;
    const len = Math.hypot(dx, dy);
    const strut = new THREE.BoxGeometry(0.07, len, 0.1);
    strut.rotateZ(Math.atan2(dx, dy));
    strut.translate(dx / 2, -RAIL_DROP - dy / 2, 0);
    parts.push(strut);
  }
  return mergeGeometries(parts);
}

/** Builds rails, spine, ties, supports and launch fins. Returns a Group. */
export function buildTrackMeshes(track, index, heightAt) {
  const group = new THREE.Group();
  group.name = 'track';

  const tieMat = new THREE.MeshLambertMaterial({ color: COLORS.tie });
  const supportMat = new THREE.MeshLambertMaterial({ color: COLORS.support });
  addRust(supportMat);

  // --- rails + spine, in chunks so cameras and the shadow pass can cull far parts
  const steelMat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: 0x666666 });
  // PBR variant used when sky reflections (IBL) are on
  const steelPBR = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.32 });
  const steelMeshes = [];
  const CHUNK = 120;
  for (let c = 0; c < track.length - 1; c += CHUNK) {
    const opt = { s0: c, s1: Math.min(track.length, c + CHUNK), step: 0.8 };
    const geo = mergeGeometries([
      tint(sweep(track, circleProfile(RAIL_RADIUS, 6, -RAIL_GAUGE, -RAIL_DROP), opt), COLORS.rail),
      tint(sweep(track, circleProfile(RAIL_RADIUS, 6, RAIL_GAUGE, -RAIL_DROP), opt), COLORS.rail),
      tint(sweep(track, circleProfile(SPINE_RADIUS, 10, 0, -SPINE_DROP), opt), COLORS.spine),
    ]);
    const mesh = new THREE.Mesh(geo, steelMat);
    mesh.castShadow = mesh.receiveShadow = true;
    steelMeshes.push(mesh);
    group.add(mesh);
  }

  // --- ties
  const tieStep = 1.3;
  const tieCount = Math.floor(track.length / tieStep);
  const ties = new THREE.InstancedMesh(tieGeometry(), tieMat, tieCount);
  const m = new THREE.Matrix4();
  const f = Track.tmpFrame();
  for (let i = 0; i < tieCount; i++) ties.setMatrixAt(i, track.matrixAt(i * tieStep, m, 0, f));
  ties.instanceMatrix.needsUpdate = true;
  group.add(ties);

  // --- launch / booster fins (linear motors)
  const finStep = 1.0;
  const finMats = [];
  for (const z of track.zones) {
    if (z.type !== 'launch' && z.type !== 'booster') continue;
    for (let s = z.s0 + 0.5; s < z.s1; s += finStep) finMats.push(track.matrixAt(s, new THREE.Matrix4(), 0, f));
  }
  if (finMats.length) {
    const finGeo = new THREE.BoxGeometry(0.05, 0.22, 0.85);
    finGeo.translate(0, -RAIL_DROP - 0.18, 0);
    const fins = new THREE.InstancedMesh(finGeo, new THREE.MeshLambertMaterial({ color: COLORS.fin, emissive: 0x3a1a00 }), finMats.length);
    finMats.forEach((mm, i) => fins.setMatrixAt(i, mm));
    group.add(fins);
  }

  // --- supports
  const supports = buildSupports(track, index, heightAt, supportMat);
  group.add(supports);
  group.userData.feet = supports.userData.feet;
  group.userData.cols = supports.userData.cols;
  group.userData.setPBR = (on) => { for (const m of steelMeshes) m.material = on ? steelPBR : steelMat; };

  // --- tunnel(s)
  // consecutive tunnel sections form one tunnel
  const tunnels = [];
  for (const sec of track.sections) {
    if (!sec.tunnel) continue;
    const last = tunnels[tunnels.length - 1];
    if (last && Math.abs(last.s1 - sec.s0) < 0.5) { last.s1 = sec.s1; last.dark ||= sec.dark; last.darkS1 = sec.dark ? sec.s1 : last.darkS1; }
    else tunnels.push({ s0: sec.s0, s1: sec.s1, dark: sec.dark, darkS1: sec.dark ? sec.s1 : sec.s0 });
  }
  for (const t of tunnels) group.add(buildTunnel(track, t.s0 - 4, t.s1 + 4, t, heightAt));

  // static geometry: skip per-frame matrix updates; everything casts and receives shadows
  group.traverse((o) => {
    o.matrixAutoUpdate = false;
    o.updateMatrix();
    if (o.isMesh) o.castShadow = o.receiveShadow = true;
  });
  return group;
}

function buildSupports(track, index, heightAt, material) {
  const cols = [];   // {x, z, y0, y1, r}
  const struts = []; // {a: Vector3, b: Vector3}
  const f = Track.tmpFrame();
  const station = track.sections[0];
  const spacing = 7.5;
  const top = new THREE.Vector3();
  const side = new THREE.Vector3();
  const tunnelRanges = track.sections.filter((s) => s.tunnel).map((s) => [s.s0 - 6, s.s1 + 6]);

  // Is the vertical column at (x,z) from y0 to y1 clear of the rider envelope of other track parts?
  const columnClear = (x, z, y0, y1, selfS) => {
    let ok = true;
    index.forEachNear(x, z, 2.6, (i) => {
      const y = track.pos[i * 3 + 1];
      let ds = Math.abs(track.s[i] - selfS);
      ds = Math.min(ds, track.length - ds);
      if (ds < 12) return true; // own neighbourhood
      if (y > y0 - 1 && y < y1 + 2.5) { ok = false; return false; }
      return true;
    });
    return ok;
  };

  for (let s = station.s1 + 2; s < track.length - 2; s += spacing) {
    if (tunnelRanges.some(([a, b]) => s > a && s < b)) continue;
    track.frameAt(s, f);
    const ground = heightAt(f.pos.x, f.pos.z);
    if (f.up.y > 0.55) {
      // upright: column straight down from the spine
      top.copy(f.pos).addScaledVector(f.up, -(SPINE_DROP + SPINE_RADIUS * 0.6));
      if (top.y - ground < 0.4) continue;
      if (!columnClear(top.x, top.z, ground, top.y, s)) continue;
      cols.push({ x: top.x, z: top.z, y0: ground - 0.5, y1: top.y, r: top.y - ground > 18 ? 0.5 : 0.32 });
    } else {
      // steep / inverted: column beside the track, with a strut to the spine
      top.copy(f.pos).addScaledVector(f.up, -SPINE_DROP);
      side.set(-f.tan.z, 0, f.tan.x);
      if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
      side.normalize();
      // put the column on the side away from the rider
      const away = top.clone().sub(f.pos);
      if (side.dot(away) < 0) side.negate();
      const foot = top.clone().addScaledVector(side, 3.2);
      const g = heightAt(foot.x, foot.z);
      if (foot.y - g < 1.5) continue;
      if (!columnClear(foot.x, foot.z, g, foot.y, s)) continue;
      cols.push({ x: foot.x, z: foot.z, y0: g - 0.5, y1: foot.y + 0.3, r: 0.4 });
      struts.push({ a: top.clone(), b: foot.clone() });
    }
  }

  const g = new THREE.Group();
  const colGeo = new THREE.CylinderGeometry(1, 1.15, 1, 8, 1, true);
  colGeo.translate(0, 0.5, 0);
  const colMesh = new THREE.InstancedMesh(colGeo, material, cols.length);
  const footGeo = new THREE.BoxGeometry(1.6, 0.5, 1.6);
  const footMesh = new THREE.InstancedMesh(footGeo, new THREE.MeshLambertMaterial({ color: 0x9a978f }), cols.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const p = new THREE.Vector3();
  cols.forEach((c, i) => {
    sc.set(c.r, c.y1 - c.y0, c.r);
    p.set(c.x, c.y0, c.z);
    colMesh.setMatrixAt(i, m.compose(p, q.identity(), sc));
    footMesh.setMatrixAt(i, m.makeTranslation(c.x, c.y0 + 0.5, c.z));
  });
  g.add(colMesh, footMesh);
  g.userData.feet = cols.map((c) => ({ x: c.x, z: c.z, r: c.r * 3 + 1 }));
  g.userData.cols = cols;

  if (struts.length) {
    const strutGeo = new THREE.CylinderGeometry(0.22, 0.22, 1, 6, 1, true);
    strutGeo.translate(0, 0.5, 0);
    const strutMesh = new THREE.InstancedMesh(strutGeo, material, struts.length);
    const dir = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);
    struts.forEach((st, i) => {
      dir.subVectors(st.b, st.a);
      const len = dir.length();
      q.setFromUnitVectors(yAxis, dir.normalize());
      strutMesh.setMatrixAt(i, m.compose(st.a, q, sc.set(1, len, 1)));
    });
    g.add(strutMesh);
  }
  return g;
}

/** Rocky arch around the track. Outer shell is lit rock, inner shell is dark with light strips. */
function buildTunnel(track, s0, s1, info, heightAt) {
  const g = new THREE.Group();
  const center = -0.9;
  const arch = (radius, inward) => {
    const pts = [];
    const a0 = -0.55, a1 = Math.PI + 0.55, n = 18;
    for (let i = 0; i <= n; i++) {
      const a = a0 + (i / n) * (a1 - a0);
      const c = Math.cos(a), s = Math.sin(a);
      pts.push({ x: c * radius, y: center + s * radius, nx: inward ? -c : c, ny: inward ? -s : s });
    }
    return pts;
  };
  // bumpy outer rock surface
  const bump = (p, s, j) => {
    const k = 1 + 0.12 * Math.sin(s * 0.37 + j * 1.7) + 0.08 * Math.sin(s * 0.91 + j * 3.1);
    return { x: p.x * k, y: center + (p.y - center) * k, nx: p.nx, ny: p.ny };
  };
  const outerGeo = sweep(track, arch(5.6, false), { s0, s1, step: 1.5, rFn: bump });
  outerGeo.computeVertexNormals();
  const innerGeo = sweep(track, arch(4.3, true), { s0, s1, step: 1.5 });
  // inner faces: flip winding so they face the track
  const idx = innerGeo.getIndex().array;
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  const rockMat = addRockDetail(new THREE.MeshLambertMaterial({ color: 0x77706a, flatShading: true }), { moss: true });
  g.add(new THREE.Mesh(outerGeo, rockMat));
  g.add(new THREE.Mesh(innerGeo, new THREE.MeshLambertMaterial({ color: info.dark ? 0x141210 : 0x2a2622, emissive: info.dark ? 0x000000 : 0x0a0806 })));
  // elevated tunnel: rock mass down to the ground, so the tunnel runs through a hill
  const mound = tunnelMound(track, s0, s1, center, heightAt);
  if (mound) g.add(new THREE.Mesh(mound, rockMat));

  // portal faces closing the gap between the shells
  const portal = new THREE.Mesh(
    mergeGeometries([portalRing(track, s0, center, 4.3, 5.6), portalRing(track, s1, center, 4.3, 5.6)]),
    new THREE.MeshLambertMaterial({ color: 0x5d5650, side: THREE.DoubleSide }),
  );
  g.add(portal);

  // light strips
  const lights = [];
  const f = Track.tmpFrame();
  for (let s = s0 + 4; s < s1 - 2; s += 7) {
    if (info.dark && s > info.s0 + 6 && s < info.darkS1 - 4) continue; // pitch black, except the portals
    lights.push(track.matrixAt(s, new THREE.Matrix4(), 0, f));
  }
  const lightGeo = new THREE.TorusGeometry(4.15, 0.07, 4, 24, Math.PI + 0.5);
  lightGeo.rotateZ(-0.25);
  lightGeo.translate(0, center, 0);
  const lm = new THREE.InstancedMesh(lightGeo, new THREE.MeshBasicMaterial({ color: 0xffd38a }), lights.length);
  lights.forEach((mm, i) => lm.setMatrixAt(i, mm));
  g.add(lm);
  return g;
}

function portalRing(track, s, center, r0, r1) {
  const f = Track.tmpFrame();
  track.frameAt(s, f);
  const pos = [];
  const idx = [];
  const a0 = -0.55, a1 = Math.PI + 0.55, n = 18;
  for (let i = 0; i <= n; i++) {
    const a = a0 + (i / n) * (a1 - a0);
    for (const r of [r0, r1]) {
      const x = Math.cos(a) * r, y = center + Math.sin(a) * r;
      pos.push(
        f.pos.x + f.right.x * x + f.up.x * y,
        f.pos.y + f.right.y * x + f.up.y * y,
        f.pos.z + f.right.z * x + f.up.z * y,
      );
    }
    if (i < n) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Rock fill from the sides of an elevated tunnel down to the terrain (wider at the base). */
function tunnelMound(track, s0, s1, center, heightAt) {
  const f = Track.tmpFrame();
  const step = 2;
  const rings = Math.max(2, Math.round((s1 - s0) / step) + 1);
  let maxGap = 0;
  const pos = [];
  const K = 9; // points per ring: left ground … over the top … right ground
  for (let r = 0; r < rings; r++) {
    const s = s0 + ((s1 - s0) * r) / (rings - 1);
    track.frameAt(s, f);
    const side = new THREE.Vector3(f.right.x, 0, f.right.z).normalize();
    const crown = f.pos.clone().addScaledVector(f.up, center + 6.4);
    const gap = f.pos.y - heightAt(f.pos.x, f.pos.z);
    maxGap = Math.max(maxGap, gap);
    const wob = (k) => 1 + 0.15 * Math.sin(s * 0.31 + k * 2.1) + 0.1 * Math.sin(s * 0.83 + k);
    for (let k = 0; k < K; k++) {
      const u = k / (K - 1) * 2 - 1; // -1 … 1
      const spread = (5.8 + Math.max(0, gap) * 0.9) * wob(k);
      const x = f.pos.x + side.x * u * spread, z = f.pos.z + side.z * u * spread;
      const ground = heightAt(x, z) - 0.5;
      const y = THREE.MathUtils.lerp(crown.y, ground, Math.pow(Math.abs(u), 1.6));
      pos.push(x, y, z);
    }
  }
  if (maxGap < 3) return null;
  const idx = [];
  for (let r = 0; r < rings - 1; r++) for (let k = 0; k < K - 1; k++) {
    const a = r * K + k, b = a + K;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
