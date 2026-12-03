// 표지 이미지 판 — a thick 3:4 glass plate with the cover image sealed inside.
// The plate is ray-traced analytically in object space inside the engine's transparent hook:
// refraction parallax onto the embedded print, total-internal reflections off the side walls,
// Beer-Lambert absorption along the path, dispersion at the exit, a frosted etched title on the
// front face (2D-canvas mask) and a modest edge glow. Its own floor (onOpaque hook) carries a soft
// key-light shadow with light transmitted through the glass and the print, a caustic line from the
// rounded edges and contact occlusion.
//
// import { createCoverPlate } from './scenes/coverplate.js';
// const plate = createCoverPlate(engine, scene, { title: '달이 지는 바다', image /* or imageBitmap */ });
// plate.setTitle('…'); plate.setImage(bitmapOrCanvas | null); plate.update({ yaw: 0.1 }); plate.dispose();
import * as E from '../engine.js';

export const COVER_DEFAULTS = {
  title: '달이 지는 바다',
  width: 1.5, height: 2.0, thickness: 0.42, radius: 0.12,   // 3:4 portrait slab (world units)
  margin: 0.11,          // clear glass around the print
  imageDepth: -0.07,     // object-space z of the print (front face is +thickness/2)
  position: [0, 0, 0],   // bottom centre of the plate
  yaw: 0,
  ior: 1.5, dispersion: 0.018,
  tint: '#D3EEE7', tintDistance: 1.2,          // absorption colour reached after tintDistance
  glow: '#F2C98E', glowStrength: 0.2,          // edge glow (kept below the bloom threshold)
  etch: 1, exposure: 1.0, caustic: 0.85, softness: 4,
  floor: true, floorY: 0, floorColor: '#0C1C2E',
};

const FIXED = ['width', 'height', 'thickness', 'radius', 'margin', 'floor', 'title']; // set at creation only
const FONT = `'PretendardLocal', Pretendard, 'Apple SD Gothic Neo', 'Noto Sans KR', system-ui, sans-serif`;
const COVER_W = 1024, MASK_W = 1200, MASK_H = 1600;

// ───────────────────────────── WGSL ─────────────────────────────
const CP_COMMON = /* wgsl */`
struct Plate {
  model: mat4x4f,
  inv: mat4x4f,
  size: vec4f,    // half w, half h, half d, edge radius
  img: vec4f,     // print half w, half h, print z, ior
  tint: vec4f,    // absorption colour (linear), distance
  glow: vec4f,    // edge glow colour (linear), strength
  look: vec4f,    // etch, exposure, caustic, dispersion
  flr: vec4f,     // floor albedo (linear), floor y
  misc: vec4f,    // mask texel (uv), print texels per unit, mask texels per unit, penumbra k
};
@group(1) @binding(0) var<uniform> PT: Plate;
@group(1) @binding(1) var coverTex: texture_2d<f32>;
@group(1) @binding(2) var titleTex: texture_2d<f32>;
@group(1) @binding(3) var cpSmp: sampler;

fn cpSdf(p: vec3f) -> f32 {
  let r = PT.size.w;
  let q = abs(p) - (PT.size.xyz - vec3f(r));
  return length(max(q, vec3f(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}
fn cpNormal(p: vec3f) -> vec3f {
  let r = PT.size.w;
  let q = abs(p) - (PT.size.xyz - vec3f(r));
  let m = max(q, vec3f(0.0));
  let sg = select(vec3f(-1.0), vec3f(1.0), p >= vec3f(0.0));
  if (dot(m, m) > 1e-12) { return normalize(sg * m); }
  if (q.x > q.y && q.x > q.z) { return vec3f(sg.x, 0.0, 0.0); }
  if (q.y > q.z) { return vec3f(0.0, sg.y, 0.0); }
  return vec3f(0.0, 0.0, sg.z);
}
fn cpSigma() -> vec3f { return -log(max(PT.tint.rgb, vec3f(0.002))) / max(PT.tint.w, 1e-3); }
fn cpAbsorb(len: f32) -> vec3f { return exp(-cpSigma() * len); }
fn cpImgUV(xy: vec2f) -> vec2f { return vec2f(xy.x / PT.img.x * 0.5 + 0.5, 0.5 - xy.y / PT.img.y * 0.5); }
fn cpTitleUV(xy: vec2f) -> vec2f { return vec2f(xy.x / PT.size.x * 0.5 + 0.5, 0.5 - xy.y / PT.size.y * 0.5); }
// Distance along rd (from a point inside) to the rounded surface: hard-box exit, then bisection.
fn cpExit(ro: vec3f, rd: vec3f) -> f32 {
  let h = PT.size.xyz;
  let sd = select(rd, vec3f(1e-6), abs(rd) < vec3f(1e-6));
  let iv = vec3f(1.0) / sd;
  let ta = (h - ro) * iv;
  let tb = (-h - ro) * iv;
  let tf = max(ta, tb);
  var hi = max(min(tf.x, min(tf.y, tf.z)), 0.0);
  if (cpSdf(ro + rd * hi) > 1e-4) {
    var lo = 0.0;
    for (var k = 0; k < 10; k++) {
      let mid = (lo + hi) * 0.5;
      if (cpSdf(ro + rd * mid) > 0.0) { hi = mid; } else { lo = mid; }
    }
  }
  return hi;
}
// Ray parameter where rd meets the print rectangle, or -1.
fn cpImgHit(ro: vec3f, rd: vec3f) -> f32 {
  if (abs(rd.z) < 1e-5) { return -1.0; }
  let t = (PT.img.z - ro.z) / rd.z;
  if (t <= 1e-4) { return -1.0; }
  let p = ro + rd * t;
  if (abs(p.x) > PT.img.x || abs(p.y) > PT.img.y) { return -1.0; }
  return t;
}
`;

