// 피스톨 — character prop preset for the Civilight 3D prototype.
// An antique flintlock pistol: walnut full-stock lofted along one curve (forestock → lock panel → wrist → curved grip
// → bulbous butt), octagon-to-round steel barrel with engraved scroll bands and a dark bore, a steel flintlock
// (lock plate, goose-neck cock with flint, frizzen, pan, spring, screws), brass furniture (trigger guard, butt cap,
// nose cap, side plate, ramrod pipes, front sight) and a wooden ramrod.
// No plinth: the pistol floats a little above an unseen floor and casts a soft contact shadow. Slow turntable;
// the pointer tilt comes from the camera ('tilt' mode), as in the tophat preset.
//
// Engraving and wood grain are baked into vertex colours on dense meshes (no custom WGSL, no textures):
// vertex colours multiply the material colour, so the brass colour can change at run time without rebuilding.
//
// Usage:
//   const gun = createPistol(engine, scene, { metalColor: '#D4AF6A' });
//   scene.update = (t, dt) => gun.update(t, dt);   // set automatically if scene.update was empty
//   gun.setMetalColor('#D9DCE0'); gun.dispose();

import * as E from '../engine.js';

// ── look constants ──
export const PISTOL_LOOK = {
  metalColor: '#D4AF6A',     // brass furniture (trigger guard, butt cap, nose cap, side plate, pipes, sight)
  steel: '#A9AEB4',          // barrel and lock (polished steel F0, sRGB)
  steelRoughness: 0.28,
  brassRoughness: 0.3,
  woodLight: '#9A6438',      // walnut, light figure (sRGB)
  woodDark: '#3E1F10',       // walnut, dark figure (sRGB)
  woodRoughness: 0.42,
  woodClearcoat: 0.55,       // oil / varnish film
  engrave: 0.7,              // groove darkening (0..1)
  spin: 0.32,                // turntable speed (rad/s)
  hover: 0.14,               // gap between the lowest point and the floor (world units)
  scale: 1.1,                // overall size (pistol length ≈ 2.0)
};

// ── small helpers ──
const sat = (x) => Math.max(0, Math.min(1, x));
const ss = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const smin = (a, b, k) => { const h = sat(0.5 + 0.5 * (b - a) / k); return lerp(b, a, h) - k * h * (1 - h); };
const TAU = Math.PI * 2;
const nz = E.makeNoise(4127);
const M4 = E.mat4;

/** Flip every triangle whose geometric normal disagrees with its vertex normals (CCW outside). */
function fixWinding(m) {
  const P = m.positions, N = m.normals, I = m.indices;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    const g = E.vec3.cross(e1, e2);
    const s = g[0] * (N[a] + N[b] + N[c]) + g[1] * (N[a + 1] + N[b + 1] + N[c + 1]) + g[2] * (N[a + 2] + N[b + 2] + N[c + 2]);
    if (s < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
  return m;
}
/** Merge meshes without spreading large arrays into push(). */
function merge(list) {
  let nv = 0, ni = 0;
  for (const m of list) { nv += m.positions.length / 3; ni += m.indices.length; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), UV = new Float32Array(nv * 2), C = new Float32Array(nv * 3), I = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const m of list) {
    P.set(m.positions, ov * 3); N.set(m.normals, ov * 3); UV.set(m.uvs, ov * 2); C.set(m.colors, ov * 3);
    for (let k = 0; k < m.indices.length; k++) I[oi + k] = m.indices[k] + ov;
    ov += m.positions.length / 3; oi += m.indices.length;
  }
  return { positions: P, normals: N, uvs: UV, colors: C, indices: I, bounds: E.computeBounds(P) };
}
function buildMesh(P, N, UV, C, I) {
  const m = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(UV), colors: new Float32Array(C), indices: new Uint32Array(I) };
  fixWinding(m);
  m.bounds = E.computeBounds(m.positions);
  return m;
}
const T = (m, mat) => E.transformMesh(m, mat);
const at = (p, m = M4.identity()) => M4.multiply(M4.translation(p), m);

