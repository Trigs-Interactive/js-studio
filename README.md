Early alpha!


#You Don't know how to prompt an AI for a complex animation? Block it in 30 seconds by hand, export JSON + .webm, and hand it to your AI as a reference!

# js-studio 

**A lightweight, zero-build browser studio for animating your own 3D projects by hand — easily.**

try it at https://trigs-interactive.github.io/js-studio/reload_studio/ 

`js-studio` is a pure **Three.js + ES Modules** animation workbench designed for creators, indie developers, and hobbyists who want to open a 3D model in the browser, grab its parts with their mouse or precision axis sliders, block out **hand-crafted stop-motion or smooth animations** (weapon reloads, mechanical assemblies, props, gadgets), record them live, and export reusable animation data — **without needing a heavy DCC suite open or a complex build pipeline.**

---

## Vision (What This Wants to Become)

A fast, open-source, self-contained **hand-animation studio in the browser**:
- Drop in **any** multi-part 3D model (`.glb` / `.gltf`, `.obj`, `.fbx`) and start animating in seconds.
- Switch effortlessly between **constrained 4-axis blocking** (great for clean mechanical pulls like magazines, bolts, sliders, drawers) and **full 6DoF (`X, Y, Z + Pitch, Yaw, Roll`)** with gimbal-free quaternion `slerp`.
- Block crisp **stop-motion** poses (`Stepped`, `12/24/30/60 FPS`, onion skinning `-1/+1`) first, then flip individual steps to `Linear` or `Ease` when refining timing.
- Export clean **JSON patterns** (and, on the roadmap, direct `.glb` / baked animation clip export) ready for game engines like Unreal, Unity, or Godot.

---

## What It Does Today (Current Status)

| Feature | Status | Notes |
|---|---|---|
| **Reload Studio UI (`reload_studio/`)** | Working | Pure HTML/CSS/ES modules, zero bundler, `EN / RO` switcher top-right |
| **Workflow (Nodes) Tab (`reload_studio/workflow.js`)** | Working | Visual node graph (`Part → Move / Rotate / 6DoF / Wait / Reset → Output`) compiled to real keyframes (`Ctrl+Enter`) |
| **4-Axis / 6-Axis (6DoF) Selector** | Working | `4-Axis`: `X, Y, Z` + 1 active rotation axis; `6-Axis`: simultaneous `Pitch/Yaw/Roll` |
| **Quaternion `slerp` Interpolation** | Working | Used for `Linear` and `Ease` modes (avoids gimbal lock) |
| **True Stop-Motion (`Stepped`)** | Working | Default discrete hold; **per-keyframe** override (`Stepped` / `Linear` / `Ease`) |
| **Adjustable `FPS` (`12 / 24 / 30 / 60`)** | Working | Discrete frame quantization in `Stepped` mode + `< Key` / `Key >` navigation |
| **Onion Skinning (`-1 / +1`)** | Working | Cyan ghost (previous key) & amber ghost (next key) for the active part |
| **3D Gizmo (`TransformControls`)** | Working | `W` Translate, `E` Rotate, `Q` Hide + click-to-select raycasting |
| **Live Keyframe Recording (`● REC`)** | Working | Captures keyframes onto the timeline while you drag parts live |
| **Video Recording (`.webm`)** | Working | Captures canvas stream via browser `MediaRecorder` |
| **Pattern JSON v2 Export / Import** | Working | Saves `{ version, weaponId, duration, fps, interpMode, dofMode, tracks }`; imports v1 arrays too |
| **Blender Model Import (Button / Drag & Drop)** | Working | `.glb` / `.gltf` (multi-file friendly), `.obj` (+ `.mtl`), `.fbx` |
| **Unit Normalization & Role Auto-Mapping** | Working | Auto-scales `mm/cm/dm` → meters (`Y-up`) & tags common part roles by name + bbox |
| **`.blend` → `.glb` Helper Script** | Included | Headless Blender CLI script at `scripts/blend_to_glb_studio.py` |
| **Built-in Demo Models** | Included | `AK-105 Magpul` (`weapons_threejs/`) & `AK-47 / AKM Classic` (`ak47_threejs/`) |

### Honest Current Limitations
- **GitHub Pages** must be enabled in repository settings (**Settings → Pages → Source: `Deploy from a branch` → `main` / `/ (root)`**) before the hosted URL serves live.
- **No direct `.blend` parser in browser** — convert `.blend` to `.glb` first using `scripts/blend_to_glb_studio.py`.
- **Single-track visual bar** — all part keyframes appear on a shared bar (selected part highlighted; other parts dimmed). Per-part swimlanes and curve editor are planned.
- **No GLB animation bake yet** — exports animation data as JSON and video as `.webm`.
- **Requires internet** to load `three@0.170.0` from `cdn.jsdelivr.net` (vendoring optional later).
- **Browser compatibility** — `.webm` recording requires a browser supporting `canvas.captureStream` + `MediaRecorder` (Chromium/Firefox).

