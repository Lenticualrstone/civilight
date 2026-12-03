// 턴테이블 — character prop preset for the Civilight 3D prototype.
// A record player (the deck body IS the object, not a pedestal): oiled walnut body on four rubber feet,
// a satin warm-grey top plate, a brushed aluminium platter carrying a black LP (raised rim bead, groove field,
// run-out, raised label plateau), a paper label in the accent colour with light print and a chrome spindle,
// a straight chrome tonearm on a gimbal tower with a black counterweight (accent ring), an offset black
// headshell with an accent-coloured cartridge whose stylus rests in the groove, a finger lift, an arm rest,
// and start / 33 / 45 buttons with a small accent indicator. The record spins at 33⅓ rpm; the whole deck
// turns slowly (turntable) and the card tilts with the pointer. No plinth: soft contact shadow on an unseen floor.
//
// Vinyl grooves are not in the engine's material model, so the record is drawn twice (same pattern as tophat.js):
//   1. as an ordinary opaque engine item (depth, dim broad base reflection, shadow casting / receiving), and
//   2. in scene.onOpaque, an additive overlay with its own pipeline: anisotropic GGX along the grooves
//      (the radial "bow-tie" sun streak), a groove-smeared environment sheen, fine and medium ring density
//      variation (faded out where it would alias), and mirror-smooth land at the lead-in, track gaps and run-out.
// If the overlay pipeline fails, the record still renders (plain glossy black), and the error is reported.
//
// Usage:
//   const tt = createTurntable(engine, scene, { accentColor: '#C8553D' });
//   scene.update = (t, dt) => tt.update(t, dt);   // set automatically if scene.update was empty
//   tt.setAccentColor('#8FB8E6'); tt.dispose();

import * as E from '../engine.js';

// ── look constants (not yet tuned in the browser) ──
export const TURNTABLE_LOOK = {
  woodLight: '#7A5233',       // walnut (sRGB)
  woodMid: '#553521',
  woodDark: '#2E1B10',
  plate: '#B4AFA6',           // satin top plate
  aluminium: '#C4C7CC',       // platter
  chrome: '#D6D8DC',          // tonearm, spindle, buttons
  dark: '#1E2024',            // black anodised parts
  vinyl: '#0B0B0D',           // record body
  grooveTint: '#E4EAF2',      // groove sheen tint (sRGB)
  grooveSun: 2.2,             // anisotropic sun streak strength
  grooveEnv: 1.6,             // groove / land environment sheen strength
  grooveFreq: 1400,           // fine ring frequency (per unit radius)
  grooveAlong: 0.04,          // roughness along the groove (tight → thin radial streak)
  grooveAcross: 0.5,          // roughness across the groove (groove walls)
  inkDark: '#211D19',         // print on light labels
  inkLight: '#EFE8D8',        // print on dark labels
  accentColor: '#C8553D',     // default accent (label, cartridge, counterweight ring, indicator)
  rpm: 100 / 3,               // record speed
  spin: 0.22,                 // deck turntable speed (rad/s)
};

// ── dimensions (deck space: floor at y = 0, deck centred on x/z; +z = front) ──
export const TURNTABLE_DIMS = {
  width: 1.9, depth: 1.42,
  feetH: 0.045, bodyTop: 0.245, top: 0.254,       // top = top plate surface
  platter: [-0.24, 0.02], platterR: 0.6, platterTop: 0.06,   // platter centre (x, z), radius, top above the plate
  recPlay: 0.0084, labelR: 0.2,
  pivot: [0.66, -0.40], stylusR: 0.42, armLen: 0.86,
};
const D = TURNTABLE_DIMS;
const REC_TOP = D.top + D.platterTop + D.recPlay;  // groove surface height (deck space)
const ARM_Y = REC_TOP + 0.05;                      // tonearm tube axis height
const LABEL_TOP = 0.0104, PRINT_Y = 0.0109;        // record-local heights (above the platter top)