const CP_PLATE = /* wgsl */`
struct CPV { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) op: vec3f };
@vertex fn cp_vs(@location(0) p: vec3f) -> CPV {
  var o: CPV;
  let w = PT.model * vec4f(p, 1.0);
  o.wp = w.xyz; o.op = p; o.pos = F.viewProj * w;
  return o;
}
// What the camera sees behind the glass along an exit direction (object space).
fn cpScreen(ep: vec3f, d: vec3f) -> vec3f {
  let wq = (PT.model * vec4f(ep + d * 1.6, 1.0)).xyz;
  let wd = normalize((PT.model * vec4f(d, 0.0)).xyz + vec3f(0.0, 1e-5, 0.0));
  let clip = F.viewProj * vec4f(wq, 1.0);
  if (clip.w < 1e-3) { return backdrop(wd); }
  let uv = clip.xy / clip.w * vec2f(0.5, -0.5) + 0.5;
  let o = max(max(-uv.x, uv.x - 1.0), max(-uv.y, uv.y - 1.0));
  return mix(sampleOpaque(uv), backdrop(wd), smoothstep(0.0, 0.06, o));
}
fn cpBehind(ep: vec3f, rd: vec3f, n: vec3f, og: vec3f) -> vec3f {
  let ior = PT.img.w;
  let dsp = PT.look.w;
  var orr = refract(rd, -n, ior - dsp);
  var ob = refract(rd, -n, ior + dsp);
  if (dot(orr, orr) < 1e-6) { orr = og; }
  if (dot(ob, ob) < 1e-6) { ob = og; }
  return vec3f(cpScreen(ep, orr).r, cpScreen(ep, og).g, cpScreen(ep, ob).b);
}
// The sealed print. lod: base mip, blur: extra mip under the frosted title.
fn cpFilm(hp: vec3f, rd: vec3f, lod: f32, blur: f32) -> vec3f {
  var col = textureSampleLevel(coverTex, cpSmp, cpImgUV(hp.xy), max(lod + blur, 0.0)).rgb;
  let e = min(PT.img.x - abs(hp.x), PT.img.y - abs(hp.y));
  col *= mix(0.4, 1.0, smoothstep(0.0, 0.012, e));
  if (rd.z > 0.0) { col *= 0.35; }
  return col * PT.look.y;
}
// Path inside the slab: print hit, or exit (refracted, dispersed) plus inner reflection / TIR.
fn cpTrace(ro0: vec3f, rd0: vec3f, lod: f32, blur: f32) -> vec3f {
  var ro = ro0;
  var rd = rd0;
  var thr = 1.0;
  var acc = vec3f(0.0);
  var len = 0.0;
  let ior = PT.img.w;
  let f0 = pow((ior - 1.0) / (ior + 1.0), 2.0);
  for (var i = 0; i < 4; i++) {
    let tEx = cpExit(ro, rd);
    let tI = cpImgHit(ro, rd);
    if (tI > 0.0 && tI < tEx) {
      let hp = ro + rd * tI;
      return acc + thr * cpAbsorb(len + tI) * cpFilm(hp, rd, lod + f32(i) * 0.75, blur);
    }
    len += tEx;
    let ep = ro + rd * tEx;
    let n = cpNormal(ep);
    let og = refract(rd, -n, ior);
    if (dot(og, og) < 1e-6) {
      thr *= 0.97;   // total internal reflection
    } else {
      let ct = sat(dot(og, n));
      let fe = f0 + (1.0 - f0) * pow(1.0 - ct, 5.0);
      acc += thr * (1.0 - fe) * cpAbsorb(len) * cpBehind(ep, rd, n, og);
      thr *= fe;
    }
    rd = reflect(rd, n);
    ro = ep - n * 1e-3;
    if (thr < 0.02) { break; }
  }
  return acc + thr * cpAbsorb(len) * PT.glow.rgb * 0.05;
}
@fragment fn cp_fs(v: CPV) -> @location(0) vec4f {
  // footprint for mip selection (uniform control flow: before any branch)
  let dx = dpdx(v.op.xy);
  let dy = dpdy(v.op.xy);
  let fp = max(max(length(dx), length(dy)), 1e-6);
  let lodImg = log2(fp * PT.misc.y);
  let lodT = max(log2(fp * PT.misc.z), 0.0);

  let camO = (PT.inv * vec4f(F.camPos.xyz, 1.0)).xyz;
  let rd0 = normalize(v.op - camO);
  let n0 = cpNormal(v.op);

  // etched title on the front face: r = letters, g = soft bevel, b = wide halo
  var m = 0.0;
  var halo = 0.0;
  var grad = vec2f(0.0);
  let front = smoothstep(0.85, 0.97, n0.z);
  if (front > 0.0 && PT.look.x > 0.0) {
    let uvT = cpTitleUV(v.op.xy);
    let tl = textureSampleLevel(titleTex, cpSmp, uvT, lodT);
    m = tl.r * front * PT.look.x;
    halo = tl.b * front * PT.look.x;
    let e = PT.misc.x * 2.5;
    let gx = textureSampleLevel(titleTex, cpSmp, uvT + vec2f(e, 0.0), lodT).g - textureSampleLevel(titleTex, cpSmp, uvT - vec2f(e, 0.0), lodT).g;
    let gy = textureSampleLevel(titleTex, cpSmp, uvT + vec2f(0.0, e), lodT).g - textureSampleLevel(titleTex, cpSmp, uvT - vec2f(0.0, e), lodT).g;
    grad = vec2f(gx, -gy) * front * PT.look.x;
  }
  // engraved groove: height = -mask, so the normal leans toward +grad
  let nb = normalize(n0 + vec3f(grad * 1.4, 0.0));

  let ior = PT.img.w;
  let rdIn = refract(rd0, nb, 1.0 / ior);
  let through = cpTrace(v.op + rdIn * 1e-3, rdIn, lodImg, m * 3.2);

  // front surface (world space)
  let nw = normalize((PT.model * vec4f(nb, 0.0)).xyz);
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = max(dot(nw, Vd), 1e-3);
  let f0 = pow((ior - 1.0) / (ior + 1.0), 2.0);
  let rough = mix(0.03, 0.42, m);
  let Fr = f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0);
  let R = reflect(-Vd, nw);
  var refl = envColor(R, rough, 1.0) * F.ambient.w;
  // large studio card up front-left: its soft diagonal edge sweeps across the face as the plate tilts
  // (a strip card, so at no angle does it veil the whole face)
  let cs = 0.045 + rough * 0.2;
  let cx = dot(R, normalize(vec3f(-0.6, 0.8, 0.0))) + 0.2;
  let card = smoothstep(-cs, cs, cx) * (1.0 - smoothstep(0.16 - cs, 0.16 + cs, cx)) * smoothstep(0.4, 0.7, R.z);
  refl += vec3f(0.86, 0.9, 1.0) * card * 1.5 * mix(1.0, 0.35, sat(rough * 2.0));
  let L = normalize(F.sunDir.xyz);
  let H = normalize(L + Vd);
  let nl = sat(dot(nw, L));
  let a = max(rough * rough, 0.002);
  let spec = D_GGX(sat(dot(nw, H)), a) * V_Smith(nv, nl, a) * F_Schlick3(vec3f(f0), sat(dot(Vd, H))) * F.sunColor.rgb * nl;

  // frosted letters scatter what reaches them: a paler, softer version of the light behind
  let lum = dot(through, vec3f(0.2126, 0.7152, 0.0722));
  let frost = mix(through, vec3f(lum), 0.6) * 0.55 + irradiance(nw) * 0.16 + vec3f(0.02, 0.024, 0.028);
  var body = mix(through, frost, m * 0.9) + irradiance(nw) * halo * 0.015;

  // edge caustic glow: light piped along the walls gathers at the rim, strongest when back-lit
  let lo = (PT.inv * vec4f(L, 0.0)).xyz;
  let q2 = abs(v.op.xy) - (PT.size.xy - vec2f(PT.size.w));
  let ed = -(length(max(q2, vec2f(0.0))) + min(max(q2.x, q2.y), 0.0) - PT.size.w);
  let rim = exp(-max(ed, 0.0) / 0.045) * PT.glow.w
    * (0.35 + 0.65 * sat(0.2 - lo.z * 1.2))
    * (0.55 + 0.45 * sat(v.op.y / PT.size.y * 0.5 + 0.5))
    * mix(0.35, 1.0, sat(n0.z));
  body += PT.glow.rgb * rim;

  let c = body * (1.0 - Fr) + refl * Fr + spec;
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

const CP_FLOOR = /* wgsl */`
struct FLV { @builtin(position) pos: vec4f, @location(0) wp: vec3f };
@vertex fn fl_vs(@location(0) p: vec3f) -> FLV {
  var o: FLV;
  let w = vec3f(p.x + PT.model[3].x, PT.flr.w, p.z + PT.model[3].z);
  o.wp = w; o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}
