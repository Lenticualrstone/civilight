// Civilight 3D prototype — "빙하" EXTENDED: the frozen-sea BLOCK (scenes/glacier.js) kept exactly as the centre of a
// polar sea that continues outward to a tidewater glacier front (full-bleed square background, no block).
//
// What is the same as the block (built by createGlacier itself, extended mode):
//   seed, the fracture field of the fast ice (same seeds, same Voronoi cracks, the same open lead and pressure ridges),
//   the plates, snow drifts and keels, the drifting floes / pancakes / bergs / brash with their gyre and the live sim
//   (taps ripple and push the floes), palette, materials, low polar sun and blue-hour environment.
// What is switched off: the side cut + bottom cap, the floor, the water block's glass-like walls; the fast ice is no
//   longer cut flush with the block sides — the plates that crossed the cut continue.
// What is added around it:
//   • the fracture field continues: more seeds thrown at the block's own spacing outside the block's seed box, the same
//     crack rule (hairlines, open cracks, the ridges closed), the same plate builder (outlines, rings and keels coarser
//     with distance), snow drifts, the two pressure ridges continued past both sides and a third one further back;
//   • the pack ice in front continues with the same rule (floes thinning toward the open water, bands of pack and open
//     water), plus bergy bits, pancake fields and brash clusters at the block's density;
//   • one bed grid aligned with the block's own bed grid (same vertices inside), deepening slowly outside, rising at the
//     back into the calving front of a tidewater glacier (a blue, fluted ice cliff, a crevassed white top climbing away)
//     that closes the view: no sky in frame;
//   • one sea surface: the block's sim inside the footprint (blended out at the old border), the block's swell and a
//     longer swell outside, tap ripples outside; the block's water colours, absorption, foam and caustics.
//
//   import { createGlacierExtended } from './scenes/glacier-extended.js';
//   const x = createGlacierExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(pointerEvent, vp); x.setOutline(true); x.dispose();

import * as E from '../engine.js';
import { createGlacier, GLACIER_ENV, _glacierInternal as GI } from './glacier.js';
import { COAST_DIMS, coastTerrainColor } from './coast.js';
import { _coastExtInternal as CX } from './coast-extended.js';
import { cl, sm, rrSdf, axisCoords, camFrame, wedge, scatter, extCamera, gridMesh, outlineRibbon, createOutline, pipeTools } from './extend-terrain.js';

