// textures.js — High-definition 1024x1024 procedural PBR texture generators
// Generates paired CanvasTextures: albedo (map), tangent-space normalMap (Sobel),
// and roughnessMap. Zero external downloads required.

import * as THREE from 'three';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeHash2D(seed) {
  const s = seed * 374761393;
  return (ix, iy) => {
    let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + s;
    h = (h ^ (h >>> 13)) | 0;
    h = Math.imul(h, 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
}

function valueNoise2D(x, y, hash) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, y, hash, octaves = 5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, y * freq, hash) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

function finalizeTexture(canvas, isSRGB, repeatX = 1, repeatY = 1, anisotropy = 16) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a Float32Array height field [0..1] (tileable) into a crisp tangent-space normal map canvas
 */
function heightToNormalCanvas(heightField, size, strength = 2.4) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const h = (x, y) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heightField[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 3x3 Sobel derivative for crisp low-noise tangent normals
      const tl = h(x - 1, y - 1);
      const t = h(x, y - 1);
      const tr = h(x + 1, y - 1);
      const l = h(x - 1, y);
      const r = h(x + 1, y);
      const bl = h(x - 1, y + 1);
      const b = h(x, y + 1);
      const br = h(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const nx = -dx * invLen;
      const ny = dy * invLen; // OpenGL normal Y+ convention
      const nz = dz * invLen;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Rich Russian laminated birch wood (amber/chestnut/redwood plies + crisp satin shellac)
 */
export function createWoodTextures(seed = 101, size = 1024, toneShift = 0) {
  const hash = makeHash2D(seed);
  const hashFine = makeHash2D(seed + 77);

  const cCol = document.createElement('canvas');
  const cRough = document.createElement('canvas');
  cCol.width = cRough.width = size;
  cCol.height = cRough.height = size;

  const ctxCol = cCol.getContext('2d');
  const ctxRough = cRough.getContext('2d');
  const imgCol = ctxCol.createImageData(size, size);
  const imgRough = ctxRough.createImageData(size, size);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;

      const warp = fbm(nx * 2.2, ny * 7.5, hash, 4) * 0.14;
      const plyCoord = (ny + warp) * 22.0;
      const ply = Math.sin(plyCoord * Math.PI) * 0.5 + 0.5;
      const ring = Math.sin(ny * 42.0 + fbm(nx * 3.0, ny * 11.0, hash, 4) * 5.2) * 0.5 + 0.5;
      const fiber = fbm(nx * 64.0, ny * 4.5, hashFine, 3);
      const streak = fbm(nx * 7.0, ny * 32.0, hashFine, 2);

      // Sharp laminate glue seams
      const glueLine = Math.pow(Math.max(0, 1.0 - Math.abs(Math.sin(plyCoord * Math.PI))), 18.0);
      const pore = fiber < 0.27 ? (0.27 - fiber) * 1.15 : 0.0;

      const shade = 0.48 * ply + 0.34 * ring + 0.18 * streak;
      let r = 104 + toneShift * 14 + shade * 92 - pore * 64;
      let g = 42 + toneShift * 4 + shade * 48 - pore * 34;
      let b = 16 + toneShift * 2 + shade * 22 - pore * 14;

      r *= 1.0 - glueLine * 0.34;
      g *= 1.0 - glueLine * 0.38;
      b *= 1.0 - glueLine * 0.42;

      const patina = fbm(nx * 3.5 + 2.4, ny * 3.5 + 6.1, hash, 3);
      const pMul = 0.85 + patina * 0.26;
      const idx = (y * size + x) * 4;
      imgCol.data[idx] = Math.max(0, Math.min(255, r * pMul));
      imgCol.data[idx + 1] = Math.max(0, Math.min(255, g * pMul));
      imgCol.data[idx + 2] = Math.max(0, Math.min(255, b * pMul));
      imgCol.data[idx + 3] = 255;

      // Crisp height for Sobel normal map
      heights[y * size + x] =
        0.5 + (ring - 0.5) * 0.18 + (fiber - 0.5) * 0.22 - pore * 0.52 - glueLine * 0.22;

      // Satin shellac lacquer roughness (0.24 .. 0.54)
      const r01 = 0.24 + (1.0 - shade) * 0.14 + pore * 0.34 + glueLine * 0.12;
      const rVal = Math.max(0, Math.min(255, r01 * 255));
      imgRough.data[idx] = imgRough.data[idx + 1] = imgRough.data[idx + 2] = rVal;
      imgRough.data[idx + 3] = 255;
    }
  }

  ctxCol.putImageData(imgCol, 0, 0);
  ctxRough.putImageData(imgRough, 0, 0);
  const cNorm = heightToNormalCanvas(heights, size, 2.2);

  return {
    map: finalizeTexture(cCol, true, 1, 1),
    normalMap: finalizeTexture(cNorm, false, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
  };
}

/**
 * Stamped blued / parkerized / brushed gun steel with Sobel normal map & realistic edge wear
 */
export function createMetalTextures(options = {}) {
  const {
    seed = 202,
    size = 1024,
    baseRGB = [52, 57, 65],
    wearRGB = [148, 156, 168],
    roughMin = 0.24,
    roughMax = 0.48,
    brushAlongX = true,
    brushFreq = 140.0,
    scratchCount = 220,
    pitStrength = 0.16,
    normalStrength = 2.0,
  } = options;

  const hash = makeHash2D(seed);
  const rand = mulberry32(seed + 13);

  const cCol = document.createElement('canvas');
  const cRough = document.createElement('canvas');
  cCol.width = cRough.width = size;
  cCol.height = cRough.height = size;

  const ctxCol = cCol.getContext('2d');
  const ctxRough = cRough.getContext('2d');
  const imgCol = ctxCol.createImageData(size, size);
  const imgRough = ctxRough.createImageData(size, size);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const mottle = fbm(nx * 5.0, ny * 5.0, hash, 4);
      const oilPatch = fbm(nx * 2.4 + 9.1, ny * 2.4 + 4.3, hash, 3);
      const grain = brushAlongX
        ? fbm(nx * 5.0, ny * brushFreq, hash, 2)
        : fbm(nx * brushFreq, ny * 5.0, hash, 2);
      const micro = hash(x, y);

      const tone = 0.80 + mottle * 0.26 + (grain - 0.5) * 0.15 + (micro - 0.5) * pitStrength;
      const oilTint = oilPatch > 0.58 ? (oilPatch - 0.58) * 0.25 : 0.0;
      const idx = (y * size + x) * 4;
      imgCol.data[idx] = Math.max(0, Math.min(255, baseRGB[0] * tone * (1 - oilTint * 0.25)));
      imgCol.data[idx + 1] = Math.max(0, Math.min(255, baseRGB[1] * tone));
      imgCol.data[idx + 2] = Math.max(0, Math.min(255, baseRGB[2] * tone * (1 + oilTint * 0.18)));
      imgCol.data[idx + 3] = 255;

      heights[y * size + x] = 0.5 + (grain - 0.5) * 0.22 + (micro - 0.5) * pitStrength * 0.9;

      const r01 = roughMin + (roughMax - roughMin) * (0.52 * mottle + 0.30 * grain + 0.18 * micro) - oilTint * 0.14;
      const rVal = Math.max(0, Math.min(255, r01 * 255));
      imgRough.data[idx] = imgRough.data[idx + 1] = imgRough.data[idx + 2] = rVal;
      imgRough.data[idx + 3] = 255;
    }
  }

  ctxCol.putImageData(imgCol, 0, 0);
  ctxRough.putImageData(imgRough, 0, 0);

  // Subtle sharp handling scratches burned into albedo, roughness, and height field
  for (let i = 0; i < scratchCount; i++) {
    const x0 = rand() * size;
    const y0 = rand() * size;
    const len = 16 + rand() * 140;
    const ang = brushAlongX
      ? (rand() - 0.5) * 0.28
      : Math.PI * 0.5 + (rand() - 0.5) * 0.28;
    const x1 = x0 + Math.cos(ang) * len;
    const y1 = y0 + Math.sin(ang) * len;
    const alpha = 0.04 + rand() * 0.14;
    const width = 0.6 + rand() * 1.1;

    ctxCol.strokeStyle = `rgba(${wearRGB[0]},${wearRGB[1]},${wearRGB[2]},${alpha})`;
    ctxCol.lineWidth = width;
    ctxCol.beginPath();
    ctxCol.moveTo(x0, y0);
    ctxCol.lineTo(x1, y1);
    ctxCol.stroke();

    const rGray = Math.round(roughMin * 255 * 0.72);
    ctxRough.strokeStyle = `rgba(${rGray},${rGray},${rGray},${alpha * 3.0})`;
    ctxRough.lineWidth = width + 0.4;
    ctxRough.beginPath();
    ctxRough.moveTo(x0, y0);
    ctxRough.lineTo(x1, y1);
    ctxRough.stroke();

    // Carve scratch into height buffer
    const steps = Math.ceil(len);
    const depth = 0.08 + rand() * 0.14;
    for (let s = 0; s <= steps; s++) {
      const px = ((Math.round(x0 + (x1 - x0) * (s / steps)) % size) + size) % size;
      const py = ((Math.round(y0 + (y1 - y0) * (s / steps)) % size) + size) % size;
      heights[py * size + px] -= depth;
    }
  }

  const cNorm = heightToNormalCanvas(heights, size, normalStrength);

  return {
    map: finalizeTexture(cCol, true, 1, 1),
    normalMap: finalizeTexture(cNorm, false, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
  };
}

/**
 * Reddish-amber Soviet Bakelite pistol grip with crisp pyramid diamond checkering normal map
 */
export function createBakeliteTextures(seed = 303, size = 1024) {
  const hash = makeHash2D(seed);

  const cCol = document.createElement('canvas');
  const cRough = document.createElement('canvas');
  cCol.width = cRough.width = size;
  cCol.height = cRough.height = size;

  const ctxCol = cCol.getContext('2d');
  const ctxRough = cRough.getContext('2d');
  const imgCol = ctxCol.createImageData(size, size);
  const imgRough = ctxRough.createImageData(size, size);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;

      const swirl = fbm(nx * 5.0, ny * 9.0, hash, 4);
      const fleck = hash(x >> 1, y >> 1) > 0.965 ? 1.0 : 0.0;

      // Crisp pyramid diamond checkering (higher density, sharp ridges)
      const dFreq = 36.0;
      const u1 = (nx + ny) * dFreq;
      const u2 = (nx - ny + 8.0) * dFreq;
      const g1 = Math.abs((u1 - Math.floor(u1)) - 0.5) * 2.0;
      const g2 = Math.abs((u2 - Math.floor(u2)) - 0.5) * 2.0;
      const pyramid = Math.min(g1, g2);
      const ridge = Math.pow(Math.max(0, pyramid), 0.78);

      let r = 114 + swirl * 50 + fleck * 30;
      let g = 34 + swirl * 20 + fleck * 10;
      let b = 15 + swirl * 10;

      const occ = 0.56 + 0.44 * ridge;
      const idx = (y * size + x) * 4;
      imgCol.data[idx] = Math.max(0, Math.min(255, r * occ));
      imgCol.data[idx + 1] = Math.max(0, Math.min(255, g * occ));
      imgCol.data[idx + 2] = Math.max(0, Math.min(255, b * occ));
      imgCol.data[idx + 3] = 255;

      heights[y * size + x] = ridge * 0.95 + (swirl - 0.5) * 0.05;

      const rVal = Math.max(0, Math.min(255, (0.64 - ridge * 0.32 + (1.0 - swirl) * 0.07) * 255));
      imgRough.data[idx] = imgRough.data[idx + 1] = imgRough.data[idx + 2] = rVal;
      imgRough.data[idx + 3] = 255;
    }
  }

  ctxCol.putImageData(imgCol, 0, 0);
  ctxRough.putImageData(imgRough, 0, 0);
  const cNorm = heightToNormalCanvas(heights, size, 3.6);

  return {
    map: finalizeTexture(cCol, true, 1, 1),
    normalMap: finalizeTexture(cNorm, false, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
  };
}

