import * as THREE from 'three';

function blobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.45, 'rgba(0,0,0,0.65)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Soft ambient-occlusion blobs on the ground under trees, rocks, supports and the station.
 * items: [{x, z, r, sx?, sz?}]
 */
export function buildContactShadows(items, heightAt) {
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: blobTexture(), color: 0x000000, transparent: true, opacity: 0.42,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const n = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  items.forEach((it, i) => {
    const y = heightAt(it.x, it.z);
    const e = Math.max(0.5, it.r * 0.5);
    n.set(heightAt(it.x - e, it.z) - heightAt(it.x + e, it.z), 2 * e, heightAt(it.x, it.z - e) - heightAt(it.x, it.z + e)).normalize();
    q.setFromUnitVectors(up, n);
    p.set(it.x, y + 0.03, it.z);
    s.set(it.r * 2 * (it.sx || 1), 1, it.r * 2 * (it.sz || 1));
    mesh.setMatrixAt(i, m.compose(p, q, s));
  });
  mesh.renderOrder = 1;
  mesh.name = 'contact-shadows';
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}
