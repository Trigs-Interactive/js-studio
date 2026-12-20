// importers.js — Unified Blender asset importer (.glb/.gltf, .obj/.mtl, .fbx)
// + Unit/pivot normalization + Auto role-mapping for Reload Studio patterns.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';

const gltfLoader = new GLTFLoader();
const objLoader = new OBJLoader();
const mtlLoader = new MTLLoader();
const fbxLoader = new FBXLoader();

const ROLE_PATTERNS = [
  { role: 'Magazine',    re: /(mag(azine)?|drum|clip|shell_tube)/i },
  { role: 'BoltCarrier', re: /(bolt|carrier|charging|slide|handle|cocking|oprod|bcg)/i },
  { role: 'DustCover',   re: /(dust.?cover|top.?cover|cover|lid)/i },
  { role: 'Trigger',     re: /(trigger|sear|hammer)/i },
  { role: 'Stock',       re: /(stock|butt|brace|cheek|pad)/i },
  { role: 'Optic',       re: /(optic|red.?dot|holo|scope|sight|eotech|acog|lens)/i },
  { role: 'Muzzle',      re: /(muzzle|brake|flash|supp|silenc|comp|booster)/i },
  { role: 'Barrel',      re: /(barrel|gas.?tube|gas.?block|rod)/i },
  { role: 'Handguard',   re: /(handguard|hg|rail|forend|shroud|pump)/i },
  { role: 'Foregrip',    re: /(afg|foregrip|vertgrip|angled)/i },
  { role: 'Flashlight',  re: /(light|flash|laser|peq|torch)/i },
  { role: 'PistolGrip',  re: /(pistol.?grip|grip)/i },
  { role: 'Receiver',    re: /(receiver|body|frame|lower|upper|chassis)/i },
];

/**
 * Classifies a mesh/group into a standard reload role using name first,
 * then relative bounding-box position heuristics as a safe fallback.
 */
export function detectPartRole(name, obj, rootBox) {
  for (const { role, re } of ROLE_PATTERNS) {
    if (re.test(name || '')) return role;
  }

  // Fallback: bounding-box position heuristic (normalized to [0..1] inside rootBox)
  if (obj && rootBox) {
    const size = new THREE.Vector3();
    rootBox.getSize(size);
    const b = new THREE.Box3().setFromObject(obj);
    if (!b.isEmpty() && size.x > 1e-5 && size.y > 1e-5) {
      const c = new THREE.Vector3();
      b.getCenter(c);
      const nx = (c.x - rootBox.min.x) / size.x; // 0 = rear, 1 = muzzle (assuming +X)
      const ny = (c.y - rootBox.min.y) / size.y; // 0 = bottom, 1 = top
      const ps = new THREE.Vector3();
      b.getSize(ps);

      if (ny > 0.72 && ps.x < size.x * 0.28) return 'Optic';
      if (nx > 0.88) return 'Muzzle';
      if (nx < 0.24 && ps.x > size.x * 0.16) return 'Stock';
      if (ny < 0.38 && nx > 0.42 && nx < 0.70) return 'Magazine';
      if (ny < 0.42 && nx > 0.24 && nx <= 0.42) return 'PistolGrip';
      if (nx > 0.48 && nx < 0.82 && ps.x > size.x * 0.16) return 'Handguard';
    }
  }
  return 'Part';
}

/**
 * Computes auto unit-scale factor to normalize any imported weapon into meters (Y-up).
 * Handles Blender meters (~0.2..1.5), centimeters (~20..150), and millimeters (~200..1500).
 */
export function computeUnitScale(rootObj) {
  rootObj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rootObj);
  if (box.isEmpty()) return { scale: 1.0, label: '1.0× (gol)', sizeM: new THREE.Vector3() };

  const size = new THREE.Vector3();
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z);

  let scale = 1.0;
  let label = 'm (1×)';
  if (maxDim > 80) {
    scale = 0.001;
    label = 'mm → m (0.001×)';
  } else if (maxDim > 8) {
    scale = 0.01;
    label = 'cm → m (0.01×)';
  } else if (maxDim > 2.8) {
    scale = 0.1;
    label = 'dm → m (0.1×)';
  } else if (maxDim < 0.05 && maxDim > 1e-6) {
    scale = 100.0;
    label = 'micromodel → m (100×)';
  }

  return { scale, label, sizeM: size.clone().multiplyScalar(scale) };
}

