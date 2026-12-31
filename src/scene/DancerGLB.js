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

const _wristTmp = new THREE.Color();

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
    const matOutfit = new THREE.MeshStandardMaterial({ color: outfitCol, roughness: 0.48, metalness: 0.12, envMapIntensity: 0.4 });
    const matSkin = new THREE.MeshStandardMaterial({ color: skinCol, roughness: 0.62, metalness: 0.02, envMapIntensity: 0.4 });
    const matPants = new THREE.MeshStandardMaterial({ color: outfitCol.clone().multiplyScalar(0.45), roughness: 0.55, metalness: 0.08, envMapIntensity: 0.4 });
    const matHair = new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 0.85, metalness: 0.0, envMapIntensity: 0.25 });
    this._ownedMats = [matOutfit, matSkin, matPants, matHair];
    this.mats = { outfit: matOutfit, outfitDark: matPants, skin: matSkin, hair: matHair, shoe: matPants, eye: matSkin };
    this._byName = {};
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      o.castShadow = true;
      if (/Arm/i.test(o.name)) o.material = matSkin;
      else if (/Head/i.test(o.name)) o.material = matSkin;
      else if (/Leg/i.test(o.name)) o.material = matPants;
      else o.material = matOutfit; // Body
      this._byName[o.name] = o;
    });

    // chibi mannequin → give each dancer a hair style + eyes attached to the
    // head bone (so they follow all animations) and shrink the oversized head
    this._decorateHead(root, matHair, skinCol, seed);
    this._decorateWrists(root);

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

  // Hair shell + accessories for the chibi mannequin head.
  //  1. A *skinned hair shell* is extracted from the real head mesh: keep only
  //     the triangles above a hairline curve (high on the forehead, dropping
  //     down behind the ears), inflate along the normals and bind it to the
  //     same skeleton → perfectly fitting hair that follows every animation.
  //  2. A per-seed accessory (long hair / ponytail / bun / bob) is parented to
  //     the `head` bone, so it moves with the head.
  //  3. Eyes + mouth are small meshes on the face.
  _decorateHead(root, matHair, skinCol, seed) {
    const head = root.getObjectByName('head');
    if (!head) return;
    // slightly smaller head → less bobblehead, more club-dancer proportions
    head.scale.setScalar(0.84);

    const hairCols = ['#2a1a12', '#120f0e', '#c9a24b', '#7a2a18', '#e8e3d8', '#3a2060'];
    if (matHair) matHair.color.set(hairCols[Math.abs(seed) % hairCols.length]);
    const hairMat = matHair || new THREE.MeshStandardMaterial({ color: '#1a1410', roughness: 0.85 });

    // --- 1. skinned hair shell from the head mesh ---
    let headMesh = null;
    root.traverse((o) => { if (o.isSkinnedMesh && /Head/i.test(o.name)) headMesh = o; });
    if (headMesh && headMesh.geometry) {
      const src = headMesh.geometry;
      const pos = src.attributes.position;
      const nor = src.attributes.normal;
      const idx = src.index;
      // hairline: rig-space height threshold as a function of z
      const hairlineY = (z) => {
        const zt = Math.max(0, Math.min(1, (z + 0.25) / 0.55)); // 0 back → 1 front
        return 1.62 + zt * zt * 0.36;                             // 1.62 back → 1.98 forehead
      };
      const keep = new Uint8Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        keep[i] = pos.getY(i) > hairlineY(pos.getZ(i)) ? 1 : 0;
      }
      const triCount = idx ? idx.count / 3 : pos.count / 3;
      const newIdx = [];
      for (let t = 0; t < triCount; t++) {
        const a = idx ? idx.getX(t * 3) : t * 3;
        const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        if (keep[a] && keep[b] && keep[c]) newIdx.push(a, b, c);
      }
      if (newIdx.length > 0) {
        const g2 = src.clone();
        g2.setIndex(newIdx);
        const p2 = g2.attributes.position;
        const n2 = g2.attributes.normal;
        for (let i = 0; i < p2.count; i++) {
          if (!keep[i]) continue;
          // inflate along the normal; slightly thinner at the hairline edge
          const k = 0.048;
          p2.setXYZ(i, p2.getX(i) + n2.getX(i) * k, p2.getY(i) + n2.getY(i) * k, p2.getZ(i) + n2.getZ(i) * k);
        }
        p2.needsUpdate = true;
        const shell = new THREE.SkinnedMesh(g2, hairMat);
        shell.frustumCulled = false;
        shell.castShadow = true;
        shell.bind(headMesh.skeleton, headMesh.bindMatrix);
        headMesh.parent.add(shell);
        this._hairShell = shell;
      }
    }

    // --- 2. accessory on the head bone ---
    this._headExtra = new THREE.Group();
    head.add(this._headExtra);
    const g = this._headExtra;
    const variant = Math.abs(seed) % 4;
    if (variant === 0) {
      // long hair falling down the back to the shoulders
      const long = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.62, 6, 12), hairMat);
      long.position.set(0, 0.32, -0.36);
      long.scale.set(1.0, 1.0, 0.48);
      g.add(long);
    } else if (variant === 1) {
      // high ponytail
      const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.60, 6, 10), hairMat);
      tail.position.set(0, 0.56, -0.62);
      tail.rotation.x = -0.62;
      g.add(tail);
    } else if (variant === 2) {
      // top bun
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.20, 14, 10), hairMat);
      bun.position.set(0, 0.98, -0.10);
      g.add(bun);
    } else {
      // bob: two side curtains hugging the cheeks
      for (const sx of [-1, 1]) {
        const side = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.34, 5, 10), hairMat);
        side.position.set(sx * 0.37, 0.34, -0.10);
        side.scale.set(0.62, 1.0, 1.0);
        g.add(side);
      }
    }

    // --- 3. eyes + mouth (bone-local; face surface is at z ≈ 0.53) ---
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#0c0c10', roughness: 0.25, metalness: 0.1, envMapIntensity: 0.6 });
    if (this._ownedMats && !this._ownedMats.includes(eyeMat)) this._ownedMats.push(eyeMat);
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), eyeMat);
      eye.position.set(sx * 0.17, 0.36, 0.50);
      eye.scale.set(0.85, 1.1, 0.5);
      g.add(eye);
    }
    const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), eyeMat);
    mouth.position.set(0, 0.17, 0.545);
    mouth.scale.set(1.35, 0.4, 0.35);
    g.add(mouth);

    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  }

  // Glowing wristbands on both wrists (club classic): thin torus rings bound
  // to the wrist bones so they follow every animation; brightness pulses with
  // the beat (driven from update()).
  _decorateWrists(root) {
    const wl = root.getObjectByName('wristl') || root.getObjectByName('wrist.l');
    const wr = root.getObjectByName('wristr') || root.getObjectByName('wrist.r');
    if (!wl && !wr) return;
    this._wristBase = new THREE.Color(this._outfitHex).lerp(new THREE.Color('#ffffff'), 0.35);
    const mat = new THREE.MeshBasicMaterial({ color: this._wristBase.clone(), toneMapped: false });
    this._wristMat = mat;
    if (this._ownedMats) this._ownedMats.push(mat);
    const geo = new THREE.TorusGeometry(0.085, 0.022, 6, 14);
    for (const bone of [wl, wr]) {
      if (!bone) continue;
      const ring = new THREE.Mesh(geo, mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.02;
      ring.scale.setScalar(1.0);
      ring.frustumCulled = false;
      bone.add(ring);
    }
    this._wristGeo = geo;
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
    if (this._wristBase) this._wristBase.set(hex).lerp(new THREE.Color('#ffffff'), 0.35);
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
    if (this._wristMat) {
      const lvl = playing ? 0.45 + this.beatPulse * 0.9 + bass * 0.35 + this.dropPulse * 0.6 : 0.18;
      if (this._wristBase) this._wristMat.color.copy(this._wristBase).multiplyScalar(lvl);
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
    if (this._hairShell) {
      this._hairShell.geometry?.dispose();
      this._hairShell = null;
    }
    this._wristGeo?.dispose?.();
    this._wristGeo = null;
    if (this._headExtra) {
      this._headExtra.traverse((o) => { if (o.isMesh) o.geometry?.dispose(); });
      this._headExtra = null;
    }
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
