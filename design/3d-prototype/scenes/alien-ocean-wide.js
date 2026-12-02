// Civilight 3D prototype — "외계 바다" (alien ocean), WIDE version: the full-screen home background of the focused work.
// The block (scenes/alien-ocean.js) is a water cube on a card; this is the same world with no cube, no glass and no
// water-surface box: the camera is INSIDE the water, looking across a wide underwater landscape that continues into the
// distance and fades into the water colour (per-pixel absorption and in-scatter along the view ray, no skybox).
//
//   mid (중층, the reference variant): we stand on a rocky plateau. Ahead it ends in a lip and drops into darkness; the
//        plateau wraps around the abyss as a long left arm whose cliff wall recedes into the murk, hung with glowing
//        tendril curtains. On the lip a giant mushroom leans out over the drop, a twisted lantern tree stands behind it,
//        floating rock islands hang over the abyss tethered by roots, veil drifters glide over the drop, plankton drifts
//        past the camera, and far out colossal stalks with faint glowing crowns stand in the water.
//   shallow (저층): sunlit turquoise water over white sand dunes; ribbon-kelp forests receding into the haze, pods, fans,
//        coral-like growths, schools of odd fish, strong caustics and light shafts, the rippled surface overhead.
//   deep (심층): near-black water; black spires rising from a void, a ledge with a broken made ring, lures, drifting
//        lanterns, marine snow; only bioluminescence reads, and far away a vast dark shape slowly passes.
//
// Framing contract (all kinds): rendered into a SQUARE viewport. The unfolded screen shows the whole square; the cover
// screen shows only the centred vertical strip (390 / 844 ≈ 46 % of the width), so the key subject sits in that strip.
// The top ~20 % is a quiet band of brighter water (UI title bar), the bottom ~12 % is plain ground (glass nav bar).
//
//   import { createAlienOceanWide, ALIEN_OCEAN_WIDE_CAMERAS } from './scenes/alien-ocean-wide.js';
//   const w = createAlienOceanWide(engine, scene, { kind: 'mid' });
//   const cam = new E.OrbitCamera({ ...w.camera, mode: 'tilt', tiltDeg: 2 });
//   const vp = engine.addViewport({ element, scene, camera: cam, radius: 0, live: true, grade: w.grade });
//   element.addEventListener('pointerdown', (e) => w.onPointer(e, vp), { capture: true });
//   await w.ready; ... w.dispose();
//
// opts: kind ('mid' | 'shallow' | 'deep'), seed (23), glow (1, bioluminescence scale), fish (1, school size scale),
//       environment (true), autoUpdate (true), capturePointer (false), specks (1, particle count scale), detail (1, mesh density).
// Returns { update(t, dt), onPointer(event, viewport) -> bool, pulseAt(p), dispose(), ready, stats, camera, grade, kind,
//           items, lights, fish, pulses }.
// It chains scene.update / onShadow / onOpaque / onTransparent; dispose() restores them, removes its items and lights and
// destroys the GPU buffers it created. Grown things, fish and drifters reuse the block's generators and life shader
// (imported from alien-ocean.js); the water is a new full-screen volumetric pass suited to an open view.

import * as E from '../engine.js';
import { _alienOceanParts as AO } from './alien-ocean.js';

const V = E.vec3, M4 = E.mat4;
const { MAT, MAX_FISH, MAX_BUB, pk, lin, cl, sm, mix3, mul3, jit, Geo, tube, rockBlobs, glowPod, tendrils, giantMushroom,
  lanternTree, rootTether, spire, ribbonKelp, fanPlant, spiralHorn, foamStack, candelabra, buildKiteFish, buildBulbFish, buildDartFish, buildDrifter,
  buildSpecks, LIFE_WGSL } = AO;

// ───────────────────────────── cameras (square viewport) ─────────────────────────────
export const ALIEN_OCEAN_WIDE_CAMERAS = {
  mid: { target: [0, 0.0, -3.4], yaw: 0, pitch: 0.279, distance: 4.89, fov: 50, near: 0.03, far: 160 },
  shallow: { target: [0, 0.55, -2.2], yaw: 0, pitch: 0.02, distance: 3.6, fov: 52, near: 0.03, far: 160 },
  deep: { target: [0, 0.35, -2.4], yaw: 0, pitch: 0.06, distance: 3.6, fov: 50, near: 0.03, far: 160 },
};
export const ALIEN_OCEAN_WIDE_GRADES = {
  mid: { saturation: 1.1, contrast: 1.05, vignette: 0.14, warmth: -0.05 },
  shallow: { saturation: 1.15, contrast: 1.08, vignette: 0.1, warmth: 0 },
  deep: { saturation: 1.05, contrast: 1.06, vignette: 0.2, warmth: -0.1 },
};

// ───────────────────────────── per-variant look ─────────────────────────────
const WIDE = {
  mid: {
    env: { skyTop: '#165A64', skyHorizon: '#0A2A32', ground: '#02080A', sunDir: [0.28, 0.92, -0.26], sunColor: '#C8F2E8', sunIntensity: 2.0, ambient: 0.6, softbox: 0.25, fog: 0 },
    // water: extinction per unit (rgb), surface height, in-scatter near the surface / at the plateau / deep floor,
    // fall-off below the plateau, look-down / look-up factors, shafts, caustics, sink (downwelling loss below the plateau)
    vol: { sigma: [0.29, 0.122, 0.104], surfY: 8, refY: 0, hi: '#26878F', mid: '#0A3C46', lo: '#000102', fall: 0.45, down: 0.08, up: 0.8,
      shafts: 0.6, shaftScale: 0.12, shaftCol: '#7EE8DA', caustics: 0.45, causticScale: 1.1, sink: 0.12, march: 60 },
    glow: 2.0, sway: 0.8, pulse: 1.0, pulseCol: '#4CFFE0',
    glowCols: ['#3CE6FF', '#3CFFB0', '#9B6BFF', '#FFB347', '#FF4FB8', '#BDF6FF', '#62FF7A', '#FF7A5C'],
    specks: { dull: 0.05, glow: 0.75, drift: 0.01, box: 7, size: 1.4, dullCol: '#A8C8C4', glowCol: '#6CFFD8', nDull: 900, nGlow: 420 },
  },
  shallow: {
    env: { skyTop: '#5FD0D8', skyHorizon: '#2A8A9C', ground: '#0E3A46', sunDir: [0.3, 0.9, -0.3], sunColor: '#FFF6E4', sunIntensity: 3.2, ambient: 1.0, softbox: 0.4, fog: 0 },
    vol: { sigma: [0.24, 0.09, 0.08], surfY: 2.6, refY: 0, hi: '#46BCC8', mid: '#16788C', lo: '#0A3A52', fall: 0.12, down: 0.55, up: 0.5,
      shafts: 0.5, shaftScale: 0.3, shaftCol: '#BFFFF0', caustics: 1.5, causticScale: 1.3, sink: 0.05, march: 60, surface: 1 },
    glow: 1.3, sway: 1.0, pulse: 0, pulseCol: '#5CF0FF',
    glowCols: ['#5CF0FF', '#FF5CCB', '#B4FF5A', '#FFC25A', '#A08CFF', '#62FFC4', '#E8FFFF', '#FF8A6A'],
    specks: { dull: 0.09, glow: 0.3, drift: 0.008, box: 7, size: 1.2, dullCol: '#E6FFF6', glowCol: '#B8FFE8', nDull: 1100, nGlow: 160 },
  },
  deep: {
    env: { skyTop: '#06121C', skyHorizon: '#040A10', ground: '#010203', sunDir: [0.2, 0.95, 0.1], sunColor: '#8FB4E0', sunIntensity: 0.15, ambient: 0.3, softbox: 0.1, fog: 0 },
    vol: { sigma: [0.22, 0.1, 0.075], surfY: 40, refY: 0, hi: '#0E3048', mid: '#03101A', lo: '#000000', fall: 0.22, down: 0.35, up: 1.6,
      shafts: 0, shaftScale: 0.5, shaftCol: '#000000', caustics: 0, causticScale: 1, sink: 0.05, march: 60 },
    glow: 4.5, vein: 2.4, veinFreq: 8, sway: 0.7, pulse: 1.3, pulseCol: '#3CF0FF',
    glowCols: ['#2EF2E0', '#8A5CFF', '#4C9BFF', '#FFB040', '#FF3B5C', '#CFFFF6', '#56FF9A', '#FF7AE0'],
    specks: { dull: 0.09, glow: 1.1, drift: -0.012, box: 7, size: 1.2, dullCol: '#9AA8B4', glowCol: '#6FD8FF', nDull: 1300, nGlow: 260 },
  },
};

const MAX_GLOWS = 8, MAX_LANT = 8;

// ───────────────────────────── helpers ─────────────────────────────
/** Move the vertices of G from `start` on: scale s about the origin, rotate about y, translate to pos (sway weights scale too). */
function placeFrom(G, start, pos, s = 1, rotY = 0) {
  const c = Math.cos(rotY), sn = Math.sin(rotY);
  for (let k = start; k < G.count; k++) {
    const o = k * 3, x = G.P[o] * s, y = G.P[o + 1] * s, z = G.P[o + 2] * s;
    G.P[o] = pos[0] + c * x + sn * z; G.P[o + 1] = pos[1] + y; G.P[o + 2] = pos[2] - sn * x + c * z;
    const nx = G.N[o], nz = G.N[o + 2];
    G.N[o] = c * nx + sn * nz; G.N[o + 2] = -sn * nx + c * nz;
    const u = G.U[k * 2], g = Math.floor(u), w = u - g;
    if (w > 0) G.U[k * 2] = g + Math.min(0.999, w * s);
  }
}

/** A curtain of glowing strands hanging from a lip point: out a little along the edge normal, then down, gently wavering. */
function curtain(G, x, y, z, nrm, n, len, rnd, col, gci, r0) {
  for (let k = 0; k < n; k++) {
    const ph = rnd(), L = len * (0.55 + rnd() * 0.6), o = 0.02 + rnd() * 0.07, sx = (rnd() - 0.5) * 0.08, wv = 0.02 + rnd() * 0.03, f = 5 + rnd() * 6;
    const side = [-nrm[1], nrm[0]], pts = [];
    for (let i = 0; i <= 14; i++) {
      const s = i / 14, out = o * Math.min(1, s * 4) + 0.03 * s, lat = sx * s + wv * Math.sin(s * f + ph * 6.28) * s;
      pts.push([x + nrm[0] * out + side[0] * lat + side[0] * (k - n / 2) * 0.02, y + 0.01 - L * Math.pow(s, 1.1) + 0.02 * (1 - s) * s, z + nrm[1] * out + side[1] * lat + side[1] * (k - n / 2) * 0.02]);
    }
    tube(G, E.catmullRom(pts, 22), (s) => r0 * (1 - 0.6 * s) + 0.0012, 5, (s) => mix3(mul3(col, 0.45), col, s),
      (s) => pk(MAT.tendril, gci, ph, 0.12 + 0.88 * sm(0.3, 1, s), s * L * 0.35), { tip: true });
  }
}

/**
 * A plateau edge as a dense polyline in xz (Catmull-Rom through ctrl, sample spacing growing with the distance from the
 * eye, noise pushed along the normal). Normals point to the void side. query(x, z) -> signed distance (> 0 = void),
 * nearest point, normal and arc length.
 */