/**
 * Matte black tactical polymer with crisp stipple normal map (alternate theme)
 */
export function createPolymerTextures(seed = 404, size = 1024) {
  const hash = makeHash2D(seed);
  const cCol = document.createElement('canvas');
  const cRough = document.createElement('canvas');
  cCol.width = cRough.width = size;
  cCol.height = cRough.height = size;

  const ctxCol = cCol.getContext('2d');
  const ctxRough = cRough.getContext('2d');
  const imgCol = ctxCol.createImageData(size, size);
  const imgRough = ctxRough.createImageData(size, size);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const stipple = hash(x >> 1, y >> 1);
      const micro = hash(x, y);
      const mottle = fbm(x / 120, y / 120, hash, 4);
      const v = 28 + mottle * 16 + (stipple - 0.5) * 8;
      const idx = (y * size + x) * 4;
      imgCol.data[idx] = v;
      imgCol.data[idx + 1] = v + 1;
      imgCol.data[idx + 2] = v + 3;
      imgCol.data[idx + 3] = 255;

      heights[y * size + x] = 0.4 + stipple * 0.45 + micro * 0.15;

      const rVal = (0.48 + mottle * 0.16 + (stipple - 0.5) * 0.12) * 255;
      imgRough.data[idx] = imgRough.data[idx + 1] = imgRough.data[idx + 2] = Math.max(0, Math.min(255, rVal));
      imgRough.data[idx + 3] = 255;
    }
  }

  ctxCol.putImageData(imgCol, 0, 0);
  ctxRough.putImageData(imgRough, 0, 0);
  const cNorm = heightToNormalCanvas(heights, size, 2.0);

  return {
    map: finalizeTexture(cCol, true, 1, 1),
    normalMap: finalizeTexture(cNorm, false, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, 1, 1),
  };
}