// ── engraving: scroll vine with curls, on a flat band (s along, v across −1..1) ──
function vineFlat(s, v, wavelength = 0.075) {
  const k = TAU / wavelength;
  const w = 0.55 * Math.sin(s * k);
  let g = 1 - ss(0.07, 0.15, Math.abs(v - w));
  const q = s * k / Math.PI - 0.5, cell = Math.round(q);
  const sgn = (((cell % 2) + 2) % 2) === 0 ? 1 : -1;       // sin at the crest of this half wave
  const vc = sgn * 0.2, rho = Math.hypot((q - cell) * 0.9, v - vc);
  g = Math.max(g, (1 - ss(0.035, 0.08, Math.abs(rho - 0.19))) * (1 - ss(0.25, 0.3, rho)));
  g = Math.max(g, 1 - ss(0.03, 0.07, rho));                 // curl eye
  return g;
}
const border = (v) => 1 - ss(0.04, 0.09, Math.abs(Math.abs(v) - 0.84));
const cross = (s, edge) => 1 - ss(0.0018, 0.0042, Math.abs(s - edge));
/** Engraving on a round surface: N vine bands around, s along. Returns groove amount 0..1. */
function vineCyl(s, theta, N, wavelength) {
  const seg = TAU / N, a = ((theta % seg) + seg) % seg, v = (a / seg) * 2 - 1;
  return Math.max(vineFlat(s, v, wavelength), 0.8 * border(v));
}
const groove = (g, look) => { const f = 1 - look.engrave * sat(g); return [f, f, f]; };

// ── wood grain (linear rgb), s along the stock, theta around it ──
function woodColor(s, theta, look, salt = 0) {
  const cx = Math.cos(theta), sy = Math.sin(theta);
  const g = nz.fbm3(cx * 1.3 + salt, sy * 1.3, s * 1.1, { octaves: 4 });
  const rings = 0.5 + 0.5 * Math.sin((cx * 0.8 + sy * 0.35) * 22 + g * 6 + s * 1.5);
  const pores = nz.value3(cx * 60 + salt, sy * 60, s * 4);
  const t = sat(0.42 + 0.38 * (rings * rings - 0.3) + 0.25 * g + 0.07 * pores);
  const k = look._wood || (look._wood = [E.color(look.woodDark), E.color(look.woodLight)]);
  return lerp3(k[0], k[1], t);
}

// ── stock centre line (pistol space: muzzle toward +x, y up, lock on the +z side) ──
const CTRL = [[0.82, 0.02], [0.30, 0.012], [-0.05, 0.0], [-0.30, -0.015], [-0.47, -0.065], [-0.60, -0.16], [-0.71, -0.31], [-0.79, -0.47], [-0.83, -0.57]].map(([x, y]) => [x, y, 0]);
const PER = 60, NS = PER * (CTRL.length - 1);     // dense samples; control point k sits at index PER*k ("c" = index / PER)
const R_KEYS = [[0, 0.040], [0.3, 0.043], [1, 0.046], [2, 0.058], [2.4, 0.074], [3, 0.078], [3.5, 0.070], [4, 0.060], [5, 0.068], [6, 0.088], [7, 0.104], [7.6, 0.112], [8, 0.112]];
const zf = (c) => (c < 1.3 ? 1 : c < 2.3 ? lerp(1, 0.6, ss(1.3, 2.3, c)) : 0.6 + 0.08 * ss(5, 7.5, c));   // width / height
const panel = (c) => ss(1.7, 1.95, c) * (1 - ss(3.5, 3.75, c));   // flat lock / side-plate panel
const PANEL_Z = 0.045;

