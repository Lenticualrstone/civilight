// Civilight 3D prototype — helpers for the "extended" backgrounds of built worlds (lab, space station, cyber city):
// a camera-frustum culler, a fast transformed / culled mesh appender (mirror-safe winding), mirrored block tiling
// matrices and a dashed outline of the original block footprint (a plain emissive item, toggled with .visible).
//
// The idea for built worlds: the block's own content stays exactly as built by the block module (in the centre);
// the world continues with copies of the block's own generators' output (same geometry, colours, materials and glow
// shaders), placed on mirrored neighbour tiles, so every border is continuous (a mirror copy matches itself at the
// shared edge) and the surroundings have exactly the block's density. Copies are culled per triangle to the camera.

import * as E from '../engine.js';

const M4 = E.mat4;

/** Frustum test in clip space with a margin (NDC units beyond the edges). Returns fn(x, y, z) -> bool. */
export function frustumTest(camOpt, margin = 0.25, aspect = 1) {
  const cam = new E.OrbitCamera({ ...camOpt, mode: 'static', deviceTilt: false });
  const m = cam.matrices(aspect).viewProj;
  const k = 1 + margin;
  const clip = (x, y, z) => {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [(m[0] * x + m[4] * y + m[8] * z + m[12]), (m[1] * x + m[5] * y + m[9] * z + m[13]), w];
  };
  const inside = (x, y, z) => {
    const [cx, cy, w] = clip(x, y, z);
    if (w <= 1e-4) return false;
    return Math.abs(cx) <= k * w && Math.abs(cy) <= k * w;
  };
  return { inside, clip, viewProj: m, eye: cam.matrices(aspect).eye };
}

/**
 * Triangle filter for a frustum: keeps a triangle when any vertex or its centroid is inside (with margin), or when it
 * straddles the near side and is close to the eye (large ground quads under the camera).
 */
