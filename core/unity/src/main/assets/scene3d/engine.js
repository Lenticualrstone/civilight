// Civilight 3D prototype engine — native WebGPU + WGSL, no libraries, no textures, no network.
// One device + one canvas, many viewports (cards). HDR rgba16float, 4x MSAA, key-light PCF shadows,
// analytic studio environment, PBR-ish materials with transmission-lite (refraction of the opaque pass),
// soft bloom, neutral / ACES tone mapping, manual sRGB encode.

const PI = Math.PI;
export const gpuErrors = (globalThis.__gpuErrors ||= []);
function reportError(where, msg) {
  gpuErrors.push(where + ': ' + msg);
  console.error('[engine] ' + where + ': ' + msg);
}

// ───────────────────────────── colour ─────────────────────────────
const _cc = new Map();
export function srgbToLinear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
function hexParts(h) {
  h = h.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
/** '#rrggbb' (sRGB) -> linear [r,g,b]; arrays are taken as linear already; number -> grey. */
export function color(v) {
  if (v == null) return [1, 1, 1];
  if (Array.isArray(v) || ArrayBuffer.isView(v)) return v;
  if (typeof v === 'number') return [v, v, v];
  let r = _cc.get(v);
  if (!r) { r = hexParts(v).map(srgbToLinear); _cc.set(v, r); }
  return r;
}
export function hexToSrgb(v) { return hexParts(v); }

// ───────────────────────────── math ─────────────────────────────
export const vec3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};
const V = vec3;

export const mat4 = {
  identity() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
  multiply(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
    }
    return o;
  },
  /** WebGPU depth 0..1, right-handed, looks down -z. */
  perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), m = new Float32Array(16);
    m[0] = f / aspect; m[5] = f; m[10] = far / (near - far); m[11] = -1; m[14] = (near * far) / (near - far);
    return m;
  },
  ortho(l, r, b, t, n, f) {
    const m = mat4.identity();
    m[0] = 2 / (r - l); m[5] = 2 / (t - b); m[10] = 1 / (n - f);
    m[12] = -(r + l) / (r - l); m[13] = -(t + b) / (t - b); m[14] = n / (n - f);
    return m;
  },
  lookAt(eye, target, up = [0, 1, 0]) {
    const z = V.norm(V.sub(eye, target)); const x = V.norm(V.cross(up, z)); const y = V.cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
      -V.dot(x, eye), -V.dot(y, eye), -V.dot(z, eye), 1]);
  },
  invert(a) {
    const o = new Float32Array(16);
    const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = a;
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11,
      b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30,
      b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return mat4.identity();
    det = 1 / det;
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return o;
  },
  transpose(a) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) o[i * 4 + j] = a[j * 4 + i]; return o; },
  translation(p) { const m = mat4.identity(); m[12] = p[0]; m[13] = p[1]; m[14] = p[2]; return m; },
  scaling(s) { const m = mat4.identity(); m[0] = s[0]; m[5] = s[1]; m[10] = s[2]; return m; },
  rotX(a) { const m = mat4.identity(), c = Math.cos(a), s = Math.sin(a); m[5] = c; m[6] = s; m[9] = -s; m[10] = c; return m; },
  rotY(a) { const m = mat4.identity(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[2] = -s; m[8] = s; m[10] = c; return m; },
  rotZ(a) { const m = mat4.identity(), c = Math.cos(a), s = Math.sin(a); m[0] = c; m[1] = s; m[4] = -s; m[5] = c; return m; },
  /** T * Rz * Ry * Rx * S  (euler radians, applied X then Y then Z). */
  trs(p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
    if (typeof s === 'number') s = [s, s, s];
    let m = mat4.translation(p);
    if (r[2]) m = mat4.multiply(m, mat4.rotZ(r[2]));
    if (r[1]) m = mat4.multiply(m, mat4.rotY(r[1]));
    if (r[0]) m = mat4.multiply(m, mat4.rotX(r[0]));
    return mat4.multiply(m, mat4.scaling(s));
  },
  transformPoint(m, p) {
    const x = p[0], y = p[1], z = p[2], w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
    return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w];
  },
};

// ───────────────────────────── noise ─────────────────────────────
/** Seeded noise set. All functions return roughly -1..1. */
export function makeNoise(seed = 1) {
  let s = (seed >>> 0) || 1;
  const rand = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const p = new Uint8Array(256); for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  const perm = new Uint8Array(512); for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const g3 = [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a, b, t) => a + (b - a) * t;
  const h2 = (i, j) => perm[(i & 255) + perm[j & 255]] / 127.5 - 1;
  const h3 = (i, j, k) => perm[(i & 255) + perm[(j & 255) + perm[k & 255]]] / 127.5 - 1;
  function value2(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), u = fade(x - xi), v = fade(y - yi);
    return lerp(lerp(h2(xi, yi), h2(xi + 1, yi), u), lerp(h2(xi, yi + 1), h2(xi + 1, yi + 1), u), v);
  }
  function value3(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
    const a = lerp(lerp(h3(xi, yi, zi), h3(xi + 1, yi, zi), u), lerp(h3(xi, yi + 1, zi), h3(xi + 1, yi + 1, zi), u), v);
    const b = lerp(lerp(h3(xi, yi, zi + 1), h3(xi + 1, yi, zi + 1), u), lerp(h3(xi, yi + 1, zi + 1), h3(xi + 1, yi + 1, zi + 1), u), v);
    return lerp(a, b, w);
  }
  const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
  function simplex2(xin, yin) {
    const s0 = (xin + yin) * F2, i = Math.floor(xin + s0), j = Math.floor(yin + s0), t = (i + j) * G2;
    const x0 = xin - (i - t), y0 = yin - (j - t);
    const i1 = x0 > y0 ? 1 : 0, j1 = x0 > y0 ? 0 : 1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    const c = (gx, x, y) => { let tt = 0.5 - x * x - y * y; if (tt < 0) return 0; tt *= tt; const g = g3[gx]; return tt * tt * (g[0] * x + g[1] * y); };
    return 70 * (c(perm[ii + perm[jj]] % 12, x0, y0) + c(perm[ii + i1 + perm[jj + j1]] % 12, x1, y1) + c(perm[ii + 1 + perm[jj + 1]] % 12, x2, y2));
  }
  function simplex3(xin, yin, zin) {
    const F3 = 1 / 3, G3 = 1 / 6;
    const s0 = (xin + yin + zin) * F3, i = Math.floor(xin + s0), j = Math.floor(yin + s0), k = Math.floor(zin + s0);
    const t = (i + j + k) * G3, x0 = xin - (i - t), y0 = yin - (j - t), z0 = zin - (k - t);
    let i1, j1, k1, i2, j2, k2;
    if (x0 >= y0) {
      if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; } else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; } else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
    } else {
      if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; } else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; } else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
    }
    const x1 = x0 - i1 + G3, y1 = y0 - j1 + G3, z1 = z0 - k1 + G3, x2 = x0 - i2 + 2 * G3, y2 = y0 - j2 + 2 * G3, z2 = z0 - k2 + 2 * G3;
    const x3 = x0 - 1 + 0.5, y3 = y0 - 1 + 0.5, z3 = z0 - 1 + 0.5;
    const ii = i & 255, jj = j & 255, kk = k & 255;
    const c = (gi, x, y, z) => { let tt = 0.6 - x * x - y * y - z * z; if (tt < 0) return 0; tt *= tt; const g = g3[gi]; return tt * tt * (g[0] * x + g[1] * y + g[2] * z); };
    return 32 * (c(perm[ii + perm[jj + perm[kk]]] % 12, x0, y0, z0) + c(perm[ii + i1 + perm[jj + j1 + perm[kk + k1]]] % 12, x1, y1, z1)
      + c(perm[ii + i2 + perm[jj + j2 + perm[kk + k2]]] % 12, x2, y2, z2) + c(perm[ii + 1 + perm[jj + 1 + perm[kk + 1]]] % 12, x3, y3, z3));
  }
  function fbm(fn, x, y, z, { octaves = 5, lacunarity = 2, gain = 0.5 } = {}) {
    let a = 0.5, f = 1, sum = 0, norm = 0;
    for (let o = 0; o < octaves; o++) { sum += a * (z === undefined ? fn(x * f, y * f) : fn(x * f, y * f, z * f)); norm += a; a *= gain; f *= lacunarity; }
    return sum / norm;
  }
  return {
    rand, value2, value3, simplex2, simplex3,
    fbm2: (x, y, o) => fbm(simplex2, x, y, undefined, o),
    fbm3: (x, y, z, o) => fbm(simplex3, x, y, z, o),
  };
}
export const noise = makeNoise(1337);

// ───────────────────────────── geometry ─────────────────────────────
// Mesh = { positions, normals, uvs, colors (Float32Array), indices (Uint32Array), bounds:{min,max} }
class MeshBuilder {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  get count() { return this.p.length / 3; }
  vert(p, n, uv = [0, 0], c = [1, 1, 1]) { this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.u.push(uv[0], uv[1]); this.c.push(c[0], c[1], c[2]); return this.count - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  /** Flip every triangle whose geometric normal disagrees with its vertex normals (makes winding CCW-outside). */
  fixWinding() {
    const P = this.p, N = this.n, I = this.i;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
      const g = V.cross(e1, e2);
      const s = g[0] * (N[a] + N[b] + N[c]) + g[1] * (N[a + 1] + N[b + 1] + N[c + 1]) + g[2] * (N[a + 2] + N[b + 2] + N[c + 2]);
      if (s < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
    }
    return this;
  }
  build(colorOpt) {
    const m = { positions: new Float32Array(this.p), normals: new Float32Array(this.n), uvs: new Float32Array(this.u), colors: new Float32Array(this.c), indices: new Uint32Array(this.i) };
    if (colorOpt) paintMesh(m, colorOpt);
    m.bounds = computeBounds(m.positions);
    return m;
  }
}
export function computeBounds(pos) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[i + k]); max[k] = Math.max(max[k], pos[i + k]); }
  return { min, max };
}
/** Vertex colours: colour = [r,g,b] linear / '#hex' / fn(position, normal) -> colour. */
export function paintMesh(mesh, col) {
  const P = mesh.positions, N = mesh.normals, C = mesh.colors;
  for (let i = 0; i < P.length; i += 3) {
    const c = color(typeof col === 'function' ? col([P[i], P[i + 1], P[i + 2]], [N[i], N[i + 1], N[i + 2]]) : col);
    C[i] = c[0]; C[i + 1] = c[1]; C[i + 2] = c[2];
  }
  return mesh;
}
/** Recompute smooth area-weighted normals. */
export function computeNormals(mesh) {
  const P = mesh.positions, I = mesh.indices, N = new Float32Array(P.length);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    for (const v of [a, b, c]) { N[v] += g[0]; N[v + 1] += g[1]; N[v + 2] += g[2]; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  mesh.normals = N; return mesh;
}
export function transformMesh(mesh, m) {
  const nm = mat4.transpose(mat4.invert(m));
  const P = new Float32Array(mesh.positions), N = new Float32Array(mesh.normals);
  for (let i = 0; i < P.length; i += 3) {
    const p = mat4.transformPoint(m, [P[i], P[i + 1], P[i + 2]]); P[i] = p[0]; P[i + 1] = p[1]; P[i + 2] = p[2];
    const x = N[i], y = N[i + 1], z = N[i + 2];
    const n = V.norm([nm[0] * x + nm[4] * y + nm[8] * z, nm[1] * x + nm[5] * y + nm[9] * z, nm[2] * x + nm[6] * y + nm[10] * z]);
    N[i] = n[0]; N[i + 1] = n[1]; N[i + 2] = n[2];
  }
  return { positions: P, normals: N, uvs: new Float32Array(mesh.uvs), colors: new Float32Array(mesh.colors), indices: new Uint32Array(mesh.indices), bounds: computeBounds(P) };
}
export function mergeMeshes(list) {
  const b = new MeshBuilder();
  for (const m of list) {
    const base = b.count;
    b.p.push(...m.positions); b.n.push(...m.normals); b.u.push(...m.uvs); b.c.push(...m.colors);
    for (const i of m.indices) b.i.push(i + base);
  }
  return b.build();
}

function axisCoords(H, Hi, r, seg, inner) {
  const arc = Math.max(1, Math.ceil(seg / 2)), out = [];
  if (r > 0) for (let k = arc; k >= 1; k--) out.push(-(Hi + r * Math.tan((k / arc) * PI / 4)));
  const n = Hi > 1e-6 ? inner : 0;
  for (let k = 0; k <= n; k++) out.push(n ? -Hi + (2 * Hi * k) / n : 0);
  if (r > 0) for (let k = 1; k <= arc; k++) out.push(Hi + r * Math.tan((k / arc) * PI / 4));
  return out;
}
/** Box with rounded edges, centred at origin. seg = segments per 90° edge. */
export function roundedBox({ width = 1, height = 1, depth = 1, radius = 0.1, segments = 10, inner = 4, color: col } = {}) {
  const H = [width / 2, height / 2, depth / 2];
  const r = Math.max(0, Math.min(radius, ...H));
  const Hi = H.map((x) => x - r);
  const coords = H.map((h, k) => axisCoords(h, Hi[k], r, segments, inner));
  const b = new MeshBuilder();
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
    const bA = (a + 1) % 3, cA = (a + 2) % 3, U = coords[bA], W = coords[cA], base = b.count;
    for (let j = 0; j < W.length; j++) for (let i = 0; i < U.length; i++) {
      const P = [0, 0, 0]; P[a] = s * H[a]; P[bA] = U[i]; P[cA] = W[j];
      const C = P.map((v, k) => Math.max(-Hi[k], Math.min(Hi[k], v)));
      const d = V.sub(P, C), l = V.len(d);
      let N, pos;
      if (l < 1e-9 || r === 0) { N = [0, 0, 0]; N[a] = s; pos = P; } else { N = V.scale(d, 1 / l); pos = V.add(C, V.scale(N, r)); }
      b.vert(pos, N, [i / (U.length - 1), j / (W.length - 1)]);
    }
    const nu = U.length;
    for (let j = 0; j < W.length - 1; j++) for (let i = 0; i < nu - 1; i++) {
      const q = base + j * nu + i; b.quad(q, q + 1, q + 1 + nu, q + nu);
    }
  }
  return b.fixWinding().build(col);
}

