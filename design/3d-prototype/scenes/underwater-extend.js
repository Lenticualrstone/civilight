// Civilight 3D prototype — shared kit for the EXTENDED water cubes (aquarium, deep sea, coral reef).
// The block (a full-height rounded-square water cube) stays exactly as it is in the centre; the water continues past
// the glass and the camera is IN it. This module holds what the three extended scenes share:
//   • uwCamera(): low, close OrbitCamera options at the block's yaw (eye inside the water);
//   • a block-aligned ground grid (the block's own grid lines inside the footprint, cells growing outward, culled to
//     the camera's view wedge) built from the scene's own height / colour functions;
//   • a full-screen WATER VOLUME pass for the transparent hook: per-sample distance to the opaque scene, per-channel
//     Beer-Lambert extinction + a far distance haze into a clear cold blue in-scatter (never grey), caustics on every
//     opaque surface under the surface (the block's own caustic pattern, now everywhere), marched light shafts with
//     sun-shadow occlusion, the rippled underside of the surface (Snell's window) where a ray reaches it, optional
//     black-smoker plumes (deep sea) and the dashed outline of the original block footprint (?outline=1).
//
//   const vol = createWaterVolume(engine, scene, { sigma, level, top, hor, low, ... });
//   scene.onTransparent = (ctx) => { vol.draw(ctx); ... };   await vol.ready;   vol.set({ outline: 1 }); vol.dispose();

import * as E from '../engine.js';
import { AQ_NOISE_WGSL } from './aquarium.js';

const V = E.vec3;
export const cl = (x) => Math.max(0, Math.min(1, x));
export const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export function rrSdf(x, z, hw, hd, r) {
  const qx = Math.abs(x) - (hw - r), qz = Math.abs(z) - (hd - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}

// ───────────────────────────── camera ─────────────────────────────
/** OrbitCamera options: eye at horizontal distance `dist` from `target` along `yaw`, at height eyeY (in the water). */
export function uwCamera({ yaw = 0.62, dist = 3.6, eyeY = 0.8, target = [0, 0.7, 0], fov = 55, near = 0.03, far = 400 } = {}) {
  const eye = [target[0] + dist * Math.sin(yaw), eyeY, target[2] + dist * Math.cos(yaw)];
  const d = V.sub(eye, target), L = V.len(d), pitch = Math.asin(d[1] / L);
  return { target: target.slice(), yaw, pitch, distance: L, fov, near, far, minDistance: L * 0.8, maxDistance: L * 1.6,
    minPitch: pitch - 0.3, maxPitch: pitch + 0.45 };
}
export function camFrame(cam) {
  const p = cam.pitch, y = cam.yaw, d = cam.distance, t = cam.target;
  const eye = [t[0] + d * Math.cos(p) * Math.sin(y), t[1] + d * Math.sin(p), t[2] + d * Math.cos(p) * Math.cos(y)];
  return { eye, fwd: [-Math.sin(y), -Math.cos(y)], right: [Math.cos(y), -Math.sin(y)] };
}
/** Point test against the camera's horizontal view wedge (lim radians either side, + a radius pad), within maxDist. */
export function viewTest(cam, lim, maxDist = 1e9) {
  const { eye, fwd, right } = camFrame(cam);
  return (x, z, pad = 0) => {
    const dx = x - eye[0], dz = z - eye[2], d = Math.hypot(dx, dz);
    if (d > maxDist + pad) return false;
    if (d < 1.4 + pad) return true;
    const a = Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1]);
    return Math.abs(a) - Math.asin(Math.min(1, pad / Math.max(d, 1e-3))) <= lim;
  };
}

