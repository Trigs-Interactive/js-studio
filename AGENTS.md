# AGENTS.md — Guide for AI Coding Agents in `js-studio`

`js-studio` is a **zero-build, client-side Three.js ES module studio** for animating 3D models by hand (stop-motion and smooth, 4/6 axes, keyframe/video recording, Blender asset import).

## Core Principles & Hard Rules

1. **Stay zero-build & static-host friendly.**
   - Do not introduce Webpack, Vite, React, TypeScript, or `node_modules` unless the maintainer explicitly asks.
   - All paths must be **relative** so the app runs cleanly both on `localhost` and on GitHub Pages (`/js-studio/`).
   - Pin Three.js CDN imports consistently across HTML entry points (currently `three@0.170.0` from `cdn.jsdelivr.net`).
2. **Client-side privacy & safety.**
   - Never add telemetry, analytics, remote uploads, or backend endpoints for user models.
   - Imported `.glb`/`.gltf`/`.obj`/`.mtl`/`.fbx` files and recorded `.webm`/`.json` outputs must stay strictly in local browser memory.
   - Never commit personal paths (`C:\...`, `G:\...`, `/Users/...`), usernames, IPs, emails, API keys, or secrets.
3. **Preserve backward compatibility for animation patterns.**
   - Exported pattern JSON uses `version: 2`: `{ version, weaponId, duration, fps, interpMode, dofMode, tracks: { [partName]: { role, keys: [{ t, x, y, z, rx, ry, rz, interp }] } } }`.
   - Importers must continue accepting `version: 1` where `tracks[partName]` is a plain array of keyframes.
4. **Geometry & animation accuracy.**
   - Use **quaternion `slerp`** (`THREE.Quaternion.slerpQuaternions`) for `linear` and `ease` rotations — never raw Euler lerp in 6DoF.
   - In `step` mode, hold the previous keyframe cleanly without tweening, and quantize scrub/frame stepping to `fps`.
   - Preserve pivot/rest-pose separation (`basePos`, `baseRot`, `scaleFactor`) so repeated resets and playback never drift.
   - Do not add raw `.blend` parsing in the browser; keep conversion in `scripts/blend_to_glb_studio.py`.
5. **Minimal, surgical changes & honest verification.**
   - Run syntax checks on every JS/Python file you touch (see below) and verify relative imports exist.
   - Never claim visual/WebGL verification unless you actually rendered and inspected the page in a browser.

## File Map

- `index.html` — root redirect to `./reload_studio/`.
- `reload_studio/index.html` — main studio UI, `EN/RO` switcher, `3D Studio | Workflow (Nodes)` tabs, 4/6-axis controls, timeline, stop-motion engine, onion skinning, `TransformControls`, `MediaRecorder`, JSON v2 export/import.
- `reload_studio/workflow.js` — node-based animation workflow (`Part`, `Move`, `Rotate`, `Transform`, `Wait`, `Reset`, `Output`) compiling chains into studio keyframes.
- `reload_studio/importers.js` — `importWeaponFiles`, `computeUnitScale`, `detectPartRole`, `extractInteractiveParts`, `sampleKeyframeTrack`.
- `reload_studio/weapons_catalog.js` — standalone demo model registry (must never reference missing external files).
- `ak47_threejs/` — procedural AK-47 / AKM with `1024×1024` Sobel normal-mapped PBR textures and internals.
- `weapons_threejs/` — reusable 1:1 blueprint geometry helpers + `ak105_magpul.js` + reference image in `refs/`.
- `scripts/blend_to_glb_studio.py` — headless Blender CLI `.blend` → `.glb` exporter.

## Verification Commands

```bash
# JS syntax checks
node --check reload_studio/importers.js
node --check reload_studio/weapons_catalog.js
node --check ak47_threejs/ak47.js
node --check ak47_threejs/textures.js
node --check weapons_threejs/blueprint_lib.js
node --check weapons_threejs/ak105_magpul.js

# Python syntax check
python -m py_compile scripts/blend_to_glb_studio.py

# Local smoke test
python -m http.server 8000
# Open http://localhost:8000/reload_studio/
```

## Repo Hygiene

- Keep commits focused and descriptive.
- Update `README.md` if you add user-facing features, shortcuts, formats, or change the JSON schema.
- Respect `LICENSE` when adding third-party code or assets (never commit unverified copyrighted models/textures).
