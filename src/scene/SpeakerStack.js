import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

function withStaticColor(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

// A BoxGeometry whose vertex colours are driven by UV height (bottom dark → top bright).
// This lets every light/VU segment share ONE emissive material.
function vuBox(w, h, d, x, y, z) {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(x, y, z);
  const pos = geo.attributes.position;
  const n = pos.count;
  const arr = new Float32Array(n * 3);
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 0; i < n; i++) {
    const yy = pos.getY(i);
    if (yy < yMin) yMin = yy;
    if (yy > yMax) yMax = yy;
  }
  const span = Math.max(1e-5, yMax - yMin);
  for (let i = 0; i < n; i++) {
    const t = (pos.getY(i) - yMin) / span; // 0 bottom .. 1 top
    const v = 0.06 + 0.94 * t;
    arr[i * 3] = v;
    arr[i * 3 + 1] = v;
    arr[i * 3 + 2] = v;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

const VU_LEVELS = 10;

const CAB_BODY = '#17191f';
const CAB_FRONT = '#0c0d11';
const CAB_TRIM = '#2c3038';
const CAB_METAL = '#3a3f49';
const CAB_HORN = '#0a0b0e';
const CAB_COIL = '#d98a3a';

// One cab = body + front baffle + corner trims + feet + VU column (merged to 1 geometry).
function buildCab({ w, h, d, feet = true, vu = true }) {
  const parts = [];
  parts.push(withStaticColor(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), CAB_BODY));
  parts.push(withStaticColor(new THREE.BoxGeometry(w * 0.92, h * 0.9, 0.05).translate(0, h / 2, d / 2 + 0.01), CAB_FRONT));
  // edge trims (top + bottom bands)
  const t = 0.05;
  parts.push(withStaticColor(new THREE.BoxGeometry(w * 1.01, t, 0.09).translate(0, h - t / 2, d / 2), CAB_TRIM));
  parts.push(withStaticColor(new THREE.BoxGeometry(w * 1.01, t, 0.09).translate(0, t / 2, d / 2), CAB_TRIM));
  // side trims
  parts.push(withStaticColor(new THREE.BoxGeometry(0.05, h, 0.09).translate(-w / 2 + 0.02, h / 2, d / 2), CAB_TRIM));
  parts.push(withStaticColor(new THREE.BoxGeometry(0.05, h, 0.09).translate(w / 2 - 0.02, h / 2, d / 2), CAB_TRIM));
  if (feet) {
    const fx = w / 2 - 0.14;
    const fz = d / 2 - 0.14;
    for (const [sx, sz] of [[fx, fz], [-fx, fz], [fx, -fz], [-fx, -fz]]) {
      parts.push(withStaticColor(new THREE.BoxGeometry(0.11, 0.1, 0.11).translate(sx, -0.05, sz), CAB_METAL));
    }
  }
  if (vu) {
    // vertical VU column on the left front
    const colW = 0.09;
    const colX = -w / 2 + 0.16;
    const baseY = h * 0.12;
    const segH = (h * 0.76) / VU_LEVELS;
    for (let i = 0; i < VU_LEVELS; i++) {
      const y = baseY + i * segH + segH * 0.5;
      parts.push(vuBox(colW, segH * 0.72, 0.03, colX, y, d / 2 + 0.035));
    }
  }
  return mergeGeometries(parts, false);
}

function buildPlinth(w = 1.5, h = 0.32, d = 1.35) {
  const parts = [];
  parts.push(withStaticColor(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), '#0e1014'));
  parts.push(withStaticColor(new THREE.BoxGeometry(w * 0.96, 0.04, 0.04).translate(0, h - 0.06, d / 2 + 0.02), CAB_METAL));
  return mergeGeometries(parts, false);
}

// ---------------------------------------------------------------------------
// Stack blueprints
// ---------------------------------------------------------------------------