function makeEdge(ctrl, n, eye, { amp = 0.16, freq = 0.55, fine = 0.04 } = {}) {
  const dense = E.catmullRom(ctrl.map((p) => [p[0], 0, p[1]]), 3000);
  const arc = [0];
  for (let i = 1; i < dense.length; i++) arc.push(arc[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][2] - dense[i - 1][2]));
  const total = arc[arc.length - 1];
  const at = (s) => {
    let lo = 0, hi = arc.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (arc[m] < s) lo = m; else hi = m; }
    const k = (s - arc[lo]) / Math.max(1e-9, arc[hi] - arc[lo]);
    const p = [dense[lo][0] + (dense[hi][0] - dense[lo][0]) * k, dense[lo][2] + (dense[hi][2] - dense[lo][2]) * k];
    const tx = dense[hi][0] - dense[lo][0], tz = dense[hi][2] - dense[lo][2], L = Math.hypot(tx, tz) || 1;
    return { p, t: [tx / L, tz / L], nv: [-tz / L, tx / L] };
  };
  const pts = [];
  let s = 0;
  while (s <= total) {
    const a = at(s);
    const off = amp * n.fbm2(s * freq, 3.7, { octaves: 3 }) + fine * n.simplex2(s * 3.1, 9.2);
    pts.push({ x: a.p[0] + a.nv[0] * off, z: a.p[1] + a.nv[1] * off, s });
    const d = Math.hypot(a.p[0] - eye[0], a.p[1] - eye[2]);
    s += Math.max(0.03, Math.min(0.45, d * 0.011));
  }
  // normals of the noisy polyline (void side)
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const tx = b.x - a.x, tz = b.z - a.z, L = Math.hypot(tx, tz) || 1;
    pts[i].nx = -tz / L; pts[i].nz = tx / L;
  }
  const query = (x, z) => {
    let best = 1e18, bi = 0, bk = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], ex = b.x - a.x, ez = b.z - a.z, px = x - a.x, pz = z - a.z;
      const k = Math.max(0, Math.min(1, (px * ex + pz * ez) / (ex * ex + ez * ez || 1)));
      const dx = px - ex * k, dz = pz - ez * k, d2 = dx * dx + dz * dz;
      if (d2 < best) { best = d2; bi = i; bk = k; }
    }
    const a = pts[bi], b = pts[bi + 1];
    const qx = a.x + (b.x - a.x) * bk, qz = a.z + (b.z - a.z) * bk;
    const nx = a.nx + (b.nx - a.nx) * bk, nz = a.nz + (b.nz - a.nz) * bk, nl = Math.hypot(nx, nz) || 1;
    const side = (x - qx) * nx + (z - qz) * nz;
    return { sd: Math.sign(side || 1) * Math.sqrt(best), x: qx, z: qz, nx: nx / nl, nz: nz / nl, s: a.s + (b.s - a.s) * bk };
  };
  /** Point on the noisy edge at arc length s. */
  const point = (s) => {
    let i = 0; while (i < pts.length - 2 && pts[i + 1].s < s) i++;
    const a = pts[i], b = pts[i + 1], k = Math.max(0, Math.min(1, (s - a.s) / Math.max(1e-9, b.s - a.s)));
    const nx = a.nx + (b.nx - a.nx) * k, nz = a.nz + (b.nz - a.nz) * k, nl = Math.hypot(nx, nz) || 1;
    return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, nx: nx / nl, nz: nz / nl, s };
  };
  /** Arc length of the edge point nearest to (x, z). */
  const arcNear = (x, z) => query(x, z).s;
  return { pts, query, point, arcNear, total };
}

/**
 * Plateau top as a frustum-shaped grid around the view (dense near, sparse far). H(x, z) height, col(x, y, z, n) -> rgb,
 * edge: vertices on / beyond the lip are pulled onto the edge (slightly inside and down, under the lip roll of the cliff
 * face) and triangles fully over the void are dropped.
 */
function buildPlateau({ H, col, edge, eye, rows = 300, cols = 270, dmin = 0.2, dmax = 48, spread = 0.66 }) {
  const nv = (rows + 1) * (cols + 1);
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), C = new Float32Array(nv * 3), U = new Float32Array(nv * 2), SD = new Float32Array(nv);
  let k = 0;
  for (let j = 0; j <= rows; j++) {
    const d = dmin * Math.pow(dmax / dmin, j / rows), z = eye[2] - d, half = d * spread + 0.9;
    for (let i = 0; i <= cols; i++) {
      let x = -half + (2 * half * i) / cols, zz = z;
      const q = edge ? edge.query(x, zz) : { sd: -9 };
      SD[k] = q.sd;
      let y = H(x, zz);
      const e = Math.max(0.02, d * 0.004);
      const nx = -(H(x + e, zz) - H(x - e, zz)) / (2 * e), nz = -(H(x, zz + e) - H(x, zz - e)) / (2 * e), L = Math.hypot(nx, 1, nz);
      let nn = [nx / L, 1 / L, nz / L];
      if (q.sd > -0.1) {
        x = q.x - q.nx * 0.1; zz = q.z - q.nz * 0.1; y = H(x, zz) - 0.18;
        nn = [q.nx * 0.5, 0.85, q.nz * 0.5];
      }
      P[k * 3] = x; P[k * 3 + 1] = y; P[k * 3 + 2] = zz;
      N[k * 3] = nn[0]; N[k * 3 + 1] = nn[1]; N[k * 3 + 2] = nn[2];
      const c = col(x, y, zz, nn, q.sd);
      C[k * 3] = c[0]; C[k * 3 + 1] = c[1]; C[k * 3 + 2] = c[2];
      k++;
    }
  }
  const I = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, dd = c + 1;
    if (!(SD[a] > 0 && SD[c] > 0 && SD[b] > 0)) I.push(a, c, b);
    if (!(SD[b] > 0 && SD[c] > 0 && SD[dd] > 0)) I.push(b, c, dd);
  }
  const m = { positions: P, normals: N, uvs: U, colors: C, indices: new Uint32Array(I) };
  AO.orientByNormals(P, N, m.indices);
  m.bounds = E.computeBounds(P);
  return m;
}

/**
 * Cliff face along the edge: a lip that rolls over from the plateau, then a fall with strata, ledges and an undercut
 * that sinks into the dark. Columns follow the edge polyline (finer near the eye); returns an engine mesh.
 */