/**
 * Extracts independent selectable sub-assemblies from an imported scene hierarchy.
 * Prefers named child groups/meshes right under the root, flattening overly deep single wrappers.
 */
export function extractInteractiveParts(rootObj) {
  let cursor = rootObj;
  // Unwrap single empty wrapper nodes (common in Blender GLB/FBX exports)
  for (let depth = 0; depth < 3; depth++) {
    if (cursor.children.length === 1 && !cursor.children[0].isMesh && cursor.children[0].children.length > 0) {
      cursor = cursor.children[0];
    } else break;
  }

  const candidates = [];
  if (cursor.children.length > 1) {
    for (const ch of cursor.children) {
      // Keep only nodes containing geometry
      let hasMesh = false;
      ch.traverse((o) => { if (o.isMesh) hasMesh = true; });
      if (hasMesh) candidates.push(ch);
    }
  } else {
    cursor.traverse((o) => {
      if (o.isMesh) candidates.push(o);
    });
  }

  // Fallback if everything was merged into one mesh
  if (candidates.length === 0) return [];

  // Deduplicate names cleanly
  const seen = new Map();
  return candidates.map((obj, idx) => {
    const raw = (obj.name || `Part_${idx + 1}`).trim();
    const count = seen.get(raw) || 0;
    seen.set(raw, count + 1);
    const name = count > 0 ? `${raw}_${count + 1}` : raw;
    return { name, obj };
  });
}

/**
 * Loads a FileList / Array<File> containing a weapon model (.glb, .gltf, .obj [+ .mtl], .fbx).
 * Rejects raw .blend files cleanly with an instruction pointing to blend_to_glb_studio.py.
 */
export async function importWeaponFiles(fileList, lang = 'en') {
  const isRo = lang === 'ro';
  const files = Array.from(fileList || []);
  if (!files.length) throw new Error(isRo ? 'Niciun fișier selectat.' : 'No file selected.');

  const byExt = (ext) => files.find((f) => f.name.toLowerCase().endsWith(ext));

  if (byExt('.blend')) {
    throw new Error(
      isRo
        ? 'Fișierele .blend nu se parsează direct în browser. Convertește cu: blender -b model.blend -P scripts/blend_to_glb_studio.py -- model.glb'
        : '.blend files cannot be parsed directly in the browser. Convert first with: blender -b model.blend -P scripts/blend_to_glb_studio.py -- model.glb'
    );
  }

  const glbFile = byExt('.glb') || byExt('.gltf');
  const objFile = byExt('.obj');
  const mtlFile = byExt('.mtl');
  const fbxFile = byExt('.fbx');

  const urlsToRevoke = [];
  const makeUrl = (f) => {
    const u = URL.createObjectURL(f);
    urlsToRevoke.push(u);
    return u;
  };

  try {
    let root = null;
    let format = '';
    let sourceName = '';
    let embeddedClips = [];

    if (glbFile) {
      format = glbFile.name.toLowerCase().endsWith('.gltf') ? 'GLTF' : 'GLB';
      sourceName = glbFile.name;
      // Support multi-file .gltf + textures/.bin via URLModifier
      const map = new Map();
      for (const f of files) map.set(f.name.toLowerCase(), makeUrl(f));
      const mgr = new THREE.LoadingManager();
      mgr.setURLModifier((url) => {
        const base = decodeURIComponent(url.split('/').pop() || '').toLowerCase();
        return map.get(base) || url;
      });
      const loader = new GLTFLoader(mgr);
      const gltf = await loader.loadAsync(map.get(glbFile.name.toLowerCase()));
      root = gltf.scene;
      embeddedClips = gltf.animations || [];
    } else if (objFile) {
      format = mtlFile ? 'OBJ+MTL' : 'OBJ';
      sourceName = objFile.name;
      const objUrl = makeUrl(objFile);
      if (mtlFile) {
        const mtlUrl = makeUrl(mtlFile);
        const materials = await mtlLoader.loadAsync(mtlUrl);
        materials.preload();
        objLoader.setMaterials(materials);
      } else {
        objLoader.setMaterials(null);
      }
      root = await objLoader.loadAsync(objUrl);
      // Give untextured OBJ meshes a crisp studio gunmetal PBR material
      if (!mtlFile) {
        const defaultMat = new THREE.MeshStandardMaterial({
          color: 0x5c6470,
          roughness: 0.44,
          metalness: 0.72,
        });
        root.traverse((o) => {
          if (o.isMesh) {
            o.material = defaultMat;
            if (!o.geometry.getAttribute('normal')) o.geometry.computeVertexNormals();
          }
        });
      }
    } else if (fbxFile) {
      format = 'FBX';
      sourceName = fbxFile.name;
      const fbxUrl = makeUrl(fbxFile);
      root = await fbxLoader.loadAsync(fbxUrl);
    } else {
      throw new Error(
        isRo
          ? 'Format nesuportat. Folosește .glb, .gltf, .obj (+ .mtl) sau .fbx.'
          : 'Unsupported format. Use .glb, .gltf, .obj (+ .mtl), or .fbx.'
      );
    }

    // Ensure shadows & sane roughness on all imported meshes
    root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        if (o.material && typeof o.material.roughness === 'number') {
          o.material.roughness = Math.max(0.08, Math.min(0.88, o.material.roughness));
        }
      }
    });

    const norm = computeUnitScale(root);
    return {
      root,
      format,
      sourceName,
      scaleApplied: norm.scale,
      scaleLabel: norm.label,
      sizeM: norm.sizeM,
      embeddedClips,
    };
  } finally {
    for (const u of urlsToRevoke) URL.revokeObjectURL(u);
  }
}

