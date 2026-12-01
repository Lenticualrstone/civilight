// Civilight 3D prototype — "세계 전경" (world vista): the global home background.
// One wide miniature world seen from a high toy camera, drawn into a SQUARE viewport and cropped by the page:
//   inner (unfolded) screen = the whole square, cover screen = a centred vertical strip (390 : 844).
// So everything that matters sits in the centre column: the river runs from the bay at the bottom, through the
// village and fields, out of a long lake below a snowy range, with a hazy far range at the horizon. The sides carry
// forest hills, a headland with a lighthouse (right) and a beach (left). The sky band at the top is kept quiet for UI.
//
//   import { createWorldVista, WORLD_VISTA_CAMERA, WORLD_VISTA_TIMES } from './scenes/world-vista.js';
//   const w = createWorldVista(engine, scene, { time: 'golden', seed: 7 });
//   w.setTime('night'); w.dispose();
//
// Water (sea, river, lake) and the sky / clouds are custom passes in scene.onTransparent (chained);
// the terrain, trees, village and boats are engine items. Lights: village glow, lighthouse lamp (night / dawn).

import * as E from '../engine.js';

const V = E.vec3;
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const lin = (h) => E.color(h).slice(0, 3);

export const WORLD_VISTA_CAMERA = { target: [0, 0.6, -14], yaw: 0, pitch: 0.205, distance: 26.5, fov: 44, near: 0.4, far: 700 };

export const WORLD_VISTA_TIMES = {
  dawn: {
    label: '새벽',
    env: { skyTop: '#26345C', skyHorizon: '#E9A58C', ground: '#2A2630', sunDir: [-0.82, 0.16, -0.55], sunColor: '#FFB48C', sunIntensity: 3.2, ambient: 1.0, softbox: 0.5, fog: 0.0034, fogColor: '#C49A9A' },
    sky: { sunGlow: '#FFB08A', glow: 0.9, stars: 0.12, moon: 0 },
    water: { deep: '#2E5C78', scat: '#36506A', foam: 0.8 },
    cloud: { base: '#F6D7CC', shade: '#8E88A2', amount: 0.9 },
    night: 0.35, grade: { saturation: 1.08, contrast: 1.04, vignette: 0.16, warmth: 0.25 },
  },
  day: {
    label: '낮',
    env: { skyTop: '#3A74BE', skyHorizon: '#C4DDEE', ground: '#495843', sunDir: [0.45, 0.78, 0.38], sunColor: '#FFF4E2', sunIntensity: 3.4, ambient: 1.0, softbox: 0.8, fog: 0.003, fogColor: '#BCD2E4' },
    sky: { sunGlow: '#FFF6E0', glow: 0.35, stars: 0, moon: 0 },
    water: { deep: '#2A86A8', scat: '#1E5878', foam: 1 },
    cloud: { base: '#FFFFFF', shade: '#C2CCDE', amount: 1 },
    night: 0, grade: { saturation: 1.12, contrast: 1.05, vignette: 0.12, warmth: 0.08 },
  },
  golden: {
    label: '노을',
    env: { skyTop: '#2F4A86', skyHorizon: '#F4B581', ground: '#3A3330', sunDir: [0.74, 0.26, -0.58], sunColor: '#FFB070', sunIntensity: 4.0, ambient: 1.1, softbox: 0.6, fog: 0.0034, fogColor: '#E3B08C' },
    sky: { sunGlow: '#FFB070', glow: 1.0, stars: 0, moon: 0 },
    water: { deep: '#2C6E8C', scat: '#3A5468', foam: 0.9 },
    cloud: { base: '#FFE2C4', shade: '#A08EA0', amount: 0.95 },
    night: 0.12, grade: { saturation: 1.12, contrast: 1.05, vignette: 0.16, warmth: 0.3 },
  },
  night: {
    label: '밤',
    env: { skyTop: '#040916', skyHorizon: '#18294A', ground: '#06080E', sunDir: [-0.35, 0.6, -0.7], sunColor: '#9DB6EC', sunIntensity: 1.15, ambient: 0.85, softbox: 0.25, fog: 0.0036, fogColor: '#101C33' },
    sky: { sunGlow: '#A8C0FF', glow: 0.25, stars: 1, moon: 1 },
    water: { deep: '#123248', scat: '#0A1828', foam: 0.45 },
    cloud: { base: '#5C6C90', shade: '#1A2236', amount: 0.7 },
    night: 1, grade: { saturation: 1.0, contrast: 1.06, vignette: 0.2, warmth: -0.1 },
  },
};

