# Research: Blender → GLB speaker cabinets & CC0 animation sources

_Phase 2 research log — everything here is verified in this repo (paths, scripts,
measured numbers), not copied from marketing pages._

## 1. From reference illustrations to 3D cabinets

The three reference images (dancehall sound-system towers) share a clear design
grammar. Extracted via palette sampling + visual study (`tools/blender/cabgen.py`
encodes it as parameters):

| Element | Reference | Implementation |
|---|---|---|
| **Colour blocking** | vertical red/yellow/green panels (rasta), gold bands, black cabs, navy/cream comic variant | `SCHEMES` in `cabgen.py` (v5, 26): `rasta`, `rasta_g`, `rasta_y`, `gold`, `amber`, `comic`, `black`, `wood`, `ice`, `mono`, `yard_r`, `yard_g`, `yard_k`, `yard_m`, `comic_g`, `comic_r`, `blacktop`, `top_r`, `top_g`, `top_k`, `top_rh`, `top_c`, `comic_v`, `comic_sub`, `horn_r`, `horn_g`. Pattern modes `v` (vertical stripes), `h` (horizontal), `diag` (diagonal band, polygon-clipped), `n` (plain). |
| **Woofers** | 18″/15″ cones with visible surround, ribbed look, gold or white dust caps, 4–6 screws | `build_driver()`: flat basket ring + screws + dark rubber surround torus + closed cone funnel + dust-cap dome. Caps: `cap_gold`, `cap_white`, `cap_silver`. |
| **Horns / tweeters** | square horn mouths with darker throat, 4-small-tweeter packs | `horn_sq` (0.46×0.17 m), `horn_rect` (0.72×0.30), `horn_line`; `tweeter` (4 per cab in the `tweeter` kind). Horn walls use `ring_quads` (outer mouth → throat, double shell). |
| **Bass-reflex ports** | slotted ports under the big sub, round ports on the kick | `port_slot` (recessed rectangular tunnel), `port_round` (flange annulus + dark tube). |
| **Hardware** | steel corner protectors, side & top recessed handles, input plates with coloured jacks | `corner_caps`, `handle_side`, `handle_top`, `input_plate` (red/yellow/green RCA-style jacks). |
| **Seams / outlines** | bold black seam lines around baffles (comic style) | `seam_lines` (4 thin plates on the baffle edges). |
| **LED accents** | glowing rim around cones / LED bar | Separate `glow` solid exported as a second mesh using the shared emissive material; per-driver `ring` part too. |

Colours measured from the reference JPEGs: bg `#f0f0f0`/`#f0f0d8`, black
`#181818`/`#303030`, red `#901818`/`#781818`, green `#306030`/`#184818`,
gold `#a87818`/`#c09018`/`#f0c000`, grey `#a8a8a8`/`#484848` → linearised in `C`.

### Reference grammar (v2 — exact reading of the three reference images)

The phase-3 rewrite is driven by zoom crops of all three references. Everything
below is implemented in `tools/blender/cabgen.py` (`C`, `SCHEMES`, `KINDS`,
`DRIVERS`, `baffle_blocks`, hardware helpers) and assembled by
`tools/blender/assemble.py` (`STACKS`).

**A — painterly yard tower (hero reference).** Sub cab (1.16 × 0.94 m):
baffle split into *red left column* (rocker switch, 3-LED bar, input plate with
green/red/yellow jacks) | *thin green strip* | *large yellow driver panel*
holding the 18″ driver (dark rubber surround, 4 ear bolts, **gold dome cap**);
green/red strips above and below the yellow panel; green body sides; **grey
ball corners with bolts** wrapping front + side + top; recessed side handles;
yellow+red speaker cables hanging from the lower right. Mid cabs repeat the
green/yellow split with a horizontal rasta stripe block and a smaller driver +
round port. Top cluster: dark cabs with a small horizontal rasta stripe block
top-right; **tweeter cubes** combine square green/gold throats, a round
gold-ring horn (`horn_round`) and silver bullets. 13 kinds cover this exactly:
`sub18`, `kick15`, `scoop`, `mid15`, `mid12`, `mid_narrow`, `top12`, `line`,
`horncab`, `tweeter` (4-pack), `tweeter_r` (single round horn), `bullet_cab`
(bullet pair), `hornbanner` (wide banner horn).

**B — comic style.** Cream background `#f7f6e4`; yellow driver panel with a
green frame; a 2×2 **cross-braced port bay** directly below the driver; horns
with yellow/gold frames; hanging cables. Encoded as scheme `comic` (yellow
panel, green frame, green port frame) and `port_braced` for the braced bay.

**C — flat vector twin-sub wall.** Symmetric twin stacks: red/green outer
columns, yellow driver panels, **rasta diagonal corner flashes** (`rasta_flash`),
white dash-arc surrounds, dim gold cone field, **two perforated mesh round
ports flanking the driver** (`port_round_v2(..., perforated=True)`), **2×2
rectangular scoop ports with cross braces below** (`port_scoop`, `port_braced`),
grey corner brackets, a symmetric 4-mid row (`mid_narrow` ×4), horn-cube rows in
grey/black/red/green, yellow-black rasta striped caps. Encoded as schemes
`yard_r` / `yard_g` (body red/green, `amber_red`/`amber_green` layouts, white
dust caps) plus the `symmetric` stack preset (twin `scoop` → 4× `mid_narrow` →
2× `horncab` → 2× `tweeter` → `tweeter`).

**Colour palette** (hand-picked sRGB, linearised in `C`): rasta red `#b3261e`,
yellow `#f0c020`, green `#2f7d3f`, red-dark `#8a1a14`, green-dark `#1e5529`,
gold `#e0a81e`, amber `#c8860f`, cone `#2a2c34`, cone-light `#3c3f4a`, panel
greys `#8f9299`/`#5a5d66`, metal `#b8bcc4`, metal-light `#d8dce4`, black
`#14151a`, black-2 `#1f2128`, wood, seam `#0c0d10`.

**Stack presets (v2, 10)** in `manifest.stacks`, each a list of levels where a
level is one cabinet or a row of `(kind, x)` items so twin subs / 4-mid rows are
first-class: `soundsystem` (3.84 m, 6 cabs), `dub` (4.58 m, 6), `festival`
(3.38 m, 6), `rasta` (3.68 m, 7), `bank` (2.90 m, 4), `club` (1.38 m, 2),
`scoop` (2.64 m, 4), `yard` (3.36 m, 12 cabs in 6 levels, ref A), `symmetric` (3.00 m, 13 cabs, ref C),
`wall` (2.58 m, 10 cabs, ref B). `LAYOUTS` in `src/scene/Stage.js` maps the five
stage layouts to them: `classic` (soundsystem+dub), `arena` (yard+festival),
`symmetric` (symmetric), `minimal` (bank), `wall` (wall+scoop).

### v3 gap analysis (references re-checked crop by crop)

A second pass against the zoom crops found one structural bug and several
missing reference elements; all are fixed in `cabgen.py`:

* **Driver cones were hidden.** Cabinets were a solid box with the baffle
  painted on; the cone shell sits ~1 cm behind the baffle plane, so only the
  frame ring showed. Cabinets are now a real cavity (22 mm side/top/bottom
  walls, back plate, dark inner backing) and every driver opening is punched
  out of the colour blocks: rectangular holes for horns, circle holes for
  round drivers / bullets / round horns with a panel-coloured ring fill between
  circle and bounding square (`cut_rect`, `ring_circle_square`,
  `driver_cutout`). This is why the cones + dust caps are visible now.
* **Reference A mid (`yard_m` scheme)**: green main panel, yellow top band,
  black control column on the right with two rocker switches + knobs, thin
  yellow/red vertical stripes beside it; round port moved to the top-left;
  driver centre at x = −0.06.
* **Reference A horns / bullets**: square horns with coloured frames (red /
  green / yellow) and dark inner funnels; round gold-ring horns; dark
  bullet-cabs with chrome (silver) bullet domes on grey plates
  (`bullet` variant `gold` = chrome capsule look).
* **Reference B (comic)**: schemes `comic_g` (yellow/black/green frame) and
  `comic_r` (red/yellow frame) use `drv_variant: fromscheme` — horn frames and
  inner funnels take the scheme colours (`horn_frame` / `horn_inner`),
  `bullet_plate`, `bullet`. New kinds: `tweeter_c` (3 chrome capsule tweeters
  in a row) and `hornrow` (3 square horn cells in a dark frame).
