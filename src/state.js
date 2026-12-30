// Central reactive configuration store.
// UI writes here; scene modules read here. Simple get/set with subscriptions.

const DEFAULTS = {
  // ---- audio ----
  source: 'none', // 'none' | 'file' | 'mic'
  playing: false,
  volume: 0.9,

  // ---- analysis ----
  sensitivity: 1.0,

  // ---- camera ----
  camera: 'film', // film | phone | wide | close | topdown | dj | auto
  autoDirector: false,
  cutEvery: 4, // beats between auto cuts

  // ---- effects ----
  bloom: 0.68,
  chroma: 0.22,
  grain: 0.05,
  vignette: 0.55,
  dof: 0.0, // depth-of-field strength (film look)
  vibe: 'neon', // neon | sunset | ice | mono

  // ---- dancers ----
  dancerCount: 1,
  danceEnergy: 1.0,
  danceStyle: 'wine', // wine | bogle | williebounce | wackydip | skank | auto
  outfitColor: '#ff2d75',
  skinColor: '#c79a72',

  // ---- scene ----
  speakerLayout: 'classic', // classic | arena | symmetric | minimal | wall | backdrop
  // User-composed tower: array of {kind, scheme} bottom→top, or null = presets.
  // Persisted with the other settings (state.js saves the whole store).
  customTower: null,
  particles: true,
  // Cabinet finish override: auto = per-scheme (matte / gloss / steel from the
  // manifest), or force one look for every cabinet.
  cabFinish: 'auto', // auto | matte | gloss | steel

  // ---- club light rig ----
  lightPreset: 'club', // club | rave | laser | strobe | warm | off
  lightIntensity: 1.0,
  movingHeads: true,
  laser: true,

  // ---- projector / DJ-backdrop mode ----
  // Composes the scene as a 16:9 backdrop for a real DJ standing in front of
  // the projector: dark centre column, LED screens left + right, big towers
  // flanking them, dancers left + right.  HUD + panel hide themselves.
  projectorMode: false,

  // ---- effect strength ----
  coneKick: 1.0,   // speaker cone / cabinet animation intensity (0..2)
  cameraKick: 1.0, // beat / drop camera impulses (0..2)

  // ---- performance ----
  lowEnd: false,
};

export const CAMERA_PRESETS = ['film', 'phone', 'wide', 'close', 'topdown', 'dj', 'backdrop', 'auto'];
export const DANCE_STYLES = ['wine', 'bogle', 'williebounce', 'wackydip', 'skank', 'hype', 'gunfinger', 'spintrick', 'gunstep', 'auto'];
export const LAYOUTS = ['classic', 'arena', 'symmetric', 'minimal', 'wall', 'pro'];
export const TOWER_KINDS = ['sub18', 'kick15', 'scoop', 'mid15', 'mid12', 'mid_narrow', 'top12', 'line', 'horncab', 'hornrow', 'tweeter', 'tweeter_c', 'tweeter_r', 'bullet_cab', 'hornbanner', 'hornpair', 'mid_duo', 'sub2x2', 'hornbig', 'pro_top', 'pro_mid', 'air_top', 'air_bass', 'hyperfold', 'sub21', 'line_pro'];
export const VIBES = ['neon', 'sunset', 'ice', 'mono'];
export const LIGHT_PRESETS = ['club', 'rave', 'laser', 'strobe', 'warm', 'off'];
export const FINISHES = ['auto', 'matte', 'gloss', 'steel'];

class Store {
  constructor() {
    this.state = { ...DEFAULTS };
    this.subs = new Map();
  }

  get(key) {
    return this.state[key];
  }

  set(key, value) {
    if (this.state[key] === value) return;
    const prev = this.state[key];
    this.state[key] = value;
    const subs = this.subs.get(key);
    if (subs) for (const fn of subs) fn(value, prev);
  }

  // set many at once (used by preset load)
  patch(obj) {
    for (const [k, v] of Object.entries(obj)) this.set(k, v);
  }

  subscribe(key, fn) {
    if (!this.subs.has(key)) this.subs.set(key, new Set());
    this.subs.get(key).add(fn);
    return () => this.subs.get(key)?.delete(fn);
  }
}

export const store = new Store();

const LS_LAST = 'wineponit.last';
const LS_PRESETS = 'wineponit.presets';

export function saveLast() {
  try {
    localStorage.setItem(LS_LAST, JSON.stringify(store.state));
  } catch (_) {}
}

export function loadLast() {
  try {
    const raw = localStorage.getItem(LS_LAST);
    if (!raw) return;
    const obj = JSON.parse(raw);
    // only restore harmless UI/config values, never 'playing'
    const safe = { ...obj };
    delete safe.playing;
    delete safe.source;
    store.patch(safe);
  } catch (_) {}
}

export function saveNamedPreset(name) {
  try {
    const all = JSON.parse(localStorage.getItem(LS_PRESETS) || '{}');
    all[name] = { ...store.state };
    delete all[name].playing;
    delete all[name].source;
    localStorage.setItem(LS_PRESETS, JSON.stringify(all));
    return Object.keys(all);
  } catch (_) {
    return [];
  }
}

export function loadNamedPreset(name) {
  try {
    const all = JSON.parse(localStorage.getItem(LS_PRESETS) || '{}');
    if (all[name]) store.patch(all[name]);
  } catch (_) {}
}

export function listNamedPresets() {
  try {
    return Object.keys(JSON.parse(localStorage.getItem(LS_PRESETS) || '{}'));
  } catch (_) {
    return [];
  }
}
