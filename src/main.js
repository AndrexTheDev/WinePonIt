// WinePonIt — Interactive Dancehall Music Visualizer
// Bootstrap: renderer + scene + audio engine + camera director + post FX + UI.
import * as THREE from 'three';
import { AudioEngine } from './audio/AudioEngine.js';
import { store, loadLast, saveLast } from './state.js';
import { Stage } from './scene/Stage.js';
import { CameraDirector } from './scene/CameraDirector.js';
import { PostFX } from './scene/PostFX.js';
import { initUI } from './ui/controls.js';
import { Exporter } from './core/Exporter.js';

// ---------------------------------------------------------------------------
// Restore persisted settings (camera, effects, dancers, layout...)
// ---------------------------------------------------------------------------
loadLast();
// Low-end default only for touch/mobile devices; desktops start at full quality
// and drop down automatically if the frame rate can't hold up (see FPS guard).
const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
if (isMobileUA && store.get('lowEnd') !== true) {
  store.set('lowEnd', true);
}

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------
const canvas = document.getElementById('stage-canvas');
const app = document.getElementById('app');

let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !store.get('lowEnd'),
    powerPreference: 'high-performance',
    alpha: false,
    stencil: false,
  });
} catch (err) {
  document.getElementById('fatal').style.display = 'grid';
  document.getElementById('fatal').textContent = 'WebGL ist in diesem Browser nicht verfügbar: ' + err.message;
  throw err;
}

const pixelRatioCap = () => (store.get('lowEnd') ? 1 : Math.min(window.devicePixelRatio || 1, 2));
renderer.setPixelRatio(pixelRatioCap());
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = !store.get('lowEnd');
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// count draw calls cumulatively per frame (composer runs several passes)
renderer.info.autoReset = false;

// WebGL context loss handling (the concept doc asks for it to be tested)
let contextLost = false;
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  contextLost = true;
  document.getElementById('context-lost').style.display = 'grid';
});
canvas.addEventListener('webglcontextrestored', () => {
  contextLost = false;
  document.getElementById('context-lost').style.display = 'none';
  applySize();
});

// ---------------------------------------------------------------------------
// Scene + camera
// ---------------------------------------------------------------------------
const scene = new THREE.Scene();
scene.background = new THREE.Color('#07060f');
scene.fog = new THREE.FogExp2('#07060f', 0.012);

const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 200);
camera.position.set(0, 1.62, 6.8);

// Image-based lighting: a procedural *dark club* environment (black room with
// a few coloured emissive light strips) is PMREM-filtered into an env map, so
// the glossy cabinet lacquers, chrome dust caps and steel frames pick up
// coloured highlights instead of flat black — while the scene stays dark.
// (three r160 has no scene.environmentIntensity: the materials carry their own
// envMapIntensity — floor 0.4, cabinets 0.5/1.0/1.2, dancers 0.4.)
function makeClubEnvironment() {
  const env = new THREE.Scene();
  env.background = new THREE.Color('#05060c');
  const strip = (color, intensity, x, y, z, w, h) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide })
    );
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  // a handful of soft club light panels around the stage
  strip('#ff2d75', 2.2, -6, 5, 4, 3.5, 1.2);
  strip('#7a6cff', 2.0, 6, 6, 2, 4.0, 1.2);
  strip('#00e5ff', 1.6, 0, 7, -5, 5.0, 0.9);
  strip('#ffd166', 1.2, 2, 2.5, 7, 2.5, 0.8);
  strip('#ffffff', 0.7, 0, 8, 0, 7.0, 0.5);
  strip('#ff5c8f', 1.4, -7, 3, -3, 2.5, 0.8);
  return env;
}
const pmrem = new THREE.PMREMGenerator(renderer);
const envRT = pmrem.fromScene(makeClubEnvironment(), 0.04);
scene.environment = envRT.texture;
pmrem.dispose();

// ---------------------------------------------------------------------------
// Core systems
// ---------------------------------------------------------------------------
const audio = new AudioEngine();
const bus = audio.bus;

const stage = new Stage(scene, bus);
const cameraDirector = new CameraDirector(camera);
const postfx = new PostFX(renderer, scene, camera, cameraDirector);

