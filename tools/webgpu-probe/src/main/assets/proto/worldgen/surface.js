// Civilight worldgen — high-detail procedural surfaces (terrain, rock, masonry, roofs, wood, facades).
// Meshes keep the engine vertex layout; uv.x = material id + 0.5, uv.y = material parameter (terrain: sand weight).
// Per-pixel detail: 3D noise bump mapping (finite differences in the tangent plane), material patterns, glints.
//   0 ground (sand / soil / rock by slope / snow by albedo)  1 rock  2 brick  3 plaster  4 roof tiles
//   5 wood planks  6 glass facade (window grid, lit at night)  7 stone blocks (ashlar)  8 ice  9 metal panels  10 bark

import * as E from '../engine.js';

export const SURF = { ground: 0, rock: 1, brick: 2, plaster: 3, roof: 4, wood: 5, facade: 6, stone: 7, ice: 8, metal: 9, bark: 10 };
export const SURF_MAT = { surf: true, color: '#FFFFFF' };
/** Tag every vertex of a mesh with a surface material. */
export function tagSurf(mesh, id, param = 0) { const U = mesh.uvs; for (let i = 0; i < U.length; i += 2) { U[i] = id + 0.5; U[i + 1] = param; } return mesh; }

const NOISE = /* wgsl */`
fn h31(p: vec3f) -> f32 { var q = fract(p * 0.1031); q += dot(q, q.zyx + 31.32); return fract((q.x + q.y) * q.z); }
fn h21s(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn vn3(p: vec3f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3f(1, 0, 0)), u.x), mix(h31(i + vec3f(0, 1, 0)), h31(i + vec3f(1, 1, 0)), u.x), u.y),
             mix(mix(h31(i + vec3f(0, 0, 1)), h31(i + vec3f(1, 0, 1)), u.x), mix(h31(i + vec3f(0, 1, 1)), h31(i + vec3f(1, 1, 1)), u.x), u.y), u.z);
}
fn fb3(p0: vec3f, oct: i32) -> f32 { var p = p0; var a = 0.5; var s = 0.0; for (var i = 0; i < oct; i++) { s += a * vn3(p); p = p * 2.07 + vec3f(1.7, 9.2, 3.1); a *= 0.5; } return s; }
fn vor2(p: vec2f) -> vec2f {   // (distance to nearest, edge distance)
  let ip = floor(p); let fp = fract(p); var d1 = 8.0; var d2 = 8.0;
  for (var j = -1; j <= 1; j++) { for (var i = -1; i <= 1; i++) { let g = vec2f(f32(i), f32(j)); let o = vec2f(h21s(ip + g), h21s(ip + g + 17.0)); let d = length(g + o - fp); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; } } }
  return vec2f(d1, d2 - d1);
}
`;
const SURF_WGSL = NOISE + /* wgsl */`
struct SurfU { a: vec4f /*time, wind angle, night, feature scale*/, b: vec4f /*water level, wet band, snow, 0*/ };
@group(1) @binding(0) var<uniform> SU: SurfU;
struct SIn { @location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) c: vec3f };
struct SOut { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) c: vec3f };
@vertex fn vs_surf(i: SIn) -> SOut { var o: SOut; o.pos = F.viewProj * vec4f(i.p, 1.0); o.wp = i.p; o.n = i.n; o.uv = i.uv; o.c = i.c; return o; }
@vertex fn vs_surf_sh(i: SIn) -> @builtin(position) vec4f { return F.lightViewProj * vec4f(i.p, 1.0); }

// detail height (world units) for a material at p
fn hDetail(m: i32, p: vec3f, N: vec3f, prm: f32, fade: f32) -> f32 {
  if (m == 0) {
    let wa = SU.a.y; let wd = vec2f(cos(wa), sin(wa));
    let rip = sin(dot(p.xz, wd) * 22.0 + vn3(p * 1.7) * 7.0) * 0.0045 * prm * smoothstep(0.55, 0.9, N.y);
    let grain = (vn3(p * 140.0) - 0.5) * 0.0016 * fade;
    let clump = (fb3(p * 7.0, 3) - 0.5) * 0.02 * (1.0 - prm);
    let peb = (fb3(p * 24.0, 3) - 0.5) * 0.004 * (1.0 - prm) * fade;
    let rockB = (fb3(p * 2.6, 4) - 0.5) * 0.08 * (1.0 - smoothstep(0.55, 0.8, N.y));
    return rip + grain + clump + peb + rockB;
  }
  if (m == 1) {
    let large = (fb3(p * 2.2, 4) - 0.5) * 0.06;
    let fine = (fb3(p * 16.0, 3) - 0.5) * 0.008 * fade;
    let strata = sin(p.y * 38.0 + fb3(p * 3.0, 2) * 6.0) * 0.0025;
    let crack = -(1.0 - smoothstep(0.0, 0.025, vor2(vec2f(p.x + p.z * 0.6, p.y * 1.7) * 11.0).y)) * 0.003 * smoothstep(0.55, 0.75, fb3(p * 1.5, 2));
    return large + fine + strata + crack;
  }
  let up = vec3f(0.0, 1.0, 0.0);
  let th = normalize(cross(up, N) + vec3f(1e-4, 0.0, 0.0));
  let u = dot(p, th); let v = p.y;
  if (m == 2 || m == 7) {   // brick / ashlar: staggered courses with mortar grooves
    let bh = select(0.075, 0.16, m == 7); let bw = select(0.2, 0.34, m == 7);
    let row = floor(v / bh); let uu = u / bw + row * 0.5;
    let fu = fract(uu); let fv = fract(v / bh);
    let mortar = min(min(fu, 1.0 - fu) * bw, min(fv, 1.0 - fv) * bh);
    let face = (vn3(vec3f(floor(uu), row, 3.1)) - 0.5) * 0.004 + (vn3(p * 40.0) - 0.5) * 0.0015 * fade;
    return -0.008 * (1.0 - smoothstep(0.004, 0.012, mortar)) + face;
  }
  if (m == 3) { return (fb3(p * 30.0, 3) - 0.5) * 0.0025 * fade + (fb3(p * 4.0, 2) - 0.5) * 0.004; }
  if (m == 4) {   // roof tiles: rows down the slope, rounded tiles across
    let r = fract(v * 16.0 + u * 0.0); let c = fract(u * 12.0 + floor(v * 16.0) * 0.5);
    return (1.0 - r) * 0.01 + sin(c * 3.1416) * 0.004;
  }
  if (m == 5) { let pl = fract(v * 9.0); return -0.004 * (1.0 - smoothstep(0.0, 0.08, min(pl, 1.0 - pl))) + (vn3(vec3f(u * 3.0, v * 60.0, 0.0)) - 0.5) * 0.002; }
  if (m == 6) { let fu = fract(u / 0.32); let fv = fract(v / 0.36); return select(0.0, -0.01, fu > 0.14 && fu < 0.9 && fv > 0.22 && fv < 0.92); }
  if (m == 8) { return (fb3(p * 5.0, 3) - 0.5) * 0.01; }
  if (m == 11) {   // coral: brain meanders (prm > 0.5) or polyp pits
    if (prm > 0.5) { let q = p * 9.0; let w2 = fb3(q * 0.7, 3) * 6.0; return sin(q.x * 2.0 + w2) * sin(q.z * 2.0 + w2 * 0.8 + q.y) * 0.006; }
    let th2 = normalize(cross(vec3f(0.0, 1.0, 0.0), N) + vec3f(1e-4, 0.0, 0.0));
    let cellp = vor2(vec2f(dot(p, th2), p.y + dot(p.xz, vec2f(0.3, 0.2))) * 70.0);
    return (smoothstep(0.0, 0.35, cellp.x) - 0.5) * -0.0016 * fade + (fb3(p * 12.0, 2) - 0.5) * 0.004;
  }
  if (m == 10) {   // bark: vertical furrows that wander, plates between them (prm = smooth bark, e.g. birch)
    let ang = atan2(p.z - floor(p.z), p.x - floor(p.x));
    let q = vec3f(u * 1.0, v * 0.18, 0.0);
    let fur = abs(sin(u * 55.0 + fb3(vec3f(u * 4.0, v * 1.2, 1.0), 3) * 7.0));
    let plates = fb3(vec3f(u * 18.0, v * 4.0, 2.0), 3);
    return mix(-(1.0 - smoothstep(0.0, 0.45, fur)) * 0.006 + (plates - 0.5) * 0.003, (vn3(p * 30.0) - 0.5) * 0.0008, prm);
  }
  if (m == 9) { let fu = fract(u / 0.5); let fv = fract(v / 0.5); return -0.003 * (1.0 - smoothstep(0.0, 0.02, min(min(fu, 1.0 - fu), min(fv, 1.0 - fv)))); }
  return 0.0;
}
@fragment fn fs_surf(v: SOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let m = i32(v.uv.x); let prm = v.uv.y;
  var N0 = normalize(v.n); if (!ff) { N0 = -N0; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let dist = length(F.camPos.xyz - v.wp);
  let fade = 1.0 - smoothstep(4.0, 28.0, dist);
  // bump: finite differences of the detail height in the tangent plane
  var t1 = normalize(cross(N0, vec3f(0.0, 0.0, 1.0)) + vec3f(1e-4)); if (abs(N0.z) > 0.9) { t1 = normalize(cross(N0, vec3f(1.0, 0.0, 0.0))); }
  let t2 = cross(N0, t1);
  let e = 0.004 + dist * 0.0015;
  let h0 = hDetail(m, v.wp, N0, prm, fade);
  let ha = hDetail(m, v.wp + t1 * e, N0, prm, fade);
  let hb = hDetail(m, v.wp + t2 * e, N0, prm, fade);
  let N = normalize(N0 - (t1 * (ha - h0) + t2 * (hb - h0)) / e);
  // albedo and surface by material
  var base = v.c; var rough = 0.85; var metal = 0.0; var spec = 1.0; var emis = vec3f(0.0);
  let p = v.wp;
  if (m == 0) {
    let slopeRock = 1.0 - smoothstep(0.6, 0.82, N0.y);
    let rockC = base * 0.75 * (0.8 + 0.4 * fb3(p * 3.0, 3));
    let soilVar = 0.82 + 0.36 * fb3(p * 5.0, 4);
    base = mix(base * soilVar, rockC, slopeRock);
    let lv = SU.b.x; let above = p.y - lv;
    let wet = (1.0 - smoothstep(0.0, SU.b.y, above)) * step(-0.3, above);
    base *= 1.0 - wet * 0.35; rough = mix(0.92, 0.35, wet);
    // grain sparkle on sand (view-dependent glints)
    if (prm > 0.2) {
      let cell = floor(p * 220.0); let g = h31(cell);
      let gd = normalize(vec3f(h31(cell + 1.3), h31(cell + 2.7), h31(cell + 4.1)) - 0.5);
      let H = normalize(normalize(F.sunDir.xyz) + Vd);
      emis += F.sunColor.rgb * step(0.985, g) * pow(sat(dot(gd, H)), 30.0) * 0.6 * prm * fade;
      base *= 0.94 + 0.12 * vn3(p * 90.0);
    }
    let lum = dot(base, vec3f(0.33));
    if (lum > 0.55) { rough = 0.6; emis += F.sunColor.rgb * step(0.993, h31(floor(p * 260.0))) * 0.25 * fade; }   // snow glitter
  } else if (m == 1) {
    let ao = 0.82 + 0.18 * smoothstep(-0.03, 0.03, h0);
    base *= ao * (0.8 + 0.4 * fb3(p * 6.0, 4)) * (0.9 + 0.2 * fb3(p * 40.0, 2));
    let lichen = smoothstep(0.62, 0.8, fb3(p * 4.0 + 7.0, 3)) * smoothstep(0.4, 0.8, N0.y);
    base = mix(base, vec3f(0.33, 0.36, 0.22) * 0.6, lichen * 0.6 * (1.0 - prm));
    rough = mix(0.8, 0.32, prm); spec = mix(1.0, 1.6, prm);   // prm 1: glossy basalt columns
  } else if (m == 2 || m == 7) {
    let mortarSh = smoothstep(-0.007, -0.001, h0);
    base *= mix(0.55, 1.0, mortarSh) * (0.85 + 0.3 * vn3(floor(p * vec3f(5.0, 13.0, 5.0))));
  } else if (m == 4) {
    base *= 0.75 + 0.4 * vn3(floor(p * vec3f(12.0, 16.0, 12.0)));
    rough = 0.7;
  } else if (m == 5) {
    base *= 0.8 + 0.3 * vn3(vec3f(p.x * 2.0, p.y * 9.0, p.z * 2.0)) * (0.9 + 0.1 * sin(p.x * 80.0 + vn3(p * 6.0) * 10.0));
  } else if (m == 6) {
    let up = vec3f(0.0, 1.0, 0.0); let th = normalize(cross(up, N0) + vec3f(1e-4, 0.0, 0.0));
    let u = dot(p, th) / 0.32; let vv = p.y / 0.36;
    let fu = fract(u); let fv = fract(vv);
    let glass = fu > 0.14 && fu < 0.9 && fv > 0.22 && fv < 0.92 && abs(N0.y) < 0.5;
    if (glass) {
      rough = 0.06; metal = 0.0; spec = 1.6; base = vec3f(0.03, 0.045, 0.06);
      let lit = step(0.55, h21s(vec2f(floor(u) + p.x * 0.01, floor(vv)) + floor(p.xz))) * SU.a.z;
      emis += vec3f(1.0, 0.78, 0.5) * lit * (0.6 + 0.8 * h21s(vec2f(floor(u), floor(vv)) + 3.0)) * 2.2;
    } else { rough = 0.45; metal = 0.3; }
  } else if (m == 8) { rough = 0.12; spec = 1.4; }
  else if (m == 9) { metal = 0.7; rough = 0.35; }
  else if (m == 11) { base *= 0.8 + 0.4 * smoothstep(-0.004, 0.004, h0); rough = 0.75; emis += base * 0.15 * SU.a.z; }
  else if (m == 10) {
    let furrow = smoothstep(-0.005, 0.0005, h0);
    base *= mix(0.45, 1.0, furrow) * (0.85 + 0.3 * fb3(p * vec3f(6.0, 1.5, 6.0), 3));
    let moss = smoothstep(0.55, 0.75, fb3(p * 2.0 + 3.0, 3)) * smoothstep(0.0, 0.6, -N0.x * 0.5 + 0.5) * (1.0 - smoothstep(0.0, 1.2, p.y - SU.b.w)) * (1.0 - prm);
    base = mix(base, vec3f(0.12, 0.17, 0.06), moss * 0.7);
    rough = 0.9;
  }
  var s: Surf; s.base = base; s.rough = rough; s.metal = metal; s.cc = 0.0; s.ccr = 0.1; s.spec = spec;
  let sh = shadowAt(v.wp, N, v.pos.xy);
  var c = shadeLit(v.wp, N, Vd, s, sh) + emis;
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

const cache = new WeakMap();
export async function surfacePipelines(engine) {
  if (cache.has(engine)) return cache.get(engine);
  const p = (async () => {
    const d = engine.device, L = engine.layouts, S = GPUShaderStage;
    const uL = d.createBindGroupLayout({ label: 'wg-surf-u', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
    const code = E.WGSL.frame + SURF_WGSL;
    const m = d.createShaderModule({ label: 'wg-surface', code });
    const info = await m.getCompilationInfo();
    for (const msg of info.messages) if (msg.type === 'error') { const s = `wg-surface L${msg.lineNum}:${msg.linePos} ${msg.message}`; E.gpuErrors.push(s); throw new Error(s); }
    const mS = d.createShaderModule({ label: 'wg-surface-sh', code: E.WGSL.frameStruct + `@vertex fn vs_surf_sh(@location(0) p: vec3f) -> @builtin(position) vec4f { return F.lightViewProj * vec4f(p, 1.0); }` });
    const [main, shadow] = await Promise.all([
      d.createRenderPipelineAsync({ label: 'wg-surface', layout: d.createPipelineLayout({ bindGroupLayouts: [L.frame, uL] }), vertex: { module: m, entryPoint: 'vs_surf', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: m, entryPoint: 'fs_surf', targets: [{ format: engine.formats.color }] }, primitive: { cullMode: 'none' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' }, multisample: { count: engine.formats.sampleCount } }),
      d.createRenderPipelineAsync({ label: 'wg-surface-sh', layout: d.createPipelineLayout({ bindGroupLayouts: [L.shadowFrame] }),
        vertex: { module: mS, entryPoint: 'vs_surf_sh', buffers: [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
        primitive: { cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 } }),
    ]);
    return { main, shadow, uL };
  })();
  cache.set(engine, p);
  return p;
}