// ───────────────────────────── world shape ─────────────────────────────
function makeWorld(seed) {
  const n = E.makeNoise(seed), n2 = E.makeNoise(seed + 17);
  const LZ = -34, LRZ = 3.2, LRX = 4.4;                    // the lake: a widening of the river below the range
  const riverX = (z) => 1.5 * Math.sin(z * 0.085 + 0.5) + 0.8 * Math.sin(z * 0.2 + 2.1) - 0.6 + 0.4 * sm(-38, -50, z) * Math.sin(z * 0.3);
  const lakeB = (z) => LRX * Math.sqrt(Math.max(0, 1 - ((z - LZ) / LRZ) ** 2));
  const riverW = (z) => 0.24 + 0.85 * sm(-5, 3, z) + lakeB(z) - 0.06 * sm(-37, -44, z);
  const level = (z) => {
    if (z > -1) return 0;
    if (z > -30.5) return 0.015 * (-1 - z);
    if (z > -38) return 0.4425 + 0.004 * (-30.5 - z);
    return 0.4725 + 0.2 * Math.min(-38 - z, 22);            // rapids down the gorge (the river ends in the range)
  };
  const coast = (x) => -0.8 + 1.3 * Math.sin(x * 0.17 + 0.6) + 0.6 * Math.sin(x * 0.41 + 1.3) + 4.6 * sm(3.5, 7.5, x) - 1.5 * sm(-3, -9, x);
  const ridged = (x, z, oct = 5) => {
    let a = 0, amp = 0.55, f = 1, w = 1;
    for (let i = 0; i < oct; i++) {
      let v = 1 - Math.abs(n2.simplex2(x * f + i * 7.1, z * f - i * 3.3)); v *= v;
      a += v * amp * w; w = cl(v * 1.6); f *= 2.05; amp *= 0.5;
    }
    return a;
  };
  const village = { z: -14.5 };
  village.x = riverX(village.z);
  // farmland: rotated patchwork in the valley floor
  const FA = 0.38, fc = Math.cos(FA), fs = Math.sin(FA);
  const fieldCell = (x, z) => {
    const wx = x + 0.35 * n.simplex2(x * 0.15, z * 0.15), wz = z + 0.35 * n.simplex2(x * 0.15 + 9, z * 0.15);
    const u = (wx * fc - wz * fs) / 1.25, v = (wx * fs + wz * fc) / 0.85;
    const iu = Math.floor(u), iv = Math.floor(v);
    const edge = Math.min(u - iu, 1 - (u - iu), (v - iv) * 0.68, (1 - (v - iv)) * 0.68);
    const h = Math.abs(Math.sin(iu * 127.1 + iv * 311.7) * 43758.5453) % 1;
    return { h, edge, iu, iv };
  };

  function H(x, z) {
    const xr = riverX(z), dx = x - xr, adx = Math.abs(dx), L = level(z), W = riverW(z);
    const inland = sm(4, -6, z);
    const hillRaw = sm(2.0, 11, adx) * (1.3 + 1.5 * n.fbm2(x * 0.11, z * 0.11, { octaves: 4 })) * inland;
    const hill = Math.max(0, hillRaw) + 0.18 * Math.max(0, n.fbm2(x * 0.5 + 3, z * 0.5, { octaves: 3 })) * sm(1.4, 4, adx);
    const Lb = mix(Math.min(L, 0.48), L, Math.exp(-((dx / 4) ** 2)) * (1 - sm(-58, -64, z)));
    let h = Lb + 0.1 + 0.03 * n.fbm2(x * 0.9, z * 0.9, { octaves: 2 }) + hill;
    // the range: ridged peaks behind the lake, a gorge where the river comes down; a hazy far range at the horizon
    const gorge = 1 - 0.82 * Math.exp(-(((dx) / 3.2) ** 2)) * sm(-33, -40, z) * (1 - sm(-55, -66, z));
    h += 7.6 * sm(-38, -58, z) * ridged(x * 0.042 + 3, z * 0.042, 4) * gorge * (0.7 + 0.3 * sm(-55, -70, z));
    h += 5 * sm(-24, -40, z) * Math.max(0, n.fbm2(x * 0.08 + 4, z * 0.08, { octaves: 3 })) * sm(4, 10, adx);
    h += 10 * sm(-95, -130, z) * ridged(x * 0.022 + 11, z * 0.022, 4);
    // headland (right foreground) with a little lighthouse hill
    h += 1.1 * Math.exp(-((x - 8.6) ** 2) / 7 - ((z - 0.8) ** 2) / 10) + 0.5 * sm(4, 9, x) * sm(5, -1, z);
    // the river channel (and the lake basin)
    const lakeK = lakeB(z) > 0.01 ? sm(0.05, 1.2, lakeB(z)) : 0;
    const bed = L - 0.1 - 0.4 * lakeK * (1 - Math.min(1, adx / Math.max(W, 0.1)));
    const kc = 1 - sm(0.62, 1.35 + 0.4 * lakeK, adx / W);
    h = mix(h, bed, kc);
    // the sea
    const s = z - coast(x);
    const seaH = -0.1 - 0.9 * sm(0, 7, s) - 0.04 * n.fbm2(x * 0.4, z * 0.4);
    const beach = 0.9 + 1.4 * sm(4, 9, x);                   // the headland drops faster: a rocky shore
    h = mix(h, seaH, sm(-beach, 0.25, s));
    return h;
  }
  return { H, riverX, riverW, level, coast, village, fieldCell, LZ, n, n2 };
}

// ───────────────────────────── terrain mesh (a frustum-shaped grid: dense near, sparse far) ─────────────────────────────
function buildTerrain(w, { rows = 640, cols = 560 } = {}) {
  const camZ = 12, dmin = 5, dmax = 300;
  const P = new Float32Array((rows + 1) * (cols + 1) * 3), N = new Float32Array(P.length), C = new Float32Array(P.length);
  const U = new Float32Array((rows + 1) * (cols + 1) * 2);
  const { H, n } = w;
  let k = 0;
  for (let j = 0; j <= rows; j++) {
    const d = dmin * Math.pow(dmax / dmin, j / rows), z = camZ - d, half = d * 0.72 + 3;
    for (let i = 0; i <= cols; i++) {
      const x = -half + (2 * half * i) / cols;
      const y = H(x, z), e = Math.max(0.03, d * 0.004);
      const nx = -(H(x + e, z) - H(x - e, z)) / (2 * e), nz = -(H(x, z + e) - H(x, z - e)) / (2 * e);
      const L = Math.hypot(nx, 1, nz);
      P[k * 3] = x; P[k * 3 + 1] = y; P[k * 3 + 2] = z;
      N[k * 3] = nx / L; N[k * 3 + 1] = 1 / L; N[k * 3 + 2] = nz / L;
      const c = groundColor(w, x, y, z, N[k * 3 + 1]);
      C[k * 3] = c[0]; C[k * 3 + 1] = c[1]; C[k * 3 + 2] = c[2];
      k++;
    }
  }
  const I = new Uint32Array(rows * cols * 6);
  let t = 0;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, dd = c + 1;
    I[t++] = a; I[t++] = c; I[t++] = b; I[t++] = b; I[t++] = c; I[t++] = dd;
  }
  const m = { positions: P, normals: N, uvs: U, colors: C, indices: I };
  m.bounds = E.computeBounds(P);
  void n;
  return fixWinding(m);
}

const PAL = {
  sand: lin('#D9C9A0'), sandWet: lin('#9C8C6C'), grass: lin('#6F9A45'), grass2: lin('#8DAA4E'), grassDry: lin('#A8A65A'),
  meadow: lin('#7DA852'), forestFloor: lin('#3F5A2E'), rock: lin('#7D776E'), rockDark: lin('#4E4A46'), rockWarm: lin('#9A8670'),
  snow: lin('#F2F4F8'), bed: lin('#7A7058'), seabed: lin('#C2B58E'),
  fields: ['#C9B45A', '#A6B84E', '#7EA048', '#D6C27A', '#8E7A4E', '#B7B060', '#9CB05C', '#C8A050'].map(lin),
  hedge: lin('#4A6A32'), road: lin('#CDBB94'),
};

