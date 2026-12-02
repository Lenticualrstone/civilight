// Civilight 3D prototype — biome preset "해안" (coast).
// A rounded block of sea sitting straight on a soft contact shadow (no plinth): shore heightfield with a cut cross-section,
// rocks, a small pier, and a live height-field sea (CPU flux-form shallow-water sim, 128x96)
// drawn through the engine's transparent hook with screen-space refraction, depth absorption,
// Fresnel sky reflection, foam on crests and shallows, and caustics on the sea floor.
//
//   import { createCoast } from './scenes/coast.js';
//   const coast = createCoast(engine, scene, { palette: { water: '#1A6E78', sand: '#D9C6A3' } });
//   // pointer: coast.onPointer(pointerEvent, viewport) -> true when it hit the water
//   coast.dispose();
//
// createCoast wires scene.update (chained) unless opts.autoUpdate === false; then call coast.update(t, dt) yourself.
// The sea only animates while its viewport renders; make it live (engine.focus(vp)) for continuous motion.

import * as E from '../engine.js';

const V = E.vec3;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const COAST_DIMS = {
  // the diorama is a SHALLOW rounded-square block (square top and bottom with rounded corners), not a cube:
  // total height ≈ 0.23 × width (still water at 0.40, dunes top out at ~0.53 on a 2.3 wide footprint)
  slab: { width: 2.3, depth: 2.3, radius: 0.24 },   // footprint (square)
  base: 0.012,      // world y of the block bottom (sits on the floor, tiny lift against z-fighting)
  level: 0.40,      // still-water level above the block bottom
  seaDepth: 0.30,   // deepest sea floor below the still water (bed stays ~0.09 above the bottom)
  nx: 112, nz: 112, // sim cells (square grid for the square footprint)
};

export const COAST_PALETTE = {
  water: '#2C8AC0',     // colour light keeps after ~1 unit of water (absorption): clear, cold blue
  shallow: '#3E9FB8',   // faint in-scatter tint (kept low so the water never turns milky)
  foam: '#F2F4F1',
  sand: '#D9C6A3', wetSand: '#9E8566', seabed: '#C9B48C', deepBed: '#6F93A6',
  rock: '#6F6B65', grass: '#8C9963', wood: '#8A6E52', post: '#5B4836',
  cut: '#B49D78',       // clean cut on the land sides (no strata)
};

// rocks: x, z (slab-local), radius, vertical scale, centre lift (x radius*scale) — two sea stacks offshore
// vertical scale 0 = sea stack: scaled so it rises ~0.1 above the still water
export const COAST_ROCKS = [[0.18, -0.62, 0.11, 0.7, 0.45], [0.56, -0.84, 0.08, 0.6, 0.45], [-0.86, -0.2, 0.1, 0.8, 0.45], [-0.82, -0.74, 0.17, 0.9, 0.45],
  [-0.4, -0.92, 0.09, 0.9, 0.45], [0.62, 0.42, 0.15, 0, 0.55], [0.84, 0.66, 0.1, 0, 0.6]];
const ROCKS = COAST_ROCKS;

export const COAST_ENV = { skyTop: '#06182C', skyHorizon: '#2C4762', ground: '#08131F', fog: 0.03, fogColor: '#13283F' };

// ───────────────────────────── sim (pure, testable in node) ─────────────────────────────
/**
 * Linear shallow-water on a staggered grid. h at cell centres, volume flux qx / qz on faces.
 * Faces touching a dry or outside cell carry no flux (reflective walls). Volume is conserved exactly.
 */
