import * as THREE from 'three';
import { store } from '../state.js';

// ---------------------------------------------------------------------------
// LightRig — the club lighting system on top of the stage.
//
//   * 10 moving-head fixtures (6 back truss, 4 front truss): pan + tilt head,
//     lens, volumetric additive cone.  Each fixture follows a choreography
//     pattern that is beat-accurate (pulses on beats, switches pattern on
//     downbeats, flares on drops).
//   * 2 laser emitters with additive fan rays (horizontal + vertical fans).
//   * 4 strobe panels + screen flash (emitted on the bus as 'strobe').
//   * 6 colour presets: club | rave | laser | strobe | warm | off.
//   * `lightIntensity` scales everything; `movingHeads` freezes the heads;
//     `laser` gates the lasers; lowEnd hides cones & lasers (keeps lenses).
//
// Beat events arrive via the bus ('beat' / 'downbeat' / 'drop'), so timing
// does not depend on the render frame rate.
// ---------------------------------------------------------------------------

const FIXTURE_LAYOUT = [
  // back truss (z = -2.4) — beams sweep forward over the crowd
  { x: -7.4, z: -2.4, row: 'back' },
  { x: -4.4, z: -2.4, row: 'back' },
  { x: -1.5, z: -2.4, row: 'back' },
  { x: 1.5, z: -2.4, row: 'back' },
  { x: 4.4, z: -2.4, row: 'back' },
  { x: 7.4, z: -2.4, row: 'back' },
  // front truss (z = 4.6) — beams sweep back over the stage / dancers
  { x: -6.6, z: 4.6, row: 'front' },
  { x: -2.2, z: 4.6, row: 'front' },
  { x: 2.2, z: 4.6, row: 'front' },
  { x: 6.6, z: 4.6, row: 'front' },
];
const TRUSS_Y = 7.22;

// Light presets: patterns cycle on downbeats; colour modes:
// 'vibe' (follows the stage vibe), 'multi' (rainbow chase), 'white', 'warm'.
export const LIGHT_PRESET_DEFS = {
  club: {
    patterns: ['sweep', 'cross', 'circle'], speed: 0.6, colour: 'vibe',
    beams: 0.75, beamOpacity: 0.066, laser: 0.22, strobe: 'none', washSpeed: 0.5,
  },
  rave: {
    patterns: ['fan', 'chase', 'bpm', 'cross'], speed: 1.5, colour: 'multi',
    beams: 1.0, beamOpacity: 0.082, laser: 0.75, strobe: 'downbeat', washSpeed: 2.0,
  },
  laser: {
    patterns: ['fan', 'sweep'], speed: 1.0, colour: 'vibe',
    beams: 0.35, beamOpacity: 0.05, laser: 1.0, strobe: 'none', washSpeed: 1.0,
  },
  strobe: {
    patterns: ['fan'], speed: 1.2, colour: 'white',
    beams: 0.6, beamOpacity: 0.058, laser: 0.15, strobe: 'beat', washSpeed: 3.0,
  },
  warm: {
    patterns: ['circle', 'sweep'], speed: 0.35, colour: 'warm',
    beams: 0.72, beamOpacity: 0.062, laser: 0, strobe: 'none', washSpeed: 0.3,
  },
  off: {
    patterns: ['sweep'], speed: 0.2, colour: 'vibe',
    beams: 0.0, beamOpacity: 0.0, laser: 0, strobe: 'none', washSpeed: 0.2,
  },
};

const _c = new THREE.Color();
const _white = new THREE.Color('#ffffff');
const _poolHitTmp = new THREE.Vector3();
const _washKey = new THREE.Color();
const _washFill = new THREE.Color();
const _washRim = new THREE.Color();