function groundColor(w, x, y, z, ny) {
  const { n, riverX, riverW, level, fieldCell, village } = w;
  const dx = Math.abs(x - riverX(z)), L = level(z), W = riverW(z);
  const slope = 1 - ny;
  const g1 = n.fbm2(x * 0.35 + 7, z * 0.35, { octaves: 3 }), g2 = n.value2(x * 6, z * 6);
  let c = mix3(PAL.grass, PAL.grass2, cl(0.5 + 0.8 * g1));
  c = mix3(c, PAL.grassDry, sm(0.3, 0.8, n.fbm2(x * 0.2 - 4, z * 0.2, { octaves: 2 })) * 0.5);
  // forests darken the floor (trees stand on it)
  c = mix3(c, PAL.forestFloor, forestMask(w, x, y, z, ny) * 0.75);
  // farmland patchwork in the valley
  const fm = farmMask(w, x, y, z, ny);
  if (fm > 0) {
    const f = fieldCell(x, z);
    let fcAt = PAL.fields[Math.floor(f.h * PAL.fields.length) % PAL.fields.length];
    const rows = 0.5 + 0.5 * Math.sin(((x * Math.cos(0.38) - z * Math.sin(0.38)) * 46 + f.h * 30));
    fcAt = mul3(fcAt, 0.92 + 0.1 * rows);
    const hedge = 1 - sm(0.025, 0.06, f.edge);
    c = mix3(c, mix3(fcAt, PAL.hedge, hedge), fm);
  }
  // a road along the river's right bank into the village
  const road = Math.abs(x - (riverX(z) + W * 0.8 + 0.75 + 0.25 * Math.sin(z * 0.4)));
  if (z < 1 && z > -29) c = mix3(c, PAL.road, (1 - sm(0.03, 0.07, road)) * 0.85 * (1 - sm(-26, -29, z)));
  // village square
  const vd = Math.hypot(x - village.x - 1.2, (z - village.z) * 0.8);
  c = mix3(c, mix3(PAL.road, PAL.rockWarm, 0.3), (1 - sm(0.5, 0.9, vd)) * 0.6);
  // banks and beaches
  const wetH = y - Math.max(L, 0);
  c = mix3(c, PAL.sand, (1 - sm(0.04, 0.22, y)) * (z > -6 ? 1 : 0.2));
  c = mix3(c, PAL.bed, (1 - sm(-0.02, 0.06, wetH)) * (dx < W * 1.4 ? 1 : 0));
  if (y < 0) c = mix3(PAL.seabed, PAL.sandWet, sm(-0.05, -0.8, y));
  // rock on steep slopes, warm strata, snow on the peaks
  const strata = 0.5 + 0.5 * Math.sin(y * 5.5 + 2 * n.simplex2(x * 0.3, z * 0.3));
  const rockC = mix3(mix3(PAL.rock, PAL.rockWarm, strata * 0.45), PAL.rockDark, sm(0.3, 0.8, g2) * 0.4);
  c = mix3(c, rockC, sm(0.32, 0.55, slope + 0.05 * g1) + sm(3.2, 5, y) * 0.6);
  const snowLine = 4.1 + 0.9 * n.fbm2(x * 0.2, z * 0.2, { octaves: 3 }) + (z < -80 ? 2.4 : 0);
  c = mix3(c, PAL.snow, sm(snowLine, snowLine + 0.8, y) * (1 - sm(0.5, 0.75, slope)));
  return mul3(c, 0.93 + 0.12 * g2);
}

function farmMask(w, x, y, z, ny) {
  const { riverX, riverW, level, village } = w;
  const dx = Math.abs(x - riverX(z)), L = level(z);
  if (z > -2.5 || z < -29.5) return 0;
  const flat = sm(0.9, 0.97, ny), low = 1 - sm(L + 0.45, L + 1.0, y);
  const band = sm(riverW(z) + 0.25, riverW(z) + 0.6, dx) * (1 - sm(6.5, 9, dx));
  const nearV = Math.hypot(x - village.x, (z - village.z) * 1.2) < 2.3 ? 0 : 1;
  return flat * low * band * nearV * sm(-2.5, -4, z) * (1 - sm(-27, -29.5, z));
}
function forestMask(w, x, y, z, ny) {
  const { n, riverX, riverW, level } = w;
  const dx = Math.abs(x - riverX(z)), L = level(z);
  if (y < Math.max(L, 0) + 0.12 || y > 4.6 + n.simplex2(x * 0.3, z * 0.3)) return 0;
  if (dx < riverW(z) + 0.3) return 0;
  const steep = sm(0.62, 0.75, 1 - ny);
  const f = n.fbm2(x * 0.16 + 21, z * 0.16, { octaves: 4 }) + 0.55 * sm(L + 0.4, L + 1.6, y) - 0.2;
  return sm(0.0, 0.25, f) * (1 - steep) * (1 - farmMask(w, x, y, z, ny));
}