export class CoastSim {
  constructor({ nx, nz, dx, dz, bed, wet, g = 2.5, damping = 0.55, shallowDamping = 5.0, dt = 1 / 120 }) {
    this.nx = nx; this.nz = nz; this.dx = dx; this.dz = dz; this.g = g; this.dtFixed = dt;
    const N = nx * nz;
    this.bed = bed; this.wet = wet;
    this.h = new Float32Array(N); this.foam = new Float32Array(N);
    this.qx = new Float32Array((nx + 1) * nz); this.qz = new Float32Array(nx * (nz + 1));
    this.Hx = new Float32Array(this.qx.length); this.Hz = new Float32Array(this.qz.length);
    this.Dx = new Float32Array(this.qx.length); this.Dz = new Float32Array(this.qz.length);
    const Hcap = 0.3;   // deep water: cap the depth that sets wave speed (keeps CFL ~0.55 and waves readable)
    const damp = (H) => Math.exp(-(damping + shallowDamping * (1 - Math.min(1, H / 0.04))) * dt);
    let hmax = 0;
    for (let j = 0; j < nz; j++) for (let i = 1; i < nx; i++) {
      const a = j * nx + i - 1, b = a + 1, f = j * (nx + 1) + i;
      if (wet[a] && wet[b]) { const H = Math.min(bed[a], bed[b], Hcap); this.Hx[f] = H; this.Dx[f] = damp(H); hmax = Math.max(hmax, H); }
    }
    for (let j = 1; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = (j - 1) * nx + i, b = j * nx + i, f = j * nx + i;
      if (wet[a] && wet[b]) { const H = Math.min(bed[a], bed[b], Hcap); this.Hz[f] = H; this.Dz[f] = damp(H); hmax = Math.max(hmax, H); }
    }
    this.cfl = Math.sqrt(g * hmax) * dt * Math.hypot(1 / dx, 1 / dz);   // must stay < 1 (we keep it ~0.5)
    this.acc = 0; this.energy = 0;
  }
  step() {
    const { nx, nz, dx, dz, h, qx, qz, Hx, Hz, Dx, Dz, wet, bed, foam } = this, dt = this.dtFixed;
    const kx = this.g * dt / dx, kz = this.g * dt / dz;
    for (let j = 0; j < nz; j++) {
      const r = j * (nx + 1), c = j * nx;
      for (let i = 1; i < nx; i++) {
        const H = Hx[r + i]; if (H === 0) continue;
        qx[r + i] = qx[r + i] * Dx[r + i] - kx * H * (h[c + i] - h[c + i - 1]);
      }
    }
    for (let j = 1; j < nz; j++) {
      const c = j * nx;
      for (let i = 0; i < nx; i++) {
        const H = Hz[c + i]; if (H === 0) continue;
        qz[c + i] = qz[c + i] * Dz[c + i] - kz * H * (h[c + i] - h[c - nx + i]);
      }
    }
    const fd = Math.exp(-1.1 * dt);
    let e = 0;
    for (let j = 0; j < nz; j++) {
      const r = j * (nx + 1);
      for (let i = 0; i < nx; i++) {
        const c = j * nx + i;
        if (!wet[c]) continue;
        let v = h[c] - dt * ((qx[r + i + 1] - qx[r + i]) / dx + (qz[c + nx] - qz[c]) / dz);
        if (v > 0.1) v = 0.1; else if (v < -0.1) v = -0.1;
        h[c] = v;
        const a = Math.abs(v);
        const brk = a / Math.max(bed[c], 0.008);                       // wave height vs. depth: breaking in shallows
        let f = foam[c] * fd + dt * (25 * Math.max(0, brk - 0.25) + 220 * Math.max(0, a - 0.006));
        foam[c] = f > 1 ? 1 : f;
        e += v * v;
      }
    }
    this.energy = e;
  }
  /** Advance by real time dt (s) with fixed substeps. */
  advance(dt) {
    this.acc = Math.min(this.acc + Math.max(0, dt), this.dtFixed * 6);
    let n = 0;
    while (this.acc >= this.dtFixed && n < 6) { this.step(); this.acc -= this.dtFixed; n++; }
    return n;
  }
  cellAt(x, z) {   // x, z relative to the footprint centre
    const i = Math.floor((x + this.nx * this.dx / 2) / this.dx), j = Math.floor((z + this.nz * this.dz / 2) / this.dz);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
    return j * this.nx + i;
  }
  /** Zero-net-volume poke: a dip with a compensating wide rim. amp < 0 pushes the water down. */
  poke(x, z, amp, sigma, splash = 0) {
    const { nx, nz, dx, dz, h, wet } = this;
    const R = sigma * 3.2, i0 = Math.max(0, Math.floor((x - R + nx * dx / 2) / dx)), i1 = Math.min(nx - 1, Math.ceil((x + R + nx * dx / 2) / dx));
    const j0 = Math.max(0, Math.floor((z - R + nz * dz / 2) / dz)), j1 = Math.min(nz - 1, Math.ceil((z + R + nz * dz / 2) / dz));
    const s2 = sigma * sigma, cells = [];
    let sum = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = j * nx + i; if (!wet[c]) continue;
      const px = -nx * dx / 2 + (i + 0.5) * dx - x, pz = -nz * dz / 2 + (j + 0.5) * dz - z, r2 = px * px + pz * pz;
      if (r2 > R * R) continue;
      const d = amp * (Math.exp(-r2 / s2) - 0.25 * Math.exp(-r2 / (4 * s2)));
      cells.push(c, d); sum += d;
    }
    const n = cells.length / 2; if (!n) return false;
    const corr = sum / n;
    for (let k = 0; k < cells.length; k += 2) {
      h[cells[k]] += cells[k + 1] - corr;
      if (splash) { const f = this.foam[cells[k]] + splash * Math.max(0, cells[k + 1] / amp); this.foam[cells[k]] = f > 1 ? 1 : f; }
    }
    return true;
  }
  volume() { let s = 0; for (let c = 0; c < this.h.length; c++) if (this.wet[c]) s += this.h[c]; return s * this.dx * this.dz; }
}

// ───────────────────────────── terrain ─────────────────────────────
function makeShape(seed) {
  const n = E.makeNoise(seed);
  const { level } = COAST_DIMS;
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // signed distance-ish to the shoreline: < 0 land (back-left), > 0 sea (front-right)
  const coast = (x, z) => (0.45 * x + 0.9 * z) / 1.006 + 0.42 + 0.1 * n.fbm2(x * 1.1 + 7, z * 1.1, { octaves: 3 });
  const height = (x, z) => {   // y above the slab bottom
    const s = coast(x, z);
    if (s >= 0) return level - 0.015 - COAST_DIMS.seaDepth * (1 - Math.exp(-s * 1.4)) + 0.02 * sm(0, 0.18, s) * n.fbm2(x * 3.2, z * 3.2, { octaves: 3 });
    const u = -s;
    const dune = 0.05 * sm(0.22, 0.75, u) * (0.6 + 0.4 * n.fbm2(x * 2.3 + 11, z * 2.3, { octaves: 3 }));
    return Math.min(level + 0.13, level - 0.015 + u * 0.16 + dune);
  };
  return { coast, height, noise: n };
}