const BLUEPRINTS = {
  // Tall conventional stack: sub → mid/bass → top
  classic: {
    cabs: [
      { w: 1.2, h: 1.35, d: 1.1, feet: false, vu: true },
      { w: 1.1, h: 1.0, d: 1.0, feet: false, vu: true },
      { w: 1.0, h: 0.75, d: 0.9, feet: false, vu: true },
    ],
    drivers: [
      { r: 0.42, type: 'cone', cab: 0, y: 0.62 },
      { r: 0.17, type: 'cone', cab: 1, y: 0.42 },
      { r: 0.17, type: 'cone', cab: 1, y: 0.78 },
      { r: 0.2, type: 'horn', cab: 2, y: 0.38 },
    ],
    plinth: true,
  },
  // Wide bass bin + mid + top
  arena: {
    cabs: [
      { w: 1.5, h: 1.15, d: 1.2, feet: false, vu: true },
      { w: 1.25, h: 0.95, d: 1.05, feet: false, vu: true },
      { w: 1.05, h: 0.72, d: 0.9, feet: false, vu: true },
    ],
    drivers: [
      { r: 0.45, type: 'cone', cab: 0, y: 0.57, x: -0.34 },
      { r: 0.45, type: 'cone', cab: 0, y: 0.57, x: 0.34 },
      { r: 0.19, type: 'cone', cab: 1, y: 0.48 },
      { r: 0.2, type: 'horn', cab: 2, y: 0.36 },
    ],
    plinth: true,
  },
};

