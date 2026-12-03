// 직검 — character prop preset for the Civilight 3D prototype.
// A straight sword whose blade is made of light: a short plain black grip (slim, matte, no guard, no pommel)
// and a long, thin, perfectly straight slat of light with a flat rectangular cross-section, constant width,
// and a single diagonal chisel cut at the tip. No plinth: it floats above a soft shadow on an unseen floor.
// Slow turntable on its own axis (fixed lean), pointer tilt comes from the camera.
//
// The blade is drawn by its own pipeline in scene.onTransparent: a short analytic march through the slab
// (box + tip plane) integrates a glow that is brighter at the edges and the tip cut than in the core,
// with a colour gradient along the length (root → tip), faint soft segment bands, Fresnel reflection,
// and a refracted, tinted view of what is behind it. Two line lights along the blade light the grip
// and the floor; they carry faint haze. Bloom comes from the HDR edge values.
// If the blade pipeline fails, an ordinary engine emissive blade stays visible and the error is reported.
//
// Usage:
//   const sword = createSword(engine, scene, { bladeColor: '#FF8C1A' });
//   scene.update = (t, dt) => sword.update(t, dt);   // set automatically if scene.update was empty
//   sword.setBladeColor('#3FA8FF'); sword.dispose();

import * as E from '../engine.js';

// ── look constants (not yet tuned in the browser) ──
export const SWORD_LOOK = {
  bladeColor: '#FF8C1A',   // gradient hue (sRGB); root = deeper, tip = brighter (see swordGradient)
  length: 1.5,             // blade length (world units)
  width: 0.084,            // blade width
  thickness: 0.016,        // blade thickness
  cut: 0.09,               // chisel tip: drop of the diagonal cut across the width
  gripLength: 0.34, gripWidth: 0.056, gripDepth: 0.032,
  gripColor: '#141518',    // matte black grip
  core: 1.6,               // glow of the blade core (HDR, before tone mapping)
  edge: 7.0,               // extra glow at the long edges (feeds bloom)
  tipGlow: 0.9,            // extra glow along the tip cut
  hot: 0.035,              // whitening of the hottest parts
  segments: 9,             // faint soft bands along the length
  bandDepth: 0.2,          // how much the band seams dim
  transmit: 0.72,          // how much of the background shows through
  refract: 0.035,          // screen-space refraction strength at tilted faces
  light: 2.4,              // intensity of each of the two line lights
  lightRadius: 3.2,
  haze: 0.45,
  breathe: 0.05,           // slow glow breathing
  spin: 0.3,               // turntable speed (rad/s), on the blade's own axis
  lean: 0.12,              // fixed sideways lean (rad)
  float: 0.16,             // gap between the grip end and the floor
  bob: 0.012,              // gentle hover
};

// ── colour ──
function hexToHsl(hex) {
  const [r, g, b] = E.hexToSrgb(hex);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (d < 1e-6) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60; if (h < 0) h += 360;
  return [h, s, l];
}
function hslToLinear(h, s, l) {
  h = ((h % 360) + 360) % 360; s = Math.min(1, Math.max(0, s)); l = Math.min(1, Math.max(0, l));
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r + m, g + m, b + m].map(E.srgbToLinear);
}
/** Root and tip colours (linear rgb) of the blade gradient from one picked hue. */
// The tip hue moves toward the nearest bright hue (up to 24° toward yellow for amber picks, 10° otherwise),
// the root 8° the other way and darker; near-white picks give a pale root and an almost white tip.
export function swordGradient(bladeColor, tipColor) {
  const [h, s] = hexToHsl(bladeColor);
  const goal = h >= 120 && h < 300 ? 180 : 60;
  const warm = h < 75 || h >= 345;   // amber family: the full shift toward yellow; other hues keep their identity
  const delta = ((goal - h + 540) % 360) - 180, step = Math.sign(delta) * Math.min(warm ? 24 : 10, Math.abs(delta)) || 10;
  const pale = s < 0.35;
  const root = hslToLinear(h - Math.sign(step) * 8, s, pale ? 0.72 : 0.45);
  const tip = tipColor ? E.color(tipColor) : hslToLinear(h + step, pale ? s * 0.6 : s * 0.95, pale ? 0.94 : warm ? 0.64 : 0.7);
  return { root, tip };
}

