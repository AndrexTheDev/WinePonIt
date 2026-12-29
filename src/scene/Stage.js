import * as THREE from 'three';
import { store } from '../state.js';
import { SpeakerStack } from './SpeakerStack.js';
import { CabinetLibrary } from './CabinetLibrary.js';
import { DancerGLB as Dancer } from './DancerGLB.js';

// ---------------------------------------------------------------------------
// Stage — the whole 3D world: floor, LED wall, truss, light rig, haze,
// particles, speaker stacks and dancers. Owns everything except camera+post.
// ---------------------------------------------------------------------------

// Each layout = 4 stack positions: [x, z, side, stackPreset, scale, schemes]
// schemes: per-level cabinet skin (bottom→top), null = default look.
// Each layout = stack positions: [x, z, side, stackPreset, scale, schemes]
// schemes: per-level cabinet skin (bottom→top), null = default look.
// Stacks flank the DJ booth (booth spans x=-1.85..1.85 at z=-3.55) and sit
// slightly forward (+z) so they are not hidden behind it in the film shot.
const LAYOUTS = {
  classic: [
    [-3.15, -2.3, -1, 'soundsystem', 0.98, ['rasta', 'gold', 'black', 'black']],
    [3.15, -2.3, 1, 'soundsystem', 0.98, ['rasta_g', 'gold', 'black', 'black']],
    [-6.1, -3.1, -1, 'dub', 1.28, ['rasta', 'rasta_g', 'gold', 'rasta_y', 'black', 'black']],
    [6.1, -3.1, 1, 'dub', 1.28, ['rasta_g', 'rasta', 'gold', 'rasta_y', 'black', 'black']],
  ],
  arena: [
    [-3.0, -2.3, -1, 'dub', 0.95, ['rasta', 'rasta_g', 'gold', 'black', 'black', 'black']],
    [3.0, -2.3, 1, 'dub', 0.95, ['rasta_g', 'rasta', 'gold', 'black', 'black', 'black']],
    [-6.2, -3.1, -1, 'festival', 1.12, ['rasta', 'rasta_g', 'black', 'black', 'black', 'black']],
    [6.2, -3.1, 1, 'festival', 1.12, ['rasta_g', 'rasta', 'black', 'black', 'black', 'black']],
  ],
  symmetric: [
    [-3.4, -1.9, -1, 'rasta', 1.0, ['rasta', 'black', 'black', 'black']],
    [3.4, -1.9, 1, 'rasta', 1.0, ['rasta_g', 'black', 'black', 'black']],
  ],
  minimal: [
    [-4.0, -2.2, -1, 'bank', 1.0, ['rasta', 'gold', 'black', 'black']],
    [4.0, -2.2, 1, 'bank', 1.0, ['rasta_g', 'gold', 'black', 'black']],
  ],
};

const VIBES = {
  neon: {
    key: '#7a6cff', fill: '#ff2d75', rim: '#00e5ff', led: ['#ff2d75', '#7a6cff', '#00e5ff'],
    fog: '#07060f', floor: '#0a0a12', accent: '#ff2d75', lamp: '#ff2d75', ledIntensity: 1.0, glowBoost: 1.6,
  },
  sunset: {
    key: '#ff8a3d', fill: '#ff2d75', rim: '#ffd166', led: ['#ff5e3a', '#ffb347', '#ff2d75'],
    fog: '#160a08', floor: '#120b0a', accent: '#ff8a3d', lamp: '#ffb347', ledIntensity: 0.55, glowBoost: 1.5,
  },
  ice: {
    key: '#4fc3ff', fill: '#7d8cff', rim: '#a7f3ff', led: ['#2f9bff', '#a7f3ff', '#6f7dff'],
    fog: '#040a12', floor: '#080c14', accent: '#4fc3ff', lamp: '#7de3ff', ledIntensity: 1.0, glowBoost: 1.6,
  },
  mono: {
    key: '#ffffff', fill: '#bbbbbb', rim: '#888888', led: ['#ffffff', '#bdbdbd', '#7c7c7c'],
    fog: '#050505', floor: '#0b0b0b', accent: '#e6e6e6', lamp: '#ffffff', ledIntensity: 0.8, glowBoost: 1.2,
  },
};

const DANCER_SLOTS = [
  { x: 0.0, z: 0.75, yaw: 0, seed: 0 },
  { x: -1.45, z: 0.15, yaw: 0.35, seed: 1 },
  { x: 1.45, z: 0.15, yaw: -0.35, seed: 2 },
];

