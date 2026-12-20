# Contributing to `js-studio`

Thank you for helping make `js-studio` a better browser-based 3D hand-animation studio!

## Getting Started

`js-studio` uses **zero build tools** — just pure HTML, CSS, Three.js, and ES Modules.

```bash
git clone https://github.com/Trigs-Interactive/js-studio.git
cd js-studio
python -m http.server 8000
```

Open `http://localhost:8000/reload_studio/` in a modern browser (Chromium or Firefox recommended).

## What Kind of Contributions Are Welcome

- **Animation workflow improvements:** per-part timeline swimlanes, undo/redo, copy/paste/mirror keyframes, curve editor, snapping, playback markers.
- **Export targets:** baking `THREE.AnimationClip` into `.glb`, Unreal/Unity/Godot adapter scripts.
- **Importers & rig helpers:** improved auto role-mapping, pivot editing, scale/axis orientation presets, better `.obj`/`.mtl`/`.fbx` material handling.
- **Demo rigs & templates:** clean, original or properly licensed procedural models (mechanical assemblies, props, doors, weapons, gadgets).
- **UI/UX & accessibility:** English/Romanian i18n toggle, responsive layout improvements, keyboard shortcuts.
- **Bug reports & browser testing:** reproducible steps, browser version, console errors, and screenshots.

## Conventions

- Keep code **plain ES modules** (`import` / `export`) with relative paths — no bundler required.
- Pin Three.js imports to the same version across all HTML pages (`three@0.170.0` currently).
- Keep all user file loading **100% client-side** (no remote uploads or telemetry).
- Maintain backwards compatibility with **Pattern JSON v1 & v2** when changing export/import logic.
- Do **not** commit personal paths, secrets, emails, or copyrighted/unlicensed 3D models.
- Never break GitHub Pages compatibility (test from a subpath if you touch URLs or assets).

## Checking Your Changes Before Opening a PR

```bash
node --check reload_studio/importers.js
node --check reload_studio/weapons_catalog.js
node --check ak47_threejs/ak47.js
node --check ak47_threejs/textures.js
node --check weapons_threejs/blueprint_lib.js
node --check weapons_threejs/ak105_magpul.js
python -m py_compile scripts/blend_to_glb_studio.py
```

If you edit inline `<script type="module">` code inside any `index.html`, verify it runs cleanly in the browser console with zero errors and check:
- Model import (`.glb`, `.obj`, `.fbx`) and unit normalization
- `4-Axis` and `6-Axis` sliders + 3D gizmo (`W`/`E`/`Q`)
- `Stepped`, `Linear`, `Ease` modes + `Onion Skin`
- `JSON` export/import round-trip
- `.webm` video recording

## Pull Request Checklist

- [ ] Clear description of what changed and why
- [ ] Screenshot or short `.webm`/GIF for visual or UI changes
- [ ] Relative paths verified (works via `python -m http.server` and GitHub Pages)
- [ ] No unused assets, temporary files, or personal local paths committed
- [ ] `README.md` updated if features, shortcuts, or schemas changed