function stockPath() {
  const pts = E.catmullRom(CTRL, NS, false);
  const arc = [0];
  for (let i = 1; i < pts.length; i++) arc.push(arc[i - 1] + E.vec3.len(E.vec3.sub(pts[i], pts[i - 1])));
  const L = arc[arc.length - 1];
  const tan = pts.map((_, i) => E.vec3.norm(E.vec3.sub(pts[Math.min(NS, i + 1)], pts[Math.max(0, i - 1)])));
  const DOME = 0.05;
  const rad = pts.map((_, i) => {
    const c = i / PER;
    let k = 0; while (k < R_KEYS.length - 2 && R_KEYS[k + 1][0] <= c) k++;
    const [c0, r0] = R_KEYS[k], [c1, r1] = R_KEYS[k + 1];
    let r = lerp(r0, r1, ss(0, 1, (c - c0) / (c1 - c0)));
    const e = (arc[i] - (L - DOME)) / DOME;                 // rounded butt end
    if (e > 0) r *= Math.sqrt(Math.max(0, 1 - e * e));
    return r;
  });
  rad[NS] = 0;
  /** surface point in the z = 0 plane: side +1 = underside (toward the trigger), −1 = top. */
  const surf = (c, side = 1, off = 0) => {
    const i = Math.max(0, Math.min(NS, Math.round(c * PER))), t = tan[i], n = [-t[1] * side, t[0] * side];
    const d = rad[i] + off;
    return [pts[i][0] + n[0] * d, pts[i][1] + n[1] * d, 0];
  };
  return { pts, arc, L, tan, rad, surf };
}

/** Radius function for E.loft that reproduces rad[] at the loft's own rows (same points, same arc length). */
function radiusFn(arcU, rad) {
  return (u) => {
    let lo = 0, hi = arcU.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (arcU[mid] <= u) lo = mid; else hi = mid; }
    const t = (u - arcU[lo]) / Math.max(1e-9, arcU[hi] - arcU[lo]);
    return lerp(rad[lo], rad[hi], sat(t));
  };
}

/** Loft along path rows [i0, i1] of the stock path, then shape (width, flat panel), recolour and renormal. */
function stockLoft(SP, i0, i1, { R = 56, radius = (r) => r, flatten = true, color }) {
  const pts = SP.pts.slice(i0, i1 + 1), rad = SP.rad.slice(i0, i1 + 1).map((r, k) => (SP.rad[i0 + k] > 0 ? radius(r) : 0));
  const arc0 = SP.arc[i0], len = SP.arc[i1] - arc0;
  const arcU = pts.map((_, k) => (SP.arc[i0 + k] - arc0) / len);
  const n = pts.length;
  const m = E.loft(pts, { radius: radiusFn(arcU, rad), radialSegments: R, segments: n - 1 });
  const P = m.positions, C = m.colors, body = n * (R + 1);
  const shapeZ = (z, c) => {
    z *= zf(c);
    const w = flatten ? panel(c) : 0;
    if (w > 0) { const a = Math.abs(z); z = Math.sign(z) * lerp(a, smin(a, PANEL_Z, 0.006), w); }
    return z;
  };
  for (let i = 0; i < n; i++) {
    const c = (i0 + i) / PER, s = SP.arc[i0 + i] - arc0;
    for (let j = 0; j <= R; j++) {
      const v = i * (R + 1) + j;
      P[v * 3 + 2] = shapeZ(P[v * 3 + 2], c);
      const col = color(s, (j / R) * TAU, i, c);
      C[v * 3] = col[0]; C[v * 3 + 1] = col[1]; C[v * 3 + 2] = col[2];
    }
  }
  // end caps (loft adds them only where the radius is > 0): shape like their end row
  const pa = pts[0], pb = pts[n - 1];
  for (let v = body; v < P.length / 3; v++) {
    const da = Math.hypot(P[v * 3] - pa[0], P[v * 3 + 1] - pa[1]), db = Math.hypot(P[v * 3] - pb[0], P[v * 3 + 1] - pb[1]);
    const first = da <= db, c = (first ? i0 : i1) / PER;
    P[v * 3 + 2] = shapeZ(P[v * 3 + 2], c);
    const col = color(first ? 0 : len, 0, first ? 0 : n - 1, c);
    C[v * 3] = col[0]; C[v * 3 + 1] = col[1]; C[v * 3 + 2] = col[2];
  }
  E.computeNormals(m);
  const N = m.normals;
  for (let i = 0; i < n; i++) {
    const a = i * (R + 1) * 3, b = (i * (R + 1) + R) * 3;
    if (rad[i] <= 0) {        // pole: point the whole ring along the path, outward
      const t = SP.tan[i0 + i], sg = i === 0 ? -1 : 1;
      for (let j = 0; j <= R; j++) { const o = (i * (R + 1) + j) * 3; N[o] = t[0] * sg; N[o + 1] = t[1] * sg; N[o + 2] = t[2] * sg; }
      continue;
    }
    const s = [N[a] + N[b], N[a + 1] + N[b + 1], N[a + 2] + N[b + 2]], l = Math.hypot(...s) || 1;
    for (let k = 0; k < 3; k++) N[a + k] = N[b + k] = s[k] / l;
  }
  m.bounds = E.computeBounds(P);
  return m;
}