export function triKeeper(fr, nearR = 0) {
  return (ax, ay, az, bx, by, bz, cx, cy, cz) => {
    if (fr.inside(ax, ay, az) || fr.inside(bx, by, bz) || fr.inside(cx, cy, cz)) return true;
    if (fr.inside((ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3)) return true;
    if (nearR > 0) {
      const e = fr.eye, d2 = (x, y, z) => (x - e[0]) ** 2 + (y - e[1]) ** 2 + (z - e[2]) ** 2;
      if (Math.min(d2(ax, ay, az), d2(bx, by, bz), d2(cx, cy, cz)) < nearR * nearR) return true;
    }
    return false;
  };
}

/**
 * Append `mesh` transformed by M into a growable target {P, N, U, C, I arrays (plain JS)} keeping only triangles that
 * pass keep(...) (or all when keep is null). Normals are transformed with the normal matrix unless keepNormals (glow
 * meshes that encode data in normals); winding is flipped when det(M) < 0 so mirrored copies stay front-facing.
 * o: localKeep(x, y, z) — a filter on the triangle centroid in the mesh's own (template) coordinates; idOffset — added
 *    to normal.x when keepNormals (glow meshes keep a per-panel id there: copies get their own lit pattern).
 * Returns the number of vertices added.
 */
export function appendMesh(dst, mesh, M, keep = null, keepNormals = false, o = {}) {
  const localKeep = o.localKeep || null, idOffset = o.idOffset || 0;
  const P = mesh.positions, N = mesh.normals, Uv = mesh.uvs, C = mesh.colors, I = mesh.indices;
  const nv = P.length / 3;
  const tp = new Float32Array(nv * 3);
  const m = M;
  for (let i = 0; i < nv; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    tp[i * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
    tp[i * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    tp[i * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
  const det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
  const flip = det < 0;
  let nm = null;
  if (!keepNormals) nm = M4.transpose(M4.invert(M));
  const remap = new Int32Array(nv).fill(-1);
  let added = 0;
  const base = dst.P.length / 3;
  const take = (i) => {
    if (remap[i] >= 0) return remap[i];
    const id = base + added++;
    remap[i] = id;
    dst.P.push(tp[i * 3], tp[i * 3 + 1], tp[i * 3 + 2]);
    const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
    if (nm) {
      let a = nm[0] * nx + nm[4] * ny + nm[8] * nz, b = nm[1] * nx + nm[5] * ny + nm[9] * nz, c = nm[2] * nx + nm[6] * ny + nm[10] * nz;
      const l = Math.hypot(a, b, c) || 1; a /= l; b /= l; c /= l;
      dst.N.push(a, b, c);
    } else dst.N.push(nx + idOffset, ny, nz);
    dst.U.push(Uv ? Uv[i * 2] : 0, Uv ? Uv[i * 2 + 1] : 0);
    dst.C.push(C ? C[i * 3] : 1, C ? C[i * 3 + 1] : 1, C ? C[i * 3 + 2] : 1);
    return id;
  };
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    if (localKeep && !localKeep((P[a * 3] + P[b * 3] + P[c * 3]) / 3, (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1]) / 3, (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3)) continue;
    if (keep && !keep(tp[a * 3], tp[a * 3 + 1], tp[a * 3 + 2], tp[b * 3], tp[b * 3 + 1], tp[b * 3 + 2], tp[c * 3], tp[c * 3 + 1], tp[c * 3 + 2])) continue;
    const A = take(a), B = take(b), Cc = take(c);
    if (flip) dst.I.push(A, Cc, B); else dst.I.push(A, B, Cc);
  }
  return added;
}
export const newAcc = () => ({ P: [], N: [], U: [], C: [], I: [] });
export function accMesh(a) {
  const m = { positions: new Float32Array(a.P), normals: new Float32Array(a.N), uvs: new Float32Array(a.U), colors: new Float32Array(a.C), indices: new Uint32Array(a.I) };
  m.bounds = a.P.length ? E.computeBounds(m.positions) : { min: [0, 0, 0], max: [0, 0, 0] };
  return m;
}
/** Append an accumulator's content into a lab-style Batch (fields P, N, U, C typed and grown by ensure(), I plain). */
export function accIntoBatch(Bt, a) {
  const n = a.P.length / 3;
  if (!n) return;
  Bt.ensure(n);
  const b = Bt.n;
  Bt.P.set(a.P, b * 3); Bt.N.set(a.N, b * 3); Bt.U.set(a.U, b * 2); Bt.C.set(a.C, b * 3);
  for (let k = 0; k < a.I.length; k++) Bt.I.push(a.I[k] + b);
  Bt.n += n;
}

/**
 * Mirrored tiling of a square block of side `size` centred at the origin: tile (i, j) is the block mirrored in x when i
 * is odd and in z when j is odd, then moved to (i·size, j·size). Neighbouring tiles agree on every shared edge.
 */
export function tileMatrix(i, j, size) {
  const sx = (i & 1) ? -1 : 1, sz = (j & 1) ? -1 : 1;
  return new Float32Array([sx, 0, 0, 0, 0, 1, 0, 0, 0, 0, sz, 0, i * size, 0, j * size, 1]);
}
/** Fold a world coordinate into the central tile of the mirrored tiling (inverse of tileMatrix). */
export function fold(x, size) {
  const i = Math.round(x / size), l = x - i * size;
  return (i & 1) ? -l : l;
}

/** Rounded-square signed distance (block footprint). */
export function rrSdf(x, z, hw, hd, r) {
  const qx = Math.abs(x) - (hw - r), qz = Math.abs(z) - (hd - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}

/**
 * Dashed outline of the original footprint: a thin glowing ribbon of dashes at height y(x, z), as a mesh for an
 * emissive item ({ color: '#FFFFFF', emissive: '#FFF6E6', emissiveStrength: 2.2, castShadow: false, receiveShadow: false }).
 */
export function outlineMesh({ hw = 1.15, r = 0.24, y = () => 0, width = 0.012, dash = 0.09, lift = 0.004 } = {}) {
  const P = [], N = [], U = [], C = [], I = [];
  const straight = 2 * (hw - r), arc = (Math.PI / 2) * r, per = 4 * (straight + arc);
  const at = (s) => {
    s = ((s % per) + per) % per;
    const side = Math.floor(s / (straight + arc)); s -= side * (straight + arc);
    let lx, lz, nx, nz;
    if (s < straight) { lx = -(hw - r) + s; lz = hw; nx = 0; nz = 1; }
    else { const a = (s - straight) / r; lx = (hw - r) + Math.sin(a) * r; lz = (hw - r) + Math.cos(a) * r; nx = Math.sin(a); nz = Math.cos(a); }
    const ca = Math.cos(-side * Math.PI / 2), sa = Math.sin(-side * Math.PI / 2);
    return [lx * ca - lz * sa, lz * ca + lx * sa, nx * ca - nz * sa, nz * ca + nx * sa];
  };
  const nD = Math.round(per / dash);
  const step = per / nD;
  for (let k = 0; k < nD; k++) {
    const s0 = k * step, s1 = s0 + step * 0.55, SUB = 4, b = P.length / 3;
    for (let q = 0; q <= SUB; q++) {
      const [x, z, nx, nz] = at(s0 + (s1 - s0) * q / SUB);
      for (const o of [-1, 1]) {
        const px = x + nx * width * 0.5 * o, pz = z + nz * width * 0.5 * o;
        P.push(px, y(px, pz) + lift, pz); N.push(0, 1, 0); U.push(0, 0); C.push(1, 1, 1);
      }
    }
    for (let q = 0; q < SUB; q++) {
      const a = b + q * 2;
      I.push(a, a + 2, a + 3, a, a + 3, a + 1);
    }
  }
  // make the ribbon face up
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, bb = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[bb] - P[a], uz = P[bb + 2] - P[a + 2], vx = P[c] - P[a], vz = P[c + 2] - P[a + 2];
    if (uz * vx - ux * vz < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
  const m = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U), colors: new Float32Array(C), indices: new Uint32Array(I) };
  m.bounds = E.computeBounds(m.positions);
  return m;
}
export const OUTLINE_MAT = { color: '#FFFFFF', emissive: '#FFF4E0', emissiveStrength: 2.4, castShadow: false, receiveShadow: false, doubleSided: true };
