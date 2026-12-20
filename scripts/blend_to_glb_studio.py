"""Convert a .blend file headlessly into a clean Y-up, meters GLB for Reload Studio.

Usage:
  blender -b input.blend -P blend_to_glb_studio.py -- output.glb
"""
import os
import sys
import bpy

if "--" not in sys.argv:
    raise SystemExit("Expected -- <output.glb>")
out_path = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
os.makedirs(os.path.dirname(out_path), exist_ok=True)

# Keep only mesh/empty hierarchy cleanly, pack textures, apply modifiers, Y-up GLB
bpy.ops.file.pack_all()
bpy.ops.export_scene.gltf(
    filepath=out_path,
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_texcoords=True,
    export_normals=True,
    export_materials="EXPORT",
    export_animations=True,
)
print(f"Exported GLB ready for Reload Studio: {out_path}")
