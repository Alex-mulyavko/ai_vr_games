import * as THREE from 'three';

/** Returns a non-indexed copy of the geometry with a constant vertex colour (for merging). */
export function colorize(geo, color) {
  geo = geo.index ? geo.toNonIndexed() : geo;
  if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}