* **Reference C**: `yard_k` scheme (amber centre, black side columns, yellow
  top/bottom strips) for the twin dark subs; `hornrow` ×2 as the horn row;
  `tweeter_c`-style rows on top; white dust caps.
* **Feet**: rubber pucks under floor cabinets (`feet`, ref A bottom).
* **Per-stack colour schemes**: `STACK_SCHEMES` in `cabgen.py` gives every
  stack preset explicit schemes per kind (manifest `items[].scheme`), so the
  `wall` preset reads as the comic reference instead of defaulting to black.

### v4 — reference A tower rebuilt from the full illustration

The whole reference-A illustration (not just the crops) was re-read and the
`yard` preset rebuilt layer for layer:

| level | reference | our kind / scheme |
|---|---|---|
| 1 | rasta sub: red left column, green strip, **golden** driver panel, grey ball corners, cables, feet | `sub18` / `rasta` (panel now `golden #e6b31e` instead of flat yellow) |
| 2 | tall green mid: green field, yellow top band, **black control column right** with 2 rockers + knobs, yellow/red stripes, **yellow outer edge band**, round port top-left, gold cap | `mid15` / `yard_m` (driver centred in the field: x = −0.11) |
| 3 | **two black top cabs**: black face, yellow top band + yellow horn frame, rasta vertical stripes, dark control column | `top12` / `blacktop` (new `black_c` layout) |
| 4 | green round-horn cabs left+right, **grey dual-bullet cab** in the middle | `tweeter_r` / `top_g` + `bullet_cab` / `top_k` |
| 5 | same with the **gold banner horn on red** in the middle | `hornbanner` / `top_rh` |
| 6 | **four red twin-horn boxes** (green square throats) on top | `hornpair` / `top_r` (new kind, `horn_md`×2) |

Round drivers were enlarged ~9 % (18″ r 0.225→0.245, 15″ →0.205, 12″ →0.165,
10″ →0.130) to match the illustrated driver-to-baffle proportions.
New schemes: `blacktop`, `top_r`, `top_g`, `top_k`, `top_rh` — bodies red /
green / black with `plain` faces (face = body colour, drivers only), horn
frames and inner funnels from the scheme (`drv_variant: fromscheme`).

### v5 — references B and C rebuilt layer for layer

Same treatment as v4 gave reference A, now for the other two illustrations.
Each was read from the full image + three vertical crops (bottom / mid / top).

**Reference C — flat vector twin-sub wall** (`symmetric` preset, 3.00 m):
| level | reference | our kind / scheme |
|---|---|---|
| 1 | twin **amber** subs, yellow horizontal band across the driver field, **2×2 braced port bay in the side colour** below, rasta corner wedges, perforated round ports beside the driver, white dust caps | `scoop` ×2 / `yard_r` (left, red) + `yard_g` (right, green) — `amber_red` / `amber_green` layouts reworked: amber field + `yellow` band + dark bay + `braced_ports{grid:2}` |
| 2 | 4 narrow mids red / green / green / red, driver panel + braced port bay in the frame colour | `mid_narrow` ×4 / `yard_r`, `yard_g` |
| 3 | **big red / green square horn boxes** with rasta stripes on both outer edges | `hornbig` (new kind, `horn_sq` 0.60×0.42) / `horn_r`, `horn_g` (new `c_horn` layout) |
| 4 | grey horn rows with thin rasta stripe blocks at both ends | `hornrow` ×2 / `top_c` |
| 5–6 | grey 3-capsule rows and the 4-pack on top | `tweeter` ×2 + `tweeter` / `top_c` |

**Reference B — comic wall** (`wall` preset, 2.58 m):
| level | reference | our kind / scheme |
|---|---|---|
| 1 | twin stadium subs: yellow face, green border, 18″ with white cap | `sub2x2` (new kind) / `comic_sub` (new `stadium` layout) |
| 2 | tall **duo mid** cabs, two stacked 12″ in one yellow panel with green border, dark inner face | `mid_duo` (new kind) / `comic_v` (new `green_frame` layout) |
| 3 | banner horns: red + green frames, dark funnels | `hornbanner` / `comic_r`, `comic_g` |
| 4 | 3 chrome capsule tweeters on grey plates | `tweeter_c` / `comic_g`, `comic_v` |
| 5 | red twin-horn caps on top | `tweeter` ×2 / `top_r` |

Stack presets may now carry a **per-item scheme** (`('kind', x, scheme)` tuples
in `STACKS`), so left/right halves can alternate red/green exactly like the
reference. New schemes: `horn_r`, `horn_g`, `comic_sub`, `top_c`, `comic_v`
(26 in total); new kinds: `mid_duo`, `sub2x2`, `hornbig` (19 in total);
new driver `horn_sq` (64 driver GLBs).

### v6 — professional cabinet designs (Funktion-One / Void Acoustics studies) + club lights + projector mode

The user asked for *professional* cabinet designs beyond the three reference
illustrations, freely composed towers **with material/colour choices**, much
expanded speaker motion, customisable club lighting, and a **projector backdrop
mode for a real DJ** — all beat-accurate.  Research first (primary spec sheets):

* **Funktion-One Res 2** — fully horn-loaded 3-way full-range top (15″ bass horn,
  8″ mid horn, 1″ HF waveguide), 564 × 1100 mm, 50° × 25° dispersion, steel flying
  yokes / scrims; bass via F-series / Infrabass horn bins.
  → design cues: tall narrow lacquered box, three stacked horn mouths (bass low,
  mid + HF above), visible horn funnels, steel frame strips.
* **Void Acoustics Air Motion** — 3-way bi-amped, 12″ LF + 8″ MF + 1.5″ HF, each in
  its **own moulded conical fibreglass horn**, bolted to an **open powder-coated
  steel skeleton frame** (no cabinet box), gloss RAL colour finishes, exposed
  bolts, 60° × 50°.
  → design cues: gloss coloured cones on a skeleton frame (rails + spine + bosses
  + outrigger base), exposed hex bolts, no box walls.
* **Void Incubus** — Air Array (hyperbolic horns, 4 × 12″ + 4 × 3″ exits + 6 × 1″),
  **Hyperfold** 4 × 15″ upper-bass folded horn, Incubus Subs 3 × 21″ hybrid
  horn-bandpass.
  → design cues: folded bass with vertical slot mouths, 21″ hybrid sub with twin
  large ports.

Implemented in `tools/blender/cabgen.py` (all original parametric geometry — a
study of the design language, not a replica):

**New driver types (104 variants total):** `driver21` (21″ cone), `horn_fh`
(bass horn mouth), `horn_mid8` (8″ mid horn), `horn_hf` (vertical slot horn of a
folded bass), `cone_lf / cone_mf / cone_hf` (sculpted conical fibreglass horns
with a rolled lip, inner cone, outer shell, phase-plug bullet and 6 exposed lip
bolts — exported in `red / green / yellow / blue / dark / fromscheme`).

**New cabinet kinds (26 in total):**
| kind | study | notes |
|---|---|---|
| `pro_top` | Res 2 | horn-loaded 3-way top (bass horn + mid horn + HF horn), 0.60 × 1.14 m lacquered box |
| `pro_mid` | F-series | horn-loaded bass/mid, one big mouth |
| `air_top` | Air Motion | `skeleton=True` open steel frame, three conehorns, no box |
| `air_bass` | Air Motion bass | dual 15″ with punched round ports |
| `hyperfold` | Hyperfold | folded bass with two vertical slot mouths (`horn_hf`) |
| `sub21` | Incubus Sub | 21″ cone + twin big round ports |
| `line_pro` | line array | 3 × 10″ flat element |

**New schemes (35 in total):** eight gloss RAL lacquers — `gl_red`, `gl_green`,
`gl_blue`, `gl_violet`, `gl_orange`, `gl_teal`, `gl_white`, `gl_black` — and
`steel`, all with a clean `pro_plain` baffle (two slim trim bands + side strips)
and `finish` metadata in the manifest (`gloss` / `steel` / `matte`).
JS `CabinetLibrary._materialForFinish` maps the finish to PBR values
(matte 0.58 / gloss 0.16 roughness / steel metalness 0.78), per scheme and
overridable with the **Gehäuse-Look** chips (`cabFinish`: auto / matte / gloss /
steel).

**New stack presets (15 in total):** `pro` (sub18 → pro_mid → pro_top),
`pro_stack` (2 × sub21 → hyperfold → pro_mid → pro_top), `air` (air_bass →
air_top), `air_stack` (sub21 → hyperfold → air_bass → 2 × air_top) and
`festival_pro` (2 × sub21 → hyperfold → 4 × line_pro).

