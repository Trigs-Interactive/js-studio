// blueprint_lib.js — Reusable Three.js 1:1 Blueprint Geometry Engine
// Converts exact side/top/front photo measurements into clean hard-surface Three.js meshes.
//
// Photo convention (same as Assets_fix/scripts/ak105_hd_lib.py):
//   u, v = displayed blueprint px (2576 x 1449 reference frame)
//   Blender world: X = -(u - U0) * S (muzzle +X), Z = -(v - V0) * S (up +Z), +Y = photo/left side
// Three.js right-handed world (proper +90° X rotation, det = +1, ZERO mirroring):
//   x = X_bl  (+X = muzzle forward)
//   y = Z_bl  (+Y = up)
//   z = -Y_bl (-Z = photo/left side, +Z = shooter's right side)

import * as THREE from 'three';

export const MM = 0.001;

/** Convert Blender/photo coordinates (x_bl, y_bl, z_bl) -> Three.js (x, y, z) */
export function blToThree(x, y, z) {
  return new THREE.Vector3(x, z, -y);
}

/**
 * Angle-threshold split-normal shading (equivalent to Blender's Shade Smooth by Angle).
 * Gives razor-sharp specular highlights along machined/stamped creases while keeping curves smooth.
 */
export function applyAutoSmoothNormals(geometry, creaseAngleDeg = 34) {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const posAttr = geo.getAttribute('position');
  const vertCount = posAttr.count;
  const triCount = Math.floor(vertCount / 3);

  const quant = (v) => Math.round(v * 20000); // 0.05 um quantization in meters
  const keyOf = (i) =>
    `${quant(posAttr.getX(i))},${quant(posAttr.getY(i))},${quant(posAttr.getZ(i))}`;

  const faceNormals = new Float32Array(triCount * 3);
  const faceAreas = new Float32Array(triCount);
  const adjMap = new Map();

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fn = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    a.fromBufferAttribute(posAttr, i0);
    b.fromBufferAttribute(posAttr, i0 + 1);
    c.fromBufferAttribute(posAttr, i0 + 2);
    e1.subVectors(b, a);
    e2.subVectors(c, a);
    fn.crossVectors(e1, e2);
    const area2 = fn.length();
    faceAreas[t] = area2;
    if (area2 > 1e-12) fn.divideScalar(area2);
    else fn.set(0, 1, 0);
    faceNormals[t * 3] = fn.x;
    faceNormals[t * 3 + 1] = fn.y;
    faceNormals[t * 3 + 2] = fn.z;

    for (let k = 0; k < 3; k++) {
      const key = keyOf(i0 + k);
      let list = adjMap.get(key);
      if (!list) {
        list = [];
        adjMap.set(key, list);
      }
      list.push(t);
    }
  }

  const cosT = Math.cos((creaseAngleDeg * Math.PI) / 180);
  const normals = new Float32Array(vertCount * 3);

  for (let t = 0; t < triCount; t++) {
    const fnx = faceNormals[t * 3];
    const fny = faceNormals[t * 3 + 1];
    const fnz = faceNormals[t * 3 + 2];
    const base = t * 3;
    for (let k = 0; k < 3; k++) {
      const vi = base + k;
      const list = adjMap.get(keyOf(vi));
      let sx = 0, sy = 0, sz = 0;
      for (let m = 0; m < list.length; m++) {
        const g = list[m];
        const gnx = faceNormals[g * 3];
        const gny = faceNormals[g * 3 + 1];
        const gnz = faceNormals[g * 3 + 2];
        if (fnx * gnx + fny * gny + fnz * gnz >= cosT) {
          const w = faceAreas[g] + 1e-12;
          sx += gnx * w;
          sy += gny * w;
          sz += gnz * w;
        }
      }
      const len = Math.hypot(sx, sy, sz);
      if (len > 1e-12) {
        normals[vi * 3] = sx / len;
        normals[vi * 3 + 1] = sy / len;
        normals[vi * 3 + 2] = sz / len;
      } else {
        normals[vi * 3] = fnx;
        normals[vi * 3 + 1] = fny;
        normals[vi * 3 + 2] = fnz;
      }
    }
  }

  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return geo;
}