// ── small mesh helpers ──
const M4 = E.mat4;
const T = (p) => M4.translation(p);
const mul = (...ms) => ms.reduce((a, b) => M4.multiply(a, b));
const yawOf = (d) => Math.atan2(-d[1], d[0]);       // rotY angle that maps +x onto the xz direction d
/** lathe built around Y (centred profile), laid along the xz direction dir at pos. */
const along = (mesh, pos, dir) => E.transformMesh(mesh, mul(T(pos), M4.rotY(yawOf(dir)), M4.rotZ(-Math.PI / 2)));
/** box built along X, turned to the xz direction dir at pos. */
const boxAlong = (mesh, pos, dir) => E.transformMesh(mesh, mul(T(pos), M4.rotY(yawOf(dir))));
const at = (mesh, pos) => E.transformMesh(mesh, T(pos));
const norm2 = (v) => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };

/** Flat, upward-facing mesh from a list of [x, z] triangles at height y. */
function flatMesh(tris, y) {
  const P = [], I = [];
  for (const [a, b, c] of tris) {
    const k = P.length / 3;
    // CCW seen from +y: (b - a) × (c - a) must point up (y component = dz1*dx2 - dx1*dz2 > 0)
    const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0;
    const pts = up ? [a, b, c] : [a, c, b];
    for (const p of pts) P.push(p[0], y, p[1]);
    I.push(k, k + 1, k + 2);
  }
  const n = P.length / 3;
  const normals = new Float32Array(n * 3); for (let i = 0; i < n; i++) normals[i * 3 + 1] = 1;
  const positions = new Float32Array(P);
  return { positions, normals, uvs: new Float32Array(n * 2), colors: new Float32Array(n * 3).fill(1), indices: new Uint32Array(I), bounds: E.computeBounds(positions) };
}
function sectorTris(r0, r1, a0, a1, seg) {
  const out = [];
  for (let k = 0; k < seg; k++) {
    const u0 = a0 + (a1 - a0) * (k / seg), u1 = a0 + (a1 - a0) * ((k + 1) / seg);
    const p = (r, a) => [r * Math.cos(a), r * Math.sin(a)];
    out.push([p(r0, u0), p(r1, u0), p(r1, u1)], [p(r0, u0), p(r1, u1), p(r0, u1)]);
  }
  return out;
}
function discTris(cx, cz, rad, seg) {
  const out = [];
  for (let k = 0; k < seg; k++) {
    const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
    out.push([[cx, cz], [cx + rad * Math.cos(a0), cz + rad * Math.sin(a0)], [cx + rad * Math.cos(a1), cz + rad * Math.sin(a1)]]);
  }
  return out;
}

// ── geometry ──
function bodyMesh(look) {
  const WL = E.color(look.woodLight), WM = E.color(look.woodMid), WK = E.color(look.woodDark);
  const nz = E.makeNoise(11);
  const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const wood = ([x, y, z]) => {
    // long horizontal grain along the board, gently warped, with darker late-wood lines and soft figure patches
    const warp = nz.fbm2(x * 0.8 + z * 0.6, y * 6.0, { octaves: 4 }) * 2.4 + nz.fbm2(x * 3.1, z * 3.1, { octaves: 3 }) * 0.5;
    const t = y * 62 + warp + Math.sin(x * 1.3 - z * 0.9) * 0.8;
    const ring = 0.5 + 0.5 * Math.sin(t);
    const line = Math.pow(ring, 7);
    const patch = 0.5 + 0.5 * nz.fbm2(x * 1.1 + 7, z * 1.4 - 3 + y * 2, { octaves: 3 });
    let c = lerp3(WM, WL, Math.min(1, Math.max(0, patch * 0.9)));
    c = lerp3(c, WK, line * 0.6);
    return c;
  };
  const h = D.bodyTop - D.feetH;
  return at(E.roundedBox({ width: D.width, height: h, depth: D.depth, radius: 0.04, segments: 6, inner: 40, color: wood }), [0, D.feetH + h / 2, 0]);
}

function plateMesh() {
  return at(E.roundedBox({ width: D.width - 0.06, height: 0.018, depth: D.depth - 0.06, radius: 0.008, segments: 4, inner: 2 }), [0, D.top - 0.009, 0]);
}

