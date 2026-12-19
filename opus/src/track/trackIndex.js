/** Horizontal grid over track samples for fast "is the track near this spot" queries. */
export class TrackIndex {
  constructor(track, cell = 10, stride = 4) {
    this.track = track;
    this.cell = cell;
    this.map = new Map();
    for (let i = 0; i < track.count; i += stride) {
      const x = track.pos[i * 3], z = track.pos[i * 3 + 2];
      const k = this._key(Math.floor(x / cell), Math.floor(z / cell));
      let list = this.map.get(k);
      if (!list) this.map.set(k, (list = []));
      list.push(i);
    }
  }

  _key(ix, iz) {
    return ix * 73856093 ^ iz * 19349663;
  }

  /** Calls fn(i, dx, dz) for every indexed sample within radius r (horizontally). */
  forEachNear(x, z, r, fn) {
    const c = this.cell;
    const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
    const z0 = Math.floor((z - r) / c), z1 = Math.floor((z + r) / c);
    const p = this.track.pos;
    const r2 = r * r;
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const list = this.map.get(this._key(ix, iz));
        if (!list) continue;
        for (const i of list) {
          const dx = p[i * 3] - x, dz = p[i * 3 + 2] - z;
          if (dx * dx + dz * dz <= r2) {
            if (fn(i, dx, dz) === false) return;
          }
        }
      }
    }
  }

  /** Horizontal distance to the nearest track sample, or `r` if none within r. */
  distance(x, z, r = 40) {
    let best = r * r;
    this.forEachNear(x, z, r, (i, dx, dz) => {
      const d = dx * dx + dz * dz;
      if (d < best) best = d;
    });
    return Math.sqrt(best);
  }
}
