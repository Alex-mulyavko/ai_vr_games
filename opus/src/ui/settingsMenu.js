import * as THREE from 'three';

/**
 * VR settings menu: a canvas panel in front of the player, navigated with the thumbstick.
 * items: [{ label, value(): string|boolean, activate(dir) , section? }]
 */
export class SettingsMenu {
  constructor(parent, seat, items) {
    this.items = items;
    this.index = 0;
    this.open = false;
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.rowH = 54;
    this.headerH = 120;
    this.visible = Math.min(items.length, 16);
    this.top = 0;
    this.canvas.height = this.headerH + this.visible * this.rowH + 90;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    const w = 1.15, h = (w * this.canvas.height) / this.canvas.width;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, fog: false, depthWrite: false, toneMapped: false }),
    );
    this.mesh.position.set(seat.x, 0.02, -1.45);
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  toggle() {
    this.open = !this.open;
    this.mesh.visible = this.open;
    if (this.open) this.draw();
    return this.open;
  }

  move(d) {
    if (!this.open) return;
    this.index = (this.index + d + this.items.length) % this.items.length;
    this.draw();
  }

  activate(dir = 0) {
    if (!this.open) return;
    this.items[this.index].activate(dir);
    this.draw();
  }

  refresh() { if (this.open) this.draw(); }

  draw() {
    const g = this.ctx, W = this.canvas.width, H = this.canvas.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(12,17,26,0.92)';
    roundRect(g, 4, 4, W - 8, H - 8, 34);
    g.fill();
    g.lineWidth = 6; g.strokeStyle = '#d23a26'; g.stroke();
    g.fillStyle = '#ffd38a';
    g.font = 'bold 60px "Segoe UI", Arial, sans-serif';
    g.textAlign = 'center';
    g.fillText('Настройки', W / 2, 78);

    // keep the selection inside the visible window
    if (this.index < this.top) this.top = this.index;
    if (this.index >= this.top + this.visible) this.top = this.index - this.visible + 1;
    if (this.top > 0) { g.fillStyle = '#9fb0c2'; g.textAlign = 'center'; g.font = '28px Arial'; g.fillText('▲', W / 2, this.headerH - 8); }
    if (this.top + this.visible < this.items.length) { g.fillStyle = '#9fb0c2'; g.textAlign = 'center'; g.font = '28px Arial'; g.fillText('▼', W / 2, this.headerH + this.visible * this.rowH + 20); }
    this.items.forEach((it, i) => {
      if (i < this.top || i >= this.top + this.visible) return;
      const y = this.headerH + (i - this.top) * this.rowH;
      if (it.section) {
        g.fillStyle = 'rgba(255,255,255,0.12)';
        g.fillRect(40, y - 2, W - 80, 2);
        g.fillStyle = '#7f93a8'; g.font = '22px "Segoe UI", Arial, sans-serif'; g.textAlign = 'right';
        g.fillText(it.section, W - 60, y + 14);
      }
      if (i === this.index) {
        g.fillStyle = 'rgba(255,179,71,0.22)';
        roundRect(g, 30, y + 2, W - 60, this.rowH - 6, 14);
        g.fill();
      }
      g.textAlign = 'left';
      g.font = '36px "Segoe UI", Arial, sans-serif';
      g.fillStyle = '#e8eef5';
      g.fillText(it.label, 60, y + 38);
      const v = it.value();
      g.textAlign = 'right';
      if (typeof v === 'boolean') {
        // switch
        const x = W - 150, yy = y + 12;
        g.fillStyle = v ? '#3ecf6e' : '#4a5361';
        roundRect(g, x, yy, 90, 34, 17);
        g.fill();
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(v ? x + 73 : x + 17, yy + 17, 13, 0, Math.PI * 2);
        g.fill();
      } else {
        g.fillStyle = '#ffb347';
        g.font = 'bold 36px "Segoe UI", Arial, sans-serif';
        g.fillText(String(v), W - 60, y + 38);
      }
    });
    g.textAlign = 'center';
    g.font = '30px "Segoe UI", Arial, sans-serif';
    g.fillStyle = '#9fb0c2';
    g.fillText('Стик ↑↓ — выбор · Курок / стик ←→ — изменить · Гриф — закрыть', W / 2, H - 36);
    this.tex.needsUpdate = true;
  }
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

/** Desktop: checkboxes / selects in the HTML overlay, grouped. */
export function buildDesktopSettings(container, groups, settings) {
  for (const [title, options] of groups) {
    const box = document.createElement('details');
    box.className = 'gfx';
    box.innerHTML = '<summary>' + title + '</summary>';
    for (const o of options) {
      const label = document.createElement('label');
      if (o.choices) {
        const sel = document.createElement('select');
        for (const [v, t] of o.choices) { const op = document.createElement('option'); op.value = v; op.textContent = t; sel.appendChild(op); }
        sel.addEventListener('change', () => settings.set(o.key, sel.value));
        settings.on(o.key, (v) => { sel.value = v; });
        label.append(o.label + ': ', sel);
      } else {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.addEventListener('change', () => settings.set(o.key, cb.checked));
        settings.on(o.key, (v) => { cb.checked = v; });
        label.append(cb, ' ' + o.label + (o.note ? ` (${o.note})` : ''));
      }
      box.appendChild(label);
    }
    container.appendChild(box);
  }
}
