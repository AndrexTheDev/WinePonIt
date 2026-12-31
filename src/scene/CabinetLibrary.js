// CabinetLibrary — loads the Blender-built speaker cabinet GLBs + manifest (v2)
// and hands out cached geometries.  All geometry is shared: a stack is a set of
// Mesh nodes referencing the same buffers, and drivers are drawn with
// InstancedMesh (one draw call per driver variant × part).
//
// manifest v2:
//   kinds[kind]   = {w,h,d,category,schemes, driversByScheme:{scheme:[{type,variant,pos:[x,z]}]}}
//   schemes[id]   = {body, layout, cap, hornFrame, glow, accent}
//   drivers[name] = {base, variant, kind}          (name = "<type>_<variant>")
//   stacks[id]    = {levels:[{z,h,items:[{kind,x,w,h,d}]}], height}
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { store } from '../state.js';

const BASE = (import.meta.env && import.meta.env.BASE_URL) || '/';
const IDENTITY = new THREE.Matrix4();

export class CabinetLibrary {
  constructor() {
    this.manifest = null;
    this.loaded = false;
    this._cabinetCache = new Map();
    this._driverCache = new Map();
    this._gltf = new GLTFLoader();
    this._ownedMaterials = [];
    this.glowMaterial = null;
  }