---

## Quick Start (Local)

ES modules cannot run over `file://` due to browser CORS rules. Start any static HTTP server from the repo root:

```bash
python -m http.server 8000
```

Then open:
- **Reload Studio (main app):** `http://localhost:8000/reload_studio/` (or root `/`, which redirects there)
- **AK-47 / AKM Procedural Viewer:** `http://localhost:8000/ak47_threejs/`
- **AK-105 Magpul 1:1 Blueprint Viewer:** `http://localhost:8000/weapons_threejs/`

### Enabling GitHub Pages (Live Hosted Studio)
1. Go to repository **Settings → Pages**.
2. Set **Source** to **Deploy from a branch**.
3. Choose branch **`main`** and folder **`/ (root)`**, then click **Save**.
4. Once deployed, the studio runs at `https://<owner>.github.io/js-studio/`.

---

## Workflow: Animate Your Own Blender Project

1. Export from Blender as **`.glb` (recommended)** — or run the headless helper:
   ```bash
   blender -b your_model.blend -P scripts/blend_to_glb_studio.py -- your_model.glb
   ```
   *(Keep separate moving pieces as distinct objects or groups in Blender — e.g. `Magazine`, `BoltCarrier`, `Door`, `Lid`, `Lever` — so each gets its own pivot and track.)*
2. Drag & drop the `.glb` / `.gltf` (or `.obj` + `.mtl`, or `.fbx`) anywhere onto the **Reload Studio** viewport.
3. The studio auto-normalizes units to meters (`Y-up`), centers the root pivot, and maps part roles.
4. Pick a part (click in 3D or in the left list), animate with **4-Axis** or **6-Axis** sliders or the 3D gizmo (`W`/`E`/`Q`), toggle **`Stepped` / `Linear` / `Ease`** and **`Onion Skin`**, then hit **`● REC`** or **`K`** to place keyframes.
5. Export your animation as **`.json`** (`Exportă JSON`) or record a **`.webm`** video (`🎥 Video`).

---

## Repository Structure

```text
js-studio/
├── index.html                        # Redirect to ./reload_studio/ (GitHub Pages root)
├── reload_studio/
│   ├── index.html                    # Main 4/6-axis stop-motion animation studio, EN/RO switcher & recorder
│   ├── workflow.js                   # Node-based animation workflow tab (Part/Move/Rotate/6DoF/Wait/Reset → Output)
│   ├── importers.js                  # GLB/GLTF, OBJ/MTL, FBX loader + unit norm + role mapper + quat slerp
│   └── weapons_catalog.js            # Standalone catalog of built-in procedural demo models
├── ak47_threejs/
│   ├── index.html                    # Procedural AK-47 / AKM studio viewer
│   ├── ak47.js                       # Hard-surface AKM geometry + helical spring & piston internals
│   └── textures.js                   # 1024x1024 procedural Sobel normal-mapped PBR textures
├── weapons_threejs/
│   ├── index.html                    # 1:1 blueprint verification viewer (ortho 50% overlay)
│   ├── blueprint_lib.js              # Reusable Three.js loft/extrude/photo-UV geometry helpers
│   ├── ak105_magpul.js               # Multi-part AK-105 Magpul built from reference dimensions
│   └── refs/ak105_magpul.jpg         # Reference sheet for 1:1 photo projection & overlay
├── scripts/
│   └── blend_to_glb_studio.py        # Headless Blender -> GLB exporter
├── AGENTS.md                         # Guide for AI coding agents
├── CONTRIBUTING.md                   # How to contribute
├── SECURITY.md                       # Security policy & browser threat model
└── LICENSE                           # Repository license
```

---

## Keyboard Shortcuts (`reload_studio/`)

| Key | Action |
|---|---|
| `W` | Translate gizmo |
| `E` | Rotate gizmo |
| `Q` | Hide gizmo |
| `K` | Capture keyframe on current frame |
| `Space` | Play / Pause |

---

## Roadmap

- Per-part timeline swimlanes + copy/paste/mirror keyframes
- Undo / Redo history stack (`Ctrl+Z` / `Ctrl+Y`)
- Pivot editing & custom socket offsets directly in the browser
- Export baked animations directly into `.glb` (`THREE.AnimationClip` via `GLTFExporter`)
- Optional English / Romanian UI language toggle
- Optional local/offline vendored Three.js bundle
- Non-weapon generic templates (doors, chests, turrets, mechanical rigs)
- Automated headless browser smoke tests (zero console errors, import/export round-trip)

---

## Project Docs

- [CONTRIBUTING.md](CONTRIBUTING.md) — contributing guidelines & PR checklist
- [SECURITY.md](SECURITY.md) — security reporting & privacy guarantees
- [AGENTS.md](AGENTS.md) — rules and architecture notes for AI coding agents
- [LICENSE](LICENSE) — full license text
