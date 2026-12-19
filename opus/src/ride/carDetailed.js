import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RAIL_DROP } from '../track/track.js';

// Detailed procedural car (PBR materials, bevelled panels, chrome). Same local frame as the simple
// car: origin = front-row eyes on the heartline, -Z forward, +Y up.

const BODY_COLORS = [0xff5a0a, 0x1478e6, 0xffb400, 0x1fa863];

const clean = (g) => {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  return g;
};

function sidePanelShape(len, h, nose) {
  // profile in (forward, up): rounded rectangle with a sloped front edge
  const s = new THREE.Shape();
  const r = 0.12;
  s.moveTo(r, 0);
  s.lineTo(len - r, 0);
  s.quadraticCurveTo(len, 0, len, r);
  s.lineTo(len - (nose ? 0.18 : 0), h - r);
  s.quadraticCurveTo(len - (nose ? 0.18 : 0), h, len - (nose ? 0.18 : 0) - r, h);
  s.lineTo(r, h);
  s.quadraticCurveTo(0, h, 0, h - r);
  s.lineTo(0, r);
  s.quadraticCurveTo(0, 0, r, 0);
  return s;
}

function tubeAlong(points, radius, segs = 24) {
  const curve = new THREE.CatmullRomCurve3(points);
  return new THREE.TubeGeometry(curve, segs, radius, 8, false);
}

export function buildDetailedCar(index, materials) {
  const { chrome, dark, leather, glass } = materials;
  const paint = new THREE.MeshStandardMaterial({ color: BODY_COLORS[index % BODY_COLORS.length], metalness: 0.35, roughness: 0.28 });
  const group = new THREE.Group();
  const floorY = -RAIL_DROP + 0.33;
  const zFront = -0.95, zBack = 1.55, len = zBack - zFront;

  const paintParts = [], chromeParts = [], darkParts = [], leatherParts = [];

  // side panels (extruded profile, bevelled)
  for (const side of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(sidePanelShape(len, 0.62, false), {
      depth: 0.06, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 6,
    });
    // shape x = forward distance from the back → local z = zBack - x
    g.rotateY(Math.PI / 2);           // shape +x (forward) → -z, extrusion → +x
    g.translate(side * 0.72 - 0.03, floorY - 0.12, zBack);
    paintParts.push(clean(g));
    // chrome moulding along the top edge and a stripe
    chromeParts.push(clean(tubeAlong([new THREE.Vector3(side * 0.72, floorY + 0.52, zBack - 0.1), new THREE.Vector3(side * 0.72, floorY + 0.52, zFront + 0.1)], 0.035, 8)));
    chromeParts.push(clean(new THREE.BoxGeometry(0.015, 0.05, len - 0.3).translate(side * 0.775, floorY + 0.12, (zFront + zBack) / 2)));
  }
  // front / back panels and floor tub
  paintParts.push(clean(new RoundedBoxGeometry(1.5, 0.6, 0.1, 3, 0.04).translate(0, floorY + 0.18, zFront)));
  paintParts.push(clean(new RoundedBoxGeometry(1.5, 0.78, 0.12, 3, 0.05).translate(0, floorY + 0.27, zBack)));
  darkParts.push(clean(new RoundedBoxGeometry(1.46, 0.2, len, 2, 0.06).translate(0, floorY - 0.1, (zFront + zBack) / 2)));

  // seats (two rows of two), padded
  for (const rz of [0, 1.05]) {
    for (const sx of [-0.38, 0.38]) {
      leatherParts.push(clean(new RoundedBoxGeometry(0.5, 0.26, 0.5, 3, 0.07).translate(sx, floorY + 0.17, rz + 0.08)));
      leatherParts.push(clean(new RoundedBoxGeometry(0.5, 0.78, 0.14, 3, 0.06).translate(sx, floorY + 0.74, rz + 0.37)));
      leatherParts.push(clean(new RoundedBoxGeometry(0.34, 0.24, 0.16, 3, 0.07).translate(sx, floorY + 1.24, rz + 0.36)));
      // chrome lap bar (U-shape)
      const yb = floorY + 0.72, zb = rz - 0.36;
      chromeParts.push(clean(tubeAlong([
        new THREE.Vector3(sx - 0.2, floorY + 0.36, zb + 0.05),
        new THREE.Vector3(sx - 0.21, yb - 0.04, zb),
        new THREE.Vector3(sx, yb, zb - 0.02),
        new THREE.Vector3(sx + 0.21, yb - 0.04, zb),
        new THREE.Vector3(sx + 0.2, floorY + 0.36, zb + 0.05),
      ], 0.028, 20)));
    }
  }

  // bogies: frame, wheels with chrome hubs
  for (const zz of [zFront + 0.35, zBack - 0.35]) {
    darkParts.push(clean(new RoundedBoxGeometry(1.05, 0.2, 0.55, 2, 0.04).translate(0, -RAIL_DROP - 0.14, zz)));
    for (const sx of [-0.55, 0.55]) {
      for (const [wy, wr] of [[0.17, 0.11], [-0.2, 0.09]]) {
        darkParts.push(clean(new THREE.CylinderGeometry(wr, wr, 0.08, 16).rotateZ(Math.PI / 2).translate(sx, -RAIL_DROP + wy, zz)));
        chromeParts.push(clean(new THREE.CylinderGeometry(wr * 0.5, wr * 0.5, 0.09, 12).rotateZ(Math.PI / 2).translate(sx, -RAIL_DROP + wy, zz)));
      }
    }
  }
  chromeParts.push(clean(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 8).rotateX(Math.PI / 2).translate(0, floorY - 0.12, zBack + 0.3)));

  // streamlined nose with headlights for the lead car
  if (index === 0) {
    const s = new THREE.Shape();
    s.moveTo(0, -0.18);
    s.lineTo(0.95, -0.14);
    s.quadraticCurveTo(1.15, -0.1, 1.05, 0.08);
    s.quadraticCurveTo(0.6, 0.5, 0.05, 0.56);
    s.lineTo(0, 0.56);
    s.closePath();
    const nose = new THREE.ExtrudeGeometry(s, { depth: 1.36, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 4, curveSegments: 10 });
    nose.rotateY(Math.PI / 2);         // shape x (forward) → -z, extrusion → +x
    nose.translate(-0.68, floorY, zFront - 0.02);
    paintParts.push(clean(nose));
    for (const sx of [-0.45, 0.45]) {
      chromeParts.push(clean(new THREE.TorusGeometry(0.085, 0.02, 6, 16).translate(sx, floorY + 0.04, zFront - 1.07)));
    }
    group.add(new THREE.Mesh(mergeGeometries(
      [-0.45, 0.45].map((sx) => clean(new THREE.SphereGeometry(0.075, 12, 8).translate(sx, floorY + 0.04, zFront - 1.06)))), glass));
  }

  const add = (parts, mat) => {
    const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  };
  add(paintParts, paint);
  add(chromeParts, chrome);
  add(darkParts, dark);
  add(leatherParts, leather);
  return group;
}

export function detailedMaterials() {
  return {
    chrome: new THREE.MeshStandardMaterial({ color: 0xe8ecf0, metalness: 1.0, roughness: 0.15 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.6, roughness: 0.45 }),
    leather: new THREE.MeshStandardMaterial({ color: 0x1e2024, metalness: 0.0, roughness: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xfff6d0, emissive: 0xfff0b0, emissiveIntensity: 1.2, roughness: 0.1 }),
  };
}
