// Civilight worldgen — custom GPU passes on top of engine.js hooks (WGSL).
//   liquid surface (water / lava / glow / brine / toxic / acid / mercury / blood), sky overlay (sun, moon, planets,
//   stars, aurora, clouds, rainbow), screen-space overlay (underwater caustics + light shafts), weather particles,
//   burst particles (interaction effects).
// Every pass follows ENGINE_API.md "Custom transparent hook contract".

import * as E from '../engine.js';

export const LIQUID_KIND = { water: 0, lava: 1, glow: 2, brine: 3, toxic: 4, acid: 5, mercury: 6, blood: 7 };

const COMMON_NOISE = /* wgsl */`
fn hash21(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn hash22(p: vec2f) -> vec2f { let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3))); return fract(sin(q) * 43758.5453); }
fn hash11(x: f32) -> f32 { return fract(sin(x * 91.3458) * 47453.5453); }
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (vec2f(3.0) - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn fbm2(p0: vec2f, oct: i32) -> f32 { var p = p0; var a = 0.5; var s = 0.0; for (var i = 0; i < oct; i++) { s += a * vnoise(p); p = p * 2.03 + vec2f(17.1, 9.2); a *= 0.5; } return s; }
fn cellEdge(p: vec2f, t: f32) -> f32 {
  let ip = floor(p); let fp = fract(p); var d1 = 8.0; var d2 = 8.0;
  for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) {
    let g = vec2f(f32(i), f32(j)); let hh = hash22(ip + g);
    let o = vec2f(0.5) + 0.42 * sin(vec2f(t) * (vec2f(0.6) + 0.5 * hh.yx) + 6.2831853 * hh);
    let d = length(g + o - fp);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
  } }
  return d2 - d1;
}
fn caustic(p: vec2f, t: f32) -> f32 { let a = cellEdge(p * 7.0, t * 0.9); let b = cellEdge(p * 9.5 + vec2f(3.1, 1.7), t * 1.2); return exp(-a * 9.0) * 0.6 + exp(-b * 11.0) * 0.4; }
`;

