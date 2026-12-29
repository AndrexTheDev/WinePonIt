# WinePonIt — Interactive Dancehall Visualizer

Browser-based live stage / VJ tool: a fullscreen 3D stage with speaker stacks, beat-reactive
dancers, swappable camera presets and film effects — all synced to whatever is playing on the
laptop or coming through the microphone.

Built for **Concept A (Live Stage / VJ-Modus)**: a DJ stands behind the decks, the visualizer
runs on a laptop and is beamed to a projector / second screen.

---

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
# or
npm run build && npm run preview   # http://localhost:4173
```

Open the URL in a desktop browser (Chrome/Edge/Firefox), allow audio playback, then:

1. **Datei laden** – pick an audio file (mp3/wav/ogg/m4a/flac) or drag it onto the page.
2. **Mikro** – listen to the room / DJ booth through the microphone instead.
3. Pick a camera preset, a vibe, add dancers, save a preset.

Everything is local: no audio leaves the browser.

---

## Features

### Audio input & analysis
- **File** – `<audio>` + `MediaElementSource`: the page plays the track, so sync is perfect.
- **Microphone** – `getUserMedia` with `echoCancellation`, `noiseSuppression` and
  `autoGainControl` forced **off** (as recommended in the concept doc). No monitoring to the
  speakers, so no feedback.
- **AudioWorklet** (`src/audio/analysis-worklet.js`) – off-main-thread analysis: one-pole
  bass/mid/treble filters, RMS level, onset envelope and an autocorrelation tempo estimate.
  Posts ~43 messages/second.
- **Fallback** – if the worklet can't load (older browsers, blocked module), the engine falls
  back to `AnalyserNode` FFT on the main thread.

### Beat detection (frame-rate independent)
`src/audio/BeatDetector.js` runs off the worklet's onset stream, so timing doesn't depend on
the render frame rate:
- Bass-energy + spectral-flux gate with an adaptive threshold scaled by **Sensitivität**.
- `MIN_GAP` de-bounce, overdue-beat fallback using the current BPM.
- **BPM** from the median inter-beat interval (worklet autocorrelation as backup).
- Emits `beat`, `downbeat` (every *Cut alle N* beats) and `drop` events on the bus.
- Beat phase (0..1) drives the dancers' choreography between beats.

### Stage (100% procedural Three.js, no external assets)
- **Speaker stacks**: stacked sub + mid + top cabinets with corner trims, plinth, instanced
  drivers (cone, ring, dust cap, horn) and instanced VU light columns. All driven by
  `InstancedMesh` matrices; cabinets are merged into one vertex-coloured geometry per stack.
  Two blueprints (`classic`, `arena`).
- **Layouts**: `classic`, `arena`, `symmetric`, `minimal` — rebuilt live from the panel.
- **Dancers (1–3)**: articulated figures (hips → torso → chest → neck → head, shoulders,
  elbows, hips, knees, feet, ponytail). Five choreographies:
  `wine`, `bogle`, `williebounce`, `wackydip`, `skank` plus `auto` (mix, rotates on downbeats).
  Cross-fade between styles on change; dancers react to bass, beat pulse and the
  **Energie** slider.
- **Set dressing**: LED wall (shader: EQ columns, scan sweep), truss + moving-head lamps with
  additive cones, haze layers, glowing dance-floor rings, additive dust particles, crowd
  silhouettes with phone lights, DJ booth with pulsing deck rings.
- **Vibes**: `neon`, `sunset`, `ice`, `mono` (CRT scanlines + mono palette) — recolour lights,
  LED wall, particles, decks and stack neon.

### Camera
Six presets + auto-director (`src/scene/CameraDirector.js`):

| Preset | Look |
|---|---|
| Film | slow push-in, 30° lens |
| Phone | handheld jitter, roll, beat zoom punch, 56° |
| Wide | establishing shot |
| Close | slow orbit around the centre dancer |
| Top-Down | hovering crane, slow rotation |
| DJ-POV | from behind the decks, looking over the booth at the dancers |
| Auto-Director | hard cuts between presets on `downbeat` / `drop` |

Preset changes blend smoothly (eased, real-time based so it stays correct at low frame rates).

### Effects (`src/scene/PostFX.js`, EffectComposer)
- **UnrealBloom** (linear HDR, before tone mapping)
- **ACES filmic tone mapping + sRGB** (OutputPass)
- **Film pass** (display space): chromatic aberration, film grain, vignette, flash on drops,
  optional letterbox (sunset) and CRT scanlines (mono)
- All amounts are panel sliders (Bloom, Chromatik, Filmkorn, Vignette)

### Performance / low-end
- **Low-End-Modus** (checkbox, or automatic): pixel ratio 1, no post-processing (direct render),
  no shadows, no lamp cones / haze / particles, 2 stacks max.
- **Auto-FPS guard**: after a ~4 s warm-up, if the average FPS stays below 26 the low-end mode
  switches on once (toast informs the user; it can be turned off again).
- Mobile UA starts in low-end mode.
- Draw-call batching via vertex colours + `InstancedMesh` (default scene: ~65 draw calls,
  ~18k triangles before the extra dressing).
- `webglcontextlost` / `webglcontextrestored` are handled with an overlay message.

### Persistence
- Settings auto-save to `localStorage` (`wineponit.last`), restored on next load.
- Named presets (`wineponit.presets`) with save/load in the panel.
- Stage layout is part of the saved state.

---

## Controls

| Key | Action |
|---|---|
| `1`–`7` | Camera: Film, Phone, Wide, Close, Top-Down, DJ-POV, Auto-Director |
| `Space` | Play / Pause the loaded file |
| `M` | Toggle microphone |
| `H` | Show / hide the control panel |
| `F` | Fullscreen |

Drag & drop an audio file anywhere on the page to load it.

---

## Project layout

```
index.html                  markup for HUD + control panel
src/main.js                 bootstrap, render loop, bus wiring, low-end guard
src/state.js                reactive store, defaults, localStorage presets
src/core/bus.js             tiny pub/sub
src/audio/AudioEngine.js    Web Audio graph, file + mic inputs, worklet wiring
src/audio/analysis-worklet.js  AudioWorkletProcessor (bands, flux, tempo)
src/audio/BeatDetector.js   beat/downbeat/drop detection, BPM
src/scene/Stage.js          world: floor, LED wall, truss, lamps, crowd, DJ booth, stacks, dancers
src/scene/SpeakerStack.js   procedural stack (merged cabinets + instanced drivers + VU)
src/scene/Dancer.js         articulated dancer + 5 dancehall choreographies
src/scene/CameraDirector.js 6 camera presets + auto director
src/scene/PostFX.js         bloom + film pass (chroma/grain/vignette/scanlines/letterbox)
src/ui/controls.js          panel bindings, HUD, beat visualizer, keyboard, drag & drop
src/ui/styles.css           dark glass VJ panel styling (responsive)
```

---

## Prototype boundaries / known limits

- All 3D content is **procedural** (no Mixamo characters, no GLB speaker models) — the
  concept's "real Mixamo/Dancehall characters + mocap retargeting" and "own GLB imports" are
  the stated next steps.
- No video export / MediaRecorder clip pipeline yet.
- Choreographies are pose functions, not mocap clips — they approximate the named moves.
- Mobile is usable via the mic + low-end mode but not optimised beyond that.
- Microphone input needs HTTPS or localhost (browser rule).
- Tempo/tempo-lock: BPM appears after ~2 s of consistent beat (worklet autocorrelation) or
  after 4 detected beats (median interval).

---

## Tech

- [Three.js](https://threejs.org) 0.160 (WebGL2) + its `EffectComposer` passes
  (`RenderPass`, `UnrealBloomPass`, `ShaderPass`, `OutputPass`)
- Web Audio API (`AudioContext`, `AudioWorkletNode`, `AnalyserNode`)
- [Vite](https://vitejs.dev) 5 — dev server on `0.0.0.0:5173` (accepts sandbox/preview hosts)
- No UI framework — plain modules + a small reactive store
