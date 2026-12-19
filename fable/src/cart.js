// Поезд: головной вагон, два пустых вагона позади, руки на поручне и
// «риг» камеры. Локальные оси вагона: -Z — вперёд, Y — вверх, y = 0 — верх рельсов.

import * as THREE from 'three';
import { box, cyl, ball, beam, merge } from './geo.js';
import { GAUGE, makeFrame } from './track.js';
import { detailMaterial } from './materials.js';

export const FLOOR_Y = 0.32; // пол вагона над рельсами
export const EYE_HEIGHT = 1.2; // высота глаз сидящего пассажира над полом
const CAR_SPACING = 3.15;
const BAR = { y: 1.0, z: -0.35, half: 0.5 }; // поручень

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const RED = 0xd62839;
const RED_DARK = 0xa81d2b;
const DARK = 0x2b2d42;
const YELLOW = 0xffc300;
const SEAT = 0x1d3557;
const SEAT_DARK = 0x16283f;
const METAL = 0xa7adb3;

function carParts(lead) {
  const p = [
    box(1.24, 0.16, 2.7, DARK, 0, 0.2, 0), // рама
    box(1.2, 0.04, 2.4, 0x3a3d4a, 0, 0.3, 0), // пол
    box(1.33, 0.62, 0.08, RED, 0, 0.63, -1.0), // передняя стенка
    box(1.33, 0.9, 0.08, RED, 0, 0.77, 1.27), // задняя стенка
    cyl(0.055, 0.055, 1.33, 8, RED_DARK, 0, 1.22, 1.27, 0, 0, Math.PI / 2),
    // сиденье: подушка с валиком, боковые поддержки, спинка, подголовник
    box(1.06, 0.3, 0.5, SEAT, 0, 0.47, 0.15),
    cyl(0.1, 0.1, 1.06, 8, SEAT, 0, 0.55, -0.1, 0, 0, Math.PI / 2),
    box(0.1, 0.16, 0.5, SEAT_DARK, -0.48, 0.66, 0.15),
    box(0.1, 0.16, 0.5, SEAT_DARK, 0.48, 0.66, 0.15),
    box(1.06, 0.8, 0.12, SEAT, 0, 1.02, 0.46, -0.08),
    box(0.1, 0.8, 0.16, SEAT_DARK, -0.48, 1.02, 0.42, -0.08),
    box(0.1, 0.8, 0.16, SEAT_DARK, 0.48, 1.02, 0.42, -0.08),
    cyl(0.07, 0.07, 1.06, 8, SEAT, 0, 1.43, 0.5, 0, 0, Math.PI / 2),
    box(0.36, 0.24, 0.1, SEAT_DARK, 0, 1.52, 0.5),
    box(1.06, 0.02, 0.02, YELLOW, 0, 0.645, -0.14), // кант
    box(1.06, 0.02, 0.02, YELLOW, 0, 1.4, 0.4),
    // поручень: перекладина с мягкой накладкой на двух рычагах
    cyl(0.035, 0.035, 1.14, 8, METAL, 0, BAR.y, BAR.z, 0, 0, Math.PI / 2),
    cyl(0.06, 0.06, 0.74, 8, 0x30333d, 0, BAR.y, BAR.z, 0, 0, Math.PI / 2),
    beam(-0.56, BAR.y, BAR.z, -0.56, 0.36, -0.9, 0.05, METAL),
    beam(0.56, BAR.y, BAR.z, 0.56, 0.36, -0.9, 0.05, METAL),
  ];
  for (const side of [-1, 1]) {
    p.push(box(0.07, 0.52, 2.5, RED, side * 0.63, 0.58, 0)); // борт
    p.push(cyl(0.055, 0.055, 2.5, 8, RED_DARK, side * 0.63, 0.86, 0, Math.PI / 2)); // скруглённая кромка
    p.push(box(0.02, 0.1, 2.3, YELLOW, side * 0.67, 0.62, 0)); // полоса
    for (let k = 0; k < 9; k++) p.push(box(0.03, 0.03, 0.03, METAL, side * 0.668, 0.78, -1.1 + k * 0.275)); // заклёпки
    for (const z of [-0.95, 0.95]) {
      p.push(cyl(0.14, 0.14, 0.1, 10, METAL, (side * GAUGE) / 2, 0.14, z, 0, 0, Math.PI / 2)); // ходовые колёса
      p.push(cyl(0.07, 0.07, 0.07, 8, 0x55595e, side * 0.69, -0.07, z)); // боковые ролики
      p.push(box(0.1, 0.3, 0.14, 0x55595e, side * 0.66, 0.08, z));
    }
  }
  p.push(box(1.36, 0.12, 0.42, 0x55595e, 0, 0.14, -0.95), box(1.36, 0.12, 0.42, 0x55595e, 0, 0.14, 0.95));

  if (lead) {
    // обтекаемый нос с полосой и фарами
    p.push(ball(0.64, RED, 0, 0.56, -1.45, 1.02, 0.62, 1.0, 14, 9));
    p.push(ball(0.64, YELLOW, 0, 0.565, -1.45, 0.22, 0.63, 1.005, 8, 9));
    p.push(ball(0.085, 0xfff7c2, -0.33, 0.6, -1.99), ball(0.085, 0xfff7c2, 0.33, 0.6, -1.99));
    p.push(box(1.0, 0.1, 0.12, METAL, 0, 0.3, -2.06));
    // приборная панель с циферблатами
    p.push(box(1.22, 0.05, 0.32, 0x1f2230, 0, 1.02, -0.95, 0.95));
    [[-0.45, 0xe74c3c], [-0.32, 0xf1c40f], [0.32, 0x2ecc71], [0.45, 0x3498db]].forEach(([x, c]) =>
      p.push(cyl(0.045, 0.045, 0.025, 10, c, x, 1.045, -0.932, 0.95)),
    );
  } else {
    p.push(box(0.12, 0.1, 0.7, METAL, 0, 0.26, -1.6)); // сцепка
    p.push(cyl(0.055, 0.055, 1.33, 8, RED_DARK, 0, 0.94, -1.0, 0, 0, Math.PI / 2));
  }
  return p;
}

