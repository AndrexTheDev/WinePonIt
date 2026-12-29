import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Paint a geometry's vertices a single colour (used for vertex-colour batching).
export function paint(geo, hex) {
  const c = new THREE.Color(hex);
  const count = geo.attributes.position.count;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

// Translate a geometry in place (returns it for chaining).
export function move(geo, x, y, z) {
  geo.translate(x, y, z);
  return geo;
}

// Merge an array of (already colour-painted) geometries into one mesh geometry.
export function batch(geos) {
  return mergeGeometries(geos, false);
}

// A bevelled-ish box: a box with its own colour, optionally shifted.
export function box(w, h, d, hex, x = 0, y = 0, z = 0, seg = 1) {
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
  paint(g, hex);
  return move(g, x, y, z);
}

export function cylinder(r, h, hex, x = 0, y = 0, z = 0, radial = 12) {
  const g = new THREE.CylinderGeometry(r, r, h, radial);
  paint(g, hex);
  return move(g, x, y, z);
}

// Rounded visual only matters for normals; BoxGeometry is fine for our low-poly look.
export function makeVertexColorMaterial(opts = {}) {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: opts.roughness ?? 0.85,
    metalness: opts.metalness ?? 0.05,
    flatShading: opts.flatShading ?? true,
  });
}
