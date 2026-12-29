import * as THREE from 'three';

// ---------------------------------------------------------------------------
// SpeakerStack — a stack built from the Blender-generated cabinet GLBs.
//
//   group (position/rotation/scale set by Stage)
//     ├─ cabinet meshes (body + glow)   — shared geometry, 1 draw call per mesh
//     └─ driver bank (InstancedMesh per driver type × part)
//           frame + ring   static
//           cone + cap     animated every frame (in/out pump + scale pulse)
//
// Public API mirrors the previous procedural stack:
//   update(bass, mid, treble, dt, playing), setPalette(hex), dispose()
// ---------------------------------------------------------------------------

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();

export class SpeakerStack {
  constructor({ bus, library, stackId = 'soundsystem', palette = '#ff2d75', side = 1, schemes = null }) {
    this.bus = bus;
    this.library = library;
    this.stackId = stackId;
    this.side = side;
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
    this._unsubs = [];
    this._pulse = 0;

    this._buildPromise = this._build(schemes);
  }

  async _build(schemes) {
    const lib = this.library;
    if (!lib.loaded) await lib.load();
    const { group, slots, height } = await lib.buildStack(this.stackId, schemes);
    this.stackBody = group;
    this.slots = slots;
    this.height = height;
    this.group.add(group);

    // driver bank (instanced)
    const bank = await lib.buildDriverBank(slots, lib.bodyMaterial);
    this.bank = bank.group;
    this.group.add(this.bank);
    this.entries = bank.entries;

    // remember base positions for animation (already applied to instance matrices)
    for (const e of this.entries) {
      e.base = e.list.map((s) => ({ x: s.x, y: s.y, z: s.z }));
      e.wasGlow = e.type === 'tweeter' ? false : e.type.startsWith('driver') || e.type === 'horn' || e.type.startsWith('horn');
    }

    // palette: drive the shared glow material via vertex colours of the ring.
    // (glow material is shared across stacks, so palette is applied globally in Stage.)
    this.setPalette(this.palette.getStyle());

    this.ready = true;
    this.update(0, 0, 0, 1 / 60, false);

    this._unsubs.push(
      this.bus?.on('beat', (e) => {
        this.beatPulse = Math.max(this.beatPulse, 0.55 + (e.strength || 0.5) * 0.45);
      }),
      this.bus?.on('drop', () => {
        this.beatPulse = 1.25;
      })
    );
  }

  setPalette(hex) {
    this.palette.set(hex);
    // rings are drawn with the shared glow material (see Stage); colors come from it
  }

  // Cone motion: the whole cone + cap pushes out of the baffle on bass; the
  // cone also breathes slightly in scale.  Horns and tweeters only twinkle via
  // the glow material, so nothing to animate for them.
  update(bass, mid, treble, dt, playing = true) {
    this.bass = bass;
    this.mid = mid;
    this.treble = treble;
    this.beatPulse = Math.max(0, this.beatPulse - dt * 2.4);

    if (!this.ready) return;

    const kick = this.beatPulse;
    const push = playing ? bass * 0.55 + kick * 0.45 : 0;
    const wobble = playing ? kick * 0.07 * this.side : 0;

    // --- driver cones/caps (instanced) ---
    for (const e of this.entries) {
      const isRound = e.type.startsWith('driver') || e.type === 'tweeter';
      if (!isRound) continue;
      const ims = [e.coneIM, e.capIM];
      for (const im of ims) {
        if (!im) continue;
        const base = e.base;
        for (let i = 0; i < base.length; i++) {
          const b = base[i];
          // push out along +Z (glTF out-of-baffle), scale slightly with energy
          // (kept small: the cone must never pop out past the ring/frame)
          const zOff = 0.03 + push * 0.028;
          const s = 1 + push * 0.025;
          _p.set(b.x, b.y, b.z + zOff);
          _s.set(s, s, 1);
          _q.identity();
          _m.compose(_p, _q, _s);
          im.setMatrixAt(i, _m);
        }
        im.instanceMatrix.needsUpdate = true;
      }
    }

    // --- stack micro-bounce + sway (relative to Stage-set base) ---
    if (this._baseY === undefined) this._baseY = this.group.position.y;
    this.group.position.y = this._baseY + push * 0.045;
    this.group.rotation.z = wobble;
  }

  dispose() {
    for (const u of this._unsubs) u?.();
    this._unsubs = [];
    if (this.bank) {
      this.bank.traverse((o) => {
        if (o.isInstancedMesh) o.dispose?.();
      });
    }
  }
}
