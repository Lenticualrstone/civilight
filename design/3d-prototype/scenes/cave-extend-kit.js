// Civilight 3D prototype — small shared helpers for the EXTENDED closed worlds (caves, mine):
// scenes/crystal-cave-extended.js, underwater-cave-extended.js, cave-lake-extended.js, mine-extended.js.
//   caveCamera(o)          OrbitCamera options for a low, close camera at the block's yaw (square viewport)
//   eyeOf(cam)             world eye position of those options
//   wedge(cam, o)          (x0, z0, x1, z1) -> bool: does a plan rectangle touch the camera's view wedge (+ margin)
//   outlineItem(...)       dashed outline of the original 2.3 footprint (engine item, toggled with .visible)
//   tapper(fn)             pointer handler that calls fn(e, vp) for a short tap (never consumes the press)

import * as E from '../engine.js';

export const HW = 1.15, RR = 0.24;   // the block footprint: 2.3 square, corner radius 0.24

/** OrbitCamera options: target (world), the block's yaw, pitch (look-down), distance, fov (square viewport). */
export function caveCamera({ target, yaw = 0.62, pitch = 0.1, distance = 4.2, fov = 52, near = 0.03, far = 60 } = {}) {
  return { target: target.slice(), yaw, pitch, distance, fov, near, far, minPitch: -0.3, maxPitch: 1.2, minDistance: 1, maxDistance: 12 };
}
export function eyeOf(c) {
  const t = c.target, d = c.distance, p = c.pitch, y = c.yaw;
  return [t[0] + d * Math.cos(p) * Math.sin(y), t[1] + d * Math.sin(p), t[2] + d * Math.cos(p) * Math.cos(y)];
}

/**
 * Plan-view wedge test for culling extension geometry to what the camera can see. margin (radians) is added to the
 * horizontal half fov (square viewport: half fov = fov / 2), nearR keeps everything around the eye (low cameras
 * otherwise show holes at the bottom corners), always(x0, z0, x1, z1) forces a rectangle in (e.g. the block itself).
 */
export function wedge(cam, { margin = 0.35, nearR = 1.0, always = null } = {}) {
  const eye = eyeOf(cam);
  const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
  const half = (cam.fov * Math.PI) / 360 + margin, cosH = Math.cos(half);
  const inside = (x, z) => {
    const dx = x - eye[0], dz = z - eye[2], L = Math.hypot(dx, dz);
    if (L < nearR) return true;
    return (dx * fx + dz * fz) / L > cosH;
  };
  return (x0, z0, x1, z1) => {
    if (always && always(x0, z0, x1, z1)) return true;
    if (eye[0] >= x0 && eye[0] <= x1 && eye[2] >= z0 && eye[2] <= z1) return true;
    // corners, edge midpoints and centre
    for (let a = 0; a <= 2; a++) for (let b = 0; b <= 2; b++) if (inside(x0 + (x1 - x0) * a / 2, z0 + (z1 - z0) * b / 2)) return true;
    return false;
  };
}

/** Points along the rounded-square footprint outline (x, z, outward normal x, z, arc length). */
export function footprint(M = 480, hw = HW, r = RR) {
  const pts = [];
  const straight = 2 * (hw - r), arc = (Math.PI / 2) * r, per = 4 * (straight + arc);
  for (let k = 0; k < M; k++) {
    let s = (k / M) * per;
    const side = Math.floor(s / (straight + arc)); s -= side * (straight + arc);
    let lx, lz, nx, nz;
    if (s < straight) { lx = -(hw - r) + s; lz = hw; nx = 0; nz = 1; }
    else { const a = (s - straight) / r; lx = (hw - r) + Math.sin(a) * r; lz = (hw - r) + Math.cos(a) * r; nx = Math.sin(a); nz = Math.cos(a); }
    const ca = Math.cos(-side * Math.PI / 2), sa = Math.sin(-side * Math.PI / 2);
    pts.push([lx * ca - lz * sa, lz * ca + lx * sa, nx * ca - nz * sa, nz * ca + nx * sa, (k / M) * per]);
  }
  return { pts, per };
}

/**
 * Dashed outline of the original footprint as one engine item (emissive, no shadows), lying on the surfaces given by
 * heights(x, z) -> [y, ...] (world y; e.g. the floor and the ceiling), plus dashed verticals at the given corners.
 */
export function outlineItem(scene, heights, { corners = [], vertical = null, width = 0.012, dash = 0.09, color = '#FFF6E6' } = {}) {
  const P = [], N = [], C = [], I = [];
  const quad = (a, b, c, d, n) => { const o = P.length / 3; P.push(...a, ...b, ...c, ...d); for (let k = 0; k < 4; k++) { N.push(...n); C.push(1, 1, 1); } I.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  const { pts } = footprint(960);
  const M = pts.length;
  for (let k = 0; k < M; k++) {
    const [x, z, nx, nz, s] = pts[k], [x2, z2, nx2, nz2] = pts[(k + 1) % M];
    if (((s / dash) % 1) > 0.55) continue;
    const ys = heights(x, z), ys2 = heights(x2, z2);
    ys.forEach((y, i) => {
      const y2 = ys2[i], up = i === 0 ? 1 : -1, w = width;
      quad([x - nx * w, y, z - nz * w], [x + nx * w, y, z + nz * w], [x2 + nx2 * w, y2, z2 + nz2 * w], [x2 - nx2 * w, y2, z2 - nz2 * w], [0, up, 0]);
    });
  }
  for (const [x, z, y0, y1] of corners) {
    const n = [Math.SQRT1_2, 0, Math.SQRT1_2], t = [-Math.SQRT1_2 * width, 0, Math.SQRT1_2 * width];
    for (let y = y0; y < y1; y += dash) {
      const ya = y, yb = Math.min(y1, y + dash * 0.55);
      quad([x - t[0], ya, z - t[2]], [x + t[0], ya, z + t[2]], [x + t[0], yb, z + t[2]], [x - t[0], yb, z - t[2]], n);
    }
  }
  void vertical;
  const mesh = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array((P.length / 3) * 2), colors: new Float32Array(C), indices: new Uint32Array(I) };
  mesh.bounds = E.computeBounds(mesh.positions);
  return scene.add(mesh, { color, emissive: color, emissiveStrength: 2.2, roughness: 1, specular: 0, castShadow: false, receiveShadow: false, doubleSided: true });
}

