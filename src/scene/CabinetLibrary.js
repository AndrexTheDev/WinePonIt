// CabinetLibrary — loads the Blender-built speaker cabinet GLBs + manifest and
// hands out cached geometries/materials.  All geometry is shared: a stack is a
// handful of Mesh nodes referencing the same buffers, and drivers are drawn
// with InstancedMesh (one draw call per driver type + part).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const BASE = (import.meta.env && import.meta.env.BASE_URL) || '/';
const IDENTITY = new THREE.Matrix4();

export class CabinetLibrary {
  constructor() {
    this.manifest = null;
    this.loaded = false;
    this.error = null;
    this._cabinetCache = new Map(); // 'kind__scheme' -> Promise<{body, glow}>
    this._driverCache = new Map(); // 'driver18' -> Promise<{frame,ring,cone,cap}>
    this._gltf = new GLTFLoader();
    this._ownedMaterials = [];
    this.glowMaterial = null;
    this._textureLoader = null;
  }

  async load() {
    if (this.loaded) return this.manifest;
    const url = new URL('models/manifest.json', new URL(BASE, document.baseURI)).href;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`manifest ${res.status}`);
    this.manifest = await res.json();
    this._baseUrl = new URL('./', url).href;
    this.loaded = true;

    // shared emissive material for every "glow" mesh (rings, LED strips)
    this.glowMaterial = new THREE.MeshStandardMaterial({
      color: 0x050505,
      emissive: 0xffffff,
      emissiveIntensity: 1.6,
      roughness: 0.4,
      metalness: 0.0,
      vertexColors: false,
      side: THREE.FrontSide,
    });
    this._ownedMaterials.push(this.glowMaterial);
    return this.manifest;
  }

  async _loadGltf(relPath) {
    const gltf = await this._gltf.loadAsync(this._baseUrl + relPath);
    return gltf;
  }

  // Pull {geometry, name} out of a loaded gltf, baking node transforms into
  // the geometry so every instance shares the same buffer with identity nodes.
  _extract(gltf) {
    const out = [];
    gltf.scene.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(gltf.scene.matrixWorld).invert();
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry;
      const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      if (!m.equals(IDENTITY)) g.applyMatrix4(m);
      out.push({ geo: g, name: o.name });
    });
    return out;
  }

  async getCabinet(kind, scheme) {
    const key = `${kind}__${scheme}`;
    if (this._cabinetCache.has(key)) return this._cabinetCache.get(key);
    const p = (async () => {
      const gltf = await this._loadGltf(`cabinets/${key}.glb`);
      let body = null;
      let glow = null;
      for (const part of this._extract(gltf)) {
        if (part.name.includes('glow')) {
          glow = part.geo;
        } else {
          body = part.geo;
        }
      }
      return { body, glow };
    })();
    this._cabinetCache.set(key, p);
    return p;
  }

  async getDriver(type) {
    if (this._driverCache.has(type)) return this._driverCache.get(type);
    const p = (async () => {
      const gltf = await this._loadGltf(`drivers/${type}.glb`);
      const parts = {};
      for (const part of this._extract(gltf)) {
        const short = part.name.split('__').pop();
        parts[short] = part.geo;
      }
      return parts;
    })();
    this._driverCache.set(type, p);
    return p;
  }

  // The "body" material used for all opaque cabinet + driver geometry: white
  // base colour × vertex colours, roughness a little above matte plastic.
  get bodyMaterial() {
    if (!this._bodyMaterial) {
      this._bodyMaterial = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.62,
        metalness: 0.08,
        side: THREE.FrontSide,
      });
      this._ownedMaterials.push(this._bodyMaterial);
    }
    return this._bodyMaterial;
  }

  // Compute levels + height for a user-composed tower: [{kind, scheme?}, ...]
  // bottom→top.  Used by the future tower builder (persistable as plain JSON).
  resolveCustomStack(levels) {
    let z = 0;
    const out = [];
    for (const lv of levels) {
      const k = this.manifest.kinds[lv.kind];
      if (!k) continue;
      const scheme = lv.scheme && this.manifest.schemes[lv.scheme] ? lv.scheme : defaultScheme(lv.kind, out.length);
      out.push({ kind: lv.kind, scheme, z, w: k.w, h: k.h, d: k.d });
      z += k.h;
    }
    return { levels: out, height: z };
  }

  // Build a complete stack from a manifest stack preset.
  //   schemes: optional array of scheme ids per level (falls back to kind default)
  //   Returns { group, slots, height, driverTypes }
  // stackId: preset id from manifest.stacks, or an array of {kind, scheme}
  // for a custom tower (see resolveCustomStack).
  async buildStack(stackId, schemes = null) {
    let levels, height;
    if (Array.isArray(stackId)) {
      const custom = this.resolveCustomStack(stackId);
      levels = custom.levels;
      height = custom.height;
    } else {
      const stack = this.manifest.stacks[stackId];
      if (!stack) throw new Error(`unknown stack ${stackId}`);
      levels = stack.levels;
      height = stack.height;
    }
    const group = new THREE.Group();
    const slots = [];
    const bodyMat = this.bodyMaterial;

    const jobs = levels.map(async (lvl, i) => {
      let scheme = (lvl.scheme && this.manifest.schemes[lvl.scheme] ? lvl.scheme : null)
        || (schemes && schemes[i] ? schemes[i] : defaultScheme(lvl.kind, i));
      if (!this.manifest.schemes[scheme]) scheme = defaultScheme(lvl.kind, i);
      const cab = await this.getCabinet(lvl.kind, scheme);
      const g = new THREE.Group();
      g.position.set(0, lvl.z, 0);
      if (cab.body) {
        const m = new THREE.Mesh(cab.body, bodyMat);
        m.matrixAutoUpdate = false;
        g.add(m);
      }
      if (cab.glow) {
        const m = new THREE.Mesh(cab.glow, this.glowMaterial);
        m.matrixAutoUpdate = false;
        g.add(m);
      }
      // driver slots for this cabinet
      const kindDrivers = this.manifest.kinds[lvl.kind].drivers;
      for (const d of kindDrivers) {
        slots.push({
          type: d.type,
          x: d.pos[0],
          y: lvl.z + d.pos[1],
          z: d.pos[2],
        });
      }
      return { g, i };
    });
    const built = await Promise.all(jobs);
    built.sort((a, b) => a.i - b.i);
    for (const b of built) group.add(b.g);

    return { group, slots, height };
  }

  // Build a DriverBank (instanced meshes) for a list of slots in a group's local space.
  async buildDriverBank(slots, bodyMat = this.bodyMaterial) {
    // group slots by driver type
    const byType = new Map();
    for (const s of slots) {
      if (!byType.has(s.type)) byType.set(s.type, []);
      byType.get(s.type).push(s);
    }
    const bank = new THREE.Group();
    const entries = [];
    for (const [type, list] of byType) {
      const parts = await this.getDriver(type);
      const make = (geo, mat, dynamic) => {
        if (!geo) return null;
        const im = new THREE.InstancedMesh(geo, mat, list.length);
        im.instanceMatrix.setUsage(dynamic ? THREE.DynamicDrawUsage : THREE.StaticDrawUsage);
        im.frustumCulled = false;
        bank.add(im);
        return im;
      };
      const frameIM = make(parts.frame, bodyMat, false);
      const ringIM = make(parts.ring, this.glowMaterial, false);
      const coneIM = make(parts.cone, bodyMat, true);
      const capIM = make(parts.cap, bodyMat, true);
      const entry = { type, list, frameIM, ringIM, coneIM, capIM };
      entries.push(entry);
      // write static matrices for frame + ring; initial for cone + cap
      for (const im of [frameIM, ringIM, coneIM, capIM]) {
        if (!im) continue;
        list.forEach((s, i) => {
          im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(s.x, s.y, s.z));
        });
        im.instanceMatrix.needsUpdate = true;
      }
    }
    return { group: bank, entries };
  }

  dispose() {
    for (const m of this._ownedMaterials) m.dispose?.();
  }
}

// Default scheme per cabinet kind and level (rasta sub, gold kick, black tops —
// the reference stack look).
export function defaultScheme(kind, levelIndex) {
  if (kind === 'sub18' || kind === 'scoop') return levelIndex === 0 ? 'rasta' : 'rasta_g';
  if (kind === 'kick15') return 'gold';
  if (kind === 'mid12') return levelIndex % 2 ? 'rasta_y' : 'black';
  if (kind === 'line') return 'black';
  if (kind === 'tweeter') return 'black';
  return 'black';
}