**Speaker animation v6 (`SpeakerStack.js`):** per-driver band affinity + phase
offsets (cone wave ripples through the stack), nonlinear excursion curve, fast
cone flutter, travelling ripple, horn/tweeter bullet pump, stack beat bounce,
kick tilt (rotation.x), shake jitter and a drop jolt — all scaled by the
**Boxen-Kick** slider (`coneKick`).

**Club light rig (`LightRig.js`):** 10 moving heads (6 back truss + 4 front
truss) with pan/tilt heads and gradient-shader beams, 3 additive laser fans,
4 strobe panels + screen flash (`strobe` bus event → PostFX flash). 6 presets:
`club` (sweep / cross / circle, vibe colours), `rave` (fan / chase / bpm / cross,
rainbow, strobe on downbeat), `laser` (fan / sweep, laser 1.0), `strobe`
(white, strobe on every beat), `warm`, `off`. Patterns switch on **downbeats**,
beams pulse on **beats**, flares on **drops**; `lightIntensity`, `movingHeads`
and `laser` controls. The rig's wash colours drive the Stage's key/fill/rim
lights.

**Projector / DJ-backdrop mode** (`projectorMode`, key `P`): centre column dark
and empty for the real DJ (centre LED wall, DJ booth, crowd hidden; floor rings
dimmed), two side LED screens (ring/spoke/EQ shader) left + right, backdrop
layout (`pro_stack` inner + `air_stack` outer towers), dancers on left/right
slots (`DANCER_SLOTS_BACKDROP`), HUD/panel hidden with cursor auto-hide, and a
`Projektor` camera preset (16:9 wide, high, gentle drift).

**Camera impulses:** `cameraKick` (0–2) — zoom punch + lift per beat, jolt +
roll on drops (`CameraDirector.kickPulse` / `drop`).

**Dancers:** 4 slots now; three new clip sequences (`gunfinger`, `spintrick`,
`gunstep`), drop hop + spin wiggle, stronger beat-phase bounce and kick lean.

### Blender pipeline (headless, Python only)

* Entry: `tools/blender/build_assets.py` — run as
  `blender -b --factory-startup --python-exit-code 1 -P tools/blender/build_assets.py -- --out public/models`
  (or with the `bpy` pip module: `python tools/blender/build_assets.py --out public/models`).
* Geometry is generated in **pure Python** (`tools/blender/glib.py`: `Solid` = vertex/face/colour lists, primitives `box/cylinder_z/annulus_z/torus_z/sphere_cap_z/revolve/wedge/ring_quads/...`, `merge` with optional rotation/offset).
  Blender is only the bridge + exporter. Why: no `bpy.ops` in inner loops (slow),
  full determinism, and the same geometry can be soft-rendered without Blender
  (`tools/blender/softrender.py`, numpy z-buffer rasterizer → `docs/models/*.png`).
* **Vertex colours** carry the palette: one `body` material (Principled BSDF with
  `ShaderNodeVertexColor` layer `Col`) + one `glow` material (emission 1.0).
  Export flags: `export_format='GLB'`, `export_yup=True`, `export_apply=True`,
  `export_vertex_color='ACTIVE'` (Blender 4.2; automatic fallback to `export_colors=True`).
  Verified: GLBs contain `COLOR_0`, `NORMAL`, `POSITION`; `manifest.json` records dims,
  driver slots, schemes and stack presets.
* **Drivers are not baked into cabinets.** Each cabinet records `drivers: [{type, x, z}]`
  (slots in `manifest.json`, glTF coords `[x, upY, outZ]`). The 8 driver GLBs
  (`drivers/*.glb`: `driver18/15/12/10`, `tweeter`, `horn_sq`, `horn_rect`, `horn_line`)
  have 4 named nodes: `frame`, `ring` (glow), `cone`, `cap`. In three.js they are drawn
  with `InstancedMesh` per driver type × part (static frame+ring, dynamic cone+cap)
  so the bass "pump" costs 1 matrix update per instance.
* **Coordinate conventions**: Blender build frame = X right, Y depth (front baffle at
  y=0, body to +Y), Z up. `export_yup=True` maps `(x,y,z) → (x, z, -y)`, so glTF/three
  = X right, Y up, Z out of the front face. Driver GLBs are pre-rotated at export
  (`(x, -z, y)`) so their local +Z is "out of the baffle".
* **Validation** (`tools/blender/ci_report.py` + `build_report.json`): every cabinet
  has `COLOR_0`, triangle budget ≤ 4000 per cabinet (actual: 86–1096, median 458),
  driver GLBs have 4 nodes, dancer rig has skin + ≥10 clips. Report lands in
  `tools/reports/build_assets.txt` on the runner.

### Results (this build, v2)

* **19 cabinet kinds**: `sub18` (1.16×0.94×0.80, 18″ + round ports), `kick15`
  (0.96×0.74×0.62), `scoop` (1.10×0.98×0.86, 18″ + 2×2 braced scoop bay +
  perforated ports), `mid15` (0.90×0.78×0.56), `mid12` (0.84×0.58×0.50),
  `mid_narrow` (0.56×0.72×0.46, 12″ + braced port bay, ref C 4-row),
  `top12` (0.80×0.64×0.50), `line` (0.98×0.42×0.50), `horncab` (0.92×0.50×0.54),
  `tweeter` (0.78×0.24×0.28, 4× square horn), `tweeter_r` (0.44×0.34×0.30,
  round gold horn), `bullet_cab` (0.50×0.24×0.30, bullet pair), `hornbanner`
  (0.56×0.30×0.36), `tweeter_c` (0.66×0.22×0.26, 3× capsule), `hornrow`
  (1.02×0.32×0.36, 3× square horn cell), `hornpair` (0.62×0.32×0.34, 2× `horn_md`),
  `mid_duo` (0.62×0.84×0.46, 2× 12″ stacked), `sub2x2` (1.10×0.98×0.86, stadium sub),
  `hornbig` (0.78×0.50×0.46, big square horn).
* **26 schemes × 19 kinds = 494 cabinet GLBs** (36.5 MB, 120–2148 tris, median 1064)
  + **64 driver variant GLBs** (1.2 MB, 204–1316 tris): round
  `driver18/15/12/10_{gold|white|dark|fromscheme}`, horns
  `horn_{sm|md|lg}_{red|green|yellow|dark|gold|fromscheme}`,
  `horn_tweet_*`, `horn_cell_*`, `horn_round_{red|green|yellow|gold|dark|fromscheme}`,
  `bullet_{gold|dark|fromscheme}`, `capsule_{gold|dark|fromscheme}`, `horn_sq_*`.
  A driver GLB has up to 4 nodes: `frame`, `cone`, `cap` (+ `ring` glow when
  emitted); the runtime instantiates `frame`/`cone`/`cap` (cone + cap animate).
* **manifest v2**: `kinds` (dims + `driversByScheme`), `schemes`, `drivers`
  (`{base, variant, kind}`), `stacks` (levels with `items:[{kind,x,w,h,d}]`),
  `stats`. `tools/blender/ci_report.py` cross-checks every stack item ↔ kind,
  every `(kind, scheme)` ↔ GLB and every driver slot ↔ driver GLB.
* **10 stack presets**: see the stack list above (heights 1.38 – 4.58 m); each item
  carries an explicit scheme from `STACK_SCHEMES`.
* **Runtime**: `CabinetLibrary` (v2) builds stacks from `manifest.stacks` or from
  a custom level list; `SpeakerStack` builds an `InstancedMesh` bank for
  `frame`/`cone`/`cap` per variant and pushes cone + cap on bass/beat. The body
  material is vertex-colour PBR with a soft vertex-tinted emissive floor
  (`onBeforeCompile`, 0.32) so the rasta blocking stays readable under the neon
  lighting; front + side wash lights raised to 1.45 / 0.7.
* **Measured frame cost** (headless SwiftShader, default `classic` layout):
  wide cam **168 calls / 76 095 tris**, film cam **154 / 58 755**; the higher tri
  count (v1: 48 103) is real detail: driver openings + ring fills, cavity walls,
  ears, bolts, corner shells, braced ports, horn cells, feet.
* In-sandbox testing without a GPU: `/tmp/bpyenv` (bpy 4.2.23 pip module) needs
  `LD_LIBRARY_PATH=/tmp/xstub` — the sandbox has no system Blender. The CI
  runner (`ubuntu-latest`) downloads the official Blender 4.2.23 LTS tarball.