  async load() {
    if (this.loaded) return this.manifest;
    const url = new URL('models/manifest.json', new URL(BASE, document.baseURI)).href;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`manifest ${res.status}`);
    this.manifest = await res.json();
    this._baseUrl = new URL('./', url).href;
    this.loaded = true;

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
      const gltf = await this._gltf.loadAsync(`${this._baseUrl}cabinets/${key}.glb`);
      let body = null;
      let glow = null;
      for (const part of this._extract(gltf)) {
        if (part.name.includes('glow')) glow = part.geo;
        else body = part.geo;
      }
      return { body, glow };
    })();
    this._cabinetCache.set(key, p);
    return p;
  }

  // driverName = manifest driver variant name, e.g. "driver18_gold"
  async getDriver(driverName) {
    if (this._driverCache.has(driverName)) return this._driverCache.get(driverName);
    const p = (async () => {
      const gltf = await this._gltf.loadAsync(`${this._baseUrl}drivers/${driverName}.glb`);
      const parts = {};
      for (const part of this._extract(gltf)) {
        const short = part.name.split('__').pop();
        parts[short] = part.geo;
      }
      return parts;
    })();
    this._driverCache.set(driverName, p);
    return p;
  }

  // Cabinet finishes: "matte" is the original reference look; "gloss" is the
  // pro lacquer (Funktion-One / Void RAL) and "steel" a bare powder-coated
  // frame finish.  The scheme's manifest `finish` picks one, `cabFinish`
  // in the store can force one for every cabinet.
  _materialForFinish(finish) {
    if (!this._materials) this._materials = new Map();
    if (this._materials.has(finish)) return this._materials.get(finish);
    const spec = {
      matte: { roughness: 0.58, metalness: 0.06, emissiveIntensity: 0.32, envMapIntensity: 0.5, clearcoat: 0 },
      gloss: { roughness: 0.20, metalness: 0.12, emissiveIntensity: 0.18, envMapIntensity: 1.0, clearcoat: 1.0 },
      steel: { roughness: 0.28, metalness: 0.88, emissiveIntensity: 0.16, envMapIntensity: 1.2, clearcoat: 0.25 },
    }[finish] || { roughness: 0.58, metalness: 0.06, emissiveIntensity: 0.32, envMapIntensity: 1.0, clearcoat: 0 };
    // Vertex-colour × soft emissive: keeps the rasta colour blocking readable
    // under the neon club lighting (pure PBR came out almost black).
    // Gloss / steel use MeshPhysicalMaterial so the lacquer gets a real
    // clearcoat highlight from the environment map.
    const base = {
      vertexColors: true,
      roughness: spec.roughness,
      metalness: spec.metalness,
      emissive: 0xffffff,
      emissiveIntensity: spec.emissiveIntensity,
      envMapIntensity: spec.envMapIntensity,
      emissiveMap: null,
      side: THREE.FrontSide,
    };
    const mat = spec.clearcoat > 0
      ? new THREE.MeshPhysicalMaterial({
        ...base,
        clearcoat: spec.clearcoat,
        clearcoatRoughness: 0.08,
        reflectivity: 0.6,
      })
      : new THREE.MeshStandardMaterial(base);
    // Emissive must follow the per-vertex colours, so tint it via onBeforeCompile.
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        'vec3 totalEmissiveRadiance = emissive;',
        'vec3 totalEmissiveRadiance = emissive * vColor.rgb;'
      );
    };
    this._materials.set(finish, mat);
    this._ownedMaterials.push(mat);
    return mat;
  }

  get bodyMaterial() {
    return this._materialForFinish('matte');
  }

  // Material for a specific scheme honouring the store's `cabFinish` override.
  bodyMaterialFor(schemeId) {
    let finish = store.get('cabFinish') || 'auto';
    if (finish === 'auto') {
      finish = (this.manifest?.schemes?.[schemeId]?.finish) || 'matte';
    }
    return this._materialForFinish(finish);
  }

  // Default scheme id for a cabinet kind (and alternation for mirrored stacks).
  defaultScheme(kind, shift = 0) {
    const base = {
      sub18: 'rasta', scoop: 'yard_k', kick15: 'gold', mid15: 'yard_m', mid12: 'yard_m',
      mid_narrow: 'rasta', top12: 'blacktop', horncab: 'black', line: 'black',
      tweeter: 'black', tweeter_r: 'top_g', bullet_cab: 'top_k', hornbanner: 'top_rh',
      tweeter_c: 'comic_g', hornrow: 'comic_g', hornpair: 'top_r',
      mid_duo: 'comic_v', sub2x2: 'comic_sub', hornbig: 'horn_r',
      pro_top: 'gl_black', pro_mid: 'gl_black', air_top: 'gl_violet',
      air_bass: 'gl_violet', hyperfold: 'gl_black', sub21: 'gl_orange', line_pro: 'gl_orange',
    }[kind] || 'black';
    if (!shift) return base;
    const alt = {
      rasta: 'rasta_g', rasta_g: 'rasta', yard_r: 'yard_g', yard_g: 'yard_r',
      yard_m: 'rasta', yard_k: 'rasta', amber: 'amber', gold: 'amber',
      comic_g: 'comic_r', comic_r: 'comic_g', black: 'black', 'black2': 'black',
      top_r: 'top_g', top_g: 'top_r', blacktop: 'blacktop', top_k: 'top_k', top_rh: 'top_rh',
      top_c: 'top_c', comic_v: 'comic_g', mid_duo: 'comic_v', sub2x2: 'comic_sub', hornbig: 'horn_g',
      horn_r: 'horn_g', horn_g: 'horn_r', comic_sub: 'comic_sub',
      gl_black: 'gl_white', gl_white: 'gl_black', gl_violet: 'gl_blue', gl_blue: 'gl_violet',
      gl_orange: 'gl_red', gl_red: 'gl_orange', gl_green: 'gl_teal', gl_teal: 'gl_green',
    };
    return alt[base] || base;
  }

  // Resolve a custom tower (flat list [{kind, scheme}] bottom→top) into levels.
  resolveCustomStack(levels) {
    const out = [];
    let z = 0;
    for (const lv of levels) {
      const k = this.manifest.kinds[lv.kind];
      if (!k) continue;
      const scheme = lv.scheme && this.manifest.schemes[lv.scheme] ? lv.scheme : this.defaultScheme(lv.kind, 0);
      out.push({ z, h: k.h, items: [{ kind: lv.kind, x: 0, w: k.w, h: k.h, d: k.d, scheme, finish: lv.finish }] });
      z += k.h;
    }
    return { levels: out, height: z };
  }

  // Build a stack: stackId = preset id, or array of {kind, scheme} (custom).
  //   shift: 0/1 — alternate colour scheme set (for mirrored stacks)
  //   Returns { group, slots, height }
  async buildStack(stackId, shift = 0) {
    let levels, height, custom = false;
    if (Array.isArray(stackId)) {
      const c = this.resolveCustomStack(stackId);
      levels = c.levels;
      height = c.height;
      custom = true;
    } else {
      const stack = this.manifest.stacks[stackId];
      if (!stack) throw new Error(`unknown stack ${stackId}`);
      levels = stack.levels;
      height = stack.height;
    }
    const group = new THREE.Group();
    const slots = [];
    const jobs = [];
    let ci = 0;
    for (let li = 0; li < levels.length; li++) {
      const lvl = levels[li];
      for (const it of lvl.items) {
        // explicit per-item scheme (custom tower or stack preset) wins;
        // otherwise the kind's default, shifted for mirrored stacks
        const scheme = it.scheme && this.manifest.schemes[it.scheme]
          ? it.scheme
          : this.defaultScheme(it.kind, shift);
        const x0 = it.x || 0;
        const z0 = lvl.z;
        const idx = ci++;
        const bodyMat = this.bodyMaterialFor(scheme);
        jobs.push((async () => {
          const cab = await this.getCabinet(it.kind, scheme);
          const g = new THREE.Group();
          g.position.set(x0, z0, 0);
          if (cab.body) {
            const m = new THREE.Mesh(cab.body, bodyMat);
            m.matrixAutoUpdate = false;
            m.castShadow = true;
            m.receiveShadow = true;
            g.add(m);
          }
          if (cab.glow) {
            const m = new THREE.Mesh(cab.glow, this.glowMaterial);
            m.matrixAutoUpdate = false;
            g.add(m);
          }
          // driver slots for this cabinet under its scheme
          const kd = this.manifest.kinds[it.kind];
          const list = (kd.driversByScheme && kd.driversByScheme[scheme]) || kd.drivers || [];
          for (const d of list) {
            slots.push({
              variant: d.variant,
              type: d.type,
              x: x0 + d.pos[0],
              y: z0 + d.pos[1],
              z: 0.017,
              finish: bodyMat,
            });
          }
          return { g, idx };
        })());
      }
    }
    const built = await Promise.all(jobs);
    built.sort((a, b) => a.idx - b.idx);
    for (const b of built) group.add(b.g);
    // top level footprint (for the tower cap plate / LED bar)
    const topLvl = levels[levels.length - 1];
    let topMinX = 0, topMaxX = 0, topMinZ = 0, topMaxZ = 0;
    for (const it of topLvl.items) {
      const x0 = it.x || 0, w = it.w || 0.6, d = it.d || 0.5;
      topMinX = Math.min(topMinX, x0 - w / 2);
      topMaxX = Math.max(topMaxX, x0 + w / 2);
      topMinZ = Math.min(topMinZ, (topLvl.z || 0) - d / 2);
      topMaxZ = Math.max(topMaxZ, (topLvl.z || 0) + d / 2);
    }
    const top = { minX: topMinX, maxX: topMaxX, minZ: topMinZ, maxZ: topMaxZ, z: height };
    return { group, slots, height, top };
  }

  // Instanced driver bank: one InstancedMesh per driver variant × part.
  async buildDriverBank(slots, bodyMat = this.bodyMaterial) {
    const byVariant = new Map();
    for (const s of slots) {
      if (!byVariant.has(s.variant)) byVariant.set(s.variant, []);
      byVariant.get(s.variant).push(s);
    }
    const bank = new THREE.Group();
    const entries = [];
    for (const [variant, list] of byVariant) {
      const parts = await this.getDriver(variant);
      const make = (geo, mat, dynamic) => {
        if (!geo) return null;
        const im = new THREE.InstancedMesh(geo, mat, list.length);
        im.instanceMatrix.setUsage(dynamic ? THREE.DynamicDrawUsage : THREE.StaticDrawUsage);
        im.frustumCulled = false;
        bank.add(im);
        return im;
      };
      // drivers share the cabinet finish of their slot (matte by default)
      const mat0 = (list[0] && list[0].finish) || bodyMat || this.bodyMaterial;
      const frameIM = make(parts.frame, mat0, false);
      const coneIM = make(parts.cone, mat0, true);
      const capIM = make(parts.cap, mat0, true);
      const entry = {
        variant, list, frameIM, coneIM, capIM,
        base: list.map((s) => ({ x: s.x, y: s.y, z: s.z })),
      };
      entries.push(entry);
      for (const im of [frameIM, coneIM, capIM]) {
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

// Legacy export kept for compatibility with older imports.
export function defaultScheme(kind, levelIndex) {
  const base = {
    sub18: 'rasta', scoop: 'yard_k', kick15: 'gold', mid15: 'yard_m', mid12: 'yard_m',
    mid_narrow: 'rasta', top12: 'blacktop', horncab: 'black', line: 'black',
    tweeter: 'black', tweeter_r: 'top_g', bullet_cab: 'top_k', hornbanner: 'top_rh',
    tweeter_c: 'comic_g', hornrow: 'comic_g', hornpair: 'top_r',
    mid_duo: 'comic_v', sub2x2: 'comic_sub', hornbig: 'horn_r',
    pro_top: 'gl_black', pro_mid: 'gl_black', air_top: 'gl_violet',
    air_bass: 'gl_violet', hyperfold: 'gl_black', sub21: 'gl_orange', line_pro: 'gl_orange',
  }[kind] || 'black';
  return base;
}