/** Ensures outward winding via signed volume of a closed triangle mesh */
export function ensureOutwardWinding(geo) {
  const pos = geo.getAttribute('position');
  const idx = geo.getIndex();
  const triCount = idx ? idx.count / 3 : pos.count / 3;
  let vol = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const bc = new THREE.Vector3();
  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3;
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i1);
    c.fromBufferAttribute(pos, i2);
    bc.crossVectors(b, c);
    vol += a.dot(bc);
  }
  if (vol < 0) {
    if (idx) {
      const arr = idx.array;
      for (let t = 0; t < triCount; t++) {
        const tmp = arr[t * 3 + 1];
        arr[t * 3 + 1] = arr[t * 3 + 2];
        arr[t * 3 + 2] = tmp;
      }
      idx.needsUpdate = true;
    } else {
      for (let t = 0; t < triCount; t++) {
        const i1 = t * 3 + 1;
        const i2 = t * 3 + 2;
        const tx = pos.getX(i1), ty = pos.getY(i1), tz = pos.getZ(i1);
        pos.setXYZ(i1, pos.getX(i2), pos.getY(i2), pos.getZ(i2));
        pos.setXYZ(i2, tx, ty, tz);
      }
      pos.needsUpdate = true;
    }
  }
  return geo;
}

/**
 * Pure Three.js loft (exact counterpart to ak105_hd_lib.py `loft()`):
 * rings in Blender world coords [[x,y,z], ...]; closed=true creates hollow closed lathe!
 */
export function loftBL(rings, closed = false, creaseDeg = 34) {
  const m = rings.length;
  const n = rings[0].length;
  const pos = [];
  const idx = [];

  for (let r = 0; r < m; r++) {
    for (let i = 0; i < n; i++) {
      const p = rings[r][i];
      // Map (x_bl, y_bl, z_bl) -> Three.js (x_bl, z_bl, -y_bl)
      pos.push(p[0], p[2], -p[1]);
    }
  }

  const segs = closed ? m : m - 1;
  for (let a = 0; a < segs; a++) {
    const b = (a + 1) % m;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      idx.push(a * n + i, a * n + j, b * n + j, a * n + i, b * n + j, b * n + i);
    }
  }

  if (!closed) {
    // Fan cap start & end via centroid for clean planar caps on non-convex or convex rings
    const addCap = (ringIdx) => {
      const base = ringIdx * n;
      let cx = 0, cy = 0, cz = 0;
      for (let i = 0; i < n; i++) {
        cx += pos[(base + i) * 3];
        cy += pos[(base + i) * 3 + 1];
        cz += pos[(base + i) * 3 + 2];
      }
      const cIdx = pos.length / 3;
      pos.push(cx / n, cy / n, cz / n);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if (ringIdx === 0) idx.push(cIdx, base + j, base + i);
        else idx.push(cIdx, base + i, base + j);
      }
    };
    addCap(0);
    addCap(m - 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  ensureOutwardWinding(geo);
  return creaseDeg > 0 ? applyAutoSmoothNormals(geo, creaseDeg) : (geo.computeVertexNormals(), geo);
}

/** 2D helpers */
export function linspace(a, b, n, endpoint = true) {
  const out = [];
  if (n <= 1) return [a];
  const d = endpoint ? (b - a) / (n - 1) : (b - a) / n;
  for (let i = 0; i < n; i++) out.push(a + d * i);
  return out;
}

export function lerp1(x, xs, ys) {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  for (let i = 0; i < xs.length - 1; i++) {
    if (x >= xs[i] && x <= xs[i + 1]) {
      const t = (x - xs[i]) / (xs[i + 1] - xs[i]);
      return ys[i] + (ys[i + 1] - ys[i]) * t;
    }
  }
  return ys[ys.length - 1];
}