function feetMesh() {
  const foot = E.lathe([[0, 0], [0.075, 0], [0.075, 0], [0.075, 0.028], [0.071, 0.038], [0.06, 0.05], [0, 0.05]], { segments: 40 });
  const out = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(at(foot, [sx * 0.8, 0, sz * 0.58]));
  return out;
}

// spinning group, platter-local (origin = platter centre on the top plate)
function platterMesh() {
  return E.lathe([
    [0, 0.006], [0.52, 0.006], [0.52, 0.006], [0.52, 0.014], [0.52, 0.014], [0.594, 0.014], [0.6, 0.019], [0.6, 0.019],
    [0.6, 0.053], [0.6, 0.053], [0.596, 0.058], [0.59, 0.06], [0.59, 0.06], [0, 0.06]], { segments: 160 });
}
function recordMesh() {
  const y0 = D.platterTop, p = D.recPlay;
  return at(E.lathe([
    [0, 0], [0.596, 0], [0.596, 0], [0.6, 0.003], [0.6, 0.006], [0.597, 0.0092], [0.591, 0.0095], [0.586, p], [0.586, p],
    [0.236, p], [0.212, p], [0.212, p], [0.205, 0.0096], [0.205, 0.0096], [0, 0.0096]], { segments: 256 }), [0, y0, 0]);
}
function labelMesh() {
  const r = D.labelR;
  return at(E.lathe([[0, 0.0092], [r, 0.0092], [r, 0.0092], [r, LABEL_TOP], [r, LABEL_TOP], [0, LABEL_TOP]], { segments: 128 }), [0, D.platterTop, 0]);
}
function printMesh() {
  // light (or dark) print on the label: two fine rings, a title line and a credit line of word dashes, a round mark
  let seed = 41;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const tris = [];
  tris.push(...sectorTris(0.186, 0.1885, 0, Math.PI * 2, 128));
  tris.push(...sectorTris(0.058, 0.0598, 0, Math.PI * 2, 64));
  const words = (r0, r1, a0, a1) => {
    let a = a0;
    while (a < a1) {
      const len = 0.06 + rnd() * 0.16;
      const e = Math.min(a1, a + len);
      tris.push(...sectorTris(r0, r1, a, e, 6));
      a = e + 0.035 + rnd() * 0.02;
    }
  };
  const d = Math.PI / 180;
  words(0.148, 0.161, 205 * d, 335 * d);
  words(0.127, 0.134, 228 * d, 312 * d);
  words(0.127, 0.132, 40 * d, 140 * d);
  tris.push(...discTris(0, 0.102, 0.022, 32));
  return at(flatMesh(tris, PRINT_Y), [0, D.platterTop, 0]);
}
function spindleMesh() {
  const y0 = D.platterTop + LABEL_TOP, h = 0.03, r = 0.0105;
  return E.lathe([[0, D.platterTop - 0.01], [r, D.platterTop - 0.01], [r, D.platterTop - 0.01], [r, y0 + h - 0.006],
    [r * 0.8, y0 + h - 0.002], [r * 0.4, y0 + h], [0, y0 + h]], { segments: 32 });
}

/** Tonearm geometry: stylus point on the record, arm direction, headshell direction (tangent to the groove). */
function armLayout() {
  const C = D.platter, P = D.pivot, rs = D.stylusR, L = D.armLen;
  const dx = P[0] - C[0], dz = P[1] - C[1], d = Math.hypot(dx, dz);
  const a = (rs * rs - L * L + d * d) / (2 * d), h = Math.sqrt(Math.max(0, rs * rs - a * a));
  const u = [dx / d, dz / d], pp = [-u[1], u[0]];
  const s1 = [C[0] + a * u[0] + h * pp[0], C[1] + a * u[1] + h * pp[1]];
  const s2 = [C[0] + a * u[0] - h * pp[0], C[1] + a * u[1] - h * pp[1]];
  const S = s1[1] > s2[1] ? s1 : s2;                        // the front intersection
  const v = norm2([S[0] - P[0], S[1] - P[1]]);
  const rad = norm2([S[0] - C[0], S[1] - C[1]]);
  let hd = [-rad[1], rad[0]];
  if (hd[0] * v[0] + hd[1] * v[1] < 0) hd = [-hd[0], -hd[1]];   // groove tangent, pointing away from the pivot
  const Ep = [S[0] - hd[0] * 0.085, S[1] - hd[1] * 0.085];  // arm tube end / headshell root
  const va = norm2([Ep[0] - P[0], Ep[1] - P[1]]);
  return { S, hd, Ep, va, P };
}