export class Stage {
  constructor(scene, bus) {
    this.scene = scene;
    this.bus = bus;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.stacks = [];
    this.dancers = [];
    this._disposables = [];
    this._unsubs = [];
    this._t = 0;
    this._bassAvg = 0;
    this._midAvg = 0;
    this._trebleAvg = 0;
    this._beatPulse = 0;
    this._floorKick = 0;

    this.library = new CabinetLibrary();
    this.libraryReady = this.library.load().then(() => {
      this._buildLayout(store.get('speakerLayout') || 'classic');
      return true;
    }).catch((err) => {
      console.warn('[Stage] cabinet library failed to load:', err?.message || err);
      this.libraryError = err;
      return false;
    });

    this._buildEnvironment();
    this._buildLights();

    this.vibe = store.get('vibe');
    this._applyVibe(this.vibe);

    this._syncDancerCount(store.get('dancerCount') || 1);
    this._applyDancerOptions();

    this._unsubs.push(
      store.subscribe('vibe', (v) => this._applyVibe(v)),
      store.subscribe('speakerLayout', (v) => this._buildLayout(v)),
      store.subscribe('dancerCount', (n) => this._syncDancerCount(n)),
      store.subscribe('outfitColor', (c) => {
        for (const d of this.dancers) d.setOutfit(c !== null ? c : store.get('outfitColor'));
      }),
      store.subscribe('skinColor', (c) => {
        for (const d of this.dancers) d.setSkin(c);
      }),
      store.subscribe('danceStyle', (s) => this._applyStyle(s)),
      store.subscribe('particles', (on) => {
        if (this.particles) this.particles.visible = on;
      }),
      store.subscribe('lowEnd', (on) => this._applyLowEnd(on)),
      store.subscribe('customTower', () => this._buildLayout(store.get('speakerLayout') || 'classic'))
    );
  }

  // -------------------------------------------------------------------------
  // Static environment: floor, back wall, LED screen, truss + lamps, haze planes
  // -------------------------------------------------------------------------
  _buildEnvironment() {
    // floor
    const floorGeo = new THREE.PlaneGeometry(60, 60, 1, 1);
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#0a0a12',
      roughness: 0.7,
      metalness: 0.28,
      envMapIntensity: 0.7,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);
    this.floorMat = floorMat;
    this._disposables.push(floorGeo, floorMat);

    // glowing dance-floor rings (emissive, beat reactive)
    const ringGeo = new THREE.RingGeometry(3.2, 3.32, 64);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: '#ff2d75',
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.floorRing = new THREE.Mesh(ringGeo, this.ringMat);
    this.floorRing.rotation.x = -Math.PI / 2;
    this.floorRing.position.y = 0.012;
    this.group.add(this.floorRing);
    this._disposables.push(ringGeo, this.ringMat);

    const ring2Geo = new THREE.RingGeometry(1.55, 1.62, 48);
    this.ringMat2 = this.ringMat.clone();
    this.floorRing2 = new THREE.Mesh(ring2Geo, this.ringMat2);
    this.floorRing2.rotation.x = -Math.PI / 2;
    this.floorRing2.position.y = 0.014;
    this.group.add(this.floorRing2);
    this._disposables.push(ring2Geo, this.ringMat2);

    // subtle grid lines on the floor for depth cues
    const grid = new THREE.GridHelper(60, 60, 0x1b1b2b, 0x14141f);
    grid.position.y = 0.006;
    grid.material.transparent = true;
    grid.material.opacity = 0.55;
    this.group.add(grid);
    this._disposables.push(grid.geometry, grid.material);

    // back LED wall (behind stacks)
    const wallW = 24;
    const wallH = 9;
    const ledGeo = new THREE.PlaneGeometry(wallW, wallH, 1, 1);
    this.ledMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBass: { value: 0 },
        uMid: { value: 0 },
        uTreble: { value: 0 },
        uBeat: { value: 0 },
        uColA: { value: new THREE.Color('#ff2d75') },
        uColB: { value: new THREE.Color('#7a6cff') },
        uColC: { value: new THREE.Color('#00e5ff') },
        uIntensity: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform float uTime, uBass, uMid, uTreble, uBeat, uIntensity;
        uniform vec3 uColA, uColB, uColC;

        float hash(float n){ return fract(sin(n) * 43758.5453123); }