const V = E.vec3;
const D = COAST_DIMS;
const YAW = 0.62;
const FW = [-Math.sin(YAW), -Math.cos(YAW)], RT = [Math.cos(YAW), -Math.sin(YAW)];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ───────────────────────────── WGSL: the coast-extended sea (copied; refraction from the slope only, as the glacier block) ─────────────────────────────
const GX_WGSL = /* wgsl */`
struct ExtU {
  dims: vec4f,     // half width, half depth, corner radius, sim cell
  grid: vec4f,     // nx, nz, 1/dx, 1/dz
  origin: vec4f,   // centre x, slab bottom y, centre z, water level y
  deep: vec4f,     // colour kept after 1 unit of water (linear), absorption
  shallow: vec4f,  // in-scatter tint, refraction strength
  foamC: vec4f,    // foam rgb, caustic strength
  swell: vec4f,    // dir x, dir z, amplitude, speed
  zen: vec4f,      // sky zenith rgb, debug view
  hor: vec4f,      // sky horizon rgb, outer swell amplitude
  blend: vec4f,    // sim fade width inside the border, outline on, path cap, sky reflection
  rip: array<vec4f, 16>,   // x, z, start time, amplitude
};
@group(1) @binding(0) var simTex: texture_2d<f32>;   // r: height, g: foam, b: signed bed depth, a: inside
@group(1) @binding(1) var<uniform> XU: ExtU;

fn simTexel(i: vec2i) -> vec4f {
  let mx = vec2i(i32(XU.grid.x) - 1, i32(XU.grid.y) - 1);
  return textureLoad(simTex, clamp(i, vec2i(0, 0), mx), 0);
}
fn simAt(p: vec2f) -> vec4f {
  let g = (p - XU.origin.xz + XU.dims.xy) * XU.grid.zw - vec2f(0.5);
  let fl = floor(g);
  let f = g - fl;
  let i0 = vec2i(fl);
  let a = simTexel(i0);
  let b = simTexel(i0 + vec2i(1, 0));
  let c = simTexel(i0 + vec2i(0, 1));
  let d = simTexel(i0 + vec2i(1, 1));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
// rounded-square footprint: signed distance (> 0 outside) and the sim weight (1 inside, 0 at the border)
fn footSdf(p: vec2f) -> f32 {
  let q = abs(p - XU.origin.xz) - (XU.dims.xy - vec2f(XU.dims.z));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - XU.dims.z;
}
fn simW(p: vec2f) -> f32 { return 1.0 - smoothstep(-XU.blend.x, -0.005, footSdf(p)); }
// the block's gentle swell (height, d/dx, d/dz); fw = world size of a pixel / cell (fades waves it cannot carry)
fn swellAt(p: vec2f, t: f32, fw: f32) -> vec3f {
  let dir = normalize(XU.swell.xy);
  let side = vec2f(-dir.y, dir.x);
  var dirs = array<vec2f, 3>(dir, normalize(dir + side * 0.35), normalize(dir - side * 0.5));
  var ks = array<f32, 3>(11.0, 19.0, 31.0);
  var am = array<f32, 3>(1.0, 0.45, 0.2);
  var h = 0.0;
  var gr = vec2f(0.0);
  for (var i = 0; i < 3; i++) {
    let k = ks[i];
    let d = dirs[i];
    let a = am[i] * XU.swell.z * (1.0 - smoothstep(0.5, 1.4, k * fw));
    let w = sqrt(k * 2.5) * XU.swell.w;
    let ph = dot(p, d) * k - t * w + f32(i) * 1.7;
    h += a * sin(ph);
    gr += a * k * cos(ph) * d;
  }
  return vec3f(h, gr);
}
// longer swell further out (zero inside the block; weighted by the caller)
fn outerWaves(p: vec2f, t: f32, fw: f32) -> vec3f {
  let wd = normalize(XU.swell.xy);
  var h = 0.0;
  var g = vec2f(0.0);
  var k = 2.6;
  var a = 1.0;
  for (var i = 0; i < 7; i++) {
    let ang = (f32(i) * 0.83 - 2.4) * 0.38;
    let ca = cos(ang);
    let sa = sin(ang);
    let d = vec2f(wd.x * ca - wd.y * sa, wd.x * sa + wd.y * ca);
    let w = sqrt(2.5 * k) * XU.swell.w;
    let ph = dot(p, d) * k - t * w + f32(i) * 2.3;
    let fade = 1.0 - smoothstep(0.4, 1.2, k * fw);
    h += a * fade * sin(ph);
    g += a * fade * k * cos(ph) * d;
    k *= 1.41;
    a *= 0.66;
  }
  return vec3f(h, g) * XU.hor.w;
}
fn ripplesAt(p: vec2f, t: f32) -> vec4f {   // height, gradient, foam
  var o = vec4f(0.0);
  for (var i = 0; i < 16; i++) {
    let R = XU.rip[i];
    if (R.w <= 0.0) { continue; }
    let age = t - R.z;
    if (age < 0.0 || age > 7.0) { continue; }
    let dv = p - R.xy;
    let r = length(dv) + 1e-4;
    let dir = dv / r;
    let fr = r - 0.3 * age;
    let w = 0.03 + 0.07 * age;
    let env = exp(-fr * fr / (w * w)) * exp(-age * 0.75) / sqrt(1.0 + 6.0 * r);
    let s = sin(42.0 * fr);
    o.x += R.w * s * env;
    let dhr = R.w * env * (42.0 * cos(42.0 * fr) - s * 2.0 * fr / (w * w));
    o.y += dhr * dir.x;
    o.z += dhr * dir.y;
    o.w += R.w * 10.0 * env * exp(-age * 1.6);
  }
  return o;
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
fn skyCol(d: vec3f) -> vec3f {
  let h = max(d.y, 0.0);
  var c = mix(XU.hor.rgb, XU.zen.rgb, pow(sat(h / 0.55), 0.6));
  let L = normalize(F.sunDir.xyz);
  c += XU.hor.rgb * 0.18 * pow(sat(dot(normalize(d), L)), 6.0) * (1.0 - sat(h * 2.0));
  return c;
}
`;