/** Revolve a 2D profile [[r,y],...] (bottom→top) around the Y axis. Repeat a point to get a hard edge. */
export function lathe(profile, { segments = 64, color: col } = {}) {
  const n = profile.length, b = new MeshBuilder();
  const same = (a, c) => Math.abs(a[0] - c[0]) < 1e-9 && Math.abs(a[1] - c[1]) < 1e-9;
  const n2 = profile.map((p, i) => {
    const prev = i > 0 && !same(profile[i - 1], p) ? profile[i - 1] : null;
    const next = i < n - 1 && !same(profile[i + 1], p) ? profile[i + 1] : null;
    let t = [0, 0];
    const dupNext = i < n - 1 && same(profile[i + 1], p), dupPrev = i > 0 && same(profile[i - 1], p);
    if (prev && !dupNext) { const d = [p[0] - prev[0], p[1] - prev[1]], l = Math.hypot(...d); t[0] += d[0] / l; t[1] += d[1] / l; }
    if (next && !dupPrev) { const d = [next[0] - p[0], next[1] - p[1]], l = Math.hypot(...d); t[0] += d[0] / l; t[1] += d[1] / l; }
    if (!t[0] && !t[1]) t = [0, 1];
    const l = Math.hypot(t[0], t[1]); return [t[1] / l, -t[0] / l];
  });
  for (let j = 0; j <= segments; j++) {
    const a = (j / segments) * PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    for (let i = 0; i < n; i++) {
      const [r, y] = profile[i];
      b.vert([r * ca, y, r * sa], [n2[i][0] * ca, n2[i][1], n2[i][0] * sa], [j / segments, i / (n - 1)]);
    }
  }
  for (let j = 0; j < segments; j++) for (let i = 0; i < n - 1; i++) {
    const q = j * n + i; b.quad(q, q + 1, q + 1 + n, q + n);
  }
  return b.fixWinding().build(col);
}

/** Catmull-Rom sample of control points. Returns `samples+1` points (or `samples` if closed). */
export function catmullRom(pts, samples = 64, closed = false) {
  const n = pts.length, out = [];
  const get = (i) => closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))];
  const segs = closed ? n : n - 1, total = closed ? samples : samples + 1;
  for (let s = 0; s < total; s++) {
    const u = (s / samples) * segs, i = Math.min(Math.floor(u), segs - 1), t = u - i;
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2), t2 = t * t, t3 = t2 * t;
    out.push([0, 1, 2].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
  }
  return out;
}
function rotateAround(v, axis, ang) {
  const c = Math.cos(ang), s = Math.sin(ang), d = V.dot(axis, v), x = V.cross(axis, v);
  return [v[0] * c + x[0] * s + axis[0] * d * (1 - c), v[1] * c + x[1] * s + axis[1] * d * (1 - c), v[2] * c + x[2] * s + axis[2] * d * (1 - c)];
}
/** Sweep a circle along a spline. radius: number or fn(u 0..1) -> r. Parallel-transport frames. */
export function loft(points, { radius = 0.1, radialSegments = 20, segments = 96, closed = false, caps = true, color: col } = {}) {
  const path = catmullRom(points, segments, closed), n = path.length;
  const rf = typeof radius === 'function' ? radius : () => radius;
  const T = path.map((p, i) => V.norm(V.sub(path[closed ? (i + 1) % n : Math.min(n - 1, i + 1)], path[closed ? (i - 1 + n) % n : Math.max(0, i - 1)])));
  let a = Math.abs(T[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const Nn = [V.norm(V.cross(T[0], V.cross(a, T[0])))];
  for (let i = 1; i < n; i++) {
    const ax = V.cross(T[i - 1], T[i]), l = V.len(ax);
    Nn.push(l > 1e-8 ? V.norm(rotateAround(Nn[i - 1], V.scale(ax, 1 / l), Math.asin(Math.min(1, l)))) : Nn[i - 1]);
  }
  const arc = [0]; for (let i = 1; i < n; i++) arc.push(arc[i - 1] + V.len(V.sub(path[i], path[i - 1])));
  const L = arc[n - 1] || 1, uOf = (i) => arc[i] / L;
  const b = new MeshBuilder(), R = radialSegments;
  for (let i = 0; i < n; i++) {
    const r = rf(uOf(i)), Bn = V.cross(T[i], Nn[i]);
    const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
    const drds = (rf(uOf(i1)) - rf(uOf(i0))) / Math.max(1e-6, arc[i1] - arc[i0]);
    for (let j = 0; j <= R; j++) {
      const ang = (j / R) * PI * 2, dir = V.add(V.scale(Nn[i], Math.cos(ang)), V.scale(Bn, Math.sin(ang)));
      b.vert(V.add(path[i], V.scale(dir, r)), V.norm(V.sub(dir, V.scale(T[i], drds))), [j / R, uOf(i)]);
    }
  }
  const rows = closed ? n : n - 1;
  for (let i = 0; i < rows; i++) for (let j = 0; j < R; j++) {
    const q = i * (R + 1) + j, q2 = ((i + 1) % n) * (R + 1) + j; b.quad(q, q + 1, q2 + 1, q2);
  }
  if (!closed && caps) for (const [i, sgn] of [[0, -1], [n - 1, 1]]) {
    const r = rf(uOf(i)); if (r < 1e-5) continue;
    const nrm = V.scale(T[i], sgn), c = b.vert(path[i], nrm, [0.5, 0.5]), Bn = V.cross(T[i], Nn[i]), first = b.count;
    for (let j = 0; j <= R; j++) { const ang = (j / R) * PI * 2; b.vert(V.add(path[i], V.scale(V.add(V.scale(Nn[i], Math.cos(ang)), V.scale(Bn, Math.sin(ang))), r)), nrm, [0.5 + 0.5 * Math.cos(ang), 0.5 + 0.5 * Math.sin(ang)]); }
    for (let j = 0; j < R; j++) b.tri(c, first + j, first + j + 1);
  }
  return b.fixWinding().build(col);
}
/** Constant-radius loft. */
export function tube(points, radius = 0.05, opts = {}) { return loft(points, { ...opts, radius }); }

/** Ear-clipping triangulation of a simple polygon [[x,y],...] (CCW). Returns index triples. */
export function triangulate(pts) {
  const idx = pts.map((_, i) => i), tris = [];
  const ar = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inside = (p, a, b, c) => ar(a, b, p) >= 0 && ar(b, c, p) >= 0 && ar(c, a, p) >= 0;
  let guard = 0;
  while (idx.length > 3 && guard++ < 100000) {
    let found = false;
    for (let i = 0; i < idx.length; i++) {
      const i0 = idx[(i + idx.length - 1) % idx.length], i1 = idx[i], i2 = idx[(i + 1) % idx.length];
      const A = pts[i0], B = pts[i1], C = pts[i2];
      if (ar(A, B, C) <= 1e-12) continue;
      let ok = true;
      for (const j of idx) { if (j === i0 || j === i1 || j === i2) continue; if (inside(pts[j], A, B, C)) { ok = false; break; } }
      if (ok) { tris.push(i0, i1, i2); idx.splice(i, 1); found = true; break; }
    }
    if (!found) { tris.push(idx[0], idx[1], idx[2]); idx.splice(1, 1); }
  }
  if (idx.length === 3) tris.push(...idx);
  return tris;
}
/** Extrude a 2D shape [[x,y],...] along Z (centred), with a rounded bevel. Sharp corners (> sharpAngle°) keep hard normals. */
export function extrude(shape, { depth = 0.3, bevel = 0.04, bevelSegments = 4, sharpAngle = 40, color: col } = {}) {
  let pts = shape.map((p) => [p[0], p[1]]);
  let area = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], c = pts[(i + 1) % pts.length]; area += a[0] * c[1] - c[0] * a[1]; }
  if (area < 0) pts.reverse();
  const n = pts.length, hd = depth / 2, bv = Math.min(bevel, hd * 0.99), bs = bv > 0 ? bevelSegments : 0;
  const en = pts.map((p, i) => { const q = pts[(i + 1) % n], d = [q[0] - p[0], q[1] - p[1]], l = Math.hypot(...d) || 1; return [d[1] / l, -d[0] / l]; });
  const miter = pts.map((_, i) => {
    const a = en[(i - 1 + n) % n], c = en[i], m = [a[0] + c[0], a[1] + c[1]], l = Math.hypot(...m) || 1, mm = [m[0] / l, m[1] / l];
    const k = Math.max(0.35, mm[0] * c[0] + mm[1] * c[1]); return [mm[0] / k, mm[1] / k];
  });
  // columns: one per vertex, or two at sharp corners
  const cols = [];
  for (let i = 0; i < n; i++) {
    const a = en[(i - 1 + n) % n], c = en[i], ang = Math.acos(Math.max(-1, Math.min(1, a[0] * c[0] + a[1] * c[1]))) * 180 / PI;
    if (ang > sharpAngle) { cols.push({ i, nrm: a }, { i, nrm: c }); }
    else { const m = [a[0] + c[0], a[1] + c[1]], l = Math.hypot(...m) || 1; cols.push({ i, nrm: [m[0] / l, m[1] / l] }); }
  }
  const layers = [];
  for (let k = bs; k >= 0; k--) { const a = bs ? (k / bs) * PI / 2 : 0; layers.push({ inset: bv * (1 - Math.cos(a)), z: hd - bv + bv * Math.sin(a), c: Math.cos(a), s: Math.sin(a) }); }
  for (let k = 0; k <= bs; k++) { const a = bs ? (k / bs) * PI / 2 : 0; layers.push({ inset: bv * (1 - Math.cos(a)), z: -(hd - bv + bv * Math.sin(a)), c: Math.cos(a), s: -Math.sin(a) }); }
  const b = new MeshBuilder(), nc = cols.length;
  layers.forEach((L, li) => {
    for (const cc of cols) {
      const p = pts[cc.i], m = miter[cc.i];
      b.vert([p[0] - m[0] * L.inset, p[1] - m[1] * L.inset, L.z], V.norm([cc.nrm[0] * L.c, cc.nrm[1] * L.c, L.s]), [cc.i / n, li / (layers.length - 1)]);
    }
  });
  for (let l = 0; l < layers.length - 1; l++) for (let j = 0; j < nc; j++) {
    const q = l * nc + j, q1 = l * nc + ((j + 1) % nc); b.quad(q, q1, q1 + nc, q + nc);
  }
  const inner = pts.map((p, i) => [p[0] - miter[i][0] * bv, p[1] - miter[i][1] * bv]);
  const tris = triangulate(inner);
  for (const [z, nz] of [[hd, 1], [-hd, -1]]) {
    const base = b.count;
    inner.forEach((p) => b.vert([p[0], p[1], z], [0, 0, nz], [0, 0]));
    for (let t = 0; t < tris.length; t += 3) b.tri(base + tris[t], base + tris[t + 1], base + tris[t + 2]);
  }
  return b.fixWinding().build(col);
}

/** Grid in XZ, centred. height(x,z) -> y. color: fn(p,n) or value. */
export function heightfield({ width = 4, depth = 4, nx = 64, nz = 64, height = () => 0, color: col } = {}) {
  const b = new MeshBuilder(), ex = width / nx, ez = depth / nz;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = -width / 2 + i * ex, z = -depth / 2 + j * ez, y = height(x, z);
    const dx = (height(x + ex, z) - height(x - ex, z)) / (2 * ex), dz = (height(x, z + ez) - height(x, z - ez)) / (2 * ez);
    b.vert([x, y, z], V.norm([-dx, 1, -dz]), [i / nx, j / nz]);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const q = j * (nx + 1) + i; b.quad(q, q + 1, q + nx + 2, q + nx + 1); }
  return b.fixWinding().build(col);
}
export function plane({ width = 10, depth = 10, color: col } = {}) { return heightfield({ width, depth, nx: 1, nz: 1, color: col }); }

/** Icosphere. displace(p unit) -> radial offset (in radius units) for rocks / snowballs. */
export function icosphere({ radius = 1, detail = 3, displace = null, flat = false, color: col } = {}) {
  const t = (1 + Math.sqrt(5)) / 2;
  let verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(V.norm);
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let d = 0; d < detail; d++) {
    const cache = new Map(), nf = [];
    const mid = (a, b) => { const k = a < b ? a + '_' + b : b + '_' + a; let v = cache.get(k); if (v === undefined) { v = verts.length; verts.push(V.norm(V.scale(V.add(verts[a], verts[b]), 0.5))); cache.set(k, v); } return v; };
    for (const [a, b, c] of faces) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    faces = nf;
  }
  const b = new MeshBuilder();
  const pos = verts.map((v) => V.scale(v, radius * (1 + (displace ? displace(v) : 0))));
  if (flat) {
    for (const [i0, i1, i2] of faces) { const nn = V.norm(V.cross(V.sub(pos[i1], pos[i0]), V.sub(pos[i2], pos[i0]))); const q = b.count; b.vert(pos[i0], nn); b.vert(pos[i1], nn); b.vert(pos[i2], nn); b.tri(q, q + 1, q + 2); }
    return b.fixWinding().build(col);
  }
  verts.forEach((v, i) => b.vert(pos[i], v, [0.5 + Math.atan2(v[2], v[0]) / (2 * PI), 0.5 - Math.asin(v[1]) / PI]));
  for (const f of faces) b.tri(...f);
  const m = b.build();
  if (displace) computeNormals(m);
  const mb = new MeshBuilder(); mb.p = [...m.positions]; mb.n = [...m.normals]; mb.u = [...m.uvs]; mb.c = [...m.colors]; mb.i = [...m.indices];
  return mb.fixWinding().build(col);
}