/**
 * High-resolution transparent engraved receiver markings overlay (right side +Z)
 * Includes iconic AK selector drag arc scratch, АВ / ОД engravings, arsenal stamp, and serial!
 */
export function createReceiverMarkingTexture() {
  const w = 2048;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // Iconic bright bare-metal scratch arc where the AK safety selector scrapes the receiver!
  ctx.strokeStyle = 'rgba(182, 190, 200, 0.34)';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(430, 250, 910, -0.055, 0.145);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(218, 224, 232, 0.50)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(430, 250, 912, -0.05, 0.14);
  ctx.stroke();

  // Selector positions engraved marks (АВ = full auto, ОД = semi)
  ctx.fillStyle = 'rgba(220, 224, 230, 0.85)';
  ctx.font = 'bold 56px "Consolas", "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('АВ', 1020, 212);
  ctx.fillText('ОД', 980, 326);

  // Deep dark detent notches aligned beside selector markings
  ctx.fillStyle = 'rgba(8, 10, 12, 0.90)';
  ctx.beginPath();
  ctx.roundRect(1080, 204, 54, 16, 6);
  ctx.roundRect(1055, 318, 54, 16, 6);
  ctx.fill();

  // Subtle front trunnion Arsenal mark (triangle + arrow) & serial number
  ctx.strokeStyle = 'rgba(205, 210, 218, 0.55)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(1760, 130);
  ctx.lineTo(1716, 204);
  ctx.lineTo(1804, 204);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(1760, 194);
  ctx.lineTo(1760, 148);
  ctx.moveTo(1748, 162);
  ctx.lineTo(1760, 146);
  ctx.lineTo(1772, 162);
  ctx.stroke();

  ctx.fillStyle = 'rgba(205, 210, 218, 0.58)';
  ctx.font = 'bold 46px "Consolas", "Courier New", monospace';
  ctx.fillText('1968', 1760, 260);
  ctx.font = 'bold 34px "Consolas", "Courier New", monospace';
  ctx.fillText('АКМ 7.62', 1640, 324);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Rear sight tangent leaf engraved distance scale (П, 1..10)
 */
export function createRearSightScaleTexture() {
  const w = 1024;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Dark blued leaf background
  ctx.fillStyle = '#20242a';
  ctx.fillRect(0, 0, w, h);

  // Subtle metallic bevel rails along both edges
  ctx.fillStyle = '#333942';
  ctx.fillRect(0, 0, w, 24);
  ctx.fillRect(0, h - 24, w, 24);

  // White enamel graduation ticks & Cyrillic/meter numerals (П, 1..10)
  ctx.strokeStyle = 'rgba(228, 232, 238, 0.85)';
  ctx.fillStyle = 'rgba(232, 236, 242, 0.90)';
  ctx.font = 'bold 40px "Consolas", "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const marks = ['П', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
  for (let i = 0; i < marks.length; i++) {
    const x = 90 + (i / (marks.length - 1)) * (w - 180);
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x, 30);
    ctx.lineTo(x, 76);
    ctx.moveTo(x, h - 30);
    ctx.lineTo(x, h - 76);
    ctx.stroke();
    ctx.fillText(marks[i], x, h * 0.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  return tex;
}