export function arc(c, rad, a0, a1, n = 12) {
  return linspace(a0, a1, n).map((deg) => {
    const r = (deg * Math.PI) / 180;
    return [c[0] + rad * Math.cos(r), c[1] + rad * Math.sin(r)];
  });
}

export function sq(x0, y0, x1, y1, q, n = 6) {
  const r = Math.min(q, (x1 - x0) * 0.48, (y1 - y0) * 0.48);
  return [
    ...arc([x1 - r, y0 + r], r, -90, 0, n),
    ...arc([x1 - r, y1 - r], r, 0, 90, n),
    ...arc([x0 + r, y1 - r], r, 90, 180, n),
    ...arc([x0 + r, y0 + r], r, 180, 270, n),
  ];
}

export function stad(x0, x1, r0, r1, n = 12) {
  const q = (r1 - r0) / 2;
  return [
    ...arc([x1 - q, r0 + q], q, -90, 90, n),
    ...arc([x0 + q, r0 + q], q, 90, 270, n),
  ];
}

export function roundPoly(L, n = 6) {
  const out = [];
  const len = L.length;
  for (let i = 0; i < len; i++) {
    const [x, y, rad] = L[i];
    const pPrev = L[(i - 1 + len) % len];
    const pNext = L[(i + 1) % len];
    let px = pPrev[0] - x, py = pPrev[1] - y;
    let qx = pNext[0] - x, qy = pNext[1] - y;
    const lp = Math.hypot(px, py) || 1;
    const lq = Math.hypot(qx, qy) || 1;
    px /= lp; py /= lp;
    qx /= lq; qy /= lq;
    const r = Math.min(rad || 0, lp * 0.45, lq * 0.45);
    if (r > 1.0) {
      for (const t of linspace(0, 1, n)) {
        const u = 1 - t;
        out.push([
          x + px * r * u * u + qx * r * t * t,
          y + py * r * u * u + qy * r * t * t,
        ]);
      }
    } else {
      out.push([x, y]);
    }
  }
  return out;
}

export function spline2D(pts, count) {
  const vecs = pts.map(([x, y]) => new THREE.Vector2(x, y));
  const curve = new THREE.SplineCurve(vecs);
  return curve.getPoints(count - 1).map((v) => [v.x, v.y]);
}

/** Inward miter offset of a closed 2D polygon */
export function offs(L, d) {
  const n = L.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = L[i];
    const b = L[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const s = Math.sign(area) || 1;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = L[(i - 1 + n) % n];
    const c = L[i];
    const q = L[(i + 1) % n];
    let e1x = c[0] - p[0], e1y = c[1] - p[1];
    let e2x = q[0] - c[0], e2y = q[1] - c[1];
    const l1 = Math.hypot(e1x, e1y) || 1;
    const l2 = Math.hypot(e2x, e2y) || 1;
    e1x /= l1; e1y /= l1;
    e2x /= l2; e2y /= l2;
    const n1x = -e1y * s, n1y = e1x * s;
    const n2x = -e2y * s, n2y = e2x * s;
    const mx = n1x + n2x, my = n1y + n2y;
    const denom = Math.max(0.35, mx * n1x + my * n1y);
    out.push([c[0] + (mx / denom) * d, c[1] + (my / denom) * d]);
  }
  return out;
}

/**
 * Creates a calibrated blueprint Crop helper matching ak105_hd_lib.py exactly.
 * World origin & scale come from the weapon's calibration parameters.
 */