// ───────────────────────────── WGSL ─────────────────────────────
const WGSL_FRAME_STRUCT = /* wgsl */`
const PI: f32 = 3.14159265;
struct GlowLight {
  pr: vec4f,   // position (line: end A), falloff radius
  en: vec4f,   // line end B, kind (0 point, 1 line)
  col: vec4f,  // rgb = linear colour * intensity, w = source size (world)
  hz: vec4f,   // haze strength, haze reach, 0, 0
};
struct Frame {
  viewProj: mat4x4f, view: mat4x4f, proj: mat4x4f, invViewProj: mat4x4f, lightViewProj: mat4x4f,
  camPos: vec4f,      // xyz eye, w time (s)
  sunDir: vec4f,      // xyz unit vector toward the sun
  sunColor: vec4f,    // rgb = colour*intensity, w = intensity
  skyTop: vec4f, skyHorizon: vec4f, ground: vec4f,   // linear rgb
  ambient: vec4f,     // rgb additive ambient, w env intensity
  softbox: vec4f,     // xyz direction of studio softbox, w intensity
  fog: vec4f,         // rgb fog colour, w density
  viewport: vec4f,    // w,h (px), 1/w, 1/h  of this viewport
  scratch: vec4f,     // w,h, 1/w, 1/h of the render target (uv = fragCoord * scratch.zw)
  shadow: vec4f,      // normal offset (world), 1/mapSize, softness (texels), enabled
  misc: vec4f,        // near, far, depth bias, transmissive-shadow strength
  lightInfo: vec4f,   // local light count, any haze (0/1), 0, 0
  lights: array<GlowLight, 8>,
  // Civilight app: screen-space backdrop. x = on, y = viewport top (canvas px), z = canvas height (px)
  screenSky: vec4f, ssTop: vec4f, ssHorizon: vec4f, ssGround: vec4f,
};
@group(0) @binding(0) var<uniform> F: Frame;
`;
const WGSL_OBJ_STRUCT = /* wgsl */`
struct Obj {
  model: mat4x4f, normalMat: mat4x4f,
  base: vec4f,      // rgb, opacity
  pbr: vec4f,       // roughness, metal, clearcoat, clearcoat roughness
  emissive: vec4f,  // rgb*strength, w scatter
  trans: vec4f,     // transmission, ior, thickness, refraction
  absorb: vec4f,    // attenuation colour rgb, attenuation distance
  band0: vec4f, band1: vec4f, band2: vec4f, band3: vec4f,   // rgb, start (0..1 along object Y)
  bandP: vec4f,     // count, softness, yMin, yMax
  extra: vec4f,     // vertexColor mix, dispersion, receiveShadow, specular
};
@group(1) @binding(0) var<uniform> O: Obj;
`;
const WGSL_FRAME_TEX = /* wgsl */`
@group(0) @binding(1) var shadowMap: texture_depth_2d;
@group(0) @binding(2) var shadowMapT: texture_depth_2d;
@group(0) @binding(3) var shadowSmp: sampler_comparison;
@group(0) @binding(4) var linSmp: sampler;
`;
const WGSL_LIGHTING = /* wgsl */`
fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
fn ign(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }
fn sunTint() -> vec3f { return F.sunColor.rgb / max(F.sunColor.w, 1e-3); }

// Studio environment: sky gradient + horizon band + rectangular softbox + low rim box.
fn envColor(d: vec3f, rough: f32, box: f32) -> vec3f {
  let y = d.y;
  var c = mix(F.skyHorizon.rgb, F.skyTop.rgb, pow(sat(y), 0.55));
  let g = mix(F.skyHorizon.rgb, F.ground.rgb, smoothstep(0.0, 0.3 + rough * 0.5, -y));
  if (y < 0.0) { c = g; }
  c += F.skyHorizon.rgb * 0.3 * exp(-abs(y) * mix(30.0, 3.0, rough));
  if (box > 0.0 && F.softbox.w > 0.0) {
    let bd = normalize(F.softbox.xyz);
    let rt = normalize(cross(vec3f(0.0001, 1.0, 0.0), bd));
    let upv = cross(bd, rt);
    let w = dot(d, bd);
    let soft = 0.03 + rough * 0.9;
    var m = 0.0;
    if (w > 0.05) {
      let uv = vec2f(dot(d, rt), dot(d, upv)) / w;
      let q = abs(uv) - vec2f(0.6, 0.34);
      let sd = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0);
      m = 1.0 - smoothstep(-soft, soft, sd);
    }
    let lobe = pow(sat(w), mix(24.0, 2.0, rough)) * 0.6;
    let inten = F.softbox.w * mix(1.0, 0.22, rough);
    c += inten * box * mix(m, lobe, sat(rough * 1.4));
    let sw = 0.07 + rough * 0.45;
    let strip = exp(-pow((y - 0.1) / sw, 2.0)) * 0.42 + pow(sat(y), 2.0) * 0.12;
    c += vec3f(F.softbox.w * strip * box * mix(1.0, 0.45, rough));
    let rd = normalize(vec3f(-bd.x, 0.25, -bd.z));
    c += F.softbox.w * 0.2 * box * pow(sat(dot(d, rd)), mix(30.0, 2.0, rough)) * mix(1.0, 0.3, rough);
  }
  return c;
}
// Smooth seamless backdrop used for the background draw.
fn backdrop(d: vec3f) -> vec3f {
  let y = d.y;
  let lo = mix(F.ground.rgb, F.skyHorizon.rgb, smoothstep(-0.7, 0.02, y));
  var c = mix(lo, F.skyTop.rgb, smoothstep(0.0, 0.9, y));
  if (F.fog.w > 0.0) { c = mix(c, F.fog.rgb, exp(-abs(y) * 7.0)); }
  return c;
}
fn irradiance(n: vec3f) -> vec3f {
  let sky = mix(F.skyHorizon.rgb, F.skyTop.rgb, sat(n.y));
  let gnd = mix(F.skyHorizon.rgb, F.ground.rgb, sat(-n.y));
  var c = mix(gnd, sky, smoothstep(-0.35, 0.35, n.y));
  c += vec3f(F.softbox.w * 0.12) * sat(dot(n, normalize(F.softbox.xyz)) * 0.5 + 0.5);
  return c * F.ambient.w + F.ambient.rgb;
}
fn D_GGX(nh: f32, a: f32) -> f32 { let a2 = a * a; let d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (PI * d * d); }
fn V_Smith(nv: f32, nl: f32, a: f32) -> f32 {
  let a2 = a * a;
  let gv = nl * sqrt(nv * nv * (1.0 - a2) + a2);
  let gl = nv * sqrt(nl * nl * (1.0 - a2) + a2);
  return 0.5 / max(gv + gl, 1e-5);
}
fn F_Schlick3(f0: vec3f, c: f32) -> vec3f { return f0 + (vec3f(1.0) - f0) * pow(1.0 - c, 5.0); }
fn envBRDF(f0: vec3f, rough: f32, nv: f32) -> vec3f {
  let c0 = vec4f(-1.0, -0.0275, -0.572, 0.022);
  let c1 = vec4f(1.0, 0.0425, 1.04, -0.04);
  let r = rough * c0 + c1;
  let a004 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  let ab = vec2f(-1.04, 1.04) * a004 + r.zw;
  return f0 * ab.x + ab.y;
}
fn pcf(tex: texture_depth_2d, uv: vec2f, z: f32, rad: f32, rot: f32) -> f32 {
  var taps = array<vec2f, 12>(
    vec2f(-0.326, -0.406), vec2f(-0.840, -0.074), vec2f(-0.696, 0.457), vec2f(-0.203, 0.621),
    vec2f(0.962, -0.195), vec2f(0.473, -0.480), vec2f(0.519, 0.767), vec2f(0.185, -0.893),
    vec2f(0.507, 0.064), vec2f(0.896, 0.412), vec2f(-0.322, -0.933), vec2f(-0.792, -0.598));
  let cs = vec2f(cos(rot), sin(rot));
  var s = 0.0;
  for (var i = 0; i < 12; i++) {
    let o = taps[i];
    let r = vec2f(o.x * cs.x - o.y * cs.y, o.x * cs.y + o.y * cs.x);
    s += textureSampleCompareLevel(tex, shadowSmp, uv + r * rad, z);
  }
  return s / 12.0;
}
fn shadowAt(wp: vec3f, n: vec3f, fc: vec2f) -> f32 {
  if (F.shadow.w < 0.5) { return 1.0; }
  let lp = F.lightViewProj * vec4f(wp + n * F.shadow.x, 1.0);
  let ndc = lp.xyz / lp.w;
  let uv = ndc.xy * vec2f(0.5, -0.5) + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 || ndc.z > 1.0) { return 1.0; }
  let rad = F.shadow.z * F.shadow.y;
  let rot = ign(fc) * 6.2831853;
  let z = ndc.z - F.misc.z;
  let a = pcf(shadowMap, uv, z, rad, rot);
  let b = pcf(shadowMapT, uv, z, rad * 1.6, rot);
  return a * mix(1.0, b, F.misc.w);
}
fn fogMix(c: vec3f, wp: vec3f) -> vec3f {
  if (F.fog.w <= 0.0) { return c; }
  let d = length(wp - F.camPos.xyz) * F.fog.w;
  return mix(c, F.fog.rgb, 1.0 - exp(-d * d));
}
struct Surf { base: vec3f, rough: f32, metal: f32, cc: f32, ccr: f32, spec: f32 };
fn llWindow(d: f32, r: f32) -> f32 { let x = d / max(r, 1e-3); let w = sat(1.0 - x * x * x * x); return w * w; }
// Scene point / line lights (shadow-less): GGX specular with a representative point and
// widened lobe for the source size, Lambert diffuse (analytic line-segment irradiance for lines).
fn localLights(P: vec3f, N: vec3f, V: vec3f, s: Surf) -> vec3f {
  let n = i32(F.lightInfo.x);
  if (n <= 0) { return vec3f(0.0); }
  let nv = max(dot(N, V), 1e-3);
  let a = max(s.rough * s.rough, 0.002);
  let f0 = mix(vec3f(0.04 * s.spec), s.base, s.metal);
  let diffC = s.base * (1.0 - s.metal);
  let R = reflect(-V, N);
  var acc = vec3f(0.0);
  for (var i = 0; i < 8; i++) {
    if (i >= n) { break; }
    let Lt = F.lights[i];
    let size = max(Lt.col.w, 0.004);
    var dist = 0.0; var E = 0.0; var Es = 0.0; var Ls = vec3f(0.0); var norm = 1.0;
    if (Lt.en.w > 0.5) {
      let L0 = Lt.pr.xyz - P; let L1 = Lt.en.xyz - P; let Lv = L1 - L0;
      let lv2 = max(dot(Lv, Lv), 1e-6);
      dist = length(L0 + Lv * sat(-dot(L0, Lv) / lv2));
      let l0 = max(length(L0), size); let l1 = max(length(L1), size);
      let geo = 2.0 / max(l0 * l1 + dot(L0, L1), 2.0 * size * size);
      E = sat(dot(N, L0) / (2.0 * l0) + dot(N, L1) / (2.0 * l1)) * geo;
      let RLv = dot(R, Lv);
      let ts = sat((dot(R, L0) * RLv - dot(L0, Lv)) / max(lv2 - RLv * RLv, 1e-6));
      Ls = L0 + Lv * ts;
      Es = geo;
      let ls = max(length(Ls), 1e-3);
      let a2 = sat(a + size / (2.0 * ls));
      norm = a / a2;
    } else {
      let L = Lt.pr.xyz - P; dist = max(length(L), 1e-4);
      let d2 = max(dist * dist, size * size);
      E = sat(dot(N, L / dist)) / d2;
      let cr = dot(L, R) * R - L;
      Ls = L + cr * sat(size / max(length(cr), 1e-4));
      Es = 1.0 / d2;
      let a2 = sat(a + size / (2.0 * dist));
      norm = (a / a2) * (a / a2);
    }
    let win = llWindow(dist, Lt.pr.w);
    if (win <= 0.0) { continue; }
    let Ln = normalize(Ls);
    let H = normalize(Ln + V);
    let nl = sat(dot(N, Ln)); let nh = sat(dot(N, H)); let vh = sat(dot(V, H));
    let Fh = F_Schlick3(f0, vh);
    let spec = D_GGX(nh, a) * norm * V_Smith(nv, nl, a) * Fh * nl * Es;
    acc += (diffC * (vec3f(1.0) - Fh) / PI * E + spec) * Lt.col.rgb * win;
  }
  return acc;
}
fn shadeLit(P: vec3f, N: vec3f, V: vec3f, s: Surf, sh: f32) -> vec3f {
  let L = normalize(F.sunDir.xyz);
  let H = normalize(L + V);
  let nl = sat(dot(N, L)); let nv = max(dot(N, V), 1e-3); let nh = sat(dot(N, H)); let vh = sat(dot(V, H));
  let a = max(s.rough * s.rough, 0.002);
  let f0 = mix(vec3f(0.04 * s.spec), s.base, s.metal);
  let Fh = F_Schlick3(f0, vh);
  let diffC = s.base * (1.0 - s.metal);
  var col = (diffC * (vec3f(1.0) - Fh) / PI + D_GGX(nh, a) * V_Smith(nv, nl, a) * Fh) * F.sunColor.rgb * nl * sh;
  let R = reflect(-V, N);
  let occ = mix(0.5, 1.0, sh);
  col += diffC * irradiance(N) * mix(0.72, 1.0, sh);
  col += envColor(R, s.rough, 1.0) * F.ambient.w * envBRDF(f0, s.rough, nv) * occ;
  col += localLights(P, N, V, s);
  if (s.cc > 0.0) {
    let fc = (0.04 + 0.96 * pow(1.0 - nv, 5.0)) * s.cc;
    let ac = max(s.ccr * s.ccr, 0.002);
    let specC = D_GGX(nh, ac) * V_Smith(nv, nl, ac) * 0.04 * s.cc * F.sunColor.rgb * nl * sh;
    col = col * (1.0 - fc) + fc * envColor(R, s.ccr, 1.0) * F.ambient.w * occ + specC;
  }
  return col;
}
`;
const WGSL_OBJ_FUNCS = /* wgsl */`
struct VSIn { @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f };
struct VSOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f, @location(1) wn: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f, @location(4) op: vec3f,
};
@vertex fn vs_main(i: VSIn) -> VSOut {
  var o: VSOut;
  let w = O.model * vec4f(i.pos, 1.0);
  o.wp = w.xyz;
  o.wn = (O.normalMat * vec4f(i.nrm, 0.0)).xyz;
  o.pos = F.viewProj * w;
  o.uv = i.uv; o.col = i.col; o.op = i.pos;
  return o;
}
fn bandColor(oy: f32) -> vec3f {
  let t = sat((oy - O.bandP.z) / max(O.bandP.w - O.bandP.z, 1e-4));
  let s = max(O.bandP.y, 1e-3);
  let n = i32(O.bandP.x + 0.5);
  var c = O.band0.rgb;
  if (n > 1) { c = mix(c, O.band1.rgb, smoothstep(O.band1.w - s, O.band1.w + s, t)); }
  if (n > 2) { c = mix(c, O.band2.rgb, smoothstep(O.band2.w - s, O.band2.w + s, t)); }
  if (n > 3) { c = mix(c, O.band3.rgb, smoothstep(O.band3.w - s, O.band3.w + s, t)); }
  return c;
}
fn baseAt(v: VSOut) -> vec3f {
  var c = O.base.rgb;
  if (O.bandP.x > 0.5) { c = bandColor(v.op.y); }
  return c * mix(vec3f(1.0), v.col, O.extra.x);
}
fn surfOf(v: VSOut) -> Surf {
  var s: Surf;
  s.base = baseAt(v); s.rough = O.pbr.x; s.metal = O.pbr.y; s.cc = O.pbr.z; s.ccr = O.pbr.w; s.spec = O.extra.w;
  return s;
}
`;
const WGSL_TRANS_BIND = /* wgsl */`
@group(2) @binding(0) var opaqueTex: texture_2d<f32>;
@group(2) @binding(1) var sceneDepth: texture_depth_multisampled_2d;
fn linDepth(d: f32) -> f32 { let n = F.misc.x; let f = F.misc.y; return n * f / (f - d * (f - n)); }
// uv in viewport space 0..1 -> opaque HDR colour (clamped inside the viewport)
fn sampleOpaque(uv: vec2f) -> vec3f {
  let u = clamp(uv, vec2f(0.001), vec2f(0.999)) * F.viewport.xy * F.scratch.zw;
  return textureSampleLevel(opaqueTex, linSmp, u, 0.0).rgb;
}
fn opaqueDepthAt(fc: vec2f) -> f32 { return textureLoad(sceneDepth, vec2i(fc), 0); }
`;
const WGSL_OPAQUE = /* wgsl */`
@fragment fn fs_opaque(v: VSOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  var N = normalize(v.wn); if (!ff) { N = -N; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  var sh = 1.0;
  if (O.extra.z > 0.5) { sh = shadowAt(v.wp, N, v.pos.xy); }
  var c = shadeLit(v.wp, N, Vd, surfOf(v), sh) + O.emissive.rgb;
  return vec4f(fogMix(c, v.wp), 1.0);
}
// Interior wall of a transmissive volume, drawn in the opaque pass so the front surface refracts it.
@fragment fn fs_back(v: VSOut) -> @location(0) vec4f {
  let No = normalize(v.wn);
  let Vd = normalize(F.camPos.xyz - v.wp);
  let base = baseAt(v);
  var sh = 1.0;
  if (O.extra.z > 0.5) { sh = shadowAt(v.wp, No, v.pos.xy); }
  let L = normalize(F.sunDir.xyz);
  let outside = backdrop(-Vd) * 0.55 + irradiance(No) * 0.5;
  let sun = F.sunColor.rgb * sat(dot(No, L) * 0.5 + 0.5) * 0.22 * mix(0.3, 1.0, sh);
  var c = base * (outside + sun) * max(O.emissive.w, 0.15) + O.emissive.rgb;
  return vec4f(fogMix(c, v.wp), 1.0);
}
struct SkyOut { @builtin(position) pos: vec4f, @location(0) ndc: vec2f };
@vertex fn vs_sky(@builtin(vertex_index) i: u32) -> SkyOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: SkyOut; o.pos = vec4f(p[i], 1.0, 1.0); o.ndc = p[i]; return o;
}
@fragment fn fs_sky(v: SkyOut) -> @location(0) vec4f {
  if (F.screenSky.x > 0.5) {
    // one vertical gradient over the whole canvas (top 0 → horizon 0.45..0.58 → ground 1), so cards sit on one sky
    let gy = clamp((v.pos.y + F.screenSky.y) / max(F.screenSky.z, 1.0), 0.0, 1.0);
    let hi = mix(F.ssTop.rgb, F.ssHorizon.rgb, smoothstep(0.0, 0.45, gy));
    return vec4f(mix(hi, F.ssGround.rgb, smoothstep(0.58, 1.0, gy)), 1.0);
  }
  let w = F.invViewProj * vec4f(v.ndc, 1.0, 1.0);
  let d = normalize(w.xyz / w.w - F.camPos.xyz);
  return vec4f(backdrop(d), 1.0);
}
`;
const WGSL_TRANS = /* wgsl */`
@fragment fn fs_trans(v: VSOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  var N = normalize(v.wn); if (!ff) { N = -N; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = max(dot(N, Vd), 1e-3);
  let s = surfOf(v);
  let fc = v.pos.xy;
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  // thickness from the opaque depth behind, bounded by the material thickness and view angle
  let behind = linDepth(opaqueDepthAt(fc)) - linDepth(v.pos.z);
  let maxT = max(O.trans.z, 1e-3);
  let thick = clamp(behind, 0.0, maxT);
  // screen-space refraction
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let k = O.trans.w * 0.06 * sat(thick / maxT + 0.25) * (1.0 - 1.0 / O.trans.y) * 2.2;
  let off = vec2f(-Nv.x / aspect, Nv.y) * k;
  let disp = O.extra.y;
  let br = s.rough * s.rough * 0.05;
  let j = ign(fc) * 6.2831853;
  var tr = vec3f(0.0);
  for (var i = 0; i < 7; i++) {
    let a = f32(i) * 2.3999632 + j;
    let rr = sqrt((f32(i) + 0.5) / 7.0) * br;
    let o = off + vec2f(cos(a) / aspect, sin(a)) * rr;
    tr.r += sampleOpaque(uv + o * (1.0 + disp)).r;
    tr.g += sampleOpaque(uv + o).g;
    tr.b += sampleOpaque(uv + o * (1.0 - disp)).b;
  }
  tr /= 7.0;
  // Beer-Lambert absorption (attenuation colour reached after attenuation distance)
  let sigma = -log(max(O.absorb.rgb * s.base, vec3f(0.002))) / max(O.absorb.w, 1e-3);
  let T = exp(-sigma * thick);
  var sh = 1.0;
  if (O.extra.z > 0.5) { sh = shadowAt(v.wp, N, fc); }
  let L = normalize(F.sunDir.xyz);
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L)); let nh = sat(dot(N, H)); let vh = sat(dot(Vd, H));
  let a = max(s.rough * s.rough, 0.002);
  let f0 = pow((O.trans.y - 1.0) / (O.trans.y + 1.0), 2.0);
  let Fr = f0 + (1.0 - f0) * pow(1.0 - nv, 5.0);
  let Fs = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
  let R = reflect(-Vd, N);
  let refl = envColor(R, s.rough, 1.0) * F.ambient.w;
  let specSun = D_GGX(nh, a) * V_Smith(nv, nl, a) * Fs * F.sunColor.rgb * nl * sh;
  // soft inner scatter: body colour glows where light is absorbed
  let glow = s.base * (irradiance(N) * 0.6 + F.sunColor.rgb * sat(dot(N, L) * 0.5 + 0.5) * mix(0.35, 1.0, sh) * 0.22) * (1.0 - dot(T, vec3f(0.3333))) * O.emissive.w;
  let through = (tr * T + glow) * (1.0 - Fr) + refl * Fr + specSun;
  var sd = s; sd.metal = 0.0;
  let solid = shadeLit(v.wp, N, Vd, sd, sh);
  var c = mix(solid, through, O.trans.x);
  if (s.cc > 0.0 && O.trans.x > 0.0) {
    let fc2 = (0.04 + 0.96 * pow(1.0 - nv, 5.0)) * s.cc * O.trans.x;
    let ac = max(s.ccr * s.ccr, 0.002);
    c = c * (1.0 - fc2) + fc2 * envColor(R, s.ccr, 1.0) * F.ambient.w + D_GGX(nh, ac) * V_Smith(nv, nl, ac) * 0.04 * s.cc * F.sunColor.rgb * nl * sh;
  }
  if (F.lightInfo.x > 0.5 && O.trans.x > 0.0) {
    var sg = s; sg.base = vec3f(0.0); sg.metal = 0.0;
    c += localLights(v.wp, N, Vd, sg) * O.trans.x;
  }
  c += O.emissive.rgb;
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;
const WGSL_SHADOW = /* wgsl */`
@vertex fn vs_shadow(@location(0) pos: vec3f) -> @builtin(position) vec4f {
  return F.lightViewProj * (O.model * vec4f(pos, 1.0));
}
`;
const WGSL_POST = /* wgsl */`
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs_full(@builtin(vertex_index) i: u32) -> VO {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VO; o.pos = vec4f(p[i], 0.0, 1.0); o.uv = p[i] * vec2f(0.5, -0.5) + 0.5; return o;
}
fn ign(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }
`;
const MAX_VP = 32;
// Bloom v2: canvas-wide mip chain (13-tap down with Karis prefilter, 9-tap tent up, additive),
// every tap clamped to the rect of the viewport that owns the pixel, so cards never bleed into each other.
const WGSL_BLOOM = WGSL_POST + /* wgsl */`
struct BPass { a: vec4f };   // src texel xy, first (prefilter) flag, upsample radius
struct BRects { size: vec4f, rects: array<vec4f, ${MAX_VP}>, prm: array<vec4f, ${MAX_VP}> };  // size: W,H,count ; prm: threshold, knee
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var<uniform> P: BPass;
@group(0) @binding(3) var<uniform> B: BRects;
fn rectAt(p: vec2f) -> i32 {
  let n = i32(B.size.z);
  for (var i = 0; i < n; i++) {
    let r = B.rects[i];
    if (p.x >= r.x && p.y >= r.y && p.x < r.x + r.z && p.y < r.y + r.w) { return i; }
  }
  return -1;
}
fn tapC(uv: vec2f, lo: vec2f, hi: vec2f) -> vec3f { return min(textureSampleLevel(src, smp, clamp(uv, lo, hi), 0.0).rgb, vec3f(256.0)); }
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn prefilter(c: vec3f, th: f32, kneeIn: f32) -> vec3f {
  let br = max(c.r, max(c.g, c.b));
  let knee = max(kneeIn, 1e-4);
  let soft = clamp(br - th + knee, 0.0, 2.0 * knee);
  let w = max(soft * soft / (4.0 * knee), br - th) / max(br, 1e-4);
  return c * w;
}
@fragment fn fs_down(v: VO) -> @location(0) vec4f {
  let i = rectAt(v.uv * B.size.xy);
  if (i < 0) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let r = B.rects[i]; let t = P.a.xy;
  let lo = r.xy / B.size.xy + t * 0.5;
  let hi = max((r.xy + r.zw) / B.size.xy - t * 0.5, lo);
  let u = v.uv;
  let a = tapC(u + t * vec2f(-2.0, -2.0), lo, hi); let b = tapC(u + t * vec2f(0.0, -2.0), lo, hi); let c = tapC(u + t * vec2f(2.0, -2.0), lo, hi);
  let d = tapC(u + t * vec2f(-1.0, -1.0), lo, hi); let e = tapC(u + t * vec2f(1.0, -1.0), lo, hi);
  let f = tapC(u + t * vec2f(-2.0, 0.0), lo, hi); let g = tapC(u, lo, hi); let h = tapC(u + t * vec2f(2.0, 0.0), lo, hi);
  let j = tapC(u + t * vec2f(-1.0, 1.0), lo, hi); let k = tapC(u + t * vec2f(1.0, 1.0), lo, hi);
  let l = tapC(u + t * vec2f(-2.0, 2.0), lo, hi); let m = tapC(u + t * vec2f(0.0, 2.0), lo, hi); let n = tapC(u + t * vec2f(2.0, 2.0), lo, hi);
  var gs = array<vec3f, 5>((d + e + j + k) * 0.25, (a + b + f + g) * 0.25, (b + c + g + h) * 0.25, (f + g + l + m) * 0.25, (g + h + m + n) * 0.25);
  var ws = array<f32, 5>(0.5, 0.125, 0.125, 0.125, 0.125);
  var o = vec3f(0.0);
  if (P.a.z > 0.5) {
    let pr = B.prm[i];
    var wsum = 0.0;
    for (var q = 0; q < 5; q++) {
      let pc = prefilter(gs[q], pr.x, pr.y);
      let kw = ws[q] / (1.0 + luma(pc));
      o += pc * kw; wsum += kw;
    }
    o /= max(wsum, 1e-5);
  } else {
    for (var q = 0; q < 5; q++) { o += gs[q] * ws[q]; }
  }
  return vec4f(o, 1.0);
}
@fragment fn fs_up(v: VO) -> @location(0) vec4f {
  let i = rectAt(v.uv * B.size.xy);
  if (i < 0) { return vec4f(0.0); }
  let r = B.rects[i]; let t = P.a.xy * P.a.w;
  let lo = r.xy / B.size.xy + P.a.xy * 0.5;
  let hi = max((r.xy + r.zw) / B.size.xy - P.a.xy * 0.5, lo);
  let u = v.uv;
  var o = tapC(u, lo, hi) * 4.0;
  o += (tapC(u + vec2f(t.x, 0.0), lo, hi) + tapC(u - vec2f(t.x, 0.0), lo, hi) + tapC(u + vec2f(0.0, t.y), lo, hi) + tapC(u - vec2f(0.0, t.y), lo, hi)) * 2.0;
  o += tapC(u + t, lo, hi) + tapC(u - t, lo, hi) + tapC(u + vec2f(t.x, -t.y), lo, hi) + tapC(u + vec2f(-t.x, t.y), lo, hi);
  return vec4f(o / 16.0, 0.0);
}
`;
// Screen-space light haze: closed-form in-scattering of each hazy point / line light along the
// view ray up to the opaque depth (so geometry in front cuts it). Additive, drawn in the transparent pass.
const WGSL_HAZE = /* wgsl */`
@vertex fn vs_haze(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(p[i], 0.0, 1.0);
}
fn hazeOne(eye: vec3f, dir: vec3f, t1: f32, lp: vec3f, size: f32, reach: f32) -> f32 {
  let tc = dot(lp - eye, dir);
  let h = max(length(eye + dir * tc - lp), size);
  let fade = sat(1.0 - h / max(reach, 1e-3));
  let f2 = fade * fade;
  return (atan((t1 - tc) / h) - atan(-tc / h)) / h * f2 * f2;
}
@fragment fn fs_haze(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let n = i32(F.lightInfo.x);
  let uv = fc.xy * F.viewport.zw;
  let ndc = vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  let dz = min(textureLoad(sceneDepth, vec2i(fc.xy), 0), 0.999999);
  let w = F.invViewProj * vec4f(ndc, dz, 1.0);
  let eye = F.camPos.xyz;
  let ray = w.xyz / w.w - eye;
  let t1 = length(ray);
  let dir = ray / max(t1, 1e-5);
  var acc = vec3f(0.0);
  for (var i = 0; i < 8; i++) {
    if (i >= n) { break; }
    let Lt = F.lights[i];
    if (Lt.hz.x <= 0.0) { continue; }
    let size = max(Lt.col.w, 0.01);
    var g = 0.0;
    if (Lt.en.w > 0.5) {
      for (var k = 0; k < 6; k++) { g += hazeOne(eye, dir, t1, mix(Lt.pr.xyz, Lt.en.xyz, (f32(k) + 0.5) / 6.0), size, Lt.hz.y); }
      g /= 6.0;
    } else { g = hazeOne(eye, dir, t1, Lt.pr.xyz, size, Lt.hz.y); }
    acc += Lt.col.rgb * Lt.hz.x * 0.006 * g;
  }
  return vec4f(acc, 0.0);
}
`;
const WGSL_COMPOSITE = WGSL_POST + /* wgsl */`
struct Comp { size: vec4f, bg: vec4f, info: vec4f, rects: array<vec4f, ${MAX_VP}>, prm: array<vec4f, ${MAX_VP}>, ts: array<vec4f, ${MAX_VP}>, ts2: array<vec4f, ${MAX_VP}>, cg: array<vec4f, ${MAX_VP}> };
@group(0) @binding(0) var hdr: texture_2d<f32>;
@group(0) @binding(1) var blm: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var<uniform> C: Comp;
@group(0) @binding(4) var tsT: texture_2d<f32>;   // tilt-shift blur pyramid (level 0 = half res)
// tilt-shift: ts = (focus y 0..1 in the viewport, band half width (viewport heights), angle rad, max blur lod)
//             ts2 = (edge softness, upper-side scale, lower-side scale, focus x 0..1)
fn tsSample(uv: vec2f, lod: f32, r: vec4f) -> vec3f {
  let lo = r.xy / C.size.xy; let hi = (r.xy + r.zw) / C.size.xy;
  let tx = exp2(lod + 1.0) / C.size.xy;
  let o = tx * 0.75;
  var c = vec3f(0.0);
  c += textureSampleLevel(tsT, smp, clamp(uv + vec2f(o.x, o.y * 0.35), lo + tx, hi - tx), lod).rgb;
  c += textureSampleLevel(tsT, smp, clamp(uv + vec2f(-o.x * 0.35, o.y), lo + tx, hi - tx), lod).rgb;
  c += textureSampleLevel(tsT, smp, clamp(uv + vec2f(-o.x, -o.y * 0.35), lo + tx, hi - tx), lod).rgb;
  c += textureSampleLevel(tsT, smp, clamp(uv + vec2f(o.x * 0.35, -o.y), lo + tx, hi - tx), lod).rgb;
  return c * 0.25;
}
fn neutral(cin: vec3f) -> vec3f {   // Khronos PBR Neutral
  let sc = 0.76; let des = 0.15;
  let x = min(cin.r, min(cin.g, cin.b));
  let off = select(0.04, x - 6.25 * x * x, x < 0.08);
  var c = cin - off;
  let peak = max(c.r, max(c.g, c.b));
  if (peak < sc) { return c; }
  let d = 1.0 - sc;
  let np = 1.0 - d * d / (peak + d - sc);
  c *= np / peak;
  let g = 1.0 - 1.0 / (des * (peak - np) + 1.0);
  return mix(c, vec3f(np), g);
}
fn aces(x: vec3f) -> vec3f { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)); }
fn toSrgb(c: vec3f) -> vec3f {
  let lo = c * 12.92; let hi = 1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055;
  return select(hi, lo, c <= vec3f(0.0031308));
}
@fragment fn fs_comp(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let p = fc.xy;
  var cov = 0.0;
  var prm = vec4f(0.0, 1.0, 1.0, 0.0);
  var vi = -1;
  let n = i32(C.info.x);
  for (var i = 0; i < n; i++) {
    let r = C.rects[i]; let rad = C.prm[i].x; let hs = r.zw * 0.5;
    let q = abs(p - (r.xy + hs)) - (hs - vec2f(rad));
    let d = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - rad;
    let c = clamp(0.5 - d, 0.0, 1.0);
    if (c > cov) { cov = c; prm = C.prm[i]; vi = i; }
  }
  let bg = C.bg.rgb;
  if (cov <= 0.0) { return vec4f(bg, 1.0); }
  var h = textureLoad(hdr, vec2i(clamp(p, vec2f(0.0), C.size.xy - 1.0)), 0).rgb;
  var ts = vec4f(0.0); var ts2 = vec4f(0.0); var cg = vec4f(1.0, 1.0, 0.0, 0.0);
  var r = vec4f(0.0, 0.0, C.size.xy);
  if (vi >= 0) { ts = C.ts[vi]; ts2 = C.ts2[vi]; cg = C.cg[vi]; r = C.rects[vi]; }
  let lp = (p - r.xy) / max(r.zw, vec2f(1.0));
  if (ts.w > 0.0 && C.info.y > 0.5) {
    let q = vec2f((lp.x - ts2.w) * r.z / max(r.w, 1.0), lp.y - ts.x);
    let dl = -sin(ts.z) * q.x + cos(ts.z) * q.y;
    let side = select(ts2.z, ts2.y, dl < 0.0);
    let a = smoothstep(ts.y, ts.y + max(ts2.x, 1e-3), abs(dl)) * side;
    let lod = clamp(a, 0.0, 1.0) * ts.w;
    if (lod > 0.02) {
      let b = tsSample(p / C.size.xy, max(lod - 1.0, 0.0), r);
      h = mix(h, b, clamp(lod, 0.0, 1.0));
    }
  }
  h *= prm.y;
  h += textureSampleLevel(blm, smp, p / C.size.xy, 0.0).rgb * C.size.z * prm.z;
  var m: vec3f;
  if (C.size.w > 0.5) { m = aces(h); } else { m = neutral(h); }
  m = clamp(m, vec3f(0.0), vec3f(1.0));
  // grade (miniature look): cg = (saturation, contrast, vignette, warmth)
  let l = dot(m, vec3f(0.2126, 0.7152, 0.0722));
  m = max(mix(vec3f(l), m, cg.x), vec3f(0.0));
  m = clamp((m - 0.18) * cg.y + 0.18, vec3f(0.0), vec3f(1.0));
  m *= vec3f(1.0 + cg.w * 0.06, 1.0, 1.0 - cg.w * 0.06);
  let vd = length((lp - 0.5) * vec2f(1.0, r.w / max(r.z, 1.0)) * 1.25);
  m *= 1.0 - cg.z * smoothstep(0.35, 0.95, vd);
  var s = toSrgb(clamp(m, vec3f(0.0), vec3f(1.0))) + (ign(p) - 0.5) / 255.0;
  return vec4f(mix(bg, s, cov), 1.0);
}
`;

/** Vertex buffer layout of engine meshes (stride 44: pos f32x3, normal f32x3, uv f32x2, colour f32x3). */
export const VERTEX_LAYOUT = { arrayStride: 44, attributes: [
  { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
  { shaderLocation: 2, offset: 24, format: 'float32x2' }, { shaderLocation: 3, offset: 32, format: 'float32x3' }] };
/** WGSL snippets for custom passes (e.g. a water pass in onTransparent). */
export const WGSL = {
  frame: WGSL_FRAME_STRUCT + WGSL_FRAME_TEX + WGSL_LIGHTING, // group(0): F, shadowMap, shadowMapT, shadowSmp, linSmp + lighting fns
  object: WGSL_OBJ_STRUCT,                                     // group(1) binding(0): O (dynamic offset)
  objectFuncs: WGSL_OBJ_FUNCS,                                 // VSIn/VSOut, vs_main, baseAt, surfOf (needs frame+object)
  trans: WGSL_TRANS_BIND,
  frameStruct: WGSL_FRAME_STRUCT,                              // only the Frame uniform (for shadow-pass hooks, layout shadowFrame)                                      // group(2): opaqueTex, sceneDepth + linDepth, sampleOpaque, opaqueDepthAt
};

// ───────────────────────────── fallback ─────────────────────────────
export function showFallback(container, reason = '') {
  if (!container) container = document.body;
  if (!document.getElementById('gpu-fallback-style')) {
    const st = document.createElement('style'); st.id = 'gpu-fallback-style';
    st.textContent = `.gpu-fallback{position:relative;margin:24px auto;max-width:420px;padding:20px 22px;border-radius:16px;background:#16181C;color:#ECECEF;
      font:500 13px/18px Pretendard,system-ui,-apple-system,'Apple SD Gothic Neo',sans-serif;border:1px solid rgba(255,255,255,.09)}
      .gpu-fallback .t{font-size:17px;line-height:24px;font-weight:700;margin-bottom:4px}
      .gpu-fallback .t::before{content:'';display:inline-block;width:8px;height:8px;border-radius:50%;background:#F2B66B;margin-right:8px;vertical-align:2px}
      .gpu-fallback .d{color:#B4B6BD;font-weight:400}`;
    document.head.appendChild(st);
  }
  const card = document.createElement('div');
  card.className = 'gpu-fallback'; card.setAttribute('role', 'status');
  card.innerHTML = `<div class="t">WebGPU 꺼짐</div><div class="d"></div>`;
  card.querySelector('.d').textContent = '3D 미리보기 불가' + (reason ? ' · ' + reason : '');
  container.appendChild(card);
  return card;
}

