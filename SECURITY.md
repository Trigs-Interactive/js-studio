# Security Policy

## Supported Versions

Only the latest commit on the **`main`** branch is actively maintained.

| Branch / Version | Supported |
|---|---|
| `main` (latest) | Yes |
| Older commits | No |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report privately via **GitHub Private Vulnerability Reporting / Security Advisories** in this repository (`Security → Advisories → Report a vulnerability`).

Include:
- Affected file(s) or module(s)
- Reproduction steps or proof of concept
- Browser/OS version (for client-side issues)
- Impact assessment

We will acknowledge reports and work on a fix as promptly as possible.

## Security Model & Scope

`js-studio` is a **purely client-side static web application**:

- **No backend / no server-side processing:** there are no APIs, accounts, databases, or cloud storage endpoints.
- **No telemetry or tracking:** no analytics scripts or external data collection.
- **Local file privacy:** models dropped or selected (`.glb`, `.gltf`, `.obj`, `.mtl`, `.fbx`) and imported `.json` animation patterns are parsed strictly inside browser memory via `URL.createObjectURL` and `File.text()`, and object URLs are revoked after loading.
- **External CDN dependency:** Three.js (`three@0.170.0`) is loaded from `cdn.jsdelivr.net`. If you deploy in a strict or air-gapped environment, mirror/vendor the Three.js ES module bundle locally.
- **Untrusted 3D files & JSON:** do not open untrusted `.fbx`, `.gltf`, or `.json` files if you are concerned about browser DoS (excessive polygon counts or memory usage).
- **Blender helper script (`scripts/blend_to_glb_studio.py`):** only run `blender -b <file.blend> -P scripts/blend_to_glb_studio.py` on `.blend` files you trust (Blender itself can execute embedded Python scripts inside `.blend` files unless `--disable-autoexec` is passed).

### Out of Scope
- Denial-of-service caused solely by loading an extremely large local 3D mesh into WebGL.
- Issues inside third-party browser extensions or pinned upstream dependencies not exploitable via this repository (report upstream to Three.js / Blender).