// rounded-rectangle footprint helpers (centre at origin, half sizes hw, hd, corner r)
function rrSdf(x, z, hw, hd, r) {
  const qx = Math.abs(x) - (hw - r), qz = Math.abs(z) - (hd - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}
function rrProject(x, z, hw, hd, r) {   // pull a rect-grid point into the rounded rect (corners only)
  const cx = hw - r, cz = hd - r;
  if (Math.abs(x) > cx && Math.abs(z) > cz) {
    const ox = Math.sign(x) * cx, oz = Math.sign(z) * cz, dx = x - ox, dz = z - oz, L = Math.hypot(dx, dz);
    if (L > r) return [ox + dx / L * r, oz + dz / L * r];
  }
  return [x, z];
}
function rrNormal(x, z, hw, hd, r) {
  const cx = hw - r, cz = hd - r;
  if (Math.abs(x) > cx - 1e-6 && Math.abs(z) > cz - 1e-6) return V.norm([x - Math.sign(x) * cx, 0, z - Math.sign(z) * cz]);
  const ex = hw - Math.abs(x), ez = hd - Math.abs(z);
  return ex < ez ? [Math.sign(x), 0, 0] : [0, 0, Math.sign(z)];
}

// raw mesh helpers (MeshBuilder is internal to the engine)
function rawMesh(P, N, U, C, I) {
  const m = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U), colors: new Float32Array(C), indices: new Uint32Array(I) };
  m.bounds = E.computeBounds(m.positions);
  return m;
}
/** Flip triangles so the geometric normal agrees with want(triVerts) (a direction). */
function orient(P, I, want) {
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    const w = want(I[t], I[t + 1], I[t + 2]);
    if (V.dot(g, w) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
}

/**
 * Terrain vertex colour of the block (sand / wet sand / sea bed / deep bed / grass / rock by height and slope).
 * Shared by the block and the extended world so both colour the same ground the same way.
 * Returns (x, z, y, n, detail = 1) -> linear [r, g, b]; y is above the slab bottom, n the unit normal,
 * detail (0..1) scales the fine colour noise (the extended world fades it on far, large cells).
 */
export function coastTerrainColor(shape, pal) {
  const { level } = COAST_DIMS;
  const col = (k) => E.color(pal[k]);
  const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const cl = (x) => Math.max(0, Math.min(1, x));
  const sand = col('sand'), wetS = col('wetSand'), bedC = col('seabed'), deepC = col('deepBed'), rockC = col('rock'), grass = col('grass');
  return (x, z, y, n, detail = 1) => {
    const below = level - y, nn = shape.noise.value2(x * 18, z * 18) * detail;
    let c;
    if (below > 0.012) c = mix3(mix3(wetS, bedC, cl((below - 0.012) / 0.06)), deepC, cl((below - 0.08) / 0.25));
    else if (below > -0.02) c = mix3(wetS, sand, cl((-below + 0.012) / 0.032));
    else c = mix3(sand, grass, cl((y - level - 0.07) / 0.04) * cl((n[1] - 0.86) / 0.06) * cl(0.6 + nn));
    c = mix3(c, rockC, cl((0.8 - n[1]) / 0.12) * cl((y - level + 0.01) / 0.03));
    const v = 1 + 0.05 * nn;
    return [c[0] * v, c[1] * v, c[2] * v];
  };
}

function buildGeometry(shape, pal, parts = {}) {
  const { slab, nx, nz, level } = COAST_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const dx = slab.width / nx, dz = slab.depth / nz;
  const H = shape.height;
  const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const cl = (x) => Math.max(0, Math.min(1, x));
  const terrainColor = coastTerrainColor(shape, pal);

  // corner grid (nx+1) x (nz+1), projected into the rounded footprint; shared by terrain, sea and walls
  const gx = [], gz = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx.push(x); gz.push(z);
  }
  const ring = [];
  for (let i = 0; i <= nx; i++) ring.push(i);
  for (let j = 1; j <= nz; j++) ring.push(j * (nx + 1) + nx);
  for (let i = nx - 1; i >= 0; i--) ring.push(nz * (nx + 1) + i);
  for (let j = nz - 1; j >= 1; j--) ring.push(j * (nx + 1));
  const quadIdx = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const q = j * (nx + 1) + i; quadIdx.push(q, q + 1, q + nx + 2, q, q + nx + 2, q + nx + 1);
  }

  // terrain surface (slab-local, y from slab bottom)
  const TP = [], TN = [], TU = [], TC = [];
  const e = dx * 0.7;
  for (let k = 0; k < gx.length; k++) {
    const x = gx[k], z = gz[k], y = H(x, z);
    const n = V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)]);
    TP.push(x, y, z); TN.push(...n); TU.push((x + hw) / slab.width, (z + hd) / slab.depth);
    TC.push(...terrainColor(x, z, y, n));
  }
  const TI = quadIdx.slice();
  orient(TP, TI, () => [0, 1, 0]);
  const terrain = rawMesh(TP, TN, TU, TC, TI);
  if (parts.skirt === false && parts.sea === false) return { terrain, skirt: null, sea: null, dx, dz, hw, hd, r };

  // land sides: a simple clean cut in one sand/rock colour (no strata), blending into the top surface at the rim
  const cutC = E.color(pal.cut);
  const cutAt = (y, x, z, top, surf) => {
    const g = (0.9 + 0.1 * y / Math.max(top, 1e-3)) * (1 + 0.035 * shape.noise.value2(x * 40 + z * 31, y * 55));
    return mix3(surf, [cutC[0] * g, cutC[1] * g, cutC[2] * g], cl((top - y) / 0.025));
  };
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = ring.length, ROWS = 10;
  for (let k = 0; k < R; k++) {
    const q = ring[k], x = gx[q], z = gz[q], n = rrNormal(x, z, hw, hd, r), top = H(x, z);
    const surf = [TC[q * 3], TC[q * 3 + 1], TC[q * 3 + 2]];
    for (let j = 0; j <= ROWS; j++) {
      const y = top * (1 - j / ROWS);
      SP.push(x, y, z); SN.push(...n); SU.push(k / R, y / top);
      SC.push(...cutAt(y, x, z, top, surf));
    }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < R; k++) {
    const a = k * RS, b = ((k + 1) % R) * RS;
    for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j);
  }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const capStart = SP.length / 3, capI = [];
  const capC = cutC.map((v) => v * 0.6);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0.5, 0.5); SC.push(...capC);
  for (let k = 0; k < R; k++) { const q = ring[k]; SP.push(gx[q], 0, gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  const skirt = rawMesh(SP, SN, SU, SC, SI);

  // sea: displaced top grid (colour.x = 1) + side walls (colour.y = 1). World coordinates.
  const base = COAST_DIMS.base, wl = base + level;
  const WP = [], WN = [], WU = [], WC = [];
  for (let k = 0; k < gx.length; k++) { WP.push(gx[k], wl, gz[k]); WN.push(0, 1, 0); WU.push(0, 0); WC.push(1, 0, 0); }
  const WI = quadIdx.slice();
  orient(WP, WI, () => [0, 1, 0]);
  const wallStart = WP.length / 3, wallI = [];
  for (let k = 0; k < (parts.walls === false ? 0 : R); k++) {
    const q = ring[k], x = gx[q], z = gz[q], n = rrNormal(x, z, hw, hd, r);
    WP.push(x, wl, z, x, base + Math.min(H(x, z), level), z); WN.push(...n, ...n); WU.push(0, 0, 0, 0); WC.push(1, 1, 0, 0, 1, 0);
  }
  for (let k = 0; k < (parts.walls === false ? 0 : R); k++) { const a = wallStart + k * 2, b = wallStart + ((k + 1) % R) * 2; wallI.push(a, a + 1, b + 1, a, b + 1, b); }
  orient(WP, wallI, (a, b, c) => [WN[a * 3] + WN[b * 3] + WN[c * 3], 0, WN[a * 3 + 2] + WN[b * 3 + 2] + WN[c * 3 + 2]]);
  WI.push(...wallI);
  const sea = rawMesh(WP, WN, WU, WC, WI);
  return { terrain, skirt, sea, dx, dz, hw, hd, r };
}

function buildPier(shape, pal) {
  const { level } = COAST_DIMS;
  const dir = V.norm([0.45, 0, 0.9]), side = [dir[2], 0, -dir[0]];   // side x up = dir (proper rotation)
  const S = [-0.3, 0, -0.49], len = 0.8, deckY = level + 0.06;
  const frame = (sx, sy, sz, ox, oy, oz) => {   // local (x across, y up, z along) -> slab space
    const t = V.add(V.add(S, V.scale(side, ox)), V.scale(dir, oz));
    return new Float32Array([side[0] * sx, 0, side[2] * sx, 0, 0, sy, 0, 0, dir[0] * sz, 0, dir[2] * sz, 0, t[0], oy, t[2], 1]);
  };
  const plank = E.roundedBox({ width: 0.16, height: 0.018, depth: 0.05, radius: 0.006, segments: 2, inner: 1 });
  const post = E.lathe([[0, 0], [0.013, 0], [0.013, 0], [0.013, 1], [0.013, 1], [0, 1]], { segments: 10 });
  const planks = [], posts = [];
  for (let k = 0; k * 0.061 + 0.03 < len; k++) planks.push(E.transformMesh(plank, frame(1, 1, 1, 0, deckY, 0.03 + k * 0.061)));
  for (let k = 0; k < 4; k++) for (const sx of [-0.065, 0.065]) {
    const oz = 0.12 + k * 0.21, p = V.add(V.add(S, V.scale(side, sx)), V.scale(dir, oz));
    const y0 = shape.height(p[0], p[2]) - 0.03, top = deckY - 0.005;
    if (top - y0 > 0.01) posts.push(E.transformMesh(post, frame(1, top - y0, 1, sx, y0, oz)));
  }
  return { planks: E.mergeMeshes(planks), posts: E.mergeMeshes(posts) };
}

// ───────────────────────────── water shader ─────────────────────────────
const WATER_WGSL = /* wgsl */`
struct WaterU {
  dims: vec4f,     // half width, half depth, corner radius, cell size
  grid: vec4f,     // nx, nz, 1/dx, 1/dz
  origin: vec4f,   // centre x, slab bottom y, centre z, water level y
  deep: vec4f,     // colour kept after 1 unit of water (linear), absorption scale
  shallow: vec4f,  // in-scatter tint, refraction strength
  foamC: vec4f,    // foam colour, caustic strength
  swell: vec4f,    // travel dir x, dir z, amplitude, speed
  dbg: vec4f,      // x: debug view (0 off)
};
fn bad3(c: vec3f) -> bool {
  let b = bitcast<vec3u>(c) & vec3u(0x7f800000u);
  return any(b == vec3u(0x7f800000u));
}
@group(1) @binding(0) var simTex: texture_2d<f32>;   // r: height, g: foam, b: signed bed depth, a: inside
@group(1) @binding(1) var<uniform> WU: WaterU;

fn simTexel(i: vec2i) -> vec4f {
  let mx = vec2i(i32(WU.grid.x) - 1, i32(WU.grid.y) - 1);
  return textureLoad(simTex, clamp(i, vec2i(0, 0), mx), 0);
}
fn simAt(p: vec2f) -> vec4f {
  let g = (p - WU.origin.xz + WU.dims.xy) * WU.grid.zw - vec2f(0.5);
  let fl = floor(g);
  let f = g - fl;
  let i0 = vec2i(fl);
  let a = simTexel(i0);
  let b = simTexel(i0 + vec2i(1, 0));
  let c = simTexel(i0 + vec2i(0, 1));
  let d = simTexel(i0 + vec2i(1, 1));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
// gentle swell: height, d/dx, d/dz
fn swellAt(p: vec2f, t: f32) -> vec3f {
  let dir = normalize(WU.swell.xy);
  let side = vec2f(-dir.y, dir.x);
  var dirs = array<vec2f, 3>(dir, normalize(dir + side * 0.35), normalize(dir - side * 0.5));
  var ks = array<f32, 3>(11.0, 19.0, 31.0);
  var am = array<f32, 3>(1.0, 0.45, 0.2);
  var h = 0.0;
  var gr = vec2f(0.0);
  for (var i = 0; i < 3; i++) {
    let k = ks[i];
    let d = dirs[i];
    let a = am[i] * WU.swell.z;
    let w = sqrt(k * 2.5) * WU.swell.w;
    let ph = dot(p, d) * k - t * w + f32(i) * 1.7;
    h += a * sin(ph);
    gr += a * k * cos(ph) * d;
  }
  return vec3f(h, gr);
}
fn hash21(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn hash22(p: vec2f) -> vec2f {
  let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)));
  return fract(sin(q) * 43758.5453);
}
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  let a = mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x);
  let b = mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}
fn foamTex(p: vec2f, t: f32) -> f32 {
  let a = vnoise(p * 34.0 + vec2f(t * 0.35, -t * 0.2));
  let b = vnoise(p * 71.0 - vec2f(t * 0.25, t * 0.4));
  return a * 0.65 + b * 0.35;
}
// moving Voronoi edges (F2 - F1): thin bright network like caustics
fn cellEdge(p: vec2f, t: f32) -> f32 {
  let ip = floor(p);
  let fp = fract(p);
  var d1 = 8.0;
  var d2 = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2f(f32(i), f32(j));
      let hh = hash22(ip + g);
      let o = vec2f(0.5) + 0.42 * sin(vec2f(t) * (vec2f(0.6) + 0.5 * hh.yx) + 6.2831853 * hh);
      let d = length(g + o - fp);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}
fn caustic(p: vec2f, t: f32) -> f32 {
  let a = cellEdge(p * 7.0, t * 0.9);
  let b = cellEdge(p * 9.5 + vec2f(3.1, 1.7), t * 1.2);
  return exp(-a * 9.0) * 0.6 + exp(-b * 11.0) * 0.4;
}

struct WVOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) flags: vec2f,
};
@vertex fn vs_water(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> WVOut {
  var o: WVOut;
  var w = p;
  if (col.x > 0.5) {
    let s = simAt(p.xz);
    let sw = swellAt(p.xz, F.camPos.w);
    w.y = WU.origin.w + s.x + sw.x * sat(s.z * 6.0);
  }
  o.wp = w;
  o.nrm = n;
  o.flags = col.xy;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}

@fragment fn fs_water(v: WVOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let isWall = v.flags.y > 0.5;
  let s = simAt(v.wp.xz);
  let swA = sat(s.z * 6.0);

  // normal: sim slope + swell + fine capillary detail (top), outward (walls)
  var N = normalize(v.nrm);
  if (!isWall) {
    let e = WU.dims.w;
    let hx = simAt(v.wp.xz + vec2f(e, 0.0)).x - simAt(v.wp.xz - vec2f(e, 0.0)).x;
    let hz = simAt(v.wp.xz + vec2f(0.0, e)).x - simAt(v.wp.xz - vec2f(0.0, e)).x;
    let sw = swellAt(v.wp.xz, t);
    var g = vec2f(hx, hz) / (2.0 * e) + sw.yz * swA;
    let rp = v.wp.xz * 55.0;
    let cap = vec2f(vnoise(rp + vec2f(t * 0.9, t * 0.4)), vnoise(rp * 1.3 + vec2f(5.2 - t * 0.3, 1.7 - t * 1.0))) - vec2f(0.5);
    g += cap * 0.07 * swA;
    N = normalize(vec3f(-g.x, 1.0, -g.y));
  }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  // thickness behind the surface (scene depth includes terrain, rocks, pier)
  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);

  // screen-space refraction; fall back when the refracted sample lies in front of the water
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = WU.shallow.w * 0.05 * sat(thick0 * 3.0);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  // world position of the floor seen through the water; a refracted sample that left the block
  // (dark floor / background beyond the rim) falls back to the straight-through sample
  var hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  var fp = hp.xyz / hp.w;
  let rimOut = any(abs(fp.xz - WU.origin.xz) > WU.dims.xy + vec2f(0.01)) || fp.y < WU.origin.y - 0.005;
  if (rimOut) {
    ruv = uv; dr = d0;
    hp = F.invViewProj * vec4f(vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0), d0, 1.0);
    fp = hp.xyz / hp.w;
  }
  var bg = sampleOpaque(ruv);

  // caustics on the sea floor, bent by the live surface slope, only where the key light reaches
  let wlev = WU.origin.w;
  let dv = wlev - fp.y;
  let lp = fp.xz - WU.origin.xz;
  let inFoot = all(abs(lp) < WU.dims.xy) && fp.y > WU.origin.y - 0.01;
  if (inFoot && dv > 0.0) {
    let ce = WU.dims.w * 2.0;
    let bend = vec2f(simAt(fp.xz + vec2f(ce, 0.0)).x - simAt(fp.xz - vec2f(ce, 0.0)).x,
                     simAt(fp.xz + vec2f(0.0, ce)).x - simAt(fp.xz - vec2f(0.0, ce)).x) / (2.0 * ce);
    let L0 = normalize(F.sunDir.xyz);
    let cp = fp.xz + L0.xz * dv * 0.6 + bend * dv * 2.0;
    let ca = caustic(cp, t) * exp(-dv * 3.0) * smoothstep(0.0, 0.03, dv);
    let lit = shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc);
    bg *= 1.0 + ca * WU.foamC.w * lit * sat(L0.y);
  }

  // Beer-Lambert absorption along the path, plus soft in-scatter in the water tint
  let pathL = min(distance(v.wp, fp), 2.5);
  let sigma = -log(max(WU.deep.rgb, vec3f(0.002))) * WU.deep.w;
  let T = exp(-sigma * pathL);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, N, fc);
  // in-scatter: small and tinted (deep water reads cold blue, never grey or milky)
  let scat = WU.shallow.rgb * WU.deep.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.12 + F.sunColor.rgb * 0.02 * mix(0.4, 1.0, sh));
  let body = bg * T + scat * (vec3f(1.0) - T);

  // Fresnel sky reflection + key-light glint
  let f0 = 0.02;
  let fr = f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0);
  let R = reflect(-Vd, N);
  let refl = envColor(R, 0.05, 1.0) * F.ambient.w;
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nh = sat(dot(N, H));
  let vh = sat(dot(Vd, H));
  let a = 0.12 * 0.12;
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * sh, vec3f(40.0));
  var c = body * (1.0 - fr) + refl * fr + spec;

  if (!isWall) {
    // foam: crests / breaking (sim) and a lapping band along the shallows
    let gap = s.z + s.x;
    let lap = 0.5 + 0.5 * sin(t * 1.4 - s.z * 60.0);
    let shore = 1.0 - smoothstep(0.0, 0.018 + 0.02 * lap, gap);
    let ft = foamTex(v.wp.xz, t);
    let crest = sat(s.y);
    let foam = sat(max(shore * (0.5 + 0.6 * ft), crest * smoothstep(0.3, 0.75, ft + crest * 0.4)));
    let foamCol = WU.foamC.rgb * (irradiance(N) * 0.9 + F.sunColor.rgb * nl * sh * 0.3);
    c = mix(c, foamCol, foam * 0.85);
    // soften the contact line with the sand
    c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.006, gap));
  }
  let dk = i32(WU.dbg.x + 0.5);
  if (dk > 0) {
    var probe = c;
    if (dk == 2) { probe = bg; } else if (dk == 3) { probe = fp; } else if (dk == 4) { probe = vec3f(T); }
    else if (dk == 5) { probe = refl; } else if (dk == 6) { probe = spec; } else if (dk == 7) { probe = scat; }
    else if (dk == 8) { probe = N; } else if (dk == 9) { probe = vec3f(sh, fr, nv); }
    if (bad3(probe)) { return vec4f(4.0, 0.0, 4.0, 1.0); }
    return vec4f(0.0, 0.02, 0.0, 1.0);
  }
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// ───────────────────────────── palette ─────────────────────────────
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const mixHex = (a, b, t) => { const x = E.hexToSrgb(a), y = E.hexToSrgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
const shadeHex = (a, k) => toHex(E.hexToSrgb(a).map((v) => v * k));
/** Fill unspecified keys from `sand` and `water`, so a two-key palette retints the whole diorama. */
export function derivePalette(p = {}) {
  const out = { ...COAST_PALETTE, ...p };
  if (p.sand) {
    if (!p.wetSand) out.wetSand = shadeHex(p.sand, 0.72);
    if (!p.cut) out.cut = shadeHex(p.sand, 0.83);
    if (!p.seabed) out.seabed = mixHex(shadeHex(p.sand, 0.62), out.water, 0.35);
  }
  if (p.water) {
    if (!p.shallow) out.shallow = mixHex(p.water, '#FFFFFF', 0.12);
    if (!p.deepBed) out.deepBed = mixHex(shadeHex(p.water, 0.7), out.seabed, 0.5);
  }
  return out;
}

// ───────────────────────────── createCoast ─────────────────────────────
/**
 * Build the coast diorama into `scene`.
 * opts: palette (partial COAST_PALETTE; sand / water alone retint the rest), seed, floor (true), environment (true),
 *       pier (true), autoUpdate (true), swell (amplitude, default 0.0035)
 *       extended (false): the same world without the block-only parts, for scenes/coast-extended.js — no floor /
 *         contact shadow, no cut faces or bottom cap, no glass walls; the terrain surface and the sea surface are left
 *         to the caller (terrain: false, water: false by default in this mode) while the sim, rocks and pier stay.
 *         Individual switches: skirt, walls, terrain, water (each true unless extended).
 *       rockDetail (2), rockFlat (true): icosphere detail / faceting of the rocks (same displacement and placement).
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, dispose(), sim, items, ready, dims, shape, geo, pal,
 *           simTex, wet, inside, blockers, hitWater(event, viewport) -> [x, z] | null }.
 */
export function createCoast(engine, scene, opts = {}) {
  const pal = derivePalette(opts.palette || {});
  const D = COAST_DIMS, base = D.base, level = D.level;
  const shape = makeShape(opts.seed ?? 7);
  const ext = !!opts.extended;
  const want = (k) => (opts[k] !== undefined ? opts[k] !== false : !ext);
  const geo = buildGeometry(shape, pal, { skirt: want('skirt'), sea: want('water'), walls: want('walls') });
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  if (opts.environment !== false) scene.setEnvironment(COAST_ENV);
  if (want('floor')) add(E.plane({ width: 240, depth: 240 }), { color: '#0C1A2A', roughness: 0.92, castShadow: false });
  if (want('terrain')) add(geo.terrain, { color: '#FFFFFF', roughness: 0.82 }, { position: [0, base, 0] });
  if (want('skirt')) add(geo.skirt, { color: '#FFFFFF', roughness: 0.88 }, { position: [0, base, 0] });

  // rocks (also block the sea where they rise above the water)
  const rockRng = E.makeNoise((opts.seed ?? 7) + 31);
  const blockers = [];
  ROCKS.forEach(([x, z, rad, sy, lift], i) => {
    if (!sy) sy = Math.max(1, (level + 0.1 - shape.height(x, z)) / (rad * (1 + lift)));
    const m = E.icosphere({ radius: rad, detail: opts.rockDetail ?? 2, flat: opts.rockFlat ?? true, displace: (v) => 0.22 * rockRng.simplex3(v[0] * 2.1 + i * 3, v[1] * 2.1, v[2] * 2.1) });
    const stack = sy > 1.5;   // tall sea stacks stay upright (a tilt would lay them down)
    const tr = { position: [x, base + shape.height(x, z) + rad * sy * lift, z], scale: [1.15, sy, 1],
      rotation: stack ? [0.04 * i, i * 1.3, 0.03] : [0.2 * i, i * 1.3, 0.1 * i] };
    add(m, { color: pal.rock, roughness: 0.78, clearcoat: 0.15 }, tr);
    // block the sea inside the rock's waterline cross-section (kept a little inside so no clear moat shows)
    const M = E.mat4.trs(tr.position, tr.rotation, tr.scale), P = m.positions, wl = base + level;
    let rw = 0;
    for (let k = 0; k < P.length; k += 3) { const p = E.mat4.transformPoint(M, [P[k], P[k + 1], P[k + 2]]); if (Math.abs(p[1] - wl) < 0.025) rw = Math.max(rw, Math.hypot(p[0] - x, p[2] - z)); }
    if (rw > 0) blockers.push([x, z, rw * 0.75]);
  });
  if (opts.pier !== false) {
    const pier = buildPier(shape, pal);
    add(pier.planks, { color: pal.wood, roughness: 0.66, clearcoat: 0.2 }, { position: [0, base, 0] });
    if (pier.posts.indices.length) add(pier.posts, { color: pal.post, roughness: 0.7 }, { position: [0, base, 0] });
  }

  // ── sim setup ──
  const nx = D.nx, nz = D.nz, dx = geo.dx, dz = geo.dz, hw = geo.hw, hd = geo.hd;
  const N = nx * nz, bed = new Float32Array(N), bedS = new Float32Array(N), wet = new Uint8Array(N), inside = new Uint8Array(N);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i, x = -hw + (i + 0.5) * dx, z = -hd + (j + 0.5) * dz;
    inside[c] = rrSdf(x, z, hw, hd, geo.r) <= 0 ? 1 : 0;
    let b = level - shape.height(x, z);
    for (const [bx, bz, br] of blockers) if (Math.hypot(x - bx, z - bz) < br) b = Math.min(b, -0.02);
    bedS[c] = Math.max(-0.05, b);
    bed[c] = Math.max(0, b);
    wet[c] = inside[c] && b > 0.004 ? 1 : 0;
  }
  const sim = new CoastSim({ nx, nz, dx, dz, bed, wet });
  // ghost neighbours for cells outside the footprint (so bilinear reads at the rim stay smooth)
  const ghosts = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i; if (inside[c]) continue;
    const nb = [];
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const ii = i + a, jj = j + b; if ((a || b) && ii >= 0 && jj >= 0 && ii < nx && jj < nz && inside[jj * nx + ii]) nb.push(jj * nx + ii);
    }
    if (nb.length) ghosts.push(c, nb);
  }
  const tex = new Float32Array(N * 4);
  const pack = () => {
    const h = sim.h, f = sim.foam;
    for (let c = 0; c < N; c++) { const o = c * 4; tex[o] = inside[c] ? h[c] : 0; tex[o + 1] = inside[c] ? f[c] : 0; tex[o + 2] = bedS[c]; tex[o + 3] = inside[c]; }
    for (let k = 0; k < ghosts.length; k += 2) {
      const c = ghosts[k], nb = ghosts[k + 1]; let sh = 0, sb = 0;
      for (const q of nb) { sh += h[q]; sb += bedS[q]; }
      tex[c * 4] = sh / nb.length; tex[c * 4 + 2] = sb / nb.length;
    }
  };

  // ── GPU resources ──
  const dev = engine.device;
  const simTex = dev.createTexture({ label: 'coast-sim', size: [nx, nz], format: 'rgba32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  const upload = () => { pack(); dev.queue.writeTexture({ texture: simTex }, tex, { bytesPerRow: nx * 16, rowsPerImage: nz }, [nx, nz, 1]); };
  const ubuf = dev.createBuffer({ label: 'coast-water', size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const deep = E.color(pal.water), shal = E.color(pal.shallow), foamC = E.color(pal.foam);
  const sdir = V.norm([-0.45, 0, -0.9]);
  dev.queue.writeBuffer(ubuf, 0, new Float32Array([
    hw, hd, geo.r, dx,
    nx, nz, 1 / dx, 1 / dz,
    0, base, 0, base + level,
    deep[0], deep[1], deep[2], opts.absorption ?? 0.95,
    shal[0], shal[1], shal[2], opts.refraction ?? 1.0,
    foamC[0], foamC[1], foamC[2], opts.caustics ?? 1.1,
    sdir[0], sdir[2], opts.swell ?? 0.0035, 1.0,
    opts._debugView ?? 0, 0, 0, 0,
  ]));
  upload();
  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'coast-water', entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    { binding: 1, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: simTex.createView() }, { binding: 1, resource: { buffer: ubuf } }] });

  let pipe = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('coast: ' + m); console.error('[coast] ' + m); };
  const ready = (async () => {
    if (!want('water')) return true;   // extended mode: the caller draws the sea from simTex
    const code = E.WGSL.frame + E.WGSL.trans + WATER_WGSL;
    const mod = dev.createShaderModule({ label: 'coast-water', code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[coast] ' + s); }
    if (bad) return false;
    dev.pushErrorScope('validation');
    let p = null;
    try {
      p = await dev.createRenderPipelineAsync({
        label: 'coast-water',
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] }),
        vertex: { module: mod, entryPoint: 'vs_water', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_water', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'back' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
        multisample: { count: engine.formats.sampleCount },
      });
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (!p || disposed) return false;
    pipe = p; scene.changed();
    return true;
  })();

  const prevTrans = scene.onTransparent;
  const drawWater = want('water');
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (!pipe || !drawWater) return;
    const p = ctx.pass, g = engine.upload(geo.sea);
    p.setPipeline(pipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  if (drawWater) scene.onTransparent = onTransparent;

  // ── per-frame ──
  let lastT = null;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;   // safe if wired both automatically and by hand
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    sim.advance(Math.min(dt, 0.1));
    upload();
    // keep a non-live viewport rendering while ripples settle (changed() inside update is cleared after the frame)
    if (sim.energy > 1e-7 && !engine.viewports.some((v) => v.scene === scene && v.live)) queueMicrotask(() => { if (!disposed) scene.changed(); });
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: press = ripple, drag = wake ──
  const drags = new Map();
  const hitWater = (e, vp) => {
    let r;
    const cr = engine.canvas.getBoundingClientRect();
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr.width, h: cr.height }; r = { left: cr.left + q.x, top: cr.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    const a = E.mat4.transformPoint(m, [x, y, 0]), b = E.mat4.transformPoint(m, [x, y, 1]);
    const dy = b[1] - a[1], wl = base + level;
    if (Math.abs(dy) < 1e-6) return null;
    const k = (wl - a[1]) / dy; if (k < 0) return null;
    const px = a[0] + (b[0] - a[0]) * k, pz = a[2] + (b[2] - a[2]) * k;
    const c = sim.cellAt(px, pz);
    if (c < 0 || !wet[c]) return null;
    return [px, pz];
  };
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    const type = e.type;
    if (type === 'pointerdown') {
      const p = hitWater(e, vp); if (!p) return false;
      sim.poke(p[0], p[1], -0.022, 0.045, 0.6);
      drags.set(e.pointerId, { p, t: performance.now() });
      scene.changed(); vp.invalidate?.();
      return true;
    }
    const d = drags.get(e.pointerId);
    if (type === 'pointerup' || type === 'pointercancel' || type === 'lostpointercapture') { drags.delete(e.pointerId); return !!d; }
    if (type !== 'pointermove' || !d) return false;
    const p = hitWater(e, vp), now = performance.now();
    if (!p) { d.p = null; d.t = now; return true; }
    if (d.p) {
      const len = Math.hypot(p[0] - d.p[0], p[1] - d.p[1]), speed = len / Math.max(0.008, (now - d.t) / 1000);
      const amp = -0.0055 * Math.max(0.25, Math.min(1, speed / 1.2));
      const n = Math.min(24, Math.ceil(len / 0.022));
      for (let k = 1; k <= n; k++) { const u = k / n; sim.poke(d.p[0] + (p[0] - d.p[0]) * u, d.p[1] + (p[1] - d.p[1]) * u, amp, 0.03, 0.08); }
    }
    d.p = p; d.t = now;
    scene.changed();
    return true;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    simTex.destroy(); ubuf.destroy();
    scene.changed();
  };

  const _debugView = (k) => { dev.queue.writeBuffer(ubuf, 112, new Float32Array([k, 0, 0, 0])); scene.changed(); };
  return { update, onPointer, dispose, sim, items, ready, dims: D, _debugView,
    shape, geo, pal, simTex, wet, inside, blockers, hitWater };
}

/** Internals for offline checks (no GPU needed). */
export const _coastInternal = { makeShape, buildGeometry, buildPier, rrSdf, WATER_WGSL, rawMesh, orient };
