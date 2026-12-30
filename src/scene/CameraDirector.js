import * as THREE from 'three';
import { store } from '../state.js';

// ---------------------------------------------------------------------------
// CameraDirector — owns the three.js camera and implements the six presets
// plus the "auto" director (cuts on downbeats / drops).
//
// Presets describe a camera as pos/target/fov + an optional per-frame
// "motion" function (handheld noise, slow push-ins, orbits, beat kick).
// ---------------------------------------------------------------------------

// smooth pseudo-noise (sum of incommensurate sines)
function noise(t, seed = 0) {
  return (
    Math.sin(t * 1.37 + seed * 3.1) * 0.5 +
    Math.sin(t * 2.71 + seed * 5.3) * 0.3 +
    Math.sin(t * 4.97 + seed * 9.7) * 0.2
  );
}

const PRESETS = {
  film: {
    label: 'Film',
    pos: [0.0, 1.5, 7.4],
    target: [0.0, 1.15, -0.4],
    fov: 35,
    transition: 0.6,
    motion(t, s) {
      // slow cinematic push-in + breathing drift; frames the dancer with the
      // two flanking stacks and the DJ booth behind.
      const push = Math.sin(t * 0.11) * 0.6;
      s.pos.set(Math.sin(t * 0.23) * 0.28, 1.5 + Math.sin(t * 0.31) * 0.05, 7.4 - push);
      s.target.set(Math.sin(t * 0.17) * 0.18, 1.15 + Math.sin(t * 0.21) * 0.03, -0.4);
      s.fov = 35 - push * 0.8;
    },
  },
  phone: {
    label: 'Phone',
    pos: [0.9, 1.5, 4.1],
    target: [0.0, 1.2, 0.2],
    fov: 56,
    transition: 0.5,
    vertical: true,
    motion(t, s, beat) {
      // handheld: jitter position, target roll and zoom punch on beat
      const j = 0.03;
      s.pos.set(
        0.9 + noise(t * 1.6, 1) * j * 2.2,
        1.5 + noise(t * 1.9, 2) * j * 1.8,
        4.1 + noise(t * 1.1, 3) * j * 2.4 - beat * 0.12
      );
      s.target.set(noise(t * 1.3, 4) * 0.06, 1.2 + noise(t * 1.5, 5) * 0.05, 0.2);
      s.roll = noise(t * 1.2, 6) * 0.035;
      s.fov = 56 - beat * 1.8;
    },
  },
  wide: {
    label: 'Wide',
    pos: [0.0, 3.6, 11.5],
    target: [0.0, 1.25, 0.0],
    fov: 40,
    transition: 0.7,
    motion(t, s) {
      s.pos.set(Math.sin(t * 0.08) * 1.1, 3.6 + Math.sin(t * 0.13) * 0.18, 11.5 - Math.sin(t * 0.07) * 0.6);
      s.target.set(0, 1.25, 0);
    },
  },
  close: {
    label: 'Close',
    pos: [1.9, 1.35, 2.9],
    target: [0.0, 1.2, 0.5],
    fov: 34,
    transition: 0.5,
    motion(t, s, beat) {
      // slow orbit around the centre dancer, subtle beat kick-in
      const a = t * 0.22;
      const r = 2.9 - beat * 0.18;
      s.pos.set(Math.sin(a) * r, 1.35 + Math.sin(t * 0.5) * 0.12, 0.5 + Math.cos(a) * r);
      s.target.set(0, 1.2 + Math.sin(t * 0.4) * 0.03, 0.5);
      s.fov = 34 - beat * 1.5;
    },
  },
  topdown: {
    label: 'Top-Down',
    pos: [0.0, 6.2, 1.1],
    target: [0.0, 0.2, 0.3],
    fov: 52,
    transition: 0.7,
    motion(t, s) {
      // hover below the truss, slowly circling the dance floor
      s.pos.set(Math.sin(t * 0.12) * 0.7, 6.2, 1.1 + Math.cos(t * 0.12) * 0.7);
      s.target.set(0, 0.2, 0.3);
      s.roll = t * 0.04;
    },
  },
  dj: {
    label: 'DJ',
    pos: [0.0, 1.85, -4.2],
    target: [0.0, 1.25, 0.8],
    fov: 54,
    transition: 0.55,
    motion(t, s, beat) {
      // POV from behind the decks: slight bob with the kick
      s.pos.set(Math.sin(t * 0.4) * 0.12, 1.85 + beat * 0.04 + Math.sin(t * 0.8) * 0.02, -4.2);
      s.target.set(Math.sin(t * 0.33) * 0.1, 1.25 + beat * 0.05, 0.8);
      s.roll = Math.sin(t * 0.6) * 0.012;
    },
  },
  backdrop: {
    label: 'Projektor',
    // 16:9 projector framing: wide, slightly high, gentle drift only — the
    // centre column stays empty for the DJ standing in front of the beam.
    pos: [0.0, 2.6, 13.4],
    target: [0.0, 2.45, -0.8],
    fov: 42,
    transition: 0.9,
    motion(t, s, beat) {
      // slow breathing zoom + tiny lateral drift (impacts added in update())
      const breathe = Math.sin(t * 0.07) * 0.35;
      s.pos.set(Math.sin(t * 0.11) * 0.35, 2.6 + Math.sin(t * 0.13) * 0.08, 13.4 - breathe);
      s.target.set(Math.sin(t * 0.09) * 0.22, 2.45 + Math.sin(t * 0.11) * 0.05, -0.8);
      s.fov = 42 - breathe * 0.5;
    },
  },
};