function buildCliff({ edge, H, n, drop = 18, rows = 100, roll = 6, col, sFrom = -1e9, sTo = 1e9 }) {
  const pts = edge.pts.filter((p) => p.s >= sFrom && p.s <= sTo);
  const R = roll + rows + 1, Cn = pts.length;
  const P = new Float32Array(Cn * R * 3), Nn = new Float32Array(Cn * R * 3), Cc = new Float32Array(Cn * R * 3), U = new Float32Array(Cn * R * 2);
  const pos = (i, r) => {
    const e = pts[i], top = H(e.x - e.nx * 0.05, e.z - e.nz * 0.05);
    let d, y;
    if (r < roll) {
      const k = r / roll;
      d = -0.16 * (1 - k) ** 2; y = top + 0.012 - 0.08 * k * k;
    } else {
      const k = (r - roll + 1) / rows;
      y = top - 0.08 - drop * Math.pow(k, 1.55);
      const ledge = 0.12 * Math.max(0, Math.sin(y * 3.1 + 2.5 * n.simplex2(e.s * 0.7, 3))) ** 4;
      d = 0.07 * n.fbm2(e.s * 1.9, y * 1.5, { octaves: 4 }) + 0.2 * n.fbm2(e.s * 0.45 + 7, y * 0.3, { octaves: 2 }) + ledge - 0.5 * k
        + 0.02 * n.simplex2(e.s * 9, y * 8) - 0.04 * (1 - sm(0, 0.05, k));
    }
    return [e.x + e.nx * d, y, e.z + e.nz * d];
  };
  const G = [];
  for (let i = 0; i < Cn; i++) for (let r = 0; r < R; r++) G.push(pos(i, r));
  const at = (i, r) => G[Math.max(0, Math.min(Cn - 1, i)) * R + Math.max(0, Math.min(R - 1, r))];
  for (let i = 0; i < Cn; i++) for (let r = 0; r < R; r++) {
    const k = i * R + r, p = G[k];
    const du = V.sub(at(i + 1, r), at(i - 1, r)), dv = V.sub(at(i, r + 1), at(i, r - 1));
    let nn = V.norm(V.cross(du, dv));
    const e = pts[i];
    if (nn[0] * e.nx + nn[2] * e.nz + nn[1] * (r < roll ? 1 : 0.2) < 0) nn = V.scale(nn, -1);
    P.set(p, k * 3); Nn.set(nn, k * 3);
    Cc.set(col(p, nn, r < roll, e), k * 3);
  }
  const I = [];
  for (let i = 0; i < Cn - 1; i++) for (let r = 0; r < R - 1; r++) {
    const a = i * R + r, b = a + R;
    I.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const m = { positions: P, normals: Nn, uvs: U, colors: Cc, indices: new Uint32Array(I) };
  AO.orientByNormals(P, Nn, m.indices);
  m.bounds = E.computeBounds(P);
  return { mesh: m, pos, pts };
}

// ───────────────────────────── variant builders ─────────────────────────────
// Each returns { engine: [{mesh, mat}], life: Geo, ground(x, z) -> y or -1e9 over the void, obstacles [[x, y, z, r]],
// lights [...], drifters [...], schools [...], glows [...], lanterns [...], vents [...], shadowFit, eye }.

function buildMid(seed, detail) {
  const n = E.makeNoise(seed), rnd = E.makeNoise(seed + 5).rand;
  const cam = ALIEN_OCEAN_WIDE_CAMERAS.mid, eye = camEye(cam);
  // the lip: a bay around the abyss. The right arm comes in from the far right along the right side of the view, crosses
  // in front of us a few steps ahead, and the left arm runs back along the left side far into the murk.
  const edge = makeEdge([[30, -13.5], [9, -12.6], [5.3, -10.6], [3.95, -7.6], [3.05, -4.9], [2.15, -2.75], [1.05, -1.78], [0.0, -1.62], [-1.0, -1.9],
    [-1.85, -3.2], [-2.55, -5.9], [-3.35, -9.8], [-4.55, -14.8], [-6.4, -21.5], [-9.6, -31], [-15, -45]], n, eye);
  const H = (x, z) => {
    let h = 0.05 * n.fbm2(x * 0.9, z * 0.9, { octaves: 3 }) + 0.016 * n.fbm2(x * 4.2, z * 4.2, { octaves: 2 });
    h += 0.16 * sm(1.0, 2.6, Math.abs(x + 0.1)) * sm(-3, 0.5, z) * (0.7 + 0.3 * n.fbm2(x * 0.6, z * 0.6));      // low mounds frame the view
    h += 0.7 * sm(-2.8, -5.5, x) * sm(-2, -8, z) * (0.6 + 0.4 * n.fbm2(x * 0.3 + 4, z * 0.3, { octaves: 2 }));     // the left arm rises into a ridge
    h -= 0.28 * sm(2.2, 3.6, x) * sm(-2.5, -5, z);                                                                  // the right arm sits lower
    return h;
  };
  const sdAt = (x, z) => edge.query(x, z).sd;
  const life = new Geo(), rockG = new Geo(), obstacles = [], lights = [], occ = [], taken = [];
  const free = (x, z, r) => !taken.some((o) => Math.hypot(o[0] - x, o[1] - z) < r + o[2]);
  const slate = lin('#3C4854'), moss = lin('#2C5C4C'), silt = lin('#56666A'), dark = lin('#161B22');
  const pal = { stalk: lin('#6C6A88'), stalkLo: lin('#30303F'), cap: lin('#2A2050'), capRim: lin('#5A3C98'), spot: lin('#8AB8D8'), gill: lin('#2A5A6A'), gillGlow: lin('#7CF6FF') };
  const palWarm = { ...pal, gillGlow: lin('#FFC46A'), spot: lin('#FFE8C0') };
  const palFar = { stalk: lin('#1A2230'), stalkLo: lin('#0C1016'), cap: lin('#141A2A'), capRim: lin('#20283A'), spot: lin('#26344A'), gill: lin('#102028'), gillGlow: lin('#3CE6FF') };
  const lipAt = (x, z, inset) => { const q = edge.query(x, z); return [q.x - q.nx * inset, q.z - q.nz * inset, q]; };
  const dist = (x, z) => Math.hypot(x - eye[0], z - eye[2]);

  // ── the leaning giant on the lip, the lantern tree beside it ──
  const [ax, az, aq] = lipAt(0.05, -1.6, 0.22);
  const lean = [0.3, 0, -0.24];
  const mA = giantMushroom(life, ax, H(ax, az), az, 0.85, 0.4, lean, rnd, pal, 0);
  taken.push([ax, az, 0.22]); occ.push({ x: ax, z: az, r: 0.2, ao: 0.4 });
  for (let s = 0; s <= 4; s++) obstacles.push([ax + lean[0] * 0.8 * (s / 4) ** 2, H(ax, az) + 0.8 * s / 4, az + lean[2] * 0.8 * (s / 4) ** 2, 0.09]);
  obstacles.push([mA.top[0], mA.top[1], mA.top[2], 0.42]);
  lights.push({ type: 'point', position: V.add(mA.under, [0, -0.08, 0]), color: '#5CEBFF', intensity: 0.6, radius: 1.5, size: 0.12, haze: 0.15, hazeRadius: 0.35 });

  const tx = -0.42, tz = -1.12;
  const t0 = life.count;
  const bulbs = lanternTree(life, 0, 0, 0, 0.62, rnd, palWarm, 3);
  const TS = 1.35, TR = 0.6;
  placeFrom(life, t0, [tx, H(tx, tz), tz], TS, TR);
  taken.push([tx, tz, 0.3]); occ.push({ x: tx, z: tz, r: 0.16, ao: 0.4 }); obstacles.push([tx, H(tx, tz) + 0.6, tz, 0.38]);
  lights.push({ type: 'point', position: [tx, H(tx, tz) + 0.55, tz], color: '#FFB860', intensity: 1.0, radius: 1.4, size: 0.12, haze: 0.1, hazeRadius: 0.3 });
  const bulbW = bulbs.map((b) => { const c = Math.cos(TR), s = Math.sin(TR); return [tx + (c * b[0] + s * b[2]) * TS, H(tx, tz) + b[1] * TS, tz + (-s * b[0] + c * b[2]) * TS]; });

  // ── mushrooms: a big one on the left arm, a group on the right, small ones around, a forest receding down the arm ──
  const [bx, bz] = lipAt(-1.75, -4.2, 0.45);
  const MUSH = [[bx, bz, 1.25, 0.56, [0.22, 0, -0.04], 1], [1.45, -0.85, 0.46, 0.2, [0.1, 0, -0.08], 0], [1.95, -1.35, 0.3, 0.14, [0.08, 0, 0.05], 1],
    [-1.25, -0.55, 0.3, 0.13, [-0.05, 0, 0.05], 0], [0.95, -0.3, 0.16, 0.07, [0, 0, 0], 1]];
  const mush = [];
  for (const [x, z, h, R, ln, gci] of MUSH) {
    const g = H(x, z), m = giantMushroom(life, x, g, z, h, R, ln, rnd, pal, gci);
    mush.push(m); taken.push([x, z, Math.max(0.1, R * 0.5)]); occ.push({ x, z, r: R * 0.5 + 0.06, ao: 0.35 });
    obstacles.push([m.top[0], m.top[1], m.top[2], R]); obstacles.push([x, g + h * 0.5, z, 0.1]);
  }
  lights.push({ type: 'point', position: V.add(mush[0].under, [0, -0.1, 0]), color: '#62FFC8', intensity: 1.2, radius: 1.6, size: 0.12, haze: 0.12, hazeRadius: 0.4 });
  for (let k = 0; k < 20; k++) {
    const x = (rnd() - 0.5) * 4.4, z = -0.8 - rnd() * 2.0;
    if (sdAt(x, z) > -0.25 || !free(x, z, 0.1)) continue;
    const h = 0.08 + rnd() * 0.18;
    giantMushroom(life, x, H(x, z), z, h, 0.035 + h * 0.3, [(rnd() - 0.5) * 0.3, 0, (rnd() - 0.5) * 0.3], rnd, pal, rnd() < 0.5 ? 0 : 1);
    taken.push([x, z, 0.07]); occ.push({ x, z, r: 0.06, ao: 0.25 });
  }
  // the forest along both arms: growing with distance so it reads as a crowd of giants in the murk
  const forest = (sA, sB, step, insetK, hK) => {
    for (let s = sA; s < sB; s += step * (0.7 + rnd() * 0.6)) {
      const e = edge.point(s), far = dist(e.x, e.z);
      const inset = 0.45 + rnd() * (0.5 + far * 0.1) * insetK;
      const x = e.x - e.nx * inset, z = e.z - e.nz * inset;
      if (!free(x, z, 0.2)) continue;
      const h = (0.5 + far * 0.045 + rnd() * 0.55) * hK, R = h * (0.3 + rnd() * 0.15);
      giantMushroom(life, x, H(x, z), z, h, R, [e.nx * 0.25 * rnd(), 0, e.nz * 0.25 * rnd()], rnd, pal, rnd() < 0.6 ? 0 : 1);
      occ.push({ x, z, r: R * 0.4, ao: 0.3 }); taken.push([x, z, R * 0.3]);
    }
  };
  forest(edge.arcNear(-2.2, -5.2), edge.arcNear(-6.4, -21.5), 0.85, 1, 1);
  forest(edge.arcNear(4.0, -7.6), edge.arcNear(7, -12), 1.1, 0.8, 0.8);

  // ── boulders on the lip and near the camera ──
  const rockList = [];
  for (let s = edge.arcNear(3.4, -6.2); s < edge.arcNear(-3.0, -8); s += 0.5 + rnd() * 0.4) {
    const e = edge.point(s), far = dist(e.x, e.z);
    const r = 0.06 + rnd() * 0.1 + far * 0.01, inset = 0.06 + rnd() * 0.3, x = e.x - e.nx * inset, z = e.z - e.nz * inset;
    if (!free(x, z, r)) continue;
    rockList.push({ x, z, y: H(x, z) + r * 0.15, rx: r * 1.3, ry: r * 0.8, rz: r * 1.1, rot: rnd() * 6, k: s * 2.3, detail: 3 });
    taken.push([x, z, r]); occ.push({ x, z, r: r * 1.2, ao: 0.4 }); obstacles.push([x, H(x, z), z, r]);
  }
  for (const [x, z, r] of [[-1.45, 0.45, 0.2], [1.6, 0.25, 0.24], [-2.0, -0.6, 0.28], [2.35, -0.9, 0.3]]) {
    rockList.push({ x, z, y: H(x, z) + r * 0.1, rx: r * 1.4, ry: r * 0.7, rz: r * 1.1, rot: x * 3, k: 30 + x, detail: 4 });
    taken.push([x, z, r]); occ.push({ x, z, r: r * 1.3, ao: 0.45 });
  }
  // floating islands over the abyss, tethered by roots
  const ISL = [{ x: 1.05, y: 0.62, z: -4.3, r: 0.34 }, { x: -1.15, y: 1.05, z: -7.2, r: 0.5 }, { x: 2.3, y: 0.05, z: -8.6, r: 0.6 }, { x: -0.3, y: 1.45, z: -13.5, r: 0.9 }, { x: 3.6, y: 1.1, z: -17, r: 1.2 }];
  ISL.forEach((s, i) => {
    rockList.push({ x: s.x, z: s.z, y: s.y, rx: s.r * 1.25, ry: s.r * 0.55, rz: s.r, rot: i * 1.9, k: 10 + i * 4, detail: 4, pointy: 2.4, flatTop: 0.55 });
    obstacles.push([s.x, s.y, s.z, s.r * 1.3]);
  });
  const rockC = (p, nn, d) => {
    const c = mix3(slate, moss, sm(0.05, 0.4, n.fbm3(p[0] * 4, p[1] * 4, p[2] * 4, { octaves: 3 })) * cl(nn[1] * 1.5) * 0.8);
    return mul3(c, (0.55 + 0.45 * sm(-0.12, 0.06, d)) * (0.45 + 0.55 * sm(-1.5, 0.4, p[1])));
  };
  rockBlobs(rockG, rockList, E.makeNoise(seed + 41), rockC, null, null);
  ISL.forEach((s, i) => {
    const bottom = [s.x, s.y - s.r * 1.0, s.z];
    if (i < 3) {
      // roots reach back to the nearest lip
      for (let k = 0; k < 3; k++) {
        const q = edge.query(s.x + (k - 1) * 0.6, s.z);
        const gx = q.x - q.nx * (0.12 + 0.1 * k), gz = q.z - q.nz * (0.12 + 0.1 * k);
        rootTether(life, V.add(bottom, [(k - 1) * s.r * 0.35, s.r * 0.35, 0]), [gx, H(gx, gz) - 0.02, gz], 0.014 + s.r * 0.02, rnd, lin('#4A3A3A'), 3);
      }
    }
    tendrils(life, s.x, s.y - s.r * 1.1, s.z, 4 + Math.round(s.r * 6), 0.4 + s.r * 1.2, rnd, lin('#7CF6FF'), 0, { out: [0, 0, 0], hang: true, r0: 0.006 + s.r * 0.006 });
    for (let k = 0; k < 4; k++) {
      const a = rnd() * 6.28, d = rnd() * s.r * 0.7, x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d;
      giantMushroom(life, x, s.y + s.r * 0.27, z, (0.08 + rnd() * 0.12) * (0.6 + s.r), (0.04 + rnd() * 0.04) * (0.6 + s.r), [0, 0, 0], rnd, pal, k % 2);
    }
    for (let k = 0; k < 5; k++) { const a = rnd() * 6.28, d = rnd() * s.r * 0.8; glowPod(life, s.x + Math.cos(a) * d, s.y + s.r * 0.28, s.z + Math.sin(a) * d, 0.015 + rnd() * 0.015, 0.035, rnd, lin('#B8FFE8'), lin('#62FFC8'), 1); }
  });
  lights.push({ type: 'point', position: [ISL[0].x, ISL[0].y - 0.45, ISL[0].z], color: '#3CE6FF', intensity: 0.6, radius: 1.4, size: 0.1 });

  // ── glowing tendril curtains over the lip (violet on the left, cyan on the right), glow-weed, cysts on the faces ──
  const sR = edge.arcNear(5.3, -10.6), sL = edge.arcNear(-4.55, -14.8), sMid = edge.arcNear(0, -1.62);
  for (let s = sR; s < sL; ) {
    const e = edge.point(s), far = dist(e.x, e.z);
    const x = e.x - e.nx * 0.05, z = e.z - e.nz * 0.05, y = H(x, z) - 0.01;
    const violet = s > sMid ? rnd() < 0.8 : rnd() < 0.25;
    curtain(life, x, y, z, [e.nx, e.nz], 3 + Math.floor(rnd() * 4), (0.3 + rnd() * 1.0) * (1 + far * 0.1), rnd, lin(violet ? '#A890FF' : '#7CF6FF'), violet ? 2 : 0, 0.0035 + far * 0.0009);
    if (far < 6 && rnd() < 0.7) {
      const d2 = 0.15 + rnd() * 0.25, x2 = e.x - e.nx * d2, z2 = e.z - e.nz * d2;
      tendrils(life, x2, H(x2, z2), z2, 4, 0.08 + rnd() * 0.08, rnd, lin('#7CF6FF'), 0, { r0: 0.0045 });
    }
    s += Math.max(0.08, far * 0.03) * (0.7 + rnd() * 0.6);
  }
  const wl = edge.point(edge.arcNear(-2.2, -5)), wr = edge.point(edge.arcNear(3.3, -5.6));
  lights.push({ type: 'point', position: [wl.x + wl.nx * 0.45, -0.7, wl.z + wl.nz * 0.45], color: '#9B78FF', intensity: 1.0, radius: 1.8, size: 0.12, haze: 0.18, hazeRadius: 0.45 });
  lights.push({ type: 'point', position: [wr.x + wr.nx * 0.45, -0.9, wr.z + wr.nz * 0.45], color: '#3CE6FF', intensity: 0.8, radius: 1.6, size: 0.12, haze: 0.12, hazeRadius: 0.4 });

  // the cliff faces (engine mesh) and the cysts clinging to them
  const faceCol = (p, nn, lipRow, e) => {
    const y = p[1];
    let c = mix3(slate, dark, 0.45);
    c = mul3(c, 0.72 + 0.28 * Math.sin(y * 9 + 2.2 * n.simplex2(e.s * 0.8, y * 0.5)));
    c = mix3(c, moss, (lipRow ? 0.7 : 0) + sm(0.35, 0.6, n.fbm2(e.s * 1.5, y * 2.5)) * 0.35 * sm(-6, -0.5, y));
    return mul3(c, 0.15 + 0.85 * sm(-9, 0.1, y));
  };
  const cliff = buildCliff({ edge, H, n, drop: 18, rows: Math.round(96 * detail), col: faceCol, sFrom: edge.arcNear(12, -13), sTo: edge.arcNear(-12, -38) });
  for (let k = 0; k < 80; k++) {
    const s = sR + rnd() * (sL - sR), e = edge.point(s), far = dist(e.x, e.z);
    const y0 = H(e.x, e.z) - 0.15 - rnd() ** 1.3 * 5;
    for (let j = 0; j < 3; j++) {
      const yy = y0 + (rnd() - 0.5) * 0.1, ss = s + (rnd() - 0.5) * 0.08, ee = edge.point(ss);
      const ledge = 0.12 * Math.max(0, Math.sin(yy * 3.1 + 2.5 * n.simplex2(ss * 0.7, 3))) ** 4;
      const kk = Math.pow(Math.max(0, H(ee.x - ee.nx * 0.05, ee.z - ee.nz * 0.05) - 0.08 - yy) / 18, 1 / 1.55);
      const d = 0.07 * n.fbm2(ss * 1.9, yy * 1.5, { octaves: 4 }) + 0.2 * n.fbm2(ss * 0.45 + 7, yy * 0.3, { octaves: 2 }) + ledge - 0.5 * kk + 0.02 * n.simplex2(ss * 9, yy * 8) + 0.01;
      const r = (0.012 + rnd() * 0.014) * (1 + far * 0.07);
      glowPod(life, ee.x + ee.nx * d, yy, ee.z + ee.nz * d, r, r * 2, rnd, lin('#2A3440'), lin(k % 3 ? '#7CF6FF' : '#B49AFF'), k % 3 ? 0 : 2, [ee.nx * 2, 0, ee.nz * 2], 0);
    }
  }
  // lamp-moss in the plateau hollows (and a few in the foreground)
  for (let k = 0; k < 24; k++) {
    const x = (rnd() - 0.5) * 4.2, z = 1.0 - rnd() * 3.0;
    if (sdAt(x, z) > -0.2 || !free(x, z, 0.05)) continue;
    for (let j = 0; j < 4; j++) { const a = rnd() * 6.28, d = rnd() * 0.05, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; glowPod(life, px, H(px, pz), pz, 0.01 + rnd() * 0.01, 0.024, rnd, lin('#B8FFE8'), lin('#62FFC8'), 1); }
    occ.push({ x, z, r: 0.04, ao: 0.15 });
  }

  // ── colossal stalks standing in the far water (geometry; the water turns them into silhouettes) ──
  const STALKS = [[0.9, -21, 3.0, 1.8, 0], [-2.4, -29, 4.4, 2.4, 1], [5.2, -27, 2.4, 2.1, 0], [8.5, -19, 1.6, 1.5, 1], [-6.5, -36, 4, 2.4, 0], [3.0, -40, 5.2, 3.0, 1], [12, -33, 3, 2.6, 0], [-11, -30, 2.2, 2.0, 1]];
  for (const [x, z, top, R, gci] of STALKS) {
    const base = -30;
    giantMushroom(life, x, base, z, top - base, R, [(rnd() - 0.5) * 0.06, 0, (rnd() - 0.5) * 0.06], rnd, palFar, gci);
  }
  // twisted lantern stalks far out, their bulbs a few faint lights in the murk
  for (const [x, z, s, ry] of [[-1.6, -18, 6, 0.4], [4.6, -15, 5, 2.1]]) {
    const st = life.count;
    lanternTree(life, 0, 0, 0, 0.62, rnd, { ...palFar, gillGlow: lin('#FFB060'), spot: lin('#FFD8A0') }, 3);
    placeFrom(life, st, [x, -2.2, z], s, ry);
  }

  // ── terrain (engine meshes) ──
  const aoAt = (x, z) => { let a = 1; for (const o of occ) { const d = Math.hypot(x - o.x, z - o.z) / (o.r * 1.5 + 0.03); if (d < 1) a *= 1 - o.ao * (1 - d * d); } return Math.max(0.35, a); };
  const plateau = buildPlateau({ H, edge, eye, rows: Math.round(300 * detail), cols: Math.round(270 * detail), col: (x, y, z, nn, sd) => {
    let c = mix3(slate, moss, sm(0.0, 0.4, n.fbm2(x * 2.2 + 4, z * 2.2, { octaves: 3 })) * 0.75);
    c = mix3(c, silt, sm(0.2, 0.6, n.fbm2(x * 3.5 - 7, z * 3.5, { octaves: 2 })) * 0.5);
    c = mix3(c, dark, sm(0.9, 0.6, nn[1]) * 0.6);
    c = mix3(c, mul3(moss, 1.2), sm(-0.6, -0.1, sd) * 0.5);                                  // mossy lip
    return mul3(c, (0.9 + 0.12 * n.value2(x * 50, z * 50)) * aoAt(x, z));
  } });
  const ground = (x, z) => (sdAt(x, z) > 0 ? -1e9 : H(x, z));
  return {
    engine: [
      { mesh: plateau, mat: { color: '#FFFFFF', roughness: 0.9, castShadow: false } },
      { mesh: cliff.mesh, mat: { color: '#FFFFFF', roughness: 0.88, castShadow: false } },
      { mesh: rockG.build(), mat: { color: '#FFFFFF', roughness: 0.82, clearcoat: 0.05 } },
    ],
    life, ground, obstacles, lights, eye,
    vents: bulbW.slice(0, 2).map((b) => [b[0], b[1] - 0.06, b[2]]),
    drifters: [
      { c: [0.1, 0.55, -3.3], r: [0.7, 0.15, 0.5], w: 0.075, size: 0.77, ph: 0.3 },
      { c: [-0.5, -0.25, -5.4], r: [0.8, 0.2, 0.7], w: -0.08, size: 0.87, ph: 2.1 },
      { c: [1.3, 0.55, -7.4], r: [1.2, 0.35, 1.2], w: 0.05, size: 1.33, ph: 4.0 },
      { c: [-0.6, 0.85, -10.5], r: [1.4, 0.4, 1.4], w: -0.045, size: 1.61, ph: 1.0 },
      { c: [2.0, -0.7, -11], r: [1.4, 0.3, 1.2], w: 0.04, size: 1.82, ph: 5.2 },
      { c: [0.1, -1.3, -6.8], r: [1.0, 0.3, 1.0], w: 0.06, size: 1.12, ph: 3.3 },
    ],
    driftCol: { ca: '#8A7CD0', cb: '#7CF6FF' },
    schools: [{ species: 2, n: 18, ca: '#1E3A48', cb: '#3CE6FF', size: 0.07, c: [1.0, 0.55, -0.9], r: [0.7, 0.1, 0.45], w: 0.16 }],
    glows: [{ p: [-1.5, -9, -14], r: 3.0, col: mul3(lin('#2AD8C8'), 0.05) }, { p: [5, -7, -12], r: 2.2, col: mul3(lin('#6A5CFF'), 0.045) }, { p: [1.0, -12, -24], r: 4, col: mul3(lin('#1E8AA0'), 0.04) }],
    lanterns: [],
    shadowFit: { center: [0, 0.3, -2.4], radius: 4.8 },
  };
}

function camEye(c) {
  return [c.target[0] + c.distance * Math.cos(c.pitch) * Math.sin(c.yaw), c.target[1] + c.distance * Math.sin(c.pitch), c.target[2] + c.distance * Math.cos(c.pitch) * Math.cos(c.yaw)];
}

// ───────────────────────────── WGSL: the open water ─────────────────────────────
const U_FLOATS = 4 * (12 + 4 + MAX_GLOWS * 2 + MAX_LANT * 2) + 4;
const COMMON_WGSL = /* wgsl */`
struct UW {
  sig: vec4f,    // extinction per unit (rgb), surface y
  hi: vec4f,     // in-scatter just under the surface (linear), reference (plateau) y
  mid: vec4f,    // in-scatter at the reference level, fall-off per unit below it
  lo: vec4f,     // in-scatter of the deep (linear), look-down factor
  fx: vec4f,     // caustics, shafts, shaft scale, look-up boost
  fx2: vec4f,    // sink (downwelling loss below the reference), caustic scale, glow count, surface visible (0/1)
  shc: vec4f,    // shaft colour (linear), march length
  pcol: vec4f,   // tap pulse colour (linear), shell speed
  spk: vec4f,    // dull speck brightness, glow speck brightness, drift (+ rises, - sinks), box size
  spkC: vec4f,   // dull speck colour (linear), size scale
  spkG: vec4f,   // glow speck colour (linear), lantern count
  misc: vec4f,   // creature (deep): 0/1, time warp, 0, 0
  pulse: array<vec4f, 4>,                 // centre, age (< 0 = off)
  glows: array<vec4f, ${MAX_GLOWS * 2}>,  // (pos, radius), (rgb, 0)
  lant: array<vec4f, ${MAX_LANT * 2}>,    // drifting lights: (pos, size), (rgb, phase)
  pad: vec4f,
};
@group(1) @binding(0) var<uniform> U: UW;

fn uwH21(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn uwH22(p: vec2f) -> vec2f { return fract(sin(vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)))) * 43758.5453); }
fn uwN2(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  return mix(mix(uwH21(i), uwH21(i + vec2f(1.0, 0.0)), u.x), mix(uwH21(i + vec2f(0.0, 1.0)), uwH21(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn uwH3(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(127.1, 311.7, 74.7))) * 43758.5453); }
fn uwN3(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec3f(3.0) - 2.0 * f);
  let a = mix(mix(uwH3(i), uwH3(i + vec3f(1.0, 0.0, 0.0)), u.x), mix(uwH3(i + vec3f(0.0, 1.0, 0.0)), uwH3(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y);
  let b = mix(mix(uwH3(i + vec3f(0.0, 0.0, 1.0)), uwH3(i + vec3f(1.0, 0.0, 1.0)), u.x), mix(uwH3(i + vec3f(0.0, 1.0, 1.0)), uwH3(i + vec3f(1.0, 1.0, 1.0)), u.x), u.y);
  return mix(a, b, u.z);
}
fn uwTrans(len: f32) -> vec3f { return exp(-U.sig.rgb * len); }
`;

const VOL_WGSL = /* wgsl */`
fn uwCellEdge(p: vec2f, t: f32) -> f32 {
  let ip = floor(p);
  let fp = fract(p);
  var d1 = 8.0;
  var d2 = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2f(f32(i), f32(j));
      let hh = uwH22(ip + g);
      let o = vec2f(0.5) + 0.42 * sin(vec2f(t) * (vec2f(0.6) + 0.5 * hh.yx) + 6.2831853 * hh);
      let d = length(g + o - fp);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}
fn uwCaustic(p: vec2f, t: f32) -> f32 {
  let a = uwCellEdge(p * 2.2, t * 0.8);
  let b = uwCellEdge(p * 3.3 + vec2f(3.1, 1.7), t * 1.1);
  return exp(-a * 7.0) * 0.6 + exp(-b * 9.0) * 0.4;
}
fn uwShaft(p: vec2f, t: f32) -> f32 {
  let a = uwN2(p + vec2f(t * 0.05, t * 0.02));
  let b = uwN2(p * 2.3 - vec2f(t * 0.07, -t * 0.03));
  return pow(sat(a * 0.75 + b * 0.25 - 0.38) * 2.0, 3.0) * 2.4;
}
// in-scatter radiance of the water at height y, looking along a ray with vertical component dy
fn uwScat(y: f32, dy: f32) -> vec3f {
  let u = y - U.hi.w;
  var c = mix(U.mid.rgb, U.hi.rgb, pow(sat(u / max(U.sig.w - U.hi.w, 0.1)), 0.85));
  if (u < 0.0) { c = mix(U.lo.rgb, U.mid.rgb, exp(u * U.mid.w)); }
  let look = mix(U.lo.w, 1.0 + U.fx.w, smoothstep(-0.6, 0.6, dy));
  return c * look;
}
// one-tap sun visibility from the key-light shadow map (lit outside the fitted area)
fn uwSun(q: vec3f) -> f32 {
  if (F.shadow.w < 0.5) { return 1.0; }
  let lp = F.lightViewProj * vec4f(q, 1.0);
  let ndc = lp.xyz / lp.w;
  let uv = ndc.xy * vec2f(0.5, -0.5) + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 || ndc.z > 1.0) { return 1.0; }
  return textureSampleCompareLevel(shadowMap, shadowSmp, uv, ndc.z - F.misc.z * 2.0);
}
// the underside of the surface (shallow): bright rippled sheet with Snell's window
fn uwSurface(rd: vec3f, hit: vec3f, t: f32) -> vec3f {
  let L = normalize(F.sunDir.xyz);
  let q = hit.xz * 1.4;
  let w1 = uwN2(q + vec2f(t * 0.25, t * 0.11));
  let w2 = uwN2(q * 2.7 - vec2f(t * 0.18, -t * 0.3));
  let n = normalize(vec3f((w1 - 0.5) * 0.6 + (w2 - 0.5) * 0.3, 1.0, (w2 - 0.5) * 0.5));
  let cosI = dot(rd, n);
  // inside Snell's window (cos > ~0.66) the sky shows through; outside, total internal reflection of the water below
  let win = smoothstep(0.6, 0.72, cosI);
  let sky = F.skyTop.rgb * 2.2 + F.sunColor.rgb * pow(sat(dot(refract(rd, -n, 1.33), L)), 24.0) * 2.0;
  let tir = uwScat(U.sig.w - 1.5, -0.4) * 1.1;
  let rip = uwCellEdge(hit.xz * 1.6, t * 0.9);
  return mix(tir, sky, win) + U.hi.rgb * exp(-rip * 6.0) * 0.35;
}

struct VOut { @builtin(position) pos: vec4f };
@vertex fn vs_vol(@builtin(vertex_index) vi: u32) -> VOut {
  var q = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(q[vi], 0.0, 1.0);
  return o;
}
@fragment fn fs_vol(v: VOut) -> @location(0) vec4f {
  let fc = v.pos.xy;
  let uv = fc * F.viewport.zw;
  let ndc = vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  let d = opaqueDepthAt(fc);
  let hp = F.invViewProj * vec4f(ndc, d, 1.0);
  let wp = hp.xyz / hp.w;
  let fq = F.invViewProj * vec4f(ndc, 1.0, 1.0);
  let eye = F.camPos.xyz;
  let rd = normalize(fq.xyz / fq.w - eye);
  let dxw = dpdx(wp);
  let dyw = dpdy(wp);
  let t = F.camPos.w;
  let isBg = d >= 0.9999999;
  let s = select(distance(eye, wp), 1e5, isBg);
  let sig = U.sig.rgb;
  let L = normalize(F.sunDir.xyz);
  let Ly = max(L.y, 0.25);
  var col = sampleOpaque(uv);
  if (!isBg) {
    var N = cross(dyw, dxw);
    N = select(vec3f(0.0, 1.0, 0.0), normalize(N), dot(N, N) > 1e-14);
    if (dot(N, rd) > 0.0) { N = -N; }
    let dv = max(U.sig.w - wp.y, 0.0);
    if (U.fx.x > 0.0) {
      let sp = wp.xz + L.xz * dv / Ly;
      let ca = uwCaustic(sp * U.fx2.y, t);
      let lit = uwSun(wp + N * 0.03);
      col *= 1.0 + ca * U.fx.x * lit * sat(N.y * 1.3) * exp(-sig.g * dv * 0.3) * (1.0 - smoothstep(6.0, 14.0, s));
    }
    // the light that reaches the deep parts is dimmer and bluer
    col *= exp(-sig * max(U.hi.w - wp.y, 0.0) * U.fx2.x);
  }
  // march the view ray: absorption + height-dependent in-scatter + shafts from the surface pattern
  var tMax = min(s, U.shc.w);
  var surfHit = false;
  if (U.fx2.w > 0.5 && rd.y > 0.0) {
    let ts = (U.sig.w - eye.y) / rd.y;
    if (ts < tMax) { tMax = ts; surfHit = true; }
  }
  let jit = ign(fc);
  let phase = 0.3 + 0.9 * smoothstep(-0.25, 0.85, dot(rd, L));   // forward scattering: shafts glow toward the sun
  var Tp = vec3f(1.0);
  var Lin = vec3f(0.0);
  for (var i = 0; i < 24; i++) {
    let a1 = f32(i + 1) / 24.0;
    let am = (f32(i) + jit) / 24.0;
    let t1 = tMax * a1 * a1;
    let tm = tMax * am * am;
    let q = eye + rd * tm;
    var S = uwScat(q.y, rd.y);
    if (U.fx.y > 0.0) {
      let k = max(U.sig.w - q.y, 0.0) / Ly;
      let pat = uwShaft((q.xz + L.xz * k) * U.fx.z, t);
      S += U.shc.rgb * pat * uwSun(q) * exp(-sig * k * 0.35) * U.fx.y * (1.0 - smoothstep(12.0, 30.0, tm)) * phase * smoothstep(U.hi.w - 1.2, U.hi.w + 1.2, q.y);
    }
    let Tn = exp(-sig * t1);
    Lin += S * (Tp - Tn);
    Tp = Tn;
  }
  var c = vec3f(0.0);
  if (surfHit) {
    c = Lin + uwSurface(rd, eye + rd * tMax, t) * Tp;
  } else if (isBg || s > tMax) {
    c = Lin + uwScat(eye.y + rd.y * tMax, rd.y) * Tp;
  } else {
    c = col * Tp + Lin;
  }
  // distant glows somewhere in the water
  let ng = i32(U.fx2.z);
  let sg = dot(sig, vec3f(0.333));
  for (var i = 0; i < ${MAX_GLOWS}; i++) {
    if (i >= ng) { break; }
    let g = U.glows[i * 2];
    let gc = U.glows[i * 2 + 1].rgb;
    let q = g.xyz - eye;
    let tq = clamp(dot(q, rd), 0.0, s);
    let pr = length(q - rd * tq) / g.w;
    c += gc * (exp(-pr * pr) * 1.4 + 0.3 * exp(-pr * 1.4)) * exp(-sg * tq * 0.45);
  }
  // tap pulse: a shell of lit plankton expanding through the water
  let segL = min(s, 30.0);
  for (var i = 0; i < 4; i++) {
    let pp = U.pulse[i];
    if (pp.w < 0.0) { continue; }
    let r = pp.w * U.pcol.w;
    let fade = exp(-pp.w * 0.5) * smoothstep(0.0, 0.1, pp.w);
    let oc = eye - pp.xyz;
    let b = dot(oc, rd);
    let cc = dot(oc, oc) - r * r;
    let h = b * b - cc;
    if (h <= 0.0) { continue; }
    let sq = sqrt(h);
    for (var k = 0; k < 2; k++) {
      let tt = -b + select(-sq, sq, k == 1);
      if (tt > 0.0 && tt < segL) {
        let hq = eye + rd * tt;
        let nn = (hq - pp.xyz) / max(r, 1e-3);
        let graze = 1.0 / max(abs(dot(nn, rd)), 0.5);
        let spark = pow(uwN3(hq * 30.0 + vec3f(pp.w * 0.6)), 8.0) * 10.0;
        let patchy = smoothstep(0.35, 0.7, uwN3(hq * 4.5 + vec3f(3.0)));
        c += U.pcol.rgb * fade * (0.004 + spark * 0.35 * patchy) * graze * exp(-sig * tt) * 0.6;
      }
    }
  }
  return vec4f(c, 1.0);
}
`;

// plankton / motes in a box that travels with the eye, and drifting lanterns (deep)
const GLOW_WGSL = /* wgsl */`
struct POut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) q: vec2f,
  @location(2) k: vec3f,   // kind, phase, fade
};
@vertex fn vs_speck(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> POut {
  var o: POut;
  let t = F.camPos.w;
  let B = U.spk.w;
  let eye = F.camPos.xyz;
  let ph = col.z * 6.2831853;
  let sp = U.spk.z * select(1.0, -0.4, col.x > 0.5 && U.spk.z < 0.0) * (0.6 + 0.8 * p.x);
  let drift = vec3f(0.05 * sin(t * 0.21 + ph) + t * 0.012, t * sp, 0.05 * cos(t * 0.17 + ph * 1.3));
  // a cell of size B around the eye, the field wraps as the eye moves (centred a little ahead of it)
  let ahead = vec3f(F.view[0][2], F.view[1][2], F.view[2][2]) * (-0.3 * B);
  let ctr = eye + ahead;
  let rel = fract(p + (drift - ctr) / B) - vec3f(0.5);
  let center = ctr + rel * B;
  let right = vec3f(F.view[0][0], F.view[1][0], F.view[2][0]);
  let up = vec3f(F.view[0][1], F.view[1][1], F.view[2][1]);
  let w = center + (right * uv.x + up * uv.y) * col.y * U.spkC.w;
  o.pos = F.viewProj * vec4f(w, 1.0);
  o.wp = center;
  o.q = uv;
  let dE = distance(center, eye);
  let fade = (1.0 - smoothstep(0.36, 0.5, length(rel))) * smoothstep(0.12, 0.4, dE);
  o.k = vec3f(col.x, col.z, fade);
  return o;
}
@fragment fn fs_speck(v: POut) -> @location(0) vec4f {
  let r2 = dot(v.q, v.q);
  if (r2 > 1.0) { discard; }
  let soft = exp(-r2 * 4.0);
  let t = F.camPos.w;
  var c = vec3f(0.0);
  if (v.k.x < 0.5) {
    c = U.spkC.rgb * U.spk.x * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.6 + vec3f(0.4));
  } else {
    let tw = 0.25 + 0.75 * pow(0.5 + 0.5 * sin(t * (0.9 + v.k.y * 1.7) + v.k.y * 40.0), 3.0);
    c = U.spkG.rgb * tw * U.spk.y;
  }
  // plankton lights up as a tap pulse passes
  var pl = 0.0;
  for (var i = 0; i < 4; i++) {
    let pp = U.pulse[i];
    if (pp.w < 0.0) { continue; }
    let r = pp.w * U.pcol.w;
    let dd = distance(v.wp, pp.xyz);
    pl += exp(-pow((dd - r) / 0.18, 2.0)) * exp(-pp.w * 0.5) * smoothstep(0.0, 0.1, pp.w);
  }
  c += U.pcol.rgb * pl * select(0.6, 2.5, v.k.x > 0.5);
  return vec4f(c * soft * v.k.z * uwTrans(distance(v.wp, F.camPos.xyz)), 0.0);
}

struct LOut {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f,
  @location(1) wp: vec3f,
  @location(2) @interpolate(flat) id: u32,
};
@vertex fn vs_lant(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> LOut {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let L = U.lant[ii * 2u];
  let q = corners[vi];
  let right = vec3f(F.view[0][0], F.view[1][0], F.view[2][0]);
  let up = vec3f(F.view[0][1], F.view[1][1], F.view[2][1]);
  let w = L.xyz + (right * q.x + up * q.y) * L.w * 9.0;
  var o: LOut;
  o.q = q;
  o.wp = L.xyz;
  o.id = ii;
  o.pos = F.viewProj * vec4f(w, 1.0);
  if (L.w <= 0.0) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); }
  return o;
}
@fragment fn fs_lant(v: LOut) -> @location(0) vec4f {
  let C = U.lant[v.id * 2u + 1u];
  let t = F.camPos.w;
  let r = length(v.q);
  if (r > 1.0) { discard; }
  let fl = 0.8 + 0.2 * sin(t * 2.3 + C.w * 17.0) + 0.1 * sin(t * 5.1 + C.w * 7.0);
  let core = exp(-pow(r * 9.0, 2.0)) * 7.0;
  let halo = exp(-r * r * 14.0) * 0.5 + exp(-r * 5.0) * 0.08;
  var thr = 0.0;
  for (var k = 0; k < 3; k++) {
    let x0 = (f32(k) - 1.0) * 0.045 + 0.02 * sin(t * 0.9 + f32(k) * 2.0 + v.q.y * 6.0);
    thr += exp(-pow((v.q.x - x0) * 90.0, 2.0)) * smoothstep(0.02, -0.12, v.q.y) * smoothstep(-0.95, -0.4, v.q.y) * 0.5;
  }
  let c = C.rgb * (core + halo + thr) * fl;
  return vec4f(c * uwTrans(distance(v.wp, F.camPos.xyz)) * (1.0 - smoothstep(0.85, 1.0, r)), 0.0);
}
`;

// ───────────────────────────── createAlienOceanWide ─────────────────────────────
export function createAlienOceanWide(engine, scene, opts = {}) {
  const kind = WIDE[opts.kind] ? opts.kind : 'mid';
  const K = WIDE[kind];
  const seed = opts.seed ?? 23, glowK = opts.glow ?? 1, detail = opts.detail ?? 1;
  const t0 = performance.now();
  const items = [], lights = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const addLight = (o) => {
    if (scene.lights.length >= 8) { console.warn('[alien-ocean-wide] light limit reached'); return null; }
    const l = scene.addLight(o); lights.push(l); return l;
  };
  if (opts.environment !== false) scene.setEnvironment(K.env);

  // ── static geometry ──
  const B = kind === 'shallow' ? buildShallow(seed, detail) : kind === 'deep' ? buildDeep(seed, detail) : buildMid(seed, detail);
  for (const e of B.engine) add(e.mesh, e.mat);
  const lifeMesh = B.life.build();
  const fishMeshes = [buildKiteFish(), buildBulbFish(), buildDartFish(), buildDrifter(), null];
  fishMeshes[4] = fishMeshes[3];
  const sk = K.specks, nSpk = opts.specks ?? 1;
  const speckMesh = buildSpecks(seed + 77, Math.round(sk.nDull * nSpk), Math.round(sk.nGlow * nSpk));
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = B.shadowFit;
  const vcount = (m) => m.positions.length / 3;
  const stats = {
    buildMs: 0, vertices: 0, terrain: B.engine.reduce((s, e) => s + vcount(e.mesh), 0), life: vcount(lifeMesh), specks: vcount(speckMesh),
    triangles: (B.engine.reduce((s, e) => s + e.mesh.indices.length, 0) + lifeMesh.indices.length) / 3,
  };
  stats.vertices = stats.terrain + stats.life + stats.specks + fishMeshes.slice(0, 4).reduce((s, m) => s + vcount(m), 0);

  // ── lights ──
  for (const L of B.lights) { const l = addLight({ ...L, intensity: L.intensity * glowK }); if (l) l._base = L.intensity * glowK; }
  const lanterns = (B.lanterns || []).slice(0, MAX_LANT).map((L, i) => ({ ...L, p: L.home.slice(), ph: i * 1.37 + 0.2, col: lin(L.col),
    light: L.light ? addLight({ type: 'point', position: L.home.slice(), color: L.col, intensity: 1.1 * glowK, radius: 1.4, size: 0.05, haze: 0.45, hazeRadius: 0.3 }) : null }));
  const pulseLight = K.pulse > 0 ? addLight({ type: 'point', position: [0, 0.5, -2], color: K.pulseCol, intensity: 0, radius: 2, size: 0.08, haze: 0.6, hazeRadius: 0.6 }) : null;

  // ── fish: drifters on slow loops, schools on paths with per-fish offsets ──
  const rng = E.makeNoise(seed + 13).rand, wn = E.makeNoise(seed + 19);
  const fish = [];
  const dc = B.driftCol || { ca: '#4C3C84', cb: '#7CF6FF' };
  for (const d of B.drifters || []) fish.push({ species: d.species ?? 3, drift: d, p: d.c.slice(), h: [1, 0, 0], ph: rng() * 6.28, s: d.size, ca: lin(d.ca || dc.ca), cb: lin(d.cb || dc.cb), hgt: 1, tone: 0.9 + 0.2 * rng(), off: [0, 0, 0], fear: 0 });
  for (const sc of B.schools || []) {
    const nn = Math.round(sc.n * (opts.fish ?? 1));
    for (let i = 0; i < nn && fish.length < MAX_FISH; i++) {
      fish.push({ species: sc.species, school: sc, p: sc.c.slice(), h: [1, 0, 0], ph: rng() * 6.28, s: sc.size * (0.8 + 0.4 * rng()), ca: lin(sc.ca), cb: lin(sc.cb), hgt: 1, tone: 0.85 + 0.3 * rng(),
        off: [(rng() - 0.5) * (sc.spread ? sc.spread[0] : 0.5), (rng() - 0.5) * (sc.spread ? sc.spread[1] : 0.22), (rng() - 0.5) * (sc.spread ? sc.spread[2] : 0.4)], k: rng() * 100, fear: 0, push: [0, 0, 0] });
    }
  }
  fish.sort((a, b) => a.species - b.species);
  const loopAt = (c, r, w, ph, t) => [c[0] + r[0] * Math.cos(w * t + ph), c[1] + r[1] * Math.sin(w * 0.73 * t + ph * 1.7), c[2] + r[2] * Math.sin(w * t + ph)];
  const stepFish = (t, dt) => {
    for (const f of fish) {
      let np;
      if (f.drift) {
        const d = f.drift;
        np = loopAt(d.c, d.r, d.w, d.ph, t);
      } else {
        const sc = f.school, ctr = loopAt(sc.c, sc.r, sc.w, sc.ph || 0, t);
        const o = f.off, k = f.k;
        np = [ctr[0] + o[0] + 0.06 * wn.simplex2(k, t * 0.4), ctr[1] + o[1] + 0.03 * wn.simplex2(k + 9, t * 0.35), ctr[2] + o[2] + 0.06 * wn.simplex2(k + 21, t * 0.4)];
        // scatter from a fresh pulse, then drift back into formation
        for (const p of pulses) {
          const age = t - p.t0;
          if (age > 2.5) continue;
          const dx = f.p[0] - p.p[0], dy = f.p[1] - p.p[1], dz = f.p[2] - p.p[2], dd = Math.hypot(dx, dy, dz) || 1e-3;
          if (dd < 1.4) { const kk = (1 - dd / 1.4) * Math.exp(-age * 1.5) * 2.2 * dt; f.push[0] += dx / dd * kk; f.push[1] += dy / dd * kk * 0.5; f.push[2] += dz / dd * kk; }
        }
        const dmp = Math.exp(-dt * 0.6);
        f.push = f.push.map((v) => v * dmp);
        np = V.add(np, f.push);
        if (B.ground) { const g = B.ground(np[0], np[2]); if (g > -1e8) np[1] = Math.max(np[1], g + 0.08); }
      }
      const v = V.sub(np, f.p), sp = V.len(v) / Math.max(dt, 1e-4);
      if (sp > 1e-4) {
        const hv = V.norm([v[0], v[1] * (f.drift ? 0.3 : 0.8), v[2]]), k = 1 - Math.exp(-dt * (f.drift ? 1.5 : 6));
        f.h = V.norm([f.h[0] + (hv[0] - f.h[0]) * k, f.h[1] + (hv[1] - f.h[1]) * k, f.h[2] + (hv[2] - f.h[2]) * k]);
      }
      f.p = np;
      f.ph += dt * (f.drift ? 1.4 + sp * 6 : 7 + sp * 40);
    }
  };

  // ── bubbles (shallow vents / lantern-tree bulbs) ──
  const bubbles = [];
  const vents = (B.vents || []).map((p, k) => ({ p, next: 0, gap: 0.9 + 0.5 * k }));
  const surfY = K.vol.surfY;
  const emit = (p, n, spread, rMin, rMax) => {
    for (let i = 0; i < n; i++) {
      if (bubbles.length >= MAX_BUB) bubbles.shift();
      bubbles.push({ p: [p[0] + (rng() - 0.5) * spread, p[1] + rng() * spread * 0.5, p[2] + (rng() - 0.5) * spread], r: rMin + (rMax - rMin) * rng() ** 2, ph: rng() * 6.28, vy: 0, y0: p[1] });
    }
  };
  const stepBubbles = (t, dt) => {
    for (const v of vents) if (t > v.next) { emit(v.p, 1, 0.02, 0.005, 0.012); v.next = t + v.gap * (0.6 + 0.8 * rng()); }
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i], term = 0.18 + b.r * 18;
      b.vy += (term - b.vy) * Math.min(1, dt * 3);
      b.p[1] += b.vy * dt;
      b.p[0] += Math.sin(t * 5 + b.ph) * b.r * 12 * dt;
      b.p[2] += Math.cos(t * 4.3 + b.ph) * b.r * 12 * dt;
      if (b.p[1] > Math.min(surfY - 0.02 - b.r, b.y0 + 5)) bubbles.splice(i, 1);
    }
  };

  // ── tap pulses ──
  const pulses = [];
  const PULSE_LIFE = 7, PULSE_SPEED = 0.75;

  // ── the giant (deep): a far shape slowly passing behind everything ──
  const giant = B.giant ? B.giant() : null;

  // ── GPU resources ──
  const dev = engine.device, S = GPUShaderStage;
  const uData = new Float32Array(U_FLOATS);
  const uBuf = dev.createBuffer({ label: 'alien-ocean-wide-water', size: uData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const lFloats = 16 + 32 + 16 + MAX_FISH * 16 + MAX_BUB * 4;
  const lData = new Float32Array(lFloats);
  const lBuf = dev.createBuffer({ label: 'alien-ocean-wide-life', size: lFloats * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const W = { ...K.vol, ...(opts.vol || {}) };   // opts.vol: tuning overrides for the water
  const OFF_PULSE = 48, OFF_GLOW = OFF_PULSE + 16, OFF_LANT = OFF_GLOW + MAX_GLOWS * 8;
  const glowsAt = (t) => (B.glowsAt ? B.glowsAt(t) : B.glows || []);
  const writeU = (t) => {
    const d = uData;
    d.fill(0);
    const glows = glowsAt(t).slice(0, MAX_GLOWS);
    d.set([...W.sigma, W.surfY, ...lin(W.hi), W.refY, ...lin(W.mid), W.fall, ...lin(W.lo), W.down, W.caustics, W.shafts, W.shaftScale, W.up,
      W.sink, W.causticScale, glows.length, W.surface ? 1 : 0, ...lin(W.shaftCol), W.march, ...lin(K.pulseCol), PULSE_SPEED,
      sk.dull, sk.glow * glowK, sk.drift, sk.box, ...lin(sk.dullCol), sk.size, ...lin(sk.glowCol), lanterns.length, giant ? 1 : 0, 0, 0, 0], 0);
    for (let i = 0; i < 4; i++) { const p = pulses[i]; d.set(p ? [...p.p, Math.max(0, t - p.t0)] : [0, 0, 0, -1], OFF_PULSE + i * 4); }
    glows.forEach((g, i) => d.set([...g.p, g.r, ...g.col, 0], OFF_GLOW + i * 8));
    lanterns.forEach((L, i) => d.set([...L.p, L.size, ...mul3(L.col, glowK), L.ph], OFF_LANT + i * 8));
    dev.queue.writeBuffer(uBuf, 0, d);
  };
  const SURGE = V.norm([0.62, 0, 0.78]);
  const gcols = K.glowCols.map(lin);
  const writeL = (t) => {
    const d = lData;
    d.fill(0);
    d.set([K.sway, 1.0, SURGE[0], SURGE[2], fish.length, 0.07, bubbles.length, 0, K.glow * glowK, (K.vein || 0) * glowK, K.veinFreq || 6, K.pulse, ...lin(K.pulseCol), PULSE_SPEED], 0);
    gcols.forEach((c, i) => d.set([...c, 0], 16 + i * 4));
    for (let i = 0; i < 4; i++) { const p = pulses[i]; d.set(p ? [...p.p, Math.max(0, t - p.t0)] : [0, 0, 0, -1], 48 + i * 4); }
    fish.forEach((f, i) => {
      d.set([f.p[0], f.p[1], f.p[2], f.s, f.h[0], f.h[1], f.h[2], f.ph, f.ca[0] * f.tone, f.ca[1] * f.tone, f.ca[2] * f.tone, f.species, f.cb[0], f.cb[1], f.cb[2], f.hgt], 64 + i * 16);
    });
    const bo = 64 + MAX_FISH * 16;
    bubbles.forEach((b, i) => d.set([b.p[0], b.p[1], b.p[2], b.r], bo + i * 4));
    dev.queue.writeBuffer(lBuf, 0, d);
  };
  stepFish(0, 1 / 60); writeU(0); writeL(0);

  const uLayout = dev.createBindGroupLayout({ label: 'alien-ocean-wide-water', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const lLayout = dev.createBindGroupLayout({ label: 'alien-ocean-wide-life', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const uBG = dev.createBindGroup({ layout: uLayout, entries: [{ binding: 0, resource: { buffer: uBuf } }] });
  const lBG = dev.createBindGroup({ layout: lLayout, entries: [{ binding: 0, resource: { buffer: lBuf } }] });

  let pipes = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('alien-ocean-wide: ' + m); console.error('[alien-ocean-wide] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[alien-ocean-wide] ' + s); }
    return bad ? null : mod;
  };
  const ready = (async () => {
    const [mV, mG, mL, mS] = await Promise.all([
      compile('aow-vol', E.WGSL.frame + E.WGSL.trans + COMMON_WGSL + VOL_WGSL),
      compile('aow-glow', E.WGSL.frame + E.WGSL.trans + COMMON_WGSL + GLOW_WGSL),
      compile('aow-life', E.WGSL.frame + LIFE_WGSL),
      compile('aow-shadow', E.WGSL.frameStruct + /* wgsl */`
@vertex fn vs_sh(@location(0) p: vec3f) -> @builtin(position) vec4f { return F.lightViewProj * vec4f(p, 1.0); }`),
    ]);
    if (!mV || !mG || !mL || !mS) return false;
    const color = engine.formats.color, ms = { count: engine.formats.sampleCount }, depth = engine.formats.depth;
    const vbuf = [E.VERTEX_LAYOUT];
    const tPL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, uLayout, engine.layouts.trans] });
    const lPL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lLayout] });
    const shPL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.shadowFrame] });
    const premul = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const additive = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const roDepth = { format: depth, depthWriteEnabled: false, depthCompare: 'less' };
    const wrDepth = { format: depth, depthWriteEnabled: true, depthCompare: 'less' };
    const mk = (label, layout, mod, entry, { noBuf = false, blend = null, dep = wrDepth, cull = 'none' } = {}) => dev.createRenderPipelineAsync({ label, layout,
      vertex: { module: mod, entryPoint: 'vs_' + entry, buffers: noBuf ? [] : vbuf },
      fragment: { module: mod, entryPoint: 'fs_' + entry, targets: [{ format: color, ...(blend ? { blend } : {}) }] },
      primitive: { cullMode: cull }, depthStencil: dep, multisample: ms });
    dev.pushErrorScope('validation');
    let out = null;
    try {
      const [vol, speck, lant, lifeP, fishP, bub, shadow] = await Promise.all([
        mk('aow-vol', tPL, mV, 'vol', { noBuf: true, dep: { format: depth, depthWriteEnabled: false, depthCompare: 'always' } }),
        mk('aow-speck', tPL, mG, 'speck', { dep: roDepth, blend: additive }),
        mk('aow-lant', tPL, mG, 'lant', { dep: roDepth, blend: additive, noBuf: true }),
        mk('aow-life', lPL, mL, 'life'),
        mk('aow-fish', lPL, mL, 'fish'),
        mk('aow-bubbles', lPL, mL, 'bub', { noBuf: true, blend: premul, dep: roDepth }),
        dev.createRenderPipelineAsync({ label: 'aow-shadow', layout: shPL, vertex: { module: mS, entryPoint: 'vs_sh', buffers: [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
          primitive: { cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 } }),
      ]);
      out = { vol, speck, lant, life: lifeP, fish: fishP, bub, shadow };
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (!out || disposed) return false;
    pipes = out; scene.changed();
    return true;
  })();

  const draw = (p, mesh, inst = 1, first = 0) => { const g = engine.upload(mesh); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count, inst, 0, 0, first); };
  const prevShadow = scene.onShadow, prevOpaque = scene.onOpaque, prevTrans = scene.onTransparent;
  const onShadow = (ctx) => {
    if (prevShadow) prevShadow(ctx);
    if (!pipes || disposed) return;
    ctx.pass.setPipeline(pipes.shadow); ctx.pass.setBindGroup(0, ctx.bindGroups.shadowFrame);
    draw(ctx.pass, lifeMesh);
  };
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, lBG);
    p.setPipeline(pipes.life); draw(p, lifeMesh);
    if (fish.length) {
      p.setPipeline(pipes.fish);
      let i = 0;
      while (i < fish.length) {
        const sp = fish[i].species; let j = i;
        while (j < fish.length && fish[j].species === sp) j++;
        draw(p, fishMeshes[Math.min(4, sp)], j - i, i);
        i = j;
      }
    }
    if (bubbles.length) { p.setPipeline(pipes.bub); p.draw(6, bubbles.length); }
  };
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, uBG); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setPipeline(pipes.vol); p.draw(3);
    p.setPipeline(pipes.speck); draw(p, speckMesh);
    if (lanterns.length) { p.setPipeline(pipes.lant); p.draw(6, lanterns.length); }
  };
  scene.onShadow = onShadow; scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;

  // ── per-frame ──
  let lastT = null, simT = 0;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    let rem = Math.min(Math.max(dt, 0), 0.25);
    while (rem > 1e-6) {
      const h = Math.min(rem, 1 / 30);
      simT += h;
      stepFish(simT, h);
      stepBubbles(simT, h);
      if (giant) giant.step(simT, h);
      rem -= h;
    }
    for (let i = pulses.length - 1; i >= 0; i--) if (simT - pulses[i].t0 > PULSE_LIFE) pulses.splice(i, 1);
    if (pulseLight) {
      const p = pulses[pulses.length - 1];
      if (p) {
        const age = simT - p.t0;
        pulseLight.position = p.p.slice();
        pulseLight.intensity = 2.6 * K.pulse * Math.exp(-age * 0.6) * sm(0, 0.1, age);
        pulseLight.radius = Math.min(3.2, 0.6 + age * PULSE_SPEED * 1.3);
      } else pulseLight.intensity = 0;
    }
    lanterns.forEach((L) => {
      const ph = L.ph;
      L.p = [L.home[0] + 0.3 * Math.sin(simT * 0.05 + ph) + 0.08 * Math.sin(simT * 0.17 + ph * 2), L.home[1] + 0.15 * Math.sin(simT * 0.04 + ph * 1.7), L.home[2] + 0.3 * Math.cos(simT * 0.045 + ph * 1.3)];
      if (L.light) { L.light.position = L.p.slice(); L.light.intensity = 1.1 * glowK * (0.8 + 0.2 * Math.sin(simT * 2.3 + ph * 17)); }
    });
    for (const l of lights) if (l && l._base != null) l.intensity = l._base * (0.85 + 0.15 * Math.sin(simT * 0.9 + l.position[0] * 7));
    writeU(simT); writeL(simT);
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: a tap sends a pulse of light from the first thing the ray meets (or into the open water) ──
  const pickRay = (e, vp) => {
    let r;
    const cr = engine.canvas ? engine.canvas.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr.width, h: cr.height }; r = { left: cr.left + q.x, top: cr.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    const a = M4.transformPoint(m, [x, y, 0]), b = M4.transformPoint(m, [x, y, 1]);
    return { o: a, d: V.norm(V.sub(b, a)) };
  };
  const pulseAt = (p) => {
    pulses.push({ p: p.slice(), t0: simT });
    if (pulses.length > 4) pulses.shift();
    if (giant) giant.attract(p, simT);
    scene.changed();
  };
  const onPointer = (e, vp) => {
    if (disposed || !vp || e.type !== 'pointerdown') return false;
    const ray = pickRay(e, vp); if (!ray) return false;
    const { o, d } = ray;
    let hit = null;
    for (let s = 0.1; s < 14 && !hit; s += 0.025 + s * 0.01) {
      const p = V.add(o, V.scale(d, s));
      const g = B.ground ? B.ground(p[0], p[2]) : -1e9;
      if (g > -1e8 && p[1] < g) hit = V.add(o, V.scale(d, s - 0.03));
      else for (const ob of B.obstacles) if (Math.hypot(p[0] - ob[0], p[1] - ob[1], p[2] - ob[2]) < ob[3] * 0.85) { hit = V.add(o, V.scale(d, s - 0.03)); break; }
    }
    const at = hit || V.add(o, V.scale(d, 3.6));
    if (kind === 'shallow') emit(at, 40, 0.1, 0.008, 0.03);
    pulseAt(at);
    vp.invalidate?.();
    return !!opts.capturePointer;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) if (l) scene.removeLight(l);
    if (scene.onShadow === onShadow) scene.onShadow = prevShadow || null;
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    scene.shadow.fit = prevFit;
    uBuf.destroy(); lBuf.destroy();
    const cache = engine._meshes;
    for (const m of new Set([lifeMesh, speckMesh, ...fishMeshes, ...items.map((it) => it.mesh)])) {
      const g = cache && cache.get && cache.get(m);
      if (g) { g.vb.destroy(); g.ib.destroy(); cache.delete(m); }
    }
    scene.changed();
  };
  stats.buildMs = Math.round(performance.now() - t0);
  return { update, onPointer, pulseAt, dispose, ready, stats, camera: { ...ALIEN_OCEAN_WIDE_CAMERAS[kind] }, grade: { ...ALIEN_OCEAN_WIDE_GRADES[kind] }, kind, items, lights, fish, pulses, bubbles };
}

