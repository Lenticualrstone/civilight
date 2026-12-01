// 탑 햇 — character prop preset for the Civilight 3D prototype.
// Dark navy felt top hat (lathe crown with a slight taper, oval brim curled up at the sides),
// a separate satin band. No plinth: the hat sits on a soft contact shadow on an unseen floor. Slow turntable.
//
// Felt and satin are not in the engine's material model, so the hat is drawn twice:
//   1. as ordinary opaque engine items (depth, diffuse, shadow casting / receiving), and
//   2. in scene.onOpaque, an additive overlay with its own pipeline that adds only what the engine lacks:
//      felt = Charlie sheen lobe + grazing fuzz rim with fibre noise; satin = Kajiya-Kay anisotropic
//      highlight along the band + anisotropic (bent-normal) environment sheen.
// If the overlay pipeline fails, the hat still renders (plain matte), and the error is reported.
//
// Usage:
//   const hat = createTopHat(engine, scene, { bandColor: '#8E2F3A' });
//   scene.update = (t, dt) => hat.update(t, dt);   // set automatically if scene.update was empty
//   hat.setBandColor('#8FB8E6'); hat.dispose();

import * as E from '../engine.js';

// ── look constants (not yet tuned in the browser) ──
export const TOPHAT_LOOK = {
  felt: '#1C2644',            // felt body (sRGB)
  sheen: '#7D8CAE',           // felt sheen colour (sRGB)
  sheenRoughness: 0.45,       // Charlie sheen roughness
  sheenSun: 1.0,              // sun sheen lobe strength
  sheenRim: 1.5,              // grazing fuzz rim strength (× environment irradiance)
  fibreScale: 140,            // fibre noise frequency (per object unit)
  satinSun: 0.6,              // satin anisotropic sun highlight strength
  satinEnv: 1.0,              // satin anisotropic environment strength
  spin: 0.35,                 // turntable speed (rad/s)
  bandColor: '#8E2F3A',       // default band colour
};
const OVAL = 0.88;            // head-shaped cross-section: z radius / x radius

// ── geometry ──
const crownR = (y) => 0.445 - 0.03 * y - 0.006 * Math.sin(Math.PI * Math.min(1, Math.max(0, y)));
const CROWN_TOP = 0.52, EDGE = 0.025;   // user: 0.975 too tall, 0.68 tall, 0.40 too flat → 0.52

function crownMesh() {
  const p = [[0, 0.02], [crownR(0.02), 0.02], [crownR(0.02), 0.02]];
  for (let k = 1; k <= 16; k++) { const y = 0.02 + (CROWN_TOP - 0.02) * (k / 16); p.push([crownR(y), y]); }
  const rT = crownR(CROWN_TOP), cx = rT - EDGE;
  for (let k = 1; k <= 6; k++) { const a = (k / 6) * Math.PI / 2; p.push([cx + EDGE * Math.cos(a), CROWN_TOP + EDGE * Math.sin(a)]); }
  p.push([cx * 0.55, CROWN_TOP + EDGE + 0.004], [0, CROWN_TOP + EDGE + 0.006]);
  return E.transformMesh(E.lathe(p, { segments: 96 }), E.mat4.scaling([1, 1, OVAL]));
}

const BRIM_IN = 0.40, BRIM_OUT = 0.80, BRIM_T = 0.03;
function brimMesh() {
  const segments = 128, lip = BRIM_T / 2, rl = BRIM_OUT - lip;
  const p = [[BRIM_IN, 0.06], [BRIM_IN, 0.06], [BRIM_IN, 0], [BRIM_IN, 0]];      // hidden inner wall (inside the crown)
  for (let k = 1; k <= 10; k++) p.push([BRIM_IN + (rl - BRIM_IN) * (k / 10), 0]);  // underside, outward
  for (let k = 1; k <= 8; k++) { const a = -Math.PI / 2 + (k / 8) * Math.PI; p.push([rl + lip * Math.cos(a), lip + lip * Math.sin(a)]); } // rolled edge
  for (let k = 1; k <= 10; k++) { const r = rl - (rl - 0.47) * (k / 10); p.push([r, BRIM_T]); }  // top, inward
  p.push([0.455, BRIM_T + 0.006], [crownR(0.06) + 0.002, 0.06]);                  // fillet into the crown wall
  const n = p.length;
  const m = E.transformMesh(E.lathe(p, { segments }), E.mat4.scaling([1, 1, OVAL]));
  // curl: 0 at the crown, rising toward ±x (the sides), slight dip toward ±z (front/back)
  const P = m.positions;
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], z = P[i + 2] / OVAL, r = Math.hypot(x, z);
    if (r <= 0.47) continue;
    const u = Math.min(1, (r - 0.47) / (BRIM_OUT - 0.47)), c2 = (x / r) ** 2;
    P[i + 1] += u * u * (0.13 * c2 - 0.016 * (1 - c2));
  }
  E.computeNormals(m);
  // lathe repeats the first column at the end; average the pair so the seam (at +x) has no crease
  const N = m.normals;
  for (let i = 0; i < n; i++) {
    const a = i * 3, b = (segments * n + i) * 3;
    const s = [N[a] + N[b], N[a + 1] + N[b + 1], N[a + 2] + N[b + 2]], l = Math.hypot(...s) || 1;
    for (let k = 0; k < 3; k++) N[a + k] = N[b + k] = s[k] / l;
  }
  m.bounds = E.computeBounds(P);
  return m;
}