export function createCalib(S, U0, V0) {
  const X = (u) => -(u - U0) * S;
  const Z = (v) => -(v - V0) * S;

  function crop(ou, ov, k) {
    const u = (x) => ou + x / k;
    const v = (y) => ov + y / k;
    const x = (cx) => X(ou + cx / k);
    const z = (cy) => Z(ov + cy / k);
    const l = (d) => (d / k) * S;

    /**
     * Extrude a 2D crop polygon along Blender Y (Three.js -Z), optionally with real 2D through-holes!
     * Gives razor-sharp beveled edges with zero CSG artifacts.
     */
    function side(poly, y0, y1, bevelMm = 0.35, holes = [], creaseDeg = 34) {
      const lo = Math.min(y0, y1);
      const hi = Math.max(y0, y1);
      const thick = (hi - lo) * MM;
      if (thick < 1e-6) return null;

      // Build shape directly in Three.js (x, y) = (x_bl, z_bl)
      const shape = new THREE.Shape();
      poly.forEach(([px, py], i) => {
        if (i === 0) shape.moveTo(x(px), z(py));
        else shape.lineTo(x(px), z(py));
      });
      shape.closePath();

      for (const hPoly of holes) {
        const path = new THREE.Path();
        hPoly.forEach(([px, py], i) => {
          if (i === 0) path.moveTo(x(px), z(py));
          else path.lineTo(x(px), z(py));
        });
        path.closePath();
        shape.holes.push(path);
      }

      const b = bevelMm > 0 ? Math.min(bevelMm * MM, thick * 0.32) : 0;
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(1e-5, thick - b * 2),
        bevelEnabled: b > 0,
        bevelThickness: b,
        bevelSize: b * 0.85,
        bevelSegments: b > 0 ? 2 : 0,
        curveSegments: 1,
      });
      // ExtrudeGeometry goes z: 0..depth; map z_bl = y, and z_three = -y_bl
      // So y_bl in [lo, hi] maps to z_three in [-hi*MM, -lo*MM]
      geo.translate(0, 0, -hi * MM + b);
      return applyAutoSmoothNormals(geo, creaseDeg);
    }

    function sect(rings, creaseDeg = 36) {
      return loftBL(
        rings.map(([P, y]) => P.map(([px, py]) => [x(px), y * MM, z(py)])),
        false,
        creaseDeg
      );
    }

    function pillow(L, hw, R, n = 5, y0 = 0, creaseDeg = 38) {
      const kp = (S / k) * 1000;
      const pr = linspace(0, Math.PI / 2, n).map((t) => [
        (R * (1 - Math.cos(t))) / kp,
        hw - R + R * Math.sin(t),
      ]);
      const rings = [
        ...pr.slice().reverse().map(([d, y]) => [offs(L, d), y0 - y]),
        ...pr.map(([d, y]) => [offs(L, d), y0 + y]),
      ];
      return sect(rings, creaseDeg);
    }

    function turned(c, prof, n = 36, creaseDeg = 34) {
      return loftBL(
        prof.map(([q, y]) =>
          linspace(0, Math.PI * 2, n, false).map((t) => [
            x(c[0]) + l(q) * Math.cos(t),
            y * MM,
            z(c[1]) + l(q) * Math.sin(t),
          ])
        ),
        false,
        creaseDeg
      );
    }

    function lathe(row, prof, n = 64, closed = false, creaseDeg = 34) {
      return loftBL(
        prof.map(([p, q]) =>
          linspace(0, Math.PI * 2, n, false).map((t) => [
            x(p),
            l(q) * Math.cos(t),
            z(row) + l(q) * Math.sin(t),
          ])
        ),
        closed,
        creaseDeg
      );
    }

    function upright(cx, prof, n = 32, creaseDeg = 34) {
      return loftBL(
        prof.map(([q, r]) =>
          linspace(0, Math.PI * 2, n, false).map((t) => [
            x(cx) + q * MM * Math.cos(t),
            q * MM * Math.sin(t),
            z(r),
          ])
        ),
        false,
        creaseDeg
      );
    }

    return { ou, ov, k, u, v, x, z, l, side, sect, pillow, turned, lathe, upright };
  }

  /**
   * Projects exact blueprint photo UVs onto any geometry in Three.js world space.
   * For side faces (|normal.z| > threshold) maps directly to the photo side view;
   * optionally custom-maps top/round/edge faces via overrideFn.
   */
  function applyPhotoUVs(geo, S_val = S, U0_val = U0, V0_val = V0, opts = {}) {
    const {
      photoW = 2576,
      photoH = 1449,
      patch = null, // [u0, v0, u1, v1] clean fallback region for edge/hidden faces
      customUV = null, // (x_bl, y_bl, z_bl, nx_bl, ny_bl, nz_bl) -> [u, v] | null
    } = opts;

    const pos = geo.getAttribute('position');
    const nrm = geo.getAttribute('normal');
    const count = pos.count;
    const uv = new Float32Array(count * 2);

    for (let i = 0; i < count; i++) {
      // Convert Three.js -> Blender world: (x, y, z) -> (x_bl = x, y_bl = -z, z_bl = y)
      const x = pos.getX(i);
      const y = -pos.getZ(i);
      const z = pos.getY(i);
      const nx = nrm.getX(i);
      const ny = -nrm.getZ(i);
      const nz = nrm.getY(i);

      let u = U0_val - x / S_val;
      let v = V0_val - z / S_val;

      if (customUV) {
        const res = customUV(x, y, z, nx, ny, nz, u, v);
        if (res) {
          u = res[0];
          v = res[1];
        }
      } else if (patch && Math.abs(ny) < 0.25) {
        // Sample clean matching material swatch for edge-on faces instead of background grey
        const [pu0, pv0, pu1, pv1] = patch;
        const tx = (((x + z) / S_val) % 100 + 100) % 100 / 100;
        const ty = ((y / S_val) % 100 + 100) % 100 / 100;
        u = pu0 + (pu1 - pu0) * tx;
        v = pv0 + (pv1 - pv0) * ty;
      }

      uv[i * 2] = Math.max(0.0005, Math.min(0.9995, u / photoW));
      uv[i * 2 + 1] = Math.max(0.0005, Math.min(0.9995, 1.0 - v / photoH));
    }

    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geo;
  }

  return { S, U0, V0, X, Z, crop, applyPhotoUVs };
}