### Free sources considered for models

| Source | Licence | Verdict |
|---|---|---|
| **Blender (bpy) procedural** | GPL tool, output CC0-ish (our own output) | **Chosen** — exact match to the reference art, tiny tris, no attribution. |
| Poly Haven / ambientCG models | CC0 | Generic props; no sound-system cabinets. Kept in mind for later stage props. |
| Kenney audio / furniture packs | CC0 | No PA speaker stacks in the asset catalogue. |
| Sketchfab / Blendswap speaker models | mixed (CC-BY / NC) | Licence friction + heavy meshes (50k+ tris per cab) → rejected for low-end target. |
| Free Sound System pack (itch.io searches) | mostly paid / unclear | Not used. |

## 2. Free animation + character components (CC0)

**KayKit Character Animations 1.1** (Kay Lousberg, CC0) — 161 clips for
`Rig_Medium` (1.6 m) and `Rig_Large`; glTF + FBX; categories General, Movement,
Melee, Ranged, Simulation (emotes), Special, Tools. *No dedicated dance clips*, so
dance styles must be curated sequences of the closest movements.

* Fetched from the CC0 GitHub mirror `GeorgeQLe/assets-kaykit-3d-characters`
  (path `assets/kaykit/character-animations-1.1/...`), via the git trees/blobs API.
  Files used: `Mannequin_Medium.glb` (skinned 6.9k-tri mannequin, 21 joints, 6 mesh
  parts: ArmLeft/Right, Body, Head, LegLeft/Right) + 6 `Rig_Medium_*.glb` files.
* **Key finding**: every `Rig_Medium_*.glb` contains its own copy of the mannequin
  (6.9k tris) *and* its animation clips on a 23-joint skeleton (2 extra `handslot.l/r`
  nodes, mesh names `Mannequin_*` instead of `Mannequin_Medium_*`). Naively loading
  all of them would duplicate the mesh 6× and break the skeleton mapping.
* **Solution** (`tools/blender/merge_kaykit.py`, runs on the runner with Blender):
  import the mannequin once, import each animation GLB, harvest actions
  (Blender names them `<Clip>_<Armature>[.001]`, e.g. `Cheering_Rig_Medium.001`),
  delete the imported duplicate armatures/meshes, attach the actions as NLA tracks
  on the mannequin armature, export with `export_animation_mode='NLA_TRACKS'`,
  `export_force_sampling=True`, `export_apply=False` (must keep skinning).
  → **`public/models/dancers/dancer_rig.glb`, 1.15 MB, 6 meshes, 6 916 tris, 1 skin, 30 clips**.
* **Clips kept** (dancehall-usable): Idle_A/B, Interact, Throw, PickUp, Use_Item, Hit_A/B,
  Cheering, Waving, Sit_Ups, Push_Ups, Sit_Floor_Idle, Running_A, Walking_A, Jump_Idle/Start/Land/Full_Short,
  Crouching, Dodge_Left/Right, Sneaking, Melee_Unarmed_Attack_Punch_A, Melee_Unarmed_Attack_Kick,
  Melee_Unarmed_Idle, Melee_2H_Attack_Spin, Melee_1H_Attack_Slice_Horizontal, Ranged_Magic_Raise/Shoot.
* **Dance styles** (`src/scene/DancerGLB.js` → `DANCE_STYLES`): each style is a clip
  sequence with its own `speed`:
  * `wine`: Idle_A → Sit_Ups → Idle_B → Punch_A → Idle_A → Cheering
  * `bogle`: Dodge_Left → Dodge_Right → Idle_A → Walking_A → Dodge_Left → Cheering
  * `williebounce`: Jump_Start → Jump_Full_Short → Jump_Land → Idle_A → Jump_Full_Short → Punch_A
  * `wackydip`: Crouching → Idle_B → Kick → Idle_A → Crouching → Throw
  * `skank`: Walking_A → Hit_A → Idle_A → Slice_Horizontal → Idle_B → Waving
  * `hype`: Cheering → Jump_Full_Short → Magic_Raise → Waving → Cheering → Spin
  Playback: `LoopOnce` + `clampWhenFinished`, `mixer` `finished` event advances the
  sequence with a 0.22 s fade; `mixer.timeScale = 0.85 + energy*0.45 + bass*0.25`
  (0.4 when idle so dancers breathe instead of freezing in T-pose).
