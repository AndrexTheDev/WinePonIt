// UI controller: binds the static HTML panel to the store / audio engine,
// and drives the HUD + beat visualizer from the render loop (via ui.tick).
import { extractDominantColours, suggestSchemes, rgbToHex } from './refPalette.js';
import {
  store,
  CAMERA_PRESETS,
  DANCE_STYLES,
  LAYOUTS,
  VIBES,
  LIGHT_PRESETS,
  FINISHES,
  saveNamedPreset,
  loadNamedPreset,
  listNamedPresets,
  TOWER_KINDS,
} from '../state.js';

const $ = (id) => document.getElementById(id);

const CAMERA_LABELS = {
  film: 'Film',
  phone: 'Phone',
  wide: 'Wide',
  close: 'Close',
  topdown: 'Top-Down',
  backdrop: 'Projektor',
  auto: 'Auto-Director',
};
const STYLE_LABELS = {
  wine: 'Wine',
  bogle: 'Bogle',
  williebounce: 'Willie Bounce',
  wackydip: 'Wacky Dip',
  skank: 'Skank',
  hype: 'Hype',
  gunfinger: 'Gun Finger',
  spintrick: 'Spin Trick',
  gunstep: 'Gun Step',
  auto: 'Auto (Mix)',
};
const VIBE_LABELS = { neon: 'Neon', sunset: 'Sunset', ice: 'Ice', mono: 'Mono/CRT' };
const LAYOUT_LABELS = {
  classic: 'Classic', arena: 'Yard', symmetric: 'Symmetric', minimal: 'Minimal', wall: 'Wall',
  pro: 'Profi-Türme',
};
const LIGHT_LABELS = {
  club: 'Club', rave: 'Rave', laser: 'Laser', strobe: 'Strobe', warm: 'Warm', off: 'Aus',
};
const FINISH_LABELS = { auto: 'Auto (Schema)', matte: 'Matt', gloss: 'Hochglanz', steel: 'Stahl' };

function fmtTime(s) {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}

let toastTimer = null;
export function toast(msg, ms = 2200) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), ms);
}

