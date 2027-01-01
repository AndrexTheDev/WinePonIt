import * as THREE from 'three';
import { store } from '../state.js';
import { SpeakerStack } from './SpeakerStack.js';
import { CabinetLibrary } from './CabinetLibrary.js';
import { DancerGLB as Dancer } from './DancerGLB.js';
import { LightRig, LIGHT_PRESET_DEFS } from './LightRig.js';

// ---------------------------------------------------------------------------
// Stage — the whole 3D world: floor, LED wall, truss, light rig, haze,
// particles, speaker stacks and dancers. Owns everything except camera+post.
// ---------------------------------------------------------------------------

// Each layout = 4 stack positions: [x, z, side, stackPreset, scale, schemes]
// schemes: per-level cabinet skin (bottom→top), null = default look.
// Each layout = stack positions: [x, z, side, stackPreset, scale]
// Stack presets (manifest v2): soundsystem, dub, festival, rasta, bank, club,
// scoop, yard (ref A), symmetric (ref C twin-sub wall), wall (ref B).
// Stacks flank the stage centre and sit slightly forward (+z) so they read
// clearly in the film shot.  There is no virtual DJ: the real DJ stands in
// front of the projection (projector mode keeps the centre column empty).
const LAYOUTS = {
  classic: [
    [-3.35, -2.35, -1, 'soundsystem', 0.92],
    [3.35, -2.35, 1, 'soundsystem', 0.92],
    [-6.35, -3.1, -1, 'dub', 1.18],
    [6.35, -3.1, 1, 'dub', 1.18],
  ],
  arena: [
    [-3.2, -2.35, -1, 'yard', 0.95],
    [3.2, -2.35, 1, 'yard', 0.95],
    [-6.4, -3.1, -1, 'festival', 1.05],
    [6.4, -3.1, 1, 'festival', 1.05],
  ],
  symmetric: [
    [-3.3, -2.2, -1, 'symmetric', 0.95],
    [3.3, -2.2, 1, 'symmetric', 0.95],
  ],
  minimal: [
    [-4.0, -2.2, -1, 'bank', 1.0],
    [4.0, -2.2, 1, 'bank', 1.0],
  ],
  wall: [
    [-3.4, -2.3, -1, 'wall', 0.95],
    [3.4, -2.3, 1, 'wall', 0.95],
    [-6.6, -3.2, -1, 'scoop', 1.15],
    [6.6, -3.2, 1, 'scoop', 1.15],
  ],
  // Pro towers: horn-loaded stacks flanking the stage (pro_stack = 21" subs +
  // Hyperfold + horn mid + 3-way horn top), air_stack = conical-horn stacks.
  pro: [
    [-3.3, -2.3, -1, 'pro_stack', 0.86],
    [3.3, -2.3, 1, 'pro_stack', 0.86],
    [-6.5, -3.1, -1, 'air_stack', 0.96],
    [6.5, -3.1, 1, 'air_stack', 0.96],
  ],
  // Projector / DJ-backdrop layout (16:9): the centre column (|x| < 1.6) stays
  // dark and empty for the real DJ; towers stand left + right, big outer
  // towers frame the side LED screens.
  backdrop: [
    [-3.8, -2.0, -1, 'pro_stack', 0.82],
    [3.8, -2.0, 1, 'pro_stack', 0.82],
    [-8.1, -3.2, -1, 'air_stack', 0.98],
    [8.1, -3.2, 1, 'air_stack', 0.98],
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
  { x: 0.0, z: 1.75, yaw: 0.12, seed: 3 },
];

// Projector mode: the real DJ stands centre-front — the two main dancers stand
// right NEXT to him (left / right of the dark centre column), the two extra
// slots for 3–4 dancers fill out the sides.
const DANCER_SLOTS_BACKDROP = [
  { x: -1.25, z: -1.3, yaw: 0.22, seed: 0 },
  { x: 1.25, z: -1.3, yaw: -0.22, seed: 1 },
  { x: -2.3, z: -0.9, yaw: 0.3, seed: 2 },
  { x: 2.3, z: -0.9, yaw: -0.3, seed: 3 },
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
    this.projectorMode = !!store.get('projectorMode');
    this._dancerSlots = DANCER_SLOTS;

    this.library = new CabinetLibrary();
    this.libraryReady = this.library.load().then(() => {
      this._buildLayout(this._layoutName());
      return true;
    }).catch((err) => {
      console.warn('[Stage] cabinet library failed to load:', err?.message || err);
      this.libraryError = err;
      return false;
    });

    this._buildEnvironment();
    this._buildLights();
    // club light rig (moving heads, lasers, strobes) on top of the truss
    this.lightRig = new LightRig(this.group, bus, null);

    this.vibe = store.get('vibe');
    this._applyVibe(this.vibe);

    this._syncDancerCount(store.get('dancerCount') || 1);
    this._applyDancerOptions();
    this._applyProjector(this.projectorMode);

    this._unsubs.push(
      store.subscribe('vibe', (v) => this._applyVibe(v)),
      store.subscribe('speakerLayout', () => this._buildLayout(this._layoutName())),
      store.subscribe('projectorMode', (v) => this._applyProjector(v)),
      store.subscribe('cabFinish', () => this._buildLayout(this._layoutName())),
      store.subscribe('danceStyle', (s) => this._applyStyle(s)),
      store.subscribe('dancerCount', (n) => this._syncDancerCount(n)),
      store.subscribe('outfitColor', (c) => {
        for (const d of this.dancers) d.setOutfit(c !== null ? c : store.get('outfitColor'));
      }),
      store.subscribe('skinColor', (c) => {
        for (const d of this.dancers) d.setSkin(c);
      }),
      store.subscribe('particles', (on) => {
        if (this.particles) this.particles.visible = on;
      }),
      store.subscribe('lowEnd', (on) => this._applyLowEnd(on)),
      store.subscribe('customTower', () => this._buildLayout(this._layoutName()))
    );
  }

  // -------------------------------------------------------------------------
  // Static environment: floor, back wall, LED screen, truss + lamps, haze planes
  // -------------------------------------------------------------------------
  _buildEnvironment() {
    // floor: satin dark concrete — the low roughness + IBL give the light beams
    // real reflections, an onBeforeCompile patch adds fine tile detail, subtle
    // roughness variation and a specular glint from the LED wall.
    const floorGeo = new THREE.PlaneGeometry(60, 60, 1, 1);
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#0a0a12',
      roughness: 0.46,
      metalness: 0.24,
      envMapIntensity: 0.45,
    });
    this._floorUniforms = { uLedPos: { value: new THREE.Vector3(0, 4.1, -8.5) }, uLedCol: { value: new THREE.Color('#ff2d75') }, uGlint: { value: 1 }, uRefl: { value: 0.17 }, uReflTex: { value: null }, uRes: { value: new THREE.Vector2(1, 1) } };
    const fu = this._floorUniforms;
    floorMat.onBeforeCompile = (shader) => {
      shader.uniforms.uLedPos = fu.uLedPos;
      shader.uniforms.uLedCol = fu.uLedCol;
      shader.uniforms.uGlint = fu.uGlint;
      shader.uniforms.uRefl = fu.uRefl;
      shader.uniforms.uReflTex = fu.uReflTex;
      shader.uniforms.uRes = fu.uRes;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldPos;
          uniform vec3 uLedPos;
          uniform vec3 uLedCol;
          uniform float uGlint;
          uniform float uRefl;
          uniform sampler2D uReflTex;
          uniform vec2 uRes;
          float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float fNoise(vec2 p) {
            vec2 i = floor(p); vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(fHash(i), fHash(i + vec2(1.0, 0.0)), f.x),
                       mix(fHash(i + vec2(0.0, 1.0)), fHash(i + vec2(1.0, 1.0)), f.x), f.y);
          }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          float tTile = step(0.5, fract(vWorldPos.x * 1.6)) * step(0.5, fract(vWorldPos.z * 1.6));
          roughnessFactor *= 0.72 + 0.56 * tTile;
          roughnessFactor = clamp(roughnessFactor + (fNoise(vWorldPos.xz * 1.7) - 0.5) * 0.10, 0.05, 1.0);`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float tGrout = 1.0 - step(0.04, abs(fract(vWorldPos.x * 1.6 + 0.5) - 0.5)) * step(0.04, 1.0);
          float tLineX = smoothstep(0.03, 0.0, abs(fract(vWorldPos.x * 1.6) - 0.5));
          float tLineZ = smoothstep(0.03, 0.0, abs(fract(vWorldPos.z * 1.6) - 0.5));
          diffuseColor.rgb *= 1.0 - 0.35 * max(tLineX, tLineZ);`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          vec3 fV = normalize(cameraPosition - vWorldPos);
          vec3 fL = normalize(uLedPos - vWorldPos);
          float fSpec = pow(max(dot(reflect(-fL, vec3(0.0, 1.0, 0.0)), fV), 0.0), 34.0);
          reflectedLight.directSpecular += uLedCol * fSpec * uGlint * 1.6;
          float fHalo = pow(max(0.0, 1.0 - length((vWorldPos.xz - uLedPos.xz) * vec2(0.032, 0.09)) ), 2.0);
          reflectedLight.directDiffuse += uLedCol * fHalo * 0.05;`)
        .replace('#include <opaque_fragment>', `
        {
          // planar mirror reflection: half-res target rendered by
          // renderFloorReflection() (mirrored camera, oblique clip plane)
          vec2 rUv = gl_FragCoord.xy / uRes;
          vec3 rCol = texture2D(uReflTex, rUv).rgb;
          // clamp HDR sources (LED wall) so the pool doesn't blow out the floor
          rCol = min(rCol, vec3(1.25));
          float rTile = 0.55 + 0.45 * step(0.5, fract(vWorldPos.x * 1.6)) * step(0.5, fract(vWorldPos.z * 1.6));
          float rFres = pow(1.0 - max(dot(normalize(cameraPosition - vWorldPos), vec3(0.0, 1.0, 0.0)), 0.0), 2.0);
          outgoingLight += rCol * rTile * (0.45 + 0.55 * rFres) * uRefl;
        }
        #include <opaque_fragment>`);
    };
    floorMat.customProgramCacheKey = () => 'wp-floor-v2';
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);
    this.floorMat = floorMat;
    this.floorMesh = floor;
    this._disposables.push(floorGeo, floorMat);

    // planar reflection support: half-res half-float target filled by
    // renderFloorReflection() from main.js (mirrored camera + oblique clip)
    this.reflRT = new THREE.WebGLRenderTarget(512, 256, { depthBuffer: true, type: THREE.HalfFloatType });
    this.reflRT.texture.minFilter = THREE.LinearFilter;
    this.reflRT.texture.magFilter = THREE.LinearFilter;
    this.reflCam = new THREE.PerspectiveCamera();
    this._reflPlane = new THREE.Plane();
    this._reflClip = new THREE.Vector4();
    this._reflQ = new THREE.Vector4();
    this._reflNormal = new THREE.Vector3(0, 1, 0);
    this._reflPoint = new THREE.Vector3(0, 0.02, 0);
    this._reflView = new THREE.Vector3();
    this._reflTarget = new THREE.Vector3();
    this._reflLook = new THREE.Vector3();
    fu.uReflTex.value = this.reflRT.texture;
    this._disposables.push(this.reflRT);

    // soft light pool under the dance floor (additive radial glow, beat-reactive)
    const poolCv = document.createElement('canvas');
    poolCv.width = 128; poolCv.height = 128;
    const pctx = poolCv.getContext('2d');
    const pg = pctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    pg.addColorStop(0, 'rgba(255,255,255,0.85)');
    pg.addColorStop(0.45, 'rgba(255,255,255,0.32)');
    pg.addColorStop(1, 'rgba(255,255,255,0)');
    pctx.fillStyle = pg;
    pctx.fillRect(0, 0, 128, 128);
    const poolTex = new THREE.CanvasTexture(poolCv);
    const poolMat = new THREE.MeshBasicMaterial({
      map: poolTex, transparent: true, opacity: 0.16,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      color: '#ff2d75',
    });
    const poolGeo = new THREE.PlaneGeometry(16, 16);
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(0, 0.016, -1.2);
    this.group.add(pool);
    this.lightPool = pool;
    this.lightPoolMat = poolMat;
    this._disposables.push(poolGeo, poolMat, poolTex);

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
    this.floorGrid = grid;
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
        uDrop: { value: 0 },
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
        uniform float uTime, uBass, uMid, uTreble, uBeat, uIntensity, uDrop;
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
          // drop wave: a ring expanding from the centre of the wall
          vec2 dc = (uv - vec2(0.5, 0.5)) * vec2(1.0, 2.4);
          float dr = length(dc);
          float wave = smoothstep(0.12, 0.0, abs(dr - (1.0 - uDrop) * 0.9)) * uDrop;
          colOut += mix(uColB, vec3(1.0), 0.35) * wave * 1.3;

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

    // LED wall frame: dark bezel posts + top/bottom rails give the screen a
    // physical cabinet instead of a floating rectangle (hidden with the wall)
    const bezelMat = new THREE.MeshStandardMaterial({ color: '#0d0e14', roughness: 0.55, metalness: 0.6, envMapIntensity: 0.3 });
    const bezelGeo = new THREE.BoxGeometry(0.18, 9.3, 0.22);
    this.ledFrame = new THREE.Group();
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(bezelGeo, bezelMat);
      post.position.set(sx * 12.1, 4.1, -8.62);
      this.ledFrame.add(post);
    }
    const railGeo = new THREE.BoxGeometry(24.4, 0.2, 0.24);
    for (const yy of [0.0, 8.2]) {
      const rail = new THREE.Mesh(railGeo, bezelMat);
      rail.position.set(0, 4.1 + (yy ? 4.12 : -4.12), -8.62);
      this.ledFrame.add(rail);
    }
    this.group.add(this.ledFrame);
    // stage riser behind the dance floor: a low dark plinth under the LED wall
    const riserGeo = new THREE.BoxGeometry(26, 0.5, 5.2);
    const riserMat = new THREE.MeshStandardMaterial({ color: '#0e0f17', roughness: 0.6, metalness: 0.25 });
    const riser = new THREE.Mesh(riserGeo, riserMat);
    riser.position.set(0, 0.25, -6.3);
    riser.receiveShadow = true;
    this.group.add(riser);
    // glowing LED strip along the riser's front edge (bass-pulsed)
    const riserLedGeo = new THREE.BoxGeometry(25.6, 0.035, 0.04);
    const riserLedMat = new THREE.MeshBasicMaterial({ color: '#7a6cff', toneMapped: false });
    const riserLed = new THREE.Mesh(riserLedGeo, riserLedMat);
    riserLed.position.set(0, 0.44, -3.72);
    this.group.add(riserLed);
    this.riserLedMat = riserLedMat;
    this._disposables.push(bezelMat, bezelGeo, railGeo, riserGeo, riserMat, riserLedGeo, riserLedMat);

    // back-wall ribs: vertical acoustic fins either side of the LED wall
    const ribGeo = new THREE.BoxGeometry(0.12, 15.5, 0.18);
    const ribMat = new THREE.MeshStandardMaterial({ color: '#12131b', roughness: 0.9, metalness: 0.05 });
    const ribXs = [];
    for (let x = -19.2; x <= 19.2; x += 1.6) {
      if (Math.abs(x) < 12.6) continue; // behind the LED wall it's hidden anyway
      ribXs.push(x);
    }
    const ribIM = new THREE.InstancedMesh(ribGeo, ribMat, ribXs.length);
    const rd = new THREE.Object3D();
    ribXs.forEach((x, i) => {
      rd.position.set(x, 8.2, -11.38);
      rd.rotation.set(0, 0, 0);
      rd.updateMatrix();
      ribIM.setMatrixAt(i, rd.matrix);
    });
    ribIM.instanceMatrix.needsUpdate = true;
    ribIM.frustumCulled = false;
    this.group.add(ribIM);
    this._disposables.push(ribGeo, ribMat);

    // ---- lattice truss (real triangular box truss, instanced chords + diagonals) ----
    const trussMat = new THREE.MeshStandardMaterial({
      color: '#24262e', roughness: 0.42, metalness: 0.8, envMapIntensity: 0.55,
    });
    this.trussMat = trussMat;
    this._buildTruss(trussMat);

    // chain hoists: thin chains from the truss beams up into the rigging grid
    // (with small motor blocks on the truss) — sells the "flown" look of the rig
    const chainMat = new THREE.MeshStandardMaterial({ color: '#2b2d36', roughness: 0.45, metalness: 0.9, envMapIntensity: 0.6 });
    const chainGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 5);
    const motorGeo = new THREE.BoxGeometry(0.34, 0.28, 0.34);
    const chainPts = [];
    const motorPts = [];
    for (const z of [-2.4, 4.6]) {
      for (const x of [-8.8, -4.4, 0, 4.4, 8.8]) {
        chainPts.push({ x, z });
        motorPts.push({ x, z });
      }
    }
    const chainIM = new THREE.InstancedMesh(chainGeo, chainMat, chainPts.length);
    const motorIM = new THREE.InstancedMesh(motorGeo, chainMat, motorPts.length);
    const cd = new THREE.Object3D();
    chainPts.forEach((p, i) => {
      const len = 6.4;
      cd.position.set(p.x, 7.82 + len / 2, p.z);
      cd.scale.set(1, len, 1);
      cd.rotation.set(0, 0, 0);
      cd.updateMatrix();
      chainIM.setMatrixAt(i, cd.matrix);
      cd.position.set(p.x, 7.98, p.z);
      cd.scale.set(1, 1, 1);
      cd.updateMatrix();
      motorIM.setMatrixAt(i, cd.matrix);
    });
    chainIM.instanceMatrix.needsUpdate = true;
    motorIM.instanceMatrix.needsUpdate = true;
    chainIM.frustumCulled = false;
    motorIM.frustumCulled = false;
    this.group.add(chainIM, motorIM);
    this._disposables.push(chainGeo, motorGeo, chainMat);

    // truss foot plates: heavy base plates + bolt pads under the four towers
    const footGeo = new THREE.BoxGeometry(0.72, 0.06, 0.72);
    const footMat = new THREE.MeshStandardMaterial({ color: '#181a21', roughness: 0.5, metalness: 0.8, envMapIntensity: 0.4 });
    for (const x of [-8.8, 8.8]) {
      for (const z of [-2.4, 4.6]) {
        const plate = new THREE.Mesh(footGeo, footMat);
        plate.position.set(x, 0.03, z);
        plate.receiveShadow = true;
        this.group.add(plate);
      }
    }
    this._disposables.push(footGeo, footMat);

    // light rig: the moving heads / lasers / strobes now live in LightRig;
    // keep an empty lamps array for the low-end helpers
    this.lamps = [];

    // side LED screens for the projector backdrop (built hidden)
    this._buildSideScreens();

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

    // vertical LED wash strips on the side walls (thin emissive bars, vibe colour)
    const stripMat = new THREE.MeshBasicMaterial({ color: '#7a6cff', toneMapped: false });
    const stripGeo = new THREE.BoxGeometry(0.06, 5.2, 0.10);
    this.wallStrips = [];
    const stripIM = new THREE.InstancedMesh(stripGeo, stripMat, 16);
    const sd = new THREE.Object3D();
    let si = 0;
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 8; i++) {
        sd.position.set(sx * 15.30, 3.2, -8.4 + i * 2.3);
        sd.rotation.set(0, 0, 0);
        sd.updateMatrix();
        stripIM.setMatrixAt(si++, sd.matrix);
      }
    }
    stripIM.instanceMatrix.needsUpdate = true;
    stripIM.frustumCulled = false;
    this.group.add(stripIM);
    this.wallStripMat = stripMat;
    this._disposables.push(stripGeo, stripMat);

    // ---- ceiling + rigging beams (the chains end up here) ----
    const ceilGeo = new THREE.PlaneGeometry(46, 38);
    const ceilMat = new THREE.MeshStandardMaterial({
      color: '#06070c', roughness: 0.96, metalness: 0.05, side: THREE.DoubleSide, envMapIntensity: 0.08,
    });
    const ceil = new THREE.Mesh(ceilGeo, ceilMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, 14.25, 0.5);
    this.group.add(ceil);
    const rbeamGeo = new THREE.BoxGeometry(20, 0.18, 0.18);
    const rbeamMat = new THREE.MeshStandardMaterial({ color: '#191b22', roughness: 0.55, metalness: 0.7, envMapIntensity: 0.25 });
    for (const z of [-2.4, 4.6]) {
      const rb = new THREE.Mesh(rbeamGeo, rbeamMat);
      rb.position.set(0, 14.1, z);
      this.group.add(rb);
    }
    this._disposables.push(ceilGeo, ceilMat, rbeamGeo, rbeamMat);

    // ---- ground contact AO decals + back wall uplights ----
    this._buildGroundAO();
    this._buildMirrorBall();
    this._buildBallSpots();
    this._buildSideColumns();
    this._buildCannons();
    this._buildFollowSpot();

    // ---- audience side: crowd silhouettes + backdrop ----
    this._buildAudience();

    // ground fog layer + particles
    this._buildGroundFog();
    this._buildParticles();
  }

  // Real triangular box truss built from instanced tubes: 4 chords + zig-zag
  // diagonals, for horizontal beams and vertical towers.
  _buildTruss(mat) {
    const chordR = 0.028;
    const diagR = 0.014;
    // unit tube: cylinder along +Y of length 1
    const tubeGeo = new THREE.CylinderGeometry(chordR, chordR, 1, 6, 1, false);
    tubeGeo.translate(0, 0.5, 0);
    const diagGeo = new THREE.CylinderGeometry(diagR, diagR, 1, 5, 1, false);
    diagGeo.translate(0, 0.5, 0);
    this._disposables.push(tubeGeo, diagGeo);

    const chords = []; // {a: Vector3, b: Vector3}
    const diags = [];
    const seg = 0.5; // bay length

    // horizontal beam: a→b along X, 0.42 m square section
    const addBeam = (x0, x1, y, z, sec = 0.42) => {
      const h = sec / 2;
      const corners = [[-h, -h], [h, -h], [h, h], [-h, h]];
      for (const [cy, cz] of corners) {
        chords.push({ a: new THREE.Vector3(x0, y + cy, z + cz), b: new THREE.Vector3(x1, y + cy, z + cz) });
      }
      const n = Math.max(1, Math.round((x1 - x0) / seg));
      for (let i = 0; i < n; i++) {
        const xa = x0 + (x1 - x0) * (i / n);
        const xb = x0 + (x1 - x0) * ((i + 1) / n);
        for (let k = 0; k < 4; k++) {
          const [ay, az] = corners[k];
          const [by, bz] = corners[(k + 1) % 4];
          // zig-zag: alternate diagonal direction per bay
          const flip = (i + k) % 2 === 0;
          const p0 = new THREE.Vector3(flip ? xa : xb, y + ay, z + az);
          const p1 = new THREE.Vector3(flip ? xb : xa, y + by, z + bz);
          diags.push({ a: p0, b: p1 });
        }
        // horizontal ties every bay on all 4 sides
        for (let k = 0; k < 4; k++) {
          const [ay, az] = corners[k];
          const [by, bz] = corners[(k + 1) % 4];
          diags.push({ a: new THREE.Vector3(xa, y + ay, z + az), b: new THREE.Vector3(xa, y + by, z + bz) });
        }
      }
    };
    // vertical tower: along Y from y0 to y1 at x,z, 0.34 m square
    const addTower = (x, y0, y1, z, sec = 0.34) => {
      const h = sec / 2;
      const corners = [[-h, -h], [h, -h], [h, h], [-h, h]];
      for (const [cx, cz] of corners) {
        chords.push({ a: new THREE.Vector3(x + cx, y0, z + cz), b: new THREE.Vector3(x + cx, y1, z + cz) });
      }
      const n = Math.max(1, Math.round((y1 - y0) / seg));
      for (let i = 0; i < n; i++) {
        const ya = y0 + (y1 - y0) * (i / n);
        const yb = y0 + (y1 - y0) * ((i + 1) / n);
        for (let k = 0; k < 4; k++) {
          const [ax, az] = corners[k];
          const [bx, bz] = corners[(k + 1) % 4];
          const flip = (i + k) % 2 === 0;
          diags.push({
            a: new THREE.Vector3(x + (flip ? ax : bx), flip ? ya : yb, z + (flip ? az : bz)),
            b: new THREE.Vector3(x + (flip ? bx : ax), flip ? yb : ya, z + (flip ? bz : az)),
          });
        }
        for (let k = 0; k < 4; k++) {
          const [ax, az] = corners[k];
          const [bx, bz] = corners[(k + 1) % 4];
          diags.push({ a: new THREE.Vector3(x + ax, ya, z + az), b: new THREE.Vector3(x + bx, ya, z + bz) });
        }
      }
    };

    // horizontal beams: back truss (z = -2.4) and front truss (z = 4.6)
    addBeam(-9.0, 9.0, 7.6, -2.4);
    addBeam(-9.0, 9.0, 7.6, 4.6);
    // side bridges between back and front beam (top chords)
    for (const x of [-8.8, 8.8]) {
      const h = 0.21;
      for (const [cy, cx] of [[-h, -h], [-h, h], [h, h], [h, -h]]) {
        chords.push({ a: new THREE.Vector3(x + cx, 7.6 + cy, -2.4), b: new THREE.Vector3(x + cx, 7.6 + cy, 4.6) });
      }
    }
    // vertical towers at the 4 corners
    for (const x of [-8.8, 8.8]) {
      for (const z of [-2.4, 4.6]) addTower(x, 0, 7.6, z);
    }

    const mkInstanced = (geo, list) => {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      const up = new THREE.Vector3(0, 1, 0);
      const dir = new THREE.Vector3();
      const q = new THREE.Quaternion();
      const s = new THREE.Vector3();
      const m = new THREE.Matrix4();
      const p = new THREE.Vector3();
      list.forEach((segm, i) => {
        dir.subVectors(segm.b, segm.a);
        const len = dir.length();
        dir.normalize();
        q.setFromUnitVectors(up, dir);
        p.copy(segm.a);
        s.set(1, len, 1);
        m.compose(p, q, s);
        im.setMatrixAt(i, m);
      });
      im.instanceMatrix.needsUpdate = true;
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = false;
      this.group.add(im);
      return im;
    };
    mkInstanced(tubeGeo, chords);
    mkInstanced(diagGeo, diags);
    this.trussCounts = { chords: chords.length, diags: diags.length };
  }

  // Two tall vertical VU LED columns flanking the LED wall: stacked segment
  // bars lit from the bottom by bass with beat flashes and sparkle dots.
  _buildSideColumns() {
    const makeMat = () => new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uBass: { value: 0 }, uBeat: { value: 0 }, uDrop: { value: 0 },
        uColA: { value: new THREE.Color('#ff2d75') }, uColB: { value: new THREE.Color('#00e5ff') },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform float uTime, uBass, uBeat, uDrop;
        uniform vec3 uColA, uColB;
        float hash(float n){ return fract(sin(n) * 43758.5453); }
        void main() {
          vec2 uv = vUv;
          float nSeg = 26.0;
          float seg = floor(uv.y * nSeg);
          float f = fract(uv.y * nSeg);
          float sn = seg / nSeg;
          // without audio the bar idles at ~35 % so the graphic stays readable
          float idle = 0.34 + 0.06 * sin(uTime * 1.1 + sn * 6.0);
          float lvl = idle + uBass * 0.60 + uBeat * 0.10 + uDrop * 0.12;
          float lit = step(sn, lvl);
          float mx = fract(uv.x * 4.0);
          float px = step(0.10, mx) * step(mx, 0.90) * step(0.14, f) * step(f, 0.86);
          float bright = (0.45 + 0.70 * sn) * (0.62 + uBass * 0.8 + uBeat * 0.6);
          vec3 col = mix(uColB, uColA, sn) * lit * px * bright;
          float spark = step(0.986, hash(seg * 12.7 + floor(uTime * 8.0))) * px * (0.35 + uBeat * 1.2 + uDrop);
          col += uColA * spark;
          float edge = smoothstep(0.0, 0.12, uv.x) * smoothstep(1.0, 0.88, uv.x);
          gl_FragColor = vec4(col * edge * 1.25, 1.0);
        }
      `,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const geo = new THREE.PlaneGeometry(0.95, 8.4, 1, 1);
    this.sideColumns = [];
    for (const sx of [-1, 1]) {
      const mat = makeMat();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(sx * 10.3, 4.35, -8.3);
      mesh.renderOrder = 2;
      this.group.add(mesh);
      this.sideColumns.push({ mesh, mat });
      this._disposables.push(mat);
    }
    this._disposables.push(geo);
  }

  // Confetti cannons on the riser flanks: twin barrels with a flash ring that
  // fires on drops.
  _buildCannons() {
    const barrelMat = new THREE.MeshStandardMaterial({ color: '#15161d', roughness: 0.5, metalness: 0.75, envMapIntensity: 0.4 });
    const barrelGeo = new THREE.CylinderGeometry(0.15, 0.19, 0.62, 12);
    const ringGeo = new THREE.TorusGeometry(0.165, 0.028, 6, 14);
    const ringMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false, transparent: true, opacity: 0 });
    this.cannons = [];
    for (const sx of [-1, 1]) {
      const g = new THREE.Group();
      const barrel = new THREE.Mesh(barrelGeo, barrelMat);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.33;
      g.add(barrel, ring);
      g.position.set(sx * 5.0, 0.52, -3.80);
      g.rotation.z = -sx * 0.42;
      this.group.add(g);
      this.cannons.push({ group: g, ring, baseY: 0.52 });
    }
    this.cannonRingMat = ringMat;
    this._disposables.push(barrelGeo, ringGeo, barrelMat, ringMat);
  }

  // Soft follow-spot pool under the lead dancer: a radial additive decal that
  // tracks dancer 0's slot and pulses with bass / beat / drop (vibe colour).
  _buildFollowSpot() {
    const cv = document.createElement('canvas');
    cv.width = 128; cv.height = 128;
    const ctx = cv.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,0.92)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.42)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv);
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, opacity: 0.16, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false, color: '#00e5ff', fog: false,
    });
    const geo = new THREE.PlaneGeometry(3.6, 3.6);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, 0.02, 0.75);
    mesh.renderOrder = 2;
    this.group.add(mesh);
    this.followSpot = mesh;
    this.followSpotMat = mat;
    this._disposables.push(geo, mat, tex);
  }

  // Two large VJ screens left + right of the stage for the projector backdrop.
  // Hidden in normal mode; shown when projectorMode is on (the centre wall is
  // hidden then so the real DJ in front of the beam stands on a dark column).
  _buildSideScreens() {
    const makeMat = () => new THREE.ShaderMaterial({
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
          vec2 c = uv - 0.5;
          float r = length(c * vec2(1.0, 0.72));
          // LED pixel grid
          vec2 px = floor(uv * vec2(72.0, 40.0));
          vec2 puv = (px + 0.5) / vec2(72.0, 40.0);
          vec2 pc = puv - 0.5;

          // pulsing concentric rings from the centre (bass)
          float ring = fract(length(pc * vec2(1.0, 0.72)) * 9.0 - uTime * 0.55);
          float rings = smoothstep(0.55, 0.95, ring) * (0.35 + uBass * 1.3);

          // radial spokes (treble)
          float ang = atan(pc.y, pc.x);
          float spokes = pow(max(0.0, sin(ang * 12.0 + uTime * 1.3)), 6.0) * (0.18 + uTreble * 1.2) * smoothstep(0.5, 0.1, length(pc));

          // vertical EQ bars along the bottom (mid)
          float barId = floor(puv.x * 22.0);
          float n = hash(barId * 7.13 + floor(uTime * 5.0) * 0.41);
          float h = 0.08 + 0.5 * n * (0.35 + uMid * 1.2) + uBeat * 0.12;
          float bars = step(puv.y, h) * step(0.14, fract(puv.x * 22.0)) * step(fract(puv.x * 22.0), 0.86);

          vec3 col = uColA * rings + uColB * spokes + uColC * bars * 0.9;
          col += uColB * uBeat * 0.10;
          // LED grid mask + edge fade
          float grid = 0.82 + 0.18 * sin(px.x * 3.1415) * sin(px.y * 3.1415);
          float edge = smoothstep(0.0, 0.06, uv.x) * smoothstep(1.0, 0.94, uv.x) * smoothstep(0.0, 0.08, uv.y) * smoothstep(1.0, 0.92, uv.y);
          gl_FragColor = vec4(col * grid * edge * uIntensity, 1.0);
        }
      `,
      depthWrite: false,
    });
    const geo = new THREE.PlaneGeometry(5.2, 3.9, 1, 1);
    this._disposables.push(geo);
    // dark physical frame around each side screen (bezel) + stand
    const bezelMat = new THREE.MeshStandardMaterial({ color: '#0d0e14', roughness: 0.55, metalness: 0.6, envMapIntensity: 0.3 });
    const bezelW = 0.22, scrW = 5.2, scrH = 3.9;
    const bezelTopGeo = new THREE.BoxGeometry(scrW + bezelW * 2, bezelW, 0.20);
    const bezelSideGeo = new THREE.BoxGeometry(bezelW, scrH, 0.20);
    const standGeo = new THREE.BoxGeometry(0.16, 3.75 - scrH / 2 - bezelW, 0.16);
    const footGeo = new THREE.BoxGeometry(2.4, 0.10, 0.6);
    this._disposables.push(bezelMat, bezelTopGeo, bezelSideGeo, standGeo, footGeo);
    this.screens = [];
    for (const sx of [-1, 1]) {
      const mat = makeMat();
      const grp = new THREE.Group();
      const mesh = new THREE.Mesh(geo, mat);
      grp.add(mesh);
      for (const yy of [-1, 1]) {
        const rail = new THREE.Mesh(bezelTopGeo, bezelMat);
        rail.position.set(0, yy * (scrH / 2 + bezelW / 2), -0.02);
        grp.add(rail);
      }
      for (const xx of [-1, 1]) {
        const post = new THREE.Mesh(bezelSideGeo, bezelMat);
        post.position.set(xx * (scrW / 2 + bezelW / 2), 0, -0.02);
        grp.add(post);
      }
      const stand = new THREE.Mesh(standGeo, bezelMat);
      stand.position.set(0, -(scrH / 2 + bezelW + (3.75 - scrH / 2 - bezelW) / 2), -0.02);
      grp.add(stand);
      const foot = new THREE.Mesh(footGeo, bezelMat);
      foot.position.set(0, -(3.75 - 0.05), -0.02);
      grp.add(foot);
      grp.position.set(sx * 6.2, 3.75, -7.8);
      grp.rotation.y = -sx * 0.10;
      grp.visible = false;
      this.group.add(grp);
      this.screens.push({ mesh, mat, group: grp });
      this._disposables.push(mat);
    }
  }

  // Contact-AO decal material: a soft radial dark gradient multiplied over the
  // floor so objects look grounded.  One shared CanvasTexture.
  _aoDecalMaterial(opacity = 0.62) {
    if (!this._aoTex) {
      const cv = document.createElement('canvas');
      cv.width = 128; cv.height = 128;
      const ctx = cv.getContext('2d');
      const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 64);
      g.addColorStop(0, 'rgba(0,0,0,0.92)');
      g.addColorStop(0.45, 'rgba(0,0,0,0.55)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
      this._aoTex = new THREE.CanvasTexture(cv);
      this._aoTex.colorSpace = THREE.SRGBColorSpace;
      this._disposables.push(this._aoTex);
    }
    return new THREE.MeshBasicMaterial({
      map: this._aoTex, transparent: true, opacity, depthWrite: false,
      color: '#000000', toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
  }

  // Mirror ball hanging under the back truss centre: faceted metal sphere that
  // picks up the club IBL highlights, slowly turning; hidden in projector mode
  // (the centre column stays free for the real DJ).
  _buildMirrorBall() {
    // faceted sphere; each face gets a random "tile" value so the ball can
    // twinkle like a real disco ball (the club IBL alone is too dark to read)
    let geo = new THREE.IcosahedronGeometry(0.62, 3);
    if (geo.index) geo = geo.toNonIndexed();
    const pos = geo.attributes.position;
    const tiles = new Float32Array(pos.count);
    for (let f = 0; f < pos.count / 3; f++) {
      const r = Math.random();
      tiles[f * 3] = r; tiles[f * 3 + 1] = r; tiles[f * 3 + 2] = r;
    }
    geo.setAttribute('aTile', new THREE.BufferAttribute(tiles, 1));

    const mat = new THREE.MeshStandardMaterial({
      color: '#dfe6f2', metalness: 1.0, roughness: 0.10, envMapIntensity: 3.0, flatShading: true,
    });
    const mu = { uSparkle: { value: 0.4 }, uTime: { value: 0 }, uColA: { value: new THREE.Color('#ff2d75') }, uColB: { value: new THREE.Color('#8fd8ff') } };
    this.mirrorBallU = mu;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uSparkle = mu.uSparkle;
      shader.uniforms.uTime = mu.uTime;
      shader.uniforms.uColA = mu.uColA;
      shader.uniforms.uColB = mu.uColB;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aTile;\nvarying float vTile;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTile = aTile;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying float vTile;
          uniform float uSparkle, uTime;
          uniform vec3 uColA, uColB;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          // per-tile twinkle: tiles flash in a drifting phase pattern
          float tw = sin(uTime * 3.1 + vTile * 40.0) * 0.5 + 0.5;
          float hi = smoothstep(0.55, 1.0, tw) * step(0.35, vTile);
          vec3 spCol = mix(mix(uColA, uColB, vTile), vec3(1.0), 0.45);
          totalEmissiveRadiance += spCol * hi * uSparkle * (0.35 + 0.65 * pow(vTile, 2.0));`);
    };
    mat.customProgramCacheKey = () => 'wp-mirrorball-v1';

    const ball = new THREE.Mesh(geo, mat);
    ball.position.set(0, 5.35, -2.4);
    this.group.add(ball);
    // chain from the truss down to the ball
    const chainGeo = new THREE.CylinderGeometry(0.018, 0.018, 1.45, 6);
    const chainMat = new THREE.MeshStandardMaterial({ color: '#2b2d36', roughness: 0.45, metalness: 0.9, envMapIntensity: 0.6 });
    const chain = new THREE.Mesh(chainGeo, chainMat);
    chain.position.set(0, 6.85, -2.4);
    this.group.add(chain);
    this.mirrorBall = ball;
    this.mirrorBallMat = mat;
    this._disposables.push(geo, mat, chainGeo, chainMat);
  }

  // Disco-ball light specks: glowing points scattered over ceiling + walls as
  // if thrown by the mirror ball.  One Points object; the pattern rotates
  // around the ball's axis and twinkles.
  _buildBallSpots() {
    const COUNT = 150;
    const pos = new Float32Array(COUNT * 3);
    const seed = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) {
      // upper hemisphere shell around the ball (0, 5.35, -2.4)
      // scatter inside the venue volume: ceiling + upper walls remain visible
      pos[i * 3] = (Math.random() - 0.5) * 29;
      pos[i * 3 + 1] = 3.2 + Math.random() * 10.4;
      pos[i * 3 + 2] = -10.8 + Math.random() * 14.5;
      seed[i * 3] = Math.random() * 6.283;
      seed[i * 3 + 1] = 0.5 + Math.random() * 0.9;
      seed[i * 3 + 2] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSparkle: { value: 0.5 },
        uColA: { value: new THREE.Color('#ffd9ec') },
        uColB: { value: new THREE.Color('#8fd8ff') },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uTime, uSparkle, uPixelRatio;
        varying float vSeed;
        void main() {
          vSeed = aSeed.z;
          // slow orbital drift around the ball (kept inside the room)
          float ang = uTime * 0.09 + aSeed.x * 0.2;
          vec3 p = position;
          p.x += sin(ang * 1.7 + aSeed.z * 6.28) * 1.2;
          p.z += cos(ang * 1.4 + aSeed.z * 6.28) * 1.0;
          p.y += sin(ang * 2.3) * 0.4;
          // twinkle: each speck fades in/out with its own phase
          float tw = sin(uTime * (1.2 + aSeed.y) + aSeed.x * 2.0) * 0.5 + 0.5;
          float vSize = (2.6 + aSeed.y * 4.2) * (0.45 + tw) * uSparkle;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(vSize * uPixelRatio * 34.0 / max(1.0, -mv.z), 1.5, 26.0 * uPixelRatio);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uColA, uColB;
        varying float vSeed;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = dot(d, d);
          if (r > 0.25) discard;
          float a = smoothstep(0.25, 0.0, r);
          vec3 col = mix(uColA, uColB, vSeed);
          gl_FragColor = vec4(col * a * 3.2, a);
        }
      `,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.group.add(pts);
    this.ballSpots = pts;
    this.ballSpotsMat = mat;
    this._disposables.push(geo, mat);
  }

  // Ground AO decals under each stack + dancer (rebuilt with the layout), and
  // 4 upward-pointing LED uplights at the foot of the back wall.
  _buildGroundAO() {
    this._aoGeo = new THREE.PlaneGeometry(1, 1);
    this._aoGeo.rotateX(-Math.PI / 2);
    this._disposables.push(this._aoGeo);
    this._aoMat = this._aoDecalMaterial(0.85);
    this._disposables.push(this._aoMat);
    this.stackAO = [];
    this.dancerAO = [];

    // back wall uplights: 4 additive cones pointing up the wall
    const upCv = document.createElement('canvas');
    upCv.width = 64; upCv.height = 128;
    const uc = upCv.getContext('2d');
    const ug = uc.createLinearGradient(0, 128, 0, 0);
    ug.addColorStop(0, 'rgba(255,255,255,0.85)');
    ug.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    ug.addColorStop(1, 'rgba(255,255,255,0)');
    uc.fillStyle = ug;
    uc.fillRect(0, 0, 64, 128);
    const upTex = new THREE.CanvasTexture(upCv);
    const upGeo = new THREE.PlaneGeometry(3.4, 7.6);
    this.uplightMat = new THREE.MeshBasicMaterial({
      map: upTex, transparent: true, opacity: 0.5, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
      color: '#7a6cff',
    });
    this.uplights = [];
    for (const x of [-15.0, -10.6, 10.6, 15.0]) {
      const m = new THREE.Mesh(upGeo, this.uplightMat);
      m.position.set(x, 3.9, -11.42);
      this.group.add(m);
      this.uplights.push(m);
    }
    this._disposables.push(upTex, upGeo, this.uplightMat);
  }

  // dims/positions the AO decals for the current stack + dancer layout
  _syncGroundAO() {
    if (!this._aoGeo) return;
    for (const a of this.stackAO) this.group.remove(a);
    this.stackAO = [];
    // speaker cables: a thin dark tube snaking from each stack base to the riser
    for (const c of this.stackCables || []) {
      this.group.remove(c);
      c.geometry?.dispose();
    }
    this.stackCables = [];
    if (!this._cableMat) {
      this._cableMat = new THREE.MeshStandardMaterial({ color: '#0b0c11', roughness: 0.85, metalness: 0.05 });
      this._disposables.push(this._cableMat);
    }
    for (const s of this.stacks) {
      const p = s.group.position;
      const zBack = -4.15;
      const pts = [
        new THREE.Vector3(p.x + 0.35, 0.16, p.z - 0.55),
        new THREE.Vector3(p.x + 0.5, 0.05, p.z - 1.4),
        new THREE.Vector3(p.x * 0.72, 0.045, (p.z + zBack) / 2 - 0.4),
        new THREE.Vector3(p.x * 0.55, 0.05, zBack + 0.15),
      ];
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.025, 5, false), this._cableMat);
      this.group.add(tube);
      this.stackCables.push(tube);
    }
    for (const s of this.stacks) {
      const p = s.group.position;
      const sc = s.group.scale.x || 1;
      const ao = new THREE.Mesh(this._aoGeo, this._aoMat);
      ao.position.set(p.x, 0.022, p.z + 0.15);
      ao.scale.set(3.4 * sc, 1, 2.4 * sc);
      ao.renderOrder = 2;
      this.group.add(ao);
      this.stackAO.push(ao);
    }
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

    // crowd: dark silhouettes in three depth rows — instanced meshes (bodies,
    // heads, arms, phones) so the crowd reads as people, not bowling pins
    const bodyGeo = new THREE.CylinderGeometry(0.17, 0.24, 1.05, 7);
    const headGeo = new THREE.SphereGeometry(0.125, 8, 8);
    const armGeo = new THREE.CylinderGeometry(0.030, 0.038, 0.42, 5);
    const crowdMat = new THREE.MeshStandardMaterial({ color: '#0b0b13', roughness: 1, metalness: 0, envMapIntensity: 0.05 });
    const phoneMat = new THREE.MeshBasicMaterial({ color: '#cfe9ff', toneMapped: false });
    const phoneGeo = new THREE.SphereGeometry(0.035, 6, 6);
    this._disposables.push(bodyGeo, headGeo, armGeo, crowdMat, phoneMat, phoneGeo);

    // deterministic pseudo-random so the crowd doesn't reshuffle on rebuild
    let seed = 1337;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const bodies = [];
    const heads = [];
    const arms = [];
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
        // arms: some raised to the light (a real audience gesture), other relaxed
        // (cylinder is centred → anchor at the shoulder, slightly tilted outward)
        const raised = rnd() < 0.4;
        for (const sx of [-1, 1]) {
          arms.push({
            x: x + sx * (raised ? 0.26 : 0.245),
            y: raised ? h * 1.10 : h * 0.60,
            z: bz + (raised ? -0.03 : 0.02),
            rz: raised ? -sx * 0.24 : -sx * 0.10,
            rx: raised ? -0.18 : 0.04,
          });
        }
        if (rnd() < 0.3) {
          phones.push({ x: x + (rnd() - 0.5) * 0.3, y: h + 0.55 + rnd() * 0.25, z: bz - 0.15 });
        }
      }
    }

    const dummyB = new THREE.Object3D();
    // crowd barrier: posts + two rails + a pulsing LED strip along the top
    // (keeps the audience visually separated from the dance floor)
    const barrier = new THREE.Group();
    const barMat = new THREE.MeshStandardMaterial({ color: '#191b22', roughness: 0.45, metalness: 0.8, envMapIntensity: 0.5 });
    const postGeo = new THREE.CylinderGeometry(0.028, 0.028, 1.02, 8);
    const railGeo = new THREE.BoxGeometry(26, 0.035, 0.035);
    const postXs = [];
    for (let x = -13; x <= 13; x += 2.0) postXs.push(x);
    const postIM = new THREE.InstancedMesh(postGeo, barMat, postXs.length);
    postXs.forEach((x, i) => {
      dummyB.position.set(x, 0.51, 6.2);
      dummyB.updateMatrix();
      postIM.setMatrixAt(i, dummyB.matrix);
    });
    postIM.instanceMatrix.needsUpdate = true;
    postIM.frustumCulled = false;
    barrier.add(postIM);
    for (const yy of [0.55, 0.95]) {
      const rail = new THREE.Mesh(railGeo, barMat);
      rail.position.set(0, yy, 6.2);
      barrier.add(rail);
    }
    const railLedGeo = new THREE.BoxGeometry(26, 0.022, 0.022);
    const railLedMat = new THREE.MeshBasicMaterial({ color: '#7a6cff', toneMapped: false });
    const railLed = new THREE.Mesh(railLedGeo, railLedMat);
    railLed.position.set(0, 1.015, 6.2);
    barrier.add(railLed);
    this.barrier = barrier;
    this.barrierLedMat = railLedMat;
    this._disposables.push(postGeo, railGeo, barMat, railLedGeo, railLedMat);
    this.group.add(barrier);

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
    const bodyIM = mkInstanced(bodyGeo, crowdMat, bodies, (d, it) => d.scale.set(1, it.sy, 1));
    const headIM = mkInstanced(headGeo, crowdMat, heads);
    const armIM = mkInstanced(armGeo, crowdMat, arms, (d, it) => {
      d.rotation.set(it.rx, 0, it.rz);
      d.scale.set(1, 1, 1);
    });
    const phoneIM = mkInstanced(phoneGeo, phoneMat, phones);
    // per-phone glow (instance colour) so each screen can twinkle on its own
    const pcBase = new THREE.Color('#cfe9ff');
    phones.forEach((p, i) => phoneIM.setColorAt(i, pcBase));
    if (phoneIM.instanceColor) phoneIM.instanceColor.needsUpdate = true;

    // per-person phase for the bass-synced crowd bob (arms + phones bob along)
    bodies.forEach((b, i) => { b.phase = rnd() * Math.PI * 2; b.baseY = b.y; });
    heads.forEach((h, i) => { h.phase = bodies[i] ? bodies[i].phase : rnd() * 6.28; h.baseY = h.y; });
    arms.forEach((a, i) => {
      const bi = Math.floor(i / 2);
      a.phase = bodies[bi] ? bodies[bi].phase : rnd() * 6.28;
      a.baseY = a.y;
      a.idx = bi;
    });
    phones.forEach((p, i) => { p.phase = rnd() * Math.PI * 2; p.baseY = p.y; });

    this.crowd = crowd;
    this._crowdAnim = { bodyIM, headIM, armIM, phoneIM, bodies, heads, arms, phones, dummy: new THREE.Object3D() };
    this.group.add(crowd);
  }

  // bass-synced crowd bob: everyone in the audience moves a little (up/down +
  // slight sway), phones bob along — 3 instanced draws stay 3 draws.
  _updateCrowd(t, bass, beat) {
    const ca = this._crowdAnim;
    if (!ca) return;
    const d = ca.dummy;
    const amp = 0.035 + bass * 0.10 + beat * 0.06;
    ca.bodies.forEach((b, i) => {
      const dy = Math.sin(t * 3.1 + b.phase) * amp;
      d.position.set(b.x, b.baseY + dy, b.z);
      d.rotation.set(0, 0, Math.sin(t * 1.7 + b.phase) * 0.05);
      d.scale.set(1, b.sy, 1);
      d.updateMatrix();
      ca.bodyIM.setMatrixAt(i, d.matrix);
    });
    ca.bodyIM.instanceMatrix.needsUpdate = true;
    ca.heads.forEach((h, i) => {
      const dy = Math.sin(t * 3.1 + h.phase) * amp;
      d.position.set(h.x, h.baseY + dy, h.z);
      d.rotation.set(0, 0, 0);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      ca.headIM.setMatrixAt(i, d.matrix);
    });
    ca.headIM.instanceMatrix.needsUpdate = true;
    if (ca.armIM) {
      ca.arms.forEach((a, i) => {
        const dy = Math.sin(t * 3.1 + a.phase) * amp * (a.rz !== 0 && Math.abs(a.rz) > 0.25 ? 1.5 : 1.0);
        d.position.set(a.x, a.baseY + dy, a.z);
        d.rotation.set(a.rx + Math.sin(t * 3.1 + a.phase) * 0.10, 0, a.rz + Math.sin(t * 2.3 + a.phase) * 0.08);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        ca.armIM.setMatrixAt(i, d.matrix);
      });
      ca.armIM.instanceMatrix.needsUpdate = true;
    }
    if (ca.phoneIM) {
      ca.phones.forEach((p, i) => {
        const dy = Math.sin(t * 3.1 + p.phase) * amp * 1.4 + Math.sin(t * 6.0 + p.phase) * 0.02;
        d.position.set(p.x + Math.sin(t * 1.9 + p.phase) * 0.03, p.baseY + dy, p.z);
        d.rotation.set(0, 0, 0);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        ca.phoneIM.setMatrixAt(i, d.matrix);
        // screen glow: individual twinkle + bass/beat pulse
        const tw = Math.min(1.8, 0.78 + 0.24 * Math.sin(t * 2.3 + p.phase * 2.0) + bass * 0.55 + beat * 0.65);
        _phoneCol.copy(_phoneBase).multiplyScalar(tw);
        ca.phoneIM.setColorAt(i, _phoneCol);
      });
      ca.phoneIM.instanceMatrix.needsUpdate = true;
      if (ca.phoneIM.instanceColor) ca.phoneIM.instanceColor.needsUpdate = true;
    }
  }

  // Drifting ground fog: a big plane just above the floor with scrolling fbm
  // noise, additive and low opacity, faded out at the edges and in low-end.
  _buildGroundFog() {
    const geo = new THREE.PlaneGeometry(34, 14, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#7a6cff') },
        uOpacity: { value: 0.07 },
        uDrop: { value: 0 },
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
        uniform float uTime, uOpacity, uDrop;
        uniform vec3 uColor;
        varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x),
                     mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float fbm(vec2 p){
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 4; i++) { v += a * n(p); p = p * 2.03 + vec2(11.3, 7.1); a *= 0.5; }
          return v;
        }
        void main() {
          vec2 p = vUv * vec2(6.0, 2.6) + vec2(uTime * 0.035, uTime * 0.011);
          float f = fbm(p) * 0.75 + fbm(p * 2.1 - uTime * 0.02) * 0.25;
          float edge = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x)
                     * smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
          // drop ring: a bright wave expanding outward from the floor centre
          float rad = length((vUv - vec2(0.5, 0.5)) * vec2(2.0, 1.0));
          float ring = smoothstep(0.12, 0.0, abs(rad - (1.0 - uDrop) * 1.15)) * uDrop;
          float a = (smoothstep(0.35, 0.85, f) * (0.85 + ring * 2.0) + ring * 0.55) * edge * uOpacity;
          gl_FragColor = vec4(uColor * a, 1.0);
        }
      `,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, 0.32, 0.4);
    mesh.renderOrder = 4;
    this.group.add(mesh);
    this.groundFog = mesh;
    this.groundFogMat = mat;
    this._disposables.push(geo, mat);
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
        uDrop: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uTime, uBass, uBeat, uSize, uPixelRatio, uDrop;
        varying float vRand;
        void main() {
          vRand = aSeed.z;
          vec3 p = position;
          // slow drift + twinkle
          p.x += sin(uTime * 0.28 + aSeed.x) * 0.6;
          p.y += sin(uTime * 0.42 + aSeed.x * 1.7) * 0.35 + uBass * 0.35 * aSeed.y;
          p.z += cos(uTime * 0.24 + aSeed.x * 2.3) * 0.5;
          // drop burst: the motes get pushed up + outward from the stage centre
          p.y += uDrop * (0.8 + aSeed.y * 1.6);
          p.x += (aSeed.x - 3.14) * 0.12 * uDrop;
          p.z += (aSeed.z - 0.5) * 0.9 * uDrop;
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

    // confetti burst: a second point cloud that falls under gravity and is
    // re-kicked on drops.  Each point carries its own velocity + colour seed.
    const CC = 420;
    const cpos = new Float32Array(CC * 3);
    const cseed = new Float32Array(CC * 3);
    for (let i = 0; i < CC; i++) {
      cpos[i * 3] = (Math.random() - 0.5) * 20;
      cpos[i * 3 + 1] = 1.0 + Math.random() * 6.5;
      cpos[i * 3 + 2] = (Math.random() - 0.5) * 12 - 1.0;
      cseed[i * 3] = Math.random();
      cseed[i * 3 + 1] = 0.35 + Math.random() * 0.5;
      cseed[i * 3 + 2] = Math.random() * 6.28;
    }
    const cgeo = new THREE.BufferGeometry();
    cgeo.setAttribute('position', new THREE.BufferAttribute(cpos, 3));
    cgeo.setAttribute('aSeed', new THREE.BufferAttribute(cseed, 3));
    const cmat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDrop: { value: 0 },
        uColA: { value: new THREE.Color('#ff2d75') },
        uColB: { value: new THREE.Color('#8fd8ff') },
        uSize: { value: 26.0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uTime, uDrop, uSize, uPixelRatio;
        varying float vKind;
        void main() {
          vKind = aSeed.x;
          vec3 p = position;
          // gravity: base height + fall phase; drops kick the cloud up (uDrop)
          float fall = mod(aSeed.y + uTime * 0.22 * (0.6 + aSeed.y), 1.6);
          p.y = 0.6 + (1.0 - fall) * 6.2 + uDrop * 1.4 * (0.4 + aSeed.y);
          p.x += sin(uTime * 0.9 + aSeed.z) * 0.5 + (aSeed.x - 0.5) * 0.8;
          p.z += cos(uTime * 0.7 + aSeed.z * 1.3) * 0.5;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float size = uSize * (0.4 + aSeed.y) * (0.7 + uDrop * 0.9) / max(0.6, -mv.z);
          gl_PointSize = clamp(size * uPixelRatio * 2.0, 1.0, 40.0 * uPixelRatio);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uColA, uColB;
        uniform float uDrop;
        varying float vKind;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          if (dot(d, d) > 0.25) discard;
          float edge = smoothstep(0.25, 0.04, dot(d, d));
          vec3 col = mix(uColA, uColB, vKind);
          gl_FragColor = vec4(col * (0.55 + uDrop * 0.8), edge * 0.85);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.confetti = new THREE.Points(cgeo, cmat);
    this.confetti.frustumCulled = false;
    this.confetti.visible = false;
    this.group.add(this.confetti);
    this.confettiMat = cmat;
    this._disposables.push(cgeo, cmat);
  }

  _addDancerAO(idx) {
    if (!this._aoGeo) return;
    const ao = new THREE.Mesh(this._aoGeo, this._aoMat);
    ao.position.y = 0.023;
    ao.scale.set(1.5, 1, 1.5);
    ao.renderOrder = 2;
    this.group.add(ao);
    this.dancerAO[idx] = ao;
  }

  // keep dancer AO decals under the dancers (they move in projector mode)
  _syncDancerAO() {
    for (let i = 0; i < this.dancers.length; i++) {
      const d = this.dancers[i];
      let ao = this.dancerAO[i];
      if (!ao && this._aoGeo) { this._addDancerAO(i); ao = this.dancerAO[i]; }
      if (ao) ao.position.set(d.baseX, 0.023, d.baseZ);
    }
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
      l.lensMat?.color.set(v.lamp);
      l.coneMat?.color.set(v.rim);
    }
    if (this.lightRig) {
      this.lightRig.setVibe(v);
      for (const l of this.lightRig.lasers || []) l.seg.visible = !!store.get('laser');
    }
    for (const sc of this.screens || []) {
      const u = sc.mat.uniforms;
      u.uColA.value.set(v.led[0]);
      u.uColB.value.set(v.led[1]);
      u.uColC.value.set(v.led[2]);
    }
    for (const h of this.haze) h.mat.color.set(v.rim);
    if (this.wallStripMat) { this.wallStripMat.color.set(v.led[1]); this._wallStripBase = new THREE.Color(v.led[1]); }
    if (this.riserLedMat) {
      this._vibeRiserCol = new THREE.Color(v.led[1]);
      this.riserLedMat.color.set(v.led[1]);
    }
    if (this.barrierLedMat) {
      this._vibeBarrierCol = new THREE.Color(v.led[2]);
      this.barrierLedMat.color.set(v.led[2]);
    }
    if (this.uplightMat) this.uplightMat.color.set(v.led[1]);
    if (this.groundFogMat) this.groundFogMat.uniforms.uColor.value.set(v.led[1]);
    if (this.followSpotMat) this.followSpotMat.color.set(v.led[2]);
    if (this.mirrorBallU) { this.mirrorBallU.uColA.value.set(v.led[0]); this.mirrorBallU.uColB.value.set(v.led[2]); }
    if (this.ballSpotsMat) { this.ballSpotsMat.uniforms.uColA.value.set(v.led[0]); this.ballSpotsMat.uniforms.uColB.value.set(v.led[2]); }
    for (const c of this.sideColumns || []) {
      c.mat.uniforms.uColA.value.set(v.led[0]);
      c.mat.uniforms.uColB.value.set(v.led[2]);
    }
    if (this.cannonRingMat) this.cannonRingMat.color.set(v.led[0]);

    if (this.particleMat) {
      this.particleMat.uniforms.uColor.value.set(v.led[0]);
      this.particleMat.uniforms.uColor2.value.set(v.led[2]);
    }
    if (this.confettiMat) {
      this.confettiMat.uniforms.uColA.value.set(v.led[0]);
      this.confettiMat.uniforms.uColB.value.set(v.led[2]);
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
    if (this.lightPoolMat) this.lightPoolMat.color.set(v.accent);
    if (this._floorUniforms) {
      this._floorUniforms.uLedCol.value.set(v.led[0]);
      this._floorUniforms.uLedPos.value.set(0, 4.1, -8.5);
    }
  }

  // -------------------------------------------------------------------------
  // Planar floor reflection (cheap: half-res target, mirrored camera, oblique
  // clip plane).  Called from main.js right before the main pass; the floor
  // shader samples the result in screen space.
  // -------------------------------------------------------------------------
  renderFloorReflection(renderer, camera) {
    if (!this.reflRT || !this.floorMesh) return;
    if (this._floorUniforms) {
      renderer.getDrawingBufferSize(this._floorUniforms.uRes.value);
    }
    const planeY = 0.02;
    const cam = this.reflCam;
    // mirrored position
    cam.position.set(camera.position.x, 2 * planeY - camera.position.y, camera.position.z);
    // look-at: mirror the point 10 m in front of the real camera
    const dir = this._reflLook.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const px = camera.position.x + dir.x * 10;
    const py = camera.position.y + dir.y * 10;
    const pz = camera.position.z + dir.z * 10;
    this._reflTarget.set(px, 2 * planeY - py, pz);
    cam.up.set(camera.up.x, -camera.up.y, camera.up.z);
    cam.lookAt(this._reflTarget);
    cam.fov = camera.fov;
    cam.aspect = camera.aspect;
    cam.near = camera.near;
    cam.far = camera.far;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    // oblique near plane = the mirror plane (clips everything below the floor)
    this._reflPlane.set(this._reflNormal, -planeY);
    this._reflPlane.applyMatrix4(cam.matrixWorldInverse);
    const clip = this._reflClip.set(this._reflPlane.normal.x, this._reflPlane.normal.y, this._reflPlane.normal.z, this._reflPlane.constant);
    const pm = cam.projectionMatrix;
    const q = this._reflQ;
    q.x = (Math.sign(clip.x) + pm.elements[8]) / pm.elements[0];
    q.y = (Math.sign(clip.y) + pm.elements[9]) / pm.elements[5];
    q.z = -1.0;
    q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    clip.multiplyScalar(2.0 / clip.dot(q));
    pm.elements[2] = clip.x;
    pm.elements[6] = clip.y;
    pm.elements[10] = clip.z + 1.0;
    pm.elements[14] = clip.w;

    // hide everything lying on the floor plane itself + everything that should
    // not show up in the mirror (AO decals, tiny cables, particles, crowd)
    const hidden = [this.floorMesh, this.floorGrid, this.floorRing, this.floorRing2, this.lightPool, this.followSpot].filter(Boolean);
    for (const p of this.lightRig?.pools || []) if (p.mesh.visible) hidden.push(p.mesh);
    for (const a of this.stackAO || []) if (a.visible) hidden.push(a);
    for (const a of this.dancerAO || []) if (a && a.visible) hidden.push(a);
    for (const c of this.stackCables || []) if (c.visible) hidden.push(c);
    if (this.particles?.visible) hidden.push(this.particles);
    if (this.confetti?.visible) hidden.push(this.confetti);
    if (this.crowd?.visible) hidden.push(this.crowd);
    if (this.barrier?.visible) hidden.push(this.barrier);
    const prevVis = hidden.map((o) => o.visible);
    hidden.forEach((o) => { o.visible = false; });
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.reflRT);
    renderer.clear();
    renderer.render(this.scene, cam);
    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    hidden.forEach((o, i) => { o.visible = prevVis[i]; });
  }

  _buildLights() {
    if (this.keyLight) return;
    const hemi = new THREE.HemisphereLight('#4a4a8a', '#0a0a10', 0.62);
    this.scene.add(hemi);
    this._disposables.push(hemi);

    this.keyLight = new THREE.SpotLight('#7a6cff', 90, 45, Math.PI / 5, 0.55, 1.8);
    this.keyLight.position.set(0, 9.5, 5.5);
    this.keyLight.target.position.set(0, 1.0, 0.4);
    // the key spot is the only shadow caster: one 1024² PCF-soft map covering
    // the whole stage (stacks + dancers + truss cast onto the glossy floor)
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 3;
    this.keyLight.shadow.camera.far = 30;
    this.keyLight.shadow.bias = -0.0025;
    this.keyLight.shadow.normalBias = 0.03;
    this.keyLight.shadow.camera.updateProjectionMatrix?.();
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
    const frontKey = new THREE.DirectionalLight('#fff3e2', 1.45);
    frontKey.position.set(2.5, 6.0, 9.0);
    frontKey.target.position.set(0, 1.2, -1.6);
    this.scene.add(frontKey, frontKey.target);
    this.stackWashes.push(frontKey);
    this._disposables.push(frontKey, frontKey.target);

    const sideFill = new THREE.DirectionalLight('#8fd0ff', 0.7);
    sideFill.position.set(-8.0, 3.0, 2.0);
    sideFill.target.position.set(0, 1.0, -2.0);
    this.scene.add(sideFill, sideFill.target);
    this.stackWashes.push(sideFill);
    this._disposables.push(sideFill, sideFill.target);
  }

  // -------------------------------------------------------------------------
  // Layout: speaker stacks
  // -------------------------------------------------------------------------
  // Layout currently in effect (projector mode forces the backdrop layout).
  _layoutName() {
    return this.projectorMode ? 'backdrop' : (store.get('speakerLayout') || 'classic');
  }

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
    // keep the registry up to date for the initial library load path
    if (this.projectorMode) name = 'backdrop';
    const layout = LAYOUTS[name] || LAYOUTS.classic;
    const palette = this.vibeDef?.accent || '#ff2d75';
    const lowEnd = store.get('lowEnd');
    const custom = store.get('customTower');
    const token = (this._layoutToken = (this._layoutToken || 0) + 1);
    for (const [x, z, side, stackId, scale = 1] of layout) {
      if (lowEnd && this.stacks.length >= 2) break;
      const stack = new SpeakerStack({
        bus: this.bus,
        library: this.library,
        // custom tower (user composed) replaces the preset on every stack;
        // low-end mode keeps the 2-stack budget but honours the custom tower too
        stackId: custom && custom.length ? custom : (lowEnd ? 'bank' : stackId),
        palette,
        side,
        shift: side < 0 ? 0 : 1,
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
    this._syncGroundAO();
  }

  // Rebuild the current speaker layout (used when low-end mode changes the stack budget)
  refreshLayout() {
    this._buildLayout(this._layoutName());
  }

  // -------------------------------------------------------------------------
  // Projector / DJ-backdrop mode
  // -------------------------------------------------------------------------
  _applyProjector(on) {
    this.projectorMode = !!on;
    const bd = this.projectorMode;
    // centre LED wall hides behind the DJ; the two side screens take over
    if (this.led) this.led.visible = !bd;
    if (this.ledFrame) this.ledFrame.visible = !bd;
    for (const sc of this.screens || []) sc.group.visible = bd;
    if (this.crowd) this.crowd.visible = !bd;
    if (this.barrier) this.barrier.visible = !bd;
    if (this.mirrorBall) this.mirrorBall.visible = !bd;
    if (this.ballSpots) this.ballSpots.visible = !bd;
    if (this.backdropMat) this.backdropMat.visible = !bd;
    // dancers move to the left / right slots
    this._dancerSlots = bd ? DANCER_SLOTS_BACKDROP : DANCER_SLOTS;
    const n = this.dancers.length;
    for (let i = 0; i < n; i++) {
      const d = this.dancers[i];
      const slot = this._dancerSlots[i];
      if (!slot) continue;
      d.baseX = slot.x;
      d.baseZ = slot.z;
      d.rootYaw = slot.yaw;
      d.group.position.set(slot.x, 0, slot.z);
      d.group.rotation.y = slot.yaw;
    }
    // rebuild the stack layout for the backdrop composition
    if (this.library.loaded) this._buildLayout(this._layoutName());
    this._applyLowEnd(store.get('lowEnd'));
  }

  // -------------------------------------------------------------------------
  // Dancers
  // -------------------------------------------------------------------------
  _syncDancerCount(n) {
    const want = Math.max(0, Math.min(4, Math.round(n)));
    while (this.dancers.length > want) {
      const d = this.dancers.pop();
      this.group.remove(d.group);
      d.dispose();
      const ao = this.dancerAO.pop();
      if (ao) this.group.remove(ao);
    }
    while (this.dancers.length < want) {
      const slot = this._dancerSlots[this.dancers.length];
      const idx = this.dancers.length;
      const outfit =
        idx === 0
          ? store.get('outfitColor')
          : idx === 1
          ? shiftHue(store.get('outfitColor'), 0.13)
          : idx === 2
          ? shiftHue(store.get('outfitColor'), -0.11)
          : shiftHue(store.get('outfitColor'), 0.32);
      const skin = shiftSkin(store.get('skinColor'), idx);
      const d = new Dancer({ outfit, skin, seed: slot.seed });
      // slightly different heights / builds so the four don't look cloned
      const hScale = [1.0, 0.965, 1.03, 0.94][idx % 4];
      d.group.scale.set(hScale, hScale, hScale);
      this._addDancerAO(idx);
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
    const styles = ['wine', 'bogle', 'williebounce', 'wackydip', 'skank', 'hype', 'gunfinger', 'spintrick', 'gunstep'];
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
      if (this._floorUniforms) { this._floorUniforms.uRefl.value = 0; }
      for (const l of this.lamps) l.cone.visible = false;
      for (const h of this.haze) h.mesh.visible = false;
      if (this.particles) this.particles.visible = false;
      for (const u of this.uplights || []) u.visible = false;
      if (this.groundFog) this.groundFog.visible = false;
      if (this.followSpot) this.followSpot.visible = false;
      if (this.ballSpots) this.ballSpots.visible = false;
      for (const c of this.sideColumns || []) c.mesh.visible = false;
      if (this.ledMat) this.ledMat.uniforms.uIntensity.value = 1.4;
      for (const w of this.stackWashes || []) w.intensity = w.isDirectionalLight ? 1.3 : 7;
      if (this.lightRig) this.lightRig.setLowEnd(true);
    } else {
      if (this._floorUniforms) { this._floorUniforms.uRefl.value = 0.17; }
      for (const l of this.lamps) l.cone.visible = true;
      for (const h of this.haze) h.mesh.visible = true;
      if (this.particles) this.particles.visible = store.get('particles');
      for (const u of this.uplights || []) u.visible = true;
      if (this.groundFog) this.groundFog.visible = true;
      if (this.followSpot) this.followSpot.visible = true;
      if (this.ballSpots) this.ballSpots.visible = !this.projectorMode;
      for (const c of this.sideColumns || []) c.mesh.visible = true;
      if (this.ledMat) this.ledMat.uniforms.uIntensity.value = this._ledBaseIntensity ?? 1;
      for (const w of this.stackWashes || []) w.intensity = w.isDirectionalLight ? (w === this.stackWashes[0] ? 1.45 : 0.7) : 9;
      if (this.lightRig) this.lightRig.setLowEnd(false);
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
    this._dropPulse = 1;
    this._floorKick = Math.max(this._floorKick, 1);
    this._floorKick = 1;
    this._beatPulse = 1.4;
    for (const d of this.dancers) d.onDrop?.();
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
    this._dropPulse = Math.max(0, (this._dropPulse || 0) - dt * 0.9);

    const beat = this._beatPulse;
    const v = this.vibeDef || VIBES.neon;

    // --- LED wall (+ side screens in projector mode) ---
    const lu = this.ledMat.uniforms;
    lu.uTime.value = this._t;
    lu.uBass.value = this._bassAvg;
    lu.uMid.value = this._midAvg;
    lu.uTreble.value = this._trebleAvg;
    lu.uBeat.value = beat;
    lu.uDrop.value = this._dropPulse || 0;
    if (!store.get('lowEnd')) {
      lu.uIntensity.value = (this._ledBaseIntensity ?? 1) * (0.85 + this._bassAvg * 0.3);
    }
    if (this.screens) {
      for (const sc of this.screens) {
        if (!sc.mesh.visible) continue;
        const u = sc.mat.uniforms;
        u.uTime.value = this._t;
        u.uBass.value = this._bassAvg;
        u.uMid.value = this._midAvg;
        u.uTreble.value = this._trebleAvg;
        u.uBeat.value = beat;
        u.uIntensity.value = (this._ledBaseIntensity ?? 1) * (0.9 + this._bassAvg * 0.35 + this._floorKick * 0.4);
      }
    }

    // --- floor rings ---
    // In projector mode the centre column is left dark for the real DJ, so
    // the rings fade to a faint glow around their feet.
    const ringMul = this.projectorMode ? 0.28 : 1;
    const rs = 1 + this._bassAvg * 0.09 + beat * 0.07 + this._floorKick * 0.22;
    this.floorRing.scale.setScalar(rs * (this.projectorMode ? 0.72 : 1));
    this.ringMat.opacity = (0.24 + this._bassAvg * 0.4 + beat * 0.35) * ringMul;
    this.floorRing2.scale.setScalar(1 + this._midAvg * 0.1 + beat * 0.06 + this._floorKick * 0.14);
    this.ringMat2.opacity = (0.2 + this._midAvg * 0.36 + beat * 0.28) * ringMul;
    if (this.lightPoolMat) {
      const pm = this.projectorMode ? 0.15 : 1;
      this.lightPoolMat.opacity = (0.045 + this._bassAvg * 0.07 + beat * 0.045) * pm;
    }
    if (!this.projectorMode && this.crowd && this.crowd.visible) this._updateCrowd(this._t, this._bassAvg, beat);
    this._syncDancerAO();
    if (this.followSpot) {
      const lead = this.dancers[0];
      this.followSpot.position.set(lead ? lead.baseX : 0, 0.021, lead ? lead.baseZ : 0.75);
      this.followSpot.scale.setScalar(1 + this._bassAvg * 0.14 + beat * 0.10 + (this._dropPulse || 0) * 0.3);
      this.followSpotMat.opacity = (this.projectorMode ? 0.10 : 0.15) + this._bassAvg * 0.15 + beat * 0.12;
    }
    if (this.wallStripMat && this._wallStripBase) {
      this.wallStripMat.color.copy(this._wallStripBase).multiplyScalar(0.55 + this._bassAvg * 0.55 + beat * 0.45);
    }
    if (this._floorUniforms && !store.get('lowEnd')) {
      const reflBase = this.projectorMode ? 0.10 : 0.15;
      this._floorUniforms.uRefl.value = reflBase + this._bassAvg * 0.06 + beat * 0.05;
      const glintMul = this.projectorMode ? 0.25 : 1;
      this._floorUniforms.uGlint.value = (0.55 + this._bassAvg * 0.35 + beat * 0.45) * glintMul;
    }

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

    // --- haze breathing + slow drift (layered planes give parallax depth) ---
    for (let i = 0; i < this.haze.length; i++) {
      const h = this.haze[i];
      h.mat.opacity = h.baseOpacity * (0.55 + this._bassAvg * 1.2 + beat * 0.8);
      h.mesh.position.x = Math.sin(this._t * 0.08 + i * 2) * 1.6;
      h.mesh.position.y = 3.2 + Math.sin(this._t * 0.11 + i * 1.7) * 0.35;
      h.mesh.rotation.z = Math.sin(this._t * 0.05 + i) * 0.06;
    }

    // --- riser + barrier LED strips (vibe colour, bass/beat pulsed) ---
    if (this.uplightMat) this.uplightMat.opacity = 0.28 + this._bassAvg * 0.30 + beat * 0.26;
    for (const c of this.sideColumns || []) {
      const u = c.mat.uniforms;
      u.uTime.value = this._t;
      u.uBass.value = this._bassAvg;
      u.uBeat.value = beat;
      u.uDrop.value = this._dropPulse || 0;
    }
    if (this.cannonRingMat) {
      const dp = this._dropPulse || 0;
      this.cannonRingMat.opacity = Math.min(1, dp * 1.6);
      if (this._vibeCannonCol) this._vibeCannonRing = this._vibeCannonCol;
      for (const cn of this.cannons) {
        cn.group.position.y = cn.baseY + Math.max(0, dp * 0.12);
      }
    }
    if (this.ballSpotsMat) {
      const bu = this.ballSpotsMat.uniforms;
      bu.uTime.value = this._t;
      bu.uSparkle.value = 0.55 + this._bassAvg * 0.8 + beat * 0.9 + (this._dropPulse || 0) * 0.5;
    }
    if (this.mirrorBall) {
      this.mirrorBall.rotation.y += dt * 0.22;
      this.mirrorBall.position.y = 5.35 + Math.sin(this._t * 0.9) * 0.05;
      this.mirrorBall.scale.setScalar(1 + beat * 0.025);
      if (this.mirrorBallMat) this.mirrorBallMat.envMapIntensity = 2.0 + this._bassAvg * 0.9 + beat * 0.7;
      if (this.mirrorBallU) {
        this.mirrorBallU.uTime.value = this._t;
        this.mirrorBallU.uSparkle.value = 0.35 + this._bassAvg * 0.9 + beat * 1.1 + (this._dropPulse || 0) * 0.8;
      }
    }
    const edgePulse = 0.55 + this._bassAvg * 0.6 + beat * 0.5;
    if (this.riserLedMat) this.riserLedMat.color.copy(this._vibeRiserCol || (this._vibeRiserCol = new THREE.Color())).multiplyScalar(edgePulse);
    if (this.barrierLedMat) this.barrierLedMat.color.copy(this._vibeBarrierCol || (this._vibeBarrierCol = new THREE.Color())).multiplyScalar(0.5 + this._midAvg * 0.5 + beat * 0.45);

    // --- ground fog ---
    if (this.groundFogMat && this.groundFog.visible) {
      const gu = this.groundFogMat.uniforms;
      gu.uTime.value = this._t;
      gu.uOpacity.value = 0.055 + this._bassAvg * 0.08 + beat * 0.05;
      gu.uDrop.value = this._dropPulse || 0;
    }

    // --- particles ---
    if (this.particles && this.particles.visible) {
      const pu = this.particleMat.uniforms;
      pu.uTime.value = this._t;
      pu.uBass.value = this._bassAvg;
      pu.uBeat.value = beat;
      pu.uDrop.value = this._dropPulse || 0;
    }
    // confetti shows on drops (and for a few seconds while it drifts down)
    if (this.confetti) {
      const dropOn = (this._dropPulse || 0) > 0.02 && !store.get('lowEnd') && store.get('particles') !== false && !this.projectorMode;
      this.confetti.visible = dropOn;
      if (dropOn) {
        const cu = this.confettiMat.uniforms;
        cu.uTime.value = this._t;
        cu.uDrop.value = this._dropPulse || 0;
      }
    }

    // --- club light rig (moving heads / lasers / strobes) ---
    if (this.lightRig) {
      this.lightRig.update(dt, {
        bass: this._bassAvg, mid: this._midAvg, treble: this._trebleAvg,
        beat, beatPhase, playing,
      });
    }
    const wl = this.lightRig?.wash?.level ?? 1;
    const wash = this.lightRig?.wash;

    // --- lights ---
    if (this.keyLight) {
      if (wash) this.keyLight.color.copy(wash.key);
      this.keyLight.intensity = (55 + this._bassAvg * 70 + beat * 60) * wl;
      this.keyLight.position.x = Math.sin(this._t * 0.21) * 2.4;
    }
    if (this.fillLight) {
      if (wash) this.fillLight.color.copy(wash.fill);
      else this.fillLight.color.set(v.fill).lerp(new THREE.Color(v.accent), 0.3);
      this.fillLight.intensity = (8 + this._midAvg * 14 + beat * 12) * wl;
      this.fillLight.position.y = 5.4 + Math.sin(this._t * 0.7) * 0.4;
    }
    if (this.rimLight) {
      if (wash) this.rimLight.color.copy(wash.rim);
      this.rimLight.intensity = (7 + this._trebleAvg * 18 + beat * 12) * wl;
    }
    if (this.rimLight2) {
      if (wash) this.rimLight2.color.copy(wash.rim);
      this.rimLight2.intensity = (5 + this._bassAvg * 14 + beat * 10) * wl;
    }
    // front wash colour follows the light preset too (keeps speakers readable)
    if (wash && this.stackWashes?.length) {
      const key = this.stackWashes[0];
      key.color.copy(wash.key).lerp(_white, 0.72);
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
    this.lightRig?.dispose?.();
    for (const g of this._disposables) g?.dispose?.();
    this.scene.remove(this.group);
  }
}

const _white = new THREE.Color('#ffffff');
const _phoneBase = new THREE.Color('#cfe9ff');
const _phoneCol = new THREE.Color();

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