// ---- bus wiring -----------------------------------------------------------
bus.on('beat', (e) => {
  stage.onBeat(e);
  cameraDirector.onBeat(e);
  postfx.onBeat(e);
});
bus.on('downbeat', (e) => {
  stage.onDownbeat(e);
  cameraDirector.onDownbeat(e);
});
bus.on('drop', (e) => {
  stage.onDrop(e);
  cameraDirector.onDrop(e);
  postfx.onDrop(e);
});
// club strobes flash the screen (film pass flash)
bus.on('strobe', (e) => {
  postfx.onStrobe?.(e);
});

// ---- settings that need to reach several systems --------------------------
const applyLowEnd = (on) => {
  renderer.setPixelRatio(pixelRatioCap());
  renderer.shadowMap.enabled = !on;
  scene.environment = on ? null : envRT.texture;
  postfx.enabled = !on;
  stage.refreshLayout();
  applySize();
};
store.subscribe('lowEnd', applyLowEnd);
applyLowEnd(store.get('lowEnd'));

// ---------------------------------------------------------------------------
// Resize
// ---------------------------------------------------------------------------
function applySize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(pixelRatioCap());
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  postfx.setSize(w, h);
}
window.addEventListener('resize', applySize);
applySize();

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------
const exporter = new Exporter(renderer, audio);
const ui = initUI({ audio, stage, cameraDirector, postfx, exporter });

// ---------------------------------------------------------------------------
// Render loop
// ---------------------------------------------------------------------------
// Automatic low-end fallback: if the live frame rate stays low after warm-up,
// switch to low-end once (the user can always re-enable full quality).
let slowTicks = 0;
let warmup = 0;
const perfGuard = { enabled: true };
function maybeDropToLowEnd(fps) {
  if (!perfGuard.enabled) return;
  if (store.get('lowEnd')) return;
  warmup++;
  if (warmup < 8) return; // ~4s warm-up (shader compile, first decode)
  if (fps < 26) slowTicks++;
  else slowTicks = Math.max(0, slowTicks - 1);
  if (slowTicks >= 5) {
    slowTicks = 0;
    store.set('lowEnd', true);
    ui?.toast?.('FPS niedrig – Low-End-Modus automatisch aktiviert.', 3200);
  }
}

let lastTime = performance.now();
let fpsAccum = 0;
let fpsFrames = 0;
let fpsValue = 60;

function frame(now) {
  requestAnimationFrame(frame);
  if (contextLost) return;

  const realDt = Math.max(0.0001, (now - lastTime) / 1000);
  const dt = Math.min(0.05, realDt);
  lastTime = now;

  // audio analysis (band levels + beat detection)
  audio.update();
  const playing = audio.mode === 'mic' || audio.isPlaying;

  // stage reacts to bands / beat phase
  const phase = audio.detector.bpm > 0 ? audio.detector.beatPhase : ((now / 1000) * 2) % 1;
  stage.update(dt, audio.bands, phase, playing);

  cameraDirector.update(dt, Math.min(realDt, 0.5));
  postfx.update(dt);

  renderer.info.reset();
  if (store.get('lowEnd')) {
    renderer.render(scene, camera);
  } else {
    // planar floor reflection into a half-res target, then the full pipeline
    stage.renderFloorReflection(renderer, camera);
    postfx.render();
  }
  exporter.afterRender();
  const drawCalls = renderer.info.render.calls;
  const triangles = renderer.info.render.triangles;

  // fps + hud
  fpsAccum += realDt;
  fpsFrames++;
  if (fpsAccum >= 0.5) {
    fpsValue = Math.round(fpsFrames / fpsAccum);
    fpsAccum = 0;
    fpsFrames = 0;
    maybeDropToLowEnd(fpsValue);
  }
  ui.tick({
    fps: fpsValue,
    bpm: audio.bpm,
    bands: audio.bands,
    playing,
    mode: audio.mode,
    fileName: audio.fileName,
    currentTime: audio.currentTime,
    duration: audio.duration,
    cameraName: cameraDirector.activeName,
    drawCalls,
    triangles,
  });
}

requestAnimationFrame(frame);

// autosave config on change (debounced)
let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveLast(), 400);
}
for (const key of Object.keys(store.state)) {
  if (key === 'playing' || key === 'source') continue;
  store.subscribe(key, scheduleSave);
}
window.addEventListener('beforeunload', () => saveLast());

// expose for debugging / console tinkering
window.__wineponit = { store, audio, stage, cameraDirector, postfx, renderer, scene, camera, ui, perfGuard, exporter };