// ───────────────────────────── geometry accumulator ─────────────────────────────
class Geo {
  constructor() { this.P = []; this.N = []; this.C = []; this.I = []; }
  get count() { return this.P.length / 3; }
  v(p, nn, c) { this.P.push(p[0], p[1], p[2]); this.N.push(nn[0], nn[1], nn[2]); this.C.push(c[0], c[1], c[2]); return this.count - 1; }
  tri(a, b, c) { this.I.push(a, b, c); }
  /** Append a mesh scaled / rotated (yaw) / translated, coloured by col(p, n) or its own colours times tint. */
  put(m, pos, s, yaw, col) {
    const b = this.count, cy = Math.cos(yaw), sy = Math.sin(yaw), P = m.positions, Nn = m.normals;
    const sx = Array.isArray(s) ? s[0] : s, syy = Array.isArray(s) ? s[1] : s, sz = Array.isArray(s) ? s[2] : s;
    for (let i = 0; i < P.length; i += 3) {
      const x = P[i] * sx, y = P[i + 1] * syy, z = P[i + 2] * sz;
      const p = [pos[0] + x * cy + z * sy, pos[1] + y, pos[2] - x * sy + z * cy];
      let nx = Nn[i] / sx, ny = Nn[i + 1] / syy, nz = Nn[i + 2] / sz; const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
      const nn = [nx * cy + nz * sy, ny, -nx * sy + nz * cy];
      this.v(p, nn, typeof col === 'function' ? col(p, nn, [P[i], P[i + 1], P[i + 2]]) : col);
    }
    for (const i of m.indices) this.I.push(i + b);
  }
  build() {
    const m = { positions: new Float32Array(this.P), normals: new Float32Array(this.N), uvs: new Float32Array(this.count * 2), colors: new Float32Array(this.C), indices: new Uint32Array(this.I) };
    m.bounds = E.computeBounds(m.positions);
    return m;
  }
}
/** A cone/frustum with its own smooth side normals (y from y0 to y1, radius r0 to r1, s sides). */
function coneMesh(r0, r1, y0, y1, s, capBottom = false) {
  const P = [], N = [], I = [];
  const slope = (r0 - r1) / (y1 - y0);
  for (let k = 0; k <= s; k++) {
    const a = (k / s) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    const nn = V.norm([ca, slope, sa]);
    P.push(ca * r0, y0, sa * r0, ca * r1, y1, sa * r1); N.push(...nn, ...nn);
  }
  for (let k = 0; k < s; k++) { const a = k * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  if (capBottom) { const c = P.length / 3; P.push(0, y0, 0); N.push(0, -1, 0); for (let k = 0; k < s; k++) I.push(c, k * 2 + 2, k * 2); }
  return fixWinding({ positions: new Float32Array(P), normals: new Float32Array(N), indices: new Uint32Array(I) });
}
function fixWinding(m) {
  const P = m.positions, Nn = m.normals, I = m.indices;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    if (g[0] * (Nn[a] + Nn[b] + Nn[c]) + g[1] * (Nn[a + 1] + Nn[b + 1] + Nn[c + 1]) + g[2] * (Nn[a + 2] + Nn[b + 2] + Nn[c + 2]) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
  return m;
}
/** Box with flat faces, base at y = 0. */
function boxMesh(w, h, d) {
  const P = [], N = [], I = [];
  const f = (o, u, v, nn) => { const b = P.length / 3; for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(o[0] + u[0] * a + v[0] * c, o[1] + u[1] * a + v[1] * c, o[2] + u[2] * a + v[2] * c); N.push(...nn); } I.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  const x = w / 2, z = d / 2, y = h / 2;
  f([x, y, 0], [0, 0, z], [0, y, 0], [1, 0, 0]); f([-x, y, 0], [0, 0, z], [0, y, 0], [-1, 0, 0]);
  f([0, y, z], [x, 0, 0], [0, y, 0], [0, 0, 1]); f([0, y, -z], [x, 0, 0], [0, y, 0], [0, 0, -1]);
  f([0, h, 0], [x, 0, 0], [0, 0, z], [0, 1, 0]);
  return fixWinding({ positions: new Float32Array(P), normals: new Float32Array(N), indices: new Uint32Array(I) });
}
/** Gable roof over a w × d footprint at height 0, ridge along x, rise r, small overhang. */
function roofMesh(w, d, r) {
  const x = w / 2 + 0.012, z = d / 2 + 0.014, P = [], N = [], I = [];
  const quad = (a, b, c, dd) => { const nn = V.norm(V.cross(V.sub(b, a), V.sub(dd, a))); const s = P.length / 3; for (const p of [a, b, c, dd]) { P.push(...p); N.push(...nn); } I.push(s, s + 1, s + 2, s, s + 2, s + 3); };
  const tri = (a, b, c) => { const nn = V.norm(V.cross(V.sub(b, a), V.sub(c, a))); const s = P.length / 3; for (const p of [a, b, c]) { P.push(...p); N.push(...nn); } I.push(s, s + 1, s + 2); };
  quad([-x, 0, z], [x, 0, z], [x, r, 0], [-x, r, 0]);
  quad([x, 0, -z], [-x, 0, -z], [-x, r, 0], [x, r, 0]);
  tri([x - 0.012, 0, z - 0.014], [x - 0.012, 0, -z + 0.014], [x - 0.012, r, 0]);
  tri([-x + 0.012, 0, -z + 0.014], [-x + 0.012, 0, z - 0.014], [-x + 0.012, r, 0]);
  return fixWinding({ positions: new Float32Array(P), normals: new Float32Array(N), indices: new Uint32Array(I) });
}

// ───────────────────────────── trees, village, landmarks ─────────────────────────────
function buildTrees(w, seed) {
  const G = new Geo(), rnd = E.makeNoise(seed + 3).rand, { H, n } = w;
  const tierA = coneMesh(1, 0.05, 0, 1, 7, true), tierB = coneMesh(0.75, 0.02, 0.35, 1.25, 7, true);
  const blob = E.icosphere({ radius: 1, detail: 1, displace: (v) => 0.12 * n.simplex3(v[0] * 2.2, v[1] * 2.2, v[2] * 2.2) });
  const trunk = coneMesh(0.08, 0.06, 0, 1, 5);
  const conC = [lin('#2E4A2C'), lin('#36532F'), lin('#28402A'), lin('#3E5A34')];
  const leafC = [lin('#4C7A34'), lin('#5D8A3A'), lin('#6E9440'), lin('#3F6A30'), lin('#7A9A42')];
  const autumnC = [lin('#B5772E'), lin('#C79A3A'), lin('#A8582C')];
  const shade = (c, lo) => (p, nn) => mul3(c, (0.62 + 0.38 * cl(nn[1] * 0.5 + 0.5)) * (0.75 + 0.25 * cl((p[1] - lo) * 4)));
  let count = 0;
  for (let z = 3; z > -50; ) {
    const d = 12 - z, step = 0.15 + 0.0075 * d;
    const half = d * 0.72 + 2;
    for (let x = -half; x < half; x += step) {
      const px = x + (rnd() - 0.5) * step * 0.9, pz = z + (rnd() - 0.5) * step * 0.9;
      const y = H(px, pz);
      const e = 0.08, ny = 1 / Math.hypot((H(px + e, pz) - H(px - e, pz)) / (2 * e), 1, (H(px, pz + e) - H(px, pz - e)) / (2 * e));
      let f = forestMask(w, px, y, pz, ny);
      // hedgerow trees along the field borders
      const fm = farmMask(w, px, y, pz, ny);
      if (fm > 0.5) { const fc = w.fieldCell(px, pz); f = fc.edge < 0.05 && rnd() < 0.25 ? 0.8 : 0; }
      if (f < 0.05 || rnd() > f) continue;
      const scale = (0.85 + 0.5 * rnd()) * (1 + 0.012 * d);
      const conifer = y > 1.6 + 0.8 * n.simplex2(px * 0.2, pz * 0.2) || rnd() < 0.18;
      const yaw = rnd() * 6.28;
      if (conifer) {
        const h = 0.42 * scale, r = 0.13 * scale, c = conC[Math.floor(rnd() * conC.length)];
        G.put(trunk, [px, y - 0.02, pz], [r * 0.5, h * 0.25, r * 0.5], yaw, lin('#4A3828'));
        G.put(tierA, [px, y + h * 0.12, pz], [r, h * 0.55, r], yaw, shade(c, y));
        G.put(tierB, [px, y + h * 0.12, pz], [r, h * 0.7, r], yaw + 0.4, shade(mul3(c, 1.08), y));
      } else {
        const r = 0.13 * scale, h = 0.16 * scale;
        let c = leafC[Math.floor(rnd() * leafC.length)];
        if (rnd() < 0.06) c = autumnC[Math.floor(rnd() * autumnC.length)];
        G.put(trunk, [px, y - 0.02, pz], [r * 0.45, h * 0.9, r * 0.45], yaw, lin('#5A4430'));
        G.put(blob, [px, y + h + r * 0.6, pz], [r, r * 0.9, r], yaw, shade(c, y + h));
      }
      count++;
    }
    z -= step;
  }
  return { mesh: G.build(), count };
}

function buildVillage(w, seed) {
  const rnd = E.makeNoise(seed + 9).rand, { H, riverX, riverW, level, village } = w;
  const walls = new Geo(), roofs = new Geo(), win = new Geo();
  const wallC = ['#EFE6D2', '#E8DCC0', '#F4EEE2', '#D9C6A0', '#E6D2B4', '#CFC2AE'].map(lin);
  const roofC = ['#A8452E', '#B85A36', '#7A3A2C', '#4C5A66', '#8C4A30', '#5E4E48'].map(lin);
  const box = boxMesh(1, 1, 1);
  const placed = [];
  const lights = [];
  const addHouse = (x, z, yaw, wdt, dep, hgt) => {
    const y = H(x, z) - 0.01;
    walls.put(box, [x, y, z], [wdt, hgt, dep], yaw, wallC[Math.floor(rnd() * wallC.length)]);
    roofs.put(roofMesh(wdt, dep, wdt * 0.42), [x, y + hgt, z], 1, yaw, roofC[Math.floor(rnd() * roofC.length)]);
    // two lit windows per house (night only), on the long faces
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    for (const side of [1, -1]) {
      if (rnd() < 0.35) continue;
      const ox = (rnd() - 0.5) * wdt * 0.5, oz = side * (dep / 2 + 0.004);
      const p = [x + ox * cy + oz * sy, y + hgt * 0.55, z - ox * sy + oz * cy];
      win.put(box, p, [0.045, 0.05, 0.004], yaw, [1, 1, 1]);
    }
    placed.push([x, z, Math.max(wdt, dep) * 0.75]);
  };
  // streets: houses along both banks and a cluster on the right bank around the square
  for (let k = 0; k < 140 && placed.length < 74; k++) {
    const z = village.z + (rnd() - 0.5) * 7.5, xr = riverX(z), W = riverW(z);
    const side = rnd() < 0.72 ? 1 : -1;
    const off = W + 0.35 + rnd() * (side > 0 ? 2.6 : 1.3) * (1 - Math.abs(z - village.z) / 4.5);
    if (off < W + 0.3) continue;
    const x = xr + side * off;
    if (placed.some(([px, pz, r]) => Math.hypot(px - x, pz - z) < r + 0.17)) continue;
    const tangent = Math.atan2(riverX(z - 0.5) - riverX(z + 0.5), -1);
    const yaw = tangent + (rnd() < 0.5 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.25;
    const y = H(x, z); if (y < level(z) + 0.08 || y > level(z) + 0.9) continue;
    addHouse(x, z, yaw, 0.2 + rnd() * 0.14, 0.15 + rnd() * 0.06, 0.12 + rnd() * 0.07);
  }
  // a few farmsteads out in the fields
  for (let k = 0; k < 40; k++) {
    const z = -4 - rnd() * 24, xr = riverX(z), x = xr + (rnd() < 0.5 ? -1 : 1) * (riverW(z) + 1.2 + rnd() * 5);
    if (placed.some(([px, pz, r]) => Math.hypot(px - x, pz - z) < r + 0.8)) continue;
    const y = H(x, z); if (y < level(z) + 0.08 || y > level(z) + 0.8) continue;
    const yaw = rnd() * 6.28;
    addHouse(x, z, yaw, 0.22, 0.15, 0.13);
    if (rnd() < 0.6) addHouse(x + 0.3 * Math.cos(yaw), z - 0.3 * Math.sin(yaw), yaw + Math.PI / 2, 0.26, 0.14, 0.1);
  }
  // church: nave + tower + spire on the square
  const cx = village.x + 1.25, cz = village.z - 0.2, cy = H(cx, cz) - 0.01;
  walls.put(box, [cx, cy, cz], [0.42, 0.2, 0.2], 0.3, lin('#EDE6D6'));
  roofs.put(roofMesh(0.42, 0.2, 0.15), [cx, cy + 0.2, cz], 1, 0.3, lin('#5A626A'));
  const tx = cx + 0.25 * Math.cos(0.3), tz = cz - 0.25 * Math.sin(0.3);
  walls.put(box, [tx, cy, tz], [0.12, 0.48, 0.12], 0.3, lin('#EDE6D6'));
  roofs.put(coneMesh(0.095, 0.004, 0, 1, 4), [tx, cy + 0.48, tz], [1, 0.3, 1], 0.3 + Math.PI / 4, lin('#4C5660'));
  win.put(box, [tx, cy + 0.36, tz + 0.062], [0.03, 0.06, 0.004], 0.3, [1, 1, 1]);
  // bridge across the river by the square
  const bz = village.z + 0.9, bxr = riverX(bz), bW = riverW(bz), by = level(bz);
  const bridge = new Geo();
  const yawB = Math.atan2(riverX(bz - 0.5) - riverX(bz + 0.5), -1) + Math.PI / 2;
  bridge.put(box, [bxr, by + 0.08, bz], [bW * 2.9, 0.045, 0.16], yawB, lin('#B8AA92'));
  for (const s of [-0.45, 0, 0.45]) bridge.put(box, [bxr + s * bW * 2 * Math.cos(yawB), by - 0.12, bz - s * bW * 2 * Math.sin(yawB)], [0.07, 0.22, 0.12], yawB, lin('#A89A84'));
  lights.push({ type: 'point', position: [village.x + 0.8, H(village.x, village.z) + 0.6, village.z], color: '#FFB25E', intensity: 0, radius: 4.5, size: 0.4, haze: 0.25, hazeRadius: 2.2 });
  return { walls: walls.build(), roofs: roofs.build(), windows: win.build(), bridge: bridge.build(), lights, houses: placed.length };
}

function buildLighthouse(w) {
  const x = 8.4, z = 1.0, y = w.H(x, z) - 0.02;
  const G = new Geo();
  const tower = E.lathe([[0.16, 0], [0.14, 0.12], [0.11, 0.7], [0.12, 0.72], [0.12, 0.74], [0.09, 0.74]], { segments: 24 });
  G.put(tower, [x, y, z], 1, 0, (p) => (Math.floor((p[1] - y) / 0.14) % 2 ? lin('#B8352E') : lin('#F2EEE6')));
  G.put(boxMesh(0.36, 0.1, 0.2), [x - 0.3, y, z + 0.12], 1, 0.4, lin('#ECE6DA'));
  G.put(roofMesh(0.36, 0.2, 0.1), [x - 0.3, y + 0.1, z + 0.12], 1, 0.4, lin('#5A626A'));
  G.put(coneMesh(0.11, 0.01, 0, 1, 12), [x, y + 0.86, z], [1, 0.1, 1], 0, lin('#2E3238'));
  const lamp = E.icosphere({ radius: 0.075, detail: 2 });
  return { body: G.build(), lamp, lampPos: [x, y + 0.8, z] };
}

function buildBoat() {
  const G = new Geo();
  const hull = E.lathe([[0.0, 0], [0.05, 0.005], [0.07, 0.03], [0.072, 0.045]], { segments: 14 });
  G.put(hull, [0, 0, 0], [1, 1, 2.6], 0, lin('#7A4E32'));
  G.put(boxMesh(0.008, 0.3, 0.008), [0, 0.04, 0.02], 1, 0, lin('#4A3A2A'));
  const P = new Float32Array([0, 0.07, 0.03, 0, 0.33, 0.03, 0, 0.07, -0.13]), N = new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0]);
  G.put({ positions: P, normals: N, indices: new Uint32Array([0, 1, 2]) }, [0, 0, 0], 1, 0, lin('#F4EFE4'));
  G.put({ positions: P, normals: new Float32Array([-1, 0, 0, -1, 0, 0, -1, 0, 0]), indices: new Uint32Array([0, 2, 1]) }, [0, 0, 0], 1, 0, lin('#F4EFE4'));
  return G.build();
}

// ───────────────────────────── water ribbon (river + lake) ─────────────────────────────
function buildRiver(w) {
  const P = [], N = [], C = [], I = [];
  const cols = 10;
  let rows = 0;
  for (let z = 4.5; z > -62; z -= 0.07) {
    const xr = w.riverX(z), W = w.riverW(z), L = w.level(z), dL = Math.abs(w.level(z - 0.1) - w.level(z + 0.1)) / 0.2;
    for (let i = 0; i <= cols; i++) {
      const u = i / cols * 2 - 1;
      P.push(xr + u * W * 1.5, L, z); N.push(0, 1, 0); C.push(cl(dL * 4), 1, 0);
    }
    rows++;
  }
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols; i++) {
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
    I.push(a, c, b, b, c, d);
  }
  const m = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(P.length / 3 * 2), colors: new Float32Array(C), indices: new Uint32Array(I) };
  m.bounds = E.computeBounds(m.positions);
  return fixWinding(m);
}

