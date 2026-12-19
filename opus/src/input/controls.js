import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';

/**
 * Quest controllers + desktop keyboard/mouse.
 *   Trigger / Space ........ start ride            (menu open: toggle the selected item)
 *   Grip / Tab ............. open / close the settings menu
 *   A or X / V ............. cycle comfort vignette
 *   B or Y / R ............. recenter view
 *   Stick click / H ........ horizon lock (no roll)
 *   Stick up/down / ↑ ↓ .... ride tempo            (menu open: move the selection)
 *   Stick left/right / ← → . (menu open: change the selected item)
 *   M ...................... mute,   C ... spectator camera (desktop)
 */
export class Controls {
  constructor(renderer, rigInner, camera, dom, actions) {
    this.renderer = renderer;
    this.camera = camera;
    this.actions = actions;
    this._prevButtons = new Map();
    this._stickY = new Map();
    this._stickX = new Map();

    const factory = new XRControllerModelFactory();
    for (let i = 0; i < 2; i++) {
      const ctrl = renderer.xr.getController(i);
      ctrl.addEventListener('selectstart', () => actions.select());
      rigInner.add(ctrl);
      const grip = renderer.xr.getControllerGrip(i);
      grip.add(factory.createControllerModel(grip));
      rigInner.add(grip);
    }

    window.addEventListener('keydown', (e) => {
      if (e.repeat && !e.code.startsWith('Arrow')) return;
      if (e.target && e.target.tagName === 'INPUT') return;
      const menu = actions.menuOpen();
      switch (e.code) {
        case 'Tab': actions.menu(); e.preventDefault(); break;
        case 'Space': case 'Enter': (menu ? actions.menuActivate(1) : actions.start()); e.preventDefault(); break;
        case 'KeyV': actions.vignette(); break;
        case 'KeyR': actions.recenter(); break;
        case 'KeyH': actions.horizon(); break;
        case 'ArrowUp': (menu ? actions.menuMove(-1) : actions.tempo(+1)); e.preventDefault(); break;
        case 'ArrowDown': (menu ? actions.menuMove(+1) : actions.tempo(-1)); e.preventDefault(); break;
        case 'ArrowLeft': if (menu) { actions.menuActivate(-1); e.preventDefault(); } break;
        case 'ArrowRight': if (menu) { actions.menuActivate(+1); e.preventDefault(); } break;
        case 'KeyM': actions.mute(); break;
        case 'KeyC': actions.spectator(); break;
      }
    });

    // desktop mouse look
    this.lookYaw = 0;
    this.lookPitch = 0;
    let dragging = false, lx = 0, ly = 0;
    dom.addEventListener('pointerdown', (e) => { dragging = true; lx = e.clientX; ly = e.clientY; dom.setPointerCapture(e.pointerId); });
    dom.addEventListener('pointerup', (e) => { dragging = false; dom.releasePointerCapture(e.pointerId); });
    dom.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      this.lookYaw -= (e.clientX - lx) * 0.004;
      this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - (e.clientY - ly) * 0.004, -1.4, 1.4);
      lx = e.clientX; ly = e.clientY;
    });
  }

  applyDesktopLook() {
    if (this.renderer.xr.isPresenting) return;
    this.camera.rotation.set(this.lookPitch, this.lookYaw, 0, 'YXZ');
  }

  /** Stick axis → discrete steps with auto-repeat while held. */
  _axisSteps(map, id, v, dt) {
    const st = map.get(id) || { held: false, t: 0 };
    let step = 0;
    if (Math.abs(v) > 0.7) {
      if (!st.held) { step = Math.sign(v); st.held = true; st.t = 0.45; }
      else { st.t -= dt; if (st.t <= 0) { step = Math.sign(v); st.t = 0.16; } }
    } else if (Math.abs(v) < 0.3) st.held = false;
    map.set(id, st);
    return step;
  }

  poll(dt) {
    const session = this.renderer.xr.getSession();
    if (!session) return;
    const a = this.actions;
    for (const src of session.inputSources) {
      const gp = src.gamepad;
      if (!gp) continue;
      const id = src.handedness;
      const prev = this._prevButtons.get(id) || [];
      const pressed = gp.buttons.map((b) => b.pressed);
      const edge = (i) => pressed[i] && !prev[i];
      if (edge(1)) a.menu();                 // grip
      if (edge(4)) a.vignette();             // A / X
      if (edge(5)) a.recenter();             // B / Y
      if (edge(3)) a.horizon();              // stick click
      this._prevButtons.set(id, pressed);

      const y = gp.axes.length >= 4 ? gp.axes[3] : 0;
      const x = gp.axes.length >= 4 ? gp.axes[2] : 0;
      const sy = this._axisSteps(this._stickY, id, y, dt);
      const sx = this._axisSteps(this._stickX, id, x, dt);
      if (a.menuOpen()) {
        if (sy) a.menuMove(sy);
        if (sx) a.menuActivate(sx);
      } else if (sy) {
        a.tempo(sy < 0 ? +1 : -1);
      }
    }
  }

  pulse(intensity = 0.4, ms = 60) {
    const session = this.renderer.xr.getSession();
    if (!session) return;
    for (const src of session.inputSources) {
      const h = src.gamepad && src.gamepad.hapticActuators && src.gamepad.hapticActuators[0];
      if (h && h.pulse) h.pulse(intensity, ms);
    }
  }
}