/**
 * Smooth quaternion-based keyframe sampling supporting:
 *   - 'step'   : real stop-motion discrete hold (no tweening!)
 *   - 'linear' : constant-speed linear pos + quaternion slerp
 *   - 'ease'   : smoothstep cubic pos + quaternion slerp
 */
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _qOut = new THREE.Quaternion();
const _eA = new THREE.Euler();
const _eB = new THREE.Euler();
const _eOut = new THREE.Euler();

export function sampleKeyframeTrack(arr, t, globalMode = 'step') {
  if (!arr || arr.length === 0) return null;
  if (t <= arr[0].t) return arr[0];
  if (t >= arr[arr.length - 1].t) return arr[arr.length - 1];

  for (let i = 0; i < arr.length - 1; i++) {
    const a = arr[i];
    const b = arr[i + 1];
    if (t >= a.t && t <= b.t) {
      const mode = a.interp || globalMode;
      if (mode === 'step') {
        // Real discrete stop-motion hold until the exact next keyframe!
        return a;
      }
      const rawU = (t - a.t) / Math.max(1e-5, b.t - a.t);
      const u = mode === 'ease' ? rawU * rawU * (3 - 2 * rawU) : rawU;

      // Quaternion SLERP rotation (zero gimbal lock in 6DoF!)
      _eA.set(
        THREE.MathUtils.degToRad(a.rx || 0),
        THREE.MathUtils.degToRad(a.ry || 0),
        THREE.MathUtils.degToRad(a.rz || 0),
        'XYZ'
      );
      _eB.set(
        THREE.MathUtils.degToRad(b.rx || 0),
        THREE.MathUtils.degToRad(b.ry || 0),
        THREE.MathUtils.degToRad(b.rz || 0),
        'XYZ'
      );
      _qA.setFromEuler(_eA);
      _qB.setFromEuler(_eB);
      _qOut.slerpQuaternions(_qA, _qB, u);
      _eOut.setFromQuaternion(_qOut, 'XYZ');

      return {
        x: a.x + (b.x - a.x) * u,
        y: a.y + (b.y - a.y) * u,
        z: a.z + (b.z - a.z) * u,
        rx: THREE.MathUtils.radToDeg(_eOut.x),
        ry: THREE.MathUtils.radToDeg(_eOut.y),
        rz: THREE.MathUtils.radToDeg(_eOut.z),
        interp: mode,
      };
    }
  }
  return arr[arr.length - 1];
}
