import * as THREE from 'three';
import { store } from '../state.js';

// ---------------------------------------------------------------------------
// SpeakerStack — a stack built from the Blender-generated cabinet GLBs.
//
//   group (position/rotation/scale set by Stage)
//     ├─ cabinet meshes (body + glow)   — shared geometry, 1 draw call per mesh
//     └─ driver bank (InstancedMesh per driver type × part)
//           frame          static
//           cone + cap     animated every frame (excursion curve + scale pulse)
//
// Animation model (v6):
//   * every driver gets its own phase offset so cones ripple instead of
//     pumping in lockstep
//   * excursion follows the band the driver belongs to (subs ← bass,
//     mids ← mid, tops/horns ← treble), with a nonlinear "thump" curve
//   * horns/tweeters pump their phase-plug bullet + flare slightly
//   * the cabinet itself gets a beat bounce, a tiny kick tilt and a drop jolt
//
// Public API mirrors the previous procedural stack:
//   update(bass, mid, treble, dt, playing), setPalette(hex), dispose()
// ---------------------------------------------------------------------------

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

// driver base type → band affinity + push strength
function driverProfile(type) {
  if (/^driver21|^driver18|^driver15|^driver12/.test(type)) return { band: 0, push: 1.0, scale: 0.028 };
  if (/^driver10/.test(type)) return { band: 1, push: 0.72, scale: 0.02 };
  if (/^horn_(fh|hf)$/.test(type)) return { band: 0, push: 0.55, scale: 0.012 };
  if (/^horn_(lg|sq)$/.test(type)) return { band: 1, push: 0.5, scale: 0.012 };
  if (/^horn_(md|sm|mid8|cell)$/.test(type)) return { band: 1, push: 0.5, scale: 0.012 };
  if (/^horn_tweet|^horn_round|^capsule|^bullet/.test(type)) return { band: 2, push: 0.42, scale: 0.012 };
  if (/^cone_(lf|mf|hf)$/.test(type)) return { band: 1, push: 0.6, scale: 0.014 };
  return { band: 1, push: 0.6, scale: 0.016 };
}

export class SpeakerStack {
  constructor({ bus, library, stackId = 'soundsystem', palette = '#ff2d75', side = 1, shift = 0 }) {
    this.bus = bus;
    this.library = library;
    this.stackId = stackId;
    this.side = side;
    this.shift = shift;
    this.palette = new THREE.Color(palette);

    this.group = new THREE.Group();
    this.ready = false;
    this.entries = [];
    this.slots = [];
    this.height = 3;

    this.bass = 0;
    this.mid = 0;
    this.treble = 0;
    this.beatPulse = 0;
    this.dropPulse = 0;
    this.shake = 0;
    this.t = 0;
    this._unsubs = [];
    this._pulse = 0;

    this._buildPromise = this._build(shift);
  }

  async _build(shift) {
    const lib = this.library;
    if (!lib.loaded) await lib.load();
    const { group, slots, height, top } = await lib.buildStack(this.stackId, shift);
    this.stackBody = group;
    this.slots = slots;
    this.height = height;
    this.top = top;
    this.group.add(group);

    // driver bank (instanced)
    const bank = await lib.buildDriverBank(slots, lib.bodyMaterial);
    this.bank = bank.group;
    this.group.add(this.bank);
    this.entries = bank.entries;

    // per-driver animation metadata: band affinity, push strength, phase
    for (const e of this.entries) {
      const prof = driverProfile(e.variant);
      e.band = prof.band;
      e.push = prof.push;
      e.scale = prof.scale;
      // deterministic pseudo-random phase per instance so the cones ripple
      e.phases = e.base.map((b, i) => ((b.x * 7.3 + b.y * 3.1 + i * 1.7) % 6.283));
    }

    // LED accent strips along both vertical edges of the tower (pulsing with
    // the palette colour — reads as a lit speaker column in the dark)
    // NOTE: Box3.setFromObject is in WORLD space — subtract the stack's own
    // group position so the strips sit flush on the tower (local coords).
    const bb = new THREE.Box3().setFromObject(group);
    const gp = this.group.position;
    const minX = bb.min.x - gp.x, maxX = bb.max.x - gp.x, maxY = bb.max.y - gp.y;
    const edgeMat = new THREE.MeshBasicMaterial({ color: this.palette.clone(), toneMapped: false });
    const edgeGeo = new THREE.BoxGeometry(0.018, Math.max(0.5, maxY - 0.12), 0.018);
    this.edgeMat = edgeMat;
    this.edgeStrips = [];
    for (const ex of [minX - 0.012, maxX + 0.012]) {
      const strip = new THREE.Mesh(edgeGeo, edgeMat);
      strip.position.set(ex, (maxY + 0.1) / 2, 0.02);
      this.group.add(strip);
      this.edgeStrips.push(strip);
    }

    // top cap plate with a small LED bar — sized to the TOP LEVEL's own
    // footprint (the whole-stack bbox width was far too wide for tapered towers)
    const capMat = new THREE.MeshStandardMaterial({ color: '#16181f', roughness: 0.5, metalness: 0.7, envMapIntensity: 0.4 });
    const tp = top || { minX, maxX, z: maxY };
    const capW = Math.max(0.3, tp.maxX - tp.minX + 0.05);
    const capD = Math.max(0.3, (tp.maxZ ?? 0) - (tp.minZ ?? 0) + 0.1);
    const capGeo = new THREE.BoxGeometry(capW, 0.04, Math.min(0.85, capD + 0.25));
    const capMesh = new THREE.Mesh(capGeo, capMat);
    capMesh.position.set((tp.minX + tp.maxX) / 2, tp.z + 0.03, 0.02);
    this.group.add(capMesh);
    const barGeo = new THREE.BoxGeometry(Math.max(0.2, capW - 0.18), 0.018, 0.03);
    const barMesh = new THREE.Mesh(barGeo, edgeMat);
    barMesh.position.set((tp.minX + tp.maxX) / 2, tp.z + 0.062, Math.min(0.3, capD / 2));
    this.group.add(barMesh);
    this._capGeos = [capGeo, barGeo];
    this._capMat = capMat;

    this.setPalette(this.palette.getStyle());

    this.ready = true;
    this.update(0, 0, 0, 1 / 60, false);

    this._unsubs.push(
      this.bus?.on('beat', (e) => {
        this.beatPulse = Math.max(this.beatPulse, 0.55 + (e.strength || 0.5) * 0.45);
        this.shake = Math.max(this.shake, 0.35 + (e.strength || 0.5) * 0.4);
      }),
      this.bus?.on('drop', () => {
        this.beatPulse = 1.3;
        this.dropPulse = 1.0;
        this.shake = 1.0;
      })
    );
  }