// ───────────────────────────── camera ─────────────────────────────
export class OrbitCamera {
  constructor(o = {}) {
    this.target = o.target || [0, 0.6, 0];
    this.yaw = o.yaw ?? 0.7; this.pitch = o.pitch ?? 0.42; this.distance = o.distance ?? 7;
    this.fov = ((o.fov ?? 32) * PI) / 180; this.near = o.near ?? 0.05; this.far = o.far ?? 200;
    this.mode = o.mode || 'orbit';           // 'orbit' | 'tilt' | 'static'
    this.tiltDeg = o.tiltDeg ?? 5;
    this.minDistance = o.minDistance ?? 1.5; this.maxDistance = o.maxDistance ?? 40;
    this.minPitch = o.minPitch ?? -0.05; this.maxPitch = o.maxPitch ?? 1.45;
    this.deviceTilt = o.deviceTilt ?? true;
    this.pan = !!o.pan; this.panBounds = o.panBounds || null; this.targetY = o.targetY || null;   // pan: two-finger / right-drag / shift-drag / arrows
    this._tgt = [...this.target];
    this._y = this.yaw; this._p = this.pitch; this._d = this.distance;
    this._t = [0, 0]; this._tv = [0, 0]; this._tg = [0, 0]; this._dev = [0, 0];
    this._yawVel = 0; this._ptr = new Map(); this._drag = false; this._pinch = null;
  }
  /** Set targets (damped). Pass {immediate:true} to snap. */
  set(o) {
    Object.assign(this, o);
    if (o.immediate || o.target) { if (o.immediate) { this._y = this.yaw; this._p = this.pitch; this._d = this.distance; } if (o.target && o.immediate) this._tgt = [...this.target]; }
  }
  attach(el, { onTap } = {}) {
    el.style.touchAction = this.mode === 'orbit' ? 'none' : 'pan-y';
    const rel = (e) => { const r = el.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1]; };
    const down = (e) => {
      try { el.setPointerCapture(e.pointerId); } catch { }
      this._ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() });
      this._drag = true; this._yawVel = 0;
      if (this._ptr.size === 2) { const [a, b] = [...this._ptr.values()]; this._pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: this.distance, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; }
      this._panBtn = this.pan && e.pointerType === 'mouse' && (e.button === 1 || e.button === 2 || e.shiftKey);
      if (this.mode === 'tilt') this._tg = rel(e);
    };
    const move = (e) => {
      const p = this._ptr.get(e.pointerId);
      if (this.mode === 'tilt') { if (p || e.pointerType === 'mouse') this._tg = rel(e).map((v) => Math.max(-1, Math.min(1, v))); }
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (this.mode !== 'orbit') return;
      if (this._ptr.size === 1 && this._panBtn) { this.panBy(dx, dy, el); }
      else if (this._ptr.size === 1) {
        this.yaw -= dx * 0.008; this.pitch = Math.max(this.minPitch, Math.min(this.maxPitch, this.pitch + dy * 0.006));
        this._yawVel = -dx * 0.008 * 60;
      } else if (this._ptr.size === 2 && this._pinch) {
        const [a, b] = [...this._ptr.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        this.distance = Math.max(this.minDistance, Math.min(this.maxDistance, this._pinch.dist * (this._pinch.d / Math.max(d, 1))));
        if (this.pan) { const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2; this.panBy(mx - this._pinch.mx, my - this._pinch.my, el); this._pinch.mx = mx; this._pinch.my = my; }
      }
    };
    const up = (e) => {
      const p = this._ptr.get(e.pointerId);
      this._ptr.delete(e.pointerId);
      if (this._ptr.size < 2) this._pinch = null;
      if (!this._ptr.size) { this._drag = false; if (this.mode === 'tilt' && e.pointerType !== 'mouse') this._tg = [0, 0]; }
      if (p && onTap && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 8 && performance.now() - p.t < 350) onTap(e);
    };
    const leave = (e) => { if (this.mode === 'tilt' && !this._ptr.size) this._tg = [0, 0]; };
    const wheel = (e) => {
      if (this.mode !== 'orbit') return;
      e.preventDefault();
      this.distance = Math.max(this.minDistance, Math.min(this.maxDistance, this.distance * Math.exp(e.deltaY * 0.0012)));
    };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', leave);
    el.addEventListener('wheel', wheel, { passive: false });
    const ctx = (e) => { if (this.pan) e.preventDefault(); };
    const key = (e) => {
      if (!this.pan || e.target?.closest?.('input,textarea,select')) return;
      const k = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], a: [1, 0], d: [-1, 0], w: [0, 1], s: [0, -1] }[e.key];
      if (k) { e.preventDefault(); this.panBy(k[0] * 40, k[1] * 40, el); }
    };
    el.addEventListener('contextmenu', ctx); window.addEventListener('keydown', key);
    return () => {
      el.removeEventListener('contextmenu', ctx); window.removeEventListener('keydown', key);
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up); el.removeEventListener('pointerleave', leave); el.removeEventListener('wheel', wheel);
    };
  }
  /** Move the target on the ground plane by a screen-space drag (px). */
  panBy(dx, dy, el) {
    const h = el?.getBoundingClientRect?.().height || 600;
    const k = (this.distance * Math.tan(this.fov / 2) * 2) / h;
    const y = this.yaw, right = [Math.cos(y), 0, -Math.sin(y)], fwd = [-Math.sin(y), 0, -Math.cos(y)];
    const t = this.target;
    let nx = t[0] - right[0] * dx * k + fwd[0] * dy * k, nz = t[2] - right[2] * dx * k + fwd[2] * dy * k;
    const B = this.panBounds;
    if (B) { const ox = nx - B.cx, oz = nz - B.cz, l = Math.hypot(ox, oz); if (l > B.radius) { nx = B.cx + ox / l * B.radius; nz = B.cz + oz / l * B.radius; } }
    this.target = [nx, this.targetY ? this.targetY(nx, nz) : t[1], nz];
  }
  /** Advance damping/springs. Returns true while anything is still moving. */
  update(dt, devTilt = null) {
    dt = Math.min(dt, 0.05);
    if (!this._drag && Math.abs(this._yawVel) > 1e-4) { this.yaw += this._yawVel * dt; this._yawVel *= Math.exp(-dt * 5); } else if (!this._drag) this._yawVel = 0;
    const k = 1 - Math.exp(-dt * 16);
    this._y += (this.yaw - this._y) * k; this._p += (this.pitch - this._p) * k; this._d += (this.distance - this._d) * k;
    for (let i = 0; i < 3; i++) this._tgt[i] += (this.target[i] - this._tgt[i]) * k;
    const goal = [this._tg[0] + (devTilt ? devTilt[0] : 0), this._tg[1] + (devTilt ? devTilt[1] : 0)];
    const K = 110, C = 2 * Math.sqrt(K) * 0.72, h = dt / 2;
    for (let s = 0; s < 2; s++) for (let i = 0; i < 2; i++) {
      const a = -K * (this._t[i] - goal[i]) - C * this._tv[i]; this._tv[i] += a * h; this._t[i] += this._tv[i] * h;
    }
    const e = Math.abs(this.yaw - this._y) + Math.abs(this.pitch - this._p) + Math.abs(this.distance - this._d) * 0.1
      + Math.abs(this._t[0] - goal[0]) + Math.abs(this._t[1] - goal[1]) + Math.abs(this._tv[0]) + Math.abs(this._tv[1]) + Math.abs(this._yawVel)
      + Math.abs(this.target[0] - this._tgt[0]) + Math.abs(this.target[1] - this._tgt[1]) + Math.abs(this.target[2] - this._tgt[2]);
    const moving = e > 2e-4;
    if (!moving) { this._y = this.yaw; this._p = this.pitch; this._d = this.distance; this._tgt = [...this.target]; }
    return moving;
  }
  matrices(aspect) {
    const td = (this.tiltDeg * PI) / 180;
    const y = this._y + this._t[0] * td, p = Math.max(-1.5, Math.min(1.55, this._p + this._t[1] * td)), d = this._d, t = this._tgt;
    const eye = [t[0] + d * Math.cos(p) * Math.sin(y), t[1] + d * Math.sin(p), t[2] + d * Math.cos(p) * Math.cos(y)];
    const view = mat4.lookAt(eye, t, [0, 1, 0]);
    const fovY = aspect < 1 ? 2 * Math.atan(Math.tan(this.fov / 2) / aspect) : this.fov;
    const proj = mat4.perspective(fovY, aspect, this.near, this.far);
    const viewProj = mat4.multiply(proj, view);
    return { eye, view, proj, viewProj, invViewProj: mat4.invert(viewProj), near: this.near, far: this.far };
  }
}