* **Materials**: the mannequin GLB ships a white-box test texture ("HELLO MY NAME IS
  manny"), so `DancerGLB` ignores it and uses flat PBR colours per body part
  (arms/head = skin, torso = outfit, legs = dark outfit) driven by the existing UI
  colour pickers. No texture needed → no extra VRAM → better for integrated GPUs.
* **Retargeting**: `SkeletonUtils.clone()` per dancer + own `AnimationMixer`; clips are
  shared between mixers. All dancers use the same rig → `retargetClip` is unnecessary.

### Other free animation options (evaluated, not used)

| Pack | Licence | Notes |
|---|---|---|
| **Quaternius Universal Animation Library** (120+ clips, glTF/FBX/Blend, ~15 MB) | CC0 | Best alternative if more/dance-specific clips are needed; itch.io only (manual download), standard humanoid rig — same retarget approach applies. |
| Mixamo | free with Adobe account | Not CC0, requires login/API; avoided for reproducibility. |
| KayKit Adventurers 2.0 characters (Knight/Mage/Barbarian/Rogue/Ranger/Druid/Engineer) | CC0 | Same `Rig_Medium` skeleton *with* extra `handslot` nodes; could be swapped in as dancer skins later — needs the merge script (its skeleton is the 23-joint variant). Not shipped now (mannequin keeps the GLB small and neutral). |
| Ready Player Me avatars | free, account | Realistic humans, heavier rigs (~60 bones), not needed for the stylised stage. |

## 3. Reproducibility

* CI: `.github/workflows/build-assets.yml` — downloads Blender 4.2.23 LTS, installs X
  libs, fetches KayKit GLBs (CC0 repo, base64 blobs), runs `build_assets.py` +
  `merge_kaykit.py` + `preview_assets.py` + `ci_report.py`, commits `public/models/*`,
  `docs/models/*` and `tools/reports/build_assets.txt` back to the branch.
  (Triggers: `workflow_dispatch` and pushes touching `tools/blender/**`.)
* Local mirror: `tools/blender/build_all.sh` (set `BLENDER` to `blender` or to a
  python with `bpy`, `KAYKIT_DIR` to a folder with the 7 KayKit GLBs).
* The sandbox works around the missing system Blender with the `bpy` pip module +
  stub X11/GL libraries; that is sandbox-only and not part of the repo.

## 4. Next steps / extension points

* **User-assembled towers**: shipped — the tower builder composes `customTower`
  (`[{kind, scheme}, …]`) bottom→top from all 26 kinds × 35 schemes.
  Image → palette shipped in v17 (`src/ui/refPalette.js`: canvas histogram → dominant
  colours → nearest scheme by accent hex).
* **Lights**: presets are data (`LIGHT_PRESET_DEFS` in `LightRig.js`); adding a
  look is one object (patterns, colour mode, beam/laser/strobe amounts). A manual
  per-fixture override or DMX/Art-Net bridge is not implemented.
* More schemes/cabinets are pure data in `cabgen.py` (no code changes needed in JS:
  the manifest drives the library).
* Dancers: swap in KayKit adventurer characters or Quaternius clips via the same
  merge script; style sequences are data in `DANCE_STYLES`.

## v7 — 3D-Ausbau, kein virtueller DJ

**Anforderung:** Der DJ ist echt und steht später zentral vor der Projektionsleinwand → kein
DJ-Pult/DJ-POV im Szenario; Tänzerinnen stehen **neben** dem DJ; 3D generell aufwerten.

**Umsetzung (gemessen/verifiziert via Playwright, 0 Fehler):**
- **DJ-Pult entfernt**: `Stage._buildDJbooth()` + `deckRings` gelöscht; `dj`-Kamera-Preset
  entfernt (`CAMERA_PRESETS` jetzt 7); Tastenbelegung `1–7`.
- **Dancer-Slots**: `DANCER_SLOTS_BACKDROP` = (±1.25, −1.3) innen, (±2.3, −0.9) außen —
  direkt links/rechts neben der dunklen DJ-Mitte, yaw leicht nach innen.
- **Lattice-Truss** statt Vollbalken: 32 Chord-Röhren + 1056 Diagonalen als 2 InstancedMesh
  (4-Kant-Fachwerk, 2 horizontale Träger + 4 Eck-Türme, 0.5 m Fachteilung).
- **Venue-Shell**: Rückwand + 2 Seitenwände mit 18 Akustik-Boxen (InstancedMesh), LED-Wand
  mit Rahmen (Posts/Rails, eigene `ledFrame`-Group, im Projektor-Modus mit ausgeblendet)
  auf 0.5 m Riser.
- **Boden**: satiniertes Beton-Material (r 0.5, m 0.22, env 0.4) + additiver Lichtpool
  (Canvas-Radialgradient, beat-reaktiv).
- **IBL**: prozedurale dunkle Club-Environment (schwarzer Raum + 6 farbige Leuchtstreifen)
  → PMREM → `scene.environment`; lowEnd schaltet sie ab. `envMapIntensity`: Boden 0.4,
  Matte 0.5, Gloss 1.0 (clearcoat 1.0, roughness 0.20), Steel 1.2, Tänzer 0.4, Crowd 0.05.
- **Schatten**: Key-Spot `castShadow`, 1024² PCF-soft, near 3 / far 30, bias −0.0025;
  Stacks (`CabinetLibrary` body) + Dancer-Meshes casten/receiven.
- **Tänzerinnen**: Hair-Shell aus dem echten Kopf-Mesh (Dreiecke oberhalb Haaransatz-Kurve
  `y = 1.62 + 1.36·t²`, entlang Normale +0.048 aufgeblasen, an dasselbe Skelett gebunden
  → folgt jeder Animation), 4 Frisuren (lang / Pferdeschwanz / Dutt / Bob) am `head`-Bone,
  Augen + Mund, Kopf-Scale 0.84.
- **Performance**: full 193 calls / 128 743 Tris, lowEnd 80 / 60 182.

## v8 — Spiegelboden, Rahmen, Publikum in Bewegung

**Anlass:** Systematische Gap-Analyse an den v7-Screenshots — die Bühne wirkte noch flach
(ebener Boden ohne Reflexion), die Side-Screens hingen frei im Raum, das Publikum war
statisch und die Seitenwände blieben leer.

**Umsetzung (verifiziert: v6ui / v7check / v6beat / v2perf → 0 Fehler):**
- **Planar-Mirror-Boden**: eigener Reflektions-Pass `Stage.renderFloorReflection(renderer, camera)`
  (aus `main.js` vor `postfx.render()`): gespiegelte Kamera (y → 2·0.02 − y), Look-At und Up
  gespiegelt, Oblique-Near-Plane auf die Spiegelebene (Clip), Render in 512×256 HalfFloat-RT,
  Boden/Ringe/Pool/Grid im Pass ausgeblendet, `shadowMap.autoUpdate` pausiert. Der Boden-Shader
  (onBeforeCompile, cache key `wp-floor-v2`) mischt die Reflexion screen-space per
  `gl_FragCoord / uRes` (uRes = drawingBufferSize, wird jeden Frame gesetzt), Tile-Muster,
  Fresnel, HDR-Clamp `min(rgb, 1.25)`. Beat-reaktiv (`uRefl` 0.15→+0.06·bass, `uGlint`),
  lowEnd: uRefl = 0 (kein Pass), Projektor-Modus: 0.10 + Glint ×0.25 + Pool ×0.15.
- **Boden-Detail**: Tile-Fugen/Platten (1.6 m Raster) in Roughness & Farbe, Noise-Variation,
  Specular-Glanzlicht + Halo von der LED-Wand (Position/Farbe vibe-abhängig).
- **Side-Screens**: physischer Rahmen (4 Bezel-Leisten + Standfuß + Stand) in einer Gruppe,
  die im Projektor-Modus komplett ein-/ausgeblendet wird.
- **Wand-LED-Streifen**: 16 vertikale Emissive-Bars an den Seitenwänden (InstancedMesh),
  Vibe-Farbe, bass-/beat-gepulst.
- **Crowd-Bob**: Körper/Köpfe/Phones (3 InstancedMeshes) bouncen mit `sin(t·3.1 + phase)`
  (Amplitude 0.035 + bass·0.10 + beat·0.06), Phones pendeln leicht; 0 zusätzliche Draw-Calls.
- **Dancer-Dispose**: Hair-Shell-Geometrie, Head-Extras und Materialien werden freigegeben.
- Perf: full 154 Calls / 140 655 Tris (Haupt-Pass; +1 Reflektions-Pass mit ~145 Calls),
  lowEnd 77 / 60 152; Backdrop-Play 427 Calls inkl. Reflektion.

## v9 — Lichtpools, Rigging, Drop-Konfetti, Barrier

**Anlass:** Gap-Analyse nach v8 — die Lichtkegel endeten im Nichts (kein Auftreffpunkt am
Boden), die Truss hing ohne Aufhängung, das Publikum hatte keine Trennung zur Tanzfläche,
Drops hatten keinen sichtbaren 3D-Burst.

**Umsetzung (verifiziert: v6ui / v7check / v6beat / v9drop / v2perf → 0 Fehler):**
- **Floor light pools (LightRig)**: pro Fixture (10) ein additives Radial-Sprite am Boden.
  Zielrichtung = Head-Aim `(-sin(tilt)·sin(pan), -cos(tilt), -sin(tilt)·cos(pan))`; Schnitt
  mit y = 0.03, Spread = `clamp(tHit·0.16, 1.4, 7.0)`, Skalierung ×2.6; Farbe = Fixture-Farbe,
  Opacity `preset.beams·intensity·(0.22 + 0.30·energy + 0.30·kick + 0.25·drop)` (max 0.85).
  Im Reflektions-Pass ausgeblendet, lowEnd → sichtbar = false.
- **Rigging**: 10 Kettenzüge (InstancedMesh, 6.4 m Ketten + Motorklötze) über beiden
  Trägern; **Riser-Kante** mit LED-Streifen (25.6 m, vibe/bass-gepulst); **Rückwand-Rippen**
  (Acoustic-Fins, InstancedMesh) beidseits der LED-Wand.
- **Crowd-Barriere**: 14 Pfosten + 2 Holme + LED-Holm (Instanced/Box, 26 m, boom-gepulst),
  im Projektor-Modus mit ausgeblendet.
- **Drop-Konfetti**: zweites Points-System (420) mit Gravitation (`mod`-Fallphase),
  `uDrop`-Kick, Vibe-Farben; sichtbar bei `_dropPulse > 0.02` (nicht lowEnd, nicht
  Projektor, particles an). `Stage.onDrop()` setzt `_dropPulse = 1` + `_floorKick ≥ 1`.
- **Haze** driftet zusätzlich vertikal/rotiert (Parallax-Tiefe).
- **Tänzer** mit leichter Größenvarianz ([1.0, 0.965, 1.03, 0.94]).
- Perf: full 334 Calls / 218 103 Tris (+ Reflektions-Pass), lowEnd 85 / 61 088;
  Arena-Setting mit 4 Tänzern: 421 Calls / 291 719 Tris inkl. Spiegelung.

## v10 — Kontakt-AO, Uplights, Kabel

**Anlass:** Gap-Analyse nach v9 — Objekte „schwebten" ohne Bodenschatten (die Shadow-Map
allein reicht bei der glänzenden Bühne nicht), die Rückwand blieb hinter der LED-Wand leer,
und die Boxentürme standen ohne sichtbare Verkabelung.

**Umsetzung (verifiziert: v7check / v6beat / v2perf → 0 Fehler):**
- **Kontakt-AO-Dekale**: gemeinsame 128²-Radialtextur (schwarz, Alpha) als
  `MeshBasicMaterial` mit normalem Alpha-Blending (KEIN MultiplyBlending — das würde mit
  schwarzer Quellfarbe das Ziel nullen), `depthWrite:false`, polygonOffset. Je Boxenturm ein
  Dekal (3.4×2.4 · scale), je Tänzerin ein Dekal (1.5×1.5), das per `_syncDancerAO()` den
  Slots folgt (auch im Projektor-Modus).
- **Backwall-Uplights**: 4 additive Lichtfächer (PlaneGeometry + Gradient-Canvas) an der
  Rückwand beidseits der LED-Wand, Vibe-Farbe, Opacity `0.28 + bass·0.30 + beat·0.26`,
  lowEnd aus.
- **Kabel**: CatmullRom-Tube (r 0.025, 14 Segmente) pro Turm vom Sockel zum Riser,
  mit dem Layout neu gebaut.
- Perf: full 200 Calls / 143 691 Tris (ohne Spiegel), lowEnd 90 / 61 374; Backdrop-Play
  485 Calls inkl. Reflektion.