// ── geometry ──
function bladeMesh(k) {
  const hw = k.width / 2;
  // slat outline in XY (y along the blade, from the grip end), extruded along Z; chisel cut at the tip
  return E.extrude([[-hw, 0], [hw, 0], [hw, k.length], [-hw, k.length - k.cut]], { depth: k.thickness, bevel: 0 });
}

// ── blade shader (prepended with E.WGSL.frame + E.WGSL.trans: F, envColor, sat, sampleOpaque) ──
const BLADE_WGSL = /* wgsl */`
struct SwordU {
  model: mat4x4f, inv: mat4x4f,
  c0: vec4f,   // root colour (linear rgb), blade length
  c1: vec4f,   // tip colour (linear rgb), half width
  c2: vec4f,   // half thickness, tip cut, segments, band depth
  c3: vec4f,   // core, edge, tip glow, hot
  c4: vec4f,   // transmit, refract, intensity (breathing), 0
};
@group(1) @binding(0) var<uniform> SU: SwordU;

struct SwIn { @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f };
struct SwOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f, @location(1) wn: vec3f, @location(2) op: vec3f,
};

@vertex fn sw_vs(i: SwIn) -> SwOut {
  var o: SwOut;
  let w = SU.model * vec4f(i.pos, 1.0);
  o.pos = F.viewProj * w;
  o.wp = w.xyz;
  o.wn = (SU.model * vec4f(i.nrm, 0.0)).xyz;
  o.op = i.pos;
  return o;
}

// tip plane: dot(sw_tipN(), q) <= sw_tipD()
fn sw_tipN() -> vec3f { return vec3f(-SU.c2.y / (2.0 * SU.c1.w), 1.0, 0.0); }
fn sw_tipD() -> f32 { return SU.c0.w - 0.5 * SU.c2.y; }

// distance from a point on the slab surface, along d (object space), to where the ray leaves the slab
fn sw_exit(p: vec3f, d: vec3f) -> f32 {
  let hw = SU.c1.w;
  let ht = SU.c2.x;
  var tx = 1000.0;
  if (abs(d.x) > 1e-5) { tx = min(tx, (sign(d.x) * hw - p.x) / d.x); }
  if (abs(d.z) > 1e-5) { tx = min(tx, (sign(d.z) * ht - p.z) / d.z); }
  if (d.y < -1e-5) { tx = min(tx, -p.y / d.y); }
  let n = sw_tipN();
  let dn = dot(n, d);
  if (dn > 1e-5) { tx = min(tx, (sw_tipD() - dot(n, p)) / dn); }
  return max(tx, 0.0);
}

// glow density at q: x = core, y = edges (long edges, faces' rims, tip cut)
fn sw_dens(q: vec3f) -> vec2f {
  let ex = sat(abs(q.x) / SU.c1.w);
  let ez = sat(abs(q.z) / SU.c2.x);
  let n = sw_tipN();
  let tipd = max(sw_tipD() - dot(n, q), 0.0) / length(n);
  let rim = pow(ex, 12.0) + 0.35 * pow(ez, 8.0) + SU.c3.z * exp(-tipd / 0.01);
  let core = 0.75 + 0.25 * (1.0 - ex * ex);
  return vec2f(core, rim);
}

@fragment fn sw_fs(v: SwOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  // march through the slab from this surface point
  let eyeO = (SU.inv * vec4f(F.camPos.xyz, 1.0)).xyz;
  let dO = normalize(v.op - eyeO);
  let span = min(sw_exit(v.op, dO), 4.0 * SU.c1.w + SU.c2.y);
  let ds = span / 10.0;
  var acc = vec2f(0.0);
  for (var k = 0; k < 10; k++) {
    acc += sw_dens(v.op + dO * (ds * (f32(k) + 0.5)));
  }
  acc = acc * ds / (2.0 * SU.c2.x);   // 1 = straight through the slab, face on

  // colour along the length, soft segment bands, slow shimmer
  let len = SU.c0.w;
  let u = sat(v.op.y / len);
  let g = mix(SU.c0.rgb, SU.c1.rgb, smoothstep(0.0, 1.0, u));
  let seg = u * SU.c2.z;
  let sf = fract(seg);
  let sd = min(sf, 1.0 - sf) / 0.07;
  let seam = 1.0 - SU.c2.w * exp(-sd * sd);
  let alt = 1.0 + 0.05 * sin(floor(seg) * 2.39 + 0.7);
  let flow = 1.0 + 0.035 * sin(u * 23.0 - F.camPos.w * 1.6);
  let root = mix(0.6, 1.0, smoothstep(0.0, 0.035, u));
  let I = (SU.c3.x * acc.x + SU.c3.y * acc.y) * seam * alt * flow * root * SU.c4.z;
  let Ic = I / (1.0 + 0.03 * I);
  let glow = g * Ic + vec3f(SU.c3.w * Ic * Ic);

  // surface: Fresnel reflection + refracted, tinted background
  var N = normalize(v.wn);
  if (!ff) { N = -N; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = sat(dot(N, Vd));
  let fr = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  let refl = envColor(reflect(-Vd, N), 0.06, 1.0) * F.ambient.w * fr;
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let suv = v.pos.xy * F.viewport.zw + vec2f(Nv.x, -Nv.y) * (SU.c4.y * (1.0 - nv));
  let bg = sampleOpaque(suv);
  let tr = mix(vec3f(1.0), g, 0.4) * (SU.c4.x * exp(-acc.x * 0.15) * (1.0 - fr));
  let c = glow + bg * tr + refl;
  return vec4f(max(c, vec3f(0.0)), 1.0);
}
`;

