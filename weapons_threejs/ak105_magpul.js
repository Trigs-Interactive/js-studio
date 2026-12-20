// ak105_magpul.js — Weapon #1: 10_AR_AK105_Magpul (Pure Three.js, ~1:1 silhouette!)
// Every contour, Picatinny tooth, M-LOK slot, rivet, magazine curve, stock pad,
// flashlight, cable, red dot and muzzle brake uses the EXACT calibrated pixel coordinates
// from weapons-photos/Gemini_Generated_Image_4ed1a1c84f8f0d8e.jpeg (2576x1449 frame).
//
// Scale: 0.824 m overall length (1962 px). Root units = real-world METERS.

import * as THREE from 'three';
import {
  MM,
  createCalib,
  createWeaponPBRMaterials,
  loftBL,
  linspace,
  lerp1,
  arc,
  sq,
  stad,
  roundPoly,
  spline2D,
  offs,
} from './blueprint_lib.js';

export const AK105_CALIB = {
  name: '10_AR_AK105_Magpul',
  photoUrl: './refs/ak105_magpul.jpg',
  photoW: 2576,
  photoH: 1449,
  lengthM: 0.824,
  S: 0.824 / 1962,
  U0: 1162.1,
  V0: 397.56,
  // Side-view pixel bounds of the weapon on the 2576x1449 sheet (for 1:1 ortho overlay)
  sideBox: { u0: 120, v0: 120, u1: 2120, v1: 680 },
};

function polyval(coeffs, x) {
  let y = 0;
  for (let i = 0; i < coeffs.length; i++) y = y * x + coeffs[i];
  return y;
}

/** Simple least-squares polynomial fit degree d for mag edge refinement */
function polyfit(xs, ys, deg) {
  const n = xs.length;
  const m = deg + 1;
  const A = Array.from({ length: m }, () => new Array(m).fill(0));
  const B = new Array(m).fill(0);
  for (let i = 0; i < n; i++) {
    const x = xs[i];
    const y = ys[i];
    for (let r = 0; r < m; r++) {
      B[r] += y * Math.pow(x, deg - r);
      for (let c = 0; c < m; c++) {
        A[r][c] += Math.pow(x, 2 * deg - r - c);
      }
    }
  }
  // Gaussian elimination
  for (let i = 0; i < m; i++) {
    let maxR = i;
    for (let r = i + 1; r < m; r++) {
      if (Math.abs(A[r][i]) > Math.abs(A[maxR][i])) maxR = r;
    }
    [A[i], A[maxR]] = [A[maxR], A[i]];
    [B[i], B[maxR]] = [B[maxR], B[i]];
    const piv = A[i][i] || 1e-12;
    for (let r = i + 1; r < m; r++) {
      const f = A[r][i] / piv;
      for (let c = i; c < m; c++) A[r][c] -= f * A[i][c];
      B[r] -= f * B[i];
    }
  }
  const coef = new Array(m).fill(0);
  for (let i = m - 1; i >= 0; i--) {
    let sum = B[i];
    for (let c = i + 1; c < m; c++) sum -= A[i][c] * coef[c];
    coef[i] = sum / (A[i][i] || 1e-12);
  }
  return coef;
}