## v11 — Weiche Strahlkanten, Publikum mit Armen, Reflexions-Cleanup

**Anlass:** Gap-Analyse nach v10 — die Kegel hatten harte Silhouettenkanten, das Publikum
bestand nur aus „Kegeln + Kugeln", die Spiegelung zeigte AO/Deko-Kleinkram, Truss-Türme
standen ohne Fußplatten.

**Umsetzung (verifiziert: v6ui / v7check / v2perf → 0 Fehler):**
- **Kegel-Shader (LightRig)**: `facing = |dot(N, V)|` in View-Space, `soft = 0.30 + 0.70·facing^1.7`,
  Alpha = `along·uOpacity·soft` → Strahlen leuchten in der Mitte und blenden an der Kante
  weich ab (kein hartes Dreieck mehr).
- **Reflexions-Pass**: zusätzlich ausgeblendet: AO-Dekale (Stacks/Tänzer), Kabel, Partikel,
  Konfetti, Crowd, Barrier → weniger Draws, saubereres Spiegelbild.
- **Crowd**: 84 Arme (Cylinder r 0.030/0.038, L 0.42, InstancedMesh) an den Schultern, ~40 %
  erhoben (Winkel −sx·0.24, rx −0.18), Rest locker seitlich; bewegen sich mit dem Bob
  (Amp ×1.5 für erhobene Arme, rotatorisches Wippen ±0.10/±0.08).
- **Truss-Füße**: 4 Grundplatten (0.72×0.06×0.72) unter den Türmen, receiveShadow.
- Perf: full 217 Calls / 163 061 Tris, lowEnd 91 / 62 934.

## v12 — Disco-Ball, Bodennebel, Turm-LED-Kanten

**Anlass:** Gap-Analyse nach v11 — der Bühnenraum hatte keinen zentralen Blickfang unter der
Truss, der Boden wirkte trotz Spiegelung „trocken", die Türme hatten nur die driver-eigene
Glow-Emissive, keine Kontur.

**Umsetzung (verifiziert: v6ui / v7check / v2perf → 0 Fehler):**
- **Spiegelball** (`Stage._buildMirrorBall`): Icosahedron r 0.62 (Detail 3, non-indexed,
  flatShading, metalness 1.0, roughness 0.10, env 3.0) bei (0, 5.35, −2.4) + Kette zur
  Truss. Pro Fläche ein Zufalls-`aTile`-Attribut; `onBeforeCompile` (cache key
  `wp-mirrorball-v1`) injiziert nach `emissivemap_fragment`:
  `tw = 0.5+0.5·sin(uTime·3.1 + vTile·40)`, `hi = smoothstep(0.55,1.0,tw)·step(0.35,vTile)`,
  `totalEmissiveRadiance += spCol·hi·uSparkle·(0.35+0.65·vTile²)` mit
  `spCol = mix(mix(uColA,uColB,vTile), vec3(1), 0.45)`. `uSparkle = 0.35 + bass·0.9 + beat·1.1
  + drop·0.8`, Vibe-Farben. Rotation y +0.22/s, Schwebe ±0.05, Scale-Puls mit Beat.
  Projektor-Modus: ausgeblendet (DJ-Mitte bleibt frei).
  Achtung: GLSL1 kennt kein `.lerp()` auf vec3 → `mix()` verwenden (Shader-Fehler behoben).
- **Bodennebel** (`_buildGroundFog`): 34×14-Plane bei y 0.32, 4-Oktaven-fbm über zwei
  driftende Ebenen, Kanten-Fade, additiv, `uOpacity = 0.055 + bass·0.08 + beat·0.05`,
  Vibe-Farbe, lowEnd aus.
- **Turm-LED-Kanten** (`SpeakerStack`): 2 Leisten (0.018×H×0.018) an min/max X der lokalen
  Box (wichtig: `Box3.setFromObject` liefert WELTkoordinaten → Gruppenposition abziehen),
  Farbe = Palette, Helligkeit `0.22 + bass·0.45 + kick·0.4 + drop·0.3`, dispose mit Stack.
- Perf: full 186 Calls / 138 201 Tris, lowEnd 95 / 62 982.

## v13 — Decke, Rigging-Details, Drop-Feedback

**Anlass:** Gap-Analyse nach v12 — über der Truss war „nichts" (Topdown/Wide blickten in die
Leere), die Moving Heads hingen ohne Schelle direkt unter der Truss, der LED-Wand fehlte
eine Drop-Antwort, und die Turm-Spitzen endeten abrupt.

**Umsetzung (verifiziert: v6ui / v7check / v6beat / v9drop / v2perf → 0 Fehler):**
- **Decke + Rigging-Träger**: Plane 46×38 bei y 14.25 (sehr dunkel, env 0.08) + 2 Träger
  (20×0.18×0.18) bei z −2.4 / 4.6, an denen die Kettenzüge enden (Kette 6.4 m ab y 7.82
  → 14.22).
- **Schelle + Hänger** pro Moving Head (`LightRig`): 0.30×0.10×0.16-Klemme bei y +0.23,
  Hänger (Cylinder 0.30) bei y +0.42 — Fixture hängt jetzt physisch an der Truss.
- **LED-Wand-Drop-Welle**: `uDrop`-Uniform; `dr = length((uv-0.5)·vec2(1,2.4))`,
  `wave = smoothstep(0.12, 0.0, |dr − (1−uDrop)·0.9|)·uDrop`, additiv
  `mix(uColB, vec3(1), 0.35)·wave·1.3`.
- **Partikel-Burst**: `uDrop` verschiebt die Motes nach oben/außen
  (`p.y += uDrop·(0.8+aSeed.y·1.6)`, x/z leicht).
- **Turm-Deckplatte + LED-Balken** (`SpeakerStack` + `CabinetLibrary.buildStack` liefert
  jetzt `top`-Footprint der obersten Ebene): Platte `capW×0.04×min(0.85, capD+0.25)` bei
  `top.z + 0.03`, LED-Balken `capW−0.18` bei `top.z + 0.062` (vorher: ganze Stack-BBox-Breite
  → zu breite Platten auf Tapered Towers).
- Perf: full 369 Calls / 214 025 Tris (inkl. Spiegel), lowEnd 101 / 63 044;
  Backdrop-Play 522 Calls.

## v14 — Disco-Ball-Specks, Wristbands, Tube-Lights

**Anlass:** Gap-Analyse nach v13 — der Spiegelball warf keine Lichtpunkte, die Tänzer haderten
ohne Accessoires, die Truss war abends eine dunkle Linie.

**Umsetzung (verifiziert: v6ui / v7check / v2perf → 0 Fehler):**
- **Ball-Specks** (`Stage._buildBallSpots`): 150 Punkte im Raumvolumen
  (x ±14.5, y 3.2–13.6, z −10.8…3.7 — bewusst INNERHALB der Wände/Decke; der erste Entwurf
  streute auf einer Kugelschale und landete hinter der Wand). Additiver Points-Shader:
  Orbit-Drift (`sin/cos` mit aSeed), Twinkle `sin(uTime·(1.2+aSeed.y)+aSeed.x·2)`,
  `gl_PointSize` mit `uSparkle` (0.55 + bass·0.8 + beat·0.9 + drop·0.5), Farbe mix Vibe
  led[0]/led[2]. Projektor-Modus + lowEnd aus.
- **Wristbands** (`DancerGLB._decorateWrists`): Torus (0.085/0.022) an den Bones `wrist.l`/`wrist.r`
  (Namen im Rig: `wrist.l`, `wrist.r`), Basis = Outfit-Farbe mit 35 % Weiß; `update()` skaliert
  die Farbe mit `0.45 + beatPulse·0.9 + bass·0.35 + dropPulse·0.6` (ohne Audio 0.18);
  `setOutfit()` zieht die Farbe nach; Geometrie wird in `dispose()` freigegeben.
- **Tube-Lights** (`LightRig._buildTubeLights`): 4 Balken (0.07×0.07×1.05) unter dem hinteren
  Träger bei x −6.0/−2.4/2.4/6.0, Rotation 90°; Farb-Chase `mix(v.lamp, v.rim, (tt·0.35+i·0.25)%1)`
  mit 25 % Weiß, Helligkeit `preset.beams·intensity·(0.55+energy·0.5+kick·0.45+drop·0.5)`;
  lowEnd aus.
- Perf: full 375 Calls / 214 697 Tris (inkl. Spiegel), lowEnd 103 / 63 380.