export function initUI({ audio, stage, cameraDirector, postfx, exporter }) {
  // =========================================================================
  // Generic bindings
  // =========================================================================
  const bindRange = (id, key, fmt) => {
    const el = $(id);
    if (!el) return;
    const label = $(`${id}-val`);
    el.value = store.get(key);
    if (label && fmt) label.textContent = fmt(store.get(key));
    el.addEventListener('input', () => {
      const v = parseFloat(el.value);
      store.set(key, v);
      if (label && fmt) label.textContent = fmt(v);
    });
    store.subscribe(key, (v) => {
      if (parseFloat(el.value) !== v) el.value = v;
      if (label && fmt) label.textContent = fmt(v);
    });
  };

  const bindCheck = (id, key) => {
    const el = $(id);
    if (!el) return;
    el.checked = !!store.get(key);
    el.addEventListener('change', () => store.set(key, el.checked));
    store.subscribe(key, (v) => { el.checked = !!v; });
  };

  const bindColor = (id, key) => {
    const el = $(id);
    if (!el) return;
    el.value = store.get(key);
    el.addEventListener('input', () => store.set(key, el.value));
    store.subscribe(key, (v) => { if (v) el.value = v; });
  };

  const buildChips = (containerId, values, labels, key, onChange) => {
    const box = $(containerId);
    if (!box) return;
    box.innerHTML = '';
    const btns = new Map();
    for (const v of values) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = labels[v] || v;
      b.dataset.val = v;
      b.addEventListener('click', () => {
        store.set(key, v);
        if (onChange) onChange(v);
      });
      box.appendChild(b);
      btns.set(v, b);
    }
    const sync = (cur) => {
      for (const [v, b] of btns) b.classList.toggle('active', v === cur);
    };
    sync(store.get(key));
    store.subscribe(key, sync);
  };

  // =========================================================================
  // Audio section
  // =========================================================================
  const fileInput = $('file-input');
  const btnPlay = $('btn-play');
  const btnStop = $('btn-stop');
  const btnMic = $('btn-mic');
  const seek = $('seek');
  const timeLabel = $('time');
  const volEl = $('volume');

  const loadFile = async (file) => {
    if (!file) return;
    if (!file.type.startsWith('audio/') && !/\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(file.name)) {
      toast('Bitte eine Audiodatei wählen.');
      return;
    }
    try {
      await audio.loadFile(file);
      store.set('source', 'file');
      store.set('playing', true);
      await audio.play();
      toast(`Track geladen: ${file.name}`);
      syncAudioButtons();
    } catch (err) {
      toast('Datei konnte nicht geladen werden: ' + (err?.message || err), 3200);
    }
  };

  fileInput?.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    if (f) loadFile(f);
    fileInput.value = '';
  });

  const syncAudioButtons = () => {
    const playing = audio.mode === 'file' && audio.isPlaying;
    if (btnPlay) {
      btnPlay.textContent = playing ? '⏸ Pause' : '▶ Play';
      btnPlay.disabled = audio.mode !== 'file';
    }
    const micOn = audio.mode === 'mic';
    btnMic?.classList.toggle('active', micOn);
    if (btnMic) btnMic.textContent = micOn ? 'Mikro ●' : 'Mikro';
  };

  btnPlay?.addEventListener('click', async () => {
    if (audio.mode !== 'file') {
      toast('Erst eine Datei laden.');
      return;
    }
    if (audio.isPlaying) audio.pause();
    else await audio.play();
    store.set('playing', audio.isPlaying);
    syncAudioButtons();
  });

  btnStop?.addEventListener('click', () => {
    audio.pause();
    audio.seek(0);
    store.set('playing', false);
    syncAudioButtons();
  });

  btnMic?.addEventListener('click', async () => {
    if (audio.mode === 'mic') {
      // toggle off
      audio._stopMic();
      audio.mode = null;
      store.set('source', 'none');
      syncAudioButtons();
      toast('Mikrofon aus');
      return;
    }
    try {
      if (audio.isPlaying) audio.pause();
      await audio.useMic();
      store.set('source', 'mic');
      store.set('playing', true);
      syncAudioButtons();
      toast('Mikrofon aktiv – lass die Anlage hören.', 2600);
    } catch (err) {
      toast('Mikrofon-Zugriff verweigert oder nicht verfügbar.', 3200);
    }
  });

  seek?.addEventListener('input', () => {
    const d = audio.duration;
    if (d > 0) audio.seek((parseFloat(seek.value) / 1000) * d);
  });

  volEl?.addEventListener('input', () => {
    const v = parseFloat(volEl.value);
    store.set('volume', v);
    audio.setVolume(v);
    const l = $('volume-val');
    if (l) l.textContent = `${Math.round(v * 100)}%`;
  });
  if (volEl) {
    volEl.value = store.get('volume');
    audio.setVolume(store.get('volume'));
    const l = $('volume-val');
    if (l) l.textContent = `${Math.round(store.get('volume') * 100)}%`;
  }

  bindRange('sensitivity', 'sensitivity', (v) => v.toFixed(2));

  // Drag & drop audio onto the stage
  const dropEl = $('drop-indicator');
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) {
      dragDepth++;
      dropEl?.classList.add('on');
    }
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('dragleave', (e) => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropEl?.classList.remove('on');
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropEl?.classList.remove('on');
    const f = e.dataTransfer?.files?.[0];
    if (f) loadFile(f);
  });

  // =========================================================================
  // Camera
  // =========================================================================
  const camLabels = { ...CAMERA_LABELS };
  buildChips('camera-buttons', CAMERA_PRESETS, camLabels, 'camera', (v) => {
    cameraDirector.setPreset(v);
  });
  bindRange('cutEvery', 'cutEvery', (v) => `${Math.round(v)} Beats`);

  // =========================================================================
  // Effects & vibe
  // =========================================================================
  buildChips('vibe-buttons', VIBES, VIBE_LABELS, 'vibe');
  bindRange('bloom', 'bloom', (v) => v.toFixed(2));
  bindRange('chroma', 'chroma', (v) => v.toFixed(2));
  bindRange('grain', 'grain', (v) => v.toFixed(3));
  bindRange('vignette', 'vignette', (v) => v.toFixed(2));
  bindRange('dof', 'dof', (v) => v.toFixed(2));
  bindRange('cameraKick', 'cameraKick', (v) => v.toFixed(2));
  bindRange('coneKick', 'coneKick', (v) => v.toFixed(2));

  // =========================================================================
  // Club light rig
  // =========================================================================
  buildChips('lightPreset-buttons', LIGHT_PRESETS || ['club', 'rave', 'laser', 'strobe', 'warm', 'off'],
    LIGHT_LABELS, 'lightPreset');
  bindRange('lightIntensity', 'lightIntensity', (v) => v.toFixed(2));
  bindCheck('movingHeads', 'movingHeads');
  bindCheck('laser', 'laser');

  // =========================================================================
  // Dancers
  // =========================================================================
  const segBox = $('dancerCount-seg');
  if (segBox) {
    const btns = [...segBox.querySelectorAll('button')];
    const sync = (cur) => btns.forEach((b) => b.classList.toggle('active', parseInt(b.dataset.val, 10) === cur));
    btns.forEach((b) => b.addEventListener('click', () => store.set('dancerCount', parseInt(b.dataset.val, 10))));
    sync(store.get('dancerCount'));
    store.subscribe('dancerCount', sync);
  }

  const styleSel = $('danceStyle');
  if (styleSel) {
    for (const s of DANCE_STYLES) {
      const o = document.createElement('option');
      o.value = s;
      o.textContent = STYLE_LABELS[s] || s;
      styleSel.appendChild(o);
    }
    styleSel.value = store.get('danceStyle');
    styleSel.addEventListener('change', () => store.set('danceStyle', styleSel.value));
    store.subscribe('danceStyle', (v) => { styleSel.value = v; });
  }
  bindRange('danceEnergy', 'danceEnergy', (v) => v.toFixed(2));
  bindColor('outfitColor', 'outfitColor');
  bindColor('skinColor', 'skinColor');

  // =========================================================================
  // Stage
  // =========================================================================
  buildChips('speakerLayout-buttons', LAYOUTS, LAYOUT_LABELS, 'speakerLayout');
  buildChips('cabFinish-buttons', FINISHES || ['auto', 'matte', 'gloss', 'steel'],
    FINISH_LABELS, 'cabFinish');

  // ---- projector / DJ-backdrop mode ----
  const projEl = $('projectorMode');
  const applyProjectorClass = (on) => {
    document.body.classList.toggle('projector', !!on);
    const p = $('panel');
    if (p) {
      p.classList.remove('peek');
      if (on) p.classList.add('hidden');
      else p.classList.remove('hidden');
    }
  };
  if (projEl) {
    projEl.checked = !!store.get('projectorMode');
    projEl.addEventListener('change', () => {
      store.set('projectorMode', projEl.checked);
      toast(projEl.checked ? 'Projektor-Modus an – H zeigt das Panel' : 'Projektor-Modus aus');
    });
    store.subscribe('projectorMode', (v) => {
      projEl.checked = !!v;
      applyProjectorClass(v);
    });
    applyProjectorClass(store.get('projectorMode'));
  }

  // ---- tower builder: compose a custom stack bottom→top (state.customTower) ----
  const towerKind = $('towerKind');
  const towerScheme = $('towerScheme');
  const towerPreview = $('towerPreview');
  const TOWER_KIND_LABELS = {
    sub18: '18″ Sub', kick15: '15″ Kick', scoop: 'Scoop', mid15: '15″ Mid', mid12: '12″ Mid',
    mid_narrow: '12″ Mid (schmal)', top12: 'Top (Horn+10″)', line: 'Line-Array',
    horncab: 'Horn (groß)', hornrow: 'Horn-Reihe (3×)', tweeter: 'Tweeter 4-Pack',
    tweeter_c: 'Capsule 3er', tweeter_r: 'Rundhorn', bullet_cab: 'Bullet-Paar',
    hornbanner: 'Banner-Horn', hornpair: 'Doppel-Horn', mid_duo: '12″ Duo-Mid (hoch)', sub2x2: '18″ Stadium-Sub', hornbig: 'Großes Quadrat-Horn',
    pro_top: 'Profi-Horn-Top (3-Wege)', pro_mid: 'Profi-Horn-Mid', air_top: 'Air-Top (Konus-Hörner)',
    air_bass: 'Air-Bass (2×15″)', hyperfold: 'Hyperfold-Bass', sub21: '21″ Sub', line_pro: 'Line-Array-Element',
  };
  const TOWER_SCHEME_LABELS = {
    rasta: 'Rasta', rasta_g: 'Rasta Grün', rasta_y: 'Rasta Dunkel', gold: 'Gold/Bernstein',
    amber: 'Bernstein/Grün', comic: 'Comic (Gelb/Grün)', black: 'Schwarz', wood: 'Holz',
    ice: 'Ice', mono: 'Mono', yard_r: 'Yard Rot', yard_g: 'Yard Grün',
    gl_red: 'Hochglanz Rot', gl_green: 'Hochglanz Grün', gl_blue: 'Hochglanz Blau',
    gl_violet: 'Hochglanz Violett', gl_orange: 'Hochglanz Orange', gl_teal: 'Hochglanz Türkis',
    gl_white: 'Hochglanz Weiß', gl_black: 'Hochglanz Schwarz', steel: 'Stahl',
  };
  const renderTower = () => {
    const tw = store.get('customTower') || [];
    if (towerPreview) {
      towerPreview.textContent = tw.length
        ? tw.map((l) => `${TOWER_KIND_LABELS[l.kind] || l.kind} · ${TOWER_SCHEME_LABELS[l.scheme] || l.scheme}`).join('  ↑  ')
        : 'Preset-Türme aktiv — füge Ebenen hinzu für einen eigenen Turm.';
    }
  };
  if (towerKind && towerScheme) {
    for (const k of TOWER_KINDS) {
      const o = document.createElement('option');
      o.value = k;
      o.textContent = TOWER_KIND_LABELS[k] || k;
      towerKind.appendChild(o);
    }
    const schemes = ['rasta', 'rasta_g', 'rasta_y', 'gold', 'amber', 'comic', 'comic_g', 'comic_r', 'black', 'wood', 'ice', 'mono', 'yard_r', 'yard_g', 'yard_k', 'yard_m', 'blacktop', 'top_r', 'top_g', 'top_k', 'top_rh', 'top_c', 'comic_v', 'comic_sub', 'horn_r', 'horn_g', 'gl_red', 'gl_green', 'gl_blue', 'gl_violet', 'gl_orange', 'gl_teal', 'gl_white', 'gl_black', 'steel'];
    for (const sc of schemes) {
      const o = document.createElement('option');
      o.value = sc;
      o.textContent = TOWER_SCHEME_LABELS[sc] || sc;
      towerScheme.appendChild(o);
    }
    $('towerAdd')?.addEventListener('click', () => {
      const tw = (store.get('customTower') || []).slice();
      tw.push({ kind: towerKind.value, scheme: towerScheme.value });
      store.set('customTower', tw);
      toast('Ebene hinzugefügt');
    });
    $('towerUndo')?.addEventListener('click', () => {
      const tw = (store.get('customTower') || []).slice();
      if (!tw.length) return;
      tw.pop();
      store.set('customTower', tw.length ? tw : null);
    });
    $('towerReset')?.addEventListener('click', () => {
      store.set('customTower', null);
      toast('Turm zurückgesetzt');
    });
    store.subscribe('customTower', renderTower);
    renderTower();
  }

  // ---- export: PNG snapshot + WebM clip (v18) ----
  const btnSnap = $('btn-snap');
  const btnRec = $('btn-rec');
  if (btnSnap && exporter) {
    btnSnap.addEventListener('click', () => {
      exporter.requestSnapshot();
      toast('Snapshot gespeichert');
    });
  }
  if (btnRec && exporter) {
    if (!exporter.canRecord()) {
      btnRec.disabled = true;
      btnRec.title = 'MediaRecorder / captureStream nicht verfügbar';
    }
    const syncRec = (on) => {
      btnRec.textContent = on ? '■ Aufnahme stoppen' : 'Clip aufnehmen';
      btnRec.classList.toggle('active', !!on);
      toast(on ? 'Aufnahme läuft' : 'Clip gespeichert');
    };
    exporter.onStateChange(syncRec);
    btnRec.addEventListener('click', () => {
      if (exporter.recording) exporter.stop();
      else if (!exporter.start()) toast('Aufnahme nicht verfügbar');
    });
  }

  // ---- reference image → tower palette (v17) ----
  const refInput = $('towerRefInput');
  const refOut = $('towerRefOut');
  const refApply = $('towerRefApply');
  let refSuggest = [];
  const refSchemes = () => stage?.library?.manifest?.schemes || {};
  refInput?.addEventListener('change', () => {
    const f = refInput.files && refInput.files[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const cols = extractDominantColours(img, { maxColours: 3 });
      refSuggest = suggestSchemes(cols, refSchemes(), 3);
      if (refOut) {
        refOut.innerHTML = '';
        cols.forEach((c, i) => {
          const hex = rgbToHex(c);
          const chip = document.createElement('span');
          chip.className = 'ref-swatch';
          chip.style.background = hex;
          chip.title = hex;
          refOut.appendChild(chip);
          const lab = document.createElement('span');
          lab.textContent = `${hex} → ${refSuggest[i] || '–'}${i < cols.length - 1 ? '  ·  ' : ''}`;
          refOut.appendChild(lab);
        });
        if (!cols.length) refOut.textContent = 'Keine Farben erkannt (Bild zu dunkel?).';
      }
      if (refApply) refApply.disabled = !refSuggest.length;
      if (refSuggest.length) toast('Palette erkannt: ' + refSuggest.join(', '));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      toast('Bild konnte nicht gelesen werden.');
    };
    img.src = url;
  });
  refApply?.addEventListener('click', () => {
    if (!refSuggest.length) return;
    const tw = store.get('customTower') || [];
    if (tw.length) {
      const next = tw.map((l, i) => ({ ...l, scheme: refSuggest[i % refSuggest.length] }));
      store.set('customTower', next);
      toast('Turm-Palette übernommen');
    } else if (towerScheme) {
      towerScheme.value = refSuggest[0];
      toast('Farbe gesetzt: ' + refSuggest[0]);
    }
  });
  bindCheck('particles', 'particles');
  const lowEndEl = $('lowEnd');
  if (lowEndEl) {
    lowEndEl.checked = !!store.get('lowEnd');
    lowEndEl.addEventListener('change', () => {
      store.set('lowEnd', lowEndEl.checked);
      toast(lowEndEl.checked ? 'Low-End-Modus an' : 'Low-End-Modus aus');
    });
    store.subscribe('lowEnd', (v) => { lowEndEl.checked = !!v; });
  }

  // =========================================================================
  // Presets
  // =========================================================================
  const presetList = $('preset-list');
  const presetName = $('preset-name');
  const refreshPresets = () => {
    if (!presetList) return;
    const names = listNamedPresets();
    presetList.innerHTML = '';
    if (!names.length) {
      const o = document.createElement('option');
      o.value = '';
      o.textContent = '— keine Presets —';
      presetList.appendChild(o);
      return;
    }
    for (const n of names) {
      const o = document.createElement('option');
      o.value = n;
      o.textContent = n;
      presetList.appendChild(o);
    }
  };
  refreshPresets();

  $('btn-preset-save')?.addEventListener('click', () => {
    const name = (presetName?.value || '').trim();
    if (!name) {
      toast('Bitte einen Preset-Namen eingeben.');
      return;
    }
    saveNamedPreset(name);
    refreshPresets();
    if (presetList) presetList.value = name;
    toast(`Preset "${name}" gespeichert.`);
  });

  $('btn-preset-load')?.addEventListener('click', () => {
    const name = presetList?.value;
    if (!name) {
      toast('Kein Preset vorhanden.');
      return;
    }
    loadNamedPreset(name);
    cameraDirector.setPreset(store.get('camera'));
    audio.setVolume(store.get('volume'));
    stage._buildLayout(stage._layoutName ? stage._layoutName() : (store.get('speakerLayout') || 'classic'));
    toast(`Preset "${name}" geladen.`);
  });

  // =========================================================================
  // Panel toggle + keyboard shortcuts
  // =========================================================================
  const panel = $('panel');
  const togglePanel = () => {
    if (document.body.classList.contains('projector')) {
      // projector mode: the panel slides in as a temporary peek overlay
      panel?.classList.toggle('peek');
      document.body.classList.add('ui-visible');
    } else {
      panel?.classList.toggle('hidden');
    }
  };
  $('btn-toggle-panel')?.addEventListener('click', togglePanel);
  // show the cursor briefly when the mouse moves in projector mode
  let uiHideTimer = null;
  window.addEventListener('mousemove', () => {
    if (!document.body.classList.contains('projector')) return;
    document.body.classList.add('ui-visible');
    clearTimeout(uiHideTimer);
    uiHideTimer = setTimeout(() => document.body.classList.remove('ui-visible'), 1600);
  });

  window.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === 'h') {
      togglePanel();
    } else if (key === ' ') {
      e.preventDefault();
      btnPlay?.click();
    } else if (key === 'm') {
      btnMic?.click();
    } else if (key === 'f') {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
      else document.exitFullscreen?.();
    } else if (key === 'p') {
      store.set('projectorMode', !store.get('projectorMode'));
    } else if (key >= '1' && key <= '7') {
      const idx = parseInt(key, 10) - 1;
      const preset = CAMERA_PRESETS[idx];
      if (preset) {
        store.set('camera', preset);
        cameraDirector.setPreset(preset);
      }
    }
  });

  // =========================================================================
  // HUD ticking
  // =========================================================================
  const hudSource = $('hud-source');
  const hudFile = $('hud-filename');
  const hudBpm = $('hud-bpm');
  const hudCam = $('hud-cam');
  const hudFps = $('hud-fps');
  const barBass = $('bar-bass');
  const barMid = $('bar-mid');
  const barTreble = $('bar-treble');
  const beatDot = $('beat-dot');

  // bpm/pulse smoothing state
  let smoothBass = 0, smoothMid = 0, smoothTreble = 0;
  let beatFlash = 0;
  let seekDragging = false;
  seek?.addEventListener('pointerdown', () => { seekDragging = true; });
  seek?.addEventListener('pointerup', () => { seekDragging = false; });
  audio.bus.on('beat', () => { beatFlash = 1; });

  let lastSeekSync = 0;
  const tick = (info) => {
    // source pill
    if (hudSource) {
      const mode = info.mode;
      hudSource.textContent = mode === 'file' ? 'Datei' : mode === 'mic' ? 'Mikro' : 'kein Audio';
      hudSource.classList.toggle('live', mode === 'file' && info.playing);
      hudSource.classList.toggle('mic', mode === 'mic');
    }
    if (hudFile) {
      if (info.mode === 'mic') hudFile.textContent = 'Mikrofon-Eingang';
      else if (info.mode === 'file') hudFile.textContent = info.fileName || 'track';
      else hudFile.textContent = 'Datei laden oder Mikro nutzen';
    }
    if (hudBpm) hudBpm.textContent = info.bpm > 0 ? Math.round(info.bpm) : '—';
    if (hudCam) hudCam.textContent = CAMERA_LABELS[info.cameraName] || info.cameraName || '—';
    if (hudFps) hudFps.textContent = info.fps;

    // beat visualizer bars
    const b = info.bands;
    smoothBass += (b.bass - smoothBass) * 0.35;
    smoothMid += (b.mid - smoothMid) * 0.35;
    smoothTreble += (b.treble - smoothTreble) * 0.35;
    if (barBass) barBass.style.transform = `scaleY(${Math.max(0.05, Math.min(1, smoothBass * 1.25))})`;
    if (barMid) barMid.style.transform = `scaleY(${Math.max(0.05, Math.min(1, smoothMid * 1.4))})`;
    if (barTreble) barTreble.style.transform = `scaleY(${Math.max(0.05, Math.min(1, smoothTreble * 1.7))})`;
    beatFlash *= 0.9;
    if (beatDot) beatDot.classList.toggle('on', beatFlash > 0.25);

    // seek + time
    if (timeLabel) timeLabel.textContent = `${fmtTime(info.currentTime)} / ${fmtTime(info.duration)}`;
    if (seek && !seekDragging && info.duration > 0 && performance.now() - lastSeekSync > 120) {
      lastSeekSync = performance.now();
      seek.value = String(Math.round((info.currentTime / info.duration) * 1000));
    }
    // keep play button label in sync if the audio element ends/starts outside our handlers
    syncAudioButtonsThrottled();
  };

  let lastBtnSync = 0;
  const syncAudioButtonsThrottled = () => {
    const now = performance.now();
    if (now - lastBtnSync > 300) {
      lastBtnSync = now;
      syncAudioButtons();
    }
  };

  syncAudioButtons();

  return { tick, toast, loadFile };
}