function armMeshes() {
  const { S, hd, Ep, va, P } = armLayout();
  const p3 = (xz, y) => [xz[0], y, xz[1]];
  const off = (xz, d, k) => [xz[0] + d[0] * k, xz[1] + d[1] * k];
  const chrome = [], dark = [], accent = [];

  // tower: dark collar + chrome column, chrome gimbal housing around the arm pivot
  dark.push(at(E.lathe([[0, 0], [0.1, 0], [0.1, 0], [0.1, 0.02], [0.097, 0.024], [0.07, 0.026], [0.07, 0.026], [0, 0.026]], { segments: 64 }), p3(P, D.top)));
  chrome.push(at(E.lathe([[0, 0.02], [0.032, 0.02], [0.032, 0.03], [0.03, 0.033], [0.03, 0.09], [0, 0.09]], { segments: 40 }), p3(P, D.top)));
  const g = ARM_Y - D.top;
  chrome.push(at(E.lathe([[0, g - 0.032], [0.042, g - 0.032], [0.046, g - 0.027], [0.046, g + 0.024], [0.041, g + 0.032],
    [0.022, g + 0.037], [0, g + 0.038]], { segments: 48 }), p3(P, D.top)));

  // arm tube (pivot → headshell root) and the thinner rear stub
  const tube = (a, b, y0, y1, r) => E.tube([p3(a, y0), [(a[0] + b[0]) / 2, (y0 + y1) / 2, (a[1] + b[1]) / 2], p3(b, y1)], r, { radialSegments: 18, segments: 16 });
  chrome.push(tube(P, Ep, ARM_Y, ARM_Y, 0.0085));
  chrome.push(tube(P, off(P, va, -0.27), ARM_Y, ARM_Y, 0.0055));
  // counterweight + accent ring
  const cw = off(P, va, -0.205);
  dark.push(along(E.lathe([[0, -0.04], [0.04, -0.04], [0.045, -0.034], [0.045, 0.034], [0.04, 0.04], [0, 0.04]], { segments: 48 }), p3(cw, ARM_Y), va));
  accent.push(along(E.lathe([[0.043, -0.005], [0.0465, -0.005], [0.0465, -0.005], [0.0465, 0.005], [0.0465, 0.005], [0.043, 0.005]], { segments: 48 }),
    p3(off(cw, va, 0.026), ARM_Y), va));
  // headshell collar (along the arm), plate (along the groove tangent), cartridge, stylus, finger lift
  dark.push(along(E.lathe([[0, -0.018], [0.0118, -0.018], [0.0125, -0.014], [0.0125, 0.014], [0.0118, 0.018], [0, 0.018]], { segments: 32 }),
    p3(off(Ep, va, -0.008), ARM_Y), va));
  dark.push(boxAlong(E.roundedBox({ width: 0.12, height: 0.008, depth: 0.048, radius: 0.003, segments: 3, inner: 2 }),
    p3(off(S, hd, -0.025), REC_TOP + 0.043), hd));
  accent.push(boxAlong(E.roundedBox({ width: 0.056, height: 0.03, depth: 0.034, radius: 0.004, segments: 3, inner: 2 }),
    p3(off(S, hd, -0.01), REC_TOP + 0.024), hd));
  chrome.push(E.tube([p3(off(S, hd, -0.013), REC_TOP + 0.0095), p3(off(S, hd, -0.006), REC_TOP + 0.005), p3(S, REC_TOP + 0.0012)], 0.0016, { radialSegments: 8, segments: 6 }));
  const fl = off(S, hd, 0.033);
  chrome.push(E.tube([p3(fl, REC_TOP + 0.045), p3(off(fl, hd, 0.03), REC_TOP + 0.049), p3(off(fl, hd, 0.052), REC_TOP + 0.066)], 0.003, { radialSegments: 10, segments: 16 }));

  // arm rest post (empty while playing) with a small cradle
  const rest = [P[0] - 0.03, 0.22];
  chrome.push(at(E.lathe([[0, 0], [0.013, 0], [0.013, g - 0.02], [0, g - 0.02]], { segments: 24 }), p3(rest, D.top)));
  dark.push(at(E.lathe([[0, g - 0.022], [0.02, g - 0.022], [0.021, g - 0.016], [0.021, g - 0.009], [0.017, g - 0.008], [0, g - 0.008]], { segments: 32 }), p3(rest, D.top)));
  return { chrome, dark, accent };
}