// ───────────────────────────── scene ─────────────────────────────
const DEFAULT_ENV = {
  skyTop: '#0A2038', skyHorizon: '#3B5671', ground: '#071322',
  sunDir: [0.55, 0.85, 0.45], sunColor: '#FFF4E6', sunIntensity: 3.2,
  ambient: 1.0, softbox: 1.1, softboxDir: null, fog: 0, fogColor: null,
};
class Item {
  constructor(scene, mesh, material, t = {}) {
    this.scene = scene; this.mesh = mesh; this.material = material || {};
    this.position = t.position || [0, 0, 0]; this.rotation = t.rotation || [0, 0, 0];
    this.scale = t.scale == null ? [1, 1, 1] : typeof t.scale === 'number' ? [t.scale, t.scale, t.scale] : t.scale;
    this.matrix = t.matrix || null; this.visible = t.visible ?? true;
  }
  /** Merge transform/material fields and mark dirty. */
  set(o) { if (o.material) Object.assign(this.material, o.material); const { material, ...rest } = o; Object.assign(this, rest); this.scene.changed(); return this; }
  world() { return this.matrix || mat4.trs(this.position, this.rotation, this.scale); }
  get transmissive() { return (this.material.transmission || 0) > 0; }
}
const MAX_LIGHTS = 8, SCREEN_SKY_AT = 136 + MAX_LIGHTS * 16, FRAME_FLOATS = SCREEN_SKY_AT + 16;
class Light {
  constructor(scene, o) {
    this.scene = scene;
    this.type = o.type || (o.end ? 'line' : 'point');
    this.position = o.position || [0, 1, 0]; this.end = o.end || null;
    this.color = o.color ?? '#FFFFFF'; this.intensity = o.intensity ?? 1;
    this.radius = o.radius ?? 3; this.size = o.size ?? 0.02;
    this.haze = o.haze ?? 0; this.hazeRadius = o.hazeRadius ?? null;
    this.shadow = false; this.visible = o.visible ?? true;
  }
  /** Merge fields (position, end, color, intensity, radius, size, haze, hazeRadius, visible) and mark dirty. */
  set(o) { Object.assign(this, o); if (o.end && !o.type) this.type = 'line'; this.scene.changed(); return this; }
  remove() { this.scene.removeLight(this); }
}
class Scene {
  constructor(engine) {
    this.engine = engine; this.items = []; this.lights = []; this.env = { ...DEFAULT_ENV };
    this.update = null; this.onOpaque = null; this.onTransparent = null;
    this.shadow = { enabled: true, softness: 2.2, bias: 0.0006, transmissiveStrength: 0.35 };
    this._buf = null; this._bg = null; this._cap = 0; this._frame = -1; this._data = null;
  }
  add(mesh, material = {}, transform = {}) { const it = new Item(this, mesh, material, transform); this.items.push(it); this.changed(); return it; }
  remove(item) { const i = this.items.indexOf(item); if (i >= 0) this.items.splice(i, 1); this.changed(); }
  setEnvironment(env) { Object.assign(this.env, env); this.changed(); }
  /** Add a point or line light (max 8 per scene, shadow-less). Returns a Light with set() / remove(). */
  addLight(o = {}) {
    if (this.lights.length >= MAX_LIGHTS) throw new Error('light limit ' + MAX_LIGHTS);
    const l = new Light(this, o); this.lights.push(l); this.changed(); return l;
  }
  removeLight(l) { const i = this.lights.indexOf(l); if (i >= 0) this.lights.splice(i, 1); this.changed(); }
  changed() { for (const vp of this.engine.viewports) if (vp.scene === this) vp.dirty = true; }
}

