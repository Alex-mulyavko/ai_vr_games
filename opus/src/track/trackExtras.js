import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Track, RAIL_DROP } from './track.js';
import { sweep, circleProfile, SPINE_DROP } from './trackMesh.js';
import { fxUniforms } from '../world/surfaceFx.js';

// Extras on the track: LED light strips along the spine (colour per zone, chasing pulses),
// the moving chain of the lift hill, block signals, the relaunch countdown lights and
// bolted flanges on the support columns.

const ZONE_COLORS = {
  launch: 0xff5a1a, booster: 0xff8a1a, brake: 0xff2030, lift: 0xffd020, relaunch: 0xb040ff,
  station: 0x40ff90, none: 0x30c8ff,
};

/** Attach per-vertex track distance (aS) and zone colour to a swept geometry. */
function annotate(geo, track, s0, s1, P) {
  const n = geo.attributes.position.count;
  const rings = n / P;
  const aS = new Float32Array(n), col = new Float32Array(n * 3);
  const c = new THREE.Color();
  for (let r = 0; r < rings; r++) {
    const s = s0 + (r / (rings - 1)) * (s1 - s0);
    const z = track.zoneAt(s);
    c.set(ZONE_COLORS[z ? z.type : 'none']);
    for (let j = 0; j < P; j++) {
      const k = r * P + j;
      aS[k] = s;
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
  }
  geo.setAttribute('aS', new THREE.BufferAttribute(aS, 1));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

export class TrackExtras {
  constructor(scene, track, trackGroup) {
    this.track = track;
    this.group = new THREE.Group();
    this.group.name = 'track-extras';
    scene.add(this.group);
    this._leds();
    this._chain();
    this._signals();
    this._flanges(trackGroup.userData.cols || []);
  }

  _leds() {
    const track = this.track;
    this.ledMat = new THREE.ShaderMaterial({
      fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uNight: { value: 0 }, uTrain: { value: 0 } }]),
      vertexColors: true,
      vertexShader: /* glsl */`
        #include <fog_pars_vertex>
        attribute float aS;
        varying float vS; varying vec3 vCol;
        void main() { vS = aS; vCol = color; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <common>
        #include <fog_pars_fragment>
        uniform float uTime, uNight, uTrain;
        varying float vS; varying vec3 vCol;
        void main() {
          float chase = pow(0.5 + 0.5 * sin(vS * 0.35 - uTime * 9.0), 6.0);
          // a bright wave that runs ahead of the train
          float d = vS - uTrain;
          float wake = exp(-abs(d - 18.0) * 0.08) * step(0.0, d);
          float k = 0.25 + chase * 0.5 + wake * 1.2;
          vec3 col = vCol * k * mix(0.9, 2.2, uNight);
          gl_FragColor = vec4(col, 1.0);
          #include <fog_fragment>
        }`,
    });
    this.ledMat.toneMapped = false;
    const P = 5;
    const CHUNK = 120;
    for (let c = 0; c < track.length - 1; c += CHUNK) {
      const s0 = c, s1 = Math.min(track.length, c + CHUNK);
      const opt = { s0, s1, step: 1.6 };
      const geos = [-1, 1].map((sx) => annotate(sweep(track, circleProfile(0.035, P - 1, sx * 0.25, -SPINE_DROP + 0.04), opt), track, s0, s1, P));
      const mesh = new THREE.Mesh(mergeGeometries(geos), this.ledMat);
      mesh.userData.noShadow = true;
      this.group.add(mesh);
    }
  }

  _chain() {
    const track = this.track;
    const profile = [{ x: -0.07, y: -RAIL_DROP - 0.12, nx: 0, ny: 1 }, { x: 0.07, y: -RAIL_DROP - 0.12, nx: 0, ny: 1 }];
    const geos = [];
    for (const z of track.zones) {
      if (z.type !== 'lift') continue;
      const g = sweep(track, profile, { s0: z.s0, s1: z.s1, step: 0.5 });
      annotate(g, track, z.s0, z.s1, 2);
      geos.push(g);
    }
    if (!geos.length) return;
    this.chainMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uSpeed: { value: 4.5 } },
      vertexShader: 'attribute float aS; varying float vS; void main() { vS = aS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`
        uniform float uTime, uSpeed; varying float vS;
        void main() {
          float l = fract((vS - uTime * uSpeed) * 5.0);
          float link = smoothstep(0.1, 0.2, l) * smoothstep(0.9, 0.8, l);
          gl_FragColor = vec4(mix(vec3(0.08), vec3(0.55, 0.56, 0.6), link), 1.0);
        }`,
    });
    const z = track.zones.find((q) => q.type === 'lift');
    this.chainMat.uniforms.uSpeed.value = z.target;
    this.group.add(new THREE.Mesh(mergeGeometries(geos), this.chainMat));
  }

  _signals() {
    const track = this.track;
    const f = Track.tmpFrame();
    const poles = [];
    this.lamps = [];
    const lampGeo = new THREE.SphereGeometry(0.16, 10, 8);
    const place = (s, kind) => {
      track.frameAt(s, f);
      if (f.up.y < 0.8) return;
      const side = new THREE.Vector3(f.right.x, 0, f.right.z).normalize();
      const base = f.pos.clone().addScaledVector(side, 2.6);
      base.y -= RAIL_DROP;
      poles.push(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6).translate(base.x, base.y + 1.1 - 1.0, base.z).toNonIndexed());
      poles.push(new THREE.BoxGeometry(0.34, 0.75, 0.3).translate(base.x, base.y + 0.6, base.z).toNonIndexed());
      const mk = (dy, color) => {
        const m = new THREE.Mesh(lampGeo, new THREE.MeshBasicMaterial({ color, toneMapped: false }));
        m.position.set(base.x - f.tan.x * 0.16, base.y + 0.6 + dy, base.z - f.tan.z * 0.16);
        this.group.add(m);
        return m;
      };
      this.lamps.push({ kind, red: mk(0.17, 0x330808), green: mk(-0.17, 0x22ff66) });
    };
    for (const z of track.zones) {
      if (z.type === 'brake' || z.type === 'lift') place(z.s0 - 3, 'block');
      if (z.type === 'relaunch') place(z.s0 + z.stopAt + 3, 'relaunch');
    }
    if (poles.length) this.group.add(new THREE.Mesh(mergeGeometries(poles), new THREE.MeshLambertMaterial({ color: 0x2a2d33 })));

    // countdown gantry over the relaunch stop: 3 red lamps, then green
    const rz = track.zones.find((q) => q.type === 'relaunch');
    if (rz) {
      track.frameAt(rz.s0 + rz.stopAt + 6, f);
      this.countdown = [];
      for (let i = 0; i < 4; i++) {
        const m = new THREE.Mesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0x220000, toneMapped: false }));
        m.scale.setScalar(1.4);
        m.position.copy(f.pos).addScaledVector(f.up, 2.3).addScaledVector(f.right, (i - 1.5) * 0.7);
        this.group.add(m);
        this.countdown.push(m);
      }
      const bar = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.5, 0.3), new THREE.MeshLambertMaterial({ color: 0x1a1a1a }));
      bar.position.copy(f.pos).addScaledVector(f.up, 2.3).addScaledVector(f.tan, 0.2);
      bar.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.right, f.up, f.tan.clone().negate()));
      this.group.add(bar);
    }
  }

  _flanges(cols) {
    if (!cols.length) return;
    const parts = [new THREE.CylinderGeometry(1.35, 1.35, 0.1, 12).toNonIndexed()];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      parts.push(new THREE.CylinderGeometry(0.09, 0.09, 0.18, 6).translate(Math.cos(a) * 1.18, 0.05, Math.sin(a) * 1.18).toNonIndexed());
    }
    const geo = mergeGeometries(parts);
    const list = [];
    for (const c of cols) for (let y = c.y0 + 5; y < c.y1 - 1.5; y += 6) list.push({ x: c.x, y, z: c.z, r: c.r });
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0xbab6ac }), list.length);
    const m = new THREE.Matrix4();
    list.forEach((l, i) => mesh.setMatrixAt(i, m.makeScale(l.r, 1, l.r).setPosition(l.x, l.y, l.z)));
    mesh.castShadow = true;
    this.group.add(mesh);
  }

  setLeds(on) { this.group.children.forEach((o) => { if (o.material === this.ledMat) o.visible = on; }); }

  update(dt, physics) {
    const t = fxUniforms.uFxTime.value;
    this.ledMat.uniforms.uTime.value = t;
    this.ledMat.uniforms.uNight.value = fxUniforms.uNight.value;
    this.ledMat.uniforms.uTrain.value = physics.s;
    if (this.chainMat) this.chainMat.uniforms.uTime.value = t;
    for (const l of this.lamps) {
      const stop = l.kind === 'relaunch' && physics.holding;
      l.red.material.color.set(stop ? 0xff2020 : 0x330808);
      l.green.material.color.set(stop ? 0x062010 : 0x22ff66);
    }
    if (this.countdown) {
      const hold = physics.holding ? physics.holdT : -1;
      const total = 2.5;
      this.countdown.forEach((m, i) => {
        let c = 0x220000;
        if (hold >= 0) {
          const lit = Math.floor(((total - hold) / total) * 4);
          if (i < 3 && i < lit) c = 0xff2010;
        } else if (physics.relaunched && physics.zone === 'relaunch') c = 0x20ff50;
        m.material.color.set(c);
      });
    }
  }
}