// ───────────────────────────── WGSL ─────────────────────────────
const WATER_WGSL = /* wgsl */`
struct WP { deep: vec4f, scat: vec4f, prm: vec4f, extra: vec4f };   // deep (linear) + absorption | scatter + foam | waveAmp, waveScale, flow, glint | night lights
@group(1) @binding(0) var<uniform> P: WP;
fn wh(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn wn(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(wh(i), wh(i + vec2f(1.0, 0.0)), u.x), mix(wh(i + vec2f(0.0, 1.0)), wh(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn waveN(p: vec2f, t: f32, river: f32, amp: f32) -> vec3f {
  var g = vec2f(0.0);
  let flow = vec2f(0.0, t * 0.35) * river;
  var dirs = array<vec2f, 4>(vec2f(0.8, 0.6), vec2f(-0.6, 0.8), vec2f(0.95, -0.3), vec2f(0.2, 1.0));
  var ks = array<f32, 4>(3.1, 5.3, 8.9, 14.7);
  for (var i = 0; i < 4; i++) {
    let k = ks[i] * P.prm.y;
    let ph = dot(p + flow, dirs[i]) * k - t * sqrt(k * 9.8) * 0.18 + f32(i) * 1.7;
    g += dirs[i] * k * cos(ph) * amp / ks[i];
  }
  let q = (p + flow) * 6.0;
  g += (vec2f(wn(q + vec2f(t * 0.3, 0.0)), wn(q * 1.7 + vec2f(3.1, -t * 0.25))) - vec2f(0.5)) * amp * 1.4;
  return normalize(vec3f(-g.x, 1.0, -g.y));
}
struct WOut { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) fl: vec3f };
@vertex fn vs_water(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> WOut {
  var o: WOut; o.wp = p; o.fl = col; o.pos = F.viewProj * vec4f(p, 1.0); return o;
}
@fragment fn fs_water(v: WOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let river = v.fl.y;
  let fc = v.pos.xy;
  let uv = fc * F.viewport.zw;
  let Vd = normalize(F.camPos.xyz - v.wp);
  let dist = length(F.camPos.xyz - v.wp);
  let amp = P.prm.x * mix(1.0, 0.3, river) / (1.0 + dist * 0.02);
  let N = waveN(v.wp.xz, t, river, amp);
  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick = max(linDepth(d0) - surfD, 0.0);
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  var ruv = uv + vec2f(-Nv.x, Nv.y) * 0.025 * sat(thick * 2.0) / (1.0 + dist * 0.05);
  let dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), F.viewport.xy - vec2f(1.0)));
  if (linDepth(dr) < surfD) { ruv = uv; }
  let bg = sampleOpaque(ruv);
  let depthV = thick * max(Vd.y, 0.04);
  let sigma = -log(max(P.deep.rgb, vec3f(0.003))) * P.deep.w;
  let T = exp(-sigma * thick * 0.6);
  var body = bg * T + P.scat.rgb * irradiance(vec3f(0.0, 1.0, 0.0)) * 0.55 * (vec3f(1.0) - T);
  // Fresnel sky reflection + sun / moon glint
  let nv = sat(dot(N, Vd));
  let fr = min(0.02 + 0.98 * pow(1.0 - nv, 5.0), 0.62);
  let R0 = reflect(-Vd, N);
  let R = normalize(vec3f(R0.x, max(R0.y, 0.03), R0.z));
  let refl = envColor(R, 0.04, 0.0) * F.ambient.w;
  let L = normalize(F.sunDir.xyz);
  let H = normalize(L + Vd);
  let nh = sat(dot(N, H));
  let sh = shadowAt(v.wp, vec3f(0.0, 1.0, 0.0), fc);
  let glint = pow(nh, 1400.0) * 14.0 + pow(nh, 160.0) * 0.5;
  var c = body * (1.0 - fr) + refl * fr + F.sunColor.rgb * glint * P.prm.w * sh * sat(L.y * 4.0 + 0.2);
  // night: warm village light trails on the water (reflections of the lit windows, faked)
  // shore foam and rapids
  let edge = 1.0 - smoothstep(0.0, mix(0.045, 0.012, river), depthV);
  let foamN = wn(v.wp.xz * 22.0 + vec2f(t * 0.4, -t * 0.3 - t * river)) * wn(v.wp.xz * 9.0 - vec2f(t * 0.2, 0.0));
  let rapids = v.fl.x;
  let foam = sat(edge * (0.3 + foamN) * mix(0.8, 0.25, river) + rapids * smoothstep(0.25, 0.6, foamN + rapids * 0.3)) * P.scat.w;
  c = mix(c, irradiance(vec3f(0.0, 1.0, 0.0)) * 0.9 + F.sunColor.rgb * sat(L.y) * 0.35, foam * 0.85);
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

const MAX_PUFF = 220;
const SKY_WGSL = /* wgsl */`
struct SP { prm: vec4f, glow: vec4f, cbase: vec4f, cshade: vec4f, puff: array<vec4f, ${MAX_PUFF}> };   // stars, moon, cloud amount, - | sun glow colour + strength | cloud lit colour | cloud shadow colour
@group(1) @binding(0) var<uniform> S: SP;
fn sh1(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(127.1, 311.7, 74.7))) * 43758.5453); }
struct SkyOut { @builtin(position) pos: vec4f, @location(0) ndc: vec2f };
@vertex fn vs_sky(@builtin(vertex_index) vi: u32) -> SkyOut {
  var q = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: SkyOut; o.ndc = q[vi]; o.pos = vec4f(q[vi], 0.99999, 1.0); return o;
}
@fragment fn fs_sky(v: SkyOut) -> @location(0) vec4f {
  let w = F.invViewProj * vec4f(v.ndc, 1.0, 1.0);
  let d = normalize(w.xyz / w.w - F.camPos.xyz);
  let L = normalize(F.sunDir.xyz);
  let cs = dot(d, L);
  var c = S.glow.rgb * S.glow.w * (pow(sat(cs), 6.0) * 0.6 + pow(sat(cs), 60.0) * 1.5) * smoothstep(-0.05, 0.1, d.y);
  // sun disc (day / dawn / dusk) or moon (night)
  let disc = smoothstep(0.99955, 0.99975, cs);
  c += mix(S.glow.rgb * 14.0, vec3f(2.4, 2.5, 2.7) * (0.75 + 0.25 * sh1(floor(d * 900.0))), S.prm.y) * disc * smoothstep(-0.02, 0.02, d.y);
  // stars
  if (S.prm.x > 0.0 && d.y > 0.0) {
    let g = d * 260.0;
    let id = floor(g);
    let h = sh1(id);
    let f = fract(g) - vec3f(0.5);
    let s = smoothstep(0.12, 0.0, length(f)) * step(0.985, h) * (0.5 + 2.5 * fract(h * 37.0));
    let tw = 0.7 + 0.3 * sin(F.camPos.w * (1.5 + h * 3.0) + h * 40.0);
    c += vec3f(0.85, 0.9, 1.0) * s * tw * S.prm.x * smoothstep(0.02, 0.25, d.y);
  }
  return vec4f(c, 0.0);
}