function buildShallow(seed, detail) {
  const n = E.makeNoise(seed), rnd = E.makeNoise(seed + 5).rand;
  const cam = ALIEN_OCEAN_WIDE_CAMERAS.shallow, eye = camEye(cam);
  const dist = (x, z) => Math.hypot(x - eye[0], z - eye[2]);
  // white sand in long dunes; a clear avenue runs from our feet into the haze between two kelp forests
  const avenue = (z) => 0.35 * Math.sin(z * 0.12 + 0.4) - 0.2;
  const H = (x, z) => {
    const ripple = 0.006 * Math.sin((x * 0.8 - z * 0.6) * 22 + 2.2 * n.fbm2(x * 1.5, z * 1.5, { octaves: 2 }));
    let h = 0.08 * n.fbm2(x * 0.35, z * 0.35, { octaves: 3 }) + 0.22 * Math.max(0, n.fbm2(x * 0.18 + 3, z * 0.12, { octaves: 2 })) + ripple;
    h += 0.25 * sm(1.2, 5, Math.abs(x - avenue(z)));                     // the forests stand on gentle banks
    h -= 0.35 * sm(-6, -30, z);                                           // the floor falls away slowly into the distance
    return h;
  };
  const life = new Geo(), rockG = new Geo(), obstacles = [], lights = [], occ = [], taken = [];
  const free = (x, z, r) => !taken.some((o) => Math.hypot(o[0] - x, o[1] - z) < r + o[2]);
  // pale alien rocks
  const bone = lin('#DCD8E4'), crust = lin('#8C5CC0'), lich = lin('#3FBFA4');
  const ROCKS = [[0.7, -2.6, 0.32, 0.24, 0.26, 0.3], [-1.3, -1.2, 0.22, 0.16, 0.2, 1.2], [1.9, -1.0, 0.18, 0.13, 0.16, 2], [-0.4, -6.5, 0.5, 0.35, 0.4, 0.7], [2.6, -8, 0.6, 0.45, 0.5, 2.5], [-3.2, -10, 0.7, 0.5, 0.6, 1.4]];
  const rockList = ROCKS.map(([x, z, rx, ry, rz, rot], i) => ({ x, z, y: H(x, z) + ry * 0.3, rx, ry, rz, rot, k: i * 3.7, detail: 4 }));
  rockBlobs(rockG, rockList, E.makeNoise(seed + 41), (p, nn, d) => {
    const up = cl(nn[1] * 1.3);
    let c = mix3(bone, crust, sm(0.0, 0.35, n.fbm3(p[0] * 6, p[1] * 6, p[2] * 6, { octaves: 3 })) * (0.4 + 0.6 * up));
    c = mix3(c, lich, sm(0.15, 0.5, n.fbm3(p[0] * 5 - 4, p[1] * 5, p[2] * 5, { octaves: 2 })) * up * 0.7);
    return mul3(c, 0.6 + 0.4 * sm(-0.12, 0.05, d));
  }, null, null);
  for (const r of rockList) { taken.push([r.x, r.z, Math.max(r.rx, r.rz) + 0.05]); occ.push({ x: r.x, z: r.z, r: Math.max(r.rx, r.rz) * 1.1, ao: 0.35 }); obstacles.push([r.x, r.y, r.z, Math.max(r.rx, r.ry, r.rz)]); }
  // ribbon-kelp forests on both sides of the avenue, receding into the haze (taller and sparser far away)
  const KC = [[lin('#1FA890'), lin('#A8FFE6'), 5], [lin('#6E50D8'), lin('#FFB0F0'), 1], [lin('#7FAE2A'), lin('#EEFF9A'), 2]];
  for (let k = 0; k < 260; k++) {
    const z = 0.3 - Math.pow(rnd(), 1.4) * 34, far = dist(0, z);
    const side = rnd() < 0.5 ? -1 : 1, x = avenue(z) + side * (0.9 + far * 0.08 + rnd() * (1.2 + far * 0.55));
    if (!free(x, z, 0.06 + far * 0.01)) continue;
    const c = KC[(side > 0 ? (z < -8 ? 1 : 0) : (rnd() < 0.3 ? 2 : 0)) % 3];
    const h = (1.5 + rnd() * 0.9) * (1 + far * 0.012), y = H(x, z);
    const sp = ribbonKelp(life, x, y, z, Math.min(h, 2.45 - y), (0.04 + rnd() * 0.025) * (1 + far * 0.02), rnd, jit(c[0], rnd), c[1], c[2]);
    if (far < 6) for (let i = 0; i < sp.length; i += 12) obstacles.push([sp[i][0], sp[i][1], sp[i][2], 0.07]);
    taken.push([x, z, 0.06]); occ.push({ x, z, r: 0.07, ao: 0.25 });
  }
  // glowing pod clusters (two get a soft light), fans, coral-like growths, tufts
  const PODS = [[0.25, -1.9, 7, '#E6D8FF', '#5CF0FF', 0], [-0.75, -2.6, 5, '#FFE0F4', '#FF5CCB', 1], [1.15, -3.6, 5, '#E8FFE0', '#B4FF5A', 2], [-0.3, -4.8, 4, '#FFF0D8', '#FFC25A', 3]];
  PODS.forEach(([cx, cz, k, skin, glo, gci], i) => {
    for (let j = 0; j < k * 3 && j < 40; j++) {
      const a = rnd() * 6.28, d = 0.2 * Math.sqrt(rnd()), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (!free(x, z, 0.035)) continue;
      const R = 0.035 + rnd() * 0.04;
      glowPod(life, x, H(x, z), z, R, R * (2.4 + rnd() * 1.2), rnd, lin(skin), lin(glo), gci, [(rnd() - 0.5) * 0.4, 0, (rnd() - 0.5) * 0.4]);
      taken.push([x, z, R]); obstacles.push([x, H(x, z) + R * 1.4, z, R * 1.6]);
    }
    occ.push({ x: cx, z: cz, r: 0.22, ao: 0.25 });
    if (i < 2) lights.push({ type: 'point', position: [cx, H(cx, cz) + 0.12, cz], color: glo, intensity: 0.6, radius: 1.0, size: 0.06 });
  });
  const fanCols = [['#E85A9A', '#FFD0E8', 1], ['#3A9AE0', '#B8F0FF', 0], ['#E0A030', '#FFF0B0', 3], ['#8A5AE0', '#E0C8FF', 4]];
  for (let k = 0; k < 40; k++) {
    const z = -0.7 - rnd() * 8, x = avenue(z) + (rnd() - 0.5) * 4.5;
    if (!free(x, z, 0.12)) continue;
    const fc = fanCols[Math.floor(rnd() * fanCols.length)];
    fanPlant(life, x, H(x, z), z, 0.14 + rnd() * 0.16, rnd, lin(fc[0]), lin(fc[1]), fc[2]);
    taken.push([x, z, 0.1]); occ.push({ x, z, r: 0.07, ao: 0.2 });
  }
  for (let k = 0; k < 18; k++) {
    const z = 0.4 - rnd() * 7, x = avenue(z) + (rnd() - 0.5) * 4;
    if (!free(x, z, 0.1)) continue;
    const y = H(x, z), r = rnd();
    if (r < 0.4) for (let j = 0; j < 4; j++) spiralHorn(life, x + (rnd() - 0.5) * 0.12, y, z + (rnd() - 0.5) * 0.12, 0.14 + rnd() * 0.18, 0.013 + rnd() * 0.008, rnd, lin('#F0E6C8'), lin('#FF7A5C'), 7);
    else if (r < 0.7) foamStack(life, x, y - 0.01, z, 0.14 + rnd() * 0.07, rnd, lin('#F6B8D8'), lin('#FFF4FA'), 1);
    else candelabra(life, x, y, z, 0.2 + rnd() * 0.12, rnd, lin('#4A7AD8'), lin('#BCE8FF'), 0);
    taken.push([x, z, 0.1]); occ.push({ x, z, r: 0.08, ao: 0.3 }); obstacles.push([x, y + 0.1, z, 0.12]);
  }
  for (let k = 0; k < 16; k++) { const z = 0.8 - rnd() * 5, x = (rnd() - 0.5) * 3.5; if (free(x, z, 0.06)) tendrils(life, x, H(x, z), z, 7, 0.07, rnd, lin('#C8FFF4'), 6, { r0: 0.004 }); }
  const sand = lin('#EEE8DA'), sandW = lin('#D8D0BE'), sandC = lin('#D8E6E6');
  const aoAt = (x, z) => { let a = 1; for (const o of occ) { const d = Math.hypot(x - o.x, z - o.z) / (o.r * 1.4 + 0.02); if (d < 1) a *= 1 - o.ao * (1 - d * d); } return Math.max(0.4, a); };
  const floor = buildPlateau({ H, edge: null, eye, rows: Math.round(280 * detail), cols: Math.round(260 * detail), col: (x, y, z) => {
    let c = mix3(sand, sandW, cl(0.4 + 0.5 * n.fbm2(x * 1.5 + 9, z * 1.5, { octaves: 2 })) * 0.6);
    c = mix3(c, sandC, sm(0.1, 0.5, n.fbm2(x * 0.7 - 5, z * 0.7)) * 0.35);
    c = mix3(c, lin('#9A84B8'), sm(0.72, 0.9, n.value2(x * 40, z * 40) * 0.5 + 0.5) * 0.4);
    return mul3(c, (0.95 + 0.06 * n.value2(x * 70, z * 70)) * aoAt(x, z));
  } });
  return {
    engine: [{ mesh: floor, mat: { color: '#FFFFFF', roughness: 0.92, castShadow: false } }, { mesh: rockG.build(), mat: { color: '#FFFFFF', roughness: 0.78, clearcoat: 0.06 } }],
    life, ground: H, obstacles, lights, eye,
    vents: PODS.map(([x, z]) => [x, H(x, z) + 0.06, z]),
    drifters: [{ c: [0.5, 1.15, -3.6], r: [0.8, 0.15, 0.6], w: 0.1, size: 0.16, ph: 0.4, species: 1, ca: '#FF8A5C', cb: '#5CF0FF' },
      { c: [-0.6, 0.7, -2.5], r: [0.6, 0.1, 0.5], w: -0.12, size: 0.14, ph: 2.4, species: 1, ca: '#FFB45C', cb: '#FF5CCB' },
      { c: [1.6, 0.9, -5.5], r: [0.9, 0.2, 0.7], w: 0.08, size: 0.17, ph: 4.4, species: 1, ca: '#FF8A5C', cb: '#B4FF5A' }],
    schools: [
      { species: 0, n: 24, ca: '#38E0FF', cb: '#FFE45A', size: 0.13, c: [0.1, 1.3, -3.2], r: [1.2, 0.2, 0.9], w: 0.14, spread: [0.9, 0.35, 0.7] },
      { species: 2, n: 22, ca: '#7A3AD8', cb: '#FF5CCB', size: 0.11, c: [-0.3, 0.8, -2.0], r: [0.8, 0.12, 0.5], w: -0.18, ph: 1.5, spread: [0.6, 0.25, 0.5] },
    ],
    glows: [], lanterns: [],
    shadowFit: { center: [0, 0.8, -3], radius: 5 },
  };
}