// ───────────────────────────── liquid ─────────────────────────────
const LIQUID_WGSL = COMMON_NOISE + /* wgsl */`
struct LiquidU {
  sim: vec4f,      // sim centre x, z, half size, cell
  grid: vec4f,     // nx, nz, 1/dx, 1/dz
  hm: vec4f,       // heightmap origin x, z, size, resolution
  deep: vec4f,     // colour kept after 1 unit (linear), absorption scale
  shallow: vec4f,  // in-scatter tint, refraction strength
  foamC: vec4f,    // foam colour, caustic strength
  swell: vec4f,    // dir x, dir z, amplitude, speed
  kind: vec4f,     // kind, glow, feature scale, block flag
  blk: vec4f,      // block centre x, z, half, corner radius
  blk2: vec4f,     // cos, sin, bottom y, glow shore
};
@group(1) @binding(0) var simTex: texture_2d<f32>;   // r: height, g: foam
@group(1) @binding(1) var hmTex: texture_2d<f32>;    // r: terrain height
@group(1) @binding(2) var<uniform> WU: LiquidU;

fn simTexel(i: vec2i) -> vec4f { return textureLoad(simTex, clamp(i, vec2i(0), vec2i(i32(WU.grid.x) - 1, i32(WU.grid.y) - 1)), 0); }
fn simAt(p: vec2f) -> vec2f {
  let q = p - WU.sim.xy;
  if (abs(q.x) > WU.sim.z || abs(q.y) > WU.sim.z) { return vec2f(0.0); }
  let g = (q + vec2f(WU.sim.z)) * WU.grid.zw - vec2f(0.5);
  let fl = floor(g); let f = g - fl; let i0 = vec2i(fl);
  let a = simTexel(i0); let b = simTexel(i0 + vec2i(1, 0)); let c = simTexel(i0 + vec2i(0, 1)); let d = simTexel(i0 + vec2i(1, 1));
  let edge = 1.0 - smoothstep(WU.sim.z * 0.8, WU.sim.z, max(abs(q.x), abs(q.y)));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y).rg * edge;
}
fn hmTexel(i: vec2i) -> f32 { let n = i32(WU.hm.w) - 1; return textureLoad(hmTex, clamp(i, vec2i(0), vec2i(n)), 0).r; }
fn groundAt(p: vec2f) -> f32 {
  let g = (p - WU.hm.xy) / WU.hm.z * (WU.hm.w - 1.0);
  if (any(g < vec2f(0.0)) || any(g > vec2f(WU.hm.w - 1.0))) { return -50.0; }
  let fl = floor(g); let f = g - fl; let i0 = vec2i(fl);
  return mix(mix(hmTexel(i0), hmTexel(i0 + vec2i(1, 0)), f.x), mix(hmTexel(i0 + vec2i(0, 1)), hmTexel(i0 + vec2i(1, 1)), f.x), f.y);
}
fn swellAt(p: vec2f, t: f32) -> vec3f {
  let dir = normalize(WU.swell.xy); let side = vec2f(-dir.y, dir.x);
  var dirs = array<vec2f, 4>(dir, normalize(dir + side * 0.35), normalize(dir - side * 0.5), normalize(side + dir * 0.2));
  var ks = array<f32, 4>(1.6, 2.7, 4.4, 7.3);
  var am = array<f32, 4>(1.0, 0.5, 0.25, 0.12);
  var h = 0.0; var gr = vec2f(0.0);
  for (var i = 0; i < 4; i++) {
    let k = ks[i] / WU.kind.z; let a = am[i] * WU.swell.z; let w = sqrt(k * 9.8) * WU.swell.w;
    let ph = dot(p, dirs[i]) * k - t * w + f32(i) * 1.7;
    h += a * sin(ph); gr += a * k * cos(ph) * dirs[i];
  }
  return vec3f(h, gr);
}
fn inBlock(p: vec2f) -> bool {
  if (WU.kind.w < 0.5) { return true; }
  let q0 = p - WU.blk.xy;
  let q = vec2f(q0.x * WU.blk2.x + q0.y * WU.blk2.y, -q0.x * WU.blk2.y + q0.y * WU.blk2.x);
  let r = WU.blk.w; let hw = WU.blk.z;
  let d = abs(q) - vec2f(hw - r);
  return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0) - r < 0.01;
}
struct WVOut { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) nrm: vec3f, @location(2) flags: vec3f };
@vertex fn vs_liquid(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> WVOut {
  var o: WVOut; var w = p;
  let base = p.y;
  if (col.x > 0.5) {
    let depth = base - groundAt(p.xz);
    let s = simAt(p.xz);
    let sw = swellAt(p.xz, F.camPos.w);
    w.y = base + s.x + sw.x * sat(depth * 2.0) * select(1.0, 0.15, WU.kind.x == 1.0);
  }
  o.wp = w; o.nrm = n; o.flags = vec3f(col.xy, base);
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}
@fragment fn fs_liquid(v: WVOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let isWall = v.flags.y > 0.5;
  let base = v.flags.z;
  let kind = i32(WU.kind.x + 0.5);
  let sc = WU.kind.z;
  let s = simAt(v.wp.xz);
  let ground = groundAt(v.wp.xz);
  let depth = base - ground;
  let swA = sat(depth * 2.0);
  var N = normalize(v.nrm);
  if (!isWall) {
    let e = max(WU.sim.w, 0.02);
    let hx = simAt(v.wp.xz + vec2f(e, 0.0)).x - simAt(v.wp.xz - vec2f(e, 0.0)).x;
    let hz = simAt(v.wp.xz + vec2f(0.0, e)).x - simAt(v.wp.xz - vec2f(0.0, e)).x;
    let sw = swellAt(v.wp.xz, t);
    var g = vec2f(hx, hz) / (2.0 * e) + sw.yz * swA;
    let rp = v.wp.xz * 9.0 / sc;
    let cap = vec2f(vnoise(rp + vec2f(t * 0.9, t * 0.4)), vnoise(rp * 1.3 + vec2f(5.2 - t * 0.3, 1.7 - t * 1.0))) - vec2f(0.5);
    g += cap * 0.09 * swA * select(1.0, 0.1, kind == 1 || kind == 6);
    N = normalize(vec3f(-g.x, 1.0, -g.y));
  }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let under = F.camPos.y < v.wp.y;
  if (under) { N = -N; }
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, select(N, -N, under), fc);

  // ── lava: glowing cracks under a dark crust ──
  if (kind == 1) {
    let p = v.wp.xz / sc * 1.3;
    let crack = exp(-cellEdge(p * 0.9, t * 0.15) * 7.0) + exp(-cellEdge(p * 2.1 + vec2f(3.0), t * 0.25) * 10.0) * 0.5;
    let flow = fbm2(p * 0.6 + vec2f(t * 0.05, -t * 0.03), 4);
    let hot = sat(crack * 0.9 + (flow - 0.45) * 1.5 + s.y * 2.0);
    let crust = vec3f(0.035, 0.025, 0.022) * (irradiance(N) * 0.6 + F.sunColor.rgb * sat(dot(N, L)) * 0.3 * sh);
    let glow = mix(vec3f(1.0, 0.25, 0.03), vec3f(1.0, 0.75, 0.25), hot * hot) * (2.0 + 18.0 * hot * hot) * WU.kind.y;
    return vec4f(fogMix(mix(crust, glow, smoothstep(0.25, 0.85, hot)), v.wp), 1.0);
  }

  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = WU.shallow.w * 0.05 * sat(thick0 * 1.5);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  var hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  var fp = hp.xyz / hp.w;
  if (!inBlock(fp.xz) || fp.y < WU.blk2.z - 0.005) {
    ruv = uv; dr = d0;
    hp = F.invViewProj * vec4f(vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0), d0, 1.0); fp = hp.xyz / hp.w;
  }
  var bg = sampleOpaque(ruv);
  let sky = d0 >= 0.99999;
  // caustics on the bed seen through the water
  let dv = base - fp.y;
  if (!sky && dv > 0.0 && WU.foamC.w > 0.0 && (kind == 0 || kind == 2)) {
    let cp = fp.xz / sc + L.xz * dv * 0.6 / sc;
    let ca = caustic(cp, t) * exp(-dv * 1.2) * smoothstep(0.0, 0.05, dv);
    let lit = shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc);
    bg *= 1.0 + ca * WU.foamC.w * lit * sat(L.y);
  }
  var pathL = min(select(distance(v.wp, fp), 40.0, sky), 40.0);
  if (under) { pathL = 0.0; }
  var deepC = WU.deep.rgb;
  let sigma = -log(max(deepC, vec3f(0.002))) * WU.deep.w;
  let T = exp(-sigma * pathL);
  let scat = WU.shallow.rgb * deepC * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.12 + F.sunColor.rgb * 0.02 * mix(0.4, 1.0, sh));
  var body = bg * T + scat * (vec3f(1.0) - T);

  var f0 = 0.02;
  if (kind == 6) { f0 = 0.85; }
  if (kind == 3) { f0 = 0.06; }
  let fr = f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0);
  let R = reflect(-Vd, N);
  var refl = envColor(R, 0.05, 1.0) * F.ambient.w;
  if (kind == 6) { refl *= vec3f(0.85, 0.88, 0.92); }
  if (under) { refl = deepC * 0.3 * F.ambient.w; }
  let Hh = normalize(L + Vd);
  let nl = sat(dot(N, L)); let nh = sat(dot(N, Hh)); let vh = sat(dot(Vd, Hh));
  let a = 0.1 * 0.1;
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * sh, vec3f(40.0));
  if (under) {   // looking up through the surface: Snell window
    let win = smoothstep(0.55, 0.75, dot(-Vd, vec3f(0.0, 1.0, 0.0)) * -1.0 + 1.0);
    body = mix(envColor(vec3f(Vd.x, abs(Vd.y), Vd.z), 0.1, 0.5) * 1.4, deepC * 0.6, 1.0 - win);
  }
  var c = body * (1.0 - fr) + refl * fr + spec;
  if (kind == 4 || kind == 5 || kind == 7) {   // opaque-ish tinted liquids
    let tintC = select(select(vec3f(0.25, 0.02, 0.02), vec3f(0.6, 0.85, 0.1), kind == 5), vec3f(0.2, 0.55, 0.08), kind == 4);
    c = mix(c, tintC * (irradiance(N) * 0.8 + F.sunColor.rgb * nl * 0.2), 0.75) + spec;
    if (kind != 7) { c += tintC * WU.kind.y * 0.6 * (0.6 + 0.4 * sin(t * 1.3 + v.wp.x)); }
  }
  if (!isWall) {
    let gap = depth + s.x;
    let lap = 0.5 + 0.5 * sin(t * 1.4 - depth * 12.0);
    let shore = 1.0 - smoothstep(0.0, 0.05 + 0.05 * lap, gap);
    let ft = vnoise(v.wp.xz * 6.0 / sc + vec2f(t * 0.35, -t * 0.2)) * 0.65 + vnoise(v.wp.xz * 13.0 / sc - vec2f(t * 0.25, t * 0.4)) * 0.35;
    let crest = sat(s.y + max(0.0, swellAt(v.wp.xz, t).x - WU.swell.z * 0.9) * 8.0 * swA);
    var foam = sat(max(shore * (0.5 + 0.6 * ft), crest * smoothstep(0.3, 0.75, ft + crest * 0.4)));
    if (kind == 6) { foam = 0.0; }
    let foamCol = WU.foamC.rgb * (irradiance(N) * 0.9 + F.sunColor.rgb * nl * sh * 0.3);
    c = mix(c, foamCol, foam * 0.85);
    let glowK = WU.blk2.w + select(0.0, WU.kind.y, kind == 2);
    if (glowK > 0.0) {   // bioluminescence: foam, ripples and the shore line light up
      let act = sat(foam * 1.4 + abs(s.x) * 30.0 + s.y * 2.0);
      c += vec3f(0.15, 0.75, 1.0) * act * glowK * 6.0;
    }
    c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.012, gap));
  }
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// ───────────────────────────── sky overlay (opaque pass, at the far plane) ─────────────────────────────
const SKY_WGSL = COMMON_NOISE + /* wgsl */`
struct SkyU {
  sun: vec4f,      // dir xyz, disc size
  sunC: vec4f,     // colour rgb, strength
  moon: vec4f,     // dir xyz, on
  planet: vec4f,   // dir xyz, angular radius (0 = off)
  planetC: vec4f,  // rgb, ring tilt
  stars: vec4f,    // amount, aurora, clouds cover, cloud darkness
  cloudC: vec4f,   // rgb, wind speed
  misc: vec4f,     // rainbow, twin sun, time, underwater
};
@group(1) @binding(0) var<uniform> SU: SkyU;
struct SOut { @builtin(position) pos: vec4f, @location(0) ndc: vec2f };
@vertex fn vs_sky2(@builtin(vertex_index) i: u32) -> SOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: SOut; o.pos = vec4f(p[i], 1.0, 1.0); o.ndc = p[i]; return o;
}
fn disc(d: vec3f, c: vec3f, r: f32) -> f32 { return smoothstep(cos(r * 1.15), cos(r), dot(d, c)); }
@fragment fn fs_sky2(v: SOut) -> @location(0) vec4f {
  let w = F.invViewProj * vec4f(v.ndc, 1.0, 1.0);
  let d = normalize(w.xyz / w.w - F.camPos.xyz);
  let t = SU.misc.z;
  var c = backdrop(d);
  if (SU.misc.w > 0.5) { return vec4f(c, 1.0); }
  let up = sat(d.y);
  // stars
  if (SU.stars.x > 0.0 && d.y > -0.02) {
    let pr = vec2f(atan2(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * 180.0;
    let cell = floor(pr); let h = hash21(cell);
    let sp = fract(pr) - hash22(cell);
    let st = smoothstep(0.08, 0.0, length(sp)) * step(0.965, h) * (0.6 + 0.4 * sin(t * 2.0 + h * 50.0));
    let mw = pow(sat(1.0 - abs(dot(d, normalize(vec3f(0.3, 0.6, 0.74))))), 6.0) * fbm2(pr * 0.02, 4);
    c += (vec3f(st) * 3.0 + vec3f(0.55, 0.6, 0.9) * mw * 0.35) * SU.stars.x * smoothstep(-0.02, 0.15, d.y);
  }
  // aurora curtains
  if (SU.stars.y > 0.0 && d.y > 0.0) {
    var ac = vec3f(0.0);
    for (var k = 0; k < 6; k++) {
      let hgt = 0.18 + f32(k) * 0.07;
      let p = d.xz / max(d.y + 0.05, 0.05) * hgt;
      let band = sin(p.x * 1.6 + fbm2(p * 0.8 + vec2f(t * 0.05, f32(k)), 3) * 4.0 + t * 0.1);
      let cur = exp(-pow((p.y + band * 0.8) * 2.2, 2.0)) * fbm2(vec2f(p.x * 6.0, t * 0.3 + f32(k)), 3);
      ac += mix(vec3f(0.1, 1.0, 0.45), vec3f(0.5, 0.2, 1.0), f32(k) / 6.0) * cur;
    }
    c += ac * SU.stars.y * 0.5 * smoothstep(0.0, 0.25, d.y);
  }
  // planet / moon / suns
  if (SU.planet.w > 0.0) {
    let pd = normalize(SU.planet.xyz); let rad = SU.planet.w;
    let cosd = dot(d, pd);
    if (cosd > cos(rad)) {
      let ang = acos(clamp(cosd, -1.0, 1.0)) / rad;
      let lit = sat(dot(normalize(d - pd * cosd), normalize(SU.sun.xyz - pd * dot(SU.sun.xyz, pd))) * 0.8 + 0.4);
      let band = 0.85 + 0.15 * sin(dot(d, vec3f(0.0, 1.0, 0.2)) * 160.0);
      c = mix(c, SU.planetC.rgb * band * (0.15 + lit * 1.2), smoothstep(1.0, 0.96, ang));
    }
    if (SU.planetC.w != 0.0) {
      let rn = normalize(vec3f(0.0, 1.0, SU.planetC.w));
      let den = dot(d, rn);
      let rp = d / max(abs(den), 1e-3) * 0.0;
      let ringA = abs(dot(normalize(d - pd * cosd), rn));
      let rr = acos(clamp(cosd, -1.0, 1.0)) / rad;
      let ring = smoothstep(1.35, 1.45, rr) * smoothstep(2.3, 2.1, rr) * smoothstep(0.25, 0.0, ringA);
      c = mix(c, SU.planetC.rgb * 1.3, ring * 0.7);
    }
  }
  if (SU.moon.w > 0.0) {
    let md = normalize(SU.moon.xyz);
    let m = disc(d, md, 0.035);
    let crater = 0.85 + 0.15 * fbm2(d.xy * 90.0, 3);
    c = mix(c, vec3f(2.2, 2.2, 2.0) * crater, m);
    c += vec3f(0.3, 0.35, 0.5) * pow(sat(dot(d, md)), 300.0) * 0.6;
  }
  let sd = normalize(SU.sun.xyz);
  let sdot = dot(d, sd);
  c += SU.sunC.rgb * (disc(d, sd, SU.sun.w) * 40.0 + pow(sat(sdot), 600.0) * 4.0 + pow(sat(sdot), 12.0) * 0.25) * SU.sunC.w;
  if (SU.misc.y > 0.0) {   // twin sun
    let s2 = normalize(sd + vec3f(0.18, 0.04, -0.1));
    c += vec3f(1.0, 0.7, 0.5) * (disc(d, s2, SU.sun.w * 0.7) * 30.0 + pow(sat(dot(d, s2)), 400.0) * 3.0) * SU.sunC.w;
  }
  // rainbow
  if (SU.misc.x > 0.0) {
    let ra = acos(clamp(dot(d, -sd), -1.0, 1.0));
    let x = (ra - 0.72) / 0.035;
    if (abs(x) < 1.0 && d.y > 0.0) {
      let rb = vec3f(sat(1.0 - abs(x - 0.7) * 1.5), sat(1.0 - abs(x) * 1.5), sat(1.0 - abs(x + 0.7) * 1.5));
      c += rb * 0.35 * SU.misc.x * smoothstep(0.0, 0.1, d.y);
    }
  }
  // clouds: one layer projected on a dome
  if (SU.stars.z > 0.0 && d.y > 0.01) {
    let p = d.xz / (d.y + 0.08) * 1.6 + vec2f(t * SU.cloudC.w * 0.02, t * SU.cloudC.w * 0.006);
    let n = fbm2(p * 1.2, 5);
    let cov = 1.0 - SU.stars.z;
    let dens = smoothstep(cov - 0.05, cov + 0.35, n);
    let lightSide = 0.6 + 0.4 * fbm2(p * 1.2 + sd.xz * 0.15, 3);
    let silver = pow(sat(sdot), 8.0) * 1.5;
    var cc = SU.cloudC.rgb * (lightSide + silver) * mix(1.0, 0.45, SU.stars.w * dens);
    c = mix(c, cc, dens * smoothstep(0.01, 0.12, d.y) * 0.95);
  }
  if (F.fog.w > 0.0) { c = mix(c, F.fog.rgb, exp(-max(d.y, 0.0) * 9.0) * sat(F.fog.w * 25.0)); }
  return vec4f(c, 1.0);
}
`;

// ───────────────────────────── screen overlay: caustics on everything under the surface + light shafts ─────────────────────────────
const OVERLAY_WGSL = COMMON_NOISE + /* wgsl */`
struct OvU { a: vec4f /*surface y, caustics, shafts, scale*/, b: vec4f /*shaft colour rgb, on*/ };
@group(1) @binding(0) var<uniform> OU: OvU;
@vertex fn vs_ov(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0)); return vec4f(p[i], 0.0, 1.0);
}
@fragment fn fs_ov(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let t = F.camPos.w;
  let uv = fc.xy * F.viewport.zw;
  let ndc = vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  let dz = min(textureLoad(sceneDepth, vec2i(fc.xy), 0), 0.999999);
  let w = F.invViewProj * vec4f(ndc, dz, 1.0);
  let wp = w.xyz / w.w;
  let eye = F.camPos.xyz;
  var acc = vec3f(0.0);
  let L = normalize(F.sunDir.xyz);
  if (OU.a.y > 0.0 && dz < 0.999 && wp.y < OU.a.x) {
    let dv = OU.a.x - wp.y;
    let cp = wp.xz / OU.a.w + L.xz * dv * 0.3 / OU.a.w;
    let ca = caustic(cp, t) * exp(-dv * 0.12);
    let base = sampleOpaque(uv);
    acc += base * ca * OU.a.y * shadowAt(wp, vec3f(0.0, 1.0, 0.0), fc.xy);
  }
  if (OU.a.z > 0.0) {   // god rays: march a few samples and add stripes of light falling from the surface
    let ray = wp - eye; let len = min(length(ray), 60.0); let dir = ray / max(length(ray), 1e-4);
    var g = 0.0;
    for (var k = 0; k < 10; k++) {
      let s = (f32(k) + ign(fc.xy)) / 10.0 * len;
      let p = eye + dir * s;
      let q = p.xz - L.xz / max(L.y, 0.2) * (OU.a.x - p.y);
      let sh = smoothstep(0.55, 0.9, vnoise(q * 0.35 + vec2f(t * 0.05, t * 0.02))) ;
      g += sh * exp(-s * 0.05) * step(p.y, OU.a.x + 50.0);
    }
    acc += OU.b.rgb * g * OU.a.z * 0.03;
  }
  return vec4f(acc, 0.0);
}
`;

// ───────────────────────────── weather + burst particles ─────────────────────────────
const PART_WGSL = COMMON_NOISE + /* wgsl */`
struct PU {
  box: vec4f,     // centre xyz, half size
  prm: vec4f,     // count, kind, speed, size
  wind: vec4f,    // x, z, gust, ground y
  col: vec4f,     // rgb, alpha
};
@group(1) @binding(0) var<uniform> P: PU;
struct POut { @builtin(position) pos: vec4f, @location(0) q: vec2f, @location(1) a: f32, @location(2) c: vec3f };
fn quadV(i: u32) -> vec2f { var q = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0)); return q[i]; }
@vertex fn vs_weather(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> POut {
  let t = F.camPos.w * P.prm.z;
  let f = f32(ii);
  let h = vec3f(hash11(f * 1.37 + 0.1), hash11(f * 2.11 + 3.7), hash11(f * 0.73 + 9.2));
  let kind = i32(P.prm.y + 0.5);
  let S = P.box.w * 2.0;
  var p = vec3f(0.0); var stretch = 1.0; var size = P.prm.w * (0.6 + 0.8 * h.x);
  if (kind == 0) {        // rain
    p = vec3f(h.x * S, fract(h.y - t * 0.9 - f * 0.0007) * S, h.z * S) + vec3f(P.wind.x, 0.0, P.wind.y) * (1.0 - fract(h.y - t * 0.9)) * 2.0;
    stretch = 9.0;
  } else if (kind == 1) { // snow
    p = vec3f(h.x * S + sin(t * 0.7 + f) * 0.4, fract(h.y - t * 0.12) * S, h.z * S + cos(t * 0.5 + f) * 0.4);
  } else if (kind == 2) { // blizzard / sand / dust: horizontal flow near the ground
    p = vec3f(fract(h.x + t * 0.35 * P.wind.z) * S, pow(h.y, 2.0) * S * 0.35 + sin(t * 2.0 + f) * 0.1, h.z * S);
    stretch = 2.5;
  } else if (kind == 3) { // floating motes (plankton, sparkle, spores, ash)
    p = vec3f(h.x * S + sin(t * 0.3 + f) * 0.5, fract(h.y + t * 0.02 * (h.z - 0.5)) * S, h.z * S + cos(t * 0.27 + f * 1.3) * 0.5);
  } else {                // marine snow / ash: slow fall
    p = vec3f(h.x * S + sin(t * 0.2 + f) * 0.3, fract(h.y - t * 0.03) * S, h.z * S);
  }
  // wrap the box around the box centre so the volume follows the camera
  let wp = P.box.xyz - vec3f(P.box.w) + vec3f(fract(p.x / S), fract(p.y / S), fract(p.z / S)) * S;
  let q = quadV(vi);
  let toCam = normalize(F.camPos.xyz - wp);
  var right = normalize(cross(vec3f(0.0, 1.0, 0.0), toCam));
  var upv = cross(toCam, right);
  if (kind == 2) { right = normalize(vec3f(1.0, 0.0, 0.0)); upv = cross(toCam, right); }
  var off = right * q.x * size;
  if (kind == 0) { off += vec3f(0.0, 1.0, 0.0) * q.y * size * stretch; } else if (kind == 2) { off = right * q.x * size * stretch + upv * q.y * size; } else { off += upv * q.y * size; }
  var o: POut;
  o.pos = F.viewProj * vec4f(wp + off, 1.0);
  o.q = q;
  let dist = length(F.camPos.xyz - wp);
  o.a = P.col.w * smoothstep(0.2, 1.0, dist) * (1.0 - smoothstep(P.box.w * 0.7, P.box.w, dist)) * step(P.wind.w, wp.y);
  if (kind == 3) { o.a *= 0.5 + 0.5 * sin(F.camPos.w * 3.0 + f); }
  o.c = P.col.rgb;
  return o;
}
@fragment fn fs_particle(v: POut) -> @location(0) vec4f {
  let r = length(v.q);
  let a = v.a * smoothstep(1.0, 0.3, r);
  if (a < 0.003) { discard; }
  return vec4f(v.c * a, a);
}
struct BIn { @location(0) pos: vec4f, @location(1) col: vec4f };
@vertex fn vs_burst(@builtin(vertex_index) vi: u32, b: BIn) -> POut {
  let q = quadV(vi);
  let toCam = normalize(F.camPos.xyz - b.pos.xyz);
  let right = normalize(cross(vec3f(0.0, 1.0, 0.0), toCam));
  let upv = cross(toCam, right);
  var o: POut;
  o.pos = F.viewProj * vec4f(b.pos.xyz + (right * q.x + upv * q.y) * b.pos.w, 1.0);
  o.q = q; o.a = b.col.w; o.c = b.col.rgb;
  return o;
}
`;


// ───────────────────────────── foliage (instanced blades, leaves, needles, flowers, fronds) ─────────────────────────────
const FOLIAGE_WGSL = /* wgsl */`
struct FolU { wind: vec4f /*dir x, dir z, strength, time*/, tap: vec4f /*x, z, age, strength*/, misc: vec4f /*snow, sat, 0, 0*/ };
@group(1) @binding(0) var<uniform> FU: FolU;
struct FIn { @location(0) a: vec4f, @location(1) b: vec4f, @location(2) c: vec4f };
struct FOut { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f, @location(4) info: vec2f };
fn fh(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(12.9898, 78.233, 37.719))) * 43758.5453); }
fn windAt(p: vec3f, ph: f32) -> vec3f {
  let t = FU.wind.w;
  let gust = 0.6 + 0.4 * sin(t * 0.9 + p.x * 0.15 + p.z * 0.11) * sin(t * 0.37 + p.z * 0.07);
  let flutter = sin(t * 3.1 + ph * 6.28 + p.x * 0.8) * 0.25;
  var w = vec3f(FU.wind.x, 0.0, FU.wind.y) * FU.wind.z * (gust + flutter);
  // tap: a ring that pushes outward and fades
  let d = p.xz - FU.tap.xy; let dl = length(d);
  let wave = exp(-pow((dl - FU.tap.z * 3.0) / 0.8, 2.0)) * exp(-FU.tap.z * 1.2) * FU.tap.w;
  w += vec3f(d.x, 0.0, d.y) / max(dl, 0.05) * wave * 1.4;
  return w;
}
@vertex fn vs_strip(@builtin(vertex_index) vi: u32, I: FIn) -> FOut {
  let seg = f32(vi / 6u); let corner = vi % 6u;
  var lc = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let q = lc[corner];
  let t = (seg + q.y) / 4.0;
  let across = q.x * 2.0 - 1.0;
  let base = I.a.xyz; let size = I.a.w; let kind = i32(I.b.w + 0.5);
  let ph = fh(base);
  let wf = max(length(I.b.xyz), 0.2);
  var up = normalize(I.b.xyz);
  var side = normalize(cross(up, vec3f(sin(ph * 6.28), 0.0, cos(ph * 6.28))));
  var fwd = cross(side, up);
  var p = base; var n = fwd; var width = 0.0;
  if (kind == 4) {   // frond: a long drooping strip along dir, leaflets cut in the fragment shader
    let hdir = normalize(vec3f(up.x, 0.0, up.z) + vec3f(0.0001));
    side = normalize(cross(hdir, vec3f(0.0, 1.0, 0.0)));
    p = base + up * size * t + vec3f(0.0, -size * 0.45 * t * t, 0.0);
    width = size * 0.16 * sin(3.1416 * min(1.0, t * 1.05 + 0.05));
    n = normalize(cross(side, normalize(up + vec3f(0.0, -0.9 * t, 0.0))));
    if (n.y < 0.0) { n = -n; }
    p += side * across * width;
    p += windAt(base, ph) * t * t * size * 0.08 * I.c.w;
  } else {
    let bend = 0.15 + ph * 0.35;
    width = size * 0.045 * wf * (1.0 - t * 0.85);
    p = base + up * size * t + fwd * bend * size * t * t + side * across * width;
    p += windAt(base, ph) * t * t * size * 0.35 * I.c.w;
    n = normalize(fwd + side * across * 0.45 - up * bend * t);
  }
  var o: FOut;
  o.pos = F.viewProj * vec4f(p, 1.0); o.wp = p; o.n = n; o.uv = vec2f(across, t); o.col = I.c.rgb; o.info = vec2f(f32(kind), t);
  return o;
}
@vertex fn vs_card(@builtin(vertex_index) vi: u32, I: FIn) -> FOut {
  var lc = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let q = lc[vi];
  let base = I.a.xyz; let size = I.a.w; let kind = i32(I.b.w + 0.5);
  let ph = fh(base);
  let n = normalize(I.b.xyz);
  var tg = normalize(cross(n, normalize(vec3f(sin(ph * 6.28), 0.37, cos(ph * 6.28)))));
  let bt = cross(n, tg);
  let sway = windAt(base, ph) * 0.05 * I.c.w * (0.5 + base.y * 0.08);
  let p = base + (tg * q.x + bt * q.y) * size + sway;
  var o: FOut;
  o.pos = F.viewProj * vec4f(p, 1.0); o.wp = p; o.n = n; o.uv = q; o.col = I.c.rgb; o.info = vec2f(f32(kind), 0.6 + ph * 0.4);
  return o;
}
`;
const FOLIAGE_FS = /* wgsl */`
@fragment fn fs_foliage(v: FOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let kind = i32(v.info.x + 0.5);
  let uv = v.uv;
  var base = v.col; var ao = 1.0; var thin = 0.6;
  if (kind == 1) {          // broad leaf: pointed ellipse
    let w = 0.55 * (1.0 - uv.y * uv.y) * (1.0 - 0.25 * uv.y);
    if (abs(uv.x) > w) { discard; }
    base *= 0.92 + 0.08 * smoothstep(0.0, 0.06, abs(uv.x));   // midrib
    ao = v.info.y;
  } else if (kind == 2) {   // needle tuft: thin spikes radiating
    let a = atan2(uv.y, uv.x); let r = length(uv);
    let spikes = abs(sin(a * 9.0 + r * 2.0));
    if (r > 1.0 || spikes > 0.22 + (1.0 - r) * 0.5) { discard; }
    ao = 0.55 + 0.45 * v.info.y; thin = 0.3;
  } else if (kind == 3) {   // flower: five petals + centre
    let a = atan2(uv.y, uv.x); let r = length(uv);
    if (r > 0.55 + 0.45 * abs(cos(a * 2.5))) { discard; }
    if (r < 0.28) { base = vec3f(0.95, 0.75, 0.2); }
    thin = 0.8;
  } else if (kind == 5) {   // sea fan: lattice of veins inside a rounded fan
    let r = length(uv * vec2f(1.0, 1.1));
    let a = atan2(uv.x, uv.y + 1.0);
    let vein = min(abs(fract(a * 9.0) - 0.5), abs(fract(r * 9.0) - 0.5));
    if (r > 1.0 || uv.y < -0.95 || vein > 0.12) { discard; }
    thin = 0.7;
  } else if (kind == 4) {   // frond: pinnate leaflets
    let leaflet = fract(uv.y * 18.0);
    if (abs(uv.x) > 0.12 && leaflet > 0.55) { discard; }
    ao = 0.65 + 0.35 * uv.y;
  } else {                  // blade: darker at the root, a touch of tip highlight
    ao = 0.45 + 0.55 * smoothstep(0.0, 0.9, uv.y);
  }
  var N = normalize(v.n); if (!ff) { N = -N; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  if (dot(N, Vd) < 0.0) { N = normalize(N + Vd * 1.2); }
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, N, v.pos.xy);
  let wrap = sat(dot(N, L) * 0.6 + 0.4);
  let back = pow(sat(dot(Vd, -L)), 3.0) * thin;
  var s: Surf; s.base = base; s.rough = 0.55; s.metal = 0.0; s.cc = 0.0; s.ccr = 0.1; s.spec = 0.4;
  var c = base * (irradiance(N) * ao + F.sunColor.rgb * wrap * sh * 0.32) + base * base * F.sunColor.rgb * back * sh * 0.9;
  let H = normalize(L + Vd);
  c += F.sunColor.rgb * pow(sat(dot(N, H)), 40.0) * 0.06 * sh;
  c += localLights(v.wp, N, Vd, s);
  if (FU.misc.x > 0.0) { c = mix(c, irradiance(vec3f(0.0, 1.0, 0.0)) * 0.9 + F.sunColor.rgb * 0.25 * sh, FU.misc.x * sat(N.y) * 0.6); }
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;
const FOLIAGE_SHADOW_FS = /* wgsl */`
@fragment fn fs_fol_shadow(v: FOut) {
  let kind = i32(v.info.x + 0.5); let uv = v.uv;
  if (kind == 1 && abs(uv.x) > 0.55 * (1.0 - uv.y * uv.y)) { discard; }
  if (kind == 2) { let a = atan2(uv.y, uv.x); let r = length(uv); if (r > 1.0 || abs(sin(a * 9.0 + r * 2.0)) > 0.22 + (1.0 - r) * 0.5) { discard; } }
  if (kind == 3 && length(uv) > 0.9) { discard; }
  if (kind == 5) { let r = length(uv * vec2f(1.0, 1.1)); let a = atan2(uv.x, uv.y + 1.0); if (r > 1.0 || uv.y < -0.95 || min(abs(fract(a * 9.0) - 0.5), abs(fract(r * 9.0) - 0.5)) > 0.12) { discard; } }
  if (kind == 4 && abs(uv.x) > 0.12 && fract(uv.y * 18.0) > 0.55) { discard; }
}
`;

// ───────────────────────────── pipelines ─────────────────────────────
async function mod(engine, label, code) {
  const m = engine.device.createShaderModule({ label, code });
  const info = await m.getCompilationInfo();
  for (const msg of info.messages) {
    const s = `${label} ${msg.type} L${msg.lineNum}:${msg.linePos} ${msg.message}`;
    if (msg.type === 'error') { E.gpuErrors.push(s); console.error('[worldgen] ' + s); throw new Error(s); }
  }
  return m;
}
const cache = new WeakMap();
/** Compile (once per engine) every worldgen pipeline. */
export async function worldPipelines(engine) {
  if (cache.has(engine)) return cache.get(engine);
  const p = (async () => {
    const d = engine.device, S = GPUShaderStage, L = engine.layouts;
    const head = E.WGSL.frame + E.WGSL.trans;
    const [mL, mS, mO, mP, mF, mFS] = await Promise.all([mod(engine, 'wg-liquid', head + LIQUID_WGSL), mod(engine, 'wg-sky', E.WGSL.frame + SKY_WGSL), mod(engine, 'wg-overlay', head + OVERLAY_WGSL), mod(engine, 'wg-particles', E.WGSL.frame + PART_WGSL), mod(engine, 'wg-foliage', E.WGSL.frame + FOLIAGE_WGSL + FOLIAGE_FS), mod(engine, 'wg-foliage-sh', E.WGSL.frameStruct + FOLIAGE_WGSL.replaceAll('F.viewProj', 'F.lightViewProj') + FOLIAGE_SHADOW_FS)]);
    const liquidL = d.createBindGroupLayout({ label: 'wg-liquid', entries: [
      { binding: 0, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
      { binding: 1, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
      { binding: 2, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
    const uL = d.createBindGroupLayout({ label: 'wg-u', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
    const ms = { count: engine.formats.sampleCount }, fmt = engine.formats.color;
    const add = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const over = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const dsRO = { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' };
    const mk = (label, desc) => d.createRenderPipelineAsync({ label, ...desc });
    const [liquid, sky, overlay, wAdd, wOver, bAdd, bOver] = await Promise.all([
      mk('wg-liquid', { layout: d.createPipelineLayout({ bindGroupLayouts: [L.frame, liquidL, L.trans] }), vertex: { module: mL, entryPoint: 'vs_liquid', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mL, entryPoint: 'fs_liquid', targets: [{ format: fmt }] }, primitive: { cullMode: 'none' }, depthStencil: dsRO, multisample: ms }),
      mk('wg-sky', { layout: d.createPipelineLayout({ bindGroupLayouts: [L.frame, uL] }), vertex: { module: mS, entryPoint: 'vs_sky2' }, fragment: { module: mS, entryPoint: 'fs_sky2', targets: [{ format: fmt }] },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less-equal' }, multisample: ms }),
      mk('wg-overlay', { layout: d.createPipelineLayout({ bindGroupLayouts: [L.frame, uL, L.trans] }), vertex: { module: mO, entryPoint: 'vs_ov' }, fragment: { module: mO, entryPoint: 'fs_ov', targets: [{ format: fmt, blend: add }] },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'always' }, multisample: ms }),
      ...[add, over].map((bl, k) => mk('wg-weather' + k, { layout: d.createPipelineLayout({ bindGroupLayouts: [L.frame, uL] }), vertex: { module: mP, entryPoint: 'vs_weather' }, fragment: { module: mP, entryPoint: 'fs_particle', targets: [{ format: fmt, blend: bl }] }, depthStencil: dsRO, multisample: ms })),
      ...[add, over].map((bl, k) => mk('wg-burst' + k, { layout: d.createPipelineLayout({ bindGroupLayouts: [L.frame] }),
        vertex: { module: mP, entryPoint: 'vs_burst', buffers: [{ arrayStride: 32, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32x4' }] }] },
        fragment: { module: mP, entryPoint: 'fs_particle', targets: [{ format: fmt, blend: bl }] }, depthStencil: dsRO, multisample: ms })),
    ]);
    const instL = [{ arrayStride: 48, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32x4' }, { shaderLocation: 2, offset: 32, format: 'float32x4' }] }];
    const fdesc = (entry) => ({ layout: d.createPipelineLayout({ bindGroupLayouts: [L.frame, uL] }), vertex: { module: mF, entryPoint: entry, buffers: instL },
      fragment: { module: mF, entryPoint: 'fs_foliage', targets: [{ format: fmt }] }, primitive: { cullMode: 'none' },
      depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' }, multisample: { ...ms, alphaToCoverageEnabled: false } });
    const sdesc = (entry) => ({ layout: d.createPipelineLayout({ bindGroupLayouts: [L.shadowFrame, uL] }), vertex: { module: mFS, entryPoint: entry, buffers: instL },
      fragment: { module: mFS, entryPoint: 'fs_fol_shadow', targets: [] }, primitive: { cullMode: 'none' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 } });
    const [fStrip, fCard, sStrip, sCard] = await Promise.all([mk('wg-fol-strip', fdesc('vs_strip')), mk('wg-fol-card', fdesc('vs_card')), mk('wg-fol-sh-strip', sdesc('vs_strip')), mk('wg-fol-sh-card', sdesc('vs_card'))]);
    return { liquid, sky, overlay, weather: [wAdd, wOver], burst: [bAdd, bOver], foliage: { strip: fStrip, card: fCard, shStrip: sStrip, shCard: sCard }, layouts: { liquid: liquidL, u: uL } };
  })();
  cache.set(engine, p);
  return p;
}
export const _wgsl = { LIQUID_WGSL, SKY_WGSL, OVERLAY_WGSL, PART_WGSL, FOLIAGE_WGSL, FOLIAGE_FS };
