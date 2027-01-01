import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Procedural, fully articulated dancer.
// Hierarchy (all rotations are driven by pose functions):
//   root → hips → torso → chest → neck → head
//                 torso → shoulders → upperArm → elbow → forearm → hand
//   hips → thigh → knee → shin → foot
// Dance styles are expressed as functions of (phase, beat, bass, energy)
// returning pose targets that are eased toward each frame.
// ---------------------------------------------------------------------------

const SKIN = '#c98d63';
const OUTFIT = '#ff2d75';
const HAIR = '#15100d';
const SHOE = '#f2f2f2';

const HIP_HEIGHT = 0.96;

function capsule(r, len, mat, radial = 10) {
  // cylinder + rounded ends approximations are good enough at this scale
  const g = new THREE.CapsuleGeometry(r, len, 5, radial);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  m.receiveShadow = false;
  return m;
}

function sphere(r, mat, seg = 14) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, seg), mat);
  m.castShadow = true;
  return m;
}

export class Dancer {
  constructor({ outfit = OUTFIT, skin = SKIN, seed = 0 } = {}) {
    this.seed = seed;
    this.styles = ['wine', 'bogle', 'williebounce', 'wackydip', 'skank'];
    this.styleIndex = seed % this.styles.length;
    this.currentStyle = this.styles[this.styleIndex];
    this.nextStyle = this.currentStyle;

    this.mats = {
      skin: new THREE.MeshStandardMaterial({ color: skin, roughness: 0.62, metalness: 0.02 }),
      outfit: new THREE.MeshStandardMaterial({ color: outfit, roughness: 0.42, metalness: 0.12 }),
      outfitDark: new THREE.MeshStandardMaterial({ color: new THREE.Color(outfit).multiplyScalar(0.45), roughness: 0.5, metalness: 0.1 }),
      hair: new THREE.MeshStandardMaterial({ color: HAIR, roughness: 0.8, metalness: 0.0 }),
      shoe: new THREE.MeshStandardMaterial({ color: SHOE, roughness: 0.5, metalness: 0.05 }),
      eye: new THREE.MeshStandardMaterial({ color: '#111111', roughness: 0.3 }),
    };

    this.group = new THREE.Group();
    this._build();

    // dynamic state
    this.beatPulse = 0;
    this.beatPhase = 0;
    this.t = 0;
    this.baseX = 0;
    this.baseZ = 0;
    this.rootYaw = 0;
    this._energy = 1;
    this._styleBlend = 1; // 1 = fully nextStyle (after transition)
    this._prevStyle = this.currentStyle;

    // pose targets (current + target), applied with damping
    this.pose = {
      rootY: 0, rootX: 0, rootZ: 0, rootRotX: 0, rootRotZ: 0, rootRotY: 0,
      hipX: 0, hipY: 0, hipZ: 0, torsoX: 0, torsoY: 0, torsoZ: 0,
      chestX: 0, chestY: 0, headX: 0, headY: 0, headZ: 0,
      armL: { x: 0, y: 0, z: 0.18, elbow: 0.3 },
      armR: { x: 0, y: 0, z: -0.18, elbow: 0.3 },
      legL: { x: 0, z: 0.06, knee: 0.05 },
      legR: { x: 0, z: -0.06, knee: 0.05 },
    };
    this._target = JSON.parse(JSON.stringify(this.pose));
  }