function controlMeshes() {
  const y = D.top;
  const start = at(E.roundedBox({ width: 0.16, height: 0.022, depth: 0.1, radius: 0.008, segments: 4, inner: 2 }), [0.47, y + 0.006, 0.56]);
  const btn = E.lathe([[0, 0], [0.032, 0], [0.032, 0.012], [0.029, 0.017], [0, 0.018]], { segments: 40 });
  const speeds = [at(btn, [0.70, y, 0.57]), at(btn, [0.84, y, 0.57])];
  const led = at(E.lathe([[0, 0], [0.009, 0], [0.009, 0.003], [0.006, 0.0065], [0, 0.0075]], { segments: 20 }), [0.70, y, 0.495]);
  return { start, speeds, led };
}

let _meshes = null;
const meshes = (look) => (_meshes ||= (() => {
  const arm = armMeshes(), ctl = controlMeshes();
  return {
    body: bodyMesh(look),
    plate: plateMesh(),
    dark: E.mergeMeshes([...feetMesh(), ...arm.dark, ctl.start]),
    chrome: E.mergeMeshes([...arm.chrome, ...ctl.speeds]),
    accent: E.mergeMeshes(arm.accent),
    led: ctl.led,
    platter: platterMesh(),
    record: recordMesh(),
    label: labelMesh(),
    print: printMesh(),
    spindle: spindleMesh(),
    floor: E.plane({ width: 240, depth: 240 }),
  };
})());