// ───────────────────────────── ground grid ─────────────────────────────
/** Axis coordinates: the block's grid lines (x0 + i·dx, i = 0..n) for `fine` extra cells either side, then growing. */
export function axisCoords(x0, dx, n, fine, ratio, maxDist) {
  const pos = [];
  for (let i = 0; i <= n + fine; i++) pos.push(x0 + i * dx);
  let st = dx;
  while (pos[pos.length - 1] < maxDist) { st *= ratio; pos.push(pos[pos.length - 1] + st); }
  const neg = [];
  for (let i = 1; i <= fine; i++) neg.push(x0 - i * dx);
  st = dx;
  while (neg[neg.length - 1] > -maxDist) { st *= ratio; neg.push(neg[neg.length - 1] - st); }
  return Float64Array.from([...neg.reverse(), ...pos]);
}
/** Per-quad keep test against the camera's horizontal wedge (lim radians either side) — conservative. */
export function wedge(xs, zs, cam, lim, nearR2 = 9) {
  const { eye, fwd, right } = camFrame(cam);
  const NX = xs.length, NZ = zs.length, ang = new Float32Array(NX * NZ), near = new Uint8Array(NX * NZ);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const dx = xs[i] - eye[0], dz = zs[j] - eye[2], k = j * NX + i;
    ang[k] = Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1]);
    near[k] = dx * dx + dz * dz < nearR2 ? 1 : 0;
  }
  return (i, j) => {
    const a = j * NX + i, b = a + 1, c = a + NX + 1, d = a + NX;
    if (near[a] | near[b] | near[c] | near[d]) return true;
    const mn = Math.min(ang[a], ang[b], ang[c], ang[d]), mx = Math.max(ang[a], ang[b], ang[c], ang[d]);
    return mx - mn < Math.PI && mx >= -lim && mn <= lim;
  };
}
/**
 * One ground mesh over the grid (world y = base + heightAt(x, z, cell)). Normals: where exact(x, z) (the old
 * footprint) by central differences of heightAt with e = 0.7 · cell (the block's own normals), elsewhere from the grid
 * neighbours. colorAt(x, z, y, n, cell) -> linear rgb.
 */
export function buildGround(xs, zs, keep, heightAt, colorAt, base = 0, exact = () => false) {
  const NX = xs.length, NZ = zs.length, NN = NX * NZ;
  const used = new Int32Array(NN).fill(-1), need = new Uint8Array(NN);
  const quads = [];
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (keep(i, j)) {
    const a = j * NX + i;
    used[a] = used[a + 1] = used[a + NX] = used[a + NX + 1] = 0;
    quads.push(a);
  }
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) if (used[j * NX + i] === 0)
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < NX && jj < NZ) need[jj * NX + ii] = 1; }
  const cellAt = (i, j) => {
    const cx = Math.min(xs[Math.min(NX - 1, i + 1)] - xs[i] || 1e9, xs[i] - xs[Math.max(0, i - 1)] || 1e9);
    const cz = Math.min(zs[Math.min(NZ - 1, j + 1)] - zs[j] || 1e9, zs[j] - zs[Math.max(0, j - 1)] || 1e9);
    return [Math.min(cx, cz), Math.max(cx, cz)];
  };
  const Hn = new Float32Array(NN);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const k = j * NX + i; if (need[k]) Hn[k] = heightAt(xs[i], zs[j], cellAt(i, j)[1]); }
  let nv = 0;
  for (let k = 0; k < NN; k++) if (used[k] === 0) used[k] = nv++;
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i, v = used[k]; if (v < 0) continue;
    const x = xs[i], z = zs[j], y = Hn[k], [cell, cm] = cellAt(i, j);
    let n;
    if (exact(x, z)) {
      const e = cell * 0.7;
      n = V.norm([-(heightAt(x + e, z, cm) - heightAt(x - e, z, cm)) / (2 * e), 1, -(heightAt(x, z + e, cm) - heightAt(x, z - e, cm)) / (2 * e)]);
    } else {
      const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(NZ - 1, j + 1);
      n = V.norm([-(Hn[j * NX + ir] - Hn[j * NX + il]) / (xs[ir] - xs[il]), 1, -(Hn[ju * NX + i] - Hn[jd * NX + i]) / (zs[ju] - zs[jd])]);
    }
    P[v * 3] = x; P[v * 3 + 1] = base + y; P[v * 3 + 2] = z;
    Nn[v * 3] = n[0]; Nn[v * 3 + 1] = n[1]; Nn[v * 3 + 2] = n[2];
    C.set(colorAt(x, z, y, n, cm), v * 3);
  }
  const I = new Uint32Array(quads.length * 6);
  let o = 0;
  for (const a of quads) {
    const q0 = used[a], q1 = used[a + 1], q2 = used[a + NX + 1], q3 = used[a + NX];
    // winding with +y normals
    I[o++] = q0; I[o++] = q3; I[o++] = q2; I[o++] = q0; I[o++] = q2; I[o++] = q1;
  }
  const m = { positions: P, normals: Nn, uvs: U, colors: C, indices: I };
  m.bounds = E.computeBounds(P);
  return m;
}
/** Merge {positions, normals, uvs, colors, indices} meshes quickly (typed arrays). */
export function mergeFast(list) {
  let nv = 0, ni = 0;
  for (const m of list) { nv += m.positions.length / 3; ni += m.indices.length; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3), I = new Uint32Array(ni);
  let v = 0, o = 0;
  for (const m of list) {
    P.set(m.positions, v * 3); N.set(m.normals, v * 3); U.set(m.uvs, v * 2); C.set(m.colors, v * 3);
    for (let k = 0; k < m.indices.length; k++) I[o + k] = m.indices[k] + v;
    v += m.positions.length / 3; o += m.indices.length;
  }
  const m = { positions: P, normals: N, uvs: U, colors: C, indices: I };
  m.bounds = E.computeBounds(P);
  return m;
}

