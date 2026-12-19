import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { colorize } from '../world/colorize.js';
import { RAIL_DROP } from '../track/track.js';
import { buildDetailedCar, detailedMaterials } from './carDetailed.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const CAR_SPACING = 2.75;
export const CAR_COUNT = 4;
/** The player sits in the left seat of the front row. */
export const PLAYER_SEAT = new THREE.Vector3(-0.38, 0, 0);

const BODY_COLORS = [0xff6a13, 0x1f8fff, 0xffc21a, 0x2fbf71];

function box(w, h, d, x, y, z, color) {
  return colorize(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
}

/**
 * One car, local coordinates: origin = eyes of front-row riders on the heartline, -Z forward, +Y up.
 * Two rows, two seats each.
 */
function carGeometry(index) {
  const body = BODY_COLORS[index % BODY_COLORS.length];
  const seat = 0x24262b, metal = 0x9aa1aa, bar = 0xffd21f, dark = 0x2d2f33;
  const parts = [];
  const floorY = -RAIL_DROP + 0.33;
  const zFront = -0.95, zBack = 1.55, len = zBack - zFront, zc = (zFront + zBack) / 2;

  // chassis + floor
  parts.push(box(1.5, 0.18, len, 0, floorY - 0.09, zc, dark));
  parts.push(box(1.42, 0.04, len - 0.1, 0, floorY + 0.02, zc, 0x3a3d42));
  // side walls
  for (const sx of [-1, 1]) {
    parts.push(box(0.09, 0.5, len, sx * 0.75, floorY + 0.25, zc, body));
    parts.push(box(0.14, 0.06, len, sx * 0.75, floorY + 0.52, zc, 0xeeeeee));
  }
  // front wall / back wall
  parts.push(box(1.5, 0.55, 0.1, 0, floorY + 0.27, zFront, body));
  parts.push(box(1.5, 0.7, 0.12, 0, floorY + 0.35, zBack, body));

  // seats and lap bars for two rows (row z = 0 and 1.05)
  for (const rz of [0, 1.05]) {
    for (const sx of [-0.38, 0.38]) {
      parts.push(box(0.5, 0.26, 0.5, sx, floorY + 0.17, rz + 0.08, seat));               // cushion
      parts.push(box(0.5, 0.75, 0.12, sx, floorY + 0.75, rz + 0.36, seat));              // back
      parts.push(box(0.36, 0.22, 0.12, sx, floorY + 1.22, rz + 0.36, seat));             // headrest
      parts.push(colorize(new THREE.CylinderGeometry(0.03, 0.03, 0.46, 6).rotateZ(Math.PI / 2).translate(sx, floorY + 0.72, rz - 0.36), bar));
      for (const px of [-0.2, 0.2]) {
        parts.push(colorize(new THREE.CylinderGeometry(0.025, 0.025, 0.36, 6).translate(sx + px, floorY + 0.55, rz - 0.36), bar));
      }
    }
  }
  // bogie with wheels around the rails
  for (const zz of [zFront + 0.35, zBack - 0.35]) {
    parts.push(box(1.0, 0.18, 0.5, 0, -RAIL_DROP - 0.02 - 0.12, zz, metal));
    for (const sx of [-0.55, 0.55]) {
      parts.push(colorize(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10).rotateZ(Math.PI / 2).translate(sx, -RAIL_DROP + 0.17, zz), 0x1b1b1b));
      parts.push(colorize(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 10).rotateZ(Math.PI / 2).translate(sx, -RAIL_DROP - 0.2, zz), 0x1b1b1b));
    }
  }
  // hitch to next car
  parts.push(box(0.12, 0.1, 0.5, 0, floorY - 0.12, zBack + 0.3, metal));

  // nose for the lead car
  if (index === 0) {
    const shape = new THREE.Shape();
    shape.moveTo(-zFront, floorY - 0.18);
    shape.lineTo(-zFront + 1.05, floorY - 0.12);
    shape.lineTo(-zFront + 0.9, floorY + 0.12);
    shape.lineTo(-zFront + 0.15, floorY + 0.55);
    shape.lineTo(-zFront, floorY + 0.55);
    shape.closePath();
    const nose = new THREE.ExtrudeGeometry(shape, { depth: 1.5, bevelEnabled: false });
    nose.rotateY(Math.PI / 2);
    nose.translate(-0.75, 0, 0);
    parts.push(colorize(nose, body));
    // headlights
    for (const sx of [-0.5, 0.5]) parts.push(colorize(new THREE.SphereGeometry(0.07, 8, 6).translate(sx, floorY + 0.05, zFront - 1.02), 0xfff6c0));
  }


  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}

export class Train {
  constructor(scene) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const detailMats = detailedMaterials();
    this.cars = [];
    this.simple = [];
    this.detailed = [];
    for (let i = 0; i < CAR_COUNT; i++) {
      const g = new THREE.Group();
      g.matrixAutoUpdate = false;
      const mesh = new THREE.Mesh(carGeometry(i), mat);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      g.add(mesh);
      const det = buildDetailedCar(i, detailMats);
      det.visible = false;
      g.add(det);
      scene.add(g);
      this.cars.push(g);
      this.simple.push(mesh);
      this.detailed.push(det);
    }
    this.lead = this.cars[0];
    this._detailed = false;
    this._loadCustomModel();
  }

  /**
   * Optional custom car: put a glTF binary at public/models/car.glb (metres, -Z forward,
   * origin at the front-row riders' eye level on the track centre line). It replaces the
   * detailed procedural car when found.
   */
  _loadCustomModel() {
    const url = new URL('models/car.glb', document.baseURI).href;
    fetch(url, { method: 'HEAD' }).then((r) => {
      if (!r.ok || !(r.headers.get('content-type') || '').match(/gltf|octet|model/)) return;
      new GLTFLoader().load(url, (gltf) => {
          gltf.scene.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
          this.detailed.forEach((old, i) => {
            const m = gltf.scene.clone(true);
            m.visible = old.visible;
            old.parent.add(m);
            old.parent.remove(old);
            this.detailed[i] = m;
          });
          console.info('[train] custom model loaded:', url);
      });
    }).catch(() => {});
  }

  setDetailed(on) {
    this._detailed = on;
    for (let i = 0; i < this.cars.length; i++) {
      this.simple[i].visible = !on;
      this.detailed[i].visible = on;
    }
  }

  /** Place the cars along the track; car 0 is at distance s. */
  update(track, s, frameTmp, horizonLock = false) {
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      track.matrixAt(s - i * CAR_SPACING, car.matrix, 0, frameTmp, i === 0 && horizonLock);
      car.matrixWorldNeedsUpdate = true;
    }
  }
}
