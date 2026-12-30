// DancerGLB — CC0 KayKit mannequin rig (merged GLB) animated with per-style
// clip sequences on an AnimationMixer.  One SkeletonUtils.clone per dancer;
// materials are cloned per dancer so outfit / skin colours are independent.
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';

// Style → list of clip names (each clip loops or plays once in sequence).
// No dedicated dance clips exist in KayKit Character Animations 1.1, so the
// styles are curated sequences of idles, party emotes, unarmed attacks and
// locomotion clips that read as dancehall movement.  See tools/RESEARCH.md.
export const DANCE_STYLES = {
  wine:        { clips: ['Idle_A', 'Sit_Ups', 'Idle_B', 'Melee_Unarmed_Attack_Punch_A', 'Idle_A', 'Cheering'], speed: 1.15 },
  bogle:       { clips: ['Dodge_Left', 'Dodge_Right', 'Idle_A', 'Walking_A', 'Dodge_Left', 'Cheering'], speed: 1.1 },
  williebounce:{ clips: ['Jump_Start', 'Jump_Full_Short', 'Jump_Land', 'Idle_A', 'Jump_Full_Short', 'Melee_Unarmed_Attack_Punch_A'], speed: 1.05 },
  wackydip:    { clips: ['Crouching', 'Idle_B', 'Melee_Unarmed_Attack_Kick', 'Idle_A', 'Crouching', 'Throw'], speed: 1.0 },
  skank:       { clips: ['Walking_A', 'Hit_A', 'Idle_A', 'Melee_1H_Attack_Slice_Horizontal', 'Idle_B', 'Waving'], speed: 1.2 },
  hype:        { clips: ['Cheering', 'Jump_Full_Short', 'Ranged_Magic_Raise', 'Waving', 'Cheering', 'Melee_2H_Attack_Spin'], speed: 1.15 },
  // v6 styles: gun finger (point up + step), spin trick, full hype loop
  gunfinger:   { clips: ['Ranged_Magic_Shoot', 'Dodge_Left', 'Ranged_Magic_Raise', 'Dodge_Right', 'Ranged_Magic_Shoot', 'Cheering'], speed: 1.3 },
  spintrick:   { clips: ['Melee_2H_Attack_Spin', 'Jump_Full_Short', 'Melee_2H_Attack_Spin', 'Dodge_Right', 'Melee_2H_Attack_Spin', 'Waving'], speed: 1.25 },
  gunstep:     { clips: ['Walking_A', 'Ranged_Magic_Shoot', 'Dodge_Left', 'Walking_A', 'Ranged_Magic_Raise', 'Melee_Unarmed_Attack_Punch_A'], speed: 1.2 },
};
export const STYLE_NAMES = Object.keys(DANCE_STYLES);

let _template = null; // Promise<{scene, animations}>

async function loadTemplate(url) {
  if (_template) return _template;
  _template = (async () => {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);
    return gltf;
  })();
  return _template;
}

export class DancerGLB {
  constructor({ outfit = '#ff2d75', skin = '#c98d5a', seed = 0 } = {}) {
    this.seed = seed;
    this.styles = STYLE_NAMES;
    this.styleIndex = seed % this.styles.length;
    this.currentStyle = this.styles[this.styleIndex];
    this.nextStyle = this.currentStyle;
    this.group = new THREE.Group();
    this.ready = false;
    this.beatPulse = 0;
    this.dropPulse = 0;
    this.beatPhase = 0;
    this.t = 0;
    this.baseX = 0;
    this.baseZ = 0;
    this.rootYaw = 0;
    this._energy = 1;
    this._styleBlend = 1;
    this._prevStyle = this.currentStyle;
    this._outfitHex = outfit;
    this._skinHex = skin;
    this._seqIndex = 0;
    this._currentClip = null;
    this._action = null;

    this._buildPromise = this._build(seed);
  }

