// ak47.js — High-Definition Procedural AK-47 / AKM in Three.js
// Coordinate convention (internal units: mm, root scaled 0.001 -> real-world meters):
//   +X = muzzle forward
//   +Y = up
//   +Z = shooter's right side (ejection port, charging handle, selector lever)
//   Bore axis = (Y = 0, Z = 0)
//   Overall length ≈ 889 mm (buttplate x = -247 to muzzle brake tip x = +642)
//
// Features:
//   - Angle-threshold split-normal shading (CAD-crisp creases, silky curves)
//   - 1024x1024 Sobel normal-mapped PBR materials (laminated birch, blued/parkerized
//     steel, brushed chrome bolt carrier, diamond-checkered bakelite, engraved sights)
//   - Full internal AKM assembly (helical recoil spring, guide rods, chrome gas piston,
//     rotating bolt head, internal hammer) visible in Exploded / Open-Cover modes!

import * as THREE from 'three';
import {
  createWoodTextures,
  createMetalTextures,
  createBakeliteTextures,
  createPolymerTextures,
  createReceiverMarkingTexture,
  createRearSightScaleTexture,
} from './textures.js';

// ------------------------------------------------------------ geometry utils

/**
 * Splits/computes vertex normals per corner using a crease angle threshold (degrees),
 * producing razor-sharp hard-surface edges (like Blender's Shade Smooth by Angle)
 * while keeping smooth curved surfaces seamless.
 */
function applyAutoSmoothNormals(geometry, creaseAngleDeg = 40) {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const posAttr = geo.getAttribute('position');
  const vertCount = posAttr.count;
  const triCount = Math.floor(vertCount / 3);

  // Quantized position hash so split UV seam vertices still smooth together
  const quant = (v) => Math.round(v * 2000); // 0.0005 mm precision
  const posKey = (i) =>
    `${quant(posAttr.getX(i))},${quant(posAttr.getY(i))},${quant(posAttr.getZ(i))}`;

  const faceNormals = new Float32Array(triCount * 3);
  const faceAreas = new Float32Array(triCount);
  const vertToFaces = new Map();

  const ax = new THREE.Vector3();
  const bx = new THREE.Vector3();
  const cx = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fn = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const i1 = i0 + 1;
    const i2 = i0 + 2;
    ax.fromBufferAttribute(posAttr, i0);
    bx.fromBufferAttribute(posAttr, i1);
    cx.fromBufferAttribute(posAttr, i2);
    e1.subVectors(bx, ax);
    e2.subVectors(cx, ax);
    fn.crossVectors(e1, e2);
    const area2 = fn.length();
    faceAreas[t] = area2;
    if (area2 > 1e-10) fn.divideScalar(area2);
    else fn.set(0, 1, 0);

    faceNormals[t * 3] = fn.x;
    faceNormals[t * 3 + 1] = fn.y;
    faceNormals[t * 3 + 2] = fn.z;

    for (let k = 0; k < 3; k++) {
      const key = posKey(i0 + k);
      let list = vertToFaces.get(key);
      if (!list) {
        list = [];
        vertToFaces.set(key, list);
      }
      list.push(t);
    }
  }

  const cosThresh = Math.cos((creaseAngleDeg * Math.PI) / 180);
  const normals = new Float32Array(vertCount * 3);

  for (let t = 0; t < triCount; t++) {
    const fnx = faceNormals[t * 3];
    const fny = faceNormals[t * 3 + 1];
    const fnz = faceNormals[t * 3 + 2];
    const base = t * 3;
    for (let k = 0; k < 3; k++) {
      const vi = base + k;
      const adj = vertToFaces.get(posKey(vi));
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let m = 0; m < adj.length; m++) {
        const g = adj[m];
        const gnx = faceNormals[g * 3];
        const gny = faceNormals[g * 3 + 1];
        const gnz = faceNormals[g * 3 + 2];
        const d = fnx * gnx + fny * gny + fnz * gnz;
        if (d >= cosThresh) {
          const w = faceAreas[g] + 1e-8;
          sx += gnx * w;
          sy += gny * w;
          sz += gnz * w;
        }
      }
      const len = Math.hypot(sx, sy, sz);
      if (len > 1e-10) {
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

/**
 * Clean loft BufferGeometry from Array<Array<THREE.Vector3>> rings
 * with automatic outward winding check, arc-length UVs, flat caps, and angle-split normals.
 */
function createLoftGeometry(rings, options = {}) {
  const {
    closed = true,
    capStart = true,
    capEnd = true,
    uScale = 1,
    vScale = 1,
    flipWinding = false,
    creaseDeg = 42,
  } = options;

  const nS = rings.length;
  const nC = rings[0].length;
  const positions = [];
  const uvs = [];
  const indices = [];

  const vLens = [0];
  for (let i = 1; i < nS; i++) {
    const c0 = new THREE.Vector3();
    const c1 = new THREE.Vector3();
    for (let j = 0; j < nC; j++) {
      c0.add(rings[i - 1][j]);
      c1.add(rings[i][j]);
    }
    c0.divideScalar(nC);
    c1.divideScalar(nC);
    vLens.push(vLens[i - 1] + c0.distanceTo(c1));
  }
  const totalV = Math.max(vLens[nS - 1], 1e-4);

  const colCount = closed ? nC + 1 : nC;
  const ringU = [];
  for (let i = 0; i < nS; i++) {
    const row = [0];
    for (let j = 1; j < colCount; j++) {
      const a = rings[i][j - 1];
      const b = rings[i][j % nC];
      row.push(row[j - 1] + a.distanceTo(b));
    }
    const perim = Math.max(row[row.length - 1], 1e-4);
    ringU.push(row.map((val) => (val / perim) * uScale));
  }

  for (let i = 0; i < nS; i++) {
    const v = (vLens[i] / totalV) * vScale;
    for (let j = 0; j < colCount; j++) {
      const p = rings[i][j % nC];
      positions.push(p.x, p.y, p.z);
      uvs.push(ringU[i][j], v);
    }
  }

  let autoFlip = flipWinding;
  if (nS >= 2 && nC >= 3) {
    const mi = Math.floor((nS - 1) / 2);
    const c = new THREE.Vector3();
    for (let j = 0; j < nC; j++) c.add(rings[mi][j]);
    c.divideScalar(nC);

    const p00 = rings[mi][0];
    const p01 = rings[mi][1 % nC];
    const p10 = rings[mi + 1][0];
    const e1 = p01.clone().sub(p00);
    const e2 = p10.clone().sub(p00);
    const triN = e1.cross(e2);
    const outDir = p00.clone().add(p01).multiplyScalar(0.5).sub(c);
    if (triN.dot(outDir) < 0) autoFlip = !autoFlip;
  }

  for (let i = 0; i < nS - 1; i++) {
    const row0 = i * colCount;
    const row1 = (i + 1) * colCount;
    for (let j = 0; j < (closed ? nC : nC - 1); j++) {
      const a = row0 + j;
      const b = row0 + j + 1;
      const c = row1 + j + 1;
      const d = row1 + j;
      if (!autoFlip) indices.push(a, b, c, a, c, d);
      else indices.push(a, c, b, a, d, c);
    }
  }

  const addCap = (ringIdx, isEnd) => {
    const ring = rings[ringIdx];
    const center = new THREE.Vector3();
    for (const p of ring) center.add(p);
    center.divideScalar(nC);

    const neighbor = rings[isEnd ? ringIdx - 1 : ringIdx + 1];
    const nCenter = new THREE.Vector3();
    for (const p of neighbor) nCenter.add(p);
    nCenter.divideScalar(nC);
    const outDir = center.clone().sub(nCenter).normalize();

    const e1 = ring[1].clone().sub(ring[0]);
    const e2 = center.clone().sub(ring[0]);
    const rev = e1.cross(e2).dot(outDir) < 0;

    const baseIdx = positions.length / 3;
    positions.push(center.x, center.y, center.z);
    uvs.push(0.5, 0.5);
    for (let j = 0; j < nC; j++) {
      const p = ring[j];
      positions.push(p.x, p.y, p.z);
      const ang = (j / nC) * Math.PI * 2;
      uvs.push(0.5 + 0.45 * Math.cos(ang), 0.5 + 0.45 * Math.sin(ang));
    }
    for (let j = 0; j < nC; j++) {
      const a = baseIdx;
      const b = baseIdx + 1 + j;
      const c = baseIdx + 1 + ((j + 1) % nC);
      if (!rev) indices.push(a, c, b);
      else indices.push(a, b, c);
    }
  };

  if (closed && capStart) addCap(0, false);
  if (closed && capEnd) addCap(nS - 1, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return creaseDeg > 0 ? applyAutoSmoothNormals(geo, creaseDeg) : (geo.computeVertexNormals(), geo);
}

function roundedRectRing(halfW, halfH, power = 4.0, segs = 32) {
  const pts = [];
  const exp = 2.0 / power;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    pts.push([
      Math.sign(ca) * Math.pow(Math.abs(ca), exp) * halfW,
      Math.sign(sa) * Math.pow(Math.abs(sa), exp) * halfH,
    ]);
  }
  return pts;
}

function createLatheX(profile, segs = 56, creaseDeg = 36) {
  const pts = profile.map(([r, x]) => new THREE.Vector2(Math.max(r, 0.001), x));
  const geo = new THREE.LatheGeometry(pts, segs);
  geo.rotateZ(-Math.PI / 2);
  return applyAutoSmoothNormals(geo, creaseDeg);
}

function createCylX(rTop, rBot, len, segs = 36, openEnded = false) {
  const geo = new THREE.CylinderGeometry(rTop, rBot, len, segs, 1, openEnded);
  geo.rotateZ(-Math.PI / 2);
  return applyAutoSmoothNormals(geo, 38);
}

function createCylZ(rTop, rBot, len, segs = 28) {
  const geo = new THREE.CylinderGeometry(rTop, rBot, len, segs);
  geo.rotateX(Math.PI / 2);
  return applyAutoSmoothNormals(geo, 38);
}

function createExtrudeZ(shape, depth, bevel = {}, creaseDeg = 38) {
  const { thickness = 0.8, size = 0.8, segments = 3, curveSegments = 24 } = bevel;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: thickness > 0 && size > 0,
    bevelThickness: thickness,
    bevelSize: size,
    bevelSegments: segments,
    curveSegments,
  });
  geo.translate(0, 0, -depth * 0.5);
  return applyAutoSmoothNormals(geo, creaseDeg);
}