// ───────────────────────────── water volume ─────────────────────────────
const MAX_VENTS = 8;
const VOL_WGSL = /* wgsl */`
struct UWU {
  sig: vec4f,    // extinction per unit (linear rgb), surface y
  top: vec4f,    // in-scatter looking up, haze distance
  hor: vec4f,    // in-scatter looking level, caustic strength
  low: vec4f,    // in-scatter looking down, shaft strength
  foot: vec4f,   // block half width, half depth, corner radius, outline 0/1
  cau: vec4f,    // caustic scale, sharpness, wave amplitude, downwelling darkening
  sky: vec4f,    // Snell's window sky (linear HDR), surface ripple amplitude
  misc: vec4f,   // block bottom y, vent count, plume strength, caustic depth fade (1/units)
  eyeK: vec4f,   // in-scatter darkening with depth below the surface (0..1), height of that ramp, shaft reach, 0
  vents: array<vec4f, ${MAX_VENTS}>,   // x, chimney top y, z, plume radius
};
@group(1) @binding(0) var<uniform> UW: UWU;

${AQ_NOISE_WGSL}
struct VVOut { @builtin(position) pos: vec4f };
@vertex fn vs_vol(@builtin(vertex_index) vi: u32) -> VVOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VVOut;
  o.pos = vec4f(p[vi], 0.0, 1.0);
  return o;
}
fn uvWorld(uv: vec2f, d: f32) -> vec3f {
  let h = F.invViewProj * vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d, 1.0);
  return h.xyz / h.w;
}
fn uwFoot(p: vec2f) -> f32 {
  let q = abs(p) - (UW.foot.xy - vec2f(UW.foot.z));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - UW.foot.z;
}
fn uwTr(t: f32) -> vec3f { return exp(-UW.sig.rgb * t - vec3f(pow(max(t, 0.0) / UW.top.w, 1.5))); }
// colour of the water itself along a view direction: bright toward the surface, deep blue below; darker deep down
fn uwIns(rd: vec3f, y: f32) -> vec3f {
  var c = mix(UW.hor.rgb, UW.top.rgb, smoothstep(0.0, 0.85, rd.y));
  c = mix(c, UW.low.rgb, smoothstep(0.0, 0.8, -rd.y));
  let L = normalize(F.sunDir.xyz);
  c += UW.top.rgb * 0.25 * pow(sat(dot(rd, L) * 0.5 + 0.5), 5.0);
  let dep = sat((UW.sig.w - y) / max(UW.eyeK.y, 0.1));
  return c * (1.0 - UW.eyeK.x * dep);
}
fn uwWaveG(p: vec2f, t: f32) -> vec2f {
  var dirs = array<vec2f, 3>(vec2f(0.8, 0.6), vec2f(-0.5, 0.866), vec2f(0.954, -0.3));
  var ks = array<f32, 3>(14.0, 23.0, 37.0);
  var am = array<f32, 3>(1.0, 0.5, 0.25);
  var g = vec2f(0.0);
  for (var i = 0; i < 3; i++) {
    let k = ks[i];
    let ph = dot(p, dirs[i]) * k - t * sqrt(k * 0.98) + f32(i) * 2.1;
    g += am[i] * UW.cau.z * k * cos(ph) * dirs[i];
  }
  return g;
}
// the block's caustic network (moving Voronoi edges), fading to its mean where a cell is only a few pixels wide
fn uwCaustic(P: vec3f, fw: f32) -> f32 {
  let t = F.camPos.w;
  let L = normalize(F.sunDir.xyz);
  let Ly = max(L.y, 0.3);
  let dv = max(UW.sig.w - P.y, 0.0);
  let sp = P.xz + L.xz * dv / Ly;
  let cp = sp + uwWaveG(sp, t) * min(dv, 0.45) * 3.0;
  let sc = UW.cau.x;
  let k = UW.cau.y;
  let a = aqEdge(cp * sc, t * 0.8);
  let b = aqEdge(cp * sc * 1.42 + vec2f(3.1, 1.7), t * 1.1);
  let c = exp(-a * k) * 0.6 + exp(-b * k * 1.25) * 0.4;
  let cellPx = (1.0 / sc) / max(fw, 1e-5);
  return mix(0.18, c, sat((cellPx - 3.0) / 7.0)) * mix(1.0, 0.4, sat(dv * UW.misc.w)) * smoothstep(0.0, 0.02, dv);
}
fn uwSh1(wp: vec3f) -> f32 {
  if (F.shadow.w < 0.5) { return 1.0; }
  let lp = F.lightViewProj * vec4f(wp, 1.0);
  let ndc = lp.xyz / lp.w;
  let uv = ndc.xy * vec2f(0.5, -0.5) + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 || ndc.z > 1.0) { return 1.0; }
  return textureSampleCompareLevel(shadowMap, shadowSmp, uv, ndc.z - F.misc.z * 3.0);
}
fn uwSurfN(p: vec2f, t: f32, dist: f32) -> vec3f {
  var dirs = array<vec2f, 4>(vec2f(0.8, 0.6), vec2f(-0.45, 0.89), vec2f(0.95, -0.3), vec2f(-0.2, -0.98));
  var ks = array<f32, 4>(2.3, 3.7, 6.1, 9.4);
  var am = array<f32, 4>(0.006, 0.004, 0.003, 0.002);
  var g = vec2f(0.0);
  let calm = exp(-dist / 14.0);
  for (var i = 0; i < 4; i++) {
    let k = ks[i];
    let d = dirs[i];
    let ph = dot(p, d) * k - t * sqrt(k * 9.8) * 0.35 + f32(i) * 2.1;
    g += am[i] * k * cos(ph) * d;
  }
  let q = p * 5.5;
  g += (vec2f(aqNoise(q + vec2f(t * 0.45, t * 0.15)), aqNoise(q * 1.37 + vec2f(4.1 - t * 0.25, 2.3 + t * 0.35))) - vec2f(0.5)) * 0.09 * calm;
  return normalize(vec3f(-g.x * UW.sky.w, 1.0, -g.y * UW.sky.w));
}
fn uwShaftPat(p: vec2f, t: f32) -> f32 {
  let a = aqNoise(p * 1.7 + vec2f(t * 0.05, t * 0.02));
  let b = aqNoise(p * 3.9 - vec2f(t * 0.07, -t * 0.03));
  let c = aqNoise(p * 0.33 + vec2f(3.0, 1.0));
  let v = a * 0.62 + b * 0.38;
  return pow(sat((v - 0.45) * 3.2), 2.0) * (0.4 + 1.8 * c);
}
// black-smoker plume met by the view segment o -> o + d: x smoke density, yz shimmer, w heat near the mouth
fn uwPlume(o: vec3f, d: vec3f, vt: vec4f, t: f32) -> vec4f {
  if (vt.w <= 0.0) { return vec4f(0.0); }
  let q = o.xz - vt.xz;
  let dxz = d.xz;
  let dd = dot(dxz, dxz);
  var s = 0.0;
  if (dd > 1e-8) { s = clamp(-dot(q, dxz) / dd, 0.0, 1.0); }
  let p = o + d * s;
  let h = p.y - vt.y;
  let span = clamp(UW.sig.w - vt.y, 0.02, 1.1);
  let u = sat(h / span);
  let ang = atan2(p.z - vt.z, p.x - vt.x);
  let wob = 1.0 + 0.4 * (aqNoise(vec2f(h * 18.0 - t * 1.3, ang * 1.2)) - 0.5);
  let rad = vt.w * (1.0 + u * 2.4) * wob;
  let rr = length(p.xz - vt.xz);
  let w = exp(-(rr * rr) / (rad * rad)) * smoothstep(-0.004, 0.02, h) * (1.0 - 0.55 * u) * (1.0 - smoothstep(0.55, 1.0, u));
  if (w < 0.001) { return vec4f(0.0); }
  let n1 = aqNoise(vec2f(h * 28.0 - t * 2.4, ang * 1.6 + t * 0.4));
  let n2 = aqNoise(vec2f(h * 37.0 - t * 3.0 + 7.0, ang * 2.1 - 3.0));
  let puff = aqNoise(vec2f(h * 11.0 - t * 1.1, ang * 0.9 + 2.0));
  return vec4f(w * (0.45 + 0.9 * puff), (n1 - 0.5) * w, (n2 - 0.5) * w, w * exp(-max(h, 0.0) * 14.0));
}

@fragment fn fs_vol(v: VVOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let uv = fc * F.viewport.zw;
  let eye = F.camPos.xyz;
  let rd = normalize(uvWorld(uv, 1.0) - uvWorld(uv, 0.0));
  let L = normalize(F.sunDir.xyz);
  let lvl = UW.sig.w;
  let tS = select(1e6, (lvl - eye.y) / rd.y, rd.y > 1e-4 && eye.y < lvl);
  let ins = uwIns(rd, eye.y);

  // per-sample distance to the opaque scene: silhouettes get averaged transmittance (no aliased halo)
  let ic = vec2i(fc);
  var nOp = 0.0;
  var Top = vec3f(0.0);
  var Tall = vec3f(0.0);
  var t0 = tS;
  for (var i = 0; i < ${'$'}{SAMPLES}; i++) {
    let d = textureLoad(sceneDepth, ic, i);
    var tE = tS;
    if (d < 0.9999999) {
      let tO = distance(eye, uvWorld(uv, d));
      if (tO < tS) { tE = tO; nOp += 1.0; Top += uwTr(tO); }
    }
    if (i == 0) { t0 = tE; }
    Tall += uwTr(min(tE, 1e4));
  }
  let ns = f32(${'$'}{SAMPLES});
  Tall /= ns;

  // plumes along the view ray (up to the first hit)
  var pl = vec4f(0.0);
  let nv = i32(UW.misc.y + 0.5);
  let seg = rd * min(t0, 60.0);
  for (var k = 0; k < ${MAX_VENTS}; k++) {
    if (k >= nv) { break; }
    pl += uwPlume(eye, seg, UW.vents[k], t);
  }
  pl *= UW.misc.z;
  var suv = uv;
  if (nv > 0) { suv = uv + pl.yz * 0.02; }

  var body = vec3f(0.0);
  if (nOp > 0.0) {
    var op = max(sampleOpaque(suv) - backdrop(rd) * (1.0 - nOp / ns), vec3f(0.0));
    let tO = min(t0, 1e4);
    let fp = eye + rd * tO;
    if (fp.y < lvl) {
      let fw = tO / max(F.proj[1][1] * F.viewport.y * 0.5, 1.0);
      let ca = uwCaustic(fp, fw);
      let lit = shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc);
      op *= 1.0 + ca * UW.hor.w * lit * sat(L.y);
      op *= exp(-UW.sig.rgb * max(lvl - fp.y, 0.0) * UW.cau.w);
    }
    body += op * (Top / nOp);
    // dashed outline of the original block footprint where the ground (or anything) crosses it
    if (UW.foot.w > 0.5) {
      let sd = abs(uwFoot(fp.xz));
      let fwl = tO / max(F.proj[1][1] * F.viewport.y * 0.5, 1.0);
      let wdt = max(0.008, fwl * 1.2);
      let line = 1.0 - smoothstep(wdt, wdt * 1.6, sd);
      let dd = fract((fp.x + fp.z) / 0.09);
      let dash = smoothstep(0.0, 0.08, dd) * (1.0 - smoothstep(0.55, 0.63, dd));
      body = mix(body, vec3f(1.0, 0.97, 0.9) * 1.4, line * dash * 0.9 * (nOp / ns));
    }
  }
  if (nOp < ns && tS < 1e5) {
    // the underside of the surface: Snell's window inside the critical angle, the mirrored water beyond it
    let ps = eye + rd * tS;
    let Nu = uwSurfN(ps.xz, t, tS);
    let Nd = -Nu;
    let rl = reflect(rd, Nd);
    let web = aqEdge(ps.xz * 2.2 + Nu.xz * 3.0, t * 0.6);
    let mirror = (uwIns(rl, lvl) * 0.55 + UW.top.rgb * 1.05) * (0.85 + 0.7 * exp(-web * 9.0) * exp(-tS / 10.0));
    var cs = mirror;
    let rf = refract(rd, Nd, 1.22);
    if (dot(rf, rf) > 1e-4) {
      let r = normalize(rf);
      let ct = sat(r.y);
      let fr = 0.02 + 0.98 * pow(1.0 - ct, 5.0);
      let lh = L.xz * 1.22;
      let la = vec3f(lh.x, sqrt(max(1.0 - dot(lh, lh), 0.0)), lh.y);
      let sun = pow(sat(dot(r, la)), 300.0) * 6.0 + pow(sat(dot(r, la)), 12.0) * 0.5;
      let sky = mix(UW.top.rgb * 1.6, UW.sky.rgb, smoothstep(0.1, 0.9, ct)) + UW.sky.rgb * sun;
      cs = sky * (1.0 - fr) + mirror * fr;
    }
    body += cs * uwTr(tS) * (1.0 - nOp / ns);
  }
  body += ins * (vec3f(1.0) - Tall);

  // light shafts: march the view ray, look up along the light to the surface pattern; casters cut them
  if (UW.low.w > 0.0) {
    let tMax = min(t0, UW.eyeK.z);
    let jit = ign(fc + vec2f(f32(i32(t * 30.0) % 64) * 5.588, 0.0));
    let STEPS = 28;
    var acc = vec3f(0.0);
    var sPrev = 0.0;
    for (var i = 0; i < STEPS; i++) {
      let x = (f32(i) + jit) / f32(STEPS);
      let s = tMax * pow(x, 1.5);
      let ds = s - sPrev;
      sPrev = s;
      let q = eye + rd * s;
      let dz = max(lvl - q.y, 0.0) / max(L.y, 0.3);
      let sp = q.xz + L.xz * dz;
      let pat = uwShaftPat(sp, t) + 0.06;
      let occ = uwSh1(q);
      acc += exp(-UW.sig.rgb * (dz + s) - vec3f(pow(s / UW.top.w, 1.5))) * pat * occ * ds;
    }
    let mu = dot(rd, L);
    let gg = 0.55;
    let phase = (1.0 - gg * gg) / pow(1.0 + gg * gg - 2.0 * gg * mu, 1.5) * 0.14;
    let endOn = 1.0 - 0.8 * smoothstep(0.75, 0.98, mu);
    body += acc * F.sunColor.rgb * mix(vec3f(1.0), UW.top.rgb, 0.4) * UW.low.w * phase * endOn;
  }
  if (nv > 0) {
    // smoke darkens, the hot mouth glows
    let smoke = sat(pl.x);
    let smokeCol = ins * 0.3 + vec3f(0.006, 0.0055, 0.005) + vec3f(1.0, 0.4, 0.15) * pl.w * 0.5;
    body = mix(body, smokeCol, smoke * 0.6);
  }
  return vec4f(body, 1.0);
}
`;