## v15 — VU-Säulen, Konfetti-Kanonen, Front-Tube-Lights

**Anlass:** Gap-Analyse nach v14 — die LED-Wand hatte keine vertikale Entsprechung an den
Seiten, Drops kündigten sich nur über Konfetti/Partikel an, und der vordere Träger lag im
Dunkeln.

**Umsetzung (verifiziert: v6ui / v7check / v6beat / v9drop / v2perf → 0 Fehler):**
- **VU-Säulen** (`Stage._buildSideColumns`): zwei Plane-Geometrien 0.95 × 8.4 bei
  (±11.05, 4.35, −8.3), renderOrder 2, additiver Shader mit 26 Segmenten,
  `lvl = idle(0.34 + 0.06·sin(uTime·1.1 + sn·6)) + uBass·0.60 + uBeat·0.10 + uDrop·0.12`,
  `lit = step(sn, lvl)` (füllt von unten), Pixel-Maske `fract(uv.x·4)`,
  `bright = (0.45 + 0.70·sn)·(0.62 + uBass·0.8 + uBeat·0.6)`, Sparkle-Dots
  `step(0.986, hash(seg·12.7 + floor(uTime·8)))`, Kanten-Fade, Farbe mix vibe led[0]/led[2].
  Aus in lowEnd, in `_applyProjector` explizit an/aus.
- **Konfetti-Kanonen** (`Stage._buildCannons`): 2 × (Cylinder 0.15/0.19×0.62 + Torus-Ring
  0.165/0.028 @ y 0.33), Basis (±5.0, 0.52, −3.80), `rotation.z = ∓0.42`;
  Ring-Opacity `min(1, drop·1.6)`, Kanone hebt sich um `max(0, drop·0.12)`; Ring-Farbe
  = `v.led[0]` aus `_applyVibe` (Guard `_vibeCannonCol`).
- **7 Tube-Lights** (`LightRig._buildTubeLights`): zusätzlich zum hinteren Träger drei Balken
  vorn bei x −4.4 / 0.0 / 4.4 (z 4.75), gleiche Chase-Logik.
- Sichtbarkeitskontrolle: Wide-Kamera-Frustum endet bei ~|x| 9 in z −4; die Kanonen lagen
  bei x ±11.6 komplett außerhalb (Projektion x −532/1812 px) → auf ±5.0 verschoben; die
  Säulen lagen bei ±13.35 außerhalb → 11.05, Breite 0.62 → 0.95.
- Perf: full 387 Calls / 215 569 Tris (v2dbg, inkl. Spiegel), lowEnd 107 / 63 812;
  Backdrop-Play 555 Calls (v6beat).

## v16 — Kamera-Feinschliff, Follow-Spot, Handy-Twinkle, Drop-Nebelwelle

**Anlass:** Screenshot-Audit aller Kameras (Close, Top-Down, Projektor) + Preset-Checks.
- Close: das Gesicht wurde oben angeschnitten (Orbit-Radius 2.9, fov 34) → Radius 3.5,
  fov 36, Ziel y 1.28; `pos` entsprechend [2.25, 1.45, 3.45].
- Top-Down: die Kamera hing auf y 6.2 direkt über dem Kopf (Kopf füllte die Mitte, Ringe
  sprengten den Frame) → y 11.2 (unter der Decke 14.25, frei von Ketten), fov 44, Drift-Radius 0.8.
- VU-Säulen von |x| 11.05 auf 10.3 (klebten am Wide-Bildrand).

**Umsetzung (verifiziert: v7check / v6ui / v6beat / v9drop / v2perf → 0 Fehler):**
- **Follow-Spot-Pool** (`Stage._buildFollowSpot`): 3.6-m-Radialdecal (Canvas 128², additiv,
  `led[2]`), folgt `dancers[0].baseX/baseZ` in `update()`, Skalierung
  `1 + bass·0.14 + beat·0.10 + drop·0.30`, Opacity `(projector ? 0.10 : 0.15) + bass·0.15 + beat·0.12`;
  lowEnd aus, in Reflektions-Hide-Liste, `renderOrder` 2.
- **Handy-Twinkle**: `phoneIM.setColorAt(i, …)` je Handy (Instanzfarbe); `_updateCrowd` schreibt
  `tw = min(1.8, 0.78 + 0.24·sin(t·2.3 + phase·2) + bass·0.55 + beat·0.65)` → einzelne
  Bildschirme flackern phasenversetzt statt im Block (Basis 0.78 statt 0.38, weil ohne Audio
  die Handys sonst fast dunkel waren).
- **Ground-Fog-Drop-Welle**: `uDrop`-Uniform im Fog-Shader; Ring
  `smoothstep(0.12, 0, |rad − (1−uDrop)·1.15|)·uDrop` hebt Nebel + additiven Ring an;
  gespeist aus `_dropPulse`.
- Perf: full 389 Calls / 215 571 Tris, lowEnd 107 / 63 812; Backdrop-Play 557 Calls.

## v17 — Referenzbild-Palette, Laser-Vibe-Tint

