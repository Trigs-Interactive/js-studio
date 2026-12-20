# js-studio

Interactive **Three.js 3D Weapon Reload Studio** with **4-axis / 6-axis (6DoF)** controls, **stop-motion** playback (`Stepped` / `Linear` / `Ease` + quaternion `slerp`), **onion skinning (`-1 / +1`)**, **keyframe & `.webm` video recording**, and **Blender model import** (`.glb` / `.gltf`, `.obj` + `.mtl`, `.fbx`).

## Quick Start

Serve the repository over HTTP (ES modules do not run over `file://`):

```bash
python -m http.server 8000
```

Then open:
- **Reload Studio:** `/reload_studio/` (or root `/`, which redirects automatically)
- **AK-47 / AKM Procedural Viewer:** `/ak47_threejs/`
- **AK-105 Magpul 1:1 Blueprint Viewer:** `/weapons_threejs/`

## Features

- **4-Axis vs. 6-Axis Control**
  - **4-Axis (Constrained):** `X, Y, Z` + 1 selectable rotation axis (`Pitch Z` / `Yaw Y` / `Roll X`)
  - **6-Axis (6DoF):** simultaneous `X, Y, Z` + `Pitch`, `Yaw`, `Roll` with quaternion `slerp`
- **Stop-Motion & Timeline**
  - `Stepped` (default discrete hold), `Linear`, and `Ease` globally or **per keyframe**
  - Adjustable `FPS` (`12 / 24 / 30 / 60`), `< Key` / `Key >` frame stepping
  - **Onion Skinning (`-1 / +1`)** ghost frames (cyan previous, amber next)
  - Live **`REC`** keyframe capture & **`.webm` video recording** (`MediaRecorder`)
  - **Pattern JSON v2** export/import (`{ version, weaponId, duration, fps, interpMode, dofMode, tracks }`, backwards-compatible with v1)
- **Blender Import (Button or Drag & Drop)**
  - **`.glb` / `.gltf`** (recommended — preserves hierarchy, pivots, PBR materials & textures)
  - **`.obj` (+ optional `.mtl`)**
  - **`.fbx`**
  - Auto unit normalization (`mm` / `cm` / `dm` → meters, `Y-up`) and **auto role mapping** (`Magazine`, `BoltCarrier`, `DustCover`, `Stock`, `Optic`, `Muzzle`, `Barrel`, `Handguard`, `Foregrip`, `Flashlight`, `PistolGrip`, `Trigger`, `Receiver`)
  - For `.blend` files, convert headlessly first:
    ```bash
    blender -b input.blend -P scripts/blend_to_glb_studio.py -- output.glb
    ```

## Built-in Procedural Models

- **`AK-105 Magpul`** (`weapons_threejs/ak105_magpul.js`): multi-part calibrated Three.js build with photo projection, PBR, and clay modes plus orthographic 50% overlay.
- **`AK-47 / AKM Classic`** (`ak47_threejs/ak47.js`): procedural `1024×1024` Sobel normal-mapped PBR rifle with angle-split normals, helical recoil spring, and chrome gas piston.

## Shortcuts

- `W` — Translate gizmo
- `E` — Rotate gizmo
- `Q` — Hide gizmo
- `K` — Add keyframe at current frame
- `Space` — Play / Pause