const AUTO_POOL = ['film', 'phone', 'wide', 'close', 'topdown', 'dj', 'backdrop'];

export class CameraDirector {
  constructor(camera) {
    this.camera = camera;
    this.currentName = store.get('camera') || 'film';
    this.prevName = this.currentName;
    this.blend = 1; // 1 = fully on current preset
    this.blendDur = 0.6;
    this.autoName = null; // active preset chosen by the auto director
    this.autoIndex = 0;
    this.t = 0;
    this.beat = 0;
    this.drop = 0;
    this.kickPulse = 0;
    this.lastPreset = null;
    this._state = { pos: new THREE.Vector3(0, 1.45, 5.6), target: new THREE.Vector3(0, 1.1, 0.2), fov: 30, roll: 0 };
    this._currentTarget = new THREE.Vector3(0, 1.1, 0.2);
    this._currentRoll = 0;

    // snapshot of the previous camera state for blending
    this.from = {
      pos: new THREE.Vector3(0, 1.62, 6.8),
      target: new THREE.Vector3(0, 1.3, 0),
      fov: 30,
      roll: 0,
    };

    this._applyPreset(this.currentName, true);
  }

  get activeName() {
    return store.get('camera') === 'auto' ? this.autoName || 'film' : store.get('camera');
  }

  get isAuto() {
    return store.get('camera') === 'auto';
  }

  // Called when the user picks a preset directly.
  setPreset(name) {
    if (name === 'auto') {
      // auto director takes over from the next downbeat, but start on film
      this.autoName = this.autoName || 'film';
      this._beginTransition(this.autoName);
      return;
    }
    this.autoName = null;
    this._beginTransition(name);
  }

  _beginTransition(name) {
    if (!PRESETS[name]) return;
    if (name === this.currentName && this.blend >= 1) return;
    // snapshot where we are right now
    this.from.pos.copy(this.camera.position);
    this.from.target.copy(this._currentTarget);
    this.from.fov = this.camera.fov;
    this.from.roll = this._currentRoll || 0;
    this.prevName = this.currentName;
    this.currentName = name;
    this.blendDur = PRESETS[name].transition || 0.5;
    this.blend = 0;
  }