/** Pointer handler: calls fn(e, vp) on a short, still tap. Returns false (the press is never consumed). */
export function tapper(fn) {
  let down = null;
  return (e, vp) => {
    if (e.type === 'pointerdown') down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
    else if (e.type === 'pointerup' && down && down.id === e.pointerId) {
      const ok = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8 && performance.now() - down.t < 450;
      down = null;
      if (ok) fn(e, vp);
    } else if (e.type === 'pointercancel') down = null;
    return false;
  };
}

/**
 * Plan grid for the heightfield caves (underwater cave, cave lake, mine), continuing the block's own N × N grid:
 * inside the footprint square the points are the block's (cell 2·hw / N, same triangle diagonals), outside the cells
 * grow by `grow` per cell up to neg / pos distances past the square (neg = [x, z] toward −, pos = [x, z] toward +).
 * Only cells for which keep(x0, z0, x1, z1) is true are kept, and only their vertices are stored. diag: 'alternate'
 * (the cave blocks' checkerboard diagonals) or 'fixed' (the mine's).
 * Returns the block's grid shape { gx, gz, ring: [], I, hw, hd, r, dx, N } (ring empty: no skirt).
 */
export function extGrid({ N, hw = HW, neg = [0.5, 0.5], pos = [3, 3], grow = 1.012, maxCell = 0.05, keep = () => true, diag = 'alternate' }) {
  const dx = (2 * hw) / N;
  const axis = (dn, dp) => {
    const a = [];
    for (let i = 0; i <= N; i++) a.push(-hw + i * dx);
    let s = dx, x = hw;
    while (x < hw + dp) { s = Math.min(maxCell, s * grow); x += s; a.push(x); }
    const b = [];
    s = dx; x = -hw;
    while (x > -hw - dn) { s = Math.min(maxCell, s * grow); x -= s; b.push(x); }
    return { v: b.reverse().concat(a), i0: b.length };
  };
  const AX = axis(neg[0], pos[0]), AZ = axis(neg[1], pos[1]);
  const xs = AX.v, zs = AZ.v, nx = xs.length, nz = zs.length;
  const id = new Int32Array(nx * nz).fill(-1);
  const gx = [], gz = [], I = [];
  const vid = (i, j) => { const q = j * nx + i; if (id[q] < 0) { id[q] = gx.length; gx.push(xs[i]); gz.push(zs[j]); } return id[q]; };
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    if (!keep(xs[i], zs[j], xs[i + 1], zs[j + 1])) continue;
    const a = vid(i, j), b = vid(i + 1, j), c = vid(i, j + 1), d = vid(i + 1, j + 1);
    // the block's alternating diagonal, counted from its own grid origin
    if (diag === 'fixed' || (((i - AX.i0) + (j - AZ.i0)) & 1)) I.push(a, b, d, a, d, c);
    else I.push(a, b, c, b, d, c);
  }
  return { gx: new Float32Array(gx), gz: new Float32Array(gz), ring: [], I: new Uint32Array(I), hw, hd: hw, r: RR, dx, N, nx, nz };
}

/** A face just in front of the lens (world space), facing the camera, for "the camera is inside the water" shaders. */
export function lensFace(cam, { dist = 0.06, margin = 1.35, flags = [0, 1, 0] } = {}) {
  const eye = eyeOf(cam), t = cam.target;
  const f = [t[0] - eye[0], t[1] - eye[1], t[2] - eye[2]], fl = Math.hypot(...f);
  f[0] /= fl; f[1] /= fl; f[2] /= fl;
  let r = [-f[2], 0, f[0]]; const rl = Math.hypot(...r); r = r.map((v) => v / rl);
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const h = dist * Math.tan((cam.fov * Math.PI) / 360) * margin;
  const c = [eye[0] + f[0] * dist, eye[1] + f[1] * dist, eye[2] + f[2] * dist];
  const P = [], N = [], U = [], C = [];
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    P.push(c[0] + (r[0] * a + u[0] * b) * h, c[1] + (r[1] * a + u[1] * b) * h, c[2] + (r[2] * a + u[2] * b) * h);
    N.push(-f[0], -f[1], -f[2]); U.push(0, 0); C.push(...flags);
  }
  // wound to face the camera (counter-clockwise seen from the eye)
  return { P, N, U, C, I: [0, 2, 1, 0, 3, 2], eye, f };
}