/**
 * Procedural fallback PBR materials (used in "PBR Procedural" & "Clay" modes)
 */
export function createWeaponPBRMaterials() {
  return {
    steel: new THREE.MeshStandardMaterial({
      color: 0x2f343c,
      roughness: 0.38,
      metalness: 0.88,
    }),
    barrel: new THREE.MeshStandardMaterial({
      color: 0x24282e,
      roughness: 0.46,
      metalness: 0.85,
    }),
    polymer: new THREE.MeshStandardMaterial({
      color: 0x1e2126,
      roughness: 0.62,
      metalness: 0.08,
    }),
    magPlum: new THREE.MeshStandardMaterial({
      color: 0x3b2c27,
      roughness: 0.54,
      metalness: 0.16,
    }),
    anodized: new THREE.MeshStandardMaterial({
      color: 0x272a30,
      roughness: 0.42,
      metalness: 0.72,
    }),
    chrome: new THREE.MeshStandardMaterial({
      color: 0xbac0ca,
      roughness: 0.22,
      metalness: 0.96,
    }),
    lensFront: new THREE.MeshPhysicalMaterial({
      color: 0xd96b20,
      roughness: 0.05,
      metalness: 0.2,
      transparent: true,
      opacity: 0.48,
      clearcoat: 1.0,
    }),
    lensRear: new THREE.MeshPhysicalMaterial({
      color: 0x1c7872,
      roughness: 0.05,
      metalness: 0.15,
      transparent: true,
      opacity: 0.34,
      clearcoat: 1.0,
    }),
    clay: new THREE.MeshStandardMaterial({
      color: 0xc2c6cc,
      roughness: 0.62,
      metalness: 0.04,
    }),
  };
}