// ── barrel ──
const BY = 0.07, BR0 = -0.24, OCT1 = 0.18, MUZ = 0.98;

/** Octagonal breech, flat on top, engraved scroll bands. Built along +x, faceted (hard normals). */
function octagonBreech(look) {
  const S = 8, COLS = 40, ROWS = 200, P = [], N = [], UV = [], C = [], I = [];
  const apo = (t) => lerp(0.047, 0.045, t);
  const zonesA = [-0.232, -0.07], zonesB = [0.05, 0.172];
  const eng = (x, v) => {
    let g = 0.45 * (1 - ss(0.04, 0.08, 1 - Math.abs(v)));                  // fine line along every facet edge
    for (const [a, b] of [zonesA, zonesB]) {
      if (x >= a - 0.004 && x <= b + 0.004) {
        g = Math.max(g, cross(x, a), cross(x, b));
        if (x > a + 0.004 && x < b - 0.004) g = Math.max(g, vineFlat(x - a, v * 1.15, 0.07), border(v));
      }
    }
    return groove(g, look);
  };
  for (let k = 0; k < S; k++) {
    const am = (k / S) * TAU, a0 = am - Math.PI / S, a1 = am + Math.PI / S, base = P.length / 3;
    for (let i = 0; i <= ROWS; i++) {
      const t = i / ROWS, x = lerp(BR0, OCT1, t), Rc = apo(t) / Math.cos(Math.PI / S);
      const c0 = [Rc * Math.cos(a0), Rc * Math.sin(a0)], c1 = [Rc * Math.cos(a1), Rc * Math.sin(a1)];
      for (let j = 0; j <= COLS; j++) {
        const f = j / COLS, y = lerp(c0[0], c1[0], f), z = lerp(c0[1], c1[1], f);
        P.push(x, BY + y, z); N.push(0, Math.cos(am), Math.sin(am)); UV.push(f, t);
        C.push(...eng(x, f * 2 - 1));
      }
    }
    for (let i = 0; i < ROWS; i++) for (let j = 0; j < COLS; j++) {
      const q = base + i * (COLS + 1) + j, q2 = q + COLS + 1;
      I.push(q, q + 1, q2 + 1, q, q2 + 1, q2);
    }
  }
  for (const [x, nx, t] of [[BR0, -1, 0], [OCT1, 1, 1]]) {      // end caps
    const Rc = apo(t) / Math.cos(Math.PI / S), c = P.length / 3;
    P.push(x, BY, 0); N.push(nx, 0, 0); UV.push(0.5, 0.5); C.push(1, 1, 1);
    for (let k = 0; k <= S; k++) {
      const a = (k / S) * TAU - Math.PI / S;
      P.push(x, BY + Rc * Math.cos(a), Rc * Math.sin(a)); N.push(nx, 0, 0); UV.push(0, 0); C.push(1, 1, 1);
    }
    for (let k = 0; k < S; k++) I.push(c, c + 1 + k, c + 2 + k);
  }
  return buildMesh(P, N, UV, C, I);
}