const _pipes = new WeakMap();   // engine -> Promise<{pipe, bgl} | null>
function bladePipeline(engine) {
  let pr = _pipes.get(engine);
  if (pr) return pr;
  pr = (async () => {
    const d = engine.device;
    const report = (msg) => { E.gpuErrors.push('sword: ' + msg); console.error('[sword] ' + msg); };
    try {
      const module = d.createShaderModule({ label: 'sword-blade', code: E.WGSL.frame + E.WGSL.trans + BLADE_WGSL });
      const info = await module.getCompilationInfo();
      let bad = false;
      for (const m of info.messages) {
        const s = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`;
        if (m.type === 'error') { report(s); bad = true; } else console.warn('[sword] ' + s);
      }
      if (bad) return null;
      d.pushErrorScope('validation');
      let pipe = null, bgl = null;
      try {
        bgl = d.createBindGroupLayout({ label: 'sword', entries: [
          { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
        pipe = await d.createRenderPipelineAsync({
          label: 'sword-blade',
          layout: d.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, bgl, engine.layouts.trans] }),
          vertex: { module, entryPoint: 'sw_vs', buffers: [E.VERTEX_LAYOUT] },
          fragment: { module, entryPoint: 'sw_fs', targets: [{ format: engine.formats.color, blend: {
            color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }] },
          primitive: { cullMode: 'back' },
          depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
          multisample: { count: engine.formats.sampleCount },
        });
      } catch (e) { report('pipeline ' + (e.message || e)); }
      const err = await d.popErrorScope();
      if (err) { report('pipeline ' + err.message); return null; }
      return pipe ? { pipe, bgl } : null;
    } catch (e) { report(e.message || String(e)); return null; }
  })();
  _pipes.set(engine, pr);
  return pr;
}

/**
 * Add the 직검 prop (glowing straight sword, optionally floor + environment; no plinth) to a scene.
 * opts: bladeColor (gradient hue, sRGB hex), tipColor (optional explicit tip colour), position [x,y,z] of the floor point
 *       under the sword, floor = true, environment = true, phase, look = {} (overrides SWORD_LOOK).
 * Returns { update(t, dt), setBladeColor(hex, tipHex?), dispose(), items: {blade, grip, floor}, lights, ready: Promise<boolean> }.
 */
export function createSword(engine, scene, opts = {}) {
  const look = { ...SWORD_LOOK, ...(opts.look || {}) };
  const base = opts.position || [0, 0, 0];
  const d = engine.device;
  let bladeColor = opts.bladeColor || look.bladeColor, tipColor = opts.tipColor || null;
  let grad = swordGradient(bladeColor, tipColor);
  const mid = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

  if (opts.environment !== false) {
    scene.setEnvironment({
      skyTop: '#06090E', skyHorizon: '#101824', ground: '#06090E',
      sunDir: [0.5, 0.8, 0.35], sunColor: '#C9D6E8', sunIntensity: 0.45, ambient: 0.3, softbox: 0.25,
      fog: 0.05, fogColor: '#0C121B',
    });
  }
  const items = {};
  if (opts.floor !== false) {
    items.floor = scene.add(E.plane({ width: 240, depth: 240 }), { color: '#282C33', roughness: 0.62, castShadow: false }, { position: [base[0], base[1], base[2]] });
  }
  // blade: an engine emissive stand-in (visible only if the custom pipeline fails) that also carries the transform
  const bladeM = bladeMesh(look);
  const standIn = () => ({ color: '#FFFFFF', emissive: mid(grad.root, grad.tip, 0.5), emissiveStrength: 5, castShadow: false, receiveShadow: false });
  const blade = items.blade = scene.add(bladeM, standIn());
  const grip = items.grip = scene.add(
    E.roundedBox({ width: look.gripWidth, height: look.gripLength, depth: look.gripDepth, radius: Math.min(look.gripDepth, look.gripWidth) * 0.44, segments: 8 }),
    { color: look.gripColor, roughness: 0.82, specular: 0.35 });
  const gripOff = E.mat4.translation([0, -look.gripLength / 2 + 0.004, 0]);

  // light along the blade: lower and upper half, each with the gradient colour of its half
  const lights = [0, 1].map((i) => scene.addLight({
    type: 'line', position: [0, 0, 0], end: [0, 1, 0], color: mid(grad.root, grad.tip, i ? 0.78 : 0.22),
    intensity: look.light, radius: look.lightRadius, size: 0.035, haze: look.haze, hazeRadius: look.lightRadius * 0.4,
  }));
  const L = look.length, segA = [[0, L * 0.03, 0], [0, L * 0.5, 0]], segB = [[0, L * 0.5, 0], [0, L - look.cut * 0.5, 0]];

  // blade uniforms: model(16) inv(16) c0..c4 (20) = 52 floats
  const U = new Float32Array(52);
  let intensity = 1;
  const fillStatic = () => {
    U.set([...grad.root, L, ...grad.tip, look.width / 2, look.thickness / 2, look.cut, look.segments, look.bandDepth,
      look.core, look.edge, look.tipGlow, look.hot, look.transmit, look.refract, 1, 0], 32);
  };
  fillStatic();
  let gpu = null, disposed = false, buf = null, bg = null;
  const ready = bladePipeline(engine).then((o) => {
    if (!o || disposed) return false;
    buf = d.createBuffer({ label: 'sword-blade', size: 52 * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    bg = d.createBindGroup({ layout: o.bgl, entries: [{ binding: 0, resource: { buffer: buf } }] });
    gpu = o; blade.visible = false; scene.changed();
    return true;
  });

  const prevTrans = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (!gpu || disposed) return;
    const W = blade.world();
    U.set(W, 0); U.set(E.mat4.invert(W), 16); U[50] = intensity;
    d.queue.writeBuffer(buf, 0, U);
    const p = ctx.pass, g = engine.upload(bladeM);
    p.setPipeline(gpu.pipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  scene.onTransparent = onTransparent;

  const phase = opts.phase ?? 0.6;
  const update = (t) => {   // idempotent in t: safe to call more than once per frame
    const y = base[1] + look.float + look.gripLength + look.bob * Math.sin(t * 0.8);
    const W = E.mat4.trs([base[0], y, base[2]], [0, phase + t * look.spin, look.lean]);
    blade.matrix = W;
    grip.matrix = E.mat4.multiply(W, gripOff);
    intensity = 1 + look.breathe * Math.sin(t * 1.3);
    const segs = [segA, segB];
    lights.forEach((l, i) => {
      l.position = E.mat4.transformPoint(W, segs[i][0]);
      l.end = E.mat4.transformPoint(W, segs[i][1]);
      l.intensity = look.light * intensity;
    });
  };
  update(0);
  let ownUpdate = false;
  if (!scene.update) { scene.update = update; ownUpdate = true; }

  function setBladeColor(hex, tipHex = null) {
    bladeColor = hex; tipColor = tipHex;
    grad = swordGradient(bladeColor, tipColor);
    fillStatic();
    blade.set({ material: standIn() });
    lights.forEach((l, i) => l.set({ color: mid(grad.root, grad.tip, i ? 0.78 : 0.22) }));
    scene.changed();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const it of Object.values(items)) scene.remove(it);
    for (const l of lights) scene.removeLight(l);
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (ownUpdate && scene.update === update) scene.update = null;
    buf?.destroy();
    scene.changed();
  }
  return { update, setBladeColor, dispose, items, lights, ready };
}