        void main() {
          vec2 uv = vUv;
          // LED pixel grid
          vec2 px = floor(uv * vec2(120.0, 46.0));
          vec2 puv = (px + 0.5) / vec2(120.0, 46.0);

          // three vertical bands react to bass / mid / treble
          float band = floor(puv.x * 3.0);
          float lvl = band < 0.5 ? uBass : (band < 1.5 ? uMid : uTreble);
          vec3 col = band < 0.5 ? uColA : (band < 1.5 ? uColB : uColC);

          // equaliser columns
          float colId = floor(puv.x * 36.0);
          float n = hash(colId * 12.9898 + floor(uTime * 6.0) * 0.37);
          float eq = 0.18 + 0.55 * n * (0.55 + lvl * 1.4) + uBeat * 0.18;
          float colFrac = fract(puv.x * 36.0);
          float on = step(puv.y, eq) * step(0.1, colFrac) * step(colFrac, 0.9);

          // horizontal scan sweep
          float sweep = smoothstep(0.35, 0.5, sin(uv.y * 9.0 - uTime * 1.8) * 0.5 + 0.5) * 0.25;
          float grid = 0.86 + 0.14 * sin(px.x * 3.1415) * sin(px.y * 3.1415);

          vec3 colOut = col * (on * (0.55 + lvl * 1.2) + sweep * 0.5 + 0.03) * grid;
          colOut += uColB * uBeat * 0.06 * (1.0 - uv.y);

          // edge fade so the screen melts into the dark
          float edge = smoothstep(0.0, 0.14, uv.x) * smoothstep(1.0, 0.86, uv.x) * smoothstep(0.0, 0.18, uv.y) * smoothstep(1.0, 0.82, uv.y);
          gl_FragColor = vec4(colOut * edge * uIntensity, 1.0);
        }
      `,
      depthWrite: false,
    });
    this.led = new THREE.Mesh(ledGeo, this.ledMat);
    this.led.position.set(0, 4.1, -8.5);
    this.group.add(this.led);
    this._disposables.push(ledGeo, this.ledMat);

    // truss bar above the stage
    const trussMat = new THREE.MeshStandardMaterial({ color: '#1a1c22', roughness: 0.55, metalness: 0.75 });
    this.trussMat = trussMat;
    const beamGeo = new THREE.BoxGeometry(18, 0.22, 0.22);
    const beam = new THREE.Mesh(beamGeo, trussMat);
    beam.position.set(0, 7.6, -2.4);
    this.group.add(beam);
    this._disposables.push(beamGeo, trussMat);

    const beam2 = new THREE.Mesh(beamGeo, trussMat);
    beam2.position.set(0, 7.6, 4.6);
    this.group.add(beam2);

    // cross members
    const strutGeo = new THREE.BoxGeometry(0.12, 0.12, 7.2);
    for (const x of [-8.8, -4.4, 0, 4.4, 8.8]) {
      const s = new THREE.Mesh(strutGeo, trussMat);
      s.position.set(x, 7.6, 1.1);
      this.group.add(s);
    }
    this._disposables.push(strutGeo);

    // vertical truss towers
    const towerGeo = new THREE.BoxGeometry(0.28, 7.6, 0.28);
    for (const x of [-8.8, 8.8]) {
      for (const z of [-2.4, 4.6]) {
        const t = new THREE.Mesh(towerGeo, trussMat);
        t.position.set(x, 3.8, z);
        this.group.add(t);
      }
    }
    this._disposables.push(towerGeo);

    // light rig: moving-head style lamps with volumetric cones
    this.lamps = [];
    const lampGeo = new THREE.CylinderGeometry(0.16, 0.22, 0.34, 12);
    const lensGeo = new THREE.CircleGeometry(0.17, 14);
    lampGeo.rotateX(Math.PI / 2);
    lensGeo.rotateX(Math.PI / 2);
    this._disposables.push(lampGeo, lensGeo);

    const lampPositions = [
      [-7.4, 7.2, -2.4], [-3.9, 7.2, -2.4], [0, 7.2, -2.4], [3.9, 7.2, -2.4], [7.4, 7.2, -2.4],
      [-6.6, 7.2, 4.6], [-2.2, 7.2, 4.6], [2.2, 7.2, 4.6], [6.6, 7.2, 4.6],
    ];
    for (const [x, y, z] of lampPositions) {
      const lamp = new THREE.Group();
      lamp.position.set(x, y, z);
      const body = new THREE.Mesh(lampGeo, trussMat);
      lamp.add(body);
      const lensMat = new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const lens = new THREE.Mesh(lensGeo, lensMat);
      lens.position.z = 0.2;
      lamp.add(lens);

      // cone of light
      const coneGeo = new THREE.ConeGeometry(1.7, 9.5, 18, 1, true);
      coneGeo.translate(0, -4.75, 0);
      coneGeo.rotateX(Math.PI); // apex up at lamp, opening down
      const coneMat = new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.055,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.z = 0.15;
      lamp.add(cone);
      this._disposables.push(coneGeo, coneMat, lensMat);

      this.group.add(lamp);
      this.lamps.push({
        group: lamp, lensMat, coneMat, cone,
        baseX: x, baseZ: z,
        phase: (x * 0.37 + z * 0.11),
        idx: this.lamps.length,
      });
    }

    // haze planes (soft additive billboards) for volumetric depth
    this.haze = [];
    const hazeGeo = new THREE.PlaneGeometry(30, 12, 1, 1);
    this._disposables.push(hazeGeo);
    for (let i = 0; i < 3; i++) {
      const hazeMat = new THREE.MeshBasicMaterial({
        color: '#6a5cff',
        transparent: true,
        opacity: 0.025,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const h = new THREE.Mesh(hazeGeo, hazeMat);
      h.position.set(0, 3.2, -6.6 + i * 2.4);
      this.group.add(h);
      this.haze.push({ mesh: h, mat: hazeMat, baseOpacity: 0.022 + i * 0.005 });
      this._disposables.push(hazeMat);
    }

    // ---- audience side (what the DJ-POV sees): crowd silhouettes + backdrop ----
    this._buildAudience();
    this._buildDJbooth();

    // particles: floating dust/confetti motes, spawned around the stage
    this._buildParticles();
  }

  // Crowd silhouettes with phone lights + a soft gradient backdrop at +Z.
  _buildAudience() {
    const accent = this.vibeDef?.accent || '#ff2d75';
    // backdrop gradient plane facing the stage (-Z)
    const cv = document.createElement('canvas');
    cv.width = 4; cv.height = 256;
    const ctx = cv.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#05040c');
    g.addColorStop(0.55, '#0d0a1c');
    g.addColorStop(1, '#241238');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 256);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const backdropMat = new THREE.MeshBasicMaterial({ map: tex, fog: false, depthWrite: false });
    const backdropGeo = new THREE.PlaneGeometry(46, 16);
    const backdrop = new THREE.Mesh(backdropGeo, backdropMat);
    backdrop.position.set(0, 5.2, 13.5);
    backdrop.rotation.y = Math.PI;
    this.group.add(backdrop);
    this.backdropMat = backdropMat;
    this._disposables.push(backdropGeo, backdropMat, tex);

    // crowd: dark silhouettes in three depth rows — instanced (3 draw calls total)
    const bodyGeo = new THREE.CylinderGeometry(0.17, 0.24, 1.05, 7);
    const headGeo = new THREE.SphereGeometry(0.125, 8, 8);
    const crowdMat = new THREE.MeshStandardMaterial({ color: '#0b0b13', roughness: 1, metalness: 0 });
    const phoneMat = new THREE.MeshBasicMaterial({ color: '#cfe9ff', toneMapped: false });
    const phoneGeo = new THREE.SphereGeometry(0.035, 6, 6);
    this._disposables.push(bodyGeo, headGeo, crowdMat, phoneMat, phoneGeo);

    // deterministic pseudo-random so the crowd doesn't reshuffle on rebuild
    let seed = 1337;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const bodies = [];
    const heads = [];
    const phones = [];
    for (let row = 0; row < 3; row++) {
      const z = 7.4 + row * 1.5;
      const count = 15 - row * 2;
      for (let i = 0; i < count; i++) {
        const x = (i - (count - 1) / 2) * 1.2 + (rnd() - 0.5) * 0.5;
        const h = 0.9 + rnd() * 0.35;
        const bz = z + (rnd() - 0.5) * 0.4;
        bodies.push({ x, y: h * 0.52, z: bz, sy: h });
        heads.push({ x, y: h * 1.06 + 0.16, z: bz });
        if (rnd() < 0.3) {
          phones.push({ x: x + (rnd() - 0.5) * 0.3, y: h + 0.55 + rnd() * 0.25, z: bz - 0.15 });
        }
      }
    }

    const crowd = new THREE.Group();
    const dummy = new THREE.Object3D();
    const mkInstanced = (geo, mat, items, scaleFn) => {
      const im = new THREE.InstancedMesh(geo, mat, items.length);
      items.forEach((it, i) => {
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, 0, 0);
        if (scaleFn) scaleFn(dummy, it);
        else dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      im.frustumCulled = false;
      crowd.add(im);
      return im;
    };
    mkInstanced(bodyGeo, crowdMat, bodies, (d, it) => d.scale.set(1, it.sy, 1));
    mkInstanced(headGeo, crowdMat, heads);
    mkInstanced(phoneGeo, phoneMat, phones);

    this.crowd = crowd;
    this.group.add(crowd);
  }

  // Simple DJ booth at -Z so the DJ-POV camera looks over real decks.
  _buildDJbooth() {
    const booth = new THREE.Group();
    booth.position.set(0, 0, -3.55);
    const darkMat = new THREE.MeshStandardMaterial({ color: '#12131a', roughness: 0.45, metalness: 0.6 });
    const topMat = new THREE.MeshStandardMaterial({ color: '#1b1d27', roughness: 0.35, metalness: 0.7 });
    const bodyGeo = new THREE.BoxGeometry(3.6, 1.0, 0.75);
    const body = new THREE.Mesh(bodyGeo, darkMat);
    body.position.y = 0.5;
    booth.add(body);
    const topGeo = new THREE.BoxGeometry(3.7, 0.06, 0.85);
    const top = new THREE.Mesh(topGeo, topMat);
    top.position.y = 1.03;
    booth.add(top);
    this._disposables.push(bodyGeo, topGeo, darkMat, topMat);

    // two decks: platter + emissive ring
    const deckGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.045, 24);
    const ringGeo = new THREE.TorusGeometry(0.3, 0.022, 8, 28);
    const deckMat = new THREE.MeshStandardMaterial({ color: '#0c0d12', roughness: 0.3, metalness: 0.8 });
    this._disposables.push(deckGeo, ringGeo, deckMat);
    this.deckRings = [];
    for (const dx of [-0.95, 0.95]) {
      const deck = new THREE.Mesh(deckGeo, deckMat);
      deck.position.set(dx, 1.08, -0.02);
      booth.add(deck);
      const ringMat = new THREE.MeshBasicMaterial({ color: '#ff2d75', toneMapped: false });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(dx, 1.1, -0.02);
      booth.add(ring);
      this.deckRings.push(ringMat);
      this._disposables.push(ringMat);
    }
    // mixer block with small pads
    const mixGeo = new THREE.BoxGeometry(0.62, 0.07, 0.42);
    const mixer = new THREE.Mesh(mixGeo, topMat);
    mixer.position.set(0, 1.09, -0.05);
    booth.add(mixer);
    const padGeo = new THREE.BoxGeometry(0.07, 0.02, 0.05);
    const padMat = new THREE.MeshBasicMaterial({ color: '#00e5ff', toneMapped: false });
    for (let i = 0; i < 6; i++) {
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.set(-0.2 + (i % 2) * 0.4, 1.14, -0.16 + Math.floor(i / 2) * 0.1);
      booth.add(pad);
    }
    this._disposables.push(mixGeo, padGeo, padMat);

    this.booth = booth;
    this.group.add(booth);
  }

  _buildParticles() {
    const COUNT = 550;
    const pos = new Float32Array(COUNT * 3);
    const seedData = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 22;
      pos[i * 3 + 1] = Math.random() * 8.5 + 0.2;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 14 - 1.0;
      seedData[i * 3] = Math.random() * Math.PI * 2;
      seedData[i * 3 + 1] = 0.25 + Math.random() * 0.6;
      seedData[i * 3 + 2] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seedData, 3));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBass: { value: 0 },
        uBeat: { value: 0 },
        uColor: { value: new THREE.Color('#ffd9ec') },
        uColor2: { value: new THREE.Color('#8fd8ff') },
        uSize: { value: 22.0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uTime, uBass, uBeat, uSize, uPixelRatio;
        varying float vRand;
        void main() {
          vRand = aSeed.z;
          vec3 p = position;
          // slow drift + twinkle
          p.x += sin(uTime * 0.28 + aSeed.x) * 0.6;
          p.y += sin(uTime * 0.42 + aSeed.x * 1.7) * 0.35 + uBass * 0.35 * aSeed.y;
          p.z += cos(uTime * 0.24 + aSeed.x * 2.3) * 0.5;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float size = uSize * (0.35 + aSeed.y) * (1.0 + uBeat * 0.5) / max(0.6, -mv.z);
          gl_PointSize = clamp(size * uPixelRatio * 2.0, 1.0, 44.0 * uPixelRatio);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uColor, uColor2;
        uniform float uBeat;
        varying float vRand;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          if (d > 0.5) discard;
          float a = smoothstep(0.5, 0.05, d);
          vec3 col = mix(uColor, uColor2, vRand);
          gl_FragColor = vec4(col * (0.5 + uBeat * 0.8), a * (0.22 + uBeat * 0.3));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.particles = new THREE.Points(geo, mat);
    this.particles.frustumCulled = false;
    this.group.add(this.particles);
    this.particleMat = mat;
    this._disposables.push(geo, mat);
  }

  // -------------------------------------------------------------------------
  // Vibe / palette
  // -------------------------------------------------------------------------
  _applyVibe(name) {
    const v = VIBES[name] || VIBES.neon;
    this.vibeDef = v;
    const scene = this.scene;
    if (!scene.fog) {
      scene.fog = new THREE.FogExp2(v.fog, 0.012);
    } else {
      scene.fog.color.set(v.fog);
    }
    scene.background = new THREE.Color(v.fog);
    if (this.floorMat) this.floorMat.color.set(v.floor);

    const set = this.ledMat.uniforms;
    set.uColA.value.set(v.led[0]);
    set.uColB.value.set(v.led[1]);
    set.uColC.value.set(v.led[2]);
    this._ledBaseIntensity = v.ledIntensity ?? 1;

    if (this.ringMat) this.ringMat.color.set(v.accent);
    if (this.ringMat2) this.ringMat2.color.set(v.led[2]);

    for (const l of this.lamps) {
      l.lensMat.color.set(v.lamp);
      l.coneMat.color.set(v.rim);
    }
    if (this.deckRings) for (const m of this.deckRings) m.color.set(v.lamp);
    for (const h of this.haze) h.mat.color.set(v.rim);

    if (this.particleMat) {
      this.particleMat.uniforms.uColor.value.set(v.led[0]);
      this.particleMat.uniforms.uColor2.value.set(v.led[2]);
    }

    // lights
    if (this.keyLight) this.keyLight.color.set(v.key);
    if (this.fillLight) this.fillLight.color.set(v.fill);
    if (this.rimLight) this.rimLight.color.set(v.rim);
    if (this.rimLight2) this.rimLight2.color.set(v.rim);

    // speaker stack palettes: stacks take the accent colour; the shared glow
    // material (rings + LED strips) is tinted with the vibe's lamp colour.
    for (const s of this.stacks) s.setPalette(v.accent);
    if (this.library?.glowMaterial) {
      this.library.glowMaterial.emissive.set(v.lamp);
      this.library.glowMaterial.emissiveIntensity = v.glowBoost ?? 1.5;
    }
  }

  _buildLights() {
    if (this.keyLight) return;
    const hemi = new THREE.HemisphereLight('#4a4a8a', '#0a0a10', 0.62);
    this.scene.add(hemi);
    this._disposables.push(hemi);

    this.keyLight = new THREE.SpotLight('#7a6cff', 90, 45, Math.PI / 5, 0.55, 1.8);
    this.keyLight.position.set(0, 9.5, 5.5);
    this.keyLight.target.position.set(0, 1.0, 0.4);
    this.scene.add(this.keyLight, this.keyLight.target);

    this.fillLight = new THREE.PointLight('#ff2d75', 10, 30, 2);
    this.fillLight.position.set(-5.0, 5.4, -1.4);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.PointLight('#00e5ff', 9, 30, 2);
    this.rimLight.position.set(5.0, 5.4, -1.2);
    this.scene.add(this.rimLight);

    this.rimLight2 = new THREE.PointLight('#7a6cff', 7, 26, 2);
    this.rimLight2.position.set(0, 3.2, -3.6);
    this.scene.add(this.rimLight2);

    // Front wash for the speaker stacks: a neutral directional key from the
    // audience side so the rasta / gold colour blocking reads at any distance
    // (directional = no falloff, cheap, works on integrated GPUs).
    this.stackWashes = [];
    const frontKey = new THREE.DirectionalLight('#fff3e2', 0.95);
    frontKey.position.set(2.5, 6.0, 9.0);
    frontKey.target.position.set(0, 1.2, -1.6);
    this.scene.add(frontKey, frontKey.target);
    this.stackWashes.push(frontKey);
    this._disposables.push(frontKey, frontKey.target);

    const sideFill = new THREE.DirectionalLight('#8fd0ff', 0.35);
    sideFill.position.set(-8.0, 3.0, 2.0);
    sideFill.target.position.set(0, 1.0, -2.0);
    this.scene.add(sideFill, sideFill.target);
    this.stackWashes.push(sideFill);
    this._disposables.push(sideFill, sideFill.target);
  }

  // -------------------------------------------------------------------------
  // Layout: speaker stacks
  // -------------------------------------------------------------------------
  _buildLayout(name) {
    for (const s of this.stacks) {
      this.group.remove(s.group);
      s.dispose();
    }
    this.stacks = [];
    if (!this.library.loaded) {
      // library not loaded yet: the load promise calls _buildLayout again
      return;
    }
    const layout = LAYOUTS[name] || LAYOUTS.classic;
    const palette = this.vibeDef?.accent || '#ff2d75';
    const lowEnd = store.get('lowEnd');
    const custom = store.get('customTower');
    const token = (this._layoutToken = (this._layoutToken || 0) + 1);
    for (const [x, z, side, stackId, scale = 1, schemes = null] of layout) {
      if (lowEnd && this.stacks.length >= 2) break;
      const stack = new SpeakerStack({
        bus: this.bus,
        library: this.library,
        // custom tower (user composed) replaces the preset on every stack;
        // low-end mode keeps the 2-stack budget but honours the custom tower too
        stackId: custom && custom.length ? custom : (lowEnd ? 'soundsystem' : stackId),
        palette,
        side,
        schemes: lowEnd ? null : schemes,
      });
      stack.group.position.set(x, 0, z);
      stack.group.rotation.y = -x * 0.035;
      stack.group.scale.setScalar(scale);
      this.group.add(stack.group);
      this.stacks.push(stack);
    }
    // stale async stacks (layout switched while loading) remove themselves
    const my = this.stacks;
    Promise.all(my.map((st) => st._buildPromise)).then(() => {
      if (this._layoutToken !== token) return;
      for (const st of my) {
        if (!this.stacks.includes(st)) {
          this.group.remove(st.group);
          st.dispose();
        }
      }
    });
    this._applyVibe(this.vibe);
  }

  // Rebuild the current speaker layout (used when low-end mode changes the stack budget)
  refreshLayout() {
    this._buildLayout(store.get('speakerLayout') || 'classic');
  }

  // -------------------------------------------------------------------------
  // Dancers
  // -------------------------------------------------------------------------
  _syncDancerCount(n) {
    const want = Math.max(0, Math.min(3, Math.round(n)));
    while (this.dancers.length > want) {
      const d = this.dancers.pop();
      this.group.remove(d.group);
      d.dispose();
    }
    while (this.dancers.length < want) {
      const slot = DANCER_SLOTS[this.dancers.length];
      const idx = this.dancers.length;
      const outfit =
        idx === 0
          ? store.get('outfitColor')
          : idx === 1
          ? shiftHue(store.get('outfitColor'), 0.13)
          : shiftHue(store.get('outfitColor'), -0.11);
      const skin = shiftSkin(store.get('skinColor'), idx);
      const d = new Dancer({ outfit, skin, seed: slot.seed });
      d.baseX = slot.x;
      d.baseZ = slot.z;
      d.group.position.set(slot.x, 0, slot.z);
      d.rootYaw = slot.yaw;
      d.group.rotation.y = slot.yaw;
      this.group.add(d.group);
      this.dancers.push(d);
    }
    this._applyStyle(store.get('danceStyle'));
  }

  _applyDancerOptions() {
    const style = store.get('danceStyle');
    this._applyStyle(style);
    const outfit = store.get('outfitColor');
    this.dancers.forEach((d, i) => {
      if (i === 0) d.setOutfit(outfit);
      d.setSkin(shiftSkin(store.get('skinColor'), i));
    });
  }

  _applyStyle(style) {
    const styles = ['wine', 'bogle', 'williebounce', 'wackydip', 'skank'];
    const shift = this._autoStyleShift || 0;
    this.dancers.forEach((d, i) => {
      if (style === 'auto') {
        d.setStyle(styles[(shift + i) % styles.length]);
      } else {
        d.setStyle(style);
      }
    });
  }

  // -------------------------------------------------------------------------
  // Low-end mode: simplify materials + hide extras
  // -------------------------------------------------------------------------
  _applyLowEnd(on) {
    if (on) {
      for (const l of this.lamps) l.cone.visible = false;
      for (const h of this.haze) h.mesh.visible = false;
      if (this.particles) this.particles.visible = false;
      if (this.ledMat) this.ledMat.uniforms.uIntensity.value = 1.4;
      for (const w of this.stackWashes || []) w.intensity = w.isDirectionalLight ? 0.9 : 7;
    } else {
      for (const l of this.lamps) l.cone.visible = true;
      for (const h of this.haze) h.mesh.visible = true;
      if (this.particles) this.particles.visible = store.get('particles');
      if (this.ledMat) this.ledMat.uniforms.uIntensity.value = this._ledBaseIntensity ?? 1;
      for (const w of this.stackWashes || []) w.intensity = w.isDirectionalLight ? (w === this.stackWashes[0] ? 0.95 : 0.35) : 9;
    }
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------
  onBeat(e) {
    this._beatPulse = Math.max(this._beatPulse, 0.5 + (e.strength || 0.5) * 0.5);
    for (const d of this.dancers) d.onBeat(e);
  }

  onDownbeat() {
    this._beatPulse = 1.15;
    for (const d of this.dancers) d.onDownbeat();
    this._autoStyleShift = (this._autoStyleShift || 0) + 1;
    if (store.get('danceStyle') === 'auto') this._applyStyle('auto');
  }

  onDrop() {
    this._floorKick = 1;
    this._beatPulse = 1.4;
  }

  // -------------------------------------------------------------------------
  // Per-frame update
  // -------------------------------------------------------------------------
  update(dt, bands, beatPhase, playing) {
    this._t += dt;
    const bass = playing ? bands.bass : 0;
    const mid = playing ? bands.mid : 0;
    const treble = playing ? bands.treble : 0;

    // averages with a little lag for smooth light choreography
    const k = 1 - Math.exp(-dt * 6);
    this._bassAvg += (bass - this._bassAvg) * k;
    this._midAvg += (mid - this._midAvg) * k;
    this._trebleAvg += (treble - this._trebleAvg) * k;

    this._beatPulse = Math.max(0, this._beatPulse - dt * 2.2);
    this._floorKick = Math.max(0, this._floorKick - dt * 1.6);

    const beat = this._beatPulse;
    const v = this.vibeDef || VIBES.neon;

    // --- LED wall ---
    const lu = this.ledMat.uniforms;
    lu.uTime.value = this._t;
    lu.uBass.value = this._bassAvg;
    lu.uMid.value = this._midAvg;
    lu.uTreble.value = this._trebleAvg;
    lu.uBeat.value = beat;
    if (!store.get('lowEnd')) {
      lu.uIntensity.value = (this._ledBaseIntensity ?? 1) * (0.85 + this._bassAvg * 0.3);
    }

    // --- floor rings ---
    const rs = 1 + this._bassAvg * 0.09 + beat * 0.07 + this._floorKick * 0.22;
    this.floorRing.scale.setScalar(rs);
    this.ringMat.opacity = 0.24 + this._bassAvg * 0.4 + beat * 0.35;
    this.floorRing2.scale.setScalar(1 + this._midAvg * 0.1 + beat * 0.06 + this._floorKick * 0.14);
    this.ringMat2.opacity = 0.2 + this._midAvg * 0.36 + beat * 0.28;

    // --- lamps: sweep + react ---
    const lampEnergy = Math.max(this._bassAvg, this._midAvg, beat * 0.8);
    this.lamps.forEach((l, i) => {
      const t = this._t;
      // aim the cone with a sweeping pattern
      const angle = Math.sin(t * 0.6 + l.phase) * 0.55;
      const tilt = 0.35 + Math.sin(t * 0.45 + l.phase * 1.7) * 0.28 + beat * 0.12;
      const isFrontRow = l.baseZ > 0;
      l.group.rotation.set(isFrontRow ? -tilt : tilt * 0.9, 0, 0);
      l.group.rotation.y = angle * (isFrontRow ? 1 : -0.7);
      l.group.rotation.z = Math.sin(t * 0.3 + i) * 0.12;

      // colour-cycled lens, pulsing with the beat
      const c = new THREE.Color().setHSL((i / this.lamps.length + t * 0.03) % 1, 0.85, 0.55);
      // keep hue inside the vibe by blending toward the vibe lamp colour
      c.lerp(new THREE.Color(v.lamp), 0.55);
      l.lensMat.color.copy(c);
      l.lensMat.opacity = 0.55 + lampEnergy * 0.45;
      l.coneMat.color.copy(c);
      l.coneMat.opacity = 0.02 + lampEnergy * 0.06 + beat * 0.025;
    });

    // --- haze breathing ---
    for (let i = 0; i < this.haze.length; i++) {
      const h = this.haze[i];
      h.mat.opacity = h.baseOpacity * (0.6 + this._bassAvg * 1.2 + beat * 0.8);
      h.mesh.position.x = Math.sin(this._t * 0.08 + i * 2) * 1.2;
    }

    // --- deck rings: alternate pulsing with the beat ---
    if (this.deckRings) {
      for (let i = 0; i < this.deckRings.length; i++) {
        const active = (Math.floor(this._t * 2) % 2 === 0) === (i === 0);
        const s = active ? 0.6 + beat * 1.2 + this._bassAvg * 0.4 : 0.16;
        this.deckRings[i].color.set(v.lamp).multiplyScalar(s);
      }
    }

    // --- particles ---
    if (this.particles && this.particles.visible) {
      const pu = this.particleMat.uniforms;
      pu.uTime.value = this._t;
      pu.uBass.value = this._bassAvg;
      pu.uBeat.value = beat;
    }

    // --- lights ---
    if (this.keyLight) {
      this.keyLight.intensity = 55 + this._bassAvg * 70 + beat * 60;
      this.keyLight.position.x = Math.sin(this._t * 0.21) * 2.4;
    }
    if (this.fillLight) {
      this.fillLight.intensity = 8 + this._midAvg * 14 + beat * 12;
      this.fillLight.position.y = 5.4 + Math.sin(this._t * 0.7) * 0.4;
      this.fillLight.color.set(v.fill).lerp(new THREE.Color(v.accent), 0.3);
    }
    if (this.rimLight) {
      this.rimLight.intensity = 7 + this._trebleAvg * 18 + beat * 12;
    }
    if (this.rimLight2) {
      this.rimLight2.intensity = 5 + this._bassAvg * 14 + beat * 10;
    }

    // --- speakers ---
    for (const s of this.stacks) {
      if (s.ready) s.update(bass, mid, treble, dt, playing);
    }
    if (this.library?.glowMaterial) {
      // emissive pulse of all rings / LED strips with bass + beat
      const gm = this.library.glowMaterial;
      gm.emissiveIntensity = (this.vibeDef?.glowBoost ?? 1.5) * (0.55 + this._bassAvg * 0.9 + beat * 1.1);
    }

    // --- dancers ---
    const energy = Math.max(0.35, Math.min(2.2, (store.get('danceEnergy') ?? 1) * (0.55 + bass * 0.75 + beat * 0.35)));
    for (let i = 0; i < this.dancers.length; i++) {
      const d = this.dancers[i];
      // each dancer gets a slightly offset beat phase so they don't move in lockstep
      const ph = (beatPhase + i * 0.17) % 1;
      d.update(dt, { bass, beatPhase: ph, energy, playing });
    }
  }

  dispose() {
    for (const u of this._unsubs) u?.();
    for (const s of this.stacks) s.dispose();
    for (const d of this.dancers) d.dispose();
    for (const g of this._disposables) g?.dispose?.();
    this.scene.remove(this.group);
  }
}

// small colour helpers ------------------------------------------------------
function shiftHue(hex, amt) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL((hsl.h + amt + 1) % 1, Math.min(1, hsl.s + 0.05), Math.min(0.9, hsl.l + 0.02));
  return '#' + c.getHexString();
}

function shiftSkin(hex, idx) {
  if (idx === 0) return hex;
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.max(0.1, hsl.s - idx * 0.04), Math.max(0.15, Math.min(0.85, hsl.l - idx * 0.1)));
  return '#' + c.getHexString();
}