/** Round barrel (lathe along +y, then turned to +x): transition moulding, taper, muzzle swell, ring, dark bore. */
function roundBarrel(look) {
  const L = MUZ - OCT1, p = [[0, -0.004], [0.040, -0.004], [0.052, -0.002], [0.052, 0.012], [0.047, 0.016], [0.047, 0.022], [0.041, 0.026]];
  const rTaper = (s) => 0.041 - 0.006 * (s - 0.026) / 0.674;
  const zones = [[0.032, 0.13], [0.62, 0.765]];
  const inZone = (s) => zones.some(([a, b]) => s > a - 0.01 && s < b + 0.01);
  for (let s = 0.029; s < 0.70;) { p.push([rTaper(s), s]); s += inZone(s) ? 0.0015 : 0.006; }
  for (let k = 0; k <= 46; k++) { const s = 0.70 + 0.07 * (k / 46); p.push([lerp(rTaper(0.70), 0.040, ss(0, 1, k / 12)), s]); }
  p.push([0.044, 0.774], [0.044, 0.788], [0.040, 0.792], [0.040, L], [0.040, L], [0.018, L], [0.018, L], [0.018, L - 0.12], [0, L - 0.12]);
  const m = E.lathe(p, {
    segments: 384,
    color: (pos) => {
      const s = pos[1], r = Math.hypot(pos[0], pos[2]), th = Math.atan2(pos[2], pos[0]);
      if (r < 0.0186 && s > L - 0.125) return [0.02, 0.02, 0.022];          // bore
      if (r > 0.0186 && s >= L - 0.0005 && r < 0.0205) return [0.25, 0.25, 0.25]; // muzzle crown edge
      let g = 0;
      for (const [a, b] of zones) {
        if (s >= a - 0.004 && s <= b + 0.004) {
          g = Math.max(g, cross(s, a), cross(s, b));
          if (s > a + 0.004 && s < b - 0.004) g = Math.max(g, vineCyl(s - a, th + Math.PI / 4, 4, 0.06));
        }
      }
      return groove(g, look);
    },
  });
  return T(m, at([OCT1, BY, 0], M4.rotZ(-Math.PI / 2)));   // lathe +y → +x
}

// ── assorted small parts ──
const lathe = (profile, segs, mat, color) => T(E.lathe(profile, { segments: segs, color }), mat);
function screwHead(r = 0.009, slot = 0) {
  const prof = [[0, 0], [r, 0], [r, r * 0.25], [r * 0.8, r * 0.52], [r * 0.45, r * 0.64], [0, r * 0.66]];
  return E.lathe(prof, {
    segments: 32,
    color: (q) => { const a = slot, d = Math.abs(q[0] * Math.sin(a) - q[2] * Math.cos(a)); return d < r * 0.14 && q[1] > r * 0.3 ? [0.12, 0.12, 0.12] : [1, 1, 1]; },
  });
}
const toZ = (m, p, out = 1) => T(m, at(p, M4.rotX(out * Math.PI / 2)));    // lathe +y → ±z
function extrudeAt(shape, depth, bevel, z) {
  return T(E.extrude(shape, { depth, bevel, bevelSegments: 3, sharpAngle: 50 }), M4.translation([0, 0, z]));
}