const GSEA_WGSL = /* wgsl */`
struct WOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) bed: f32,
  @location(2) cell: f32,
};
@vertex fn vs_sea(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> WOut {
  var o: WOut;
  let t = F.camPos.w;
  let ws = simW(p.xz);
  var bed = uv.y;
  var hs = 0.0;
  if (ws > 0.0) { let s = simAt(p.xz); hs = s.x; bed = mix(bed, s.z, ws); }
  let sw = swellAt(p.xz, t, uv.x);
  let wo = smoothstep(0.0, 1.5, footSdf(p.xz));
  let ow = outerWaves(p.xz, t, uv.x);
  let rp = ripplesAt(p.xz, t);
  var w = p;
  w.y = XU.origin.w + hs * ws + sw.x * sat(bed * 6.0) + ow.x * wo * sat(bed * 3.0) + rp.x * (1.0 - ws) * (1.0 - smoothstep(0.03, 0.12, uv.x));
  o.wp = w;
  o.bed = bed;
  o.cell = uv.x;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}

@fragment fn fs_sea(v: WOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fw = max(length(fwidth(v.wp.xz)), 1e-5);
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let ws = simW(v.wp.xz);
  var s = vec4f(0.0);
  if (ws > 0.0) { s = simAt(v.wp.xz); }
  let wo = smoothstep(0.0, 1.5, footSdf(v.wp.xz));
  let bedV = mix(v.bed, s.z, ws);
  let swA = sat(bedV * 6.0);
  let rp = ripplesAt(v.wp.xz, t);

  // normal: sim slope (centre) + the block's swell + capillary detail + outer swell + tap ripples
  let e = XU.dims.w;
  var g = vec2f(0.0);
  if (ws > 0.0) {
    let hx = simAt(v.wp.xz + vec2f(e, 0.0)).x - simAt(v.wp.xz - vec2f(e, 0.0)).x;
    let hz = simAt(v.wp.xz + vec2f(0.0, e)).x - simAt(v.wp.xz - vec2f(0.0, e)).x;
    g = vec2f(hx, hz) / (2.0 * e) * ws;
  }
  let sw = swellAt(v.wp.xz, t, fw);
  g += sw.yz * swA;
  let rpp = v.wp.xz * 55.0;
  let cap = vec2f(vnoise(rpp + vec2f(t * 0.9, t * 0.4)), vnoise(rpp * 1.3 + vec2f(5.2 - t * 0.3, 1.7 - t * 1.0))) - vec2f(0.5);
  g += cap * 0.07 * swA * (1.0 - smoothstep(0.6, 1.3, fw * 55.0));
  let ow = outerWaves(v.wp.xz, t, fw);
  g += ow.yz * wo * sat(bedV * 3.0);
  g += rp.yz * (1.0 - ws);
  let N = normalize(vec3f(-g.x, 1.0, -g.y));
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  // thickness behind the surface
  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);

  // screen-space refraction (fall back when the refracted sample lies in front of the water)
  let Nv = (F.view * vec4f(N - vec3f(0.0, 1.0, 0.0), 0.0)).xyz;   // slope only (as the glacier block: no ghost floe edges)
  let kref = XU.shallow.w * 0.05 * sat(thick0 * 3.0);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  let hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  let fp = hp.xyz / hp.w;
  var bg = sampleOpaque(ruv);

  // caustics on the floor, bent by the live surface slope (centre), only where the key light reaches
  let wlev = XU.origin.w;
  let dv = wlev - fp.y;
  if (dv > 0.0 && dr < 1.0) {
    let ce = XU.dims.w * 2.0;
    var bend = vec2f(0.0);
    if (ws > 0.0) {
      bend = vec2f(simAt(fp.xz + vec2f(ce, 0.0)).x - simAt(fp.xz - vec2f(ce, 0.0)).x,
                   simAt(fp.xz + vec2f(0.0, ce)).x - simAt(fp.xz - vec2f(0.0, ce)).x) / (2.0 * ce) * ws;
    }
    let L0 = normalize(F.sunDir.xyz);
    let cp = fp.xz + L0.xz * dv * 0.6 + bend * dv * 2.0;
    let farC = smoothstep(0.35, 0.9, fw * 9.5);
    var ca = 0.12;
    if (farC < 1.0) { ca = mix(caustic(cp, t), 0.12, farC); }
    ca *= exp(-dv * 3.0) * smoothstep(0.0, 0.03, dv);
    let lit = shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc);
    bg *= 1.0 + ca * XU.foamC.w * lit * sat(L0.y);
  }

  // Beer-Lambert absorption along the path, plus soft in-scatter in the water tint
  let pathL = min(distance(v.wp, fp), XU.blend.z);
  let sigma = -log(max(XU.deep.rgb, vec3f(0.002))) * XU.deep.w;
  let T = exp(-sigma * pathL);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, N, fc);
  let scat = XU.shallow.rgb * XU.deep.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.12 + F.sunColor.rgb * 0.02 * mix(0.4, 1.0, sh));
  let body = bg * T + scat * (vec3f(1.0) - T);

  // Fresnel reflection (the visible sky) + key-light glint
  let f0 = 0.02;
  let fr = f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0);
  var R = reflect(-Vd, N);
  R.y = abs(R.y);
  // the block reflects the environment; further out the visible sky takes over (same at the block, sky at the horizon)
  let refl = mix(envColor(R, 0.05, 1.0) * F.ambient.w, skyCol(R), XU.blend.w * smoothstep(0.0, 3.5, footSdf(v.wp.xz)));
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nh = sat(dot(N, H));
  let vh = sat(dot(Vd, H));
  let a = 0.12 * 0.12;
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * sh, vec3f(40.0));
  var c = body * (1.0 - fr) + refl * fr + spec;

  // foam: crests (sim) and taps, and a lapping band along the shallows — the block's rule; outside the block the depth
  // comes from the baked bed (per vertex)
  let hNow = mix(rp.x, s.x, ws);
  let gap = mix(v.bed, s.z, ws) + hNow;
  let lap = 0.5 + 0.5 * sin(t * 1.4 - bedV * 60.0);
  let shore = 1.0 - smoothstep(0.0, 0.018 + 0.02 * lap, gap);
  var ft = foamTex(v.wp.xz, t);
  ft = mix(ft, 0.5, smoothstep(0.4, 1.0, fw * 34.0));
  let crest = sat(s.y * ws + rp.w * (1.0 - ws));
  let foam = sat(max(shore * (0.5 + 0.6 * ft), crest * smoothstep(0.3, 0.75, ft + crest * 0.4)));
  let foamCol = XU.foamC.rgb * (irradiance(N) * 0.9 + F.sunColor.rgb * nl * sh * 0.3);
  c = mix(c, foamCol, foam * 0.85);
  c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.006, gap));

  let dk = i32(XU.zen.w + 0.5);
  if (dk == 1) { return vec4f(vec3f(ws, wo, 0.0), 1.0); }
  if (dk == 2) { return vec4f(N * 0.5 + 0.5, 1.0); }
  if (dk == 3) { return vec4f(vec3f(foam), 1.0); }
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// ───────────────────────────── camera ─────────────────────────────
/** Low and close over the water: the block's yaw, looking slightly down; the glacier front closes the back. */
export function glacierExtendedCamera({ fov = 46, yaw = YAW, pitch = 0.31, distance = 2.8, tx = 0.0, ty = 0.43, tz = -0.2 } = {}) {
  return extCamera({ target: [tx, D.base + ty, tz], yaw, pitch, distance, fov, near: 0.03, far: 400 });
}
export const GLACIER_EXT_VIEWPORT = { radius: 0 };
const CLIFF = 3.35;   // distance of the glacier front behind the block centre (view axis)

// ───────────────────────────── bed + glacier (pure) ─────────────────────────────
export function makeGlacierExtShape(bedShape, seed = 23) {
  const { slab, level, seaDepth } = D, hw = slab.width / 2, r = slab.radius;
  const n2 = E.makeNoise(seed + 611);
  const sdf = (x, z) => rrSdf(x, z, hw, hw, r);
  const frontAt = (b) => CLIFF + 0.4 * n2.fbm2(b * 0.28 + 3.1, 1.7, { octaves: 3 }) + 0.06 * n2.simplex2(b * 2.1, 5.5);
  /** Glacier surface height (above the slab bottom) and crevasse depth, at view coords (a, b). */
  const ice = (x, z, a, b, aF) => {
    const climb = sm(aF, aF + 7, a) * (0.9 + 0.4 * n2.fbm2(x * 0.12, z * 0.12, { octaves: 3 })) + 2.2 * sm(aF + 5, aF + 20, a);
    const hum = 0.05 * n2.fbm2(x * 0.9 + 1.3, z * 0.9 - 2.2, { octaves: 3 });
    // crevasses: narrow grooves across the flow (flow runs toward the camera, so they run along b), denser near the front
    const cv = Math.pow(1 - Math.abs(n2.simplex2(a * 2.6 + 0.35 * n2.simplex2(x * 0.7, z * 0.7), b * 0.55)), 14) * (0.4 + 0.6 * sm(aF + 3, aF, a));
    return { y: level + 0.5 + 0.12 * n2.fbm2(b * 0.4 - 1.1, 2.2, { octaves: 2 }) + climb + hum - 0.07 * cv, cv };
  };
  const heightAt = (x, z) => {
    const sd = sdf(x, z), h0 = bedShape.height(x, z);
    if (sd <= 0) return h0;
    const W = sm(0, 2.0, sd);
    let y = h0 - W * 0.22 * (1 - Math.exp(-sd * 0.35));   // the sea deepens slowly past the block
    const a = x * FW[0] + z * FW[1], b = x * RT[0] + z * RT[1], aF = frontAt(b);
    const g = sm(aF - 0.05, aF + 0.07, a);
    if (g > 0) {
      // the calving front: vertical flutes, a wave-cut notch, the face leaning out a little at the top
      const flute = 0.035 * n2.simplex2(b * 9.0, 0.3) + 0.02 * n2.simplex2(b * 23, 1.9);
      const top = ice(x, z, a + flute, b, aF).y;
      y = y + (top - y) * g * W;
    }
    return y;
  };
  const info = (x, z) => {
    const a = x * FW[0] + z * FW[1], b = x * RT[0] + z * RT[1], aF = frontAt(b);
    return { a, b, aF, cv: a > aF ? ice(x, z, a, b, aF).cv : 0 };
  };
  return { heightAt, sdf, info, frontAt, seaDepth };
}

function buildBed(bedShape, ext, geoPal, pal, cam, lim, o) {
  const { slab, nx, level } = D, dx = slab.width / nx;
  const xs = axisCoords(slab.width, nx, o.bedFine ?? 30, o.bedRatio ?? 1.03, o.bedExtent ?? 160), zs = xs;
  const NX = xs.length, NZ = zs.length, NN = NX * NZ;
  const keep = wedge(xs, zs, cam, lim, o.nearR2 ?? 9);
  const need = new Uint8Array(NN);
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (keep(i, j))
    for (let b = -1; b <= 2; b++) for (let a = -1; a <= 2; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < NX && jj < NZ) need[jj * NX + ii] = 1; }
  const Hn = new Float32Array(NN);
  for (let k = 0; k < NN; k++) if (need[k]) Hn[k] = ext.heightAt(xs[k % NX], zs[(k / NX) | 0]);
  const bedColor = coastTerrainColor(bedShape, geoPal), H0 = bedShape.height, e = dx * 0.5;
  const c = (k) => E.color(k);
  const snow = c(pal.snow), shade = c(pal.snowShade), face = c(pal.iceSide), faceLow = c(pal.iceSideLow), deepIce = c(pal.keelDeep), rim = c(pal.iceRim);
  const mesh = gridMesh(xs, zs, keep, (i, j, v, P, N, U, C) => {
    const k = j * NX + i, x = xs[i], z = zs[j], y = Hn[k];
    let nrm;
    if (ext.sdf(x, z) < 0.03) nrm = V.norm([-(H0(x + e, z) - H0(x - e, z)) / (2 * e), 1, -(H0(x, z + e) - H0(x, z - e)) / (2 * e)]);
    else {
      const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(NZ - 1, j + 1);
      nrm = V.norm([-(Hn[j * NX + ir] - Hn[j * NX + il]) / (xs[ir] - xs[il]), 1, -(Hn[ju * NX + i] - Hn[jd * NX + i]) / (zs[ju] - zs[jd])]);
    }
    const cell = Math.max(xs[Math.min(NX - 1, i + 1)] - xs[i], zs[Math.min(NZ - 1, j + 1)] - zs[j]);
    let col = bedColor(x, z, y, nrm, 1 - sm(0.03, 0.09, cell));
    if (y > level - 0.03) {
      // glacier: snow on the top, crevasses blue, the calving face blue ice (deeper blue low down and in the flutes)
      const inf = ext.info(x, z), up = sm(0.45, 0.75, nrm[1]);
      const hgt = cl((y - level) / 0.5);
      const faceC = mix3(mix3(deepIce, faceLow, sm(0.0, 0.35, hgt)), mix3(face, rim, 0.4), sm(0.35, 0.95, hgt));
      const top = mix3(mix3(shade, snow, 0.55 + 0.45 * sm(0.8, 0.98, nrm[1])), faceLow, sm(0.15, 0.6, inf.cv));
      col = mix3(faceC, top, up);
      col = mix3(col, bedColor(x, z, y, nrm), sm(level, level - 0.03, y));
    }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    N.set(nrm, v * 3); C.set(col, v * 3); U[v * 2] = cell;
  });
  return { mesh, grid: [NX, NZ] };
}

// ───────────────────────────── outer ice (the block's builders) ─────────────────────────────
function extRidges() {
  const [R0, R1] = GI.RIDGES;
  return [
    [[-4.2, -1.05], [-3.4, -0.86], [-2.6, -1.02], [-1.8, -0.9], ...R0, [1.8, -0.98], [2.4, -0.82], [3.1, -0.96], [3.9, -0.84]],
    [...R1, [1.5, -0.22], [2.0, -0.08], [2.6, -0.02], [3.3, 0.12]],
    [[-4.0, -1.9], [-3.0, -1.75], [-2.0, -1.95], [-1.0, -1.7], [0.0, -1.9], [1.0, -1.75], [2.0, -1.62], [3.0, -1.5], [4.0, -1.35]],
    [[-4.0, -2.7], [-2.8, -2.55], [-1.6, -2.75], [-0.4, -2.5], [0.8, -2.62], [2.0, -2.4], [3.2, -2.3]],
  ];
}

function lodFor(eye) {
  const near = GI.plateSpec;   // (keep the import live for readers: plates use the block's plateSpec)
  void near;
  return (cell, c) => {
    const d = Math.hypot(c[0] - eye[0], c[1] - eye[2]);
    const sp = 0.0065 * Math.max(1, d / 0.9);
    if (d < 2.2) return { sp, keel: d < 2.0 };
    if (d < 4.0) return { sp, rings: [1, 0.978, 0.92, 0.81, 0.63, 0.38, 0.11], keel: false, snow: d < 3.2 };
    return { sp, rings: [1, 0.95, 0.75, 0.45, 0.15], keel: false, snow: false };
  };
}

/** Pack floes (outer cells), bergy bits, pancakes and brash in the open water: static, merged by material. */
function buildOuterPack(layout, outerFloes, pal, seed, eye, inView, avoid) {
  const n = E.makeNoise(seed + 41 + 1000), rng = E.makeNoise(seed + 43 + 1000), col = GI.iceColors(pal);
  const lod = lodFor(eye);
  const trans = [], keel = [], opaque = [], snow = [], bergT = [], bergK = [];
  const bodies = [];
  for (const cell of layout.cells.filter((c) => c.outer && !c.fast)) {
    const c0 = GI.polyCentroid(cell.poly);
    if (!inView(c0[0], c0[1], 0.2)) continue;
    const L = lod(cell, c0);
    const ol = GI.makeOutline(cell.poly, { sp: L.sp, jag: 0.004, chamfer: 0.016, seed: cell.seed });
    const [ox, oz] = ol.c;
    const area = Math.abs(GI.polyArea(cell.poly)), rad = Math.sqrt(area / Math.PI);
    const fb = 0.009 + 0.008 * cl(rad / 0.12) + 0.003 * rng.rand();
    const spec = GI.plateSpec(n, col, { ox, oz, fb, draft: fb * 1.4, seed: cell.seed, bevel: 0.002 });
    if (L.rings) spec.rings = L.rings;
    if (L.keel === false) spec.under = [[GI.DELTA, 1], [-fb * 1.4, 0.8]];
    const p = GI.buildPiece(ol, spec);
    if (rad > 0.05) { trans.push(GI.translate(GI.concat([p.top, p.side, p.cap]), [ox, 0, oz])); keel.push(GI.translate(p.keel, [ox, 0, oz])); }
    else opaque.push(GI.translate(GI.concat([p.top, p.side, p.keel]), [ox, 0, oz]));
    if (L.snow !== false && rng.rand() < 0.45 + 0.3 * cl(rad / 0.12)) {
      const sn = GI.buildSnow(ol, spec.topY, (x, z, s) => {
        const a = sm(-0.35, 0.25, n.fbm2((x + ox) * 3 + 9, (z + oz) * 3, { octaves: 2 }));
        return 0.012 * a * (0.5 + 0.5 * n.fbm2((x + ox) * 11, (z + oz) * 6, { octaves: 2 })) * sm(0.97, 0.75, s) - 0.002;
      }, pal);
      if (sn) snow.push(GI.translate(sn, [ox, 0, oz]));
    }
    bodies.push([ox, oz, rad * 1.1]);
  }
  for (const f of outerFloes) bodies.push(f);
  const free = (x, z, r) => !avoid(x, z, r) && bodies.every((b) => Math.hypot(b[0] - x, b[1] - z) > b[2] + r + 0.02);
  // bergy bits (the block: 3 on ~3 unit² of open water) — sizes from the block's own bergs
  const BERGS = [[0.15, 0.085, 0.17], [0.095, 0.055, 0.11], [0.06, 0.035, 0.07]];
  let nb = 0;
  const open = (x, z) => layout.breakup(x, z) > 0.3;
  scatter({ target: [eye[0], 0, eye[2]], yaw: YAW, pitch: 0, distance: 0 }, 0.9, seed + 71, 7, 2, (x, z, d, rnd) => {
    if (nb >= 6 || !open(x, z) || rnd() > 0.5 * sm(8, 3, d) / 2) return;
    const [R0, fb0, dr0] = BERGS[Math.floor(rnd() * 3)], k = 0.8 + 0.5 * rnd(), R = R0 * k;
    if (!free(x, z, R * 1.3)) return;
    const corners = 6 + Math.floor(rnd() * 3), poly = [];
    for (let q = 0; q < corners; q++) { const a = (q + 0.35 * (rnd() - 0.5)) / corners * Math.PI * 2 + nb; const rr = R * (0.85 + 0.3 * rnd()); poly.push([x + Math.cos(a) * rr, z + Math.sin(a) * rr * (0.8 + 0.2 * rnd())]); }
    const ol = GI.makeOutline(poly, { sp: 0.0055 * Math.max(1, d / 2), jag: 0.005, chamfer: 0.02, seed: 400 + nb });
    const p = GI.buildPiece(ol, GI.bergSpec(n, col, { fb: fb0 * k, draft: dr0 * k, seed: nb + 7, R }));
    bergT.push(GI.translate(GI.concat([p.top, p.side, p.cap]), [ol.c[0], 0, ol.c[1]])); bergK.push(GI.translate(p.keel, [ol.c[0], 0, ol.c[1]]));
    bodies.push([x, z, R * 1.1]); nb++;
  });
  // pancake fields and brash clusters (the block: 22 pancakes in 4 fields, 9 brash clusters)
  let np = 0, nbr = 0;
  const field = (x, z) => sm(0.1, 0.5, n.fbm2(x * 0.9 + 11, z * 0.9 - 4, { octaves: 2 }));
  scatter({ target: [eye[0], 0, eye[2]], yaw: YAW, pitch: 0, distance: 0 }, 0.9, seed + 73, 6, 20, (x, z, d, rnd) => {
    if (layout.breakup(x, z) < 0.15) return;
    const fall = sm(7, 2.5, d);
    if (rnd() < 0.5) {
      if (np >= 140 || rnd() > 9 * field(x, z) * fall / 20) return;
      const R = 0.026 + 0.045 * rnd() ** 1.5;
      if (!free(x, z, R)) return;
      const M = Math.max(14, Math.round(2 * Math.PI * R / (0.0055 * Math.max(1, d / 1.5)))), pts = [];
      const lobes = 0.08 * rnd();
      for (let k = 0; k < M; k++) {
        const a = (k / M) * Math.PI * 2, rr = R * (1 + lobes * Math.sin(a * 3 + x * 10) + 0.06 * n.fbm2(Math.cos(a) * 1.5 + x * 20, Math.sin(a) * 1.5 + z * 20, { octaves: 2 }));
        pts.push([Math.cos(a) * rr, Math.sin(a) * rr * (0.85 + 0.15 * rnd())]);
      }
      const ol = { pts, cut: new Array(M).fill(0), c: [x, z] };
      const p = GI.buildPiece(ol, GI.pancakeSpec(n, col, { ox: x, oz: z, fb: 0.006 + 0.003 * rnd(), draft: 0.014, seed: np }));
      opaque.push(GI.translate(GI.concat([p.top, p.side, p.keel]), [x, 0, z]));
      bodies.push([x, z, R * 1.02]); np++;
    } else {
      if (nbr >= 40 || rnd() > 1.7 * fall / 10) return;
      const R = 0.04 + 0.05 * rnd();
      if (!free(x, z, R)) return;
      opaque.push(GI.translate(GI.brashCluster(rng, col, R, Math.round((8 + 14 * R / 0.09) * (d < 4 ? 1 : 0.6)), 2000 + nbr * 50), [x, 0, z]));
      bodies.push([x, z, R]); nbr++;
    }
  });
  const m = (l) => (l.length ? GI.concat(l) : null);
  return { trans: m(trans), keel: m(keel), opaque: m(opaque), snow: m(snow), bergT: m(bergT), bergK: m(bergK), counts: { floes: trans.length + opaque.length - np - nbr, bergs: nb, pancakes: np, brash: nbr } };
}

// ───────────────────────────── createGlacierExtended ─────────────────────────────
/**
 * opts: seed (23), palette, drift, swell, iceDepth, slush, camera (partial glacierExtendedCamera() args or full
 *       OrbitCamera options), outline (false), outerSwell (0.004), reach (8.5: radius of the continued fracture field
 *       around the eye), wedgeMargin (0.3), autoUpdate, environment
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, block, ext, setOutline }.
 */
export function createGlacierExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 23, base = D.base, level = D.level, wl = base + level;
  const camOpt = opts.camera && opts.camera.target ? { ...glacierExtendedCamera(), ...opts.camera } : glacierExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.3);
  const { eye, fwd, right } = camFrame(camOpt);
  const inView = (x, z, pad = 0.2) => {
    const dx = x - eye[0], dz = z - eye[2], d = Math.hypot(dx, dz);
    if (d > (opts.reach ?? 8.5)) return false;
    return d < 1.0 || Math.abs(Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1])) < lim + pad / Math.max(d, 0.5);
  };
  const front = (x, z) => { const a = x * FW[0] + z * FW[1], b = x * RT[0] + z * RT[1]; return a - (CLIFF + 0.45 + 0.4 * Math.abs(Math.sin(b))); };
  const outerLayout = {
    box: [eye[0] - 10, eye[0] + 10, eye[2] - 10, eye[2] + 10], tries: opts.layoutTries ?? 90000,
    accept: (x, z) => inView(x, z, 0.5) && front(x, z) < 0,
    keep: (x, z) => inView(x, z, 0.35) && front(x, z) < 0,
  };
  const block = createGlacier(engine, scene, { extended: true, outerLayout, seed, palette: opts.palette, drift: opts.drift, swell: opts.swell,
    iceDepth: opts.iceDepth, slush: opts.slush, environment: opts.environment, autoUpdate: opts.autoUpdate });
  const pal = block.pal, layout = block.layout;
  const tBlock = performance.now();
  const ext = makeGlacierExtShape(block.bedShape, seed);
  const bed = buildBed(block.bedShape, ext, block.geoPal, pal, camOpt, lim, opts);
  const tBed = performance.now();

  // ── outer ice ──
  const items = [];
  const add = (m, mat, tr) => { if (!m || !m.indices.length) return null; const it = scene.add(m, mat, tr); items.push(it); return it; };
  const at = { position: [0, wl, 0] }, M = block.mats;
  const fastO = GI.buildFastIce(layout, pal, seed, { outer: true, cut: false, lod: lodFor(eye) });
  add(fastO.keel, M.keel, at);
  add(fastO.ice, M.ice, at);
  add(fastO.snow, M.snow, at);
  const allPolys = block.fast.polys.concat(fastO.polys);
  const ridgeO = GI.buildRidges(allPolys, block.fast.fb, seed, extRidges(), true, (x, z) => {
    // in view; thinned with distance (a slab is a few pixels there: the ridge still reads as continuous)
    const d = Math.hypot(x - eye[0], z - eye[2]);
    if (d > 6.5 || !inView(x, z, 0.1)) return false;
    const h = Math.abs(Math.sin(x * 127.1 + z * 311.7) * 43758.5453) % 1;
    return h < 1 - 0.65 * sm(2.5, 5.5, d);
  });
  add(ridgeO, { ...M.ice, transmission: 0.75, attenuationDistance: (opts.iceDepth ?? 0.13) * 0.7 }, at);
  const onPlate = (x, z) => GI.plateAt(allPolys, [x, z]);
  const avoid = (x, z, r) => ext.sdf(x, z) < r + 0.12 || ext.heightAt(x, z) > level - 0.05 || onPlate(x, z) || front(x, z) > -0.6;
  const pack = buildOuterPack(layout, [], pal, seed, eye, inView, avoid);
  add(pack.keel, M.keel, at);
  add(pack.trans, { ...M.ice }, at);
  add(pack.opaque, M.opaque, at);
  add(pack.snow, M.snow, at);
  add(pack.bergK, { ...M.keel, roughness: 0.35 }, at);
  add(pack.bergT, { ...M.ice, transmission: 0.42, roughness: 0.3, attenuationDistance: (opts.iceDepth ?? 0.13) * 1.4, scatter: 0.8 }, at);
  add(bed.mesh, { color: '#FFFFFF', roughness: 0.9 }, { position: [0, base, 0] });   // the block bed's material
  const tIce = performance.now();

  // ── sea (the coast-extended sea: sim inside, swell outside) ──
  const sea = CX.buildSea({ heightAt: ext.heightAt, sdf: ext.sdf }, camOpt, lim, { seaFine: opts.seaFine ?? 60, seaRatio: opts.seaRatio ?? 1.025, seaExtent: opts.seaExtent ?? 400 });
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [-0.4, 0.4, -0.9], radius: 3.6 };
  const dev = engine.device, UB = GPUBufferUsage, S = GPUShaderStage;
  const { slab, nx, nz } = D, dx = slab.width / nx, dz = slab.depth / nz, w = block.water;
  const U = new Float32Array(44 + 64);
  const zen = E.color(GLACIER_ENV.skyTop), hor = E.color(GLACIER_ENV.skyHorizon);
  U.set([slab.width / 2, slab.depth / 2, slab.radius, dx], 0);
  U.set([nx, nz, 1 / dx, 1 / dz], 4);
  U.set([0, base, 0, wl], 8);
  U.set([w.deep[0], w.deep[1], w.deep[2], w.absorption], 12);
  U.set([w.shallow[0], w.shallow[1], w.shallow[2], w.refraction], 16);
  U.set([w.foam[0], w.foam[1], w.foam[2], w.caustics], 20);
  U.set([w.dir[0], w.dir[1], w.swell, 1.0], 24);
  U.set([zen[0], zen[1], zen[2], 0], 28);
  U.set([hor[0], hor[1], hor[2], opts.outerSwell ?? 0.004], 32);
  U.set([opts.simFade ?? 0.16, 0, opts.pathCap ?? 6, opts.skyReflection ?? 0.6], 36);
  const ubuf = dev.createBuffer({ label: 'glacier-ext-u', size: U.byteLength, usage: UB.UNIFORM | UB.COPY_DST });
  let disposed = false;
  const writeU = () => { if (!disposed) dev.queue.writeBuffer(ubuf, 0, U); };
  writeU();
  const lay1 = dev.createBindGroupLayout({ label: 'glacier-ext', entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    { binding: 1, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: lay1, entries: [{ binding: 0, resource: block.simTex.createView() }, { binding: 1, resource: { buffer: ubuf } }] });
  const { compile, makePipe } = pipeTools(engine, 'glacier-ext');
  let pSea = null;
  const seaReady = (async () => {
    const mod = await compile('glacier-ext-sea', E.WGSL.frame + E.WGSL.trans + GX_WGSL + GSEA_WGSL);
    if (!mod) return false;
    const p = await makePipe('glacier-ext-sea', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lay1, engine.layouts.trans] }),
      vertex: { module: mod, entryPoint: 'vs_sea', buffers: [E.VERTEX_LAYOUT] },
      fragment: { module: mod, entryPoint: 'fs_sea', targets: [{ format: engine.formats.color }] },
      primitive: { cullMode: 'none' },
      depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
      multisample: { count: engine.formats.sampleCount } });
    if (disposed || !p) return false;
    pSea = p; scene.changed();
    return true;
  })();
  const prevT = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    if (disposed || !pSea) return;
    const p = ctx.pass, g = engine.upload(sea.mesh);
    p.setPipeline(pSea); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  scene.onTransparent = onTransparent;
  // the outline is drawn after the sea (it chains onTransparent after this hook)
  const outline = createOutline(engine, scene, outlineRibbon(slab.width / 2, slab.radius, (x, z) => Math.max(base + ext.heightAt(x, z), wl + 0.012) + 0.006), !!opts.outline, 'glacier-ext-outline');
  const ready = Promise.all([block.ready, seaReady, outline.ready]).then((r) => r.every(Boolean));

  // ── per frame: keep a non-live viewport rendering while outside ripples settle ──
  let lastT = 0, busyUntil = -1;
  const update = (t) => {
    if (disposed) return;
    lastT = t;
    if (t < busyUntil && !engine.viewports.some((v) => v.scene === scene && v.live)) queueMicrotask(() => { if (!disposed) scene.changed(); });
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: the block's sim / floes inside; open water outside → a shader ripple ──
  let slot = 0;
  const ripple = (x, z, amp) => { U.set([x, z, lastT, amp], 44 + (slot++ % 16) * 4); writeU(); busyUntil = Math.max(busyUntil, lastT + 6); scene.changed(); };
  const hitPlane = (e, vp) => {
    let r;
    const cr = engine.canvas.getBoundingClientRect();
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr.width, h: cr.height }; r = { left: cr.left + q.x, top: cr.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    const a = E.mat4.transformPoint(m, [x, y, 0]), b = E.mat4.transformPoint(m, [x, y, 1]);
    const dy = b[1] - a[1];
    if (dy > -1e-6) return null;
    const k = (wl - a[1]) / dy, px = a[0] + (b[0] - a[0]) * k, pz = a[2] + (b[2] - a[2]) * k;
    if (ext.sdf(px, pz) <= 0) return null;   // inside the block the sim decides
    if (ext.heightAt(px, pz) > level - 0.004 || onPlate(px, pz)) return null;
    return [px, pz];
  };
  const drags = new Map();
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    if (block.onPointer(e, vp)) return true;
    const type = e.type;
    if (type === 'pointerdown' || type === 'click') {
      const p = hitPlane(e, vp); if (!p) return false;
      ripple(p[0], p[1], 0.01);
      if (type === 'pointerdown') drags.set(e.pointerId, { p });
      vp.invalidate?.();
      return true;
    }
    const d = drags.get(e.pointerId);
    if (type === 'pointerup' || type === 'pointercancel' || type === 'lostpointercapture') { drags.delete(e.pointerId); return !!d; }
    if (type !== 'pointermove' || !d) return false;
    const p = hitPlane(e, vp);
    if (p && Math.hypot(p[0] - d.p[0], p[1] - d.p[1]) > 0.06) { ripple(p[0], p[1], 0.0035); d.p = p; }
    return true;
  };

  const dispose = () => {
    if (disposed) return;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    outline.dispose();
    disposed = true;
    for (const it of items) scene.remove(it);
    scene.shadow.fit = prevFit;
    block.dispose();
    ubuf.destroy();
    scene.changed();
  };

  const vc = (m) => (m ? m.positions.length / 3 : 0);
  const blockVerts = block.items.reduce((s, it) => s + vc(it.mesh), 0);
  const outerVerts = items.reduce((s, it) => s + vc(it.mesh), 0);
  const stats = {
    buildMs: Math.round(performance.now() - t0),
    phases: { block: Math.round(tBlock - t0), bed: Math.round(tBed - tBlock), ice: Math.round(tIce - tBed) },
    vertices: blockVerts + outerVerts + vc(sea.mesh),
    bed: vc(bed.mesh), sea: vc(sea.mesh), outerIce: outerVerts - vc(bed.mesh), block: blockVerts,
    cells: layout.cells.length, outerPlates: fastO.polys.length, pack: pack.counts,
  };
  return { update, onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: GLACIER_EXT_VIEWPORT, block, ext, items, setOutline: (on) => outline.set(on), _ripple: ripple };
}

export const _glacierExtInternal = { makeGlacierExtShape, buildBed, extRidges, buildOuterPack };
