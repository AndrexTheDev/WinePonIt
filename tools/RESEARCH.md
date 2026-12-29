# Research: Blender → GLB speaker cabinets & CC0 animation sources

_Phase 2 research log — everything here is verified in this repo (paths, scripts,
measured numbers), not copied from marketing pages._

## 1. From reference illustrations to 3D cabinets

The three reference images (dancehall sound-system towers) share a clear design
grammar. Extracted via palette sampling + visual study (`tools/blender/cabgen.py`
encodes it as parameters):

| Element | Reference | Implementation |
|---|---|---|
| **Colour blocking** | vertical red/yellow/green panels (rasta), gold bands, black cabs, navy/cream comic variant | `SCHEMES` in `cabgen.py`: `rasta`, `rasta_g`, `rasta_y`, `gold`, `black`, `wood`, `cream`, `ice`, `vector`, `vector_r`, `mono`. Pattern modes `v` (vertical stripes), `h` (horizontal), `diag` (diagonal band, polygon-clipped), `n` (plain). |
| **Woofers** | 18″/15″ cones with visible surround, ribbed look, gold or white dust caps, 4–6 screws | `build_driver()`: flat basket ring + screws + dark rubber surround torus + closed cone funnel + dust-cap dome. Caps: `cap_gold`, `cap_white`, `cap_silver`. |
| **Horns / tweeters** | square horn mouths with darker throat, 4-small-tweeter packs | `horn_sq` (0.46×0.17 m), `horn_rect` (0.72×0.30), `horn_line`; `tweeter` (4 per cab in the `tweeter` kind). Horn walls use `ring_quads` (outer mouth → throat, double shell). |
| **Bass-reflex ports** | slotted ports under the big sub, round ports on the kick | `port_slot` (recessed rectangular tunnel), `port_round` (flange annulus + dark tube). |
| **Hardware** | steel corner protectors, side & top recessed handles, input plates with coloured jacks | `corner_caps`, `handle_side`, `handle_top`, `input_plate` (red/yellow/green RCA-style jacks). |
| **Seams / outlines** | bold black seam lines around baffles (comic style) | `seam_lines` (4 thin plates on the baffle edges). |
| **LED accents** | glowing rim around cones / LED bar | Separate `glow` solid exported as a second mesh using the shared emissive material; per-driver `ring` part too. |

Colours measured from the reference JPEGs: bg `#f0f0f0`/`#f0f0d8`, black
`#181818`/`#303030`, red `#901818`/`#781818`, green `#306030`/`#184818`,
gold `#a87818`/`#c09018`/`#f0c000`, grey `#a8a8a8`/`#484848` → linearised in `C`.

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

### Results (this build)

* **8 cabinet kinds**: `sub18` (1.16×0.96×0.86 m, 18″ driver, 2 slotted ports),
  `kick15` (0.98×0.76×0.68, 15″, 2 round ports), `mid12` (0.84×0.64×0.56, 12″, slatted grille),
  `top12` (0.78×0.62×0.55, square horn + 10″), `line` (0.96×0.42×0.52, 2×10″ line element),
  `horncab` (0.88×0.46×0.62, big rectangular horn), `tweeter` (0.74×0.20×0.28, 4× tweeter),
  `scoop` (1.06×0.86×0.92, 18″ + big scoop mouth).
* **11 colour schemes × 8 kinds = 88 cabinet GLBs** (3.3 MB total, 86–1096 tris each) + 8 driver GLBs (193 KB, 124–1024 tris).
* **7 stack presets** (`manifest.stacks`): `soundsystem`, `dub`, `festival`, `rasta`,
  `bank`, `club`, `scoop` — each a bottom→top list with cumulative z offsets and total height.
* **Runtime**: `src/scene/CabinetLibrary.js` loads `manifest.json` + GLBs (shared
  geometry, one draw call per cabinet mesh + per driver-part instanced mesh).
  `src/scene/SpeakerStack.js` (rewritten) = cabinet meshes + `InstancedMesh` driver bank,
  animated by bass/beat (cone push + scale, stack bounce), palette-driven glow via a
  single shared `MeshStandardMaterial` (rings + LED strips).
* **Measured frame cost** (headless SwiftShader, `lowEnd=true` for the shot, 4 stacks):
  full = **179 draw calls / 48 103 tris**, low-end (2 stacks, no postfx) = **114 / 30 602**
  — vs. Phase 1's 198 / 56 143 (full) and 163 / 50 306 (low-end). The GLB swap *reduced* both.
  Default boot (vibe neon, film cam, 1 dancer): 151→179 calls incl. dancers, see README numbers.
* In-sandbox testing without a GPU: `/tmp/bpyenv` (bpy 4.2.23 pip module) needs
  `LD_LIBRARY_PATH=/tmp/xstub` (stub X11/GL libs) — the sandbox has no system Blender.
  The CI runner (`ubuntu-latest`) downloads the official Blender 4.2.23 LTS tarball.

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

* **User-assembled towers**: `manifest.json` already separates kinds, schemes, driver
  slots and stack levels; a custom stack is just `{levels:[{kind, scheme}], height}`
  → `CabinetLibrary.buildStack` can take an arbitrary list instead of a preset id
  (planned UI: tower builder, persisted in localStorage; optional image → palette
  via canvas colour extraction → nearest scheme).
* More schemes/cabinets are pure data in `cabgen.py` (no code changes needed in JS:
  the manifest drives the library).
* Dancers: swap in KayKit adventurer characters or Quaternius clips via the same
  merge script; style sequences are data in `DANCE_STYLES`.