/** Steel lock on the +z side; returns { steel: [meshes], flint }. */
function lockParts() {
  const steel = [];
  // lock plate: banana shape with a drooping tail, inlet into the flat panel
  let plate = [[0.0, 0.017], [-0.015, 0.035], [-0.07, 0.041], [-0.17, 0.041], [-0.26, 0.035], [-0.32, 0.023], [-0.36, 0.005], [-0.32, -0.007], [-0.24, -0.025], [-0.15, -0.033], [-0.06, -0.031], [-0.012, -0.017], [0.002, 0.0]];
  plate = plate.map(([x, y]) => [x, y + 0.06 * Math.min(0, x + 0.15)]);
  steel.push(extrudeAt(plate, 0.020, 0.0035, 0.045));   // outer face z ≈ 0.055, inner sunk into the stock
  // cock (goose neck + lower jaw), upper jaw, jaw screw, tumbler boss, pivot screw
  const cock = [[-0.300, -0.018], [-0.262, -0.014], [-0.250, 0.005], [-0.258, 0.030], [-0.252, 0.055], [-0.238, 0.072], [-0.226, 0.080], [-0.234, 0.090], [-0.272, 0.090], [-0.284, 0.077], [-0.288, 0.050], [-0.300, 0.030], [-0.322, 0.022], [-0.334, 0.010], [-0.320, -0.001], [-0.310, -0.012]];
  steel.push(extrudeAt(cock, 0.016, 0.004, 0.063));
  steel.push(extrudeAt([[-0.276, 0.110], [-0.234, 0.110], [-0.229, 0.118], [-0.272, 0.124], [-0.282, 0.117]], 0.016, 0.004, 0.063));
  steel.push(lathe([[0, 0.078], [0.0042, 0.078], [0.0042, 0.136], [0.008, 0.136], [0.008, 0.146], [0.006, 0.150], [0, 0.151]], 24, M4.translation([-0.262, 0, 0.063])));
  steel.push(toZ(E.lathe([[0, 0], [0.019, 0], [0.019, 0.012], [0, 0.012]], { segments: 40 }), [-0.285, 0.0, 0.054]));
  steel.push(toZ(screwHead(0.0095, 0.6), [-0.285, 0.0, 0.0705]));
  // frizzen (pan cover + striking face), pan, frizzen spring, frizzen pivot screw
  const frizzen = [[-0.150, 0.050], [-0.138, 0.044], [-0.132, 0.054], [-0.148, 0.063], [-0.196, 0.063], [-0.199, 0.10], [-0.193, 0.132], [-0.200, 0.141], [-0.212, 0.137], [-0.218, 0.10], [-0.220, 0.058], [-0.214, 0.050]];
  steel.push(extrudeAt(frizzen, 0.018, 0.004, 0.068));
  steel.push(T(E.roundedBox({ width: 0.052, height: 0.012, depth: 0.026, radius: 0.004, segments: 4, inner: 2 }), M4.translation([-0.19, 0.043, 0.06])));
  steel.push(T(E.tube([[-0.142, 0.036, 0], [-0.10, 0.030, 0], [-0.055, 0.014, 0], [-0.09, 0.004, 0], [-0.13, 0.010, 0]], 0.0055, { radialSegments: 12, segments: 48 }), M4.multiply(M4.translation([0, 0, 0.059]), M4.scaling([1, 1, 0.8]))));
  steel.push(toZ(screwHead(0.0075, 1.2), [-0.139, 0.049, 0.0765]));
  steel.push(toZ(screwHead(0.0065, 0.2), [-0.045, 0.012, 0.055]));
  // flint: a dark, slightly glossy chip in the jaws, pointing at the frizzen face
  const flint = T(E.roundedBox({ width: 0.04, height: 0.017, depth: 0.022, radius: 0.004, segments: 3, inner: 2 }), at([-0.242, 0.100, 0.063], M4.rotZ(-0.12)));
  return { steel, flint };
}