export class LightRig {
  constructor(parent, bus, vibeDef) {
    this.bus = bus;
    this.group = new THREE.Group();
    parent.add(this.group);
    this.vibeDef = vibeDef;
    this.t = 0;
    this.beatPulse = 0;
    this.dropPulse = 0;
    this.beatCount = 0;
    this.patternStep = 0;
    this.strobeFlash = 0;
    this.lowEnd = false;
    this._unsubs = [];
    this.wash = { key: new THREE.Color('#7a6cff'), fill: new THREE.Color('#ff2d75'), rim: new THREE.Color('#00e5ff') };
    this._curPan = new Float32Array(FIXTURE_LAYOUT.length);
    this._curTilt = new Float32Array(FIXTURE_LAYOUT.length);
    this._conColour = new THREE.Color();

    this._buildFixtures();
    this._buildTubeLights();
    this._buildFloorPools();
    this._buildLasers();
    this._buildStrobes();

    if (bus) {
      this._unsubs.push(
        bus.on('beat', (e) => {
          this.beatPulse = Math.max(this.beatPulse, 0.5 + (e.strength || 0.5) * 0.5);
          this.beatCount++;
          const preset = LIGHT_PRESET_DEFS[store.get('lightPreset')] || LIGHT_PRESET_DEFS.club;
          if (preset.strobe === 'beat' && !this.lowEnd) {
            this._triggerStrobe(this.beatCount % 2 === 0 ? 0.9 : 0.55);
          }
        }),
        bus.on('downbeat', () => {
          this.patternStep++;
          this.beatPulse = Math.max(this.beatPulse, 1.0);
          const preset = LIGHT_PRESET_DEFS[store.get('lightPreset')] || LIGHT_PRESET_DEFS.club;
          if (preset.strobe === 'downbeat' && !this.lowEnd) this._triggerStrobe(0.75);
        }),
        bus.on('drop', () => {
          this.dropPulse = 1;
          this.beatPulse = 1.4;
          this.patternStep++;
          const preset = LIGHT_PRESET_DEFS[store.get('lightPreset')] || LIGHT_PRESET_DEFS.club;
          if (preset.strobe !== 'none' && !this.lowEnd) this._triggerStrobe(1.0);
        })
      );
    }
  }

  // --- construction ---------------------------------------------------------

