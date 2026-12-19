import * as THREE from 'three';
import { RIDE_NAME } from '../world/station.js';

function canvasPlane(w, h, pxW, pxH) {
  const canvas = document.createElement('canvas');
  canvas.width = pxW; canvas.height = pxH;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, fog: false, depthWrite: false, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  return { canvas, ctx: canvas.getContext('2d'), tex, mesh };
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Speed / G display mounted on the lead car in front of the player. */
export class Dashboard {
  constructor(parent, seat) {
    const p = canvasPlane(0.44, 0.2, 512, 232);
    Object.assign(this, p);
    this.mesh.position.set(seat.x, -0.5, -0.78);
    this.mesh.rotation.x = -0.75;
    this.mesh.renderOrder = 5;
    parent.add(this.mesh);
    this._last = '';
  }

  draw(kmh, g, label) {
    const key = `${Math.round(kmh)}|${g.toFixed(1)}|${label}`;
    if (key === this._last) return;
    this._last = key;
    const c = this.ctx, W = this.canvas.width, H = this.canvas.height;
    c.clearRect(0, 0, W, H);
    roundRect(c, 4, 4, W - 8, H - 8, 26);
    c.fillStyle = 'rgba(12,16,22,0.88)';
    c.fill();
    c.lineWidth = 5; c.strokeStyle = '#ffb347'; c.stroke();
    c.fillStyle = '#ffffff';
    c.textBaseline = 'alphabetic';
    c.font = 'bold 112px "Segoe UI", Arial, sans-serif';
    c.textAlign = 'right';
    c.fillText(String(Math.round(kmh)), 290, 130);
    c.font = 'bold 40px "Segoe UI", Arial, sans-serif';
    c.textAlign = 'left';
    c.fillStyle = '#ffb347';
    c.fillText('км/ч', 302, 128);
    c.fillStyle = g > 3.5 || g < -0.3 ? '#ff6a5a' : '#9fe0ff';
    c.fillText(`${g.toFixed(1)} G`, 302, 82);
    c.font = '34px "Segoe UI", Arial, sans-serif';
    c.textAlign = 'center';
    c.fillStyle = '#d8e2ec';
    c.fillText(label, W / 2, 196);
    this.tex.needsUpdate = true;
  }
}

/** Large floating panel shown in the station: title, instructions, results. Also used for toasts. */
export class InfoPanel {
  constructor(parent, seat) {
    const p = canvasPlane(1.6, 1.0, 1024, 640);
    Object.assign(this, p);
    this.mesh.position.set(seat.x, 0.05, -2.6);
    this.mesh.renderOrder = 6;
    parent.add(this.mesh);

    const t = canvasPlane(0.9, 0.16, 768, 136);
    this.toast = t;
    t.mesh.position.set(seat.x, -0.18, -1.3);
    t.mesh.renderOrder = 7;
    t.mesh.visible = false;
    parent.add(t.mesh);
    this._toastTime = 0;
  }

  show(title, lines, highlight) {
    const c = this.ctx, W = this.canvas.width, H = this.canvas.height;
    c.clearRect(0, 0, W, H);
    roundRect(c, 6, 6, W - 12, H - 12, 40);
    c.fillStyle = 'rgba(14,20,30,0.86)';
    c.fill();
    c.lineWidth = 8; c.strokeStyle = '#d23a26'; c.stroke();
    c.textAlign = 'center';
    c.fillStyle = '#ffd38a';
    c.font = 'bold 76px "Segoe UI", Arial, sans-serif';
    c.fillText(title, W / 2, 104);
    c.font = '40px "Segoe UI", Arial, sans-serif';
    c.fillStyle = '#e8eef5';
    lines.forEach((l, i) => c.fillText(l, W / 2, 190 + i * 56));
    if (highlight) {
      c.font = 'bold 54px "Segoe UI", Arial, sans-serif';
      c.fillStyle = '#7dff9a';
      c.fillText(highlight, W / 2, H - 52);
    }
    this.tex.needsUpdate = true;
    this.mesh.visible = true;
  }

  hide() { this.mesh.visible = false; }

  showToast(text, seconds = 1.8) {
    const t = this.toast, c = t.ctx, W = t.canvas.width, H = t.canvas.height;
    c.clearRect(0, 0, W, H);
    roundRect(c, 4, 4, W - 8, H - 8, 30);
    c.fillStyle = 'rgba(10,14,20,0.85)';
    c.fill();
    c.fillStyle = '#ffffff';
    c.font = 'bold 50px "Segoe UI", Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, W / 2, H / 2 + 2);
    t.tex.needsUpdate = true;
    t.mesh.visible = true;
    this._toastTime = seconds;
  }

  update(dt) {
    if (this._toastTime > 0) {
      this._toastTime -= dt;
      if (this._toastTime <= 0) this.toast.mesh.visible = false;
    }
  }
}

export const TITLE = RIDE_NAME;