let _meshes = null;
function meshes(look) {
  if (_meshes) return _meshes;
  const SP = stockPath();
  const wood = [], steel = [], brass = [];
  // stock (whole curve), walnut grain
  wood.push(stockLoft(SP, 0, NS, { R: 112, color: (s, th) => woodColor(s, th, look) }));
  // ramrod (darker wood) with brass tip and two pipes
  wood.push(E.tube([[-0.05, -0.03, 0], [0.4, -0.03, 0], [0.885, -0.03, 0]], 0.0105, {
    radialSegments: 16, segments: 40,
    color: (q) => lerp3(E.color(look.woodDark), E.color(look.woodLight), 0.25 + 0.12 * Math.sin(q[0] * 40 + Math.atan2(q[2], q[1] + 0.03) * 2)),
  }));
  brass.push(lathe([[0, 0], [0.0125, 0], [0.0125, 0.024], [0.0105, 0.03], [0.006, 0.034], [0, 0.035]], 24, at([0.875, -0.03, 0], M4.rotZ(-Math.PI / 2))));
  for (const x of [0.40, 0.68]) brass.push(lathe([[0.0095, -0.013], [0.0145, -0.013], [0.0158, -0.008], [0.0158, 0.008], [0.0145, 0.013], [0.0095, 0.013]], 32, at([x, -0.03, 0], M4.rotZ(-Math.PI / 2))));
  // barrel
  steel.push(octagonBreech(look), roundBarrel(look));
  steel.push(T(E.roundedBox({ width: 0.022, height: 0.012, depth: 0.0055, radius: 0.0025, segments: 3, inner: 2 }), M4.translation([0.935, BY + 0.0415, 0])));
  // breech tang along the wrist top
  const tang = [[BR0 + 0.01, BY + 0.01, 0], SP.surf(3.15, -1, -0.004), SP.surf(3.45, -1, -0.004), SP.surf(3.75, -1, -0.005)];
  steel.push(T(E.loft(tang, { radius: (u) => lerp(0.013, 0.007, u), radialSegments: 16, segments: 32 }), M4.scaling([1, 1, 1.3])));
  { // tang screw, facing up through the tang
    const p = SP.surf(3.4, -1, 0.0055);
    steel.push(lathe([[0, -0.004], [0.006, -0.004], [0.006, 0.0008], [0.0045, 0.002], [0, 0.0025]], 24, at(p)));
  }
  // lock (+z) and side plate (−z, brass) with two lock screws
  const lock = lockParts();
  steel.push(...lock.steel);
  const side = [[-0.04, 0.0], [-0.08, 0.018], [-0.16, 0.020], [-0.24, 0.012], [-0.32, 0.016], [-0.37, 0.002], [-0.33, -0.014], [-0.24, -0.012], [-0.16, -0.018], [-0.08, -0.014]];
  brass.push(extrudeAt(side.map(([x, y]) => [x, y + 0.06 * Math.min(0, x + 0.15)]), 0.016, 0.0028, -0.043));   // outer face z ≈ −0.051
  brass.push(toZ(screwHead(0.0085, 0.3), [-0.10, 0.003, -0.0505], -1), toZ(screwHead(0.0085, 1.1), [-0.30, 0.003, -0.0505], -1));
  // trigger guard (flat brass strap): front finial along the underside, bow, rear tang up the grip
  const g = [];
  for (let c = 1.85; c <= 4.6001; c += 0.1) {
    const bow = c > 2.3 && c < 3.6 ? 0.095 * Math.pow(Math.sin(Math.PI * (c - 2.3) / 1.3), 0.8) : 0;
    g.push(SP.surf(c, 1, bow - 0.0025));
  }
  const guard = E.loft(g, {
    radius: (u) => 0.0055 * (u < 0.04 ? lerp(0.5, 1, u / 0.04) : u > 0.96 ? lerp(1, 0.5, (u - 0.96) / 0.04) : 1),
    radialSegments: 48, segments: 220,
  });
  { // engrave the guard: a vine on the outer face of the bow
    const P = guard.positions, C = guard.colors, U = guard.uvs;
    for (let v = 0; v < P.length / 3; v++) {
      const u = U[v * 2 + 1], th = U[v * 2] * TAU;
      const on = ss(0.18, 0.24, u) * (1 - ss(0.62, 0.68, u));
      const gg = on * Math.max(vineCyl(u * 0.9, th, 2, 0.06), 0);
      const col = groove(gg * 0.8, look);
      C[v * 3] = col[0]; C[v * 3 + 1] = col[1]; C[v * 3 + 2] = col[2];
    }
  }
  brass.push(T(guard, M4.scaling([1, 1, 1.6])));
  // trigger (steel), curved back toward the grip
  const trig = [SP.surf(2.85, 1, -0.01), SP.surf(2.83, 1, 0.03), SP.surf(2.9, 1, 0.058), SP.surf(3.02, 1, 0.074)];
  steel.push(T(E.loft(trig, { radius: (u) => lerp(0.0075, 0.005, u), radialSegments: 14, segments: 32 }), M4.scaling([1, 1, 0.75])));
  // butt cap and nose cap (brass), same curve as the stock, a hair larger
  const capEng = (s, th) => {
    let gg = Math.max(cross(s, 0.006), cross(s, 0.0095));
    if (s > 0.013 && s < 0.05) gg = Math.max(gg, vineCyl(s - 0.013, th, 6, 0.05));
    return groove(gg, look);
  };
  brass.push(stockLoft(SP, Math.round(7.45 * PER), NS, { R: 192, radius: (r) => r * 1.03 + 0.003, flatten: false, color: capEng }));
  brass.push(stockLoft(SP, 0, Math.round(0.2 * PER), { R: 48, radius: (r) => r * 1.06 + 0.003, flatten: false, color: () => [1, 1, 1] }));

  // centre the pistol on its turntable axis and lift it so the lowest point hovers above the floor (y = 0)
  const S = look.scale;
  const parts = { wood: merge(wood), steel: merge(steel), brass: merge(brass), flint: lock.flint };
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const m of Object.values(parts)) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], m.bounds.min[k]); mx[k] = Math.max(mx[k], m.bounds.max[k]); }
  const cx = (mn[0] + mx[0]) / 2;
  const place = M4.multiply(M4.translation([-cx * S, -mn[1] * S + look.hover, 0]), M4.scaling([S, S, S]));
  for (const k of Object.keys(parts)) parts[k] = T(parts[k], place);
  parts.floor = E.plane({ width: 240, depth: 240 });
  parts.height = (mx[1] - mn[1]) * S + look.hover;
  _meshes = parts;
  return parts;
}