function fitCurve(pts) {
  const ds = [0];
  for (let i = 1; i < pts.length; i++) {
    ds.push(ds[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  const total = ds[ds.length - 1] || 1;
  const norm = ds.map((d) => d / total);
  const cx = polyfit(norm, pts.map((p) => p[0]), 4);
  const cy = polyfit(norm, pts.map((p) => p[1]), 4);
  return (t) => [polyval(cx, t), polyval(cy, t)];
}

export function buildAK105Magpul(photoTexture = null) {
  const { S, U0, V0, photoW, photoH } = AK105_CALIB;
  const cal = createCalib(S, U0, V0);
  const { X, Z, crop, applyPhotoUVs } = cal;
  const pbr = createWeaponPBRMaterials();

  // Photo-projected material (looks 1:1 with the reference sheet!)
  const photoMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: photoTexture || undefined,
    roughness: 0.48,
    metalness: 0.28,
  });

  const root = new THREE.Group();
  root.name = AK105_CALIB.name;

  const explodeDefs = [];
  const allMeshes = []; // { mesh, pbrMat, photoUV }

  function makeGroup(name, explodeMM) {
    const g = new THREE.Group();
    g.name = name;
    root.add(g);
    explodeDefs.push({ group: g, offset: new THREE.Vector3(explodeMM[0] * MM, explodeMM[1] * MM, explodeMM[2] * MM) });
    return g;
  }

  function add(parent, geo, pbrMat, name, uvOpts = {}) {
    if (!geo) return null;
    applyPhotoUVs(geo, S, U0, V0, { photoW, photoH, ...uvOpts });
    const m = new THREE.Mesh(geo, photoTexture ? photoMat : pbrMat);
    m.name = name;
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    allMeshes.push({ mesh: m, pbrMat, isGlass: name.includes('lens') });
    return m;
  }

  const cleanGrey = [921, 328, 992, 345];
  const cleanDark = [932, 364, 996, 381];
  const cleanMetal = [1116, 323, 1188, 351];

  // =========================================================================
  // 1. BARREL, MUZZLE BOOSTER, FRONT SIGHT, GAS BLOCK & GAS TUBE
  // =========================================================================
  const f = crop(125, 205, 6);
  const m = crop(440, 225, 6);
  const AX = 772;
  const VA = 205 + AX / 6; // 333.67
  const AM = (VA - 225) * 6;

  const grpMuzzle = makeGroup('MuzzleBrake', [115, 0, 0]);
  {
    const brakeProf = [
      [390, 106], [300, 124], [200, 147], [112, 169], [100, 173], [94, 171.5], [88, 167],
      [82, 160], [77, 151], [74, 143], [75, 138], [80, 135], [150, 117], [250, 91],
      [330, 72], [345, 70], [600, 70], [604, 74], [604, 106], [1108, 106], [1110, 110],
      [1110, 148], [1100, 156], [1066, 180], [1060, 184], [1050, 186], [876, 186],
      [868, 184], [862, 178], [860, 171], [853, 171], [850, 175], [845, 178],
      [466, 178], [456, 176], [449, 170], [398, 113], [394, 107],
    ];
    add(grpMuzzle, f.lathe(AX, brakeProf, 64, true, 32), pbr.barrel, 'brake', { patch: cleanMetal });
  }

  const grpBarrel = makeGroup('BarrelAssembly', [42, 0, 0]);
  {
    // Barrel (chamber -> threaded muzzle -> crown)
    const barrelProf = [
      [260.4, 60], [260.6, 44], [262, 39], [600, 39], [1030, 39], [1040, 42],
      [1098, 48], [1103, 60], [1103, 126], [1101, 130], [1000, 130], [992, 122],
      [985, 103], [700, 103], [500, 103], [309.2, 103],
    ].map(([u, q]) => [(u - 125) * 6, q]);
    // Adjust to u-based lathe via direct rings
    const bRings = [
      [309.2, 103], [500, 103], [700, 103], [985, 103], [992, 122], [1000, 130],
      [1101, 130], [1103, 126], [1103, 60], [1098, 48], [1040, 42], [1030, 39],
      [600, 39], [262, 39], [260.6, 44], [260.4, 60],
    ].map(([u, q]) =>
      linspace(0, Math.PI * 2, 48, false).map((t) => [
        X(u),
        ((q / 6) * S) * Math.cos(t),
        Z(VA) + ((q / 6) * S) * Math.sin(t),
      ])
    );
    add(grpBarrel, loftBL(bRings, true, 34), pbr.barrel, 'barrel', { patch: cleanMetal });

    // Front sight sleeve
    add(
      grpBarrel,
      f.lathe(AX, [[1112, 101], [1112, 112], [1116, 116], [1488, 116], [1493, 119], [1512, 119], [1517, 114], [1517, 101]], 56, true),
      pbr.steel,
      'sight_sleeve',
      { patch: cleanMetal }
    );

    // Front sight ears & window (built cleanly with real Shape.holes!)
    const fsbOuter = [
      [1112, 690], [1110, 520], [1112, 300], [1112, 200], [1117, 130],
      [1126, 106], [1137, 90], [1150, 78], [1165, 64], [1182, 58],
      [1236, 58], [1246, 64], [1256, 70], [1265, 78], [1274, 90],
      [1283, 106], [1293, 130], [1301, 165], [1304, 200], [1382, 520],
      [1412, 690],
    ];
    const fsbWindow = sq(1160, 428, 1334, 573, 44, 7);
    add(grpBarrel, f.side(fsbOuter, -6.2, 6.2, 0.35, [fsbWindow], 34), pbr.steel, 'sight_body', { patch: cleanMetal });

    // Front sight rib, windage drum, post, roll pin, bayonet lug, rod seat
    add(grpBarrel, f.side([[1290, 190], [1308, 196], [1396, 520], [1422, 655], [1430, 690], [1380, 690], [1360, 520]], -3.4, 3.4, 0.45), pbr.steel, 'sight_rib', { patch: cleanMetal });
    add(grpBarrel, f.upright(1206, [[2.7, 250], [2.7, 196], [2.5, 190], [2.5, 176], [2.0, 170], [1.15, 166], [1.0, 160], [0.95, 124], [0.8, 120], [0.1, 119]], 20), pbr.barrel, 'sight_pin', { patch: cleanMetal });
    add(grpBarrel, f.side(sq(1160, 205, 1256, 250, 6), -3.2, 3.2, 0.3), pbr.steel, 'sight_pin_base', { patch: cleanMetal });

    for (const sg of [1, -1]) {
      add(grpBarrel, f.turned([1218, 310], [[62, sg * 5], [62, sg * 6.25], [59, sg * 6.6], [50, sg * 6.6], [46, sg * 6.2], [44, sg * 6.1], [1, sg * 6.1]], 32), pbr.barrel, 'sight_drum', { patch: cleanMetal });
      add(grpBarrel, f.side([...arc([1341, 606], 47, 180, 300, 10), [1378, 590], [1394, 640], [1396, 676], [1296, 676]], sg * 3, sg * 6.9, 0.3), pbr.steel, 'sight_lug', { patch: cleanMetal });
      add(grpBarrel, f.turned([1338, 602], [[33, sg * 6.4], [33, sg * 7.4], [30, sg * 7.6], [25, sg * 7.6], [23, sg * 7.3], [23, sg * 7.0], [1, sg * 7.0]], 24), pbr.barrel, 'roll_pin', { patch: cleanMetal });
    }

    // Bayonet lug & rod seat
    add(grpBarrel, f.side([[1396, 860], [1520, 860], [1520, 966], [1396, 966]], -3.0, 3.0, 0.4), pbr.steel, 'bayonet_lug', { patch: cleanMetal });
    add(grpBarrel, f.side([[1389, 966], [1526, 966], [1526, 1027], [1389, 1027]], -3.5, 3.5, 0.4), pbr.steel, 'bayonet_lug_foot', { patch: cleanMetal });
    add(grpBarrel, f.side([[1112, 868], [1221, 868], [1221, 931], [1112, 931]], -3.2, 3.2, 0.35), pbr.steel, 'rod_seat', { patch: cleanMetal });
    add(grpBarrel, f.side([[1250, 870], [1385, 870], [1385, 882], [1318, 884], [1296, 893], [1262, 891]], -2.8, 2.8, 0.2), pbr.barrel, 'sleeve_tab', { patch: cleanMetal });

    // Cleaning rod (runs cleanly under barrel into handguard!)
    add(
      grpBarrel,
      f.lathe(952, [[1112, 14], [1112, 22], [1116, 26], [1210, 26], [1216, 23], [1222, 20], [1226, 20], [1232, 24], [1388, 25], [1400, 28], [3390, 28], [3396, 24], [3396, 2]], 28),
      pbr.barrel,
      'rod',
      { patch: cleanMetal }
    );

    // Gas block sleeve, slanted flowing leg, head & lug
    add(
      grpBarrel,
      m.lathe(AM, [[126, 101], [126, 118], [130, 123], [168, 123], [174, 119], [522, 119], [527, 115], [527, 101]], 56, true),
      pbr.steel,
      'gas_sleeve',
      { patch: cleanMetal }
    );
    const rw = [285, 320, 350, 380, 405, 430, 455, 480, 500, 520, 545, 570, 600];
    const lf = rw.map((q) => lerp1(q, [285, 350, 380, 410, 440, 470, 495, 520, 545, 570, 600], [386, 384, 369, 350, 330, 307, 285, 258, 222, 190, 175]));
    const lr = rw.map((q) => lerp1(q, [285, 390, 405, 415, 435, 460, 500, 540, 570, 600], [660, 640, 600, 566, 541, 525, 515, 515, 520, 523]));
    const lw = rw.map((q) => lerp1(q, [285, 350, 380, 430, 480, 520, 545, 570, 600], [8.4, 7.0, 6.1, 5.6, 5.5, 5.5, 5.5, 5.4, 5.3]));
    const legRings = rw.map((q, idx) => {
      const c = (lf[idx] + lr[idx]) / 2;
      const e = (lr[idx] - lf[idx]) / 2;
      const h = lw[idx];
      return linspace(0, Math.PI * 2, 32, false).map((t) => [
        m.x(c + e * Math.sign(Math.cos(t)) * Math.pow(Math.abs(Math.cos(t)), 0.55)),
        h * MM * Math.sign(Math.sin(t)) * Math.pow(Math.abs(Math.sin(t)), 0.55),
        m.z(q),
      ]);
    });
    add(grpBarrel, loftBL(legRings, false, 36), pbr.steel, 'gas_leg', { patch: cleanMetal });

    add(
      grpBarrel,
      m.lathe(278, [[386, 2], [386.5, 40], [389, 64], [395, 86], [405, 104], [418, 117], [430, 123.5], [440, 126.5], [766, 126.5], [773, 124], [776, 119], [776, 92], [700, 90], [700, 2]], 48),
      pbr.steel,
      'gas_head',
      { patch: cleanMetal }
    );
    add(grpBarrel, m.side([[160, 750], [284, 750], [284, 872], [160, 872]], -3.0, 3.0, 0.35), pbr.steel, 'gas_lug', { patch: cleanMetal });
    add(grpBarrel, m.side([[151, 868], [291, 868], [291, 906], [151, 906]], -3.5, 3.5, 0.4), pbr.steel, 'gas_lug_foot', { patch: cleanMetal });
    add(grpBarrel, m.side(sq(410, 750, 505, 785, 5), -4.2, 4.2, 0.35), pbr.steel, 'gas_step', { patch: cleanMetal });
  }

  // =========================================================================
  // 2. GAS TUBE (with visual dark flutes & flange ring)
  // =========================================================================
  const grpGasTube = makeGroup('GasTube', [25, 42, 0]);
  {
    const RT = 131.5;
    add(
      grpGasTube,
      m.lathe(277, [[770, 88], [770, 112], [778, 116], [800, 116], [806, 122], [816, 128], [832, RT], [1100, RT], [1316, RT], [1319, 127], [1323, 127], [1326, 136], [1331, 138.5], [1418, 138.5], [1424, 136], [1440, 130], [1500, 124], [3005, 120], [3005, 88]], 56, true),
      pbr.barrel,
      'gas_tube',
      { patch: cleanDark }
    );
    // 8 longitudinal dark fluted grooves around gas tube
    for (let i = 0; i < 8; i++) {
      const ang = (Math.PI / 4) * i;
      const rr = (RT - 1.5) / 6 * S;
      const len = (1316 - 920) / 6 * S;
      const g = new THREE.BoxGeometry(len, 0.0022, 0.0028);
      const flute = new THREE.Mesh(g, pbr.barrel);
      flute.position.set(m.x(1118), Z(225 + 277 / 6) + Math.sin(ang) * rr, -Math.cos(ang) * rr);
      flute.rotation.x = -ang;
      grpGasTube.add(flute);
    }
    const el = (x, row, ry, rz, n = 48) =>
      linspace(0, Math.PI * 2, n, false).map((t) => [
        m.x(x), m.l(ry) * Math.cos(t), m.z(row) + m.l(rz) * Math.sin(t),
      ]);
    add(grpGasTube, loftBL([el(1419, 273, 137, 137), el(1428, 271, 143, 141), el(1445, 265, 160, 148), el(1462, 258, 184, 154), el(1476, 252, 206, 158), el(1486, 248, 220, 160), el(1492, 246, 220, 160)]), pbr.steel, 'tube_flare', { patch: cleanMetal });
    add(grpGasTube, loftBL([el(1486, 240, 232, 160), el(1486, 240, 238, 165), el(1490, 240, 242, 169), el(1496, 240, 243, 170), el(1550, 240, 243, 170), el(1557, 240, 241, 168), el(1561, 240, 236, 164), el(1561, 240, 220, 150)]), pbr.steel, 'tube_flange', { patch: cleanMetal });
  }

  // =========================================================================
  // 3. UPPER & LOWER M-LOK HANDGUARDS + PICATINNY RAILS + ANGLED FOREGRIP + LIGHT
  // =========================================================================
  const ha = crop(505, 215, 6);
  const HB = (x) => x + 1590;
  const GP = (L) => L.map(([x, y]) => [x + 990, y + 990]);
  const mir = (h) => [...h, ...h.slice().reverse().map(([y, r]) => [-y, r])];
  const P = (x, y, r) => [ha.x(x), y * MM, ha.z(r)];

  function addHandguardRail(parent, name, xs, base, lug, x0, x1, side = 0, patch = cleanGrey) {
    const mk = !side
      ? (x, s) => mir(s).map(([y, r]) => P(x, y, r))
      : (x, s) => mir(s).map(([h, yy]) => [ha.x(x), side * yy * MM, ha.z(712) + h * MM]);
    add(parent, loftBL([mk(x0, base), mk(x1, base)], false, 32), pbr.anodized, `${name}_base`, { patch });
    for (const [p, q] of xs) {
      add(parent, loftBL([mk(p, lug), mk(q, lug)], false, 30), pbr.anodized, `${name}_lug`, { patch });
    }
  }

  const grpUpperHG = makeGroup('HandguardUpper', [12, 68, 0]);
  {
    const HU = 18.0;
    const hguOuter = [[1183, 140], [HB(868), 140], [HB(868), 468], [1183, 468]];
    const hguSlots = [stad(1327, 1762, 318, 403), stad(1863, 2303, 318, 403)];
    // Side walls with true M-LOK through-slots!
    for (const sg of [1, -1]) {
      add(grpUpperHG, ha.side(hguOuter, sg * (HU - 2.6), sg * HU, 0.25, hguSlots, 32), pbr.anodized, 'hgu_wall', { patch: cleanGrey });
      // Upper chamfered brow cap with slanted slot cutouts
      const brow = [[1183, 140], [HB(868), 140], [HB(868), 285], [1183, 285]];
      const browHoles = [stad(1287, 1497, 185, 248), stad(1572, 1780, 185, 248), stad(1855, 2062, 185, 248), stad(2137, 2350, 185, 248)];
      add(grpUpperHG, ha.sect([[brow, sg * 9.3], [brow, sg * (HU - 1.2)]]), pbr.anodized, 'hgu_brow_core', { patch: cleanGrey });
      add(grpUpperHG, ha.side(brow, sg * 11.2, sg * 16.5, 0.22, browHoles, 32), pbr.anodized, 'hgu_brow', { patch: cleanGrey });
      // Two hanging clamp blocks
      for (const p of [1257, 2055]) {
        add(grpUpperHG, ha.side([[p, 455], [p + 88, 455], [p + 88, 586], [p, 586]], sg * 9, sg * 11.9, 0.35), pbr.anodized, 'hgu_block', { patch: cleanGrey });
        add(grpUpperHG, ha.side([[p + 106, 455], [p + 222, 455], [p + 222, 586], [p + 106, 586]], sg * 9, sg * 11.4, 0.45), pbr.anodized, 'hgu_block', { patch: cleanGrey });
        add(grpUpperHG, ha.side([[p + 240, 455], [p + 322, 455], [p + 322, 586], [p + 240, 586]], sg * 9, sg * 11.9, 0.35), pbr.anodized, 'hgu_block', { patch: cleanGrey });
        add(grpUpperHG, ha.turned([p + 164, 525], [[26, sg * 11], [26, sg * 11.5], [22, sg * 11.7], [14, sg * 11.7], [11, sg * 11.4], [1, sg * 11.4]], 24), pbr.steel, 'hgu_block_pin', { patch: cleanMetal });
      }
    }
    // Top roof spine joining both sides
    add(grpUpperHG, ha.side([[1183, 140], [HB(868), 140], [HB(868), 172], [1183, 172]], -9.5, 9.5, 0.25), pbr.anodized, 'hgu_roof', { patch: cleanGrey });
    // Upper Picatinny rail (9 teeth + rounded front lug!)
    const LG = [[8.6, 113], [9.4, 103], [9.4, 94], [7.4, 72]];
    const BS = [[7.9, 152], [7.9, 134], [8.8, 124], [8.8, 108]];
    addHandguardRail(grpUpperHG, 'hgu_rail', Array.from({ length: 9 }, (_, i) => [1335 + 132.8 * i, 1400 + 132.8 * i]), BS, LG, 1185, 2463);
    add(grpUpperHG, loftBL([[1183, 24], [1186, 12], [1194, 4], [1206, 0], [1272, 0]].map(([x, d]) => mir(LG).map(([y, r]) => P(x, y, Math.min(112, r + d)))), false, 30), pbr.anodized, 'hgu_rail_lug0', { patch: cleanGrey });

    // Front flared gas-tube collar ring
    const el = (x, c, ry, rz, n = 48) =>
      linspace(0, Math.PI * 2, n, false).map((t) => [
        ha.x(x),
        Math.sign(Math.cos(t)) * Math.pow(Math.abs(Math.cos(t)), 0.85) * ha.l(ry),
        ha.z(c) + ha.l(rz) * Math.sign(Math.sin(t)) * Math.pow(Math.abs(Math.sin(t)), 0.92),
      ]);
    const ci = (x, r) => linspace(0, Math.PI * 2, 48, false).map((t) => [ha.x(x), ha.l(r) * Math.cos(t), ha.z(337) + ha.l(r) * Math.sin(t)]);
    add(grpUpperHG, loftBL([ci(2468, 123), el(2468, 292, 236, 170), el(2472, 292, 243, 177), el(2534, 292, 243, 177), el(2541, 292, 237, 171), el(2543, 304, 222, 167), el(2556, 304, 222, 167), el(2560, 307, 214, 163), el(2592, 308, 208, 162), el(2595, 308, 204, 159), ci(2595, 123)], true, 34), pbr.steel, 'hgu_ring', { patch: cleanMetal });
  }

  const grpLowerHG = makeGroup('HandguardLower', [12, -48, 0]);
  {
    const HL = 21.0;
    const hglMain = [[105, 600], [122, 575], [150, 545], [178, 520], [205, 508], [940, 508], [1185, 516], [1252, 580], [1552, 580], [1624, 511], [2022, 511], [2098, 580], [2348, 580], [2428, 511], [2980, 510], [2980, 1020], [105, 1020]];
    const hglHoles = [
      stad(1290, 1727, 675, 775),
      stad(1820, 2245, 675, 775),
      stad(235, 545, 895, 982),
      stad(620, 930, 895, 982),
      stad(1225, 1485, 895, 982),
      stad(1595, 1985, 895, 982),
      stad(2100, 2478, 895, 982),
    ];
    for (const sg of [1, -1]) {
      add(grpLowerHG, ha.side(hglMain, sg * 15.8, sg * HL, 0.25, hglHoles, 32), pbr.anodized, 'hgl_wall', { patch: cleanGrey });
      add(grpLowerHG, ha.side(sq(2491, 660, 2932, 792, 28), sg * (HL - 1), sg * (HL + 0.1), 0.15), pbr.anodized, 'hgl_panel', { patch: cleanGrey });
      add(grpLowerHG, ha.turned([2373, 725], [[55, sg * (HL - 0.8)], [55, sg * (HL + 0.25)], [48, sg * (HL + 0.4)], [1, sg * (HL + 0.4)]], 28), pbr.steel, 'hgl_screw', { patch: cleanMetal });
      // Latch between rail block & body
      add(grpLowerHG, ha.side([[1003, 530], [1147, 530], [1147, 880], [1003, 880]], sg * 17.5, sg * 20.2, 0.25), pbr.steel, 'hgl_latch_seat', { patch: cleanMetal });
      add(grpLowerHG, ha.side(sq(1095, 535, 1141, 700, 14), sg * 19, sg * 23.6, 0.4), pbr.steel, 'hgl_latch', { patch: cleanMetal });
      // Side rail
      const sb = [[8.0, 20.4], [8.0, 21.5], [7.6, 22.0]];
      const sl = [[8.3, 21.9], [8.9, 22.5], [8.9, 23.1], [7.0, 24.9]];
      addHandguardRail(grpLowerHG, 'hgl_siderail', [[112, 250], ...Array.from({ length: 4 }, (_, i) => [309 + 132.5 * i, 384 + 132.5 * i]), [840, 985]], sb, sl, 110, 990, sg, cleanDark);
    }
    // Lower keel belly connecting both walls
    add(grpLowerHG, ha.side([[105, 985], [2980, 985], [2980, 1025], [105, 1025]], -16.5, 16.5, 0.3), pbr.anodized, 'hgl_floor', { patch: cleanDark });
    add(grpLowerHG, ha.side([[2602, 1015], [2975, 1015], [2975, 1060], [2602, 1060]], -10.5, 10.5, 0.5), pbr.anodized, 'hgl_keel', { patch: cleanDark });
    // Bottom Picatinny rail (17 lugs!)
    addHandguardRail(grpLowerHG, 'hgl_rail', Array.from({ length: 17 }, (_, i) => [312 + 132.5 * i, 385 + 132.5 * i]), [[7.9, 1022], [7.9, 1062], [8.8, 1070], [8.8, 1092]], [[8.6, 1086], [9.4, 1096], [9.4, 1106], [7.4, 1135]], 105, 2590, 0, cleanDark);
    // Rear receiver cap
    for (const sg of [1, -1]) {
      add(grpLowerHG, ha.side([[2982, 510], [3184, 510], [3184, 1058], [2982, 1058]], sg * 15, sg * HL, 0.25, [sq(HB(1462), 603, HB(1537), 855, 36)]), pbr.anodized, 'hgl_cap', { patch: cleanGrey });
    }
    add(grpLowerHG, ha.side([[2982, 1015], [3184, 1015], [3184, 1058], [2982, 1058]], -19, 19, 0.3), pbr.anodized, 'hgl_cap_bot', { patch: cleanDark });
  }

  // Angled Foregrip (with real triangular through-hole cutout!)
  const grpForegrip = makeGroup('Foregrip', [12, -108, 0]);
  {
    const gl = roundPoly([
      [114, 44, 0], [1575, 44, 20], [1608, 70, 20], [1610, 146, 18], [1566, 200, 40],
      [1505, 410, 60], [1440, 590, 60], [1390, 690, 50], [1335, 740, 18], [1281, 704, 14],
      [1272, 628, 30], [1215, 562, 25], [866, 345, 20], [775, 366, 14], [756, 342, 12],
      [750, 276, 16], [606, 180, 40], [300, 180, 40], [258, 206, 30], [226, 306, 22],
      [208, 323, 14], [150, 323, 18], [130, 290, 20], [116, 120, 10],
    ], 6);
    const hole = roundPoly([[1104, 168, 45], [1398, 168, 45], [1352, 392, 55], [1290, 372, 20], [1112, 238, 35]], 7);
    add(grpForegrip, ha.side(GP(gl), -11.5, 11.5, 1.0, [GP(hole)], 38), pbr.polymer, 'grip_body', { patch: cleanDark });
    for (const sg of [1, -1]) {
      add(grpForegrip, ha.side(GP(roundPoly([[136, 48, 4], [1568, 48, 8], [1568, 86, 6], [136, 86, 6]], 3)), sg * 10.2, sg * 13.5, 0.35), pbr.polymer, 'grip_clamp', { patch: cleanDark });
      add(grpForegrip, ha.turned([855 + 990, 120 + 990], [[64, sg * 11], [64, sg * 13.4], [60, sg * 13.8], [48, sg * 14.1], [34, sg * 14.1], [22, sg * 13.7], [1, sg * 13.4]], 28), pbr.steel, 'grip_boss', { patch: cleanMetal });
    }
    // Front & diagonal ribs
    for (let i = 0; i < 7; i++) {
      const x = 328 + 33 * i;
      add(grpForegrip, ha.side(GP([[x - 9, 157], [x + 9, 157], [x + 8, 185], [x - 8, 185]]), -12.6, 12.6, 0.25), pbr.polymer, 'grip_rib', { patch: cleanDark });
    }
    const drLen = Math.hypot(349, 217);
    const dr = [349 / drLen, 217 / drLen];
    const nr = [-dr[1], dr[0]];
    for (let i = 0; i < 11; i++) {
      const c = [888 + dr[0] * (i * 33.5), 358 + dr[1] * (i * 33.5)];
      add(grpForegrip, ha.side(GP([[-9, -66], [9, -66], [8, 5], [-8, 5]].map(([u, v]) => [c[0] + dr[0] * u + nr[0] * v, c[1] + dr[1] * u + nr[1] * v])), -12.65, 12.65, 0.3), pbr.polymer, 'grip_rib', { patch: cleanDark });
    }
  }

  // Tactical Flashlight + offset mount + pressure cable
  const grpLight = makeGroup('Flashlight', [15, 0, -90]);
  {
    const LY = 37.5;
    const LR = 745;
    const lt = (prof, n = 48, closed = false) =>
      loftBL(
        prof.map(([x, r]) =>
          linspace(0, Math.PI * 2, n, false).map((t) => [
            ha.x(x), LY * MM + ha.l(r) * Math.cos(t), ha.z(LR) + ha.l(r) * Math.sin(t),
          ])
        ),
        closed,
        34
      );
    const flProf = [
      [-322, 134], [-334, 140], [-344, 152], [-349, 160], [-348, 168], [-340, 172],
      [-146, 177], [-143, 173], [-139, 173], [-136, 181], [-130, 184], [-30, 184],
      [-25, 181], [-23, 176], [-19, 176], [-16, 180], [76, 178], [86, 172], [88, 166],
      [98, 166], [101, 173], [106, 177], [154, 177], [160, 173], [164, 160], [170, 149],
      [200, 147], [455, 142], [780, 144], [822, 144], [826, 138], [831, 138], [833, 143],
      [922, 143], [925, 138], [931, 138], [935, 150], [943, 156], [984, 156], [992, 150],
      [1002, 141], [1022, 140], [1029, 134], [1030, 78], [1036, 74], [1088, 74], [1096, 70],
      [1097, 56], [1140, 54], [1176, 56], [1178, 66], [1186, 69], [1232, 69], [1236, 66],
      [1240, 69], [1258, 69], [1264, 64], [1330, 50], [1398, 34], [1404, 28], [1404, 2],
      [-210, 2], [-210, 40], [-222, 48], [-250, 82], [-285, 112], [-316, 128],
    ];
    add(grpLight, lt(flProf, 48, true), pbr.anodized, 'fl_body', { patch: cleanDark });
    // Flashlight glass lens dome
    const emMat = new THREE.MeshPhysicalMaterial({ color: 0xeaf0ff, roughness: 0.08, metalness: 0.1, clearcoat: 1 });
    const emGeo = lt([[-208, 2], [-208, 43], [-222, 43], [-226, 27], [-250, 4]], 24);
    const em = new THREE.Mesh(emGeo, emMat);
    em.name = 'fl_emitter';
    grpLight.add(em);

    for (const [p, q] of [[325, 447], [632, 757]]) {
      add(grpLight, lt([[p, 141], [p, 151], [p + 5, 155], [q - 5, 155], [q, 151], [q, 141]], 44, true), pbr.anodized, 'fl_clamp', { patch: cleanDark });
      for (const [r0, r1] of [[522, 600], [890, 972]]) {
        add(grpLight, ha.side(sq(p + 9, r0, q - 6, r1, 10), 24.5, 38.5, 0.4), pbr.anodized, 'fl_ear', { patch: cleanDark });
      }
    }
    add(grpLight, ha.side([[332, 595], [755, 595], [755, 900], [332, 900]], 25.05, 30.5, 0.35), pbr.anodized, 'fl_mount', { patch: cleanDark });
    // Curved pressure switch cable
    const kp = [
      [1392, 745, 37.5], [1450, 752, 37.2], [1540, 795, 34.5], [1640, 862, 29.5],
      [1740, 915, 23.6], [1830, 966, 18.4], [1905, 1022, 14.0], [1960, 1052, 12.4], [1995, 1078, 10.2],
    ];
    const cablePts = kp.map(([cx, cr, cy]) => new THREE.Vector3(ha.x(cx), ha.z(cr), -cy * MM));
    const cableCurve = new THREE.CatmullRomCurve3(cablePts);
    add(grpLight, new THREE.TubeGeometry(cableCurve, 44, ha.l(21), 10, false), pbr.polymer, 'fl_cable', { patch: cleanDark });
  }

  // =========================================================================
  // 4. RECEIVER, DUST COVER, 18-TOOTH PICATINNY RAIL, OPTICS MOUNT & REAR SIGHT
  // =========================================================================
  const rf = (x, y) => [930 + x / 6, 200 + y / 6];
  const rr = (x, y) => [1270 + x / 6, 200 + y / 6];
  const HW = 19.6;
  const rc = crop(930, 200, 6);
  const rcR = crop(1270, 200, 6);

  const grpReceiver = makeGroup('Receiver', [0, 0, 0]);
  {
    // Stamped receiver side walls + bottom lip
    const rcvSide = [[640, 702], [1440, 702], [1440, 724], [3928, 724], [3928, 1256], [640, 1145]];
    const dimpleHole = stad(1637, 1797, 935, 1119);
    for (const sg of [1, -1]) {
      add(grpReceiver, rc.side(rcvSide, sg * (HW - 1.5), sg * HW, 0.25, [dimpleHole], 34), pbr.steel, 'receiver_wall', { patch: cleanMetal });
      // Stamped oval dimple dish
      add(grpReceiver, rc.side(stad(1637, 1797, 935, 1119), sg * 17.0, sg * 18.8, 0.2), pbr.barrel, 'receiver_dimple', { patch: cleanMetal });
      // Rivets & pins
      for (const [[cx, cy], q] of [[[767, 797], 47], [[1000, 797], 47], [[1410, 1030], 46]]) {
        add(grpReceiver, rc.turned([cx, cy], [[q, sg * (HW - 0.5)], [q, sg * (HW + 0.3)], [q * 0.68, sg * (HW + 1.8)], [1, sg * (HW + 2.1)]], 20), pbr.steel, 'rivet', { patch: cleanMetal });
      }
      for (const [cx, cy] of [[1637, 868], [1810, 868]]) {
        add(grpReceiver, rc.turned([cx, cy], [[30, sg * 19.2], [30, sg * 19.95], [1, sg * 19.95]], 20), pbr.barrel, 'pin_small', { patch: cleanMetal });
      }
      add(grpReceiver, rcR.turned([1838, 782], [[38, sg * HW], [1, sg * (HW + 1.8)]], 18), pbr.steel, 'rivet', { patch: cleanMetal });
      add(grpReceiver, rcR.turned([1748, 1140], [[46, sg * HW], [1, sg * (HW + 2.0)]], 18), pbr.steel, 'rivet', { patch: cleanMetal });
      add(grpReceiver, rcR.turned([1757, 962], [[62, sg * 19], [62, sg * 20.8], [58, sg * 21.3], [40, sg * 21.3], [1, sg * 20.9]], 24), pbr.barrel, 'bushing', { patch: cleanMetal });
      add(grpReceiver, rc.side([[640, 528], [868, 468], [862, 590], ...arc([790, 600], 72, 0, 85, 8), [640, 684]], sg * 14, sg * 20.4, 0.4), pbr.steel, 'trunnion_ear', { patch: cleanMetal });
      add(grpReceiver, rc.turned([763, 603], [[40, sg * 20], [40, sg * 20.9], [36, sg * 21.2], [1, sg * 21.2]], 20), pbr.barrel, 'ear_pin', { patch: cleanMetal });
    }
    // Receiver bottom & front/rear trunnion blocks
    add(grpReceiver, rc.side([[640, 1130], [3928, 1240], [3928, 1258], [640, 1148]], -(HW - 0.5), HW - 0.5, 0.3), pbr.steel, 'receiver_bottom', { patch: cleanMetal });
    add(grpReceiver, rc.side([[652, 600], [1010, 600], [1010, 1120], [652, 1105]], -18.2, 18.2, 0.4), pbr.barrel, 'front_trunnion', { patch: cleanMetal });
    add(grpReceiver, rcR.side([[1560, 700], [1905, 700], [1886, 1235], [1545, 1225]], -18.2, 18.2, 0.4), pbr.barrel, 'rear_trunnion', { patch: cleanMetal });

    // Folding stock hinge knuckles
    for (const [y0, y1, q] of [[735, 775, 66], [775, 800, 62], [800, 826, 68], [828, 1160, 60], [1162, 1200, 68], [1200, 1262, 66]]) {
      const hr = [[y0, -5], [y0 + 6, 0], [y1 - 6, 0], [y1, -5]].map(([y, g]) => {
        const cx = X(rr(1978 - (22 * (y - 735)) / 530, 0)[0]);
        return linspace(0, Math.PI * 2, 24, false).map((t) => [
          cx + ((q + g) / 6) * S * Math.cos(t),
          14.5 * MM + ((q + g) / 6) * S * Math.sin(t),
          Z(200 + y / 6),
        ]);
      });
      add(grpReceiver, loftBL(hr, false, 34), pbr.steel, 'hinge', { patch: cleanMetal });
    }

    // Left-side AK dovetail optic mount plate + jaws + rivets
    const ear1 = arc([-40, 1025], 72, 85, 225, 10);
    const ear2 = arc([1355, 950], 90, -70, 75, 12);
    add(grpReceiver, rcR.side([...ear1, [55, 835], [1305, 835], ...ear2, [1305, 1045], [880, 1045], [850, 1080], [805, 1160], [490, 1160], [485, 1090], [462, 1015], [430, 975], [390, 960], [330, 968], [235, 1000], [0, 1078]], 19.3, 21.9, 0.4), pbr.steel, 'mount_plate', { patch: cleanMetal });
    add(grpReceiver, rcR.side([[62, 840], [1300, 840], [1300, 893], [30, 893], [30, 872]], 21, 22.8, 0.3), pbr.steel, 'mount_strip', { patch: cleanMetal });
    add(grpReceiver, rcR.side([[40, 897], [583, 897], [583, 1085], [492, 1085], [470, 1025], ...arc([390, 1035], 78, -20, -100, 8), [330, 966], [235, 993], [40, 993]], 21, 25.6, 0.4), pbr.barrel, 'mount_jaw1', { patch: cleanMetal });
    add(grpReceiver, rcR.side([[722, 897], [1300, 897], [1300, 1043], [1257, 1043], [1243, 1000], [1215, 977], [905, 977], [872, 1000], [828, 1085], [722, 1085]], 21, 25.6, 0.4), pbr.barrel, 'mount_jaw2', { patch: cleanMetal });
    add(grpReceiver, rcR.turned([657, 985], [[42, 22.5], [42, 23.5], [37, 23.7], [2, 23.7]], 20), pbr.barrel, 'mount_screw', { patch: cleanMetal });
    add(grpReceiver, rcR.turned([-40, 1025], [[40, 21.5], [1, 23.4]], 18), pbr.steel, 'mount_rivet', { patch: cleanMetal });
    add(grpReceiver, rcR.turned([1375, 960], [[38, 21.5], [1, 23.4]], 18), pbr.steel, 'mount_rivet', { patch: cleanMetal });

    // Rear sight block + cheeks + leaf + slider + U-notch
    add(grpReceiver, rc.side([[48, 596], [48, 215], [62, 182], [95, 162], [135, 155], [172, 168], [205, 195], [300, 262], [625, 262], [700, 288], [890, 308], [890, 484], [645, 530], [622, 548], [610, 596]], -15.5, 15.5, 0.7), pbr.steel, 'sight_block', { patch: cleanMetal });
    for (const sg of [1, -1]) {
      add(grpReceiver, rc.side([[172, 168], [235, 140], [285, 100], [305, 95], [325, 100], [372, 126], [455, 124], [500, 180], [700, 215], [918, 226], [918, 300], [890, 308], [700, 288], [625, 262], [300, 262]], sg * 4.6, sg * 8.9, 0.4), pbr.steel, 'sight_cheek', { patch: cleanMetal });
    }
    add(grpReceiver, rc.side([[330, 128], [965, 132], [965, 172], [580, 172], [330, 200]], -4.8, 4.8, 0.35), pbr.barrel, 'sight_leaf', { patch: cleanMetal });
    add(grpReceiver, rc.turned([835, 152], [[54, -12], [56, -9], [52, -8.4], [52, 8.4], [56, 9], [54, 12]], 20), pbr.steel, 'sight_slider', { patch: cleanMetal });
    for (const sg of [1, -1]) {
      add(grpReceiver, rc.side([[962, 140], [978, 78], [1006, 74], [1006, 180], [962, 178]], sg * 2.2, sg * 8.0, 0.3), pbr.barrel, 'sight_notch_ear', { patch: cleanMetal });
    }

    // Right side (-Y in Blender -> +Z in Three.js): selector lever & charging handle!
    add(grpReceiver, rc.side([[1560, 640], [3500, 640], [3640, 690], [3700, 800], [3640, 900], [3540, 900], [3400, 760], [1560, 720]], -22.0, -20.3, 0.35), pbr.steel, 'selector', { patch: cleanMetal });
    add(grpReceiver, rc.side([[1600, 640], [1760, 640], [1760, 700], [1600, 700]], -25.5, -21.5, 0.35), pbr.steel, 'selector_tab', { patch: cleanMetal });
  }

  // Ribbed Dust Cover + 18-Tooth Picatinny Rail (separate explode group!)
  const grpDustCover = makeGroup('DustCover', [0, 72, 0]);
  {
    const prof = [[0, 262], [2.6, 263], [5, 267], [7.2, 275], [9.1, 288], [10.6, 305], [11.8, 325], [12.7, 350], [13.3, 378], [13.7, 405], [14.1, 430], [14.8, 452], [15.9, 470], [17.3, 484], [18.5, 498], [19.4, 514], [19.9, 532], [20.1, 552]];
    const dm = spline2D(prof, 28);
    const slope = [[1560, 190], [1652, 262], [1706, 300], [1765, 366], [1860, 470], [1990, 622], [2003, 662], [2006, 760]].map(([x, y]) => rr(x, y));
    const sx = slope.map((p) => p[0]);
    const sz = slope.map((p) => -(p[1] - V0) * S);
    const beads = [rf(1292, 0)[0], rr(138, 0)[0], rr(1036, 0)[0]];
    const uf = rf(905, 0)[0];
    const ur = rr(1999, 0)[0];
    const us = Array.from(new Set([...linspace(uf, ur, 48), ...beads.flatMap((b) => [-5, -2, 0, 2, 5].map((d) => b + d))])).filter((u) => u >= uf && u <= ur).sort((a, b) => a - b);

    const dcRings = us.map((u) => {
      const zs = lerp1(u, sx, sz);
      const half = dm.map(([y, yy]) => {
        const e = beads.reduce((acc, b) => acc + 0.95 * Math.sqrt(Math.max(0, 1 - Math.pow((u - b) / 5.4, 2) - Math.pow(Math.max(0, yy - 393) / 32, 2))), 0);
        const zRaw = Z(200 + yy / 6);
        const z = u > 1530 ? Math.min(zRaw, zs) : zRaw;
        return [X(u), (y + e * 0.6) * MM, Math.max(z, Z(200 + 720 / 6))];
      });
      return [...half.slice().reverse(), ...half.slice(1).map(([x, y, z]) => [x, -y, z])];
    });
    add(grpDustCover, loftBL(dcRings, false, 32), pbr.steel, 'cover', { patch: cleanMetal });
    add(grpDustCover, rcR.side([[1700, 530], [1895, 530], [1985, 640], [1990, 718], [1700, 718]], -18.2, 18.2, 0.3), pbr.steel, 'cover_rear_wall', { patch: cleanMetal });
    add(grpDustCover, rcR.side([[1868, 470], [1935, 440], [2003, 550], [1955, 582]], -5.2, 5.2, 0.4), pbr.barrel, 'cover_latch', { patch: cleanMetal });

    // Raised side panel & long stiffening bead (visible left side)
    add(grpDustCover, rc.side([...arc([1430, 600], 58, -90, 0, 6), ...arc([1560, 600], 66, 180, 90, 6), [3930, 666], [3930, 548], [1430, 545]], 19.2, 20.8, 0.3), pbr.steel, 'cover_panel', { patch: cleanMetal });
    add(grpDustCover, rc.side(sq(1615, 573, 3782, 628, 14), 20.3, 21.8, 0.4), pbr.steel, 'cover_bead', { patch: cleanMetal });

    // Top Picatinny rail base + 16 measured teeth!
    const uu = (x) => 930 + x / 6;
    const baseSec = [[7.9, 272], [7.9, 232], [8.8, 222], [8.8, 200]];
    const lugSec = [[8.6, 206], [9.4, 196], [9.4, 186], [7.4, 157]];
    const rSeg = (u0, u1, sec, name) => {
      const mk = (u) => [...sec, ...sec.slice().reverse().map(([y, q]) => [-y, q])].map(([y, q]) => [X(u), y * MM, Z(200 + q / 6)]);
      add(grpDustCover, loftBL([mk(u0), mk(u1)], false, 30), pbr.steel, name, { patch: cleanMetal });
    };
    rSeg(uu(1085), 1543, baseSec, 'rail_base');
    rSeg(uu(1110), uu(1275), lugSec, 'rail_lug_front');
    for (let i = 0; i < 16; i++) {
      const u = 1155 + 21.98 * i;
      rSeg(u, u + 10.5, lugSec, 'rail_lug');
    }
    rSeg(rr(1428, 0)[0], rr(1640, 0)[0], lugSec, 'rail_lug_rear');
  }

  // Right-side Bolt Carrier & Charging Handle (separate explode group!)
  const grpBolt = makeGroup('BoltCarrier', [-35, 38, 65]);
  {
    const ca = spline2D([[0, 300], [6, 306], [10, 325], [12, 360], [13, 420], [14, 480], [17.6, 520], [17.6, 690]], 16);
    const half = ca.map(([y, q]) => [y * MM, Z(200 + q / 6)]);
    const sec = [...half, ...half.slice(0, -1).reverse().map(([y, z]) => [-y, z])];
    add(grpBolt, loftBL([sec.map(([y, z]) => [X(1105), y, z]), sec.map(([y, z]) => [X(1430), y, z])], false, 34), pbr.chrome, 'carrier', { patch: cleanMetal });

    const uh = 2234 - (640 + 2137 / 4);
    const chRings = linspace(0, 1, 14).map((t) => {
      const q = (2.6 + 1.5 * Math.pow(Math.abs(2 * t - 1), 2) + 0.5 * t) * MM;
      return linspace(0, Math.PI * 2, 18, false).map((a) => [
        X(uh) - (0.5 - 4.5 * t + 9 * t * t) * MM + q * Math.cos(a),
        -(17 + 25 * t) * MM,
        Z(200 + 560 / 6) + q * 1.25 * Math.sin(a),
      ]);
    });
    add(grpBolt, loftBL(chRings, false, 36), pbr.chrome, 'charging_handle', { patch: cleanMetal });
  }

  // =========================================================================
  // 5. MICRO RED DOT OPTIC + AMBER/TEAL GLASS LENSES
  // =========================================================================
  const grpOptic = makeGroup('RedDotOptic', [0, 128, 0]);
  {
    const rd = crop(1210, 60, 6);
    const rAX = 749;
    const rk = (S / 6) * 1000;
    const rdSec = (x, ins = 0) => {
      const T = (rAX - lerp1(x, [383, 400, 800, 1035, 1077], [549, 545, 512, 510, 560])) * rk - ins * 0.8;
      const W = 13.6 - ins;
      const ff = lerp1(x, [383, 800], [4.2, 3.0]);
      const bt = lerp1(x, [383, 410, 1045, 1077], [886, 912, 912, 880]) - ins * 4;
      const s0 = 0.12;
      let h = [[ff * 0.5, T], [ff, T]];
      for (const q of linspace(Math.asin(s0) + 0.06, Math.PI / 2, 16)) {
        h.push([ff + ((W - ff) * (Math.sin(q) - s0)) / (1 - s0), (T * Math.cos(q)) / Math.cos(Math.asin(s0))]);
      }
      h = h.map(([y, z]) => [y, rAX - z / rk]);
      for (const [y, r] of [[W - 0.05, 775], [W - 0.5, 815], [W - 1.3, 850], [W - 2.2, 878], [W - 2.7, 902], [W - 3.3, 912]]) {
        h.push([y, r < 830 ? r : 830 + ((r - 830) * (bt - 830)) / 82]);
      }
      return [...h, ...h.slice().reverse().map(([y, r]) => [-y, r])].map(([y, r]) => [rd.x(x), y * MM, rd.z(r)]);
    };
    add(grpOptic, loftBL([383, 395, 450, 600, 800, 1000, 1052, 1078].map((x) => rdSec(x)), false, 34), pbr.anodized, 'rd_body', { patch: cleanDark });
    add(grpOptic, rd.lathe(rAX, [[262, 181], [264, 185], [268, 187], [300, 187], [302, 184], [307, 184], [309, 187], [374, 187], [378, 185], [402, 185], [402, 133], [292, 133], [288, 139], [274, 139], [266, 152], [263, 156], [262, 160]], 48, true), pbr.anodized, 'rd_ring_front', { patch: cleanDark });
    add(grpOptic, rd.lathe(rAX, [[1060, 182], [1084, 182], [1087, 185], [1104, 185], [1106, 183], [1110, 183], [1112, 185], [1134, 185], [1139, 182], [1141, 178], [1141, 158], [1138, 154], [1126, 141], [1114, 141], [1110, 133], [1060, 133]], 48, true), pbr.anodized, 'rd_ring_rear', { patch: cleanDark });

    // Knurled turret & side windage knob
    const knurl = (c, prof, n, teeth, axis) =>
      loftBL(
        prof.map(([q, dp, h]) =>
          linspace(0, Math.PI * 2, n, false).map((t) => {
            const w = q - dp * Math.pow(0.5 - 0.5 * Math.cos(teeth * t), 0.6);
            return axis === 'z'
              ? [rd.x(c[0]) + w * MM * Math.cos(t), w * MM * Math.sin(t), rd.z(h)]
              : [rd.x(c[0]) + w * MM * Math.cos(t), h * MM, rd.z(c[1]) + w * MM * Math.sin(t)];
          })
        ),
        false,
        36
      );
    add(grpOptic, knurl([917, 0], [[5.7, 0, 556], [5.9, 0, 512], [6.2, 0.34, 504], [6.2, 0.34, 456], [5.7, 0.2, 444], [5.2, 0, 441], [3.3, 0, 444.5], [0.3, 0, 444.5]], 72, 36, 'z'), pbr.anodized, 'rd_turret', { patch: cleanDark });
    add(grpOptic, knurl([590, 759], [[8.5, 0, -8], [8.5, 0, -13.4], [9.35, 0.3, -16.9], [9.35, 0.3, -19.4], [8.6, 0, -20.2], [0.3, 0, -20.0]], 72, 36, 'y'), pbr.anodized, 'rd_knob', { patch: cleanDark });

    // Rail clamp mount + side doors + bolts
    add(grpOptic, rd.side([[378, 908], [1074, 908], [1062, 958], [1012, 1018], [992, 1068], [468, 1068], [440, 1030], [400, 1010]], -11.3, 11.3, 0.5), pbr.anodized, 'rd_mount', { patch: cleanDark });
    for (const sg of [1, -1]) {
      const door = roundPoly([[582, 950, 22], [882, 950, 22], [836, 1060, 12], [626, 1060, 12]], 6);
      add(grpOptic, rd.side(door, sg * 11.0, sg * 14.3, 0.25), pbr.anodized, 'rd_door', { patch: cleanDark });
      add(grpOptic, rd.turned([733, 997], [[36, sg * 12.5], [36, sg * 14.25], [30, sg * 14.45], [24, sg * 14.95], [1, sg * 15.42]], 24), pbr.steel, 'rd_bolt', { patch: cleanMetal });
    }

    // Separate coated glass lenses (amber front, teal rear!)
    const lfGeo = rd.lathe(rAX, [...linspace(0.01, Math.PI / 2, 12).map((t) => [300 - 9 * Math.cos(t), 135 * Math.sin(t)]), [309, 135], [309, 0.5]], 36, false, 60);
    const lfMesh = new THREE.Mesh(lfGeo, pbr.lensFront);
    lfMesh.name = 'AK105_reddot_lens_front';
    grpOptic.add(lfMesh);
    allMeshes.push({ mesh: lfMesh, pbrMat: pbr.lensFront, isGlass: true });

    const lrGeo = rd.lathe(rAX, [[1098, 0.5], [1098, 135], ...linspace(0, Math.PI / 2 - 0.01, 12).map((t) => [1106 + 6 * Math.sin(t), 135 * Math.cos(t)])], 36, false, 60);
    const lrMesh = new THREE.Mesh(lrGeo, pbr.lensRear);
    lrMesh.name = 'AK105_reddot_lens_rear';
    grpOptic.add(lrMesh);
    allMeshes.push({ mesh: lrMesh, pbrMat: pbr.lensRear, isGlass: true });
  }

  // =========================================================================
  // 6. CURVED 5.45 MAGAZINE (exact fitted curves + 11 lens ribs + floorplate!)
  // =========================================================================
  const grpMag = makeGroup('Magazine', [32, -108, 0]);
  {
    const MS = 0.824 / 1962 / ((2688 / 2576) * 2.9);
    const mw = (cx, cy) => [-(cx - 430) * MS, -(cy - 38) * MS];
    const F = fitCurve([[372, 38], [362, 110], [345, 200], [318, 300], [285, 420], [250, 550], [222, 640], [180, 735], [130, 840], [72, 940]]);
    const M = fitCurve([[478, 38], [470, 110], [455, 220], [432, 330], [400, 450], [365, 570], [325, 670], [280, 770], [235, 870], [175, 985]]);
    const B = fitCurve([[775, 38], [770, 130], [755, 240], [735, 340], [705, 470], [668, 600], [620, 730], [570, 860], [520, 970], [470, 1080], [440, 1155]]);

    const P0 = [50, 948];
    const P1 = [458, 1176];
    const pnRaw = [-(P1[1] - P0[1]), P1[0] - P0[0]];
    const pnLen = Math.hypot(pnRaw[0], pnRaw[1]);
    const pn = [pnRaw[0] / pnLen, pnRaw[1] / pnLen];

    const toPlate = (c) => {
      const e = c(1.0);
      const e0 = c(0.96);
      const gx = e[0] - e0[0], gy = e[1] - e0[1];
      const gl = Math.hypot(gx, gy) || 1;
      const dx = gx / gl, dy = gy / gl;
      const dist = ((P0[0] - e[0]) * pn[0] + (P0[1] - e[1]) * pn[1] + 4) / (dx * pn[0] + dy * pn[1]);
      return [e[0] + dx * dist, e[1] + dy * dist];
    };

    const magRing = (ff, mmPt, bb, g = 0) => {
      const f2 = mw(ff[0], ff[1]);
      const m2 = mw(mmPt[0], mmPt[1]);
      const b2 = mw(bb[0], bb[1]);
      const L = Math.hypot(b2[0] - f2[0], b2[1] - f2[1]) || 1;
      const d = [(b2[0] - f2[0]) / L, (b2[1] - f2[1]) / L];
      const s = (m2[0] - f2[0]) * d[0] + (m2[1] - f2[1]) * d[1];
      let prof = [[0.0, 5.4], [0.15, 5.9], [0.5, 6.3], [1.6, 7.6], [2.4, 8.6], [2.9, 9.3]].map(([x, y]) => [x * MM, y * MM]);
      const a0 = 3.4 * MM, a1 = s - 0.9 * MM;
      for (let k = 0; k <= 8; k++) {
        const q = k / 8;
        prof.push([a0 + (a1 - a0) * q, (9.5 + 1.3 * Math.sin(Math.PI * q)) * MM]);
      }
      prof.push([s - 0.45 * MM, 10.3 * MM], [s - 0.15 * MM, 11.9 * MM], [s + 0.15 * MM, 12.5 * MM], [s + 0.8 * MM, 12.85 * MM + g]);
      prof.push([s + (L - s) * 0.35, 12.85 * MM + g], [s + (L - s) * 0.7, 12.85 * MM + g]);
      for (let k = 0; k <= 5; k++) {
        const q = (k / 5) * Math.PI * 0.5;
        prof.push([L - 2.4 * MM + 2.4 * MM * Math.sin(q), (10.45 + 2.4 * Math.cos(q)) * MM + g * (1 - k / 5)]);
      }
      prof.push([L + 0.1 * MM, 6.6 * MM], [L + 1.6 * MM, 6.4 * MM], [L + 2.1 * MM, 5.9 * MM], [L + 2.3 * MM, 5.2 * MM]);
      prof = [...prof, ...prof.slice().reverse().map(([x, y]) => [x, -y])];
      return prof.map(([x, y]) => [f2[0] + d[0] * x, y, f2[1] + d[1] * x]);
    };

    const rings = [magRing(toPlate(F), toPlate(M), toPlate(B))];
    for (const k of [...linspace(0.97, 0.06, 22), 0.034, 0.030, 0.0]) {
      rings.push(magRing(F(k), M(k), B(k), k > 0.031 ? 0 : 0.25 * MM));
    }
    const t0 = [F(0), M(0), B(0)];
    for (const q of [0.25, 0.6, 1.0]) {
      rings.push(magRing(...t0.map(([x, y]) => [x + 8 * q, y - 165 * q]), 0.25 * MM));
    }
    add(grpMag, loftBL(rings, false, 34), pbr.magPlum, 'mag_body', { patch: [1045, 455, 1115, 535] });

    // 11 lens-shaped side ribs along front channel
    const ribCoords = [[440, 72], [437, 160], [420, 243], [402, 327], [378, 408], [356, 489], [328, 570], [297, 652], [265, 728], [225, 805], [187, 882]];
    const sphGeo = new THREE.SphereGeometry(1, 10, 6);
    for (const [cx, cy] of ribCoords) {
      let bestT = 0, bestD = 1e9;
      for (const t of linspace(0, 1, 120)) {
        const ft = F(t), mt = M(t);
        const d = Math.hypot((ft[0] + mt[0]) * 0.5 - cx, (ft[1] + mt[1]) * 0.5 - cy);
        if (d < bestD) { bestD = d; bestT = t; }
      }
      const fw = mw(...F(bestT));
      const bw = mw(...B(bestT));
      const ang = Math.atan2(bw[1] - fw[1], bw[0] - fw[0]);
      const cw = mw(cx, cy);
      for (const sg of [1, -1]) {
        const g = sphGeo.clone();
        g.scale(3.5 * MM, 0.75 * MM, 1.6 * MM);
        g.rotateZ(ang);
        g.translate(cw[0], cw[1], -sg * 10.5 * MM);
        add(grpMag, g, pbr.magPlum, 'mag_rib', { patch: [1045, 455, 1115, 535] });
      }
    }

    // Octagonal floorplate
    const p0 = mw(50, 948);
    const p1 = mw(458, 1176);
    const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const d = [(p1[0] - p0[0]) / L, (p1[1] - p0[1]) / L];
    const n = d[1] < 0 ? [d[1], -d[0]] : [-d[1], d[0]];
    const makePlate = (dep, hw, ch, h0, h1) => {
      const oc = [[dep, -hw + ch], [dep, hw - ch], [dep + ch, hw], [L - dep - ch, hw], [L - dep, hw - ch], [L - dep, -hw + ch], [L - dep - ch, -hw], [dep + ch, -hw]];
      return loftBL([h0, h1].map((h) => oc.map(([a, y]) => [p0[0] + d[0] * a + n[0] * h, y, p0[1] + d[1] * a + n[1] * h])), false, 32);
    };
    add(grpMag, makePlate(0, 15 * MM, 7 * MM, -1.2 * MM, 1.6 * MM), pbr.magPlum, 'mag_plate', { patch: cleanDark });
    add(grpMag, makePlate(1.2 * MM, 13.8 * MM, 6.4 * MM, 1.5 * MM, 2.5 * MM), pbr.barrel, 'mag_plate_low', { patch: cleanDark });
  }

  // =========================================================================
  // 7. MAGPUL MOE PISTOL GRIP, TRIGGER & TRIGGER GUARD / MAG CATCH
  // =========================================================================
  const pg = crop(1430, 390, 6);
  const tg = crop(1275, 385, 9);
  const floorRow = (u) => 390.83 + ((409.33 - 390.83) * (u - 1036.67)) / (1584.67 - 1036.67);
  const ty = (x) => (floorRow(tg.ou + x / 9) - tg.ov) * 9 + 1;
  const gy = (x) => (floorRow(pg.ou + x / 6) - pg.ov) * 6 + 1;

  const grpGrip = makeGroup('PistolGrip', [-20, -68, 0]);
  {
    const PA = [
      [105, gy(105), 918, gy(918)], [105, 200, 914, 190], [106, 300, 832, 262],
      [105, 400, 798, 345], [97, 460, 796, 400], [68, 522, 812, 465],
      [80, 540, 822, 490], [150, 547, 840, 528], [205, 570, 856, 560],
      [245, 610, 878, 600], [270, 660, 905, 655], [295, 740, 945, 735],
      [340, 850, 995, 840], [400, 1000, 1060, 975], [460, 1150, 1122, 1100],
      [510, 1272, 1160, 1180], [537, 1350, 1188, 1245], [541, 1400, 1199, 1280],
      [526, 1450, 1200, 1305], [512, 1500, 1191, 1328], [524, 1536, 1170, 1343],
      [556, 1559, 1135, 1356], [592, 1560, 1095, 1370],
    ];
    const ths = linspace(0, Math.PI * 2, 40, false);
    const gripRings = PA.map(([fx, fy, rx, ry], idx) => {
      const cx = (fx + rx) * 0.5, cy = (fy + ry) * 0.5;
      const hx = (rx - fx) * 0.5, hy = (ry - fy) * 0.5;
      const hw = idx === PA.length - 1 ? 12.0 : (cy < 420 ? 16.2 : 15.5);
      return ths.map((t) => {
        const C = Math.cos(t), Sn = Math.sin(t);
        const ca = Math.sign(C) * Math.pow(Math.abs(C), 0.78);
        const sa = Math.sign(Sn) * Math.pow(Math.abs(Sn), 0.46);
        return [pg.x(cx + hx * ca), hw * sa * MM, pg.z(cy + hy * ca)];
      });
    });
    add(grpGrip, loftBL(gripRings, false, 42), pbr.polymer, 'grip_body', { patch: [1462, 500, 1480, 506] });
    for (const sg of [1, -1]) {
      add(grpGrip, pg.side(roundPoly([[728, 1432, 12], [752, 1414, 10], [918, 1358, 12], [938, 1370, 8], [968, 1415, 6], [748, 1499, 8]], 4), sg * 11, sg * 15.35, 0.35), pbr.polymer, 'grip_latch', { patch: cleanDark });
    }
  }

  // Trigger, guard strap & mag catch (attached to receiver group)
  {
    const trigPairs = [
      [1072, ty(1072), 1526, ty(1526)], [1098, 188, 1526, 200], [1125, 212, 1510, 230],
      [1152, 240, 1474, 256], [1180, 278, 1386, 271], [1201, 312, 1353, 300],
      [1224, 400, 1339, 388], [1216, 484, 1307, 495], [1184, 562, 1260, 588],
      [1119, 640, 1183, 675], [1060, 672, 1106, 714], [1017, 689, 1038, 722],
    ];
    const trigRings = trigPairs.map(([x0, y0, x1, y1], i) => {
      const e = i === trigPairs.length - 1 ? 0.5 : 1.0;
      return linspace(0, Math.PI * 2, 24, false).map((a) => [
        tg.x((x0 + x1) * 0.5 + ((x1 - x0) * 0.5) * Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.55)),
        3.9 * e * MM * Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.42),
        tg.z((y0 + y1) * 0.5 + ((y1 - y0) * 0.5) * Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.55)),
      ]);
    });
    add(grpReceiver, loftBL(trigRings, false, 34), pbr.barrel, 'trigger', { patch: cleanMetal });

    // Guard strap
    const cl = roundPoly([[526, 330, 0], [522, 694, 60], [546, 784, 70], [636, 847, 60], [960, 873, 60], [1290, 896, 110], [1434, 857, 90], [1519, 750, 110], [1540, 600, 90], [1542, 420, 60], [1542, ty(1542), 0]], 8);
    const guardRings = cl.map((pt, i) => {
      const prev = cl[Math.max(0, i - 1)];
      const next = cl[Math.min(cl.length - 1, i + 1)];
      let tx = next[0] - prev[0], tz = next[1] - prev[1];
      const tl = Math.hypot(tx, tz) || 1;
      const nx = -tz / tl, nz = tx / tl;
      const k = lerp1(i, [0, cl.length * 0.35, cl.length * 0.7, cl.length - 1], [18, 19, 21, 11]);
      return [[-6.5, -1], [6.5, -1], [6.5, 1], [-6.5, 1]].map(([y, h]) => [
        tg.x(pt[0] + nx * h * k), y * MM, tg.z(pt[1] + nz * h * k),
      ]);
    });
    add(grpReceiver, loftBL(guardRings, false, 32), pbr.steel, 'guard_strap', { patch: cleanMetal });

    // Catch housing & paddle
    add(grpReceiver, tg.side(roundPoly([[160, ty(160), 0], [508, ty(508), 0], [508, 722, 8], [262, 690, 60], [200, 655, 40], [162, 585, 50]], 6), -8.6, 8.6, 0.45), pbr.steel, 'catch_housing', { patch: cleanMetal });
    add(grpReceiver, tg.side(roundPoly([[188, 655, 0], [222, 655, 0], [250, 780, 20], [307, 988, 8], [264, 1006, 8], [232, 860, 20]], 4), -6.4, 6.4, 0.4), pbr.barrel, 'catch_lever', { patch: cleanMetal });
    for (const sg of [1, -1]) {
      add(grpReceiver, tg.side(sq(181, 150, 497, 231, 12), sg * 7, sg * 11.6, 0.4), pbr.steel, 'catch_wing', { patch: cleanMetal });
      add(grpReceiver, tg.turned([288, 541], [[63, sg * 8], [63, sg * 8.9], [60, sg * 9.2], [50, sg * 9.2], [1, sg * 8.5]], 28), pbr.barrel, 'catch_pin', { patch: cleanMetal });
    }
  }

  // =========================================================================
  // 8. ZHUKOV FOLDING STOCK (hinge adapter, cheek tube, lever, frame + sling slot + serrated pad!)
  // =========================================================================
  const grpStock = makeGroup('Stock', [-95, 0, 0]);
  {
    const st = crop(1580, 235, 6);
    const sb = (L) => L.map(([x, y, r]) => [x + 1500, y, r]);
    const stK = (S / 6) * 1000;

    // Cheek tube loft
    const tubeSec = (x, ins = 0) => {
      const W = lerp1(x, [690, 835], [13.6, 16.05]) - ins;
      const tf = lerp1(x, [690, 835], [10.4, 5.6]) - ins * 0.5;
      const re = lerp1(x, [690, 835], [522, 612]);
      const t0 = 461 + (ins / stK) * 0.8;
      const yb = 1080 + (x - 550) * 0.0566 - (ins / stK) * 0.8;
      const rl = lerp1(x, [690, 2400], [1058, 966]);
      const ex = linspace(0, 1.16, 7).map((q) => [tf + ((W - tf) * Math.sin(q)) / Math.sin(1.16), t0 + ((re - t0) * (1 - Math.cos(q))) / (1 - Math.cos(1.16))]);
      return [...ex, [W, re + 20], [W, (re + rl) * 0.5], [W, rl - 12], [W - 0.35, rl + 4], [9.5 - ins, yb - 9], [8.3 - ins, yb]];
    };
    const rear = (r) => lerp1(r, [455, 478, 592, 990, 1004, 1152, 1175], [2574, 2588, 2590, 2417, 2395, 1998, 1985]);
    const tRings = [];
    for (const [x, ins] of [[546, 1.0], [552, 0.35], [560, 0], [640, 0], [688, 0], [760, 0], [836, 0], [1200, 0], [1600, 0], [1900, 0]]) {
      const h = tubeSec(x, ins);
      tRings.push([...h, ...h.slice().reverse().map(([y, r]) => [-y, r])].map(([y, r]) => [st.x(x), y * MM, st.z(r)]));
    }
    for (const [t, ins] of [[0.3, 0], [0.6, 0], [0.85, 0], [0.95, 0], [0.99, 1.0]]) {
      const h = tubeSec(1900, ins);
      const L = h.map(([y, r]) => {
        const x = 1900 + (rear(r) - 1900) * t;
        return [x, y, r];
      });
      tRings.push([...L, ...L.slice().reverse().map(([x, y, r]) => [x, -y, r])].map(([x, y, r]) => [st.x(x), y * MM, st.z(r)]));
    }
    add(grpStock, loftBL(tRings, false, 36), pbr.polymer, 'st_tube', { patch: [1722, 384, 1796, 396] });

    // Side recessed slot accents on cheek tube
    for (const sg of [1, -1]) {
      add(grpStock, st.side(stad(955, 2255, 742, 814), sg * 14.0, sg * 16.05, 0.15), pbr.barrel, 'st_slot_insert', { patch: [1722, 384, 1796, 396] });
    }

    // Hinge adapter + release button + hinge plates & sleeves
    const adRing = (x, ins) => {
      const yb = 1048 + (x - 183) * 0.085 - (ins / stK) * 0.8;
      const L = [[9.5 - ins * 0.4, 466 + ins / stK], [21.2 - ins, 520], [21.2 - ins, 1030], [19.2 - ins, yb - 6], [17.5 - ins, yb]];
      return [...L, ...L.slice().reverse().map(([y, r]) => [-y * 0.915, r])].map(([y, r]) => [st.x(x), y * MM, st.z(r)]);
    };
    add(grpStock, loftBL([[185, 0.9], [200, 0], [516, 0], [531, 0.9]].map(([x, i]) => adRing(x, i)), false, 34), pbr.polymer, 'st_adapter', { patch: [1722, 384, 1796, 396] });
    add(grpStock, st.side([[500, 480], [575, 480], [575, 1072], [500, 1072]], -11, 11, 0.3), pbr.polymer, 'st_neck', { patch: [1722, 384, 1796, 396] });
    add(grpStock, st.side(sq(492, 686, 668, 975, 30), 12.4, 23.0, 0.8), pbr.polymer, 'st_button', { patch: [1722, 384, 1796, 396] });
    for (const [sg, W] of [[1, 21.2], [-1, 19.4]]) {
      const pl = [[188, 722], [312, 722], ...arc([312, 830], 108, -80, 80, 12), [312, 938], [188, 938]];
      add(grpStock, st.side(pl, sg * (W - 1.2), sg * (W + 0.15), 0.3), pbr.steel, 'st_hinge_plate', { patch: cleanMetal });
      add(grpStock, st.turned([318, 828], [[60, sg * (W - 10)], [60, sg * (W - 0.5)], [52, sg * (W - 0.5)], [1, sg * (W - 9.5)]], 28), pbr.barrel, 'st_hinge_sleeve', { patch: cleanMetal });
    }

    // Lock lever
    const LV = sb(roundPoly([[486, 1150, 0], [905, 1008, 60], [958, 1000, 60], [1060, 1030, 90], [1100, 1140, 90], [1078, 1222, 60], [950, 1370, 40], [822, 1412, 20], [758, 1408, 14], [728, 1366, 10], [712, 1288, 24], [668, 1206, 50], [596, 1170, 30]], 6));
    add(grpStock, st.pillow(LV, 14.0, 0.85, 4), pbr.polymer, 'st_lever', { patch: [1722, 384, 1796, 396] });
    for (const sg of [1, -1]) {
      add(grpStock, st.turned([2457, 1137], [[70, sg * 13.5], [70, sg * 14.75], [60, sg * 15.0], [1, sg * 15.3]], 24), pbr.steel, 'st_lever_pin', { patch: cleanMetal });
    }

    // Rear Zhukov stock frame WITH REAL ANGLED SLING SLOT CUTOUT!
    const FR = sb(roundPoly([
      [1100, 470, 0], [1385, 470, 0], [1398, 600, 0], [1392, 800, 0], [1368, 1100, 0],
      [1330, 1500, 0], [1292, 1800, 0], [1266, 1960, 0], [1222, 2060, 0], [1152, 2198, 0],
      [1060, 2194, 40], [986, 2172, 34], [934, 2104, 50], [795, 1692, 40], [824, 1605, 40],
      [778, 1428, 0], [828, 1428, 0], [962, 1386, 40], [1096, 1232, 60], [1120, 1138, 90],
      [1074, 1018, 90], [935, 978, 0], [1100, 592, 0],
    ], 6));
    const alen = Math.hypot(116, 344);
    const ax_ = [116 / alen, 344 / alen];
    const nx = [-ax_[1], ax_[0]];
    const c1 = [2431, 1724], c2 = [2549, 2070];
    const slingHole = [
      ...linspace(0, Math.PI, 10).map((q) => [c1[0] + 38 * (nx[0] * Math.cos(q) - ax_[0] * Math.sin(q)), c1[1] + 38 * (nx[1] * Math.cos(q) - ax_[1] * Math.sin(q))]),
      ...linspace(0, Math.PI, 10).map((q) => [c2[0] + 38 * (-nx[0] * Math.cos(q) + ax_[0] * Math.sin(q)), c2[1] + 38 * (-nx[1] * Math.cos(q) + ax_[1] * Math.sin(q))]),
    ];
    add(grpStock, st.side(FR, -14.5, 14.5, 0.85, [slingHole], 36), pbr.polymer, 'st_frame', { patch: [1722, 384, 1796, 396] });
    for (const sg of [1, -1]) {
      add(grpStock, st.turned([2715, 802], [[90, sg * 12.5], [90, sg * 15.2], [68, sg * 15.2], [46, sg * 9.5], [1, sg * 9.6]], 28), pbr.steel, 'st_qd_cup', { patch: cleanMetal });
    }

    // Contoured butt plate & serrated rubber buttpad!
    const leftC = (r) => lerp1(r, [447, 600, 800, 1100, 1300, 1500, 1800, 1960, 2060, 2200], [1388, 1400, 1394, 1370, 1343, 1331, 1293, 1266, 1222, 1150]);
    const midC = (r) => lerp1(r, [447, 800, 1100, 1300, 1500, 1800, 1960, 2060, 2200], [1466, 1462, 1434, 1408, 1391, 1356, 1328, 1300, 1247]);
    const backC = (r) => lerp1(r, [447, 540, 640, 850, 1100, 1350, 1600, 1760, 1900, 2000, 2060, 2120, 2200], [1590, 1608, 1606, 1592, 1567, 1538, 1512, 1497, 1480, 1460, 1448, 1426, 1362]);
    const stHW = 19.9;
    const ol = (d) => {
      const q = stHW - d;
      const rp = q / stK;
      const t = 447 + stHW / stK, bt = 2199 - stHW / stK;
      const A = linspace(0, Math.PI, 14, false);
      return [
        ...A.map((z) => [q * Math.cos(z), t - rp * Math.sin(z)]),
        ...linspace(t, bt, 22, false).map((r) => [-q, r]),
        ...A.map((z) => [-q * Math.cos(z), bt + rp * Math.sin(z)]),
        ...linspace(bt, t, 22, false).map((r) => [q, r]),
      ];
    };
    const rx = (d, fx) => ol(d).map(([y, r]) => [st.x(1500 + fx(r)), y * MM, st.z(r)]);
    add(grpStock, loftBL([rx(3.0, (r) => leftC(r) - 24), rx(0.4, leftC), rx(0, (r) => midC(r) - 4), rx(1.0, midC)], false, 34), pbr.polymer, 'st_plate', { patch: [1722, 384, 1796, 396] });
    // Serrated rubber buttpad rings
    const padRows = linspace(460, 2180, 48);
    const padRings = padRows.map((r) => {
      const tc = 447 + stHW / stK, bc = 2199 - stHW / stK;
      const e = Math.max(tc - r, r - bc, 0) * stK;
      const w = Math.sqrt(Math.max(0.1, stHW * stHW - e * e));
      const rib = (r > 500 && r < 2075) ? 14 * (1 - Math.abs(Math.sin(Math.PI * (((r - 500) / 75) % 1)))) : 0;
      const pts = linspace(-Math.PI / 2, Math.PI / 2, 14);
      const fr = pts.map((a) => [st.x(1500 + midC(r)), w * Math.sin(a) * MM, st.z(r)]);
      const bk = pts.slice().reverse().map((a) => [st.x(1500 + backC(r) - rib * 0.7), w * Math.sin(a) * MM, st.z(r)]);
      return [...fr, ...bk];
    });
    add(grpStock, loftBL(padRings, false, 30), pbr.polymer, 'st_pad', { patch: [1722, 384, 1796, 396] });
  }

  // Stats & mode switching
  root.updateMatrixWorld(true);
  let totalVerts = 0, totalTris = 0;
  for (const { mesh } of allMeshes) {
    const pos = mesh.geometry.getAttribute('position');
    if (pos) totalVerts += pos.count;
    const idx = mesh.geometry.getIndex();
    totalTris += idx ? idx.count / 3 : pos ? pos.count / 3 : 0;
  }
  const bbox = new THREE.Box3().setFromObject(root);
  const sizeMM = new THREE.Vector3();
  bbox.getSize(sizeMM).multiplyScalar(1000);
  const center = new THREE.Vector3();
  bbox.getCenter(center);

  function setMaterialMode(mode) {
    for (const entry of allMeshes) {
      if (mode === 'photo' && photoTexture && !entry.isGlass) {
        entry.mesh.material = photoMat;
      } else if (mode === 'clay') {
        entry.mesh.material = entry.isGlass ? entry.pbrMat : pbr.clay;
      } else {
        entry.mesh.material = entry.pbrMat;
      }
    }
  }

  function setPhotoTexture(tex) {
    photoTexture = tex;
    photoMat.map = tex;
    photoMat.needsUpdate = true;
    setMaterialMode('photo');
  }

  function setExplode(t) {
    const k = Math.max(0, Math.min(1, t));
    const eased = 1 - Math.pow(1 - k, 2.2);
    for (const def of explodeDefs) {
      def.group.position.copy(def.offset).multiplyScalar(eased);
    }
  }

  function setWireframe(on) {
    photoMat.wireframe = on;
    Object.values(pbr).forEach((mt) => { mt.wireframe = on; });
  }

  return {
    group: root,
    center,
    calib: AK105_CALIB,
    setMaterialMode,
    setPhotoTexture,
    setExplode,
    setWireframe,
    stats: {
      verts: totalVerts,
      tris: Math.round(totalTris),
      meshes: allMeshes.length,
      lengthMM: sizeMM.x,
      heightMM: sizeMM.y,
      widthMM: sizeMM.z,
      parts: explodeDefs.length,
    },
  };
}