  _buildFixtures() {
    const trussMat = new THREE.MeshStandardMaterial({ color: '#1a1c22', roughness: 0.55, metalness: 0.75 });
    // compact moving-head body: yoke + barrel
    const bodyGeo = new THREE.CylinderGeometry(0.13, 0.19, 0.32, 12);
    bodyGeo.rotateX(Math.PI / 2); // barrel points along Z
    const lensGeo = new THREE.CircleGeometry(0.155, 16);
    lensGeo.rotateX(0); // faces +Z (three CircleGeometry default normal +Z)
    const coneGeo = new THREE.ConeGeometry(1.45, 9.2, 20, 1, true);
    coneGeo.translate(0, -4.6, 0); // apex at origin, opening down -Y
    this._ownedGeos = [bodyGeo, lensGeo, coneGeo];
    this._ownedMats = [trussMat];

    this.fixtures = [];
    FIXTURE_LAYOUT.forEach((f, i) => {
      const pan = new THREE.Group();
      pan.position.set(f.x, TRUSS_Y, f.z);
      const head = new THREE.Group();
      pan.add(head);
      const body = new THREE.Mesh(bodyGeo, trussMat);
      body.position.z = 0.02;
      head.add(body);
      // yoke arms
      const armGeo = new THREE.BoxGeometry(0.05, 0.42, 0.08);
      const armL = new THREE.Mesh(armGeo, trussMat);
      armL.position.set(-0.19, 0.02, 0.02);
      const armR = new THREE.Mesh(armGeo, trussMat);
      armR.position.set(0.19, 0.02, 0.02);
      pan.add(armL, armR);
      this._ownedGeos.push(armGeo);

      const lensMat = new THREE.MeshBasicMaterial({
        color: '#ffffff', transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      const lens = new THREE.Mesh(lensGeo, lensMat);
      lens.position.z = 0.19;
      head.add(lens);

      // clamp: a stubby bracket + short hanger connecting the fixture to the
      // truss chord above it (the fixture used to float right under the beam)
      const clampGeo = new THREE.BoxGeometry(0.30, 0.10, 0.16);
      const clamp = new THREE.Mesh(clampGeo, trussMat);
      clamp.position.set(0, 0.23, 0);
      pan.add(clamp);
      const hangGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.30, 6);
      const hanger = new THREE.Mesh(hangGeo, trussMat);
      hanger.position.set(0, 0.42, 0);
      pan.add(hanger);
      this._ownedGeos.push(clampGeo, hangGeo);

      // volumetric beam: soft gradient along the cone (bright at the lens,
      // falling off toward the floor) so beams read as light, not as flat
      // translucent triangles
      const coneMat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color('#ffffff') },
          uOpacity: { value: 0.0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vN;
          varying vec3 vV;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vN = normalize(normalMatrix * normal);
            vV = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          precision highp float;
          uniform vec3 uColor;
          uniform float uOpacity;
          varying vec2 vUv;
          varying vec3 vN;
          varying vec3 vV;
          void main() {
            // ConeGeometry uv.y: 1 at the apex (lamp), 0 at the mouth (floor)
            float along = pow(clamp(vUv.y, 0.0, 1.0), 2.1);
            // soft volumetric falloff toward the silhouette: bright in the
            // centre of the cone, fading at its edges (no hard triangle edges)
            float facing = abs(dot(normalize(vN), normalize(vV)));
            float soft = 0.30 + 0.70 * pow(facing, 1.7);
            float a = along * uOpacity * soft;
            gl_FragColor = vec4(uColor * a, 1.0);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.z = 0.18;
      head.add(cone);
      this._ownedMats.push(lensMat, coneMat);

      this.group.add(pan);
      this.fixtures.push({
        pan, head, lens, lensMat, cone, coneMat,
        x: f.x, z: f.z, row: f.row, idx: i,
        isFront: f.row === 'front',
        phase: f.x * 0.37 + f.z * 0.11,
      });
      // initial tilt so the first frame is not pointing straight down
      this._curPan[i] = 0;
      this._curTilt[i] = f.row === 'back' ? -0.75 : 0.7;
    });
  }

  // Tube lights on the truss: 4 slim LED bars hanging under the beams — a
  // classic club look that also brightens the dark truss line.
  _buildTubeLights() {
    const geo = new THREE.BoxGeometry(0.07, 0.07, 1.05);
    const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
    this._ownedGeos.push(geo);
    this._ownedMats.push(mat);
    this.tubes = [];
    const spots = [
      [-6.0, -2.25], [-2.4, -2.25], [2.4, -2.25], [6.0, -2.25],
      [-4.4, 4.75], [0.0, 4.75], [4.4, 4.75],
    ];
    for (const [x, z] of spots) {
      const tube = new THREE.Mesh(geo, mat);
      tube.position.set(x, TRUSS_Y - 0.30, z);
      tube.rotation.y = Math.PI / 2;
      this.group.add(tube);
      this.tubes.push({ mesh: tube, i: this.tubes.length });
    }
    this.tubeMat = mat;
  }

  // A soft additive light pool on the floor for every fixture: a radial sprite
  // that is positioned each frame where the beam actually hits the floor
  // (ray from the head along its aim direction → y = 0.03) and scaled by the
  // beam spread.  This is what makes the beams feel like they land somewhere.
  _buildFloorPools() {
    const cv = document.createElement('canvas');
    cv.width = 128; cv.height = 128;
    const ctx = cv.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.52)');
    g.addColorStop(0.7, 'rgba(255,255,255,0.14)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv);
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    this._ownedGeos.push(geo);
    this._poolTex = tex;
    this.pools = [];
    for (const f of this.fixtures) {
      const mat = new THREE.MeshBasicMaterial({
        map: tex, transparent: true, opacity: 0.0, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false,
        color: '#ffffff', fog: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = 0.03;
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.group.add(mesh);
      this._ownedMats.push(mat);
      this.pools.push({ mesh, mat, fixture: f });
    }
  }

  _buildLasers() {
    // two emitters on the back truss, each a fan of additive rays
    const mkFan = (rays, spread, length, vertical) => {
      const pos = [];
      const col = [];
      const c0 = new THREE.Color('#39ff6a');
      const c1 = new THREE.Color('#2fe6ff');
      for (let r = 0; r < rays; r++) {
        const a = ((r / (rays - 1)) - 0.5) * spread;
        let ex, ey, ez;
        if (vertical) {
          ex = Math.sin(a) * length;
          ey = Math.cos(a) * length * 0.55 - 2.0;
          ez = Math.cos(a) * length * 0.55;
        } else {
          ex = Math.sin(a) * length * 1.2;
          ey = -0.12 * length;
          ez = Math.cos(a) * length;
        }
        pos.push(0, 0, 0, ex, ey, ez);
        const cc = c0.clone().lerp(c1, r / Math.max(1, rays - 1));
        col.push(cc.r, cc.g, cc.b, 0.06, 0.18, 0.22); // fade toward the end (additive)
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      return geo;
    };

    const mat = new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.7,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    this.laserMat = mat;
    this.lasers = [];
    const fans = [
      { x: -3.4, z: -2.25, vertical: false },
      { x: 3.4, z: -2.25, vertical: true },
      { x: 0, z: -2.25, vertical: false },
    ];
    for (const f of fans) {
      const geo = mkFan(18, f.vertical ? 0.9 : 1.25, 18, f.vertical);
      this._ownedGeos.push(geo);
      const seg = new THREE.LineSegments(geo, mat);
      seg.position.set(f.x, TRUSS_Y + 0.02, f.z);
      this.group.add(seg);
      this.lasers.push({ seg, vertical: f.vertical, idx: this.lasers.length });
    }
    this._ownedMats.push(mat);
  }

  _buildStrobes() {
    const geo = new THREE.PlaneGeometry(0.9, 0.36);
    const mat = new THREE.MeshBasicMaterial({
      color: '#ffffff', transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      side: THREE.DoubleSide,
    });
    this._ownedGeos.push(geo);
    this._ownedMats.push(mat);
    this.strobeMat = mat;
    this.strobes = [];
    for (const [x, z] of [[-5.6, -2.24], [5.6, -2.24], [-4.4, 4.64], [4.4, 4.64]]) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, TRUSS_Y, z);
      this.group.add(m);
      this.strobes.push(m);
    }
  }

  // --- events ---------------------------------------------------------------

  _triggerStrobe(strength) {
    this.strobeFlash = Math.max(this.strobeFlash, strength);
    this.bus?.emit('strobe', { strength });
  }

  onBeat(e) {
    this.beatPulse = Math.max(this.beatPulse, 0.5 + (e.strength || 0.5) * 0.5);
  }
  onDownbeat() {
    this.patternStep++;
  }
  onDrop() {
    this.dropPulse = 1;
  }

  setVibe(v) {
    this.vibeDef = v;
  }

  setLowEnd(on) {
    this.lowEnd = on;
    for (const f of this.fixtures) f.cone.visible = !on;
    for (const l of this.lasers) l.seg.visible = !on;
    for (const t of this.tubes || []) t.mesh.visible = !on;
  }

  // --- per-frame ------------------------------------------------------------

  update(dt, { bass = 0, mid = 0, treble = 0, beat = 0, beatPhase = 0, playing = true } = {}) {
    this.t += dt;
    const t = this.t;
    const presetKey = store.get('lightPreset') || 'club';
    const preset = LIGHT_PRESET_DEFS[presetKey] || LIGHT_PRESET_DEFS.club;
    const intensity = Math.max(0, Math.min(2, store.get('lightIntensity') ?? 1));
    const headsOn = store.get('movingHeads') !== false;
    const laserOn = store.get('laser') !== false;
    const v = this.vibeDef || {
      key: '#7a6cff', fill: '#ff2d75', rim: '#00e5ff', lamp: '#ff2d75', accent: '#ff2d75',
    };

    this.beatPulse = Math.max(0, this.beatPulse - dt * 2.6);
    this.dropPulse *= Math.pow(0.03, dt);
    this.strobeFlash *= Math.pow(0.004, dt);
    const kick = this.beatPulse;
    const drop = this.dropPulse;
    const energy = Math.max(0.15, Math.min(1.3, 0.35 + bass * 0.5 + kick * 0.55 + drop * 0.35));

    const pattern = preset.patterns[this.patternStep % preset.patterns.length] || 'sweep';
    const speed = preset.speed;
    const tt = t * speed;
    const n = this.fixtures.length;
    const beatPos = Math.abs(beatPhase - 0.5) * 2; // 1 at beat, 0 mid-beat

    // --- fixtures ---
    for (let i = 0; i < n; i++) {
      const f = this.fixtures[i];
      let pan = 0;
      let tilt = 0;
      const side = Math.sign(f.x) || 1;
      if (pattern === 'sweep') {
        pan = Math.sin(tt * 0.55 + f.phase) * 0.6;
        tilt = Math.sin(tt * 0.4 + f.phase * 1.3) * 0.25;
      } else if (pattern === 'cross') {
        pan = -side * 0.45 + Math.sin(tt * 0.7 + i * 0.8) * 0.25;
        tilt = Math.sin(tt * 0.55 + f.phase) * 0.3 + 0.15;
      } else if (pattern === 'circle') {
        pan = Math.cos(tt * 0.9 + f.phase) * 0.65;
        tilt = Math.sin(tt * 0.9 + f.phase) * 0.35 + 0.1;
      } else if (pattern === 'fan') {
        const dir = this.patternStep % 2 === 0 ? 1 : -1;
        const spread = (i / Math.max(1, n - 1)) * 2 - 1;
        pan = spread * 0.62 * dir * (0.85 + 0.15 * Math.sin(tt * 1.6));
        tilt = (i % 2 === 0 ? 0.28 : -0.18) + Math.sin(tt * 1.1 + i) * 0.16;
      } else if (pattern === 'chase') {
        pan = Math.sin(tt * 1.2 - i * 0.9) * 0.55;
        tilt = Math.sin(tt * 1.2 - i * 0.9 + 1.1) * 0.32 + 0.1;
      } else if (pattern === 'bpm') {
        const step = Math.floor(this.beatCount / 1);
        const seq = ((step * 7 + i * 3) % 9) / 4.5 - 1;
        pan = seq * 0.62;
        tilt = 0.15 - Math.abs(seq) * 0.3;
      }
      // beat modulation: beams dip toward the crowd on the kick
      tilt += (f.isFront ? -1 : 1) * 0.08 * kick * energy;
      // final tilt target (front row mirrors, back row points forward)
      const tiltTarget = f.isFront ? (0.55 + tilt) : (-0.85 + tilt);
      const panTarget = pan;

      // smooth towards the target so pattern switches on downbeats glide
      const k = headsOn ? 1 - Math.exp(-dt * 6) : 0;
      this._curPan[i] += (panTarget - this._curPan[i]) * k;
      this._curTilt[i] += (tiltTarget - this._curTilt[i]) * k;
      f.pan.rotation.y = this._curPan[i];
      f.head.rotation.x = this._curTilt[i];

      // colour
      if (preset.colour === 'multi') {
        _c.setHSL((tt * 0.32 + i * 0.13) % 1, 0.95, 0.56);
      } else if (preset.colour === 'white') {
        _c.set('#f4f7ff');
      } else if (preset.colour === 'warm') {
        _c.setHSL(0.055 + 0.03 * Math.sin(tt + i * 0.7), 0.92, 0.56);
      } else {
        _c.setHSL((i / n + t * 0.04 + preset.washSpeed * 0.01) % 1, 0.85, 0.55);
        _c.lerp(this._conColour.set(v.lamp), 0.55);
      }
      f.lensMat.color.copy(_c);
      f.lensMat.opacity = Math.max(0, Math.min(1, (0.35 + energy * 0.65) * preset.beams * intensity + kick * 0.2));
      const cu = f.coneMat.uniforms;
      cu.uColor.value.copy(_c);
      // peak alpha at the lens: ~0.3 in club, ~0.4 rave, off when beams=0
      cu.uOpacity.value = this.lowEnd
        ? 0
        : preset.beamOpacity * 4.2 * intensity * (0.5 + energy * 0.75 + drop * 0.8);
      f.cone.visible = !this.lowEnd && preset.beams > 0.01;

      // floor pool: where does the beam hit the floor? Aim direction from
      // the pan/tilt rotations (head local -Y rotated by tilt then pan).
      const pool = this.pools[i];
      if (pool) {
        // head-local aim is (0,-1,0); after X-rot by tilt then Y-rot by pan:
        //   dir = (-sin(tilt)*sin(pan), -cos(tilt), -sin(tilt)*cos(pan))
        const st = Math.sin(this._curTilt[i]);
        const ct = Math.cos(this._curTilt[i]);
        const sp = Math.sin(this._curPan[i]);
        const cp = Math.cos(this._curPan[i]);
        const dirY = -ct;
        if (Math.abs(dirY) > 0.12) {
          const tHit = (TRUSS_Y - 0.03) / Math.abs(dirY);
          pool.mesh.position.set(f.x - st * sp * tHit, 0.03, f.z - st * cp * tHit);
          // beam radius grows with distance (cone r 1.45 @ h 9.2 → 0.158)
          const spread = Math.min(7.0, Math.max(1.4, tHit * 0.16));
          pool.mesh.scale.set(spread * 2.6, 1, spread * 2.6);
          pool.mat.color.copy(_c);
          pool.mat.opacity = this.lowEnd ? 0 : Math.min(0.85, preset.beams * intensity * (0.22 + energy * 0.30 + kick * 0.30 + drop * 0.25));
          pool.mesh.visible = !this.lowEnd && preset.beams > 0.01 && pool.mat.opacity > 0.01;
        } else {
          pool.mesh.visible = false;
        }
      }
    }

    // --- tube lights: slow colour chase in the vibe palette, bass pulsed ---
    if (this.tubes && this.tubeMat) {
      const v = this.vibeDef || {};
      const base = _washKey.set(v.lamp || '#ff2d75');
      const base2 = _washFill.set(v.rim || '#00e5ff');
      const lvl = Math.min(1, 0.55 + energy * 0.5 + kick * 0.45 + drop * 0.5) * preset.beams;
      for (const t of this.tubes) {
        const ph = (tt * 0.35 + t.i * 0.25) % 1;
        _c.copy(base).lerp(base2, ph)
          .lerp(_white, 0.25);
        t.mesh.material.color.copy(_c).multiplyScalar(Math.max(0.12, lvl * intensity));
        t.mesh.visible = !this.lowEnd && preset.beams > 0.01;
      }
    }

    // --- lasers ---
    const laserAmt = Math.max(0, Math.min(1.5, preset.laser * intensity * (laserOn ? 1 : 0)));
    for (const l of this.lasers) {
      const visible = !this.lowEnd && laserAmt > 0.01;
      l.seg.visible = visible;
      if (!visible) continue;
      // sweep the fan plane; vertical fan rotates the opposite way
      const sweep = t * (0.35 + speed * 0.25) * (l.idx % 2 === 0 ? 1 : -1) + l.idx * 1.3;
      l.seg.rotation.z = sweep + Math.sin(t * 0.7 + l.idx) * 0.35 + kick * 0.18 * (l.idx % 2 ? -1 : 1);
      l.seg.rotation.x = (l.vertical ? -0.35 : -0.05) + Math.sin(t * 0.5 + l.idx * 2.1) * 0.12;
      l.seg.rotation.y = Math.sin(t * 0.4 + l.idx) * 0.3;
    }
    if (this.laserMat) {
      this.laserMat.opacity = Math.min(1, laserAmt * (0.55 + kick * 0.45 + drop * 0.5));
      // v17: lasers pick up the vibe's rim/led colour (tinted toward white)
      const tint = (v.led && v.led[2]) || v.rim || '#2fe6ff';
      _c.set(tint).lerp(_white, 0.25);
      this.laserMat.color.copy(_c);
    }

    // --- strobes ---
    const sf = this.lowEnd ? 0 : Math.min(1, this.strobeFlash * intensity);
    this.strobeMat.opacity = sf;
    for (const s of this.strobes) s.visible = sf > 0.02;

    // --- wash colours for the Stage lights ---
    if (preset.colour === 'multi') {
      _washKey.setHSL((tt * 0.12) % 1, 0.8, 0.55);
      _washFill.setHSL((tt * 0.12 + 0.33) % 1, 0.85, 0.55);
      _washRim.setHSL((tt * 0.12 + 0.66) % 1, 0.85, 0.55);
    } else if (preset.colour === 'white') {
      _washKey.set('#ffffff'); _washFill.set('#dfe6ff'); _washRim.set('#f4f7ff');
    } else if (preset.colour === 'warm') {
      _washKey.set('#ffb066'); _washFill.set('#ff7a3d'); _washRim.set('#ffd166');
    } else {
      _washKey.set(v.key); _washFill.set(v.fill); _washRim.set(v.rim);
      _washFill.lerp(_c.set(v.accent), 0.3);
    }
    const wl = Math.max(0.25, Math.min(1.6, intensity * (preset.beams > 0 ? 1 : 0.45)));
    this.wash.key.copy(_washKey);
    this.wash.fill.copy(_washFill);
    this.wash.rim.copy(_washRim);
    this.wash.level = wl;
    this.wash.energy = energy;
    this.wash.beat = kick;
    this.wash.drop = drop;
    this.wash.preset = presetKey;
  }

  dispose() {
    this._poolTex?.dispose?.();
    for (const u of this._unsubs) u?.();
    this._unsubs = [];
    for (const g of this._ownedGeos || []) g.dispose?.();
    for (const m of this._ownedMats || []) m.dispose?.();
    this.group.parent?.remove(this.group);
  }
}
