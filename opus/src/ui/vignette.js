import * as THREE from 'three';

export const VIGNETTE_LEVELS = [
  { name: 'выкл', strength: 0 },
  { name: 'слабая', strength: 0.55 },
  { name: 'сильная', strength: 1 },
];

/**
 * Comfort vignette: darkens the periphery when the view rotates fast (turns, rolls, loops).
 * Attached to the camera so it follows the head in VR.
 */
export class Vignette {
  constructor(camera) {
    this.level = 1;
    this.amount = 0;
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      uniforms: { amount: { value: 0 } },
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
        uniform float amount;
        varying vec2 vUv;
        void main() {
          float r = length(vUv - 0.5) * 2.0;
          float inner = mix(1.25, 0.32, amount);
          float a = smoothstep(inner, inner + 0.38, r) * min(1.0, amount * 1.6);
          gl_FragColor = vec4(0.0, 0.0, 0.0, a);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), this.material);
    this.mesh.position.set(0, 0, -0.2);
    this.mesh.renderOrder = 1000;
    this.mesh.frustumCulled = false;
    camera.add(this.mesh);
    this._prevQ = new THREE.Quaternion();
    this._hasPrev = false;
  }

  get levelName() { return VIGNETTE_LEVELS[this.level].name; }

  cycle() {
    this.level = (this.level + 1) % VIGNETTE_LEVELS.length;
    return this.levelName;
  }

  /** rigQuat = world orientation of the ride (not the head), so only ride motion triggers it. */
  update(rigQuat, dt, speed) {
    let angVel = 0;
    if (this._hasPrev && dt > 0) {
      angVel = this._prevQ.angleTo(rigQuat) / dt;
    }
    this._prevQ.copy(rigQuat);
    this._hasPrev = true;
    const target = THREE.MathUtils.clamp((angVel - 0.35) / 1.8, 0, 1) * THREE.MathUtils.clamp(speed / 6, 0, 1);
    const k = target > this.amount ? 1 - Math.exp(-dt * 10) : 1 - Math.exp(-dt * 2.5);
    this.amount += (target - this.amount) * k;
    const strength = VIGNETTE_LEVELS[this.level].strength;
    this.material.uniforms.amount.value = this.amount * strength;
    this.mesh.visible = this.amount * strength > 0.01;
  }
}