  async _build(seed) {
    const base = (import.meta.env && import.meta.env.BASE_URL) || './';
    const url = new URL('models/dancers/dancer_rig.glb', new URL(base, document.baseURI)).href;
    const gltf = await loadTemplate(url);
    const root = skeletonClone(gltf.scene);
    this.root = root;
    this.group.add(root);

    // Per-dancer materials.  The KayKit GLB carries a white-box test texture
    // ("HELLO MY NAME IS manny"), so we drop it and use clean flat PBR colours
    // per body part: face/hands = skin, torso/shoulders = outfit, legs = dark
    // outfit.  That also matches the neon dance-stage look and the colour
    // pickers in the UI.
    const outfitCol = new THREE.Color(this._outfitHex);
    const skinCol = new THREE.Color(this._skinHex);
    const matOutfit = new THREE.MeshStandardMaterial({ color: outfitCol, roughness: 0.48, metalness: 0.12 });
    const matSkin = new THREE.MeshStandardMaterial({ color: skinCol, roughness: 0.62, metalness: 0.02 });
    const matPants = new THREE.MeshStandardMaterial({ color: outfitCol.clone().multiplyScalar(0.45), roughness: 0.55, metalness: 0.08 });
    const matHair = new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 0.85, metalness: 0.0 });
    this._ownedMats = [matOutfit, matSkin, matPants, matHair];
    this.mats = { outfit: matOutfit, outfitDark: matPants, skin: matSkin, hair: matHair, shoe: matPants, eye: matSkin };
    this._byName = {};
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      if (/Arm/i.test(o.name)) o.material = matSkin;
      else if (/Head/i.test(o.name)) o.material = matSkin;
      else if (/Leg/i.test(o.name)) o.material = matPants;
      else o.material = matOutfit; // Body
      this._byName[o.name] = o;
    });

    this.mixer = new THREE.AnimationMixer(root);
    this.clips = {};
    for (const clip of gltf.animations) {
      this.clips[clip.name] = clip;
    }
    this._retired = [];
    this.mixer.addEventListener('finished', (e) => {
      if (e.action === this._action) this._advanceSequence();
    });
    // start the first sequence
    this._startSequence(this.currentStyle);

    this.ready = true;
  }

  // --- style / mixer control -------------------------------------------------

  _startSequence(styleName) {
    const style = DANCE_STYLES[styleName] || DANCE_STYLES.wine;
    this._seqIndex = 0;
    this._seqClips = style.clips.filter((c) => this.clips[c]);
    if (!this._seqClips.length) this._seqClips = ['Idle_A'];
    this._seqSpeed = style.speed || 1;
    this._playCurrentClip(0);
  }

  _playCurrentClip(fadeIn = 0.0) {
    const name = this._seqClips[this._seqIndex % this._seqClips.length];
    const clip = this.clips[name] || this.clips['Idle_A'];
    if (!clip) return;
    const action = this.mixer.clipAction(clip);
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.timeScale = this._seqSpeed;
    action.setEffectiveWeight(1);
    if (fadeIn > 0) action.fadeIn(fadeIn);
    action.play();
    this._currentClip = name;
    this._action = action;
  }

  _advanceSequence() {
    const old = this._action;
    this._seqIndex++;
    this._playCurrentClip(0.22);
    if (old) {
      old.fadeOut(0.22);
      this._retired.push(old);
      if (this._retired.length > 8) {
        const dead = this._retired.shift();
        try { dead.stop(); } catch (e) { /* already gone */ }
      }
    }
  }

  // switch the style sequence: fresh sequence, old action fades quickly
  _blendToStyle(styleName) {
    const old = this._action;
    if (old) old.fadeOut(0.25);
    this._startSequence(styleName);
    if (old) this._playCurrentClip(0.25);
  }

  setOutfit(hex) {
    this._outfitHex = hex;
    if (!this.mats) return;
    this.mats.outfit.color.set(hex);
    this.mats.outfitDark.color.set(hex).multiplyScalar(0.45);
  }

  setSkin(hex) {
    this._skinHex = hex;
    if (this.mats) this.mats.skin.color.set(hex);
  }

  setStyle(name) {
    if (name === 'auto' || !this.styles.includes(name)) return;
    if (name === this.currentStyle) return;
    this._prevStyle = this.currentStyle;
    this.currentStyle = name;
    this._styleBlend = 0;
    if (this.ready) this._blendToStyle(name);
  }

  cycleStyle() {
    this.styleIndex = (this.styleIndex + 1) % this.styles.length;
    this.setStyle(this.styles[this.styleIndex]);
  }

  onBeat(e) {
    this.beatPulse = Math.max(this.beatPulse, 0.55 + (e.strength || 0.5) * 0.45);
    this.beatPhase = 0;
  }

  onDownbeat() {
    this.beatPulse = 1.1;
  }

  onDrop() {
    this.dropPulse = 1;
    this.beatPulse = 1.3;
  }

  // --- per-frame -------------------------------------------------------------

  update(dt, { bass = 0, beatPhase = 0, energy = 1, playing = true } = {}) {
    this.t += dt;
    this.beatPulse = Math.max(0, this.beatPulse - dt * 2.4);
    this.dropPulse *= Math.pow(0.05, dt);
    this.beatPhase = beatPhase;
    this._energy = energy;
    if (!this.ready) {
      this._applyRoot();
      return;
    }
    if (this._styleBlend < 1) this._styleBlend = Math.min(1, this._styleBlend + dt / 0.3);

    // Tempo: energy + bass nudge the clip rate.  Without audio the dancer
    // still idles gently (slowed sequence) instead of freezing in T-pose.
    this.mixer.timeScale = playing ? 0.85 + energy * 0.45 + bass * 0.25 + this.dropPulse * 0.25 : 0.4;
    this.mixer.update(dt);

    // Root motion + beat bounce on the outer group.  The bounce follows the
    // beat phase (dips on the kick), a drop adds a short hop + spin wiggle.
    const e = playing ? energy : 0;
    const onBeat = 0.5 + 0.5 * Math.cos(this.beatPhase * Math.PI * 2);
    const bounce = (onBeat * (0.02 + this.beatPulse * 0.07) + this.dropPulse * 0.18) * e;
    this.group.position.y = bounce;
    const spin = Math.sin(this.t * 0.7 + this.seed) * 0.12 + this.dropPulse * Math.sin(this.t * 14) * 0.35;
    this.group.rotation.y = this.rootYaw + spin;
    // lean into the kick a little (rotation.z sway), stronger on drops
    this.group.rotation.z = (Math.sin(this.beatPhase * Math.PI * 2 + this.seed) * 0.05
      + Math.sin(this.t * 1.3 + this.seed) * 0.03) * e * (1 + this.beatPulse * 0.6);
  }

  _applyRoot() {
    this.group.position.set(this.baseX, 0, this.baseZ);
    this.group.rotation.y = this.rootYaw;
  }

  dispose() {
    if (this.mixer) this.mixer.stopAllAction();
    if (this._ownedMats) {
      for (const m of this._ownedMats) m.dispose();
      this._ownedMats = null;
    }
  }
}

function _mapOf(gltf) {
  let map = null;
  gltf.scene.traverse((o) => {
    if (o.isMesh && o.material && o.material.map && !map) map = o.material.map;
  });
  return map;
}