// SpeakerStack: instanced drivers + merged cabinets, synced to the audio bus.
export class SpeakerStack {
  constructor({ bus, blueprint = 'classic', palette = '#ff2d75', side = 1 }) {
    this.bus = bus;
    this.group = new THREE.Group();
    this.side = side;
    this._mats = [];
    this._geos = [];
    this._unsubs = [];
    this.beatPulse = 0;

    const bp = BLUEPRINTS[blueprint] || BLUEPRINTS.classic;

    // cab Y offsets (stacked bottom → top)
    let y = 0;
    const cabY = [];
    for (const c of bp.cabs) {
      cabY.push(y);
      y += c.h;
    }
    this.height = y + (bp.plinth ? 0.32 : 0);

    // --- cabinet batch (each cab translated to its stacked height) ---
    const cabGeos = bp.cabs.map((c, i) => buildCab(c).translate(0, cabY[i], 0));
    const cabGeo = mergeGeometries(cabGeos, false);
    const cabMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.35,
    });
    const cabinet = new THREE.Mesh(cabGeo, cabMat);
    this._geos.push(cabGeo);
    this._mats.push(cabMat);
    this.group.add(cabinet);
    this._geos.push(...cabGeos);

    if (bp.plinth) {
      const pg = buildPlinth();
      const pm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.5 });
      const plinth = new THREE.Mesh(pg, pm);
      plinth.position.y = -0.32;
      this._geos.push(pg);
      this._mats.push(pm);
      this.group.add(plinth);
    }

    // --- light/VU material (emissive, vertex colour = brightness) ---
    this.vuMat = new THREE.MeshStandardMaterial({
      color: '#000000',
      emissive: palette,
      emissiveIntensity: 2.2,
      vertexColors: true,
      roughness: 0.4,
      metalness: 0.0,
    });
    // Wait: with color black the vertex colour still multiplies emissive in
    // MeshStandardMaterial? No — emissive is not multiplied by vertex colour.
    // So we drive emissiveIntensity on the whole plane instead, and vertex colour
    // modulates the *diffuse* which reads as the dark "unlit" part of the column.
    // Set color to a dim white so unlit segments remain faintly visible.
    this.vuMat.color = new THREE.Color('#111318');
    this._mats.push(this.vuMat);

    // --- instanced drivers ---
    const coneGeo = new THREE.ConeGeometry(1, 0.34, 26, 1, true);
    coneGeo.rotateX(Math.PI / 2); // base toward -Z, apex toward +Z
    coneGeo.translate(0, 0, 0.08);
    const hornGeo = new THREE.CylinderGeometry(0.46, 0.2, 0.34, 20, 1, true);
    hornGeo.rotateX(Math.PI / 2);
    hornGeo.translate(0, 0, 0.05);
    const ringGeo = new THREE.TorusGeometry(1, 0.09, 10, 28);
    ringGeo.translate(0, 0, 0.16);
    const dustGeo = new THREE.CircleGeometry(0.34, 20);
    dustGeo.translate(0, 0, 0.2);

    this.coneMat = new THREE.MeshStandardMaterial({
      color: '#0b0c10',
      emissive: palette,
      emissiveIntensity: 0.15,
      roughness: 0.55,
      metalness: 0.55,
      side: THREE.DoubleSide,
    });
    this.ringMat = new THREE.MeshStandardMaterial({
      color: '#050507',
      emissive: palette,
      emissiveIntensity: 0.8,
      roughness: 0.35,
      metalness: 0.2,
    });
    this.dustMat = new THREE.MeshStandardMaterial({
      color: '#161a22',
      emissive: palette,
      emissiveIntensity: 0.25,
      roughness: 0.7,
      metalness: 0.05,
    });
    this.hornMat = new THREE.MeshStandardMaterial({
      color: '#0d0e12',
      emissive: palette,
      emissiveIntensity: 0.1,
      roughness: 0.5,
      metalness: 0.5,
      side: THREE.DoubleSide,
    });
    this._mats.push(this.coneMat, this.ringMat, this.dustMat, this.hornMat);
    this._geos.push(coneGeo, hornGeo, ringGeo, dustGeo);

    // Build the driver instance lists
    const coneDrivers = bp.drivers.filter((d) => d.type === 'cone');
    const hornDrivers = bp.drivers.filter((d) => d.type === 'horn');

    const makeInstanced = (drivers, geo, mat, extraScale = 1) => {
      if (!drivers.length) return null;
      const im = new THREE.InstancedMesh(geo, mat, drivers.length);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.userData.drivers = drivers.map((d) => ({
        r: d.r,
        x: d.x || 0,
        y: cabY[d.cab] + d.y,
        z: bp.cabs[d.cab].d / 2 + 0.03,
      }));
      im.userData.xs = new Float32Array(drivers.length).fill(0);
      im.frustumCulled = false;
      this.group.add(im);
      return im;
    };

    this.coneIM = makeInstanced(coneDrivers, coneGeo, this.coneMat);
    this.ringIM = makeInstanced(coneDrivers, ringGeo, this.ringMat);
    this.dustIM = makeInstanced(coneDrivers, dustGeo, this.dustMat);
    this.hornIM = makeInstanced(hornDrivers, hornGeo, this.hornMat);

    this._driverCount = coneDrivers.length;
    this._hornCount = hornDrivers.length;

    // --- VU light bars (one instanced mesh, additive) ---
    const vuGeo = new THREE.BoxGeometry(1, 1, 1);
    vuGeo.translate(0, 0.5, 0);
    this.vuMatLight = new THREE.MeshBasicMaterial({
      color: palette,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this._mats.push(this.vuMatLight);
    this._geos.push(vuGeo);

    const vuItems = [];
    bp.cabs.forEach((c, ci) => {
      if (!c.vu) return;
      const colX = -c.w / 2 + 0.16;
      const baseY = cabY[ci] + c.h * 0.12;
      const colH = c.h * 0.76;
      const segH = colH / VU_LEVELS;
      const colZ = c.d / 2 + 0.05;
      for (let i = 0; i < VU_LEVELS; i++) {
        vuItems.push({
          x: colX,
          y: baseY + i * segH,
          z: colZ,
          w: 0.075,
          h: segH * 0.62,
        });
      }
    });
    this.vuIM = new THREE.InstancedMesh(vuGeo, this.vuMatLight, vuItems.length);
    this.vuIM.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.vuIM.userData.items = vuItems;
    this.vuIM.frustumCulled = false;
    this.group.add(this.vuIM);

    // --- bounce LED strip under the plinth ---
    const stripGeo = new THREE.BoxGeometry(1, 1, 1);
    stripGeo.translate(0, 0.5, 0);
    this.strip = new THREE.Mesh(stripGeo, this.vuMatLight);
    this.strip.scale.set(bp.cabs[0].w * 1.05, 0.06, 0.06);
    this.strip.position.set(0, bp.plinth ? -0.32 : 0.0, bp.cabs[0].d / 2 + 0.02);
    this._geos.push(stripGeo);
    this.group.add(this.strip);

    // --- realtime state ---
    this.bass = 0;
    this.mid = 0;
    this.treble = 0;
    this.beatPulse = 0;
    this._vu = 0;
    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color(palette);
    this.setPalette(palette);

    this._unsubs.push(
      this.bus.on('beat', (e) => {
        this.beatPulse = Math.max(this.beatPulse, 0.55 + (e.strength || 0.5) * 0.45);
      }),
      this.bus.on('drop', () => {
        this.beatPulse = 1.2;
      })
    );

    this.update(0, 0, 0, 1 / 60);
  }

  setPalette(hex) {
    const c = new THREE.Color(hex);
    this._color.copy(c);
    this.vuMat.emissive.copy(c);
    this.vuMatLight.color.copy(c);
    this.coneMat.emissive.copy(c);
    this.ringMat.emissive.copy(c);
    this.dustMat.emissive.copy(c);
    this.hornMat.emissive.copy(c);
  }

  update(bass, mid, treble, dt, playing = true) {
    this.bass = bass;
    this.mid = mid;
    this.treble = treble;

    // decay beat pulse
    this.beatPulse = Math.max(0, this.beatPulse - dt * 2.6);

    const pulse = playing ? bass * 0.6 + this.beatPulse * 0.55 : 0;
    const wobble = playing ? this.beatPulse * 0.09 * this.side : 0;

    // --- driver animation (all via instance matrices) ---
    const dummy = this._dummy;
    const animateIM = (im, kind) => {
      if (!im) return;
      const drv = im.userData.drivers;
      for (let i = 0; i < drv.length; i++) {
        const d = drv[i];
        const s = 1 + pulse * 0.35;
        const push = kind === 'horn' ? 0 : pulse * 0.22;
        dummy.position.set(d.x, d.y, d.z + push);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(d.r * s, d.r * s, kind === 'horn' ? 0.9 : 1);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
    };

    animateIM(this.coneIM, 'cone');
    animateIM(this.ringIM, 'ring');
    animateIM(this.dustIM, 'dust');
    animateIM(this.hornIM, 'horn');

    // --- VU meter bars ---
    const vuItems = this.vuIM.userData.items;
    const level = playing ? Math.min(1, Math.max(bass, this.beatPulse * 0.8, this._vu)) : 0;
    // per-frame temporal smoothing so the VU rises/falls naturally
    const target = playing ? Math.min(1, bass * 0.85 + this.beatPulse * 0.35 + 0.08) : 0;
    this._vu += (target - this._vu) * Math.min(1, dt * 14);
    const active = this._vu * VU_LEVELS;
    for (let i = 0; i < vuItems.length; i++) {
      const it = vuItems[i];
      const levelIndex = i % VU_LEVELS; // bar index inside its column
      const on = levelIndex < active;
      const segScale = on ? 1 : 0.001;
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(it.w, it.h * segScale, 0.02);
      if (!on) dummy.position.y -= 1000;
      dummy.updateMatrix();
      this.vuIM.setMatrixAt(i, dummy.matrix);
    }
    this.vuIM.instanceMatrix.needsUpdate = true;

    // --- emissive intensities ---
    const lvl = playing ? 1 : 0;
    this.coneMat.emissiveIntensity = 0.12 + (bass * 0.55 + this.beatPulse * 0.35) * lvl;
    this.ringMat.emissiveIntensity = 0.45 + (bass * 1.15 + this.beatPulse * 1.25 + this.treble * 0.4) * lvl;
    this.dustMat.emissiveIntensity = 0.15 + (bass * 0.8 + this.beatPulse * 0.6) * lvl;
    this.hornMat.emissiveIntensity = 0.08 + (treble * 1.4 + this.beatPulse * 0.5) * lvl;
    this.vuMat.emissiveIntensity = 0.4 + (bass * 1.2 + this.beatPulse * 1.2) * lvl;
    this.vuMatLight.color.copy(this._color);
    this.vuMatLight.opacity = 0.2 + Math.min(1, this._vu + this.beatPulse * 0.4) * 0.6 * lvl;

    // whole-stack micro bounce + sway
    this.group.position.y = pulse * 0.06;
    this.group.rotation.z = wobble;
  }

  dispose() {
    for (const u of this._unsubs) u?.();
    this._unsubs = [];
    for (const g of this._geos) g.dispose?.();
    for (const m of this._mats) m.dispose?.();
    this.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose?.();
    });
  }
}