  _build() {
    const { skin, outfit, outfitDark, hair, shoe, eye } = this.mats;
    const g = this.group;

    // hips root
    this.hips = new THREE.Group();
    this.hips.position.y = HIP_HEIGHT;
    g.add(this.hips);

    const pelv = sphere(0.18, outfitDark);
    pelv.scale.set(1.12, 0.66, 0.92);
    this.hips.add(pelv);

    // torso
    this.torso = new THREE.Group();
    this.torso.position.y = 0.08;
    this.hips.add(this.torso);

    const waist = capsule(0.145, 0.2, skin);
    waist.position.y = 0.12;
    this.torso.add(waist);

    this.chest = new THREE.Group();
    this.chest.position.y = 0.26;
    this.torso.add(this.chest);

    // torso apparel (cropped top)
    const top = capsule(0.175, 0.2, outfit);
    top.scale.set(1.05, 1, 0.78);
    top.position.y = 0.03;
    this.chest.add(top);
    const bust = sphere(0.15, outfit);
    bust.scale.set(1.08, 0.62, 0.8);
    bust.position.set(0, 0.085, 0.05);
    this.chest.add(bust);

    // shoulders
    this.shoulderL = new THREE.Group();
    this.shoulderL.position.set(-0.21, 0.17, 0);
    this.chest.add(this.shoulderL);
    this.shoulderR = new THREE.Group();
    this.shoulderR.position.set(0.21, 0.17, 0);
    this.chest.add(this.shoulderR);

    const mkArm = (shoulder, side) => {
      const cap = sphere(0.075, skin);
      shoulder.add(cap);
      const upper = capsule(0.055, 0.2, skin);
      upper.position.y = -0.14;
      shoulder.add(upper);
      // sleeve cuff
      const cuff = capsule(0.062, 0.04, outfit);
      cuff.position.y = -0.1;
      shoulder.add(cuff);
      const elbow = new THREE.Group();
      elbow.position.y = -0.27;
      shoulder.add(elbow);
      const fore = capsule(0.048, 0.2, skin);
      fore.position.y = -0.13;
      elbow.add(fore);
      const hand = sphere(0.052, skin);
      hand.position.y = -0.26;
      hand.scale.set(0.85, 1.1, 0.6);
      elbow.add(hand);
      return { shoulder, elbow, side };
    };
    this.armL = mkArm(this.shoulderL, -1);
    this.armR = mkArm(this.shoulderR, 1);

    // neck + head
    this.neck = new THREE.Group();
    this.neck.position.y = 0.24;
    this.chest.add(this.neck);
    const neckMesh = capsule(0.048, 0.06, skin);
    neckMesh.position.y = 0.02;
    this.neck.add(neckMesh);

    this.head = new THREE.Group();
    this.head.position.y = 0.13;
    this.neck.add(this.head);
    const skull = sphere(0.122, skin, 16);
    skull.scale.set(0.92, 1.05, 0.96);
    this.head.add(skull);
    // face features
    const nose = sphere(0.02, skin, 8);
    nose.position.set(0, -0.01, 0.117);
    this.head.add(nose);
    for (const sx of [-0.045, 0.045]) {
      const e = sphere(0.016, eye, 8);
      e.position.set(sx, 0.025, 0.1);
      this.head.add(e);
    }
    const lips = sphere(0.024, this.mats.outfit, 8);
    lips.scale.set(1.4, 0.7, 0.6);
    lips.position.set(0, -0.052, 0.106);
    this.head.add(lips);

    // hair: volume cap + crown + long braid/ponytail down the back
    // hair cap: sits back on the skull so the face stays visible
    const hairCap = sphere(0.128, hair, 16);
    hairCap.scale.set(0.99, 1.02, 0.88);
    hairCap.position.set(0, 0.028, -0.052);
    this.head.add(hairCap);
    const crown = sphere(0.1, hair, 12);
    crown.scale.set(1.16, 0.72, 1.05);
    crown.position.set(0, 0.088, -0.05);
    this.head.add(crown);
    // side bangs framing the face
    for (const sx of [-0.1, 0.1]) {
      const bang = sphere(0.045, hair, 10);
      bang.scale.set(0.7, 1.9, 0.8);
      bang.position.set(sx, -0.03, 0.0);
      this.head.add(bang);
    }
    this.ponytail = new THREE.Group();
    this.ponytail.position.set(0, 0.04, -0.115);
    this.head.add(this.ponytail);
    const tail1 = capsule(0.055, 0.24, hair);
    tail1.position.y = -0.14;
    this.ponytail.add(tail1);
    const tail2 = capsule(0.04, 0.22, hair);
    tail2.position.y = -0.36;
    this.ponytail.add(tail2);

    // legs
    this.hipJointL = new THREE.Group();
    this.hipJointL.position.set(-0.095, -0.04, 0);
    this.hips.add(this.hipJointL);
    this.hipJointR = new THREE.Group();
    this.hipJointR.position.set(0.095, -0.04, 0);
    this.hips.add(this.hipJointR);

    const mkLeg = (hip, side) => {
      // shorts / thigh
      const thighUpper = capsule(0.078, 0.2, outfit);
      thighUpper.position.y = -0.14;
      hip.add(thighUpper);
      const thighSkin = capsule(0.068, 0.24, skin);
      thighSkin.position.y = -0.38;
      hip.add(thighSkin);
      const knee = new THREE.Group();
      knee.position.y = -0.52;
      hip.add(knee);
      const shin = capsule(0.056, 0.3, skin);
      shin.position.y = -0.2;
      knee.add(shin);
      const sock = capsule(0.06, 0.08, outfit);
      sock.position.y = -0.36;
      knee.add(sock);
      const foot = new THREE.Group();
      foot.position.y = -0.44;
      knee.add(foot);
      const shoeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.24), shoe);
      shoeMesh.position.set(0, -0.02, 0.05);
      shoeMesh.castShadow = true;
      foot.add(shoeMesh);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 0.26), outfit);
      sole.position.set(0, -0.06, 0.05);
      foot.add(sole);
      return { hip, knee, foot, side };
    };
    this.legL = mkLeg(this.hipJointL, -1);
    this.legR = mkLeg(this.hipJointR, 1);
  }

  setOutfit(hex) {
    const c = new THREE.Color(hex);
    this.mats.outfit.color.copy(c);
    this.mats.outfitDark.color.copy(c).multiplyScalar(0.45);
  }

  setSkin(hex) {
    this.mats.skin.color.set(hex);
  }

  setStyle(name) {
    if (name === 'auto' || !this.styles.includes(name)) return;
    if (name === this.currentStyle) return;
    this._prevStyle = this.currentStyle;
    this.currentStyle = name;
    this._styleBlend = 0;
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

  // ------------------------------------------------------------------
  // Pose generators.  Each returns fills `o` (a pose target object).
  // phase: 0..1 within the current beat, bass: 0..1, energy: 0..1
  // ------------------------------------------------------------------
  _poseWine(o, ph, bass, e) {
    const w = ph * Math.PI * 2;
    o.hipZ = Math.sin(w) * 0.28 * e;
    o.hipX = Math.sin(ph * Math.PI) * 0.2 * e;
    o.hipY = Math.cos(w) * 0.1 * e;
    o.torsoZ = -Math.sin(w) * 0.14 * e;
    o.torsoX = 0.12 * e + Math.sin(ph * Math.PI) * 0.16 * e;
    o.chestZ = -Math.sin(w - 0.4) * 0.1 * e;
    o.headZ = Math.sin(w + 0.5) * 0.1 * e;
    o.headX = 0.1 + bass * 0.1;
    o.armL.x = -0.15 - bass * 0.2;
    o.armL.z = 0.45 + Math.sin(w) * 0.18 * e;
    o.armL.elbow = 0.85 + bass * 0.3;
    o.armR.x = -0.15 - bass * 0.2;
    o.armR.z = -0.5 + Math.sin(w) * 0.18 * e;
    o.armR.elbow = 0.9 + bass * 0.3;
    // knees pump with the beat
    const dip = 0.16 + bass * 0.24 * e + this.beatPulse * 0.08;
    o.legL.knee = dip * 2.2;
    o.legR.knee = dip * 2.2;
    o.legL.x = -dip;
    o.legR.x = -dip;
    o.legL.z = 0.16 + dip * 0.5;
    o.legR.z = -0.16 - dip * 0.5;
    o.rootY = -dip * 0.55;
  }

  _poseBogle(o, ph, bass, e) {
    const w = ph * Math.PI * 2;
    o.torsoX = 0.22 + Math.sin(w) * 0.24 * e;
    o.chestX = Math.sin(w) * 0.12 * e;
    o.torsoY = Math.sin(w * 0.5) * 0.16 * e;
    o.hipX = -Math.sin(w) * 0.1 * e;
    o.headX = -Math.sin(w) * 0.14 * e + 0.06;
    // arms circle in front of the body
    const ax = Math.sin(w) * 0.8 * e;
    const az = Math.cos(w) * 0.5 * e;
    o.armL.x = -1.1 + ax * 0.5;
    o.armL.z = 0.55 + az;
    o.armL.elbow = 0.95 + Math.sin(w + 1.2) * 0.35 * e;
    o.armR.x = -1.1 - ax * 0.5;
    o.armR.z = -0.55 + az;
    o.armR.elbow = 0.95 - Math.sin(w + 1.2) * 0.35 * e;
    const dip = 0.14 + this.beatPulse * 0.16 + bass * 0.18 * e;
    o.legL.knee = dip * 2;
    o.legR.knee = dip * 2;
    o.legL.x = -dip;
    o.legR.x = -dip;
    o.legL.z = 0.2;
    o.legR.z = -0.2;
    o.rootY = -dip * 0.5;
  }

  _poseWillieBounce(o, ph, bass, e) {
    const w = ph * Math.PI * 2;
    const side = Math.sin(w);
    o.hipZ = side * 0.24 * e;
    o.hipX = 0.08 + Math.max(0, Math.sin(w * 2)) * 0.14 * e;
    o.rootX = side * 0.1 * e;
    o.torsoZ = -side * 0.2 * e;
    o.chestY = side * 0.2 * e;
    o.headY = side * 0.15 * e;
    // hands alternate: one up, one on the hip
    const up = (Math.sin(w) + 1) / 2; // 0..1
    o.armL.x = -0.5 - up * 1.6 * e;
    o.armL.z = 0.35 + (1 - up) * 0.6;
    o.armL.elbow = 0.8 + up * 0.5;
    o.armR.x = -0.5 - (1 - up) * 1.6 * e;
    o.armR.z = -0.35 - up * 0.6;
    o.armR.elbow = 0.8 + (1 - up) * 0.5;
    const dip = 0.12 + Math.abs(side) * 0.1 + this.beatPulse * 0.14 + bass * 0.14 * e;
    o.legL.knee = dip * 2.1;
    o.legR.knee = dip * 2.1;
    o.legL.x = -dip;
    o.legR.x = -dip;
    o.legL.z = 0.2;
    o.legR.z = -0.2;
    o.rootY = -dip * 0.5;
  }

  _poseWackyDip(o, ph, bass, e) {
    // Freeze for the first half of the beat, then DIP on the beat.
    const dipT = ph < 0.45 ? 0 : Math.min(1, (ph - 0.45) / 0.35);
    const dip = (Math.sin(dipT * Math.PI) * 0.5 + dipT * 0.2) * (0.55 + this.beatPulse * 0.35) * e;
    const w = ph * Math.PI * 2;
    o.rootY = -dip * 0.95;
    o.hipX = dip * 0.42;
    o.hipY = Math.sin(w * 0.5) * 0.06;
    o.torsoX = dip * 0.3 + 0.06;
    o.chestX = -dip * 0.12;
    o.headX = -dip * 0.3;
    o.headZ = Math.sin(w) * 0.08 * e;
    o.armL.x = -0.25 - dip * 1.3;
    o.armL.z = 0.38 + dip * 0.3;
    o.armL.elbow = 0.35 + dip * 1.2;
    o.armR.x = -0.25 - dip * 1.3;
    o.armR.z = -0.38 - dip * 0.3;
    o.armR.elbow = 0.35 + dip * 1.2;
    o.legL.knee = dip * 2.6;
    o.legR.knee = dip * 2.6;
    o.legL.x = -dip * 1.1;
    o.legR.x = -dip * 1.1;
    o.legL.z = 0.2 + dip * 0.45;
    o.legR.z = -0.2 - dip * 0.45;
  }

  _poseSkank(o, ph, bass, e) {
    const w = ph * Math.PI * 2;
    o.torsoX = 0.1 + Math.sin(w) * 0.18 * e;
    o.hipX = Math.sin(w + Math.PI * 0.5) * 0.1 * e;
    o.hipZ = Math.sin(w) * 0.12 * e;
    o.headX = Math.sin(w * 2) * 0.12 * e;
    // arms bent, pumping up/down with the skank bounce
    const pump = (Math.sin(w) + 1) / 2;
    o.armL.x = -0.9 - pump * 0.8 * e;
    o.armL.z = 0.5;
    o.armL.elbow = 1.3;
    o.armR.x = -0.9 - (1 - pump) * 0.8 * e;
    o.armR.z = -0.5;
    o.armR.elbow = 1.3;
    const dip = 0.1 + (1 - pump) * 0.22 + bass * 0.2 * e + this.beatPulse * 0.12;
    o.legL.knee = dip * 2.2;
    o.legR.knee = dip * 2.2;
    o.legL.x = -dip;
    o.legR.x = -dip;
    o.legL.z = 0.17;
    o.legR.z = -0.17;
    o.rootY = -dip * 0.55;
  }

  _fillFor(style, o, ph, bass, e) {
    switch (style) {
      case 'wine': return this._poseWine(o, ph, bass, e);
      case 'bogle': return this._poseBogle(o, ph, bass, e);
      case 'williebounce': return this._poseWillieBounce(o, ph, bass, e);
      case 'wackydip': return this._poseWackyDip(o, ph, bass, e);
      case 'skank': return this._poseSkank(o, ph, bass, e);
      default: return this._poseWine(o, ph, bass, e);
    }
  }

  update(dt, { bass = 0, beatPhase = 0, energy = 1, playing = true } = {}) {
    this.t += dt;
    // decay beat pulse
    this.beatPulse = Math.max(0, this.beatPulse - dt * 2.4);
    this.beatPhase = beatPhase;
    this._energy = energy;

    // Style cross-fade: blend 0→1 across 0.35s
    let target = this._target;
    if (playing) {
      if (this._styleBlend < 1) this._styleBlend = Math.min(1, this._styleBlend + dt / 0.35);
      const a = this._poseFrom(this.currentStyle, beatPhase, bass, energy);
      if (this._styleBlend < 1) {
        const b = this._poseFrom(this._prevStyle, beatPhase, bass, energy);
        const k = this._styleBlend;
        _lerpPose(target, b, a, k);
      } else {
        _copyPose(target, a);
      }
    } else {
      // idle: relaxed breathing pose
      _relaxPose(target, this.t);
    }

    // Smooth the live pose toward the target (spring-ish damping)
    const k = 1 - Math.exp(-dt * 16);
    _dampPose(this.pose, target, k);
    this._apply();
  }

  // scratch pose object reused to avoid GC
  _poseFrom(style, ph, bass, e) {
    if (!this._scratch) this._scratch = JSON.parse(JSON.stringify(this._target));
    _resetPose(this._scratch);
    this._fillFor(style, this._scratch, ph, bass, e);
    return this._scratch;
  }

  _apply() {
    const p = this.pose;
    // root motion (relative to the dancer's slot on the floor)
    this.group.position.y = p.rootY;
    this.group.position.x = this.baseX + p.rootX;
    this.group.position.z = this.baseZ + p.rootZ;
    this.group.rotation.x = p.rootRotX;
    this.group.rotation.z = p.rootRotZ;
    this.group.rotation.y = this.rootYaw + p.rootRotY;

    // hips / torso / chest / head
    this.hips.rotation.set(p.hipX, p.hipY, p.hipZ);
    this.torso.rotation.set(p.torsoX, p.torsoY, p.torsoZ);
    this.chest.rotation.set(p.chestX, p.chestY, -p.torsoZ * 0.4);
    this.head.rotation.set(p.headX, p.headY, p.headZ);

    // arms  (mirrored z)
    this.shoulderL.rotation.set(p.armL.x, p.armL.y, p.armL.z);
    this.armL.elbow.rotation.x = p.armL.elbow;
    this.shoulderR.rotation.set(p.armR.x, p.armR.y, p.armR.z);
    this.armR.elbow.rotation.x = p.armR.elbow;

    // legs
    this.hipJointL.rotation.set(p.legL.x, 0, p.legL.z);
    this.legL.knee.rotation.x = p.legL.knee;
    this.hipJointR.rotation.set(p.legR.x, 0, p.legR.z);
    this.legR.knee.rotation.x = p.legR.knee;

    // ponytail swing with movement
    this.ponytail.rotation.x = 0.18 + Math.sin(this.t * 5 + this.seed) * 0.08 + this.beatPulse * 0.2;
    this.ponytail.rotation.z = Math.sin(this.t * 3.1 + this.seed * 1.7) * 0.12 - p.hipZ * 0.5;
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.isMesh) {
        o.geometry?.dispose?.();
      }
    });
    for (const m of Object.values(this.mats)) m.dispose?.();
  }
}