// ── vinyl overlay shader (prepended with E.WGSL.frame: F, shadowAt, envColor, D_GGX, V_Smith, sat, PI) ──
const OVERLAY_WGSL = /* wgsl */`
struct RecU {
  model: mat4x4f, normalMat: mat4x4f,
  a: vec4f,   // groove tint (linear rgb), sun streak strength
  b: vec4f,   // env strength, fine ring frequency, roughness along the groove, roughness across
  c: vec4f,   // label edge radius, groove field inner radius, groove field outer radius, rim radius
};
@group(1) @binding(0) var<uniform> RU: RecU;

struct RecIn { @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f };
struct RecOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f, @location(1) wn: vec3f, @location(2) op: vec3f, @location(3) wt: vec3f, @location(4) ony: f32,
};

@vertex fn rec_vs(i: RecIn) -> RecOut {
  var o: RecOut;
  let w = RU.model * vec4f(i.pos, 1.0);
  var cp = F.viewProj * w;
  cp.z = cp.z - 1e-6 * cp.w;   // a hair in front of the engine's own draw of the same mesh
  o.pos = cp;
  o.wp = w.xyz;
  o.wn = (RU.normalMat * vec4f(i.nrm, 0.0)).xyz;
  o.op = i.pos;
  o.wt = (RU.model * vec4f(-i.pos.z, 0.0, i.pos.x, 0.0)).xyz;   // groove direction (around the spindle)
  o.ony = i.nrm.y;
  return o;
}

fn rec_hash(n: i32) -> f32 {
  var h: u32 = u32(n) * 747796405u + 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  h = (h >> 22u) ^ h;
  return f32(h) * (1.0 / 4294967296.0);
}
fn rec_noise1(x: f32) -> f32 {
  let i = i32(floor(x));
  let f = fract(x);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(rec_hash(i), rec_hash(i + 1), u);
}
fn rec_band(r: f32, a: f32, b: f32, w: f32) -> f32 {
  return smoothstep(a - w, a + w, r) * (1.0 - smoothstep(b - w, b + w, r));
}

@fragment fn rec_fs(v: RecOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let r = length(v.op.xz);
  let fw = max(fwidth(r), 1e-5);
  let aw = fw * 1.2;
  let upMask = sat((v.ony - 0.7) * 6.0);

  // zones: groove field minus track gaps; smooth land = run-out, lead-in, gaps
  let gIn = RU.c.y;
  let gOut = RU.c.z;
  let span = gOut - gIn;
  let groove = rec_band(r, gIn, gOut, aw);
  var gap = 0.0;
  gap = max(gap, rec_band(r, gIn + span * 0.14 - 0.0016, gIn + span * 0.14 + 0.0016, aw));
  gap = max(gap, rec_band(r, gIn + span * 0.33 - 0.0016, gIn + span * 0.33 + 0.0016, aw));
  gap = max(gap, rec_band(r, gIn + span * 0.47 - 0.0016, gIn + span * 0.47 + 0.0016, aw));
  gap = max(gap, rec_band(r, gIn + span * 0.66 - 0.0016, gIn + span * 0.66 + 0.0016, aw));
  gap = max(gap, rec_band(r, gIn + span * 0.85 - 0.0016, gIn + span * 0.85 + 0.0016, aw));
  let gm = groove * (1.0 - gap);
  let land = max(rec_band(r, RU.c.x, RU.c.w, aw) - gm, 0.0);

  // groove density: fine and medium rings (faded toward their mean where they would alias), slow loudness swell
  let fq = RU.b.y;
  let fadeF = sat(1.0 - fw * fq * 0.6);
  let fadeM = sat(1.0 - fw * fq * 0.12);
  let nF = mix(0.5, rec_noise1(r * fq), fadeF);
  let nM = mix(0.5, rec_noise1(r * fq * 0.11 + 17.0), fadeM);
  let nL = rec_noise1(r * 9.0 + 3.0);
  let dens = (0.7 + 0.6 * nM) * (0.75 + 0.5 * nF) * (0.85 + 0.3 * nL);

  var N = normalize(v.wn);
  if (!ff) { N = -N; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, N, v.pos.xy);
  let occ = mix(0.55, 1.0, sh);

  var Tg = v.wt - N * dot(N, v.wt);
  let tl = length(Tg);
  if (tl < 1e-6) { Tg = vec3f(1.0, 0.0, 0.0); } else { Tg = Tg / tl; }
  let Bg = normalize(cross(N, Tg));

  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nvRaw = max(dot(N, Vd), 1e-3);
  let nv = max(nvRaw, 0.08);
  let fr = 0.04 + 0.96 * pow(1.0 - sat(dot(Vd, H)), 5.0);
  let fv = 0.04 + 0.96 * pow(1.0 - nvRaw, 5.0);

  // anisotropic GGX: tight along the groove, wide across it (groove walls) → radial streak through the spindle
  let alT = RU.b.z;
  let alB = RU.b.w;
  let hx = dot(Tg, H) / alT;
  let hy = dot(Bg, H) / alB;
  let hz = dot(N, H);
  let dd = hx * hx + hy * hy + hz * hz;
  let Dan = 1.0 / (PI * alT * alB * dd * dd);
  let sunG = Dan * fr / (4.0 * nv) * nl * sh * RU.a.w;
  var col = F.sunColor.rgb * RU.a.rgb * (sunG * gm * dens);

  // environment smeared across the grooves (reflection streaks run radially)
  var envA = vec3f(0.0);
  for (var k = -2; k <= 2; k++) {
    let nk = normalize(N + Bg * (f32(k) * 0.22));
    envA += envColor(reflect(-Vd, nk), 0.12, 1.0);
  }
  envA = envA * 0.2;
  col += envA * F.ambient.w * RU.a.rgb * (fv * RU.b.x * gm * dens * occ);

  // smooth land: clean mirror reflection + tight sun glint
  let R = reflect(-Vd, N);
  col += envColor(R, 0.04, 1.0) * F.ambient.w * (fv * RU.b.x * 0.9 * land * occ);
  let a2 = 0.06;
  let glint = D_GGX(sat(hz), a2) * V_Smith(nv, nl, a2) * fr * nl * sh;
  col += F.sunColor.rgb * (glint * land);

  col = col * upMask;
  if (F.fog.w > 0.0) { let d = length(v.wp - F.camPos.xyz) * F.fog.w; col = col * exp(-d * d); }
  return vec4f(max(col, vec3f(0.0)), 1.0);
}
`;