**Anlass:** Der letzte offene Punkt aus README/RESEARCH („image → palette") + Laser-Fans
hatten eine feste Grün→Cyan-Farbe, die in Sunset/Mono nicht zur Szene passte.

**Umsetzung (verifiziert: v6ui / v7check / v6beat / v9drop / v2perf → 0 Fehler; v17pal: 0 Fehler):**
- `src/ui/refPalette.js` (neu, DOM-frei bis auf 2D-Canvas): `hexToRgb`, `rgbToHex`,
  `colourDist` (redmean), `extractDominantColours(image, {maxColours})` — Bild auf 48²
  herunterskaliert, Pixel in 4-Bit-RGB-Bins mit Gewicht `0.2 + saturation·1.1` (Near-Black
  < 0.06 Helligkeit ignoriert), gieriges Mergen (Distanz < 56), Top-N; `nearestScheme`
  (nächster `accent`-Hex), `suggestSchemes` (max 3, dedupliziert).
- UI (`index.html` Turm-Baukasten + `controls.js`): Datei-Input „Referenzbild → Palette",
  Swatch+Schema-Ausgabe in `#towerRefOut`, Button „Vorschläge übernehmen" → schreibt die
  Schemata zyklisch in `customTower` (oder in den Farb-Picker, wenn kein Turm gebaut ist);
  CSS `.ref-swatch`.
- Tests: rotes Bild → `gl_red`; grün→gelb-Verlauf → `amber / blacktop / yard_g`
  (3 Ebenen sub18/mid12/top12 danach amber/blacktop/yard_g).
- Laser-Tint (`LightRig.update`): `laserMat.color = lerp(v.led[2], white, 0.25)` statt fixem
  Farbverlauf; Opacity unverändert.
- Perf unverändert: full 389 Calls / 215 571 Tris, lowEnd 107 / 63 812; Backdrop-Play 557 Calls.

## v18 — PNG-Snapshot + WebM-Clip-Export

**Anlass:** Letzter offener Punkt aus README/RESEARCH („no video export / MediaRecorder
clip pipeline yet"); außerdem wurde PR #1 (v6–v17) nach dem Merge sauber auf `main` gezogen
(`2ed028d`).

**Umsetzung (verifiziert: v6ui / v7check / v6beat / v9drop / v2perf → 0 Fehler; v18exp2: PNG 1.06 MB + WebM 71 KB):**
- `src/core/Exporter.js` (neu): `requestSnapshot()` setzt ein Flag, `afterRender()` (direkt
  nach `postfx.render()` / `renderer.render()` im Frame-Loop) ruft `canvas.toBlob('image/png')`
  → Download `wineponit-<stamp>.png`; `start()`/`stop()` umschließen
  `canvas.captureStream(30)` + `MediaRecorder` mit MIME-Fallback (`vp9 → vp8 → webm`),
  `videoBitsPerSecond` 8 Mbit/s, `start(250)`-Timeslices; beim Stop werden die Chunks zu
  einem Blob (`wineponit-<stamp>.webm`) → Download; `canRecord()` prüft die APIs.
- Wichtig: Headless/gedrosselte Tabs pushen keine Canvas-Frames von selbst →
  `afterRender()` ruft `track.requestFrame()` je Frame; ohne das blieben die Chunks leer.
- UI: neue Karte „Export" (Buttons `#btn-snap` / `#btn-rec`, Label wechselt auf
  „■ Aufnahme stoppen", disabled + Tooltip ohne MediaRecorder); `toast` für Feedback.
- `window.__wineponit.exporter` freigelegt; `lastExport = {type, name, size}` für Tests.
- Getestet bei 960×540 (Software-Renderer: bei 1280×720 kamen in 4 s nur ~3 Frames, Clip
  leer). Snapshot ohne UI-Overlay gesichtet.
- Perf unverändert: full 388–389 Calls / 215 571 Tris, lowEnd 107 / 63 812; Backdrop 555 Calls.

## v19 — echte Tiefenschärfe (DOF)

**Anlass:** Store-Audit: der Key `dof` („depth-of-field strength") war seit Phase 1 deklariert,
aber nirgends implementiert; `autoDirector` war ein toter Key ohne jeden Leser. Außerdem war
die Sandbox neu (node_modules + Testtools fehlten) — Playwright-Umgebung neu aufgebaut
(`npm ci`; `@sparticuz/chromium` 158: `al2023.tar.br`/`fonts.tar.br` nach /tmp entpackt,
LD_LIBRARY_PATH/FONTCONFIG_PATH gesetzt).

**Umsetzung (verifiziert: v6ui / v7check / v6beat / v9drop / v2perf → 0 Fehler; v19dof: 0 Fehler):**
- `src/scene/DofPass.js` (neu): eigener Pass nach dem Muster von three's `BokehPass`, aber
  mit helfer-bewusstem Depth-Pass — vor dem Depth-Rendering werden Points/Lines/Sprites und
  alles mit `depthWrite === false` ausgeblendet (Haze, Bodennebel, Pools, Beam-Kegel,
  Partikel, Konfetti, Spots), sonst würden große transparente Quads die Tiefe verfälschen.
  `render()` nutzt `scene.overrideMaterial` + weißen Clear, danach Bokeh-Composite mit
  `tColor` aus dem readBuffer; `setSize()` setzt aspect + Depth-RT; `dispose()`.
- `PostFX`: `DofPass` zwischen OutputPass und Film-Pass eingehängt (display space),
  `enabled` nur wenn `dof > 0.01` und nicht lowEnd; Fokus = `camera.position.distanceTo(
  cameraDirector._currentTarget)` je Frame (folgt so jedem Kamera-Preset), `aperture =
  0.0012·dof`, `maxblur = 0.012·dof`; `setSize()` gibt die Größe weiter.
- `main.js`: `new PostFX(renderer, scene, camera, cameraDirector)`.
- UI: Slider „Tiefenschärfe" (`#dof`, 0–1, Label `#dof-val`) unter Vignette; `bindRange`.
- Aufräumen: toter Key `autoDirector` aus `state.js` entfernt.
- Messung: Film-Kamera Fokus 7.71 m; `dof=1` → Hintergrund (Türme, LED-Wand) sichtbar
  weichgezeichnet, Tänzerin scharf; `dof=0` → Pass deaktiviert, Bild wie v18.
- Perf unverändert (DOF aus): full 389 Calls / 215 571 Tris, lowEnd 107 / 63 812;
  Backdrop-Play 521 Calls (Testaufbau ohne Audio-Datei, daher andere Zahl als v18).

## v20 — Clip-Aufnahme mit Tonspur (Master-Mix als MediaStream)

**Anlass:** v18 hatte als dokumentierte Grenze „canvas-only WebM (no audio track)" — der
Export-Punkt im README. Jetzt: der Web-Audio-Master-Mix wird in die Aufnahme gemischt.

**Umsetzung (verifiziert: v6ui / v7check / v6beat / v9drop / v2perf → 0 Fehler; v20rec: 0 Fehler):**
- `AudioEngine.getRecordStream()`: legt bei Bedarf `ctx.createMediaStreamDestination()` an,
  verbindet `masterGain → dest` (einmalig, lazy) und liefert `dest.stream`; `null`, solange
  es keinen AudioContext gibt. Kein doppelter Audio-Ausgang (dest ist stumm, nur Capture).
- `Exporter(renderer, audio)` (main.js übergibt `audio`): `start()` holt `getRecordStream()`,
  hängt dessen Audio-Tracks an den Canvas-Stream (`stream.addTrack`), wählt den MIME mit
  Opus (`video/webm;codecs=vp9,opus` → `vp8,opus` → `webm`) und merkt sich `hasAudio`;
  `lastExport` trägt jetzt `audio: true/false`. Ohne AudioContext bleibt alles wie v18
  (`video/webm;codecs=vp9`, `audio:false`).
- Panel-Hinweis aktualisiert („…mit Ton, sobald Audio läuft").
- Test `v20rec.mjs` (960×540): ohne Audio 109 KB WebM (`V_VP9`, kein Opus); mit AudioContext
  + Test-Oszillator am Master 303 KB WebM mit `OpusHead`/`A_OPUS`/`V_VP9`, `hasAudio:true`,
  Mime `vp9,opus`.
- Perf unverändert: full 387 Calls / 214 731 Tris, lowEnd 107 / 63 812; Backdrop-Play 554 Calls.

## v21 — Externer Review-Workflow (ChatGPT Astra per Copy-Paste)

**Anlass:** Der User kann ChatGPT Astra nur per Text/Code füttern (keine Dateien,
keine Bilder). Statt Ad-hoc-Fragen gibt es jetzt eine dokumentierte, wiederholbare
Schleife: Fakten messen → Prompt bauen → User kopiert hin und zurück → Agent
extrahiert konkrete Parameter → Umsetzung + Messung → CI/PR → Feedback-Prompt.

**Neue Werkzeuge (alle reines Python, kein Blender/numpy):**
- `tools/blender/asset_audit.py` — erzeugt den Faktenblock für Prompts aus dem
  aktuellen Checkout (Zählung 26/35/104/15/910, Größen, Tris min/median/max,
  Budget 4000, Tris-Kosten aller Hardware-Helfer, 20 Treiber-Basistypen mit
  Teilen + Parametern, Kind-Flags inkl. DEAD-Flags, Layouts, Finishes, Stack-
  Höhen; `--prompt` ergänzt Palette C als Hex + glib-API; `--short` nur Kopf).
- `tools/blender/astra_prompt.py` — Prompt-Bibliothek 01–06/99 (Kritik+Roadmap,
  Woofer, Hörner, Hardware/Budget, Dark-Light-Lesbarkeit, freie Frage, Feedback).
  Jeder Prompt bettet Rolle + gemessene Fakten + Aufgabe + harte Grenzen +
  Antwortformat ein (~14–17 k Zeichen). Snapshots in `docs/astra/prompt_0*.md`.
- `tools/blender/check_assets.py` — schnelle Gates vor jedem CI-Lauf: baut alle
  910 (kind, scheme)-Paare und 104 Treiber-Varianten, prüft ≤ 4000 Tris,
  Determinismus (Hash-Vergleich), Farben aus Palette C, Treiber-Slots innerhalb
  der Gehäuse-Fläche, Stack-Referenzen, Manifest-Zählung → **OK in 4 s**.
- `.github/workflows/build-assets.yml`: neuer erster Schritt „Fast asset gates"
  (`check_assets.py`) vor dem Blender-Download.
- `docs/ASTRA_WORKFLOW.md` — Rollen, 7-Schritt-Loop, Prompt-Bibliothek,
  Antwort-Protokoll, Scorecard (7 Kriterien), harte Gates, Leitplanken.

**Befunde aus der Bestandsaufnahme für Runde 01** (in den Prompt eingebettet):
Kugelecken fix 0.115 m (152 Tris/Ecke = 608, 32–82 % kleiner Kabinette);
runde Treiber segs 12–20; Hörner als gerade `frustum_quads`; DEAD-Flags `pro`
(7 Kinds) und `steel_grille` (1); nur 3/35 Schemes mit glow-Mesh; nur sub18 mit
Kabeln; `tweeter_c`-Kapseln überlappen/ragen über die Gehäusehöhe;
`line_pro`-Treiber überlappen rechteckig.

**Verifikation:** `check_assets.py` RESULT OK (910 Paare, 104 Treiber,
130 Hash-Vergleiche, 15 Stacks, Manifest 910/104); `preview_assets.py` → 145 PNGs
in 21 s, byte-identisch zu `docs/models/`; `astra_prompt.py --list` + alle
Prompts 01–05 erzeugen fehlerfrei (~13,9–15,4 k Zeichen); CI-Lauf `53279466787`
(`build-assets.yml` auf Push `db5bbee`) **success** inkl. neuem Schritt „Fast asset
gates“ (50 s; Blender-Build + Previews + `ci_report.py` unverändert grün, keine
Asset-Änderung -> kein Bot-Commit).