// ---------------------------------------------------------------------------
// Pose math helpers
// ---------------------------------------------------------------------------

function _resetPose(o) {
  o.rootY = 0; o.rootX = 0; o.rootZ = 0; o.rootRotX = 0; o.rootRotZ = 0; o.rootRotY = 0;
  o.hipX = 0; o.hipY = 0; o.hipZ = 0;
  o.torsoX = 0; o.torsoY = 0; o.torsoZ = 0;
  o.chestX = 0; o.chestY = 0;
  o.headX = 0; o.headY = 0; o.headZ = 0;
  o.armL.x = 0; o.armL.y = 0; o.armL.z = 0.18; o.armL.elbow = 0.3;
  o.armR.x = 0; o.armR.y = 0; o.armR.z = -0.18; o.armR.elbow = 0.3;
  o.legL.x = 0; o.legL.z = 0.06; o.legL.knee = 0.05;
  o.legR.x = 0; o.legR.z = -0.06; o.legR.knee = 0.05;
}

function _relaxPose(o, t) {
  _resetPose(o);
  const breath = Math.sin(t * 1.6);
  o.rootY = -0.02 + breath * 0.012;
  o.torsoX = 0.04 + breath * 0.02;
  o.headX = 0.04;
  o.headY = Math.sin(t * 0.6) * 0.08;
  o.armL.x = -0.05; o.armL.z = 0.22; o.armL.elbow = 0.25;
  o.armR.x = -0.05; o.armR.z = -0.22; o.armR.elbow = 0.25;
  o.legL.z = 0.1; o.legR.z = -0.1;
  o.legL.knee = 0.06; o.legR.knee = 0.06;
}