  _applyPreset(name, instant = false) {
    if (name !== this.currentName) {
      this.prevName = this.currentName;
      this.currentName = name;
    }
    this.blend = 1;
    this._state = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 30, roll: 0 };
    this._eval(0, instant);
  }

  // Evaluate the active preset's "motion" for time t into this._state.
  _eval(t, instant, beat = 0) {
    const preset = PRESETS[this.currentName] || PRESETS.film;
    const s = this._state || (this._state = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 30, roll: 0 });
    s.pos.set(preset.pos[0], preset.pos[1], preset.pos[2]);
    s.target.set(preset.target[0], preset.target[1], preset.target[2]);
    s.fov = preset.fov;
    s.roll = 0;
    if (preset.motion && !instant) preset.motion(t, s, beat);
    return s;
  }

  // Auto-director cut. Hard cuts feel intentional (like a VJ), so blend snaps.
  autoCut() {
    if (!this.isAuto) return;
    const choices = AUTO_POOL.filter((n) => n !== this.autoName);
    // cycle deterministically with some variety
    this.autoIndex = (this.autoIndex + 1 + ((this.autoIndex * 3 + 1) % 2)) % choices.length;
    this.autoName = choices[this.autoIndex % choices.length];
    this.autoCutFlag = true;
    this.currentName = this.autoName;
    this.blend = 1;
  }

  onDownbeat() {
    if (this.isAuto) this.autoCut();
  }

  onDrop() {
    if (this.isAuto) this.autoCut();
    this.drop = 1;
  }

  onBeat(e) {
    const s = e.strength || 0.5;
    this.beat = Math.max(this.beat, s);
    this.kickPulse = Math.max(this.kickPulse, 0.4 + s * 0.6);
  }

  update(dt, realDt = dt) {
    this.t += dt;
    this.beat *= Math.pow(0.02, dt);
    this.drop *= Math.pow(0.04, dt);
    this.kickPulse *= Math.pow(0.02, dt);

    // handle direct user changes of the camera store key
    const wanted = store.get('camera') || 'film';
    if (wanted !== 'auto' && wanted !== this.currentName) {
      this.setPreset(wanted);
    } else if (wanted === 'auto' && !this.autoName) {
      this.autoName = 'film';
      this._beginTransition('film');
    }

    const wantName = wanted === 'auto' ? this.autoName || 'film' : wanted;
    if (wantName !== this.currentName) {
      if (wanted === 'auto') {
        // director cut: hard
        this.currentName = wantName;
        this.blend = 1;
      } else {
        this._beginTransition(wantName);
      }
    }

    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + realDt / this.blendDur);
    }

    const state = this._eval(this.t, false, this.beat);
    // beat-accurate camera impulses: zoom punch on beats, jolt + roll on drops
    const kickAmt = Math.max(0, Math.min(2, store.get('cameraKick') ?? 1));
    const punch = this.kickPulse * kickAmt;
    const dropAmt = this.drop * kickAmt;
    if (punch > 0.001 || dropAmt > 0.001) {
      const ox = noise(this.t * 7.1, 11) * dropAmt * 0.14;
      const oy = noise(this.t * 6.3, 12) * dropAmt * 0.10;
      state.pos.x += ox;
      state.pos.y += oy + punch * 0.025;
      state.fov -= punch * 1.6 + dropAmt * 3.2;
      state.roll = (state.roll || 0) + noise(this.t * 5.7, 13) * dropAmt * 0.03;
    }

    if (this.blend < 1) {
      const k = easeInOut(this.blend);
      const pos = this.camera.position;
      pos.copy(this.from.pos).lerp(state.pos, k);
      const tgt = _vecTmp.copy(this.from.target).lerp(state.target, k);
      const fov = this.from.fov + (state.fov - this.from.fov) * k;
      const roll = this.from.roll + (state.roll - this.from.roll) * k;
      this._commit(pos, tgt, fov, roll);
    } else {
      this._commit(state.pos, state.target, state.fov, state.roll);
    }
  }

  _commit(pos, target, fov, roll) {
    const cam = this.camera;
    cam.position.copy(pos);
    cam.up.set(Math.sin(roll), Math.cos(roll), 0);
    cam.lookAt(target);
    this._currentTarget.copy(target);
    if (Math.abs(cam.fov - fov) > 0.001) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    this._currentRoll = roll;
  }
}

const _vecTmp = new THREE.Vector3();

function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

export { PRESETS as CAMERA_PRESET_DEFS };