function buildDeep(seed, detail) {
  const n = E.makeNoise(seed), rnd = E.makeNoise(seed + 5).rand;
  const cam = ALIEN_OCEAN_WIDE_CAMERAS.deep, eye = camEye(cam);
  const life = new Geo(), obstacles = [], lights = [];
  const black = lin('#101318'), edgeC = lin('#222830');
  const rockCol = (p, v) => mul3(mix3(black, edgeC, sm(0.2, 0.7, n.fbm3(p[0] * 4, p[1] * 4, p[2] * 4, { octaves: 3 }))), 0.7 + 0.3 * sm(0.0, 0.3, v));
  // the ledge we hover over: a jutting black shelf in the foreground, its far lip a step ahead
  const ledge = { x: 0.05, y: -0.25, z: -1.35, rx: 1.7, ry: 0.3, rz: 1.25, rot: 0.15, k: 7.7, detail: 5, flatTop: 0.25 };
  rockBlobs(life, [ledge], E.makeNoise(seed + 41), (p) => rockCol(p, 0.5), (p) => pk(MAT.rock, 0, 0.3, 0.14, 0), null);
  obstacles.push([ledge.x, ledge.y, ledge.z, 1.2]);
  const ledgeTop = ledge.y + ledge.ry * 0.25 * 1.05;
  // spires rising from the void (built at the block's scale, then scaled up and placed)
  const SP = [[-1.7, -4.2, 2.4, 1.0], [1.9, -6.5, 2.0, 1.4], [-0.4, -10, 3.4, 2.2], [3.8, -12, 3.0, 2.6], [-4.2, -9, 2.6, 2.3], [1.0, -18, 4.5, 3.6], [-6, -20, 4, 4]];
  SP.forEach(([x, z, top, s], k) => {
    const h = (top + 14) / s, st = life.count;
    spire(life, 0, 0, h, 0.42, 0.06 + 0.05 * (k % 3), n, k * 5.1 + 1, (p, v) => rockCol(p, v), k % 2 ? 1 : 0);
    placeFrom(life, st, [x, -14, z], s, k * 1.3);
    for (let j = 0; j <= 6; j++) obstacles.push([x, -14 + (top + 14) * j / 6, z, 0.42 * s * (1 - j / 8)]);
  });
  // something made: a broken ring resting tilted on the ledge, one panel still faintly lit
  const rc = [0.55, ledgeTop + 0.16, -1.7], rr = 0.22, tilt = 0.55, arc = [];
  for (let i = 0; i <= 40; i++) { const a = -0.4 + i / 40 * Math.PI * 1.25, p = [Math.cos(a) * rr, Math.sin(a) * rr]; arc.push([rc[0] + p[0], rc[1] + p[1] * Math.cos(tilt), rc[2] + p[1] * Math.sin(tilt)]); }
  tube(life, arc, (s) => 0.026 * (1 + 0.25 * (Math.sin(s * 60) > 0.6 ? 1 : 0)), 8, () => lin('#2A2E36'), (s) => pk(MAT.ruin, 3, 0.1, s > 0.42 && s < 0.5 ? 1 : 0, 0), { tip: false });
  for (let k = 0; k < 3; k++) { const p0 = arc[Math.floor((k + 0.5) / 3 * 40)]; tube(life, [p0, V.lerp(p0, [rc[0], rc[1] - 0.05, rc[2]], 0.55)], () => 0.009, 5, () => lin('#30343C'), () => pk(MAT.ruin, 3, 0.2, 0, 0), { tip: true }); }
  obstacles.push([rc[0], rc[1], rc[2], 0.25]);
  // lures hanging from the ledge's far lip into the dark, glowing cysts and tufts on the spires
  for (let k = 0; k < 14; k++) {
    const a = -Math.PI * 0.95 + rnd() * Math.PI * 0.9, x = ledge.x + Math.cos(a) * ledge.rx * 0.85, z = ledge.z + Math.sin(a) * ledge.rz * 0.85;
    tendrils(life, x, ledge.y - 0.05, z, 1, 0.5 + rnd() * 1.0, rnd, lin('#3CF0FF'), k % 3 === 0 ? 7 : 0, { out: [0, 0, 0], hang: true, r0: 0.005 });
  }
  for (let k = 0; k < 40; k++) {
    const [x, z, top, s] = SP[k % 5], v = rnd(), y = -3 + v * (top + 2.5), a = rnd() * 6.28, R = 0.42 * s * (1 - (y + 14) / (top + 14) * 0.7) * 0.8;
    const p = [x + Math.cos(a) * R, y, z + Math.sin(a) * R];
    if (k % 2) glowPod(life, p[0], p[1], p[2], 0.025 + rnd() * 0.02, 0.05, rnd, lin('#1A2A30'), lin('#2EF2E0'), k % 4 === 1 ? 1 : 0, [Math.cos(a), 0, Math.sin(a)], 0);
    else tendrils(life, p[0], p[1], p[2], 4, 0.12 + rnd() * 0.1, rnd, lin('#8A5CFF'), 1, { out: [Math.cos(a) * 1.2, 0, Math.sin(a) * 1.2], r0: 0.004 });
  }
  for (let k = 0; k < 12; k++) { const a = rnd() * 6.28, d = Math.sqrt(rnd()), x = ledge.x + Math.cos(a) * d * ledge.rx * 0.7, z = ledge.z + Math.sin(a) * d * ledge.rz * 0.7; glowPod(life, x, ledgeTop - 0.01, z, 0.012 + rnd() * 0.012, 0.03, rnd, lin('#1A2A30'), lin('#2EF2E0'), 0); }
  lights.push({ type: 'point', position: [rc[0] - 0.1, rc[1] + 0.2, rc[2] + 0.25], color: '#2EF2E0', intensity: 0.6, radius: 1.3, size: 0.1 });
  lights.push({ type: 'point', position: [-1.2, 0.4, -4.0], color: '#8A5CFF', intensity: 0.6, radius: 1.4, size: 0.1 });
  const ground = (x, z) => { const dx = (x - ledge.x) / ledge.rx, dz = (z - ledge.z) / ledge.rz; return dx * dx + dz * dz < 0.8 ? ledgeTop : -1e9; };
  return {
    engine: [], life, ground, obstacles, lights, eye, vents: [],
    drifters: [
      { c: [0.4, 0.6, -3.8], r: [0.8, 0.2, 0.6], w: 0.06, size: 0.42, ph: 0.3, species: 4, ca: '#050608', cb: '#2EF2E0' },
      { c: [-0.9, -0.4, -6], r: [1.0, 0.3, 0.8], w: -0.05, size: 0.5, ph: 2.0, species: 4, ca: '#050608', cb: '#2EF2E0' },
      // the giant: an abyss drifter the size of a hill, slowly passing far away, only its lights read
      { c: [0, 3.2, -26], r: [16, 0.6, 2], w: 0.012, size: 14, ph: 1.38, species: 4, ca: '#020304', cb: '#6FD8FF' },
    ],
    schools: [],
    glowsAt: (t) => [
      { p: [-2.4, -6, -18], r: 2.8, col: mul3(lin('#1E6A9A'), 0.18 * (0.85 + 0.15 * Math.sin(t * 0.13))) },
      { p: [2.8, -5.5, -20], r: 2.6, col: mul3(lin('#1E5A9A'), 0.14) },
      ...[[3.2, -3.0, -15, 1.6, '#8A5CFF', 17, 9], [0.8, -7.0, -12, 1.0, '#56FF9A', 23, 15]].map(([x, y, z, r, c, per, off]) => {
        const u = ((t + off) % per) / per, flare = u < 0.25 ? Math.sin(u / 0.25 * Math.PI) ** 2 : 0;
        return { p: [x, y, z], r: r * (1 + 0.3 * flare), col: mul3(lin(c), 0.01 + 0.3 * flare) };
      }),
    ],
    lanterns: [
      { home: [0.75, 0.75, -3.0], col: '#5CF6FF', size: 0.03, light: true },
      { home: [-0.95, 0.35, -2.6], col: '#7A6CFF', size: 0.024, light: true },
      { home: [1.6, 1.3, -5.5], col: '#3CFFC0', size: 0.03, light: false },
      { home: [-1.9, 1.5, -7.5], col: '#FF7AE0', size: 0.028, light: false },
      { home: [0.1, -0.6, -4.5], col: '#4C9BFF', size: 0.02, light: false },
    ],
    shadowFit: { center: [0, 0, -2.5], radius: 4 },
  };
}

/** Internals for offline checks (no GPU needed). */
export const _alienOceanWideInternal = { WIDE, buildMid, buildShallow, buildDeep, makeEdge, buildPlateau, buildCliff, COMMON_WGSL, VOL_WGSL, GLOW_WGSL };