struct POut { @builtin(position) pos: vec4f, @location(0) q: vec2f, @location(1) wp: vec3f, @location(2) @interpolate(flat) id: u32 };
@vertex fn vs_puff(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> POut {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let pf = S.puff[ii];
  let q = corners[vi];
  let right = vec3f(F.view[0][0], F.view[1][0], F.view[2][0]);
  let up = vec3f(F.view[0][1], F.view[1][1], F.view[2][1]);
  let wp = pf.xyz + (right * q.x + up * q.y * 0.62) * pf.w;
  var o: POut; o.q = q; o.wp = pf.xyz; o.id = ii; o.pos = F.viewProj * vec4f(wp, 1.0);
  if (pf.w <= 0.0) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); }
  return o;
}
fn vn2(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  let a = sh1(vec3f(i, 1.0)); let b = sh1(vec3f(i + vec2f(1.0, 0.0), 1.0)); let c = sh1(vec3f(i + vec2f(0.0, 1.0), 1.0)); let e = sh1(vec3f(i + vec2f(1.0, 1.0), 1.0));
  return mix(mix(a, b, u.x), mix(c, e, u.x), u.y);
}
@fragment fn fs_puff(v: POut) -> @location(0) vec4f {
  let r = length(v.q);
  if (r > 1.0) { discard; }
  let seed = f32(v.id) * 7.13;
  let t = F.camPos.w;
  let nz = vn2(v.q * 2.2 + vec2f(seed, t * 0.03)) * 0.6 + vn2(v.q * 5.0 + vec2f(-seed, t * 0.05)) * 0.4;
  var a = smoothstep(1.0, 0.25, r + (nz - 0.5) * 0.55) * S.prm.z;
  // soft where the puff dips into terrain
  let sceneD = linDepth(opaqueDepthAt(v.pos.xy));
  a *= sat((sceneD - linDepth(v.pos.z)) / 1.2);
  if (a < 0.003) { discard; }
  let right = vec3f(F.view[0][0], F.view[1][0], F.view[2][0]);
  let up = vec3f(F.view[0][1], F.view[1][1], F.view[2][1]);
  let toCam = normalize(F.camPos.xyz - v.wp);
  let n = normalize(right * v.q.x + up * v.q.y + toCam * sqrt(max(1.0 - r * r, 0.0)));
  let L = normalize(F.sunDir.xyz);
  let lit = sat(dot(n, L) * 0.6 + 0.4 + (nz - 0.5) * 0.3);
  let silver = pow(sat(dot(-toCam, L)), 4.0) * smoothstep(0.6, 1.0, r) * 1.5;
  var col = mix(S.cshade.rgb, S.cbase.rgb, lit) * (irradiance(n) * 0.55 + F.sunColor.rgb * 0.22 * (lit + silver));
  col = fogMix(col, v.wp);
  return vec4f(col * a, a);
}
`;

// ───────────────────────────── createWorldVista ─────────────────────────────
/**
 * opts: seed (7), time ('golden' | 'dawn' | 'day' | 'night'), clouds (1), autoUpdate (true), boats (true).
 * Returns { setTime(key), update(t, dt), dispose(), ready, stats, camera: WORLD_VISTA_CAMERA, grade() }.
 */
export function createWorldVista(engine, scene, opts = {}) {
  const seed = opts.seed ?? 7;
  const w = makeWorld(seed);
  const items = [], lights = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const t0 = performance.now();
  const terrain = buildTerrain(w);
  const trees = buildTrees(w, seed);
  const vil = buildVillage(w, seed);
  const lh = buildLighthouse(w);
  const river = buildRiver(w);
  const boatMesh = buildBoat();
  add(terrain, { color: '#FFFFFF', roughness: 0.93, castShadow: true });
  add(trees.mesh, { color: '#FFFFFF', roughness: 0.85 });
  add(vil.walls, { color: '#FFFFFF', roughness: 0.8 });
  add(vil.roofs, { color: '#FFFFFF', roughness: 0.7 });
  add(vil.bridge, { color: '#FFFFFF', roughness: 0.85 });
  add(lh.body, { color: '#FFFFFF', roughness: 0.6 });
  const winItem = add(vil.windows, { color: '#201810', emissive: '#FFB45C', emissiveStrength: 0, castShadow: false, receiveShadow: false });
  const lampItem = add(lh.lamp, { color: '#FFF4D8', emissive: '#FFE6A8', emissiveStrength: 0, castShadow: false, receiveShadow: false }, { position: lh.lampPos });
  const boats = [];
  if (opts.boats !== false) {
    const rnd = E.makeNoise(seed + 31).rand;
    for (let k = 0; k < 5; k++) {
      const b = { x: -9 + k * 4.2 + rnd() * 2, z: 2.2 + rnd() * 4.5, sp: 0.04 + rnd() * 0.05, ph: rnd() * 6.28, s: 0.9 + rnd() * 0.5 };
      b.item = add(boatMesh, { color: '#FFFFFF', roughness: 0.6 }, { position: [b.x, -0.01, b.z], rotation: [0, Math.PI / 2, 0], scale: b.s });
      boats.push(b);
    }
  }
  for (const L of vil.lights) lights.push(scene.addLight(L));
  const lampLight = scene.addLight({ type: 'point', position: lh.lampPos, color: '#FFD890', intensity: 0, radius: 5, size: 0.06, haze: 0.9, hazeRadius: 0.8 });
  lights.push(lampLight);
  scene.shadow.fit = { center: [0, 0.5, -13], radius: 24 };

  // clouds: a few drifting banks over the middle distance, low wisps around the range
  const crnd = E.makeNoise(seed + 51).rand;
  const clouds = [];
  for (let k = 0; k < 11; k++) {
    // banks in the sky band: high and far, above and beyond the range, so the valley stays clear
    const c = { x: (crnd() - 0.5) * 80, y: 9 + crnd() * 5, z: -62 - crnd() * 40, puffs: [] };
    const np = 9 + Math.floor(crnd() * 6), span = 3 + crnd() * 3;
    for (let i = 0; i < np; i++) {
      const u = (i / (np - 1)) * 2 - 1;
      c.puffs.push({ dx: u * span + (crnd() - 0.5) * 1.2, dy: (1 - u * u) * 0.9 * crnd(), dz: (crnd() - 0.5) * 2, r: 1.8 + crnd() * 1.6 * (1 - 0.5 * u * u) });
    }
    clouds.push(c);
  }

  // ── GPU ──
  const dev = engine.device;
  const wData = new Float32Array(16), wBuf = dev.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const sFloats = 16 + MAX_PUFF * 4, sData = new Float32Array(sFloats), sBuf = dev.createBuffer({ size: sFloats * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const bgl = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
  const wBG = dev.createBindGroup({ layout: bgl, entries: [{ binding: 0, resource: { buffer: wBuf } }] });
  const sBG = dev.createBindGroup({ layout: bgl, entries: [{ binding: 0, resource: { buffer: sBuf } }] });
  const sea = { positions: new Float32Array([-260, 0, -260, 260, 0, -260, 260, 0, 60, -260, 0, 60]), normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), uvs: new Float32Array(8), colors: new Float32Array(12), indices: new Uint32Array([0, 2, 1, 0, 3, 2]) };
  sea.bounds = E.computeBounds(sea.positions);
  let pipes = null, disposed = false;
  const ready = (async () => {
    const mk = async (label, code) => { const m = dev.createShaderModule({ label, code }); const info = await m.getCompilationInfo(); for (const x of info.messages) if (x.type === 'error') { console.error(`[world-vista] ${label} L${x.lineNum}: ${x.message}`); E.gpuErrors.push('world-vista: ' + x.message); return null; } return m; };
    const [mW, mS] = await Promise.all([mk('vista-water', E.WGSL.frame + E.WGSL.trans + WATER_WGSL), mk('vista-sky', E.WGSL.frame + E.WGSL.trans + SKY_WGSL)]);
    if (!mW || !mS) return false;
    const layout = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, bgl, engine.layouts.trans] });
    const ms = { count: engine.formats.sampleCount }, color = engine.formats.color;
    const ro = { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' };
    const premul = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const additive = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const mkP = (mod, entry, { buf = true, blend = null, cull = 'none' } = {}) => dev.createRenderPipelineAsync({ layout,
      vertex: { module: mod, entryPoint: 'vs_' + entry, buffers: buf ? [E.VERTEX_LAYOUT] : [] },
      fragment: { module: mod, entryPoint: 'fs_' + entry, targets: [{ format: color, ...(blend ? { blend } : {}) }] },
      primitive: { cullMode: cull }, depthStencil: ro, multisample: ms });
    try {
      const [water, sky, puff] = await Promise.all([mkP(mW, 'water'), mkP(mS, 'sky', { buf: false, blend: additive }), mkP(mS, 'puff', { buf: false, blend: premul })]);
      if (disposed) return false;
      pipes = { water, sky, puff }; scene.changed(); return true;
    } catch (e) { console.error('[world-vista] pipeline', e); E.gpuErrors.push('world-vista: ' + e.message); return false; }
  })();

  let cur = null, nPuff = 0;
  const draw = (p, mesh) => { const g = engine.upload(mesh); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); };
  const prevTrans = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    writeSky(ctx.camera.eye, simT);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setBindGroup(1, wBG);
    p.setPipeline(pipes.water); draw(p, sea); draw(p, river);
    p.setBindGroup(1, sBG);
    p.setPipeline(pipes.sky); p.draw(3);
    if (nPuff) { p.setPipeline(pipes.puff); p.draw(6, nPuff); }
  };
  scene.onTransparent = onTransparent;

  const writeSky = (eye, t) => {
    const T = cur;
    const list = [];
    for (const c of clouds) {
      const cx = ((c.x + t * 0.12 + 40) % 80 + 80) % 80 - 40;
      for (const q of c.puffs) list.push([cx + q.dx, c.y + q.dy, c.z + q.dz, q.r]);
    }
    list.sort((a, b) => Math.hypot(b[0] - eye[0], b[1] - eye[1], b[2] - eye[2]) - Math.hypot(a[0] - eye[0], a[1] - eye[1], a[2] - eye[2]));
    nPuff = Math.min(MAX_PUFF, list.length);
    sData.fill(0);
    const amount = T.cloud.amount * (opts.clouds ?? 1);
    sData.set([T.sky.stars, T.sky.moon, amount, 0, ...lin(T.sky.sunGlow), T.sky.glow, ...lin(T.cloud.base), 0, ...lin(T.cloud.shade), 0], 0);
    for (let i = 0; i < nPuff; i++) sData.set(list[i], 16 + i * 4);
    if (amount <= 0) nPuff = 0;
    dev.queue.writeBuffer(sBuf, 0, sData);
  };
  const setTime = (key) => {
    cur = WORLD_VISTA_TIMES[key] || WORLD_VISTA_TIMES.golden;
    scene.setEnvironment(cur.env);
    const W = cur.water;
    wData.set([...lin(W.deep), 0.55, ...lin(W.scat), W.foam, 0.5, 1.0, 1.0, 1.0, cur.night, 0, 0, 0]);
    dev.queue.writeBuffer(wBuf, 0, wData);
    const nt = cur.night;
    winItem.material.emissiveStrength = 3.2 * sm(0.05, 0.6, nt); winItem.set({ visible: nt > 0.05 });
    lampItem.material.emissiveStrength = 14 * sm(0.1, 0.6, nt);
    lampLight.intensity = 2.4 * sm(0.1, 0.6, nt);
    for (const l of lights) if (l !== lampLight) l.intensity = 2.2 * sm(0.05, 0.8, nt);
    scene.changed();
  };
  setTime(opts.time || 'golden');

  let simT = 0, lastT = null;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t; simT += Math.min(Math.max(dt, 0), 0.1);
    for (const b of boats) {
      b.x += b.sp * Math.min(dt, 0.1); if (b.x > 16) b.x = -16;
      b.item.position = [b.x, -0.012 + 0.008 * Math.sin(simT * 1.3 + b.ph), b.z];
      b.item.rotation = [0.04 * Math.sin(simT * 1.1 + b.ph), Math.PI / 2, 0.05 * Math.sin(simT * 0.9 + b.ph * 2)];
    }
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  const dispose = () => {
    if (disposed) return; disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) scene.removeLight(l);
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    wBuf.destroy(); sBuf.destroy();
    scene.changed();
  };
  const stats = { buildMs: Math.round(performance.now() - t0), terrain: terrain.positions.length / 3, trees: trees.count, treeVerts: trees.mesh.positions.length / 3, houses: vil.houses };
  return { setTime, update, dispose, ready, stats, camera: WORLD_VISTA_CAMERA, grade: () => cur.grade, time: () => cur };
}
export const _vistaInternal = { makeWorld, farmMask, forestMask };