/**
 * High-detail hollow AKM slant-cut muzzle compensator with wrench flats & rear detent notch
 */
function createSlantMuzzleBrake(xStart, totalLen, rOuter, rInner, segs = 64) {
  const geo = new THREE.BufferGeometry();
  const pos = [];
  const uvs = [];
  const idx = [];

  const xEndAtAngle = (theta) => {
    const slant = (Math.sin(theta) * 0.5 + 0.5) * 14.5;
    const canted = (Math.sin(theta - 0.30) * 0.5 + 0.5) * 14.5;
    return xStart + totalLen - Math.max(0, canted * 0.72 + slant * 0.28);
  };

  // Add subtle wrench flat machining on left/right of rear collar
  const collarRAt = (theta) => {
    const flat = Math.abs(Math.cos(theta));
    const maxR = rOuter + 1.1;
    if (flat > 0.88) return Math.min(maxR, (rOuter - 0.2) / flat);
    return maxR;
  };

  const nRings = 7;
  for (let i = 0; i <= segs; i++) {
    const theta = (i / segs) * Math.PI * 2;
    const cy = Math.sin(theta);
    const cz = Math.cos(theta);
    const xTip = xEndAtAngle(theta);
    const rCol = collarRAt(theta);
    const defs = [
      { r: rCol - 0.4, x: xStart },
      { r: rCol, x: xStart + 1.0 },
      { r: rCol, x: xStart + 9.2 },
      { r: rOuter - 0.3, x: xStart + 11.4 },
      { r: rOuter - 0.3, x: xTip },
      { r: rInner, x: xTip },
      { r: rInner, x: xStart + 1.5 },
    ];
    for (let k = 0; k < nRings; k++) {
      pos.push(defs[k].x, cy * defs[k].r, cz * defs[k].r);
      uvs.push(i / segs, k / (nRings - 1));
    }
  }

  for (let i = 0; i < segs; i++) {
    for (let k = 0; k < nRings - 1; k++) {
      const a = i * nRings + k;
      const b = (i + 1) * nRings + k;
      const c = (i + 1) * nRings + k + 1;
      const d = i * nRings + k + 1;
      idx.push(a, c, b, a, d, c);
    }
  }
  for (let i = 0; i < segs; i++) {
    const a = i * nRings;
    const b = (i + 1) * nRings;
    const c = (i + 1) * nRings + (nRings - 1);
    const d = i * nRings + (nRings - 1);
    idx.push(a, b, c, a, c, d);
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  return applyAutoSmoothNormals(geo, 32);
}

function createRivetGeo(radius = 2.6, height = 1.7, segs = 20) {
  const pts = [];
  for (let i = 0; i <= 7; i++) {
    const t = i / 7;
    const ang = t * Math.PI * 0.49;
    pts.push(new THREE.Vector2(Math.sin(ang) * radius, Math.cos(ang) * height));
  }
  const geo = new THREE.LatheGeometry(pts, segs);
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a realistic coiled steel helical recoil spring along +X
 */
function createHelicalSpring(xStart, xEnd, coilRadius, wireRadius, turns = 34, ptsPerTurn = 12) {
  const pts = [];
  const totalPts = turns * ptsPerTurn;
  for (let i = 0; i <= totalPts; i++) {
    const t = i / totalPts;
    const ang = t * turns * Math.PI * 2;
    const x = xStart + (xEnd - xStart) * t;
    pts.push(new THREE.Vector3(x, Math.sin(ang) * coilRadius, Math.cos(ang) * coilRadius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, totalPts, wireRadius, 8, false);
}

// ------------------------------------------------------------ AK-47 Builder

export function buildAK47() {
  // ---------------- 1024x1024 Normal-Mapped PBR Materials ----------------
  const woodTex = createWoodTextures(101, 1024, 0);
  const woodDarkTex = createWoodTextures(207, 1024, -0.5);
  const steelTex = createMetalTextures({
    seed: 301,
    size: 1024,
    baseRGB: [56, 62, 70],
    wearRGB: [158, 166, 178],
    roughMin: 0.24,
    roughMax: 0.46,
    brushAlongX: true,
    brushFreq: 145,
    scratchCount: 240,
    pitStrength: 0.14,
    normalStrength: 1.7,
  });
  const barrelTex = createMetalTextures({
    seed: 401,
    size: 1024,
    baseRGB: [40, 44, 51],
    wearRGB: [128, 136, 148],
    roughMin: 0.32,
    roughMax: 0.54,
    brushAlongX: false,
    brushFreq: 185,
    scratchCount: 140,
    pitStrength: 0.20,
    normalStrength: 2.0,
  });
  const boltTex = createMetalTextures({
    seed: 501,
    size: 1024,
    baseRGB: [196, 202, 212],
    wearRGB: [242, 246, 252],
    roughMin: 0.14,
    roughMax: 0.26,
    brushAlongX: true,
    brushFreq: 210,
    scratchCount: 110,
    pitStrength: 0.06,
    normalStrength: 1.2,
  });
  const magTex = createMetalTextures({
    seed: 601,
    size: 1024,
    baseRGB: [48, 52, 60],
    wearRGB: [142, 150, 162],
    roughMin: 0.24,
    roughMax: 0.48,
    brushAlongX: false,
    brushFreq: 130,
    scratchCount: 260,
    pitStrength: 0.18,
    normalStrength: 1.9,
  });
  const bakeliteTex = createBakeliteTextures(701, 1024);
  const polymerTex = createPolymerTextures(801, 1024);
  const markingTex = createReceiverMarkingTexture();
  const sightScaleTex = createRearSightScaleTexture();

  const mats = {
    wood: new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: woodTex.map,
      normalMap: woodTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: woodTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
      clearcoat: 0.42,
      clearcoatRoughness: 0.26,
    }),
    woodAlt: new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: woodDarkTex.map,
      normalMap: woodDarkTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: woodDarkTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
      clearcoat: 0.40,
      clearcoatRoughness: 0.28,
    }),
    bakelite: new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: bakeliteTex.map,
      normalMap: bakeliteTex.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: bakeliteTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
      clearcoat: 0.45,
      clearcoatRoughness: 0.28,
    }),
    bakeliteSmooth: new THREE.MeshPhysicalMaterial({
      color: 0x7b2814,
      roughness: 0.34,
      metalness: 0.0,
      clearcoat: 0.50,
      clearcoatRoughness: 0.26,
    }),
    polymer: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: polymerTex.map,
      normalMap: polymerTex.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: polymerTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.05,
    }),
    steel: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: steelTex.map,
      normalMap: steelTex.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: steelTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.90,
    }),
    barrel: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: barrelTex.map,
      normalMap: barrelTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: barrelTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.87,
    }),
    magSteel: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: magTex.map,
      normalMap: magTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: magTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.89,
    }),
    boltSteel: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: boltTex.map,
      normalMap: boltTex.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughnessMap: boltTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.97,
    }),
    springSteel: new THREE.MeshStandardMaterial({
      color: 0x767c86,
      roughness: 0.34,
      metalness: 0.92,
    }),
    darkInterior: new THREE.MeshStandardMaterial({
      color: 0x0b0c0e,
      roughness: 0.94,
      metalness: 0.20,
    }),
    marking: new THREE.MeshStandardMaterial({
      map: markingTex,
      transparent: true,
      depthWrite: false,
      roughness: 0.48,
      metalness: 0.35,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    sightScale: new THREE.MeshStandardMaterial({
      map: sightScaleTex,
      roughness: 0.38,
      metalness: 0.72,
    }),
    sightPost: new THREE.MeshStandardMaterial({
      color: 0x15171b,
      roughness: 0.50,
      metalness: 0.82,
    }),
  };

  const woodMeshes = [];
  const gripCheckeredMeshes = [];
  const gripFrameMeshes = [];

  const root = new THREE.Group();
  root.name = 'AK47_AKM';

  const explodeDefs = [];
  function makePart(name, offsetMM) {
    const g = new THREE.Group();
    g.name = name;
    root.add(g);
    explodeDefs.push({ group: g, offset: new THREE.Vector3(...offsetMM) });
    return g;
  }

  function addMesh(parent, geo, mat, name = '') {
    const m = new THREE.Mesh(geo, mat);
    if (name) m.name = name;
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  const RCV_X0 = 0;
  const RCV_X1 = 260;
  const RCV_Y0 = -42;
  const RCV_Y1 = 18;
  const RCV_HW = 17.5;
  const GAS_Y = 28.0;

  // =========================================================================
  // 1. RECEIVER, DOVETAIL OPTICS RAIL, TRIGGER GROUP & INTERNAL HAMMER
  // =========================================================================
  const grpReceiver = makePart('Receiver', [0, 0, 0]);
  {
    // Main stamped steel receiver profile (beveled crisp corners)
    const rcvShape = new THREE.Shape();
    rcvShape.moveTo(RCV_X0 + 2, RCV_Y0 + 3);
    rcvShape.lineTo(RCV_X1 - 2, RCV_Y0 + 3);
    rcvShape.quadraticCurveTo(RCV_X1, RCV_Y0 + 3, RCV_X1, RCV_Y0 + 6.5);
    rcvShape.lineTo(RCV_X1, RCV_Y1 - 1.2);
    rcvShape.lineTo(RCV_X0 + 1.2, RCV_Y1 - 1.2);
    rcvShape.lineTo(RCV_X0, RCV_Y1 - 3.8);
    rcvShape.lineTo(RCV_X0, RCV_Y0 + 6.5);
    rcvShape.quadraticCurveTo(RCV_X0, RCV_Y0 + 3, RCV_X0 + 2, RCV_Y0 + 3);

    const rcvGeo = createExtrudeZ(rcvShape, RCV_HW * 2 - 2.0, {
      thickness: 1.0,
      size: 1.0,
      segments: 3,
    }, 34);
    addMesh(grpReceiver, rcvGeo, mats.steel, 'ReceiverBody');

    // Bottom receiver folded flange lip
    const botPlate = new THREE.BoxGeometry(RCV_X1 - RCV_X0 - 6, 3.0, RCV_HW * 2 - 1.0);
    botPlate.translate((RCV_X0 + RCV_X1) * 0.5, RCV_Y0 + 2.2, 0);
    addMesh(grpReceiver, botPlate, mats.steel, 'ReceiverBottom');

    // Lower receiver pistol-grip reinforcement plate (authentic AKM stamped collar!)
    const gripPlate = new THREE.BoxGeometry(36, 2.2, 31.5);
    gripPlate.translate(72, RCV_Y0 + 0.6, 0);
    addMesh(grpReceiver, gripPlate, mats.barrel, 'GripReinforcementPlate');

    // Magwell perimeter guide collar lip
    const magLip = new THREE.BoxGeometry(74, 3.2, 32.5);
    magLip.translate(185, RCV_Y0 + 0.9, 0);
    addMesh(grpReceiver, magLip, mats.barrel, 'MagwellLip');

    // Split top rails framing real right-side ejection port opening
    const topRailRear = new THREE.BoxGeometry(122, 3.2, RCV_HW * 2 + 0.8);
    topRailRear.translate(63, RCV_Y1 - 0.8, 0);
    addMesh(grpReceiver, topRailRear, mats.steel, 'ReceiverTopRailRear');
    const topRailFront = new THREE.BoxGeometry(36, 3.2, RCV_HW * 2 + 0.8);
    topRailFront.translate(239, RCV_Y1 - 0.8, 0);
    addMesh(grpReceiver, topRailFront, mats.steel, 'ReceiverTopRailFront');
    const topRailLeft = new THREE.BoxGeometry(98, 3.2, RCV_HW + 2.0);
    topRailLeft.translate(172, RCV_Y1 - 0.8, -(RCV_HW * 0.5 - 0.7));
    addMesh(grpReceiver, topRailLeft, mats.steel, 'ReceiverTopRailLeft');

    // Dark recessed ejection port interior cavity behind exposed bolt carrier
    const portBack = new THREE.Mesh(
      new THREE.BoxGeometry(96, 13.0, 2.2),
      mats.darkInterior
    );
    portBack.position.set(172, 12.2, RCV_HW - 0.6);
    grpReceiver.add(portBack);

    // Forged front trunnion side flats & crisp vertical seam line (x = 224)
    const trunnion = new THREE.BoxGeometry(36, 52, RCV_HW * 2 + 0.8);
    trunnion.translate(RCV_X1 - 17, -6, 0);
    addMesh(grpReceiver, trunnion, mats.steel, 'FrontTrunnion');
    for (const side of [-1, 1]) {
      const seam = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 56, 0.7),
        mats.darkInterior
      );
      seam.position.set(224, -10, side * (RCV_HW + 0.25));
      grpReceiver.add(seam);
    }

    // Internal dark receiver floor & visible internal hammer (exposed when dust cover opens!)
    const innerFloor = new THREE.Mesh(
      new THREE.BoxGeometry(190, 2.5, 29),
      mats.darkInterior
    );
    innerFloor.position.set(125, 18.2, 0);
    grpReceiver.add(innerFloor);

    const hammerShape = new THREE.Shape();
    hammerShape.moveTo(0, 0);
    hammerShape.lineTo(10, 0);
    hammerShape.lineTo(12, 12);
    hammerShape.lineTo(6, 18);
    hammerShape.lineTo(-2, 15);
    hammerShape.lineTo(-3, 5);
    hammerShape.closePath();
    const hammer = addMesh(grpReceiver, createExtrudeZ(hammerShape, 12, { thickness: 0.4, size: 0.4, segments: 2 }), mats.barrel, 'InternalHammer');
    hammer.position.set(100, 14, 0);
    hammer.rotation.z = 0.25;

    // Rear receiver tang + countersunk slotted wood screws
    const tangShape = new THREE.Shape();
    tangShape.moveTo(2, 0);
    tangShape.lineTo(-36, 0);
    tangShape.quadraticCurveTo(-41, 0, -41, -2.5);
    tangShape.lineTo(-38, -5.0);
    tangShape.lineTo(2, -4.5);
    tangShape.closePath();
    const tangGeo = createExtrudeZ(tangShape, 17, { thickness: 0.65, size: 0.55, segments: 2 });
    tangGeo.translate(0, 17.5, 0);
    addMesh(grpReceiver, tangGeo, mats.steel, 'RearTang');

    for (const sx of [-11, -27]) {
      const screw = addMesh(grpReceiver, new THREE.CylinderGeometry(3.1, 2.6, 2.0, 18), mats.barrel, 'TangScrew');
      screw.position.set(sx, 17.9, 0);
      const slot = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.9, 0.8), mats.darkInterior);
      slot.position.set(sx, 18.9, 0);
      grpReceiver.add(slot);
    }

    // LEFT-SIDE AK DOVETAIL OPTICS RAIL (-Z wall!) — iconic unmistakable AKM/AK-74 silhouette detail!
    const railBase = new THREE.Shape();
    railBase.moveTo(20, -22);
    railBase.lineTo(132, -22);
    railBase.lineTo(136, -18);
    railBase.lineTo(136, -1);
    railBase.lineTo(130, 5);
    railBase.lineTo(22, 5);
    railBase.lineTo(16, -1);
    railBase.lineTo(16, -18);
    railBase.closePath();
    // Lightening cutouts inside dovetail base plate
    const cut1 = new THREE.Path();
    cut1.moveTo(32, -16); cut1.lineTo(62, -16); cut1.lineTo(62, -2); cut1.lineTo(32, -2); cut1.closePath();
    const cut2 = new THREE.Path();
    cut2.moveTo(88, -16); cut2.lineTo(118, -16); cut2.lineTo(118, -2); cut2.lineTo(88, -2); cut2.closePath();
    railBase.holes.push(cut1, cut2);
    const railGeo = createExtrudeZ(railBase, 3.6, { thickness: 0.45, size: 0.4, segments: 2 }, 32);
    const railMesh = addMesh(grpReceiver, railGeo, mats.barrel, 'LeftOpticsRailBase');
    railMesh.position.set(0, 0, -(RCV_HW + 2.0));

    // Machined dovetail prism shelf protruding cleanly outward (-Z)
    const dtShelf = new THREE.BoxGeometry(108, 12.5, 4.4);
    dtShelf.translate(76, -8.5, -(RCV_HW + 5.2));
    addMesh(grpReceiver, dtShelf, mats.steel, 'LeftDovetailShelf');

    // Stamped oval magazine-well dimples (both sides ±Z) — proud bevel rim
    const dimpleShape = new THREE.Shape();
    dimpleShape.absellipse(0, 0, 14.8, 7.0, 0, Math.PI * 2, false, 0);
    const dimpleGeo = createExtrudeZ(dimpleShape, 0.5, { thickness: 0.25, size: 0.3, segments: 2 });
    for (const side of [-1, 1]) {
      const d = addMesh(grpReceiver, dimpleGeo, mats.darkInterior, 'MagDimple');
      d.position.set(184, -22, side * (RCV_HW + 0.05));
      const rim = new THREE.Shape();
      rim.absellipse(0, 0, 17.5, 9.5, 0, Math.PI * 2, false, 0);
      const hole = new THREE.Path();
      hole.absellipse(0, 0, 14.3, 6.6, 0, Math.PI * 2, true, 0);
      rim.holes.push(hole);
      const rGeo = createExtrudeZ(rim, 1.2, { thickness: 0.45, size: 0.45, segments: 2 }, 36);
      const rMesh = addMesh(grpReceiver, rGeo, mats.steel, 'MagDimpleRim');
      rMesh.position.set(184, -22, side * (RCV_HW + 0.16));
    }

    // High-res engraved receiver markings & selector drag scratch arc (right side +Z)
    const markGeo = new THREE.PlaneGeometry(248, 58);
    const markMesh = new THREE.Mesh(markGeo, mats.marking);
    markMesh.position.set(130, -10, RCV_HW + 0.42);
    grpReceiver.add(markMesh);

    // Domed rivets (front trunnion, rear trunnion, dovetail rail, center support)
    const rivetGeo = createRivetGeo(2.6, 1.65, 20);
    const rivetCoords = [
      [230, -1], [244, -1], [238, -28],
      [11, 8], [16, -24],
      [148, -32], [206, -34],
    ];
    for (const [rx, ry] of rivetCoords) {
      for (const side of [-1, 1]) {
        const rv = addMesh(grpReceiver, rivetGeo, mats.steel, 'Rivet');
        rv.position.set(rx, ry, side * (RCV_HW - 0.05));
        if (side < 0) rv.rotation.y = Math.PI;
      }
    }
    // 3 large flat-domed rivets securing the left-side dovetail rail
    for (const rx of [25, 76, 126]) {
      const rr = addMesh(grpReceiver, createRivetGeo(3.2, 1.5, 20), mats.steel, 'RailRivet');
      rr.position.set(rx, -8.5, -(RCV_HW + 7.2));
      rr.rotation.y = Math.PI;
    }

    // Trigger & hammer axis pins (flush cylinders along Z with chamfered ends)
    const pinGeo = createCylZ(3.2, 3.2, RCV_HW * 2 + 1.8, 24);
    for (const [px, py] of [[96, -21], [126, -21]]) {
      const pin = addMesh(grpReceiver, pinGeo, mats.barrel, 'AxisPin');
      pin.position.set(px, py, 0);
    }
    const searPin = addMesh(grpReceiver, createCylZ(2.2, 2.2, RCV_HW * 2 + 1.4, 20), mats.barrel, 'SearPin');
    searPin.position.set(139, -3, 0);

    // Trigger guard (bent stamped steel ribbon bolted flush under receiver)
    const tgPts = [
      new THREE.Vector2(82, -39),
      new THREE.Vector2(86, -54),
      new THREE.Vector2(96, -64.5),
      new THREE.Vector2(114, -67.5),
      new THREE.Vector2(134, -64.5),
      new THREE.Vector2(146, -55),
      new THREE.Vector2(150, -39),
    ];
    const tgCurve = new THREE.SplineCurve(tgPts);
    const tgSampled = tgCurve.getPoints(32);
    const tgShape = new THREE.Shape();
    tgShape.moveTo(tgSampled[0].x, tgSampled[0].y);
    for (let i = 1; i < tgSampled.length; i++) tgShape.lineTo(tgSampled[i].x, tgSampled[i].y);
    for (let i = tgSampled.length - 1; i >= 0; i--) {
      const prev = tgSampled[Math.max(0, i - 1)];
      const next = tgSampled[Math.min(tgSampled.length - 1, i + 1)];
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      tgShape.lineTo(tgSampled[i].x - (ty / len) * 3.2, tgSampled[i].y + (tx / len) * 3.2);
    }
    tgShape.closePath();
    addMesh(grpReceiver, createExtrudeZ(tgShape, 17, { thickness: 0.45, size: 0.35, segments: 2 }, 38), mats.steel, 'TriggerGuard');

    // Trigger guard mounting plate + bottom rivets
    const tgPlate = new THREE.BoxGeometry(74, 3.2, 21.5);
    tgPlate.translate(116, -40.8, 0);
    addMesh(grpReceiver, tgPlate, mats.steel, 'TriggerGuardPlate');

    // Curved steel trigger blade
    const trigShape = new THREE.Shape();
    trigShape.moveTo(106, -39);
    trigShape.lineTo(116, -39);
    trigShape.quadraticCurveTo(111.5, -52, 117.5, -62.0);
    trigShape.quadraticCurveTo(113, -63.0, 110, -61.2);
    trigShape.quadraticCurveTo(103.5, -52, 106, -39);
    addMesh(grpReceiver, createExtrudeZ(trigShape, 7.6, { thickness: 0.55, size: 0.5, segments: 2 }, 36), mats.barrel, 'Trigger');

    // Magazine release paddle & pivot housing
    const magCatchHousing = new THREE.BoxGeometry(10.5, 13, 18.5);
    magCatchHousing.translate(148.5, -45, 0);
    addMesh(grpReceiver, magCatchHousing, mats.steel, 'MagCatchHousing');
    const magPaddle = new THREE.BoxGeometry(3.4, 21, 12.5);
    magPaddle.rotateZ(0.20);
    magPaddle.translate(150.5, -52.5, 0);
    addMesh(grpReceiver, magPaddle, mats.barrel, 'MagCatchPaddle');
    const catchPin = addMesh(grpReceiver, createCylZ(2.2, 2.2, 20.5, 16), mats.barrel, 'MagCatchPin');
    catchPin.position.set(148.5, -44.5, 0);

    // Iconic right-side AKM Safety / Selector Lever (+Z)
    const selShape = new THREE.Shape();
    selShape.moveTo(-10, -7.8);
    selShape.lineTo(104, -5.0);
    selShape.lineTo(116, -2.5);
    selShape.lineTo(118, 2.0);
    selShape.lineTo(108, 6.2);
    selShape.lineTo(-10, 7.8);
    selShape.absarc(-10, 0, 7.8, Math.PI * 0.5, Math.PI * 1.5, false);
    const selGeo = createExtrudeZ(selShape, 2.2, { thickness: 0.38, size: 0.35, segments: 2 }, 34);
    const selMesh = addMesh(grpReceiver, selGeo, mats.steel, 'SelectorLever');
    selMesh.position.set(62, -6, RCV_HW + 1.45);
    selMesh.rotation.z = 0.04;

    // Selector bent-out finger tab + grip serration lines
    const tab = addMesh(grpReceiver, new THREE.BoxGeometry(19, 4.4, 7.8), mats.steel, 'SelectorTab');
    tab.position.set(164, -2.3, RCV_HW + 5.0);
    tab.rotation.z = 0.04;

    // Selector circular pivot boss (concentric at x = 62 - 10 = 52)
    const selPivot = addMesh(grpReceiver, createCylZ(6.8, 6.8, 4.2, 28), mats.barrel, 'SelectorPivot');
    selPivot.position.set(52, -6, RCV_HW + 1.3);
  }

  // =========================================================================
  // 2. DUST COVER (high-res loft with 5 crisp trapezoidal AKM ribs & split normals)
  // =========================================================================
  const grpDustCover = makePart('DustCover', [0, 96, 0]);
  {
    const stations = [];
    const xStart = 0.5;
    const xEnd = 258.5;
    const nX = 88;
    const nArc = 38;

    // Crisp trapezoidal rib profile (flat top ridge, crisp sloped shoulders!)
    const trapRib = (x, cx, halfFlat, halfTotal) => {
      const d = Math.abs(x - cx);
      if (d <= halfFlat) return 1.0;
      if (d >= halfTotal) return 0.0;
      return 1.0 - (d - halfFlat) / (halfTotal - halfFlat);
    };

    for (let i = 0; i <= nX; i++) {
      const t = i / nX;
      const x = xStart + (xEnd - xStart) * t;

      const endFade = Math.min(1, Math.min(t * 16, (1 - t) * 12));
      const rib =
        trapRib(x, 38, 2.2, 5.8) +
        trapRib(x, 76, 2.2, 5.8) +
        trapRib(x, 114, 2.2, 5.8) +
        trapRib(x, 152, 2.2, 5.8) +
        trapRib(x, 190, 2.2, 5.8) * 0.72;

      const hw = 17.7 + 0.65 * endFade;
      const h = 21.2 * (0.94 + 0.06 * endFade) + 1.8 * Math.min(1, rib);
      const ring = [];

      for (let j = 0; j < nArc; j++) {
        const u = j / (nArc - 1);
        const theta = Math.PI * (1 - u); // PI (-Z left) -> 0 (+Z right)
        let z = Math.cos(theta) * hw;
        const yBase = RCV_Y1 - 0.6;
        let y = yBase + Math.pow(Math.sin(theta), 0.70) * h;

        const sideWall = Math.pow(Math.abs(Math.cos(theta)), 3);
        y += sideWall * 2.4 * Math.sin(theta);

        // Lower folded rim lip hugging receiver rail
        if (j === 0 || j === nArc - 1) y = yBase - 1.6;

        // Cut back lower right flank over ejection port (x = 126..218)
        if (u > 0.70 && x > 125 && x < 220) {
          const cutFactor = Math.sin(((x - 125) / 95) * Math.PI);
          const raise = Math.pow(Math.max(0, cutFactor), 0.25) * 14.2 * ((u - 0.70) / 0.30);
          y = Math.max(y, yBase + raise - 1.5);
        }

        // Rib wraps prominently over upper dome
        if (Math.sin(theta) > 0.38 && rib > 0.01) {
          z *= 1.0 + 0.036 * Math.min(1, rib) * Math.sin(theta);
        }

        ring.push(new THREE.Vector3(x, y, z));
      }
      ring.push(new THREE.Vector3(x, RCV_Y1 - 1.6, 0));
      stations.push(ring);
    }

    const dcGeo = createLoftGeometry(stations, {
      closed: true,
      capStart: true,
      capEnd: true,
      uScale: 1,
      vScale: 2,
      creaseDeg: 30, // Makes the 5 trapezoidal AKM ribs razor-sharp!
    });
    addMesh(grpDustCover, dcGeo, mats.steel, 'DustCoverShell');

    // Rear recoil spring latch button & stepped rectangular housing slot
    const latchSlot = new THREE.Mesh(new THREE.BoxGeometry(3.2, 11.5, 13.5), mats.darkInterior);
    latchSlot.position.set(0.6, RCV_Y1 + 5.8, 0);
    grpDustCover.add(latchSlot);
    const latchBtn = new THREE.BoxGeometry(10.5, 8.8, 10.6);
    latchBtn.translate(-2.2, RCV_Y1 + 5.8, 0);
    addMesh(grpDustCover, latchBtn, mats.barrel, 'DustCoverLatch');
  }

  // =========================================================================
  // 3. RECOIL SPRING ASSEMBLY (REAL HELICAL SPRING — visible on open/explode!)
  // =========================================================================
  const grpRecoil = makePart('RecoilSpring', [-95, 62, 0]);
  {
    const guideBase = new THREE.BoxGeometry(14, 15, 11);
    guideBase.translate(8, 22, 0);
    addMesh(grpRecoil, guideBase, mats.steel, 'RecoilRearBlock');

    const rodRear = createCylX(2.4, 2.4, 128, 14);
    rodRear.translate(72, 22, 0);
    addMesh(grpRecoil, rodRear, mats.barrel, 'RecoilGuideRear');

    const rodFront = createCylX(1.9, 1.9, 108, 14);
    rodFront.translate(148, 22, 0);
    addMesh(grpRecoil, rodFront, mats.barrel, 'RecoilGuideFront');

    const coilGeo = createHelicalSpring(18, 200, 4.4, 0.85, 32, 10);
    coilGeo.translate(0, 22, 0);
    addMesh(grpRecoil, coilGeo, mats.springSteel, 'RecoilHelicalSpring');
  }

  // =========================================================================
  // 4. BOLT CARRIER, ROTATING BOLT HEAD, CHROME PISTON & CHARGING HANDLE
  // =========================================================================
  const grpBolt = makePart('BoltCarrier', [-42, 46, 78]);
  {
    const bcShape = new THREE.Shape();
    bcShape.moveTo(122, 0);
    bcShape.lineTo(224, 0);
    bcShape.lineTo(224, 19);
    bcShape.lineTo(212, 25);
    bcShape.lineTo(132, 25);
    bcShape.lineTo(122, 18);
    bcShape.closePath();
    const bcGeo = createExtrudeZ(bcShape, 24, { thickness: 0.9, size: 0.9, segments: 2 }, 34);
    const bc = addMesh(grpBolt, bcGeo, mats.boltSteel, 'BoltCarrierBody');
    bc.position.set(0, 4.0, 5.2);

    // Lightening flute milled cleanly along exposed right face
    const flute = new THREE.Mesh(
      new THREE.BoxGeometry(64, 5.4, 1.4),
      mats.darkInterior
    );
    flute.position.set(162, 19.0, 18.1);
    grpBolt.add(flute);

    // Rotating bolt head tucked underneath the bolt carrier
    const boltHead = createCylX(7.2, 7.2, 54, 24);
    boltHead.translate(194, 4.0, 0);
    addMesh(grpBolt, boltHead, mats.boltSteel, 'BoltHead');

    // Long gleaming chrome gas-piston rod (extends into gas tube!)
    const pistonProf = [
      [4.5, 222],
      [4.5, 260],
      [4.0, 264],
      [4.0, 368],
      [6.8, 371],
      [6.8, 381],
      [5.4, 383],
      [6.8, 385],
      [6.8, 395],
      [5.4, 397],
      [6.8, 399],
      [6.8, 408],
      [0.2, 410],
    ];
    const piston = addMesh(grpBolt, createLatheX(pistonProf, 28, 32), mats.boltSteel, 'GasPistonRod');
    piston.position.set(0, GAS_Y, 0);

    // Welded base collar & curved charging handle stalk extending OUT along +Z!
    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(198, 16.0, 16.0),
      new THREE.Vector3(198, 16.2, 25.5),
      new THREE.Vector3(197, 17.0, 34.0),
      new THREE.Vector3(196, 17.8, 42.5),
    ]);
    addMesh(grpBolt, new THREE.TubeGeometry(handleCurve, 18, 4.2, 18, false), mats.boltSteel, 'ChargingHandleStem');

    // Ergonomic stepped lathed charging handle knob strictly along +Z
    const knobPts = [
      new THREE.Vector2(0.1, 0),
      new THREE.Vector2(5.4, 0),
      new THREE.Vector2(6.9, 2.8),
      new THREE.Vector2(6.4, 6.2),
      new THREE.Vector2(5.0, 8.8),
      new THREE.Vector2(4.6, 11.2),
      new THREE.Vector2(5.9, 13.4),
      new THREE.Vector2(5.6, 15.2),
      new THREE.Vector2(3.8, 16.6),
      new THREE.Vector2(0.1, 17.0),
    ];
    const knobGeo = new THREE.LatheGeometry(knobPts, 32);
    knobGeo.rotateX(Math.PI / 2);
    const knob = addMesh(grpBolt, applyAutoSmoothNormals(knobGeo, 34), mats.boltSteel, 'ChargingHandleKnob');
    knob.position.set(196.2, 17.6, 30.2);
  }

  // =========================================================================
  // 5. BARREL, REAR SIGHT (ENGRAVED), GAS BLOCK, FSB & HOLLOW HOOD
  // =========================================================================
  const grpBarrel = makePart('BarrelAssembly', [65, 0, 0]);
  {
    // Precision-turned barrel with crisp auto-smooth shoulders
    const barrelProf = [
      [11.5, 240],
      [11.5, 268],
      [10.9, 272],
      [10.7, 304],
      [9.1, 308],
      [8.9, 412],
      [7.9, 416],
      [7.7, 506],
      [8.2, 509],
      [8.2, 538],
      [7.5, 541],
      [7.3, 578],
      [7.7, 581],
      [7.7, 608],
      [7.2, 610],
      [7.2, 616],
      [4.5, 616],
    ];
    addMesh(grpBarrel, createLatheX(barrelProf, 56, 34), mats.barrel, 'Barrel');

    // Rear Sight Block (RSB) with stepped forward ramp
    const rsbShape = new THREE.Shape();
    rsbShape.moveTo(258, -11.5);
    rsbShape.lineTo(306, -11.5);
    rsbShape.lineTo(306, 20);
    rsbShape.lineTo(302, 34.5);
    rsbShape.lineTo(294, 38.8);
    rsbShape.lineTo(260, 38.8);
    rsbShape.lineTo(256, 30);
    rsbShape.lineTo(256, -9.5);
    rsbShape.closePath();
    addMesh(grpBarrel, createExtrudeZ(rsbShape, 21.8, { thickness: 0.9, size: 0.85, segments: 3 }, 34), mats.steel, 'RearSightBlock');

    // RSB barrel retention cross-pin
    const rsbPin = addMesh(grpBarrel, createCylZ(2.2, 2.2, 24.4, 16), mats.barrel, 'RSBPin');
    rsbPin.position.set(272, -3, 0);

    // Rear sight tangent leaf with CRISP engraved white-enamel distance scale (П, 1–10)!
    const leafGeo = new THREE.BoxGeometry(58, 3.6, 13.8);
    leafGeo.rotateZ(0.055);
    leafGeo.translate(292, 39.3, 0);
    addMesh(grpBarrel, leafGeo, mats.barrel, 'RearSightLeaf');

    const scaleGeo = new THREE.PlaneGeometry(54, 12.6);
    scaleGeo.rotateX(-Math.PI / 2);
    scaleGeo.rotateZ(0.055);
    scaleGeo.translate(292, 41.25, 0);
    const scalePlane = new THREE.Mesh(scaleGeo, mats.sightScale);
    grpBarrel.add(scalePlane);

    // Range elevation slider collar + serrated push buttons
    const slider = new THREE.BoxGeometry(10.5, 6.4, 16.8);
    slider.translate(284, 39.9, 0);
    addMesh(grpBarrel, slider, mats.steel, 'RearSightSlider');
    const sliderBtn = addMesh(grpBarrel, createCylZ(3.1, 3.1, 20.2, 20), mats.barrel, 'RearSightButton');
    sliderBtn.position.set(284, 39.9, 0);

    // Real open U-notch rear sight ears
    for (const side of [-1, 1]) {
      const ear = new THREE.BoxGeometry(4.6, 5.4, 4.3);
      ear.translate(263.5, 40.8, side * 4.5);
      addMesh(grpBarrel, ear, mats.steel, 'RearSightNotchEar');
    }

    // Gas-tube locking lever on right side (+Z) of RSB
    const gLock = new THREE.BoxGeometry(5.6, 16.5, 3.0);
    gLock.rotateZ(-0.28);
    gLock.translate(301, 27, 13.4);
    addMesh(grpBarrel, gLock, mats.barrel, 'GasTubeLockLever');

    // Slanted 45° AKM Gas Block + 2 horizontal drift pins + side vent holes!
    const gbShape = new THREE.Shape();
    gbShape.moveTo(506, -12.5);
    gbShape.lineTo(532, -12.5);
    gbShape.lineTo(532, -4);
    gbShape.lineTo(537, 8);
    gbShape.lineTo(537, GAS_Y + 9.8);
    gbShape.lineTo(516, GAS_Y + 9.8);
    gbShape.lineTo(504, 11);
    gbShape.lineTo(504, -10.5);
    gbShape.closePath();
    addMesh(grpBarrel, createExtrudeZ(gbShape, 17.8, { thickness: 0.9, size: 0.85, segments: 3 }, 34), mats.steel, 'GasBlock');

    for (const [px, py] of [[513, -7.2], [527, -7.2]]) {
      const pin = addMesh(grpBarrel, createCylZ(1.9, 1.9, 20.6, 14), mats.barrel, 'GasBlockPin');
      pin.position.set(px, py, 0);
    }
    const gbLug = new THREE.BoxGeometry(14, 10.5, 9.6);
    gbLug.translate(520, -14.8, 0);
    addMesh(grpBarrel, gbLug, mats.barrel, 'GasBlockRodLug');

    const gbCollar = createCylX(10.9, 10.9, 22.5, 36);
    gbCollar.translate(526, GAS_Y, 0);
    addMesh(grpBarrel, gbCollar, mats.steel, 'GasBlockCollar');

    // Front Sight Base (FSB) — slanted A-frame tower + 2 drift pins + muzzle detent pin!
    const fsbShape = new THREE.Shape();
    fsbShape.moveTo(576, -12.5);
    fsbShape.lineTo(604, -12.5);
    fsbShape.lineTo(604, 6);
    fsbShape.lineTo(600, 31.2);
    fsbShape.lineTo(585, 31.2);
    fsbShape.lineTo(576, 8);
    fsbShape.closePath();
    addMesh(grpBarrel, createExtrudeZ(fsbShape, 15.4, { thickness: 0.85, size: 0.8, segments: 3 }, 34), mats.steel, 'FrontSightBase');

    const fsbCollar = createCylX(10.6, 10.6, 29.5, 36);
    fsbCollar.translate(590, 0, 0);
    addMesh(grpBarrel, fsbCollar, mats.steel, 'FSBCollar');
    for (const px of [583, 597]) {
      const pin = addMesh(grpBarrel, createCylZ(1.9, 1.9, 21.5, 14), mats.barrel, 'FSBPin');
      pin.position.set(px, -7.2, 0);
    }

    // Muzzle brake detent spring pin housing above barrel tip
    const detentHousing = createCylX(3.2, 3.2, 16, 16);
    detentHousing.translate(601, 11.2, 0);
    addMesh(grpBarrel, detentHousing, mats.barrel, 'DetentPinHousing');
    const detentPin = createCylX(1.8, 1.8, 6, 14);
    detentPin.translate(609.5, 11.2, 0);
    addMesh(grpBarrel, detentPin, mats.boltSteel, 'DetentPin');

    const bayLug = new THREE.BoxGeometry(19, 9.2, 9.6);
    bayLug.translate(590, -14.8, 0);
    addMesh(grpBarrel, bayLug, mats.barrel, 'BayonetLug');

    // Horizontal windage drum strictly along Z
    const drum = addMesh(grpBarrel, createCylZ(6.3, 6.3, 19.2, 28), mats.barrel, 'FrontSightDrum');
    drum.position.set(592.5, 29.0, 0);

    // Vertical Front Sight Post strictly along Y
    const post = addMesh(grpBarrel, new THREE.CylinderGeometry(1.5, 1.9, 12.8, 16), mats.sightPost, 'FrontSightPost');
    post.position.set(592.5, 35.6, 0);

    // TRULY HOLLOW semi-circular protective ears centered on post!
    const hoodShape = new THREE.Shape();
    const openAngle = 0.36;
    const startA = Math.PI * 0.5 + openAngle;
    const endA = Math.PI * 2.5 - openAngle;
    hoodShape.absarc(0, 0, 10.7, startA, endA, false);
    hoodShape.absarc(0, 0, 7.7, endA, startA, true);
    hoodShape.closePath();
    const hoodGeo = createExtrudeZ(hoodShape, 17.8, {
      thickness: 0.45,
      size: 0.35,
      segments: 2,
      curveSegments: 32,
    }, 34);
    hoodGeo.rotateY(Math.PI / 2);
    hoodGeo.translate(592.5, 37.5, 0);
    addMesh(grpBarrel, hoodGeo, mats.steel, 'FrontSightHood');

    // Handguard stamped steel front retainer cap + cam lever + front sling loop (-Z)
    const retCap = new THREE.BoxGeometry(10.5, 38.5, 35.5);
    retCap.translate(415, 2, 0);
    addMesh(grpBarrel, retCap, mats.steel, 'HandguardRetainer');
    const retLever = new THREE.BoxGeometry(4.2, 16, 2.8);
    retLever.rotateX(0.15);
    retLever.translate(415, 10, 19.0);
    addMesh(grpBarrel, retLever, mats.barrel, 'HandguardRetainerLever');

    const fSling = new THREE.TorusGeometry(6.8, 1.5, 12, 28);
    fSling.rotateX(Math.PI / 2);
    fSling.rotateZ(0.2);
    fSling.translate(415, 0, -21.5);
    addMesh(grpBarrel, fSling, mats.barrel, 'FrontSlingLoop');
  }

  // =========================================================================
  // 6. CLEANING ROD (slotted jag tip underneath front sight base)
  // =========================================================================
  const grpRod = makePart('CleaningRod', [145, -18, 0]);
  {
    const rodProf = [
      [2.2, 265],
      [2.2, 586],
      [3.7, 589],
      [3.9, 601],
      [2.0, 603.5],
    ];
    const rod = addMesh(grpRod, createLatheX(rodProf, 24, 34), mats.barrel, 'CleaningRod');
    rod.position.set(0, -14.8, 0);
  }

  // =========================================================================
  // 7. SLANT MUZZLE BRAKE (64-seg hollow bore, wrench flats, detent notch!)
  // =========================================================================
  const grpMuzzle = makePart('MuzzleBrake', [218, 0, 0]);
  {
    addMesh(grpMuzzle, createSlantMuzzleBrake(608, 34, 10.7, 4.9, 64), mats.barrel, 'SlantMuzzleBrake');
    const notch = new THREE.Mesh(new THREE.BoxGeometry(4.2, 3.0, 4.5), mats.darkInterior);
    notch.position.set(608.8, 11.2, 0);
    grpMuzzle.add(notch);
  }

  // =========================================================================
  // 8. GAS TUBE (with vent holes & ferrules) & UPPER HANDGUARD
  // =========================================================================
  const grpUpperHG = makePart('GasTubeAndUpperHG', [28, 76, 0]);
  {
    // Gas tube with subtle longitudinal ribs / collar steps
    const gtProf = [
      [8.6, 304],
      [8.6, 422],
      [9.2, 425],
      [9.2, 495],
      [8.6, 498],
      [8.6, 522],
      [9.6, 522],
      [9.6, 529],
    ];
    const gt = addMesh(grpUpperHG, createLatheX(gtProf, 40, 34), mats.barrel, 'GasTube');
    gt.position.set(0, GAS_Y, 0);

    // Classic AK-47 gas-relief vent holes along the steel tube (4 per side)
    for (const side of [-1, 1]) {
      for (const vx of [432, 450, 468, 486]) {
        const ventHole = new THREE.Mesh(createCylZ(1.9, 1.9, 2.5, 12), mats.darkInterior);
        ventHole.position.set(vx, GAS_Y, side * 9.0);
        grpUpperHG.add(ventHole);
      }
    }

    // Front & rear stamped steel gas-tube ferrules
    for (const fx of [311, 412]) {
      const ferrule = createCylX(13.4, 13.4, 9.0, 36);
      ferrule.translate(fx, GAS_Y, 0);
      addMesh(grpUpperHG, ferrule, mats.steel, 'GasTubeFerrule');
    }

    // Wooden Upper Handguard — crisp beveled horseshoe shell
    const stations = [];
    const nX = 30;
    const nA = 26;
    for (let i = 0; i <= nX; i++) {
      const t = i / nX;
      const x = 313 + 97 * t;
      const swell = 1.0 + 0.14 * Math.sin(t * Math.PI);
      const rOut = 14.2 * swell;
      const rIn = 8.7;
      const ring = [];
      for (let j = 0; j < nA; j++) {
        const a = -0.22 + (Math.PI + 0.44) * (j / (nA - 1));
        ring.push(new THREE.Vector3(x, GAS_Y + Math.sin(a) * rOut * 0.96, Math.cos(a) * rOut * 1.12));
      }
      for (let j = nA - 1; j >= 0; j--) {
        const a = -0.22 + (Math.PI + 0.44) * (j / (nA - 1));
        ring.push(new THREE.Vector3(x, GAS_Y + Math.sin(a) * rIn, Math.cos(a) * rIn));
      }
      stations.push(ring);
    }
    const uhg = addMesh(grpUpperHG, createLoftGeometry(stations, {
      closed: true,
      capStart: true,
      capEnd: true,
      uScale: 1.5,
      vScale: 1.2,
      creaseDeg: 40,
    }), mats.woodAlt, 'UpperHandguard');
    woodMeshes.push(uhg);
  }

  // =========================================================================
  // 9. LOWER HANDGUARD (sharp palmswells + recessed horizontal cooling vents!)
  // =========================================================================
  const grpLowerHG = makePart('LowerHandguard', [30, -54, 0]);
  {
    const rearCap = new THREE.BoxGeometry(7.5, 36.5, 36.5);
    rearCap.translate(262, -2, 0);
    addMesh(grpLowerHG, rearCap, mats.steel, 'LowerHGRearCap');

    const stations = [];
    const nX = 36;
    const baseRing = roundedRectRing(1, 1, 3.6, 36);
    for (let i = 0; i <= nX; i++) {
      const t = i / nX;
      const x = 263 + (412 - 263) * t;
      const palm = Math.sin(Math.pow(t, 0.85) * Math.PI);
      const hw = 17.5 + 3.9 * palm - 2.0 * t;
      const yTop = 16.6 - 1.2 * t;
      const yBot = -22.5 - 3.9 * palm + 5.5 * Math.pow(t, 1.4);
      const yMid = (yTop + yBot) * 0.5;
      const hh = (yTop - yBot) * 0.5;

      const ring = baseRing.map(([u, v]) => {
        const lipPinch = v > 0.35 ? 1.0 - 0.16 * ((v - 0.35) / 0.65) : 1.0;
        const flare = Math.exp(-Math.pow((v + 0.12) / 0.36, 2)) * 2.4 * palm;
        return new THREE.Vector3(x, yMid + v * hh, u * (hw * lipPinch + flare));
      });
      stations.push(ring);
    }

    const lhg = addMesh(grpLowerHG, createLoftGeometry(stations, {
      closed: true,
      capStart: true,
      capEnd: true,
      uScale: 1.8,
      vScale: 1.4,
      creaseDeg: 40,
    }), mats.wood, 'LowerHandguard');
    woodMeshes.push(lhg);

    // 2 crisp carved horizontal cooling vents per side with dark inner steel channel
    for (const side of [-1, 1]) {
      for (const vx of [314, 368]) {
        const vent = new THREE.Mesh(
          createExtrudeZ(
            (() => {
              const s = new THREE.Shape();
              s.absellipse(0, 0, 17, 2.5, 0, Math.PI * 2, false, 0);
              return s;
            })(),
            2.2,
            { thickness: 0.2, size: 0.2, segments: 1 }
          ),
          mats.darkInterior
        );
        vent.position.set(vx, 12.6, side * 17.5);
        grpLowerHG.add(vent);
      }
    }
  }

  // =========================================================================
  // 10. WOODEN BUTTSTOCK + SERRATED STEEL BUTTPLATE + 2-SCREW SLING SWIVEL
  // =========================================================================
  const grpStock = makePart('Buttstock', [-142, 0, 0]);
  {
    const stations = [];
    const baseRing = roundedRectRing(1, 1, 3.2, 36);
    const profile = [
      [0.00, 3.0, 17.5, -39.0, 16.8],
      [0.10, -22, 16.2, -41.5, 16.8],
      [0.24, -58, 12.8, -48.0, 17.2],
      [0.44, -108, 6.2, -62.5, 18.0],
      [0.68, -168, -3.5, -83.5, 19.2],
      [0.90, -220, -13.0, -104.5, 20.2],
      [1.00, -240, -17.0, -113.5, 20.4],
    ];
    const curveTop = new THREE.CatmullRomCurve3(profile.map((p) => new THREE.Vector3(p[1], p[2], 0)));
    const curveBot = new THREE.CatmullRomCurve3(profile.map((p) => new THREE.Vector3(p[1], p[3], 0)));
    const curveW = new THREE.CatmullRomCurve3(profile.map((p) => new THREE.Vector3(p[1], p[4], 0)));

    const nS = 40;
    for (let i = 0; i <= nS; i++) {
      const t = i / nS;
      const ptTop = curveTop.getPoint(t);
      const ptBot = curveBot.getPoint(t);
      const hw = curveW.getPoint(t).y;
      const x = ptTop.x;
      const yMid = (ptTop.y + ptBot.y) * 0.5;
      const hh = (ptTop.y - ptBot.y) * 0.5;
      const ring = baseRing.map(([u, v]) => {
        const combNarrow = v > 0 ? 1.0 - 0.21 * v : 1.0;
        const xRake = t > 0.85 ? (v * hh * 0.11) * ((t - 0.85) / 0.15) : 0;
        return new THREE.Vector3(x + xRake, yMid + v * hh, u * hw * combNarrow);
      });
      stations.push(ring);
    }

    const stock = addMesh(grpStock, createLoftGeometry(stations, {
      closed: true,
      capStart: true,
      capEnd: true,
      uScale: 2.0,
      vScale: 2.2,
      creaseDeg: 40,
    }), mats.wood, 'ButtstockWood');
    woodMeshes.push(stock);

    // Contoured steel butt plate with crisp lip bevel
    const lastRing = stations[stations.length - 1];
    const bpStations = [
      lastRing.map((p) => new THREE.Vector3(p.x + 1.5, p.y * 1.008, p.z * 1.02)),
      lastRing.map((p) => new THREE.Vector3(p.x - 5.2, p.y * 1.008, p.z * 1.02)),
      lastRing.map((p) => new THREE.Vector3(p.x - 6.8, p.y * 0.96, p.z * 0.93)),
    ];
    addMesh(grpStock, createLoftGeometry(bpStations, {
      closed: true,
      capStart: true,
      capEnd: true,
      creaseDeg: 32,
    }), mats.steel, 'ButtPlate');

    // Horizontal anti-slip serration ribs along the steel buttplate rear!
    for (let ry = -102; ry <= -28; ry += 6.5) {
      if (Math.abs(ry + 64) < 13) continue; // skip trapdoor area
      const ribBar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.0, 29), mats.barrel);
      ribBar.position.set(-246.2 + (ry + 65) * 0.082, ry, 0);
      grpStock.add(ribBar);
    }

    // Oval cleaning-kit trapdoor with circular finger dimple + 2 countersunk screws
    const trap = new THREE.Mesh(createCylX(7.6, 7.6, 2.0, 24), mats.darkInterior);
    trap.scale.set(1, 1.5, 1);
    trap.position.set(-246.8, -64, 0);
    grpStock.add(trap);
    for (const sy of [-28, -98]) {
      const scr = addMesh(grpStock, createCylX(3.0, 2.6, 2.4, 18), mats.barrel, 'ButtplateScrew');
      scr.position.set(-246.8 + (sy + 65) * 0.08, sy, 0);
    }

    // 2-screw rear sling swivel plate & articulated oval steel loop (-Z)
    const rSlingBase = new THREE.BoxGeometry(20, 12.5, 5.2);
    rSlingBase.translate(-202, -76, -20.5);
    addMesh(grpStock, rSlingBase, mats.steel, 'RearSlingBase');
    for (const sx of [-209, -195]) {
      const rs = addMesh(grpStock, createCylZ(1.8, 1.8, 6.2, 12), mats.barrel, 'SlingPlateScrew');
      rs.position.set(sx, -76, -21.0);
    }
    const rSling = new THREE.TorusGeometry(6.9, 1.5, 12, 28);
    rSling.rotateX(Math.PI / 2);
    rSling.translate(-202, -76, -25.2);
    addMesh(grpStock, rSling, mats.barrel, 'RearSlingLoop');
  }

  // =========================================================================
  // 11. PISTOL GRIP (bakelite frame + raised checkered grip islands!)
  // =========================================================================
  const grpGrip = makePart('PistolGrip', [-25, -74, 0]);
  {
    const collar = new THREE.BoxGeometry(34, 4.8, 29.5);
    collar.translate(72, -41.5, 0);
    addMesh(grpGrip, collar, mats.steel, 'GripCollar');

    const stations = [];
    const baseRing = roundedRectRing(1, 1, 2.9, 32);
    const spine = [
      [0.00, 72.5, -39.5, 16.5, 13.8],
      [0.20, 65.0, -60.0, 17.8, 14.8],
      [0.50, 52.5, -90.0, 19.6, 15.8],
      [0.82, 41.5, -124.0, 21.0, 15.2],
      [1.00, 37.5, -142.0, 21.5, 14.4],
    ];
    const cPos = new THREE.CatmullRomCurve3(spine.map((s) => new THREE.Vector3(s[1], s[2], 0)));
    const cX = new THREE.CatmullRomCurve3(spine.map((s) => new THREE.Vector3(s[0], s[3], 0)));
    const cZ = new THREE.CatmullRomCurve3(spine.map((s) => new THREE.Vector3(s[0], s[4], 0)));

    const nS = 28;
    for (let i = 0; i <= nS; i++) {
      const t = i / nS;
      const p = cPos.getPoint(t);
      const hx = cX.getPoint(t).y;
      const hz = cZ.getPoint(t).y;
      const tilt = -0.34;
      const ring = baseRing.map(([u, v]) => new THREE.Vector3(
        p.x + v * hx * Math.cos(tilt),
        p.y + v * hx * Math.sin(tilt),
        u * hz
      ));
      stations.push(ring);
    }

    // Smooth phenolic border frame body
    const gripBody = addMesh(grpGrip, createLoftGeometry(stations, {
      closed: true,
      capStart: true,
      capEnd: true,
      uScale: 1.4,
      vScale: 1.6,
      creaseDeg: 40,
    }), mats.bakeliteSmooth, 'PistolGripFrame');
    gripFrameMeshes.push(gripBody);

    // Raised checkered diamond grip panels embedded cleanly on both sides (±Z)
    const panelShape = new THREE.Shape();
    panelShape.moveTo(-12.5, -34);
    panelShape.lineTo(11.5, -34);
    panelShape.quadraticCurveTo(14.5, 0, 11.5, 32);
    panelShape.lineTo(-10.5, 32);
    panelShape.quadraticCurveTo(-14.0, 0, -12.5, -34);
    const panelGeo = createExtrudeZ(panelShape, 1.8, { thickness: 0.55, size: 0.45, segments: 2 }, 32);
    for (const side of [-1, 1]) {
      const pan = addMesh(grpGrip, panelGeo, mats.bakelite, 'GripCheckeredPanel');
      pan.position.set(52.5, -90.5, side * 15.2);
      pan.rotation.z = -0.35;
      gripCheckeredMeshes.push(pan);
    }

    // Recessed slotted bottom screw cap
    const screwCap = addMesh(grpGrip, new THREE.CylinderGeometry(4.5, 4.5, 2.4, 24), mats.barrel, 'GripBottomScrew');
    screwCap.position.set(37, -142.2, 0);
    screwCap.rotation.z = -0.34;
    const gSlot = new THREE.Mesh(new THREE.BoxGeometry(6.5, 1.0, 1.1), mats.darkInterior);
    gSlot.position.set(36.7, -143.4, 0);
    gSlot.rotation.z = -0.34;
    grpGrip.add(gSlot);
  }

  // =========================================================================
  // 12. CURVED 30-ROUND AKM MAGAZINE (6 razor-crisp stamped ribs + locking lugs!)
  // =========================================================================
  const grpMag = makePart('Magazine', [38, -128, 0]);
  {
    const stations = [];
    const baseRing = roundedRectRing(1, 1, 4.2, 44);
    const arcCenter = new THREE.Vector3(555, -24, 0);
    const arcR = 370;
    const angStart = 0.0;
    const angEnd = 0.56;
    const nS = 72;

    for (let i = 0; i <= nS; i++) {
      const t = i / nS;
      const ang = angStart + (angEnd - angStart) * t;
      const cx = arcCenter.x - Math.cos(ang) * arcR;
      const cy = arcCenter.y - Math.sin(ang) * arcR;
      const radX = -Math.cos(ang);
      const radY = -Math.sin(ang);

      const hx = 33.2 - 1.5 * t;
      const hz = 14.6 - 0.8 * t;

      // 6 crisp flat-topped stamped AKM stiffening ribs!
      let ribHeight = 0;
      const ribCenters = [0.22, 0.34, 0.46, 0.58, 0.70, 0.82];
      for (const rc of ribCenters) {
        const d = Math.abs(t - rc);
        if (d < 0.015) ribHeight = Math.max(ribHeight, 1.65);
        else if (d < 0.032) ribHeight = Math.max(ribHeight, 1.65 * (1 - (d - 0.015) / 0.017));
      }

      const ring = baseRing.map(([u, v]) => {
        const wallMask = Math.exp(-Math.pow((Math.abs(v) - 0.05) / 0.62, 2));
        // Sharp front & rear folded steel weld spine ribs
        const spineRidge = Math.abs(v) > 0.85 ? 1.45 : 0.0;
        const localX = v * hx;
        const localZ = u * (hz + ribHeight * wallMask * Math.pow(Math.abs(u), 2.2) + spineRidge * 0.4);
        return new THREE.Vector3(
          cx + radX * localX,
          cy + radY * localX,
          localZ
        );
      });
      stations.push(ring);
    }

    addMesh(grpMag, createLoftGeometry(stations, {
      closed: true,
      capStart: true,
      capEnd: true,
      uScale: 1.5,
      vScale: 2.2,
      creaseDeg: 28, // Sharp highlights along all 6 stamped AKM ribs!
    }), mats.magSteel, 'MagazineBody');

    // Top rear locking lug (engages mag catch)
    const lugRear = new THREE.BoxGeometry(8.5, 9.0, 14.0);
    lugRear.translate(151.0, -40.5, 0);
    addMesh(grpMag, lugRear, mats.barrel, 'MagazineRearLug');

    // Flared stamped steel floorplate + locking button
    const lastAng = angEnd;
    const fx = arcCenter.x - Math.cos(lastAng) * arcR;
    const fy = arcCenter.y - Math.sin(lastAng) * arcR;
    const floorPlate = new THREE.BoxGeometry(71.5, 5.4, 31.8);
    const fpMesh = addMesh(grpMag, floorPlate, mats.barrel, 'MagazineFloorplate');
    fpMesh.position.set(fx + Math.sin(lastAng) * 2.6, fy - Math.cos(lastAng) * 2.6, 0);
    fpMesh.rotation.z = lastAng;

    const lockBtn = new THREE.BoxGeometry(11.0, 4.2, 9.8);
    const lbMesh = addMesh(grpMag, lockBtn, mats.steel, 'MagazineLockBtn');
    lbMesh.position.set(fx + Math.sin(lastAng) * 5.4, fy - Math.cos(lastAng) * 5.4, 0);
    lbMesh.rotation.z = lastAng;
  }

  // =========================================================================
  // Root scale: mm -> meters (0.889 m real-world length!)
  // =========================================================================
  root.scale.setScalar(0.001);
  root.updateMatrixWorld(true);

  let totalVerts = 0;
  let totalTris = 0;
  let meshCount = 0;
  root.traverse((obj) => {
    if (obj.isMesh && obj.geometry) {
      meshCount++;
      const pos = obj.geometry.getAttribute('position');
      if (pos) totalVerts += pos.count;
      const idx = obj.geometry.getIndex();
      totalTris += idx ? idx.count / 3 : pos ? pos.count / 3 : 0;
    }
  });
  const bbox = new THREE.Box3().setFromObject(root);
  const sizeMM = new THREE.Vector3();
  bbox.getSize(sizeMM).multiplyScalar(1000);
  const center = new THREE.Vector3();
  bbox.getCenter(center);
  root.position.sub(center);

  let dustCoverOpen = false;
  let lastExplodeT = 0;

  function setExplode(t) {
    lastExplodeT = Math.max(0, Math.min(1, t));
    const eased = 1 - Math.pow(1 - lastExplodeT, 2.2);
    for (const def of explodeDefs) {
      def.group.position.copy(def.offset).multiplyScalar(eased);
    }
    if (dustCoverOpen && lastExplodeT === 0) {
      grpDustCover.position.set(0, 88, 0);
      grpBolt.position.set(-68, 0, 0);
    }
  }

  function setCoverOpen(open) {
    dustCoverOpen = Boolean(open);
    setExplode(lastExplodeT);
  }

  function setTheme(theme) {
    const isPolymer = theme === 'polymer';
    for (let i = 0; i < woodMeshes.length; i++) {
      woodMeshes[i].material = isPolymer ? mats.polymer : (i === 0 ? mats.woodAlt : mats.wood);
    }
    for (const m of gripCheckeredMeshes) {
      m.material = isPolymer ? mats.polymer : mats.bakelite;
    }
    for (const m of gripFrameMeshes) {
      m.material = isPolymer ? mats.polymer : mats.bakeliteSmooth;
    }
  }

  function setWireframe(on) {
    root.traverse((obj) => {
      if (obj.isMesh && obj.material) {
        obj.material.wireframe = on;
      }
    });
  }

  return {
    group: root,
    mats,
    explodeDefs,
    setExplode,
    setCoverOpen,
    setTheme,
    setWireframe,
    stats: {
      verts: totalVerts,
      tris: Math.round(totalTris),
      meshes: meshCount,
      lengthMM: sizeMM.x,
      heightMM: sizeMM.y,
      widthMM: sizeMM.z,
      parts: explodeDefs.length,
    },
  };
}