const BAND_Y0 = 0.05, BAND_Y1 = 0.19, BAND_OFF = 0.009;
function bandMesh() {
  const rb = (y) => crownR(y) + BAND_OFF, c = 0.0035;
  const p = [[crownR(BAND_Y0) - 0.012, BAND_Y0], [rb(BAND_Y0) - c, BAND_Y0], [rb(BAND_Y0) - c, BAND_Y0]];
  p.push([rb(BAND_Y0 + c) - c * 0.3, BAND_Y0 + c * 0.3]);
  for (let k = 0; k <= 10; k++) { const y = BAND_Y0 + c + (BAND_Y1 - BAND_Y0 - 2 * c) * (k / 10); p.push([rb(y), y]); }
  p.push([rb(BAND_Y1 - c) - c * 0.3, BAND_Y1 - c * 0.3], [rb(BAND_Y1) - c, BAND_Y1], [rb(BAND_Y1) - c, BAND_Y1], [crownR(BAND_Y1) - 0.012, BAND_Y1]);
  return E.transformMesh(E.lathe(p, { segments: 96 }), E.mat4.scaling([1, 1, OVAL]));
}

let _meshes = null;
const meshes = () => (_meshes ||= (() => {
  const felt = E.mergeMeshes([crownMesh(), brimMesh()]);
  return { felt, band: bandMesh(), floor: E.plane({ width: 240, depth: 240 }) };
})());