// ───────────────────────────── viewport ─────────────────────────────
class Viewport {
  constructor(engine, o) {
    this.engine = engine; this.scene = o.scene; this.camera = o.camera || new OrbitCamera();
    this.element = o.element || null; this.rect = o.rect || null;
    this.radius = o.radius ?? 16; this.exposure = o.exposure ?? 1; this.bloom = o.bloom ?? 1;
    this.bloomThreshold = o.bloomThreshold ?? null; this.bloomKnee = o.bloomKnee ?? null;
    this.live = !!o.live; this.dirty = true; this.renders = 0; this.visible = false;
    this.screenSky = !!o.screenSky;   // Civilight app: draw the engine-wide screenSky instead of this scene's backdrop
    this.tiltShift = o.tiltShift || null; this.grade = o.grade || null;   // ENGINE_API.md 'Tilt-shift (v3)'
    this.px = { x: 0, y: 0, w: 0, h: 0 }; this._key = '';
    this._data = new Float32Array(FRAME_FLOATS);
    const d = engine.device;
    this._buf = d.createBuffer({ size: FRAME_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this._bgFrame = d.createBindGroup({ layout: engine.layouts.frame, entries: [
      { binding: 0, resource: { buffer: this._buf } }, { binding: 1, resource: engine._shadowA.createView() },
      { binding: 2, resource: engine._shadowB.createView() }, { binding: 3, resource: engine._cmpSmp }, { binding: 4, resource: engine._linSmp }] });
    this._bgShadow = d.createBindGroup({ layout: engine.layouts.shadowFrame, entries: [{ binding: 0, resource: { buffer: this._buf } }] });
    this._bgTrans = null; this._transVer = -1;
    this._detach = (this.element && o.interactive !== false) ? this.camera.attach(this.element, { onTap: o.onTap }) : null;
  }
  invalidate() { this.dirty = true; }
  setLive(b) { this.live = !!b; this.dirty = true; }
  remove() { this.engine.removeViewport(this); }
}

// ───────────────────────────── engine ─────────────────────────────
/** Create the engine. Returns null (and shows the "WebGPU 꺼짐" card) when WebGPU is unavailable. */
export async function createEngine(canvas, opts = {}) {
  const o = {
    dprMax: 2, shadowSize: 2048, sampleCount: 4, toneMapping: 'neutral', background: '#0B0C0E',
    bloom: { strength: 0.06, threshold: 1.2, knee: 0.7 }, deviceTilt: true, fallbackParent: null, forceFallback: false, ...opts,
  };
  o.bloom = { strength: 0.06, threshold: 1.2, knee: 0.7, levels: 6, radius: 1, ...(opts.bloom || {}) };
  const fail = (reason) => { canvas.style.display = 'none'; showFallback(o.fallbackParent || canvas.parentElement, reason); return null; };
  if (o.forceFallback) return fail('테스트 모드');
  if (!navigator.gpu) return fail('브라우저 미지원');
  let adapter = null;
  try { adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); } catch { }
  if (!adapter) return fail('GPU 어댑터 없음');
  let device;
  try { device = await adapter.requestDevice(); } catch (e) { return fail('장치 생성 실패'); }
  const eng = new Engine(canvas, device, o);
  try { await eng._init(); } catch (e) { reportError('init', e.message || e); eng._failed = true; }
  if (eng._failed) return fail('셰이더 오류');
  eng._start();
  return eng;
}

class Engine {
  constructor(canvas, device, o) {
    this.canvas = canvas; this.device = device; this.o = o;
    this.viewports = []; this.time = 0; this.frameId = 0;
    this.formats = { color: 'rgba16float', depth: 'depth32float', sampleCount: o.sampleCount, shadow: 'depth32float' };
    this.ctx = canvas.getContext('webgpu');
    this.presentFormat = navigator.gpu.getPreferredCanvasFormat();
    this.ctx.configure({ device, format: this.presentFormat, alphaMode: 'opaque' });
    this._meshes = new WeakMap(); this._scratch = { w: 0, h: 0, ver: 0 }; this._size = { w: 0, h: 0 };
    this._compositeDirty = true; this._devTilt = null;
    device.addEventListener('uncapturederror', (e) => reportError('gpu', e.error.message));
    device.lost.then((info) => { if (info.reason !== 'destroyed') { reportError('lost', info.message); this._stop = true; canvas.style.display = 'none'; showFallback(o.fallbackParent || canvas.parentElement, '장치 끊김'); } });
  }
  async _module(label, code) {
    const m = this.device.createShaderModule({ label, code });
    const info = await m.getCompilationInfo();
    for (const msg of info.messages) {
      const s = `${label} ${msg.type} L${msg.lineNum}:${msg.linePos} ${msg.message}`;
      if (msg.type === 'error') { reportError('wgsl', s); this._failed = true; } else console.warn(s);
    }
    return m;
  }
  async _init() {
    const d = this.device, S = GPUShaderStage, ms = this.o.sampleCount;
    d.pushErrorScope('validation');
    this.layouts = {
      frame: d.createBindGroupLayout({ label: 'frame', entries: [
        { binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: S.FRAGMENT, texture: { sampleType: 'depth' } },
        { binding: 2, visibility: S.FRAGMENT, texture: { sampleType: 'depth' } },
        { binding: 3, visibility: S.FRAGMENT, sampler: { type: 'comparison' } },
        { binding: 4, visibility: S.FRAGMENT, sampler: { type: 'filtering' } }] }),
      shadowFrame: d.createBindGroupLayout({ label: 'shadowFrame', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] }),
      object: d.createBindGroupLayout({ label: 'object', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 304 } }] }),
      trans: d.createBindGroupLayout({ label: 'trans', entries: [
        { binding: 0, visibility: S.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 1, visibility: S.FRAGMENT, texture: { sampleType: 'depth', multisampled: true } }] }),
    };
    this._cmpSmp = d.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' });
    this._linSmp = d.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    const SS = this.o.shadowSize;
    const shadowTex = (label) => d.createTexture({ label, size: [SS, SS], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    this._shadowA = shadowTex('shadowA'); this._shadowB = shadowTex('shadowB');
    this._shadowAV = this._shadowA.createView(); this._shadowBV = this._shadowB.createView();

    const common = WGSL_FRAME_STRUCT + WGSL_OBJ_STRUCT + WGSL_FRAME_TEX + WGSL_LIGHTING + WGSL_OBJ_FUNCS;
    const [mOpq, mTr, mSh, mBl, mCo, mHz] = await Promise.all([
      this._module('opaque', common + WGSL_OPAQUE),
      this._module('transmissive', common + WGSL_TRANS_BIND + WGSL_TRANS),
      this._module('shadow', WGSL_FRAME_STRUCT + WGSL_OBJ_STRUCT + WGSL_SHADOW),
      this._module('bloom', WGSL_BLOOM),
      this._module('composite', WGSL_COMPOSITE),
      this._module('haze', WGSL_FRAME_STRUCT + WGSL_FRAME_TEX + WGSL_LIGHTING + WGSL_TRANS_BIND + WGSL_HAZE),
    ]);
    if (this._failed) { await d.popErrorScope(); return; }
    const vbuf = [{ arrayStride: 44, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'float32x2' }, { shaderLocation: 3, offset: 32, format: 'float32x3' }] }];
    const L = this.layouts, PL = (arr) => d.createPipelineLayout({ bindGroupLayouts: arr });
    const hdrT = [{ format: 'rgba16float' }];
    const mk = (label, desc) => d.createRenderPipelineAsync({ label, ...desc });
    const msaa = { count: ms };
    const [opq, opq2, back, sky, tr, tr2, sh, pre, blur, comp] = await Promise.all([
      mk('opaque', { layout: PL([L.frame, L.object]), vertex: { module: mOpq, entryPoint: 'vs_main', buffers: vbuf }, fragment: { module: mOpq, entryPoint: 'fs_opaque', targets: hdrT },
        primitive: { cullMode: 'back' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' }, multisample: msaa }),
      mk('opaque2', { layout: PL([L.frame, L.object]), vertex: { module: mOpq, entryPoint: 'vs_main', buffers: vbuf }, fragment: { module: mOpq, entryPoint: 'fs_opaque', targets: hdrT },
        primitive: { cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' }, multisample: msaa }),
      mk('transBack', { layout: PL([L.frame, L.object]), vertex: { module: mOpq, entryPoint: 'vs_main', buffers: vbuf }, fragment: { module: mOpq, entryPoint: 'fs_back', targets: hdrT },
        primitive: { cullMode: 'front' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' }, multisample: msaa }),
      mk('sky', { layout: PL([L.frame]), vertex: { module: mOpq, entryPoint: 'vs_sky' }, fragment: { module: mOpq, entryPoint: 'fs_sky', targets: hdrT },
        depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'always' }, multisample: msaa }),
      mk('trans', { layout: PL([L.frame, L.object, L.trans]), vertex: { module: mTr, entryPoint: 'vs_main', buffers: vbuf }, fragment: { module: mTr, entryPoint: 'fs_trans', targets: hdrT },
        primitive: { cullMode: 'back' }, depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'less' }, multisample: msaa }),
      mk('trans2', { layout: PL([L.frame, L.object, L.trans]), vertex: { module: mTr, entryPoint: 'vs_main', buffers: vbuf }, fragment: { module: mTr, entryPoint: 'fs_trans', targets: hdrT },
        primitive: { cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'less' }, multisample: msaa }),
      mk('shadow', { layout: PL([L.shadowFrame, L.object]), vertex: { module: mSh, entryPoint: 'vs_shadow', buffers: [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
        primitive: { cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 } }),
      mk('bloomDown', { layout: 'auto', vertex: { module: mBl, entryPoint: 'vs_full' }, fragment: { module: mBl, entryPoint: 'fs_down', targets: hdrT } }),
      mk('bloomUp', { layout: 'auto', vertex: { module: mBl, entryPoint: 'vs_full' }, fragment: { module: mBl, entryPoint: 'fs_up',
        targets: [{ format: 'rgba16float', blend: { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }] } }),
      mk('composite', { layout: 'auto', vertex: { module: mCo, entryPoint: 'vs_full' }, fragment: { module: mCo, entryPoint: 'fs_comp', targets: [{ format: this.presentFormat }] } }),
    ]);
    this.layouts.empty = d.createBindGroupLayout({ label: 'empty', entries: [] });
    this.emptyBindGroup = d.createBindGroup({ layout: this.layouts.empty, entries: [] });
    const haze = await mk('haze', { layout: PL([L.frame, this.layouts.empty, L.trans]), vertex: { module: mHz, entryPoint: 'vs_haze' },
      fragment: { module: mHz, entryPoint: 'fs_haze', targets: [{ format: 'rgba16float', blend: { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }] },
      depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'always' }, multisample: msaa });
    this.pipelines = { opaque: opq, opaqueDouble: opq2, transBack: back, sky, trans: tr, transDouble: tr2, shadow: sh, bloomDown: pre, bloomUp: blur, composite: comp, haze };
    this._bloomRectBuf = d.createBuffer({ size: (4 + MAX_VP * 8) * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this._bloomRectData = new Float32Array(4 + MAX_VP * 8);
    this._compBuf = d.createBuffer({ size: (12 + MAX_VP * 20) * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this._compData = new Float32Array(12 + MAX_VP * 20);
    const err = await d.popErrorScope();
    if (err) { reportError('init', err.message); this._failed = true; }
    if (this.o.deviceTilt && 'DeviceOrientationEvent' in window) {
      let base = null;
      window.addEventListener('deviceorientation', (e) => {
        if (e.beta == null || e.gamma == null) return;
        if (!base) base = [e.gamma, e.beta];
        base[0] += (e.gamma - base[0]) * 0.01; base[1] += (e.beta - base[1]) * 0.01; // slow re-centre
        this._devTilt = [Math.max(-1, Math.min(1, (e.gamma - base[0]) / 18)), Math.max(-1, Math.min(1, (e.beta - base[1]) / 18))];
      });
    }
  }

  // ── public API ──
  /** Upload a CPU mesh (cached). Returns {vb, ib, count, bounds}; vb uses VERTEX_LAYOUT, ib is uint32. */
  upload(mesh) { return this._upload(mesh); }
  createScene() { return new Scene(this); }
  addViewport(o) {
    if (this.viewports.length >= MAX_VP) throw new Error('viewport limit ' + MAX_VP);
    const vp = new Viewport(this, o); this.viewports.push(vp); this._compositeDirty = true; return vp;
  }
  removeViewport(vp) { const i = this.viewports.indexOf(vp); if (i >= 0) this.viewports.splice(i, 1); vp._detach?.(); vp._buf.destroy(); this._compositeDirty = true; }
  /** Make one viewport live (full-rate animation); others render only on change. Pass null to stop all. */
  focus(vp) { for (const v of this.viewports) { const want = v === vp; if (v.live !== want) v.setLive(want); } }
  invalidateAll() { for (const v of this.viewports) v.dirty = true; this._compositeDirty = true; }
  /** Material helper: returns a plain material object with defaults filled in. */
  material(m = {}) { return { ...MATERIAL_DEFAULTS, ...m }; }
  destroy() { this._stop = true; this.device.destroy(); }

  // ── internals ──
  _upload(mesh) {
    let g = this._meshes.get(mesh); if (g) return g;
    const n = mesh.positions.length / 3, v = new Float32Array(n * 11);
    for (let i = 0; i < n; i++) {
      v.set(mesh.positions.subarray(i * 3, i * 3 + 3), i * 11); v.set(mesh.normals.subarray(i * 3, i * 3 + 3), i * 11 + 3);
      v.set(mesh.uvs.subarray(i * 2, i * 2 + 2), i * 11 + 6); v.set(mesh.colors.subarray(i * 3, i * 3 + 3), i * 11 + 8);
    }
    const d = this.device;
    const vb = d.createBuffer({ size: v.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    d.queue.writeBuffer(vb, 0, v);
    const ib = d.createBuffer({ size: Math.max(4, mesh.indices.byteLength + 3) & ~3, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    d.queue.writeBuffer(ib, 0, mesh.indices);
    g = { vb, ib, count: mesh.indices.length, bounds: mesh.bounds || computeBounds(mesh.positions) };
    this._meshes.set(mesh, g); return g;
  }
  _start() {
    this._ro = new ResizeObserver(() => { this._needResize = true; });
    this._ro.observe(this.canvas); this._needResize = true;
    const loop = (now) => { if (this._stop) return; requestAnimationFrame(loop); try { this._frame(now); } catch (e) { reportError('frame', e.stack || e.message); this._stop = true; } };
    requestAnimationFrame(loop);
  }
  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, this.o.dprMax);
    const W = Math.max(1, Math.round(this.canvas.clientWidth * dpr)), H = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (W === this._size.w && H === this._size.h) return;
    this.canvas.width = W; this.canvas.height = H; this._size = { w: W, h: H };
    const d = this.device;
    this._hdr?.destroy(); for (const t of this._bloomLv || []) t.destroy(); for (const b of this._bloomPassBufs || []) b.destroy();
    this._hdr = d.createTexture({ label: 'hdr', size: [W, H], format: 'rgba16float', usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
    // bloom mip chain: level 0 = half resolution, down to ~8 px or `bloom.levels`
    const lv = [], dims = [];
    let lw = W, lh = H;
    for (let i = 0; i < Math.max(1, Math.min(8, this.o.bloom.levels | 0)); i++) {
      lw = Math.max(1, lw >> 1); lh = Math.max(1, lh >> 1);
      lv.push(d.createTexture({ label: 'bloom' + i, size: [lw, lh], format: 'rgba16float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }));
      dims.push([lw, lh]);
      if (Math.min(lw, lh) <= 8) break;
    }
    this._bloomLv = lv; this._bloomViews = lv.map((t) => t.createView());
    const P = this.pipelines;
    const pbuf = (arr) => { const b = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); d.queue.writeBuffer(b, 0, new Float32Array(arr)); return b; };
    const bg = (pipe, view, buf) => d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: view }, { binding: 1, resource: this._linSmp }, { binding: 2, resource: { buffer: buf } }, { binding: 3, resource: { buffer: this._bloomRectBuf } }] });
    this._bloomPassBufs = []; this._bgDown = []; this._bgUp = [];
    const hv = this._hdr.createView();
    for (let i = 0; i < lv.length; i++) {
      const sw = i ? dims[i - 1][0] : W, sh = i ? dims[i - 1][1] : H;
      const b = pbuf([1 / sw, 1 / sh, i ? 0 : 1, 1]); this._bloomPassBufs.push(b);
      this._bgDown.push(bg(P.bloomDown, i ? this._bloomViews[i - 1] : hv, b));
    }
    for (let i = 0; i < lv.length - 1; i++) {   // up i: level i+1 -> level i
      const b = pbuf([1 / dims[i + 1][0], 1 / dims[i + 1][1], 0, this.o.bloom.radius]); this._bloomPassBufs.push(b);
      this._bgUp.push(bg(P.bloomUp, this._bloomViews[i + 1], b));
    }
    // tilt-shift blur pyramid: one texture with mips (level 0 = half res), built with the bloom down shader (no prefilter)
    this._tsTex?.destroy();
    const tsLv = Math.max(1, Math.min(6, Math.floor(Math.log2(Math.max(2, Math.min(W, H) / 8)))));
    this._tsTex = d.createTexture({ label: 'tiltshift', size: [Math.max(1, W >> 1), Math.max(1, H >> 1)], mipLevelCount: tsLv, format: 'rgba16float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    this._tsViews = []; this._bgTs = [];
    for (let i = 0; i < tsLv; i++) {
      this._tsViews.push(this._tsTex.createView({ baseMipLevel: i, mipLevelCount: 1 }));
      const sw = i ? Math.max(1, (W >> 1) >> (i - 1)) : W, sh2 = i ? Math.max(1, (H >> 1) >> (i - 1)) : H;
      const b = pbuf([1 / sw, 1 / sh2, 0, 1]); this._bloomPassBufs.push(b);
      this._bgTs.push(bg(P.bloomDown, i ? this._tsViews[i - 1] : hv, b));
    }
    this._bgComp = d.createBindGroup({ layout: P.composite.getBindGroupLayout(0), entries: [
      { binding: 0, resource: hv }, { binding: 1, resource: this._bloomViews[0] },
      { binding: 2, resource: this._linSmp }, { binding: 3, resource: { buffer: this._compBuf } },
      { binding: 4, resource: this._tsTex.createView() }] });
    this.invalidateAll();
  }
  _ensureScratch(w, h) {
    if (w <= this._scratch.w && h <= this._scratch.h) return;
    const d = this.device, W = Math.max(w, this._scratch.w, 64) + 63 & ~63, H = Math.max(h, this._scratch.h, 64) + 63 & ~63, ms = this.o.sampleCount;
    for (const k of ['msColor', 'msDepth', 'resA', 'resB']) this._scratch[k]?.destroy();
    const T = GPUTextureUsage;
    const s = this._scratch = { w: W, h: H, ver: this._scratch.ver + 1 };
    s.msColor = d.createTexture({ label: 'msColor', size: [W, H], sampleCount: ms, format: 'rgba16float', usage: T.RENDER_ATTACHMENT });
    s.msDepth = d.createTexture({ label: 'msDepth', size: [W, H], sampleCount: ms, format: 'depth32float', usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING });
    s.resA = d.createTexture({ label: 'opaqueResolve', size: [W, H], format: 'rgba16float', usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING });
    s.resB = d.createTexture({ label: 'finalResolve', size: [W, H], format: 'rgba16float', usage: T.RENDER_ATTACHMENT | T.COPY_SRC });
    s.msColorV = s.msColor.createView(); s.msDepthV = s.msDepth.createView(); s.resAV = s.resA.createView(); s.resBV = s.resB.createView();
  }
  _frame(now) {
    const t = now / 1000, dt = this._last ? Math.min(0.1, t - this._last) : 1 / 60; this._last = t; this.time += dt;
    if (this._needResize) { this._needResize = false; this._resize(); }
    const W = this._size.w, H = this._size.h, cr = this.canvas.getBoundingClientRect();
    const sx = W / (cr.width || 1), sy = H / (cr.height || 1);
    const list = [];
    for (const vp of this.viewports) {
      let css;
      if (vp.element) { const r = vp.element.getBoundingClientRect(); css = { x: r.left - cr.left, y: r.top - cr.top, w: r.width, h: r.height }; }
      else css = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr.width, h: cr.height };
      const px = { x: Math.round(css.x * sx), y: Math.round(css.y * sy), w: Math.round(css.w * sx), h: Math.round(css.h * sy) };
      const key = px.x + ',' + px.y + ',' + px.w + ',' + px.h;
      if (key !== vp._key) { vp._key = key; vp.px = px; vp.dirty = true; this._compositeDirty = true; this._layoutChanged = true; }
      const vis = px.w > 2 && px.h > 2 && px.x < W && px.y < H && px.x + px.w > 0 && px.y + px.h > 0;
      if (vis !== vp.visible) { vp.visible = vis; this._compositeDirty = true; if (vis) vp.dirty = true; }
      const moving = vp.camera.update(dt, vp.live && vp.camera.deviceTilt && vp.camera.mode === 'tilt' ? this._devTilt : null);
      vp._moving = moving;
    }
    if (this._layoutChanged) for (const vp of this.viewports) vp.dirty = true;
    for (const vp of this.viewports) if (vp.visible && (vp.live || vp.dirty || vp._moving)) list.push(vp);
    if (!list.length && !this._compositeDirty) return;
    this.frameId++;
    let mw = 1, mh = 1; for (const vp of list) { mw = Math.max(mw, vp.px.w); mh = Math.max(mh, vp.px.h); }
    this._ensureScratch(mw, mh);
    const enc = this.device.createCommandEncoder();
    if (this._layoutChanged) {
      this._layoutChanged = false;
      enc.beginRenderPass({ colorAttachments: [{ view: this._hdr.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] }).end();
    }
    for (const vp of list) { this._renderViewport(enc, vp, dt); vp.dirty = false; vp.renders++; }
    this._composite(enc);
    this.device.queue.submit([enc.finish()]);
    this._compositeDirty = false;
  }
  _packScene(sc, dt) {
    if (sc._frame === this.frameId) return;
    sc._frame = this.frameId;
    if (sc.update) sc.update(this.time, dt);
    const n = Math.max(1, sc.items.length), d = this.device;
    if (n > sc._cap) {
      sc._cap = Math.max(n, sc._cap * 2, 8); sc._buf?.destroy();
      sc._buf = d.createBuffer({ size: sc._cap * 512, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      sc._bg = d.createBindGroup({ layout: this.layouts.object, entries: [{ binding: 0, resource: { buffer: sc._buf, size: 304 } }] });
      sc._data = new Float32Array(sc._cap * 128);
    }
    const f = sc._data;
    sc.items.forEach((it, idx) => {
      it._gpu = this._upload(it.mesh);
      const M = it.world(); it._world = M;
      packMaterial(f, idx * 128, M, it.material, it._gpu.bounds);
    });
    d.queue.writeBuffer(sc._buf, 0, f, 0, sc.items.length * 128);
  }
  _renderViewport(enc, vp, dt) {
    const d = this.device, sc = vp.scene, { w, h } = vp.px, s = this._scratch, env = sc.env;
    this._packScene(sc, dt);
    const cam = vp.camera.matrices(w / h);
    const sun = V.norm(env.sunDir);
    // light frustum fitted to shadow casters
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const it of sc.items) {
      if (!it.visible || it.material.castShadow === false) continue;
      const b = it._gpu.bounds;
      for (let c = 0; c < 8; c++) {
        const p = mat4.transformPoint(it._world, [c & 1 ? b.max[0] : b.min[0], c & 2 ? b.max[1] : b.min[1], c & 4 ? b.max[2] : b.min[2]]);
        for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k]); max[k] = Math.max(max[k], p[k]); }
      }
    }
    if (min[0] === Infinity) { min.fill(-1); max.fill(1); }
    let ctr = V.scale(V.add(min, max), 0.5), R = Math.max(0.5, V.len(V.sub(max, min)) * 0.5);
    if (sc.shadow.fit) { const f = typeof sc.shadow.fit === 'function' ? sc.shadow.fit(vp) : sc.shadow.fit; ctr = f.center; R = f.radius; }   // big worlds: fit the map to the area that matters
    const lview = mat4.lookAt(V.add(ctr, V.scale(sun, R * 2)), ctr, Math.abs(sun[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0]);
    const lvp = mat4.multiply(mat4.ortho(-R, R, -R, R, 0.01, R * 4), lview);
    const F = vp._data;
    F.set(cam.viewProj, 0); F.set(cam.view, 16); F.set(cam.proj, 32); F.set(cam.invViewProj, 48); F.set(lvp, 64);
    F.set([...cam.eye, this.time], 80); F.set([...sun, 0], 84);
    const sc3 = color(env.sunColor), si = env.sunIntensity;
    F.set([sc3[0] * si, sc3[1] * si, sc3[2] * si, si], 88);
    F.set([...color(env.skyTop), 0], 92); F.set([...color(env.skyHorizon), 0], 96); F.set([...color(env.ground), 0], 100);
    const amb = env.ambient, ambC = typeof amb === 'number' ? [0, 0, 0] : color(amb), envI = typeof amb === 'number' ? amb : (env.envIntensity ?? 1);
    F.set([...ambC, envI], 104);
    const sbd = env.softboxDir ? V.norm(env.softboxDir) : V.norm([sun[0] * 0.8, sun[1] + 0.5, sun[2] * 0.8]);
    F.set([...sbd, env.softbox], 108);
    F.set([...color(env.fogColor || env.skyHorizon), env.fog || 0], 112);
    F.set([w, h, 1 / w, 1 / h], 116); F.set([s.w, s.h, 1 / s.w, 1 / s.h], 120);
    const SS = this.o.shadowSize, sh = sc.shadow;
    F.set([(2 * R / SS) * 1.5, 1 / SS, sh.softness, sh.enabled ? 1 : 0], 124);
    F.set([cam.near, cam.far, sh.bias, sh.transmissiveStrength], 128);
    F.fill(0, 132);
    let nl = 0, anyHaze = 0;
    for (const l of sc.lights) {
      if (!l.visible || nl >= MAX_LIGHTS) continue;
      const o = 136 + nl * 16, c = color(l.color), I = l.intensity, line = l.type === 'line' && l.end;
      F.set([...l.position, l.radius], o); F.set([...(line ? l.end : l.position), line ? 1 : 0], o + 4);
      F.set([c[0] * I, c[1] * I, c[2] * I, l.size], o + 8); F.set([l.haze, l.hazeRadius ?? l.radius * 0.5, 0, 0], o + 12);
      if (l.haze > 0) anyHaze = 1;
      nl++;
    }
    F.set([nl, anyHaze, 0, 0], 132);
    const ss = vp.screenSky && this.screenSky;
    if (ss) { F.set([1, vp.px.y, this._size.h, 0], SCREEN_SKY_AT); F.set([...ss.top, 0], SCREEN_SKY_AT + 4); F.set([...ss.horizon, 0], SCREEN_SKY_AT + 8); F.set([...ss.ground, 0], SCREEN_SKY_AT + 12); }
    else F.fill(0, SCREEN_SKY_AT, SCREEN_SKY_AT + 16);
    d.queue.writeBuffer(vp._buf, 0, F);
    if (vp._transVer !== s.ver) {
      vp._transVer = s.ver;
      vp._bgTrans = d.createBindGroup({ layout: this.layouts.trans, entries: [{ binding: 0, resource: s.resAV }, { binding: 1, resource: s.msDepthV }] });
    }
    const P = this.pipelines;
    const draw = (pass, it, idx) => {
      const g = it._gpu;
      pass.setBindGroup(1, sc._bg, [idx * 512]); pass.setVertexBuffer(0, g.vb); pass.setIndexBuffer(g.ib, 'uint32'); pass.drawIndexed(g.count);
    };
    // shadow maps: A = opaque casters, B = transmissive casters
    for (const [view, wantT] of [[this._shadowAV, false], [this._shadowBV, true]]) {
      const pass = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } });
      if (sh.enabled) {
        pass.setPipeline(P.shadow); pass.setBindGroup(0, vp._bgShadow);
        sc.items.forEach((it, i) => { if (it.visible && it.material.castShadow !== false && it.transmissive === wantT) draw(pass, it, i); });
        if (!wantT && sc.onShadow) sc.onShadow({ engine: this, pass, viewport: vp, scene: sc, bindGroups: { shadowFrame: vp._bgShadow } });   // custom casters (instanced foliage)
      }
      pass.end();
    }
    const ctx = {
      engine: this, device: d, viewport: vp, scene: sc, time: this.time, dt, camera: cam, width: w, height: h,
      bindGroups: { frame: vp._bgFrame, trans: vp._bgTrans, empty: this.emptyBindGroup }, layouts: this.layouts, formats: this.formats,
    };
    // opaque
    const op = enc.beginRenderPass({
      colorAttachments: [{ view: s.msColorV, resolveTarget: s.resAV, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }],
      depthStencilAttachment: { view: s.msDepthV, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } });
    op.setViewport(0, 0, w, h, 0, 1); op.setScissorRect(0, 0, w, h);
    op.setPipeline(P.sky); op.setBindGroup(0, vp._bgFrame); op.draw(3);
    sc.items.forEach((it, i) => {
      if (!it.visible) return;
      if (it.transmissive) { if (it.material.innerFaces && !it.material.doubleSided) { op.setPipeline(P.transBack); draw(op, it, i); } return; }
      op.setPipeline(it.material.doubleSided ? P.opaqueDouble : P.opaque); draw(op, it, i);
    });
    if (sc.onOpaque) { ctx.pass = op; sc.onOpaque(ctx); }
    op.end();
    // transmissive + custom transparent hook
    const tp = enc.beginRenderPass({
      colorAttachments: [{ view: s.msColorV, resolveTarget: s.resBV, loadOp: 'load', storeOp: 'discard' }],
      depthStencilAttachment: { view: s.msDepthV, depthReadOnly: true } });
    tp.setViewport(0, 0, w, h, 0, 1); tp.setScissorRect(0, 0, w, h);
    const trs = sc.items.map((it, i) => [it, i]).filter(([it]) => it.visible && it.transmissive);
    if (trs.length) {
      const ez = (it) => { const m = it._world; return V.len(V.sub([m[12], m[13], m[14]], cam.eye)); };
      trs.sort((a, b) => ez(b[0]) - ez(a[0]));
      tp.setBindGroup(0, vp._bgFrame); tp.setBindGroup(2, vp._bgTrans);
      for (const [it, i] of trs) { tp.setPipeline(it.material.doubleSided ? P.transDouble : P.trans); draw(tp, it, i); }
    }
    if (sc.onTransparent) { ctx.pass = tp; sc.onTransparent(ctx); }
    if (anyHaze) { tp.setPipeline(P.haze); tp.setBindGroup(0, vp._bgFrame); tp.setBindGroup(1, this.emptyBindGroup); tp.setBindGroup(2, vp._bgTrans); tp.draw(3); }
    tp.end();
    // copy the visible part into the persistent canvas-sized HDR texture
    const x0 = Math.max(0, vp.px.x), y0 = Math.max(0, vp.px.y);
    const x1 = Math.min(this._size.w, vp.px.x + w), y1 = Math.min(this._size.h, vp.px.y + h);
    if (x1 > x0 && y1 > y0) enc.copyTextureToTexture({ texture: s.resB, origin: { x: x0 - vp.px.x, y: y0 - vp.px.y } }, { texture: this._hdr, origin: { x: x0, y: y0 } }, [x1 - x0, y1 - y0, 1]);
  }
  _composite(enc) {
    const P = this.pipelines, d = this.device, C = this._compData, W = this._size.w, H = this._size.h;
    const dpr = W / (this.canvas.getBoundingClientRect().width || W);
    const vis = this.viewports.filter((v) => v.visible);
    C.fill(0);
    const nLv = this._bloomLv.length;
    C.set([W, H, this.o.bloom.strength / nLv, this.o.toneMapping === 'aces' ? 1 : 0], 0);
    C.set(hexToSrgb(this.o.background), 4);
    C[8] = vis.length;
    let anyTs = false;
    vis.forEach((v, i) => {
      C.set([v.px.x, v.px.y, v.px.w, v.px.h], 12 + i * 4); C.set([v.radius * dpr, v.exposure, v.bloom, 0], 12 + MAX_VP * 4 + i * 4);
      const t = v.tiltShift, g = v.grade;
      if (t && (t.strength ?? 4) > 0) {
        anyTs = true;
        C.set([t.focus ?? 0.55, t.width ?? 0.1, t.angle ?? 0, Math.min(this._tsViews.length, t.strength ?? 4)], 12 + MAX_VP * 8 + i * 4);
        C.set([t.soft ?? 0.22, t.upper ?? 1, t.lower ?? 1, t.focusX ?? 0.5], 12 + MAX_VP * 12 + i * 4);
      }
      C.set(g ? [g.saturation ?? 1, g.contrast ?? 1, g.vignette ?? 0, g.warmth ?? 0] : [1, 1, 0, 0], 12 + MAX_VP * 16 + i * 4);
    });
    C[9] = anyTs ? 1 : 0;
    d.queue.writeBuffer(this._compBuf, 0, C);
    const full = (pipe, bg, view) => {
      const p = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
      p.setPipeline(pipe); p.setBindGroup(0, bg); p.draw(3); p.end();
    };
    if (this.o.bloom.strength > 0 || anyTs) {
      const B = this._bloomRectData, ob = this.o.bloom;
      B.fill(0); B.set([W, H, vis.length, 0], 0);
      vis.forEach((v, i) => { B.set([v.px.x, v.px.y, v.px.w, v.px.h], 4 + i * 4); B.set([v.bloomThreshold ?? ob.threshold, v.bloomKnee ?? ob.knee, 0, 0], 4 + MAX_VP * 4 + i * 4); });
      d.queue.writeBuffer(this._bloomRectBuf, 0, B);
    }
    if (anyTs) for (let i = 0; i < this._tsViews.length; i++) full(P.bloomDown, this._bgTs[i], this._tsViews[i]);
    if (this.o.bloom.strength > 0) {
      for (let i = 0; i < nLv; i++) full(P.bloomDown, this._bgDown[i], this._bloomViews[i]);
      for (let i = nLv - 2; i >= 0; i--) {
        const p = enc.beginRenderPass({ colorAttachments: [{ view: this._bloomViews[i], loadOp: 'load', storeOp: 'store' }] });
        p.setPipeline(P.bloomUp); p.setBindGroup(0, this._bgUp[i]); p.draw(3); p.end();
      }
    }
    full(P.composite, this._bgComp, this.ctx.getCurrentTexture().createView());
  }
}

// ───────────────────────────── material packing ─────────────────────────────
export const MATERIAL_DEFAULTS = {
  color: '#CCCCCC', roughness: 0.5, metal: 0, clearcoat: 0, clearcoatRoughness: 0.06, specular: 1,
  emissive: [0, 0, 0], emissiveStrength: 1,
  transmission: 0, ior: 1.45, thickness: 1, refraction: 1, attenuationColor: [1, 1, 1], attenuationDistance: 1, scatter: 0.5, dispersion: 0,
  bands: null, bandSoftness: 0.05, bandRange: null, innerFaces: false,
  vertexColors: true, castShadow: true, receiveShadow: true, doubleSided: false,
};
function packMaterial(f, o, M, m, bounds) {
  const g = (k) => (m[k] ?? MATERIAL_DEFAULTS[k]);
  f.set(M, o); f.set(mat4.transpose(mat4.invert(M)), o + 16);
  const c = color(g('color')); f[o + 32] = c[0]; f[o + 33] = c[1]; f[o + 34] = c[2]; f[o + 35] = 1;
  f[o + 36] = Math.max(0.02, g('roughness')); f[o + 37] = g('metal'); f[o + 38] = g('clearcoat'); f[o + 39] = Math.max(0.02, g('clearcoatRoughness'));
  const e = color(g('emissive')), es = g('emissiveStrength'); f[o + 40] = e[0] * es; f[o + 41] = e[1] * es; f[o + 42] = e[2] * es; f[o + 43] = g('scatter');
  f[o + 44] = g('transmission'); f[o + 45] = Math.max(1.0001, g('ior')); f[o + 46] = g('thickness'); f[o + 47] = g('refraction');
  const a = color(g('attenuationColor')); f[o + 48] = a[0]; f[o + 49] = a[1]; f[o + 50] = a[2]; f[o + 51] = g('attenuationDistance');
  const bands = g('bands');
  for (let k = 0; k < 4; k++) f.set([0, 0, 0, 0], o + 52 + k * 4);
  if (bands && bands.length) {
    const n = Math.min(4, bands.length);
    for (let k = 0; k < n; k++) { const bc = color(bands[k].color); f.set([bc[0], bc[1], bc[2], bands[k].at ?? k / n], o + 52 + k * 4); }
    const br = g('bandRange') || [bounds.min[1], bounds.max[1]];
    f.set([n, g('bandSoftness'), br[0], br[1]], o + 68);
  } else f.set([0, 0, 0, 1], o + 68);
  f.set([g('vertexColors') ? 1 : 0, g('dispersion'), g('receiveShadow') ? 1 : 0, g('specular')], o + 72);
}