// Light arriving at a floor point from the key light: rgb = light passed through the glass
// (absorption, print colour, frosted letters, edge caustic), w = unobstructed visibility (soft).
fn cpLightThrough(Q: vec3f, Lw: vec3f) -> vec4f {
  let qo = (PT.inv * vec4f(Q, 1.0)).xyz;
  let lo = normalize((PT.inv * vec4f(Lw, 0.0)).xyz);
  var res = 1.0;
  var t = 0.01;
  var hit = false;
  for (var i = 0; i < 40; i++) {
    let h = cpSdf(qo + lo * t);
    if (h < 5e-4) { hit = true; break; }
    res = min(res, PT.misc.w * h / t);
    t += clamp(h, 0.01, 0.35);
    if (t > 8.0) { break; }
  }
  // penumbra bottoms out near the transmitted level (glass, not a solid block)
  let edgeT = vec3f(0.3);
  if (!hit) { let s = smoothstep(0.0, 1.0, sat(res)); return vec4f(edgeT * (1.0 - s), s); }
  let hb = PT.size.xyz;
  let sd = select(lo, vec3f(1e-6), abs(lo) < vec3f(1e-6));
  let iv = vec3f(1.0) / sd;
  let ta = (-hb - qo) * iv;
  let tb = (hb - qo) * iv;
  let tn = max(max(min(ta.x, tb.x), min(ta.y, tb.y)), min(ta.z, tb.z));
  let tf = min(min(max(ta.x, tb.x), max(ta.y, tb.y)), max(ta.z, tb.z));
  let t0 = max(tn, 0.0);
  let chord = max(tf - t0, 0.0);
  let pen = -cpSdf(qo + lo * (t0 + tf) * 0.5);
  let r = PT.size.w;
  let z = (pen - 0.3 * r) / (0.22 * r);
  let caus = exp(-z * z) * PT.look.z;
  // dark line just inside the outline (rays bent away by the rounded edge), then the caustic
  var T = cpAbsorb(chord) * 0.86 * mix(0.45, 1.0, smoothstep(0.0, r, pen));
  if (abs(lo.z) > 1e-4) {
    let ti = (PT.img.z - qo.z) / lo.z;
    let pi = qo + lo * ti;
    if (ti > 0.0 && abs(pi.x) < PT.img.x && abs(pi.y) < PT.img.y) {
      let film = textureSampleLevel(coverTex, cpSmp, cpImgUV(pi.xy), 3.5).rgb;
      T *= sqrt(film) * 1.1 + vec3f(0.05);
    }
    let tz = (PT.size.z - qo.z) / lo.z;
    let pf = qo + lo * tz;
    if (tz > 0.0 && abs(pf.x) < PT.size.x && abs(pf.y) < PT.size.y) {
      let mk = textureSampleLevel(titleTex, cpSmp, cpTitleUV(pf.xy), 2.0).r;
      T *= 1.0 - 0.45 * mk * PT.look.x;
    }
  }
  let warm = mix(vec3f(1.0), PT.glow.rgb, 0.35);
  // inner penumbra: width grows with the distance from the occluder (t0) like the outer one
  let pw = max(t0 / max(PT.misc.w, 0.5), 0.02);
  let inner = smoothstep(0.0, pw, pen);
  return vec4f(mix(edgeT, T + warm * caus * inner, inner), 0.0);
}
@fragment fn fl_fs(v: FLV) -> @location(0) vec4f {
  let Q = v.wp;
  let Nf = vec3f(0.0, 1.0, 0.0);
  let Vd = normalize(F.camPos.xyz - Q);
  let Lw = normalize(F.sunDir.xyz);
  let lt = cpLightThrough(Q, Lw);
  var s: Surf;
  s.base = PT.flr.rgb; s.rough = 0.66; s.metal = 0.0; s.cc = 0.3; s.ccr = 0.24; s.spec = 0.6;
  // contact occlusion around the footprint (glass, so lighter than a solid block)
  let qo = (PT.inv * vec4f(Q, 1.0)).xyz;
  let r = PT.size.w;
  let dq = abs(qo.xz) - (PT.size.xz - vec2f(r));
  let dd = max(length(max(dq, vec2f(0.0))) + min(max(dq.x, dq.y), 0.0) - r, 0.0);
  let ao = sat(1.0 - 0.45 * exp(-dd / 0.05) - 0.22 * exp(-dd / 0.4));
  var c = shadeLit(Q, Nf, Vd, s, lt.w) * ao;
  c += s.base / PI * F.sunColor.rgb * sat(dot(Nf, Lw)) * lt.rgb;
  // fade into the seamless backdrop far away
  let dist = length(Q.xz - PT.model[3].xz);
  c = mix(c, backdrop(-Vd), smoothstep(5.0, 13.0, dist));
  return vec4f(fogMix(c, Q), 1.0);
}
`;

// ───────────────────────────── 2D canvas art ─────────────────────────────
function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Procedural painterly cover: night sky, moon, sea horizon in navy and amber. Returns a canvas. */
export function paintCover(w = COVER_W, h = Math.round(COVER_W * 1.39), seed = 7) {
  const rnd = mulberry32(seed);
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
  const c = mkCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
  const hor = Math.round(h * 0.6);
  const moon = { x: w * 0.64, y: h * 0.27, r: w * 0.1 };

  // 1. underpainting
  let gr = g.createLinearGradient(0, 0, 0, hor);
  gr.addColorStop(0, '#020A15'); gr.addColorStop(0.42, '#041C35'); gr.addColorStop(0.8, '#183755'); gr.addColorStop(1, '#4E4650');
  g.fillStyle = gr; g.fillRect(0, 0, w, hor + 2);
  const glow = (x, y, rx, ry, col, a) => {
    g.save(); g.translate(x, y); g.scale(1, ry / rx);
    const rg = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    rg.addColorStop(0, col.replace('A', a)); rg.addColorStop(1, col.replace('A', 0));
    g.fillStyle = rg; g.fillRect(-rx, -rx, rx * 2, rx * 2); g.restore();
  };
  glow(moon.x, hor, w * 0.75, w * 0.2, 'rgba(204,140,80,A)', 0.42);           // warm horizon
  glow(moon.x, moon.y, moon.r * 5.2, moon.r * 5.2, 'rgba(242,206,150,A)', 0.34); // moon halo
  gr = g.createLinearGradient(0, hor, 0, h);
  gr.addColorStop(0, '#132D49'); gr.addColorStop(0.25, '#0A2139'); gr.addColorStop(1, '#030C18');
  g.fillStyle = gr; g.fillRect(0, hor, w, h - hor);
  // moon path column on the water
  g.save(); g.beginPath(); g.rect(0, hor, w, h - hor); g.clip();
  glow(moon.x, hor + (h - hor) * 0.35, w * 0.16, (h - hor) * 0.75, 'rgba(226,162,92,A)', 0.32);
  g.restore();

  // 2. painterly dabs that pick up the underpainting colour
  const base = g.getImageData(0, 0, w, h).data;
  const N = Math.round(w * h / 52);
  for (let i = 0; i < N; i++) {
    const x = rnd() * w, y = rnd() * h, k = ((y | 0) * w + (x | 0)) * 4;
    const j = (rnd() - 0.5) * 16;
    const sea = y > hor;
    const len = sea ? 5 + rnd() * 24 : 7 + rnd() * 20, wid = sea ? 1.1 + rnd() * 2.2 : 1.8 + rnd() * 3.6;
    const ang = sea ? (rnd() - 0.5) * 0.1 : Math.sin(y * 0.011 + x * 0.004) * 0.32 + (rnd() - 0.5) * 0.28;
    g.globalAlpha = 0.16 + rnd() * 0.24;
    g.fillStyle = `rgb(${Math.max(0, Math.min(255, base[k] + j)) | 0},${Math.max(0, Math.min(255, base[k + 1] + j)) | 0},${Math.max(0, Math.min(255, base[k + 2] + j * 1.2)) | 0})`;
    const cs = Math.cos(ang), sn = Math.sin(ang);
    g.setTransform(cs, sn, -sn, cs, x, y);
    g.beginPath(); g.ellipse(0, 0, len, wid, 0, 0, Math.PI * 2); g.fill();
  }
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1;

  // 3. stars
  for (let i = 0; i < 170; i++) {
    const x = rnd() * w, y = Math.pow(rnd(), 1.3) * hor * 0.82;
    if (Math.hypot(x - moon.x, y - moon.y) < moon.r * 2.6) continue;
    const s = 0.5 + rnd() * rnd() * 1.6;
    g.globalAlpha = 0.25 + rnd() * 0.6;
    g.fillStyle = rnd() < 0.2 ? '#F4D9AE' : '#DCE7F5';
    g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;

  // 4. moon
  g.save(); g.beginPath(); g.arc(moon.x, moon.y, moon.r, 0, Math.PI * 2); g.clip();
  let rg = g.createRadialGradient(moon.x - moon.r * 0.3, moon.y - moon.r * 0.3, moon.r * 0.1, moon.x, moon.y, moon.r);
  rg.addColorStop(0, '#FFF4DE'); rg.addColorStop(0.7, '#F6DDAE'); rg.addColorStop(1, '#E7BE82');
  g.fillStyle = rg; g.fillRect(moon.x - moon.r, moon.y - moon.r, moon.r * 2, moon.r * 2);
  for (let i = 0; i < 90; i++) {   // soft maria + brush texture
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * moon.r;
    g.globalAlpha = 0.05 + rnd() * 0.07;
    g.fillStyle = rnd() < 0.6 ? '#B98E5C' : '#FFF8EA';
    g.beginPath(); g.ellipse(moon.x + Math.cos(a) * d, moon.y + Math.sin(a) * d, 3 + rnd() * moon.r * 0.28, 2 + rnd() * moon.r * 0.16, rnd() * 3, 0, Math.PI * 2); g.fill();
  }
  g.restore(); g.globalAlpha = 1;

  // 5. thin cloud streaks across the lower moon, lit on top
  for (let i = 0; i < 7; i++) {
    const y = moon.y + moon.r * (0.15 + i * 0.22) + gauss() * 6, x = moon.x + gauss() * w * 0.16;
    const lw = w * (0.12 + rnd() * 0.22), lh = 1.6 + rnd() * 3;
    g.globalAlpha = 0.22 + rnd() * 0.16; g.fillStyle = '#0A223D';
    g.beginPath(); g.ellipse(x, y, lw, lh, (rnd() - 0.5) * 0.04, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 0.18 + rnd() * 0.14; g.fillStyle = '#E7B47A';
    g.beginPath(); g.ellipse(x + gauss() * 10, y - lh * 0.8, lw * 0.7, 1.2, 0, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;

  // 6. horizon line and moonlight glints on the sea
  gr = g.createLinearGradient(0, 0, w, 0);
  gr.addColorStop(0, 'rgba(233,185,138,0.05)'); gr.addColorStop(moon.x / w, 'rgba(240,196,140,0.55)'); gr.addColorStop(1, 'rgba(233,185,138,0.05)');
  g.fillStyle = gr; g.fillRect(0, hor - 1, w, 2);
  for (let i = 0; i < 520; i++) {
    const f = Math.pow(rnd(), 1.5), y = hor + 3 + f * (h - hor) * 0.96;
    const spread = w * (0.015 + 0.15 * f), x = moon.x + gauss() * spread;
    const len = 3 + rnd() * (8 + 34 * f), th = 0.8 + rnd() * (1 + 1.6 * f);
    g.globalAlpha = Math.max(0, (1 - f) * 0.7 * rnd() + 0.06);
    g.fillStyle = rnd() < 0.55 ? '#F2BE77' : '#FFE5BB';
    g.beginPath(); g.ellipse(x, y, len, th, (rnd() - 0.5) * 0.05, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;

  // 7. vignette + grain
  rg = g.createRadialGradient(w * 0.55, h * 0.42, Math.min(w, h) * 0.3, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.62);
  rg.addColorStop(0, 'rgba(1,6,14,0)'); rg.addColorStop(1, 'rgba(1,6,14,0.55)');
  g.fillStyle = rg; g.fillRect(0, 0, w, h);
  const id = g.getImageData(0, 0, w, h), px = id.data;
  for (let i = 0; i < px.length; i += 4) {
    const n = (rnd() - 0.5) * 7;
    px[i] = px[i] + n; px[i + 1] = px[i + 1] + n; px[i + 2] = px[i + 2] + n; px[i + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  return c;
}

/** Draws a source (canvas, ImageBitmap, img, video frame) into a w×h canvas, cover-fit and centred. */
function coverFit(src, w, h) {
  const c = mkCanvas(w, h), g = c.getContext('2d');
  const sw = src.naturalWidth || src.videoWidth || src.displayWidth || src.width || w, sh = src.naturalHeight || src.videoHeight || src.displayHeight || src.height || h;
  const s = Math.max(w / sw, h / sh), dw = sw * s, dh = sh * s;
  g.fillStyle = '#031C35'; g.fillRect(0, 0, w, h);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
  return c;
}

/** Title mask for the whole front face: r = letters, g = soft bevel blur, b = wide halo. */
function titleMask(text, W = MASK_W, H = MASK_H) {
  const sharp = mkCanvas(W, H), g = sharp.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  text = (text || '').trim();
  if (text) {
    const maxW = W * 0.76;
    let size = W * 0.115;
    const setFont = () => { g.font = `700 ${size}px ${FONT}`; if ('letterSpacing' in g) g.letterSpacing = `${(-size * 0.02).toFixed(1)}px`; };
    setFont();
    let lines = [text];
    if (g.measureText(text).width > maxW) {
      size = Math.max(W * 0.075, size * maxW / g.measureText(text).width); setFont();
      if (g.measureText(text).width > maxW) {
        // two lines, split at the space nearest the middle (or the middle character)
        const mid = text.length / 2;
        let cut = -1;
        for (let i = 0; i < text.length; i++) if (text[i] === ' ' && (cut < 0 || Math.abs(i - mid) < Math.abs(cut - mid))) cut = i;
        lines = cut > 0 ? [text.slice(0, cut), text.slice(cut + 1)] : [text.slice(0, Math.ceil(mid)), text.slice(Math.ceil(mid))];
        size = W * 0.1; setFont();
        const widest = Math.max(...lines.map((l) => g.measureText(l).width));
        if (widest > maxW) { size *= maxW / widest; setFont(); }
      }
    }
    g.fillStyle = '#FFF'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const lh = size * 1.16, last = H * 0.885;
    lines.forEach((l, i) => g.fillText(l, W / 2, last - (lines.length - 1 - i) * lh));
  }
  const blur = (px) => {
    const c = mkCanvas(W, H), b = c.getContext('2d', { willReadFrequently: true });
    b.fillStyle = '#000'; b.fillRect(0, 0, W, H);
    b.filter = `blur(${px}px)`; b.drawImage(sharp, 0, 0); b.filter = 'none';
    return b.getImageData(0, 0, W, H).data;
  };
  const r = g.getImageData(0, 0, W, H), gg = blur(5), bb = blur(22), d = r.data;
  for (let i = 0; i < d.length; i += 4) { d[i + 1] = gg[i]; d[i + 2] = bb[i]; d[i + 3] = 255; }
  const out = mkCanvas(W, H); out.getContext('2d').putImageData(r, 0, 0);
  return out;
}

function mipCount(w, h) { return Math.floor(Math.log2(Math.max(w, h))) + 1; }
function uploadMips(device, tex, canvas) {
  let src = canvas, w = canvas.width, h = canvas.height;
  for (let lv = 0; lv < tex.mipLevelCount; lv++) {
    if (lv > 0) {
      const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1), c = mkCanvas(nw, nh), g = c.getContext('2d');
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, nw, nh);
      src = c; w = nw; h = nh;
    }
    device.queue.copyExternalImageToTexture({ source: src }, { texture: tex, mipLevel: lv }, [w, h]);
  }
}

// ───────────────────────────── scene object ─────────────────────────────
/**
 * Adds the cover plate to `scene` (draws through scene.onOpaque / scene.onTransparent, chaining any
 * existing hooks). opts: COVER_DEFAULTS plus `image` | `imageBitmap` (any drawable; null = painted cover).
 * Returns { update(params), setTitle(text), setImage(src|null), dispose(), mesh, coverCanvas }.
 */
export function createCoverPlate(engine, scene, opts = {}) {
  const d = engine.device, U = GPUTextureUsage;
  const o = { ...COVER_DEFAULTS, ...opts };
  const errs = (where, msg) => { E.gpuErrors.push('coverplate ' + where + ': ' + msg); console.error('[coverplate] ' + where + ': ' + msg); };

  const imgHW = o.width / 2 - o.margin, imgHH = o.height / 2 - o.margin;
  const coverW = COVER_W, coverH = Math.round(COVER_W * imgHH / imgHW);

  // ── GPU resources ──
  d.pushErrorScope('validation');
  const layout = d.createBindGroupLayout({ label: 'coverplate', entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
    { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
    { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
    { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } }] });
  const ubuf = d.createBuffer({ label: 'coverplate-u', size: 240, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const coverTex = d.createTexture({ label: 'cover', size: [coverW, coverH], format: 'rgba8unorm-srgb', mipLevelCount: mipCount(coverW, coverH),
    usage: U.TEXTURE_BINDING | U.COPY_DST | U.RENDER_ATTACHMENT });
  const titleTex = d.createTexture({ label: 'title-mask', size: [MASK_W, MASK_H], format: 'rgba8unorm', mipLevelCount: mipCount(MASK_W, MASK_H),
    usage: U.TEXTURE_BINDING | U.COPY_DST | U.RENDER_ATTACHMENT });
  const smp = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', maxAnisotropy: 8 });
  const bg = d.createBindGroup({ layout, entries: [
    { binding: 0, resource: { buffer: ubuf } }, { binding: 1, resource: coverTex.createView() },
    { binding: 2, resource: titleTex.createView() }, { binding: 3, resource: smp }] });

  const modPlate = d.createShaderModule({ label: 'coverplate-plate', code: E.WGSL.frame + E.WGSL.trans + CP_COMMON + CP_PLATE });
  const modFloor = d.createShaderModule({ label: 'coverplate-floor', code: E.WGSL.frame + CP_COMMON + CP_FLOOR });
  for (const [name, m] of [['plate', modPlate], ['floor', modFloor]]) {
    m.getCompilationInfo().then((info) => info.messages.forEach((msg) => {
      const s = `${name} ${msg.type} L${msg.lineNum}:${msg.linePos} ${msg.message}`;
      if (msg.type === 'error') errs('wgsl', s); else console.warn('[coverplate] ' + s);
    }));
  }
  const hdr = [{ format: engine.formats.color }], ms = { count: engine.formats.sampleCount };
  const platePipe = d.createRenderPipeline({
    label: 'coverplate-plate',
    layout: d.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout, engine.layouts.trans] }),
    vertex: { module: modPlate, entryPoint: 'cp_vs', buffers: [E.VERTEX_LAYOUT] },
    fragment: { module: modPlate, entryPoint: 'cp_fs', targets: hdr },
    primitive: { cullMode: 'back' },
    depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
    multisample: ms,
  });
  const floorPipe = d.createRenderPipeline({
    label: 'coverplate-floor',
    layout: d.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout] }),
    vertex: { module: modFloor, entryPoint: 'fl_vs', buffers: [E.VERTEX_LAYOUT] },
    fragment: { module: modFloor, entryPoint: 'fl_fs', targets: hdr },
    primitive: { cullMode: 'none' },
    depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' },
    multisample: ms,
  });
  d.popErrorScope().then((e) => { if (e) errs('validation', e.message); });

  const mesh = E.roundedBox({ width: o.width, height: o.height, depth: o.thickness, radius: o.radius, segments: 12, inner: 6 });
  const floorMesh = E.plane({ width: 40, depth: 40 });

  // Without our own floor, a transmissive proxy (covered exactly by the hook draw) puts the plate
  // into the engine's shadow map. With it, shadows are analytic and an empty scene gets a buried anchor
  // so the engine always has one item to pack.
  let proxy = null, anchor = null;
  const placeAt = () => [o.position[0], o.floorY + o.position[1] + o.height / 2 + 0.01, o.position[2]];
  if (!o.floor) proxy = scene.add(mesh, { transmission: 1, ior: o.ior, roughness: 0.05, castShadow: true, receiveShadow: false, color: '#FFFFFF' }, { position: placeAt(), rotation: [0, o.yaw, 0] });
  else if (!scene.items.length) anchor = scene.add(E.roundedBox({ width: 0.01, height: 0.01, depth: 0.01, radius: 0 }), { castShadow: false, receiveShadow: false, color: '#000000' }, { position: [o.position[0], o.floorY - 1, o.position[2]] });

  // ── uniforms ──
  const u = new Float32Array(60);
  const writeUniforms = () => {
    const model = E.mat4.trs(placeAt(), [0, o.yaw, 0], [1, 1, 1]);
    u.set(model, 0); u.set(E.mat4.invert(model), 16);
    u.set([o.width / 2, o.height / 2, o.thickness / 2, Math.min(o.radius, o.thickness / 2 - 1e-3)], 32);
    u.set([imgHW, imgHH, o.imageDepth, o.ior], 36);
    u.set([...E.color(o.tint), o.tintDistance], 40);
    u.set([...E.color(o.glow), o.glowStrength], 44);
    u.set([o.etch, o.exposure, o.caustic, o.dispersion], 48);
    u.set([...E.color(o.floorColor), o.floorY], 52);
    u.set([1 / MASK_W, coverW / (2 * imgHW), MASK_W / o.width, o.softness], 56);
    d.queue.writeBuffer(ubuf, 0, u);
    if (proxy) proxy.set({ position: placeAt(), rotation: [0, o.yaw, 0] });
  };
  writeUniforms();

  // ── textures ──
  let coverCanvas = null, title = o.title;
  const setImage = (src) => {
    coverCanvas = src ? coverFit(src, coverW, coverH) : paintCover(coverW, coverH);
    uploadMips(d, coverTex, coverCanvas);
    api.coverCanvas = coverCanvas;
    scene.changed();
  };
  const drawTitle = () => { uploadMips(d, titleTex, titleMask(title)); scene.changed(); };
  const setTitle = (text) => {
    title = text == null ? '' : String(text);
    drawTitle();
    // redraw once the local Pretendard face has loaded (canvas text falls back until then)
    if (document.fonts && document.fonts.load) {
      const want = title;
      document.fonts.load(`700 64px ${FONT}`, title || '가').then(() => { if (want === title && !disposed) drawTitle(); }).catch(() => { });
    }
  };

  // ── hooks ──
  const prevO = scene.onOpaque, prevT = scene.onTransparent;
  const onOpaque = (ctx) => {
    if (prevO) prevO(ctx);
    if (!o.floor) return;
    const p = ctx.pass, g = engine.upload(floorMesh);
    p.setPipeline(floorPipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    const p = ctx.pass, g = engine.upload(mesh);
    p.setPipeline(platePipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;

  let disposed = false;
  const api = {
    mesh, coverCanvas: null, options: o,
    /** update(params): change plate parameters (position, yaw, etch, exposure, glow, glowStrength, tint, caustic, …).
     *  update(t, dt) from scene.update is a no-op: the plate is static and renders only on change. */
    update(params = {}) {
      if (disposed || params === null || typeof params !== 'object') return;
      for (const k of Object.keys(params)) if (k in COVER_DEFAULTS && !FIXED.includes(k)) o[k] = params[k];
      writeUniforms(); scene.changed();
    },
    setTitle, setImage,
    dispose() {
      if (disposed) return; disposed = true;
      if (scene.onOpaque === onOpaque) scene.onOpaque = prevO || null;
      if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
      if (proxy) scene.remove(proxy);
      if (anchor) scene.remove(anchor);
      // let in-flight frames finish before freeing
      d.queue.onSubmittedWorkDone().then(() => { ubuf.destroy(); coverTex.destroy(); titleTex.destroy(); });
      scene.changed();
    },
  };
  setImage(o.image || o.imageBitmap || null);
  setTitle(title);
  return api;
}
