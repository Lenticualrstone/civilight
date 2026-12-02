// Civilight 3D prototype — the open-water shader of the extended flooded ruins (scenes/ruins-extended.js).
// A copy of the sea shader of scenes/coast-extended.js (EXT_WGSL + SEA_WGSL): the block's live sim inside the footprint,
// faded to an analytic surface outside; the same absorption, refraction, caustics and foam rules as the block's water.
// Changes from the coast copy: the foam strength comes from the uniform (the flooded block uses 0.22), and the last
// ripple slot carries it (15 tap ripples instead of 16).

export const EXT_WGSL = /* wgsl */`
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
  for (var i = 0; i < 15; i++) {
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

export const SEA_WGSL = /* wgsl */`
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
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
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
  c = mix(c, foamCol, foam * XU.rip[15].w);   // ruins: foam strength (0.22 like the block's flood water) in the last ripple slot
  c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.006, gap));

  let dk = i32(XU.zen.w + 0.5);
  if (dk == 1) { return vec4f(vec3f(ws, wo, 0.0), 1.0); }
  if (dk == 2) { return vec4f(N * 0.5 + 0.5, 1.0); }
  if (dk == 3) { return vec4f(vec3f(foam), 1.0); }
  return vec4f(fogMix(c, v.wp), 1.0);
}

// dashed outline of the original footprint (a ribbon lying on the ground / water)
struct OOut { @builtin(position) pos: vec4f, @location(0) u: vec2f };
@vertex fn vs_line(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> OOut {
  var o: OOut;
  o.pos = F.viewProj * vec4f(p, 1.0);
  o.u = uv;
  return o;
}
@fragment fn fs_line(v: OOut) -> @location(0) vec4f {
  let d = fract(v.u.x / 0.09);
  let aa = 0.06;
  let dash = smoothstep(0.0, aa, d) * (1.0 - smoothstep(0.55, 0.55 + aa, d));
  let edge = 1.0 - smoothstep(0.55, 1.0, abs(v.u.y));
  let a = dash * edge * XU.blend.y;
  return vec4f(vec3f(1.0, 0.97, 0.9) * 1.6 * a, a);
}
`;