  setPalette(hex) {
    this.palette.set(hex);
    if (this.edgeMat) this.edgeMat.color.copy(this.palette);
    // rings are drawn with the shared glow material (see Stage); colors come from it
  }

  // Cone motion: the whole cone + cap pushes out of the baffle on its band;
  // horns/tweeters pump their bullets.  Each driver has a phase offset so the
  // wave runs through the stack instead of moving as one block.
  update(bass, mid, treble, dt, playing = true) {
    this.bass = bass;
    this.mid = mid;
    this.treble = treble;
    this.t += dt;
    this.beatPulse = Math.max(0, this.beatPulse - dt * 2.4);
    this.dropPulse *= Math.pow(0.03, dt);
    this.shake = Math.max(0, this.shake - dt * 3.2);

    if (!this.ready) return;

    const kick = this.beatPulse;
    const drop = this.dropPulse;
    const amount = store.get('coneKick') ?? 1.0;

    // --- moving driver parts (cones + caps + horn bullets) ---
    for (const e of this.entries) {
      for (const [im, pushK] of [[e.coneIM, 1.0], [e.capIM, 1.0]]) {
        if (!im) continue;
        const base = e.base;
        for (let i = 0; i < base.length; i++) {
          const b = base[i];
          const band = e.band === 0 ? bass : e.band === 1 ? mid : treble;
          const ph = e.phases ? e.phases[i] : 0;
          // excursion curve: linear band + nonlinear thump + travelling ripple
          const ripple = 0.78 + 0.22 * Math.sin(this.t * 9.0 + ph * 2.1);
          let drive = band * (0.55 + band * 0.6) * 0.62 + kick * 0.40 + drop * 0.5;
          drive *= 1 + 0.10 * Math.sin(this.t * 21.0 + ph * 3.7); // fast cone flutter
          drive *= ripple;
          const push = playing ? drive * e.push * amount : 0;
          // push out along +Z (glTF out-of-baffle); kept small so the cone
          // never pops past the surround/frame
          const zOff = b.z + Math.min(0.055, push * 0.030) * pushK;
          const sc = 1 + Math.min(0.06, push * e.scale);
          _p.set(b.x, b.y, zOff);
          _s.set(sc, sc, 1);
          _q.identity();
          _m.compose(_p, _q, _s);
          im.setMatrixAt(i, _m);
        }
        im.instanceMatrix.needsUpdate = true;
      }
    }

    // --- LED edge strips: brightness follows the bass + kick ---
    if (this.edgeMat) {
      const lvl = 0.22 + this.bass * 0.45 + kick * 0.4 + drop * 0.3;
      this.edgeMat.color.copy(this.palette).multiplyScalar(lvl);
    }

    // --- stack micro-bounce + sway + kick tilt (relative to Stage-set base) ---
    if (this._baseY === undefined) this._baseY = this.group.position.y;
    if (this._baseZ === undefined) this._baseZ = this.group.position.z;
    const push = playing ? Math.max(0, bass * 0.5 + kick * 0.45 + drop * 0.4) * amount : 0;
    const wobble = playing ? (kick * 0.07 + this.shake * 0.05) * this.side * amount : 0;
    this.group.position.y = this._baseY + Math.min(0.09, push * 0.045);
    this.group.position.z = this._baseZ - Math.min(0.03, push * 0.015) * this.side * 0.4;
    this.group.rotation.z = wobble;
    // tiny kick tilt forward (rotation around X) + shake jitter
    this.group.rotation.x = playing
      ? Math.sin(this.t * 31.0) * this.shake * 0.006 + Math.min(0.05, push * 0.022)
      : 0;
  }

  dispose() {
    for (const u of this._unsubs) u?.();
    this._unsubs = [];
    for (const s of this.edgeStrips || []) s.geometry?.dispose();
    for (const g of this._capGeos || []) g.dispose?.();
    this._capMat?.dispose?.();
    this.edgeMat?.dispose?.();
    if (this.bank) {
      this.bank.traverse((o) => {
        if (o.isInstancedMesh) o.dispose?.();
      });
    }
  }
}