function handGeometry(side) {
  const SKIN = 0xe2b48c;
  return merge([
    box(0.085, 0.032, 0.1, SKIN, 0, 0, 0),
    box(0.085, 0.03, 0.075, SKIN, 0, -0.03, -0.075, -0.9), // пальцы согнуты вокруг поручня
    box(0.03, 0.03, 0.07, SKIN, -side * 0.055, -0.015, -0.03, -0.5),
    cyl(0.04, 0.045, 0.1, 6, 0x1d3557, 0, 0.0, 0.1, Math.PI / 2), // манжета
  ]);
}

export function createCart(track) {
  // глянцевый корпус: блики и лёгкая металлическая фактура (в локальных координатах вагона)
  const material = detailMaterial({ kind: 'metal', world: false, scale: 2.2, strength: 0.22, phong: true, shininess: 90, specular: 0x8a8a8a });
  const makeCar = (lead) => {
    const g = new THREE.Group();
    g.matrixAutoUpdate = false;
    const mesh = new THREE.Mesh(merge(carParts(lead)), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    return g;
  };
  const group = makeCar(true);
  const rear = [makeCar(false), makeCar(false)];

  // --- спидометр на приборной панели ---
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const dash = new THREE.Mesh(
    new THREE.PlaneGeometry(0.34, 0.17),
    new THREE.MeshBasicMaterial({ map: tex, fog: false, toneMapped: false }),
  );
  dash.position.set(0, 1.04, -0.925);
  dash.rotation.x = -0.62;
  group.add(dash);
  let shown = -1;
  function setSpeed(kmh) {
    const v = Math.round(kmh);
    if (v === shown) return;
    shown = v;
    g.fillStyle = '#0b132b';
    g.fillRect(0, 0, 256, 128);
    g.textAlign = 'center';
    g.fillStyle = v > 85 ? '#ff6b6b' : '#6fffe9';
    g.font = 'bold 84px system-ui, sans-serif';
    g.fillText(String(v), 128, 82);
    g.fillStyle = '#c9d6df';
    g.font = '24px system-ui, sans-serif';
    g.fillText('км/ч', 128, 114);
    tex.needsUpdate = true;
  }
  setSpeed(0);

  // --- риг камеры: начало координат XR-пространства (пол) ---
  const seat = new THREE.Group(); // сюда добавляется тряска
  group.add(seat);
  const origin = new THREE.Group();
  origin.position.set(0, FLOOR_Y, 0);
  seat.add(origin);

  // --- свет: фары (сумерки и ночь) и отсвет ламп тоннеля ---
  // оба источника есть всегда и днём просто гаснут: так шейдеры не
  // пересобираются на ходу при въезде в тоннель
  const headlight = new THREE.SpotLight(0xfff1cf, 0, 75, 0.42, 0.65, 1.1);
  headlight.position.set(0, 0.62, -2.0);
  headlight.target.position.set(0, -1.5, -32);
  group.add(headlight, headlight.target);
  const beamGeo = new THREE.ConeGeometry(4.2, 22, 14, 1, true);
  beamGeo.translate(0, -11, 0);
  beamGeo.rotateX(-Math.PI / 2 - 0.05);
  const lightCone = new THREE.Mesh(
    beamGeo,
    new THREE.MeshBasicMaterial({ color: 0xfff1cf, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  lightCone.position.set(0, 0.62, -2.0);
  lightCone.visible = false;
  group.add(lightCone);
  const cabinLight = new THREE.PointLight(0xffc27a, 0, 16, 1.4);
  cabinLight.position.set(0, 2.2, -1.5);
  group.add(cabinLight);
  function setLights(head, tunnel) {
    headlight.intensity = head * 120;
    lightCone.visible = head > 0.05;
    lightCone.material.opacity = 0.05 * head;
    cabinLight.intensity = tunnel * 14;
  }
  function setShake(x, y) {
    seat.position.set(x, y, 0);
  }

  // --- руки ---
  const hands = [-1, 1].map((side) => {
    const mesh = new THREE.Mesh(handGeometry(side), material);
    mesh.castShadow = true;
    group.add(mesh);
    return { side, mesh, grip: null };
  });
  const restPos = (side, x) => new THREE.Vector3(x === undefined ? side * 0.24 : x, BAR.y + 0.075, BAR.z + 0.01);
  hands.forEach((h) => h.mesh.position.copy(restPos(h.side)));

  /** Привязывает контроллер (grip-пространство) к левой или правой руке. */
  function attachGrip(grip) {
    origin.add(grip);
    grip.addEventListener('connected', (e) => {
      const side = e.data && e.data.handedness === 'left' ? -1 : 1;
      const hand = hands.find((h) => h.side === side);
      hands.forEach((h) => {
        if (h.grip === grip) h.grip = null;
      });
      hand.grip = grip;
    });
    grip.addEventListener('disconnected', () => {
      hands.forEach((h) => {
        if (h.grip === grip) h.grip = null;
      });
    });
  }

  const hp = new THREE.Vector3();
  const hq = new THREE.Quaternion();
  /** Руки следуют за контроллерами; рядом с поручнем — хватаются за него. */
  function updateHands(presenting) {
    origin.updateMatrix();
    for (const h of hands) {
      const tracked = presenting && h.grip && h.grip.visible;
      if (!tracked) {
        h.mesh.position.copy(restPos(h.side));
        h.mesh.quaternion.identity();
        continue;
      }
      hp.copy(h.grip.position).applyMatrix4(origin.matrix);
      const dx = Math.max(0, Math.abs(hp.x) - BAR.half);
      const near = Math.hypot(dx, hp.y - BAR.y, hp.z - BAR.z) < 0.2;
      if (near) {
        h.mesh.position.copy(restPos(h.side, THREE.MathUtils.clamp(hp.x, -BAR.half, BAR.half)));
        h.mesh.quaternion.identity();
      } else {
        h.mesh.position.copy(hp);
        h.mesh.quaternion.copy(origin.quaternion).multiply(hq.copy(h.grip.quaternion));
      }
    }
  }

  const frame = makeFrame();
  const back = new THREE.Vector3();
  function placeCar(car, s) {
    track.frameAt(s, frame);
    back.copy(frame.tan).negate();
    car.matrix.makeBasis(frame.right, frame.up, back).setPosition(frame.pos);
    car.matrixWorldNeedsUpdate = true;
  }
  const leadFrame = makeFrame();
  /** Ставит поезд на трассу; возвращает систему координат головного вагона. */
  function place(s) {
    rear.forEach((car, k) => placeCar(car, s - CAR_SPACING * (k + 1)));
    placeCar(group, s);
    return track.frameAt(s, leadFrame);
  }

  /**
   * Сажает пассажира на сиденье: где бы он ни стоял в комнате и куда бы ни
   * смотрел, голова оказывается над сиденьем на высоте сидящего, взгляд — вперёд.
   */
  const euler = new THREE.Euler();
  const head = new THREE.Vector3();
  function recenter(camera) {
    euler.setFromQuaternion(camera.quaternion, 'YXZ');
    const yaw = euler.y;
    head.set(camera.position.x, 0, camera.position.z).applyAxisAngle(Y_AXIS, -yaw);
    origin.rotation.set(0, -yaw, 0);
    origin.position.set(-head.x, FLOOR_Y + EYE_HEIGHT - camera.position.y, -head.z);
  }
  function resetOrigin() {
    origin.rotation.set(0, 0, 0);
    origin.position.set(0, FLOOR_Y, 0);
  }

  return { group, rear, origin, place, setSpeed, recenter, resetOrigin, attachGrip, updateHands, setLights, setShake };
}

/** Второй состав: идёт по той же трассе с отставанием, без камеры и приборов. */
export function createGhostTrain(track) {
  const material = detailMaterial({ kind: 'metal', world: false, scale: 2.2, strength: 0.22, phong: true, shininess: 90, specular: 0x8a8a8a, color: 0x8fb6ff });
  const cars = [true, false, false].map((lead) => {
    const g = new THREE.Group();
    g.matrixAutoUpdate = false;
    const mesh = new THREE.Mesh(merge(carParts(lead)), material);
    mesh.castShadow = true;
    g.add(mesh);
    return g;
  });
  const frame = makeFrame();
  const back = new THREE.Vector3();
  return {
    cars,
    place(s) {
      cars.forEach((car, k) => {
        track.frameAt(s - CAR_SPACING * k, frame);
        back.copy(frame.tan).negate();
        car.matrix.makeBasis(frame.right, frame.up, back).setPosition(frame.pos);
        car.matrixWorldNeedsUpdate = true;
      });
    },
  };
}