// ── overlay shader (prepended with E.WGSL.frame: F, shadowAt, irradiance, envColor, sat, PI) ──
const OVERLAY_WGSL = /* wgsl */`
struct HatU {
  model: mat4x4f, normalMat: mat4x4f,
  a: vec4f,   // sheen / highlight colour (linear rgb), mode (0 felt, 1 satin)
  b: vec4f,   // sheen roughness, sun strength, rim / env strength, fibre scale
  c: vec4f,   // tint (band colour, linear rgb), oval ratio z/x
};
@group(1) @binding(0) var<uniform> HU: HatU;

struct HatIn { @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f };
struct HatOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f, @location(1) wn: vec3f, @location(2) op: vec3f, @location(3) wt: vec3f,
};

@vertex fn hat_vs(i: HatIn) -> HatOut {
  var o: HatOut;
  let w = HU.model * vec4f(i.pos, 1.0);
  var cp = F.viewProj * w;
  cp.z = cp.z - 1e-6 * cp.w;   // a hair in front of the engine's own draw of the same mesh
  o.pos = cp;
  o.wp = w.xyz;
  o.wn = (HU.normalMat * vec4f(i.nrm, 0.0)).xyz;
  o.op = i.pos;
  let k = HU.c.w;
  o.wt = (HU.model * vec4f(-i.pos.z / k, 0.0, i.pos.x * k, 0.0)).xyz;   // ellipse tangent (around the crown)
  return o;
}

fn hat_hash(p: vec3i) -> f32 {
  var h: u32 = (u32(p.x) * 73856093u) ^ (u32(p.y) * 19349663u) ^ (u32(p.z) * 83492791u);
  h = (h ^ (h >> 16u)) * 0x45d9f3bu;
  h = (h ^ (h >> 16u)) * 0x45d9f3bu;
  h = h ^ (h >> 16u);
  return f32(h) * (1.0 / 4294967296.0);
}
fn hat_vnoise(p: vec3f) -> f32 {
  let i = vec3i(floor(p));
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = mix(mix(hat_hash(i), hat_hash(i + vec3i(1, 0, 0)), u.x), mix(hat_hash(i + vec3i(0, 1, 0)), hat_hash(i + vec3i(1, 1, 0)), u.x), u.y);
  let b = mix(mix(hat_hash(i + vec3i(0, 0, 1)), hat_hash(i + vec3i(1, 0, 1)), u.x), mix(hat_hash(i + vec3i(0, 1, 1)), hat_hash(i + vec3i(1, 1, 1)), u.x), u.y);
  return mix(a, b, u.z);
}

@fragment fn hat_fs(v: HatOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let fw = length(fwidth(v.op)) * HU.b.w;
  var Ng = normalize(v.wn);
  if (!ff) { Ng = -Ng; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, Ng, v.pos.xy);
  var col = vec3f(0.0);
  if (HU.a.w < 0.5) {
    // felt: fibre noise (faded out where it would alias) + Charlie sheen + grazing fuzz
    let fade = sat(1.0 - fw);          // base octave
    let fade3 = sat(1.0 - fw * 1.9);   // finer octave
    let p = v.op * HU.b.w;
    let n1 = mix(0.5, hat_vnoise(p), fade);
    let n2 = hat_vnoise(p * 0.19 + vec3f(7.1, 3.3, 1.7));
    let n3 = mix(0.5, hat_vnoise(p * 1.9 + vec3f(2.0, 9.0, 4.0)), fade3);
    let fuzz = (0.55 + 0.6 * n1 * (0.6 + 0.8 * n3)) * (0.85 + 0.3 * n2);
    let N = normalize(Ng + (vec3f(n1, n3, n2) - vec3f(0.5)) * 0.18);
    let nv = max(dot(N, Vd), 1e-3);
    let nl = sat(dot(N, L));
    let H = normalize(L + Vd);
    let nh = sat(dot(N, H));
    let r = max(HU.b.x, 0.07);
    let inv = 1.0 / r;
    let sin2 = max(1.0 - nh * nh, 0.0078125);
    let D = (2.0 + inv) * pow(sin2, inv * 0.5) / (2.0 * PI);
    let Vis = 1.0 / (4.0 * (nl + nv - nl * nv) + 1e-3);
    let sun = D * Vis * nl * sh * HU.b.y;
    let rim = pow(1.0 - nv, 3.0) * HU.b.z * mix(0.55, 1.0, sh);
    col = HU.a.rgb * fuzz * (F.sunColor.rgb * sun + irradiance(N) * rim);
  } else {
    // satin: threads run around the crown (T); Kajiya-Kay highlight + bent-normal environment sheen
    let N = Ng;
    let nv = max(dot(N, Vd), 1e-3);
    let nlr = dot(N, L);
    var T = v.wt - N * dot(N, v.wt);
    let tl = length(T);
    if (tl < 1e-5) { T = vec3f(1.0, 0.0, 0.0); } else { T = T / tl; }
    let Bc = cross(N, T);
    let B = Bc / max(length(Bc), 1e-5);
    let H = normalize(L + Vd);
    let th = dot(T, H);
    let sinTH = sqrt(max(1.0 - th * th, 0.0));
    let lobe = vec3f(pow(sinTH, 90.0) * 0.55) + HU.c.rgb * (pow(sinTH, 14.0) * 0.35);
    let sun = lobe * F.sunColor.rgb * (sat(nlr) * sh * HU.b.y);
    let aT = cross(B, Vd);
    let aN = cross(aT, B);
    let bent = normalize(mix(N, aN, 0.7));
    let R = reflect(-Vd, bent);
    let fr = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
    let env = envColor(R, 0.3, 1.0) * F.ambient.w * mix(vec3f(1.0), HU.c.rgb, 0.5) * ((0.12 + fr) * HU.b.z * mix(0.6, 1.0, sh));
    col = sun + env;
  }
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
    const report = (msg) => { E.gpuErrors.push('tophat: ' + msg); console.error('[tophat] ' + msg); };
    try {
      const module = d.createShaderModule({ label: 'tophat-overlay', code: E.WGSL.frame + OVERLAY_WGSL });
      const info = await module.getCompilationInfo();
      let bad = false;
      for (const m of info.messages) {
        const s = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`;
        if (m.type === 'error') { report(s); bad = true; } else console.warn('[tophat] ' + s);
      }
      if (bad) return null;
      d.pushErrorScope('validation');
      let scoped = true;
      try {
      const bgl = d.createBindGroupLayout({ label: 'tophat', entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
      const add = { srcFactor: 'one', dstFactor: 'one', operation: 'add' };
      const pipe = await d.createRenderPipelineAsync({
        label: 'tophat-overlay',
        layout: d.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, bgl] }),
        vertex: { module, entryPoint: 'hat_vs', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module, entryPoint: 'hat_fs', targets: [{ format: engine.formats.color,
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

/**
 * Add the 탑 햇 prop (hat + band, optionally floor + environment; no plinth) to a scene.
 * opts: bandColor, position [x,y,z] of the hat's base (floor level), floor = true, environment = true, look = {} (overrides TOPHAT_LOOK).
 * Returns { update(t, dt), setBandColor(hex), dispose(), items, ready: Promise<boolean> }.
 */
export function createTopHat(engine, scene, opts = {}) {
  const look = { ...TOPHAT_LOOK, ...(opts.look || {}) };
  const base = opts.position || [0, 0, 0];
  const M = meshes(), d = engine.device;
  let bandColor = opts.bandColor || look.bandColor;

  if (opts.environment !== false) {
    scene.setEnvironment({ skyTop: '#06182C', skyHorizon: '#2C4762', ground: '#08131F', softbox: 1.3, fog: 0.05, fogColor: '#13283F' });
  }
  const items = [];
  if (opts.floor !== false) items.push(scene.add(M.floor, { color: '#0C1A2A', roughness: 0.92, castShadow: false }, { position: [base[0], base[1], base[2]] }));
  const hatY = base[1] - M.felt.bounds.min[1] + 0.002;
  const felt = scene.add(M.felt, { color: look.felt, roughness: 0.88, specular: 0.3 }, { position: [base[0], hatY, base[2]] });
  const band = scene.add(M.band, { color: bandColor, roughness: 0.5, specular: 0.6 }, { position: [base[0], hatY, base[2]] });
  items.push(felt, band);

  // overlay uniforms: model(16) normalMat(16) a b c (12) = 44 floats
  const parts = [
    { item: felt, data: new Float32Array(44), buf: null, bg: null },
    { item: band, data: new Float32Array(44), buf: null, bg: null },
  ];
  const fillStatic = () => {
    const sheen = E.color(look.sheen), tint = E.color(bandColor);
    parts[0].data.set([...sheen, 0, look.sheenRoughness, look.sheenSun, look.sheenRim, look.fibreScale, ...tint, OVAL], 32);
    parts[1].data.set([...tint, 1, 0.35, look.satinSun, look.satinEnv, 0, ...tint, OVAL], 32);
  };
  fillStatic();
  let overlay = null, disposed = false;
  const ready = overlayPipeline(engine).then((o) => {
    if (!o || disposed) return false;
    for (const p of parts) {
      p.buf = d.createBuffer({ label: 'tophat-part', size: 44 * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      p.bg = d.createBindGroup({ layout: o.bgl, entries: [{ binding: 0, resource: { buffer: p.buf } }] });
    }
    overlay = o; scene.changed();
    return true;
  });

  const prevOpaque = scene.onOpaque;
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (!overlay || disposed) return;
    const pass = ctx.pass;
    pass.setPipeline(overlay.pipe);
    pass.setBindGroup(0, ctx.bindGroups.frame);
    for (const p of parts) {
      if (!p.item.visible) continue;
      const W = p.item.world();
      p.data.set(W, 0); p.data.set(E.mat4.transpose(E.mat4.invert(W)), 16);
      d.queue.writeBuffer(p.buf, 0, p.data);
      const g = engine.upload(p.item.mesh);
      pass.setBindGroup(1, p.bg);
      pass.setVertexBuffer(0, g.vb); pass.setIndexBuffer(g.ib, 'uint32'); pass.drawIndexed(g.count);
    }
  };
  scene.onOpaque = onOpaque;

  const phase = opts.phase ?? -0.5;
  const update = (t) => {   // idempotent in t: safe to call more than once per frame
    const a = phase + t * look.spin;
    felt.rotation = [0, a, 0]; band.rotation = [0, a, 0];
  };
  update(0);
  let ownUpdate = false;
  if (!scene.update) { scene.update = update; ownUpdate = true; }

  function setBandColor(hex) {
    bandColor = hex;
    band.set({ material: { color: hex } });
    fillStatic();
    scene.changed();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (ownUpdate && scene.update === update) scene.update = null;
    for (const p of parts) p.buf?.destroy();
    scene.changed();
  }
  return { update, setBandColor, dispose, items: { felt, band }, ready };
}