/**
 * Add the 피스톨 prop (no plinth; optional floor + environment) to a scene.
 * opts: metalColor (brass furniture, '#hex'), position [x,y,z] of the floor point under the pistol,
 *       floor = true, environment = true, phase (initial turntable angle), look = {} (overrides PISTOL_LOOK).
 * Returns { update(t, dt), setMetalColor(hex), dispose(), items, height, ready: Promise<true> }.
 * Note: geometry is built once per page with the first look; later `look` overrides change materials only.
 */
export function createPistol(engine, scene, opts = {}) {
  const look = { ...PISTOL_LOOK, ...(opts.look || {}) };
  const base = opts.position || [0, 0, 0];
  const M = meshes(look);
  let metalColor = opts.metalColor || look.metalColor;

  if (opts.environment !== false) {
    scene.setEnvironment({ skyTop: '#06182C', skyHorizon: '#2C4762', ground: '#08131F', softbox: 1.45, fog: 0.05, fogColor: '#13283F' });
  }
  const items = {};
  const all = [];
  if (opts.floor !== false) all.push(items.floor = scene.add(M.floor, { color: '#0C1A2A', roughness: 0.92, castShadow: false }, { position: [...base] }));
  const pos = [base[0], base[1], base[2]];
  items.wood = scene.add(M.wood, { color: '#FFFFFF', roughness: look.woodRoughness, clearcoat: look.woodClearcoat, clearcoatRoughness: 0.12, specular: 0.5 }, { position: [...pos] });
  items.steel = scene.add(M.steel, { color: look.steel, metal: 1, roughness: look.steelRoughness }, { position: [...pos] });
  items.brass = scene.add(M.brass, { color: metalColor, metal: 1, roughness: look.brassRoughness }, { position: [...pos] });
  items.flint = scene.add(M.flint, { color: '#2E2B2A', roughness: 0.38, specular: 0.7 }, { position: [...pos] });
  const spinning = [items.wood, items.steel, items.brass, items.flint];
  all.push(...spinning);

  const phase = opts.phase ?? 0.2;
  const update = (t) => {   // idempotent in t
    const a = phase + t * look.spin;
    for (const it of spinning) it.rotation = [0, a, 0];
  };
  update(0);
  let ownUpdate = false;
  if (!scene.update) { scene.update = update; ownUpdate = true; }

  function setMetalColor(hex) {
    metalColor = hex;
    items.brass.set({ material: { color: hex } });
    scene.changed();
  }
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const it of all) scene.remove(it);
    if (ownUpdate && scene.update === update) scene.update = null;
    scene.changed();
  }
  return { update, setMetalColor, dispose, items, height: M.height, ready: Promise.resolve(true) };
}