const _pipes = new WeakMap();   // engine -> Promise<{pipe, bgl} | null>
function overlayPipeline(engine) {
  let pr = _pipes.get(engine);
  if (pr) return pr;
  pr = (async () => {
    const d = engine.device;
    const report = (msg) => { E.gpuErrors.push('turntable: ' + msg); console.error('[turntable] ' + msg); };
    try {
      const module = d.createShaderModule({ label: 'turntable-vinyl', code: E.WGSL.frame + OVERLAY_WGSL });
      const info = await module.getCompilationInfo();
      let bad = false;
      for (const m of info.messages) {
        const s = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`;
        if (m.type === 'error') { report(s); bad = true; } else console.warn('[turntable] ' + s);
      }
      if (bad) return null;
      d.pushErrorScope('validation');
      let scoped = true;
      try {
        const bgl = d.createBindGroupLayout({ label: 'turntable', entries: [
          { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
        const add = { srcFactor: 'one', dstFactor: 'one', operation: 'add' };
        const pipe = await d.createRenderPipelineAsync({
          label: 'turntable-vinyl',
          layout: d.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, bgl] }),
          vertex: { module, entryPoint: 'rec_vs', buffers: [E.VERTEX_LAYOUT] },
          fragment: { module, entryPoint: 'rec_fs', targets: [{ format: engine.formats.color,
            blend: { color: add, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }] },
          primitive: { cullMode: 'back' },
          depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less-equal' },
          multisample: { count: engine.formats.sampleCount },
        });
        scoped = false;
        const err = await d.popErrorScope();
        if (err) { report('pipeline ' + err.message); return null; }
        return { pipe, bgl };
      } finally { if (scoped) await d.popErrorScope().catch(() => {}); }
    } catch (e) { report(e.message || String(e)); return null; }
  })();
  _pipes.set(engine, pr);
  return pr;
}

const isLight = (hex) => {
  const [r, g, b] = E.hexToSrgb(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55;
};

/**
 * Add the 턴테이블 prop (deck with spinning LP, no plinth; optionally floor + environment) to a scene.
 * opts: accentColor (label, cartridge, counterweight ring, indicator), position [x,y,z] of the deck's floor point,
 *       rpm (record speed, default 33⅓), floor = true, environment = true, phase, look = {} (overrides TURNTABLE_LOOK).
 * Returns { update(t, dt), setAccentColor(hex), dispose(), items, ready: Promise<boolean> }.
 */
export function createTurntable(engine, scene, opts = {}) {
  const look = { ...TURNTABLE_LOOK, ...(opts.look || {}) };
  const base = opts.position || [0, 0, 0];
  const M = meshes(look), d = engine.device;
  let accent = opts.accentColor || look.accentColor;
  const ink = () => (isLight(accent) ? look.inkDark : look.inkLight);

  if (opts.environment !== false) {
    scene.setEnvironment({ skyTop: '#06182C', skyHorizon: '#2C4762', ground: '#08131F', softbox: 1.3, fog: 0.05, fogColor: '#13283F' });
  }
  const items = {};
  if (opts.floor !== false) items.floor = scene.add(M.floor, { color: '#0C1A2A', roughness: 0.92, castShadow: false }, { position: [base[0], base[1], base[2]] });
  // deck (static relative to the deck frame)
  items.body = scene.add(M.body, { color: '#FFFFFF', roughness: 0.55, clearcoat: 0.45, clearcoatRoughness: 0.22, specular: 0.6 });
  items.plate = scene.add(M.plate, { color: look.plate, roughness: 0.42, specular: 0.8, clearcoat: 0.2, clearcoatRoughness: 0.3 });
  items.dark = scene.add(M.dark, { color: look.dark, roughness: 0.38, metal: 0.55 });
  items.chrome = scene.add(M.chrome, { color: look.chrome, roughness: 0.16, metal: 1 });
  items.accent = scene.add(M.accent, { color: accent, roughness: 0.4, specular: 0.7, clearcoat: 0.3 });
  items.led = scene.add(M.led, { color: accent, emissive: accent, emissiveStrength: 3, roughness: 0.3, castShadow: false });
  // spinning group (platter-local)
  items.platter = scene.add(M.platter, { color: look.aluminium, roughness: 0.3, metal: 1 });
  items.record = scene.add(M.record, { color: look.vinyl, roughness: 0.6, specular: 0.3 });
  items.label = scene.add(M.label, { color: accent, roughness: 0.78, specular: 0.45 });
  items.print = scene.add(M.print, { color: ink(), roughness: 0.6, specular: 0.5, castShadow: false });
  items.spindle = scene.add(M.spindle, { color: look.chrome, roughness: 0.14, metal: 1 });
  const deckItems = ['body', 'plate', 'dark', 'chrome', 'accent', 'led'].map((k) => items[k]);
  const spinItems = ['platter', 'record', 'label', 'print', 'spindle'].map((k) => items[k]);

  // overlay uniforms: model(16) normalMat(16) a b c (12) = 44 floats
  const part = { item: items.record, data: new Float32Array(44), buf: null, bg: null };
  part.data.set([...E.color(look.grooveTint), look.grooveSun, look.grooveEnv, look.grooveFreq, look.grooveAlong, look.grooveAcross,
    D.labelR + 0.005, 0.236, 0.585, 0.597], 32);
  let overlay = null, disposed = false;
  const ready = overlayPipeline(engine).then((o) => {
    if (!o || disposed) return false;
    part.buf = d.createBuffer({ label: 'turntable-vinyl', size: 44 * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    part.bg = d.createBindGroup({ layout: o.bgl, entries: [{ binding: 0, resource: { buffer: part.buf } }] });
    overlay = o; scene.changed();
    return true;
  });

  const prevOpaque = scene.onOpaque;
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (!overlay || disposed || !part.item.visible) return;
    const pass = ctx.pass;
    const W = part.item.world();
    part.data.set(W, 0); part.data.set(M4.transpose(M4.invert(W)), 16);
    d.queue.writeBuffer(part.buf, 0, part.data);
    const g = engine.upload(part.item.mesh);
    pass.setPipeline(overlay.pipe);
    pass.setBindGroup(0, ctx.bindGroups.frame);
    pass.setBindGroup(1, part.bg);
    pass.setVertexBuffer(0, g.vb); pass.setIndexBuffer(g.ib, 'uint32'); pass.drawIndexed(g.count);
  };
  scene.onOpaque = onOpaque;

  const phase = opts.phase ?? -0.6;
  const w = ((opts.rpm ?? look.rpm) * Math.PI * 2) / 60;
  const platterAt = T([D.platter[0], D.top, D.platter[1]]);
  const update = (t) => {   // idempotent in t: safe to call more than once per frame
    const deck = mul(T(base), M4.rotY(phase + t * look.spin));
    for (const it of deckItems) it.matrix = deck;
    const spin = mul(deck, platterAt, M4.rotY(-t * w));   // clockwise seen from above
    for (const it of spinItems) it.matrix = spin;
  };
  update(0);
  let ownUpdate = false;
  if (!scene.update) { scene.update = update; ownUpdate = true; }

  function setAccentColor(hex) {
    accent = hex;
    items.accent.set({ material: { color: hex } });
    items.label.set({ material: { color: hex } });
    items.led.set({ material: { color: hex, emissive: hex } });
    items.print.set({ material: { color: ink() } });
    scene.changed();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const it of Object.values(items)) scene.remove(it);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (ownUpdate && scene.update === update) scene.update = null;
    part.buf?.destroy();
    scene.changed();
  }
  return { update, setAccentColor, dispose, items, ready };
}
