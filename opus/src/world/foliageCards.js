import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { addWind } from './wind.js';
import { addSeason } from './surfaceFx.js';

/**
 * Leaf cards: alpha-tested quads with a painted leaf-cluster texture around the crowns of trees
 * close to the track, so the canopy you fly past has real leaf edges. Far trees keep only their
 * solid low-poly crowns (cheap LOD). Uses alpha-to-coverage for smooth edges with MSAA.
 */
function leafTexture() {
  const rnd = mulberry32(31);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  for (let i = 0; i < 110; i++) {
    const x = 128 + (rnd() - 0.5) * 210, y = 128 + (rnd() - 0.5) * 210;
    if (Math.hypot(x - 128, y - 128) > 112) continue;
    const l = 30 + rnd() * 35;
    g.save();
    g.translate(x, y);
    g.rotate(rnd() * Math.PI * 2);
    g.fillStyle = `hsl(${95 + rnd() * 30}, ${45 + rnd() * 20}%, ${22 + rnd() * 22}%)`;
    g.beginPath();
    g.ellipse(0, 0, l * 0.22, l * 0.5, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(30,50,20,0.5)';
    g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(0, -l * 0.5); g.lineTo(0, l * 0.5); g.stroke();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  return t;
}

export function buildFoliageCards(items, index, { maxDist = 60, perTree = 10 } = {}) {
  const rnd = mulberry32(55);
  const near = items.filter((it) => !it.bush && !it.conifer && it.crownR && index.distance(it.x, it.z, maxDist) < maxDist);
  const count = near.length * perTree;
  const geo = new THREE.PlaneGeometry(1, 1);
  const material = addWind(new THREE.MeshLambertMaterial({
    map: leafTexture(), alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide,
  }), { batched: false, height: 10, amount: 0.35 });
  addSeason(material, 'foliage');
  const mesh = new THREE.InstancedMesh(geo, material, Math.max(1, count));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const col = new THREE.Color();
  let k = 0;
  for (const it of near) {
    for (let j = 0; j < perTree; j++) {
      const a = rnd() * Math.PI * 2, h = (rnd() - 0.3) * 1.2;
      const r = it.crownR * (0.55 + rnd() * 0.5);
      p.set(it.x + Math.cos(a) * r, it.crownY + h * it.crownR * 0.7, it.z + Math.sin(a) * r);
      q.setFromEuler(e.set((rnd() - 0.5) * 1.2, a + (rnd() - 0.5), (rnd() - 0.5) * 0.8));
      const size = it.crownR * (0.9 + rnd() * 0.6);
      s.set(size, size, size);
      mesh.setMatrixAt(k, m.compose(p, q, s));
      col.set(it.tint || 0xffffff).lerp(new THREE.Color(1, 1, 1), 0.4);
      mesh.setColorAt(k, col);
      k++;
    }
  }
  mesh.count = k;
  mesh.receiveShadow = true;
  mesh.name = 'foliage-cards';
  return mesh;
}