/**
 * Full-screen water volume for the transparent hook.
 * cfg: sigma [r,g,b] extinction per unit, level (surface y), top / hor / low in-scatter (hex), haze (distance),
 *      caustics (strength), causticScale (6), causticSharp (8), waves (0.0022), darken (0, downwelling darkening),
 *      sky (hex, Snell's window), ripple (3.2), shafts (strength), base (block bottom y), foot {hw, hd, r},
 *      causticDepth (0.55), deepDarken (0), deepRamp (2.3), shaftReach (14), vents [[x, topY, z, r]...], plume (1), outline
 * Returns { draw(ctx), set(partialCfg), ready, dispose }.
 */
export function createWaterVolume(engine, scene, cfg) {
  const dev = engine.device;
  const c = { causticScale: 6, causticSharp: 8, waves: 0.0022, darken: 0, ripple: 3.2, causticDepth: 0.55, deepDarken: 0, deepRamp: 2.3,
    shaftReach: 14, plume: 1, outline: 0, vents: [], ...cfg };
  const U = new Float32Array(36 + MAX_VENTS * 4);
  const buf = dev.createBuffer({ label: 'uw-volume', size: U.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let disposed = false;
  const write = () => {
    const col = (h) => E.color(h);
    const sky = col(c.sky);
    U.set([...c.sigma, c.level], 0);
    U.set([...col(c.top), c.haze], 4);
    U.set([...col(c.hor), c.caustics], 8);
    U.set([...col(c.low), c.shafts], 12);
    U.set([c.foot.hw, c.foot.hd, c.foot.r, c.outline ? 1 : 0], 16);
    U.set([c.causticScale, c.causticSharp, c.waves, c.darken], 20);
    U.set([sky[0] * 1.25, sky[1] * 1.25, sky[2] * 1.25, c.ripple], 24);
    U.set([c.base, Math.min(MAX_VENTS, c.vents.length), c.plume, c.causticDepth], 28);
    U.set([c.deepDarken, c.deepRamp, c.shaftReach, 0], 32);
    for (let i = 0; i < MAX_VENTS; i++) U.set(c.vents[i] || [0, 0, 0, 0], 36 + i * 4);
    if (!disposed) dev.queue.writeBuffer(buf, 0, U);
  };
  write();
  const S = GPUShaderStage;
  const layout = dev.createBindGroupLayout({ label: 'uw-volume', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg = dev.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: buf } }] });
  let pipe = null;
  const report = (m) => { E.gpuErrors.push('uw-volume: ' + m); console.error('[uw-volume] ' + m); };
  const ready = (async () => {
    const code = E.WGSL.frame + E.WGSL.trans + VOL_WGSL.replaceAll('${SAMPLES}', String(engine.formats.sampleCount));
    const mod = dev.createShaderModule({ label: 'uw-volume', code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `uw-volume wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn(s); }
    if (bad) return false;
    dev.pushErrorScope('validation');
    let p = null;
    try {
      p = await dev.createRenderPipelineAsync({ label: 'uw-volume',
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout, engine.layouts.trans] }),
        vertex: { module: mod, entryPoint: 'vs_vol', buffers: [] },
        fragment: { module: mod, entryPoint: 'fs_vol', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'none' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'always' },
        multisample: { count: engine.formats.sampleCount } });
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (disposed || !p) return false;
    pipe = p; scene.changed();
    return true;
  })();
  const draw = (ctx) => {
    if (disposed || !pipe) return;
    const p = ctx.pass;
    p.setPipeline(pipe); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg); p.setBindGroup(2, ctx.bindGroups.trans);
    p.draw(3);
  };
  const set = (o) => { Object.assign(c, o); write(); scene.changed(); };
  const dispose = () => { if (disposed) return; disposed = true; buf.destroy(); };
  return { draw, set, ready, dispose, cfg: c };
}

/** Compile + async pipeline helper with error reporting (label prefix). */
export function pipeKit(engine, tag) {
  const dev = engine.device;
  const report = (m) => { E.gpuErrors.push(tag + ': ' + m); console.error('[' + tag + '] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[' + tag + '] ' + s); }
    return bad ? null : mod;
  };
  const pipeline = async (desc) => {
    dev.pushErrorScope('validation');
    let p = null;
    try { p = await dev.createRenderPipelineAsync(desc); } catch (e) { report(desc.label + ' pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report(desc.label + ' pipeline ' + err.message); return null; }
    return p;
  };
  return { compile, pipeline, report };
}

/** Jittered-grid scatter over a square area: calls fn(x, z, rnd) for each candidate whose cell passes `keep`. */
export function scatter(rnd, cellSize, extent, fn, centre = [0, 0]) {
  const n = Math.ceil(extent / cellSize);
  for (let j = -n; j < n; j++) for (let i = -n; i < n; i++) {
    const x = centre[0] + (i + rnd()) * cellSize, z = centre[1] + (j + rnd()) * cellSize;
    fn(x, z, rnd);
  }
}
