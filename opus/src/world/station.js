import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { colorize } from './colorize.js';
import { RAIL_DROP } from '../track/track.js';

export const RIDE_NAME = 'ГОРНЫЙ ВИХРЬ';

function box(w, h, d, x, y, z, color) {
  return colorize(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
}

/** Loading station around the first straight of the track (which runs along +Z from the origin). */
export function buildStation(track) {
  const group = new THREE.Group();
  group.name = 'station';
  const st = track.sections[0];
  const y0 = track.frameAt(0, { pos: new THREE.Vector3(), tan: new THREE.Vector3(), up: new THREE.Vector3(), right: new THREE.Vector3() }).pos.y;
  const deck = y0 - RAIL_DROP + 0.35; // platform height ≈ car floor
  const z0 = st.s0 - 3, z1 = st.s1 + 3, zc = (z0 + z1) / 2, L = z1 - z0;
  const roofY = y0 + 4.2;

  const parts = [];
  const wood = 0x8a6440, stone = 0xb8b2a6, roof = 0x3c4a5a, metal = 0x6d747c, accent = 0xd23a26;

  // platforms (right side of travel = -X)
  parts.push(box(5.2, deck, L, -3.6, deck / 2, zc, stone));
  parts.push(box(5.2, 0.08, L, -3.6, deck + 0.04, zc, wood));
  parts.push(box(1.4, deck, L, 1.9, deck / 2, zc, stone));
  // stairs down from the main platform
  for (let i = 0; i < 9; i++) {
    const h = deck * (1 - i / 9);
    parts.push(box(2.4, h, 0.4, -4.6, h / 2, z0 - 0.2 - i * 0.4, stone));
  }
  // columns + roof
  for (let z = z0 + 1; z <= z1 - 0.5; z += 6.4) {
    parts.push(box(0.3, roofY - deck, 0.3, -6.0, (roofY + deck) / 2, z, metal));
    parts.push(box(0.3, roofY - deck, 0.3, 2.45, (roofY + deck) / 2, z, metal));
  }
  parts.push(box(9.6, 0.35, L + 2, -1.8, roofY + 0.18, zc, roof));
  parts.push(box(9.8, 0.5, 0.3, -1.8, roofY - 0.1, z0 - 1, accent));
  parts.push(box(9.8, 0.5, 0.3, -1.8, roofY - 0.1, z1 + 1, accent));
  // railings
  for (let z = z0 + 0.5; z < z1; z += 1.6) parts.push(box(0.06, 1.0, 0.06, -6.1, deck + 0.5, z, metal));
  parts.push(box(0.06, 0.06, L, -6.1, deck + 1.0, zc, metal));
  // air gates along the track edge
  for (let z = st.s0 + 4; z < st.s1 - 2; z += 2.7) {
    parts.push(box(0.05, 0.9, 0.05, -1.2, deck + 0.45, z - 0.6, metal));
    parts.push(box(0.05, 0.9, 0.05, -1.2, deck + 0.45, z + 0.6, metal));
    parts.push(box(0.05, 0.05, 1.2, -1.2, deck + 0.9, z, accent));
  }


  const mesh = new THREE.Mesh(mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g))), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);

  // signs
  const signTex = makeSignTexture();
  const signMat = new THREE.MeshBasicMaterial({ map: signTex, fog: true, toneMapped: false });
  const signGeo = new THREE.PlaneGeometry(7.5, 1.6);
  const inner = new THREE.Mesh(signGeo, signMat);
  inner.position.set(-1.8, roofY - 1.0, z1 - 0.2);
  inner.rotation.y = Math.PI; // faces riders looking along +Z
  const outer = new THREE.Mesh(signGeo, signMat);
  outer.position.set(-1.8, roofY + 1.2, z0 - 1.2);
  outer.rotation.y = Math.PI;
  const outer2 = outer.clone();
  outer2.position.z = z1 + 1.2;
  outer2.rotation.y = 0;
  group.add(inner, outer, outer2);

  group.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
  return { group, avoid: { x: -1.8, z: zc, hx: 12, hz: L / 2 + 10 }, info: { roofY, z0, z1, deck, zc, L } };
}

function makeSignTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 220;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 220);
  grad.addColorStop(0, '#d23a26'); grad.addColorStop(1, '#8e1f12');
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 220);
  g.strokeStyle = '#ffd38a'; g.lineWidth = 10;
  g.strokeRect(8, 8, 1008, 204);
  g.fillStyle = '#fff6e0';
  g.font = 'bold 120px "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(RIDE_NAME, 512, 118);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