const _SCALARS = [
  'rootY', 'rootX', 'rootZ', 'rootRotX', 'rootRotZ', 'rootRotY',
  'hipX', 'hipY', 'hipZ', 'torsoX', 'torsoY', 'torsoZ',
  'chestX', 'chestY', 'headX', 'headY', 'headZ',
];
const _VEC3 = [
  ['armL', 'x'], ['armL', 'y'], ['armL', 'z'], ['armL', 'elbow'],
  ['armR', 'x'], ['armR', 'y'], ['armR', 'z'], ['armR', 'elbow'],
  ['legL', 'x'], ['legL', 'z'], ['legL', 'knee'],
  ['legR', 'x'], ['legR', 'z'], ['legR', 'knee'],
];

function _copyPose(dst, src) {
  for (const k of _SCALARS) dst[k] = src[k];
  for (const [g, k] of _VEC3) dst[g][k] = src[g][k];
}

function _lerpPose(dst, a, b, t) {
  for (const k of _SCALARS) dst[k] = a[k] + (b[k] - a[k]) * t;
  for (const [g, k] of _VEC3) dst[g][k] = a[g][k] + (b[g][k] - a[g][k]) * t;
}

function _dampPose(cur, tgt, k) {
  for (const key of _SCALARS) cur[key] += (tgt[key] - cur[key]) * k;
  for (const [g, key] of _VEC3) cur[g][key] += (tgt[g][key] - cur[g][key]) * k;
}
