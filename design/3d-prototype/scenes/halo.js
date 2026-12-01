// 광륜 — character prop preset for the Civilight 3D prototype.
// A floating halo: a hot emissive core ring sleeved in a clear glass tube, two fine pale-gold wire rings inside it,
// a ring of short glowing segments between the wires, and a broken hairline ring outside. Main ring and parts spin
// slowly about the halo's own axis at different rates (the "turntable" of a round object), the whole halo bobs and
// sways gently. Six chord line-lights follow the main ring, so it really lights the wires and a soft pool on the
// unseen floor (no plinth; the glass and wires cast a faint soft shadow).
// Engine materials and scene lights only (no custom WGSL).
//
// Usage:
//   const halo = createHalo(engine, scene, { color: '#FFC47E' });
//   scene.update = (t, dt) => halo.update(t, dt);   // set automatically if scene.update was empty
//   halo.setColor('#8FD8FF'); halo.setGlow(0.6); halo.dispose();

import * as E from '../engine.js';

// ── look constants ──
export const HALO_LOOK = {
  color: '#FFC47E',         // default glow colour (sRGB)
  coreStrength: 9,          // main ring core emissive (× glow)
  segStrength: 3.6,         // rotating segments emissive (× glow)
  hairStrength: 2.4,        // outer hairline emissive (× glow)
  wire: '#D8C6A0',          // pale gold wire rings
  lightIntensity: 2.0,      // per chord light (× glow), six lights; sized so the floor pool reads (JS port of localLights)
  lightRadius: 2.5,         // reach: the floor under the halo is ~1 unit away
  haze: 0.3,                // soft air glow per chord light (× glow); 0 = off
  spin: 0.22,               // main ring spin (rad/s)
  segSpin: -0.34,           // segment ring spin (rad/s), counter-rotating
  hairSpin: 0.12,           // hairline spin (rad/s)
  bob: 0.035,               // float bob amplitude (world units)
  bobSpeed: 0.9,            // rad/s
  sway: 0.03,               // tilt sway amplitude (rad)
};

// ── dimensions (halo space: centre at the origin, ring in the XZ plane, axis = +Y) ──
export const HALO_DIMS = {
  R: 0.62,                  // main ring radius
  core: 0.02, sleeve: 0.04, // core tube radius, glass sleeve radius
  wireA: 0.548, wireB: 0.468, wireR: 0.006,
  seg: 0.508, segR: 0.0085, segCount: 12, segFill: 0.6,
  hair: 0.712, hairR: 0.0035, hairArcs: 3, hairFill: 0.78,
  height: 0.92,             // centre height above the floor
  tilt: 0.44,               // tilt of the axis toward the viewer (rad)
};
const D = HALO_DIMS;
const TAU = Math.PI * 2;

// ── geometry ──
function circle(R, n = 128) {
  const p = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU; p.push([Math.cos(a) * R, 0, Math.sin(a) * R]); }
  return p;
}
function ring(R, r, radialSegments = 18) {
  return E.loft(circle(R), { radius: r, closed: true, caps: false, radialSegments, segments: 384 });
}
// open arcs with softly tapered ends
function arcs(R, r, count, fill, offset = 0, radialSegments = 12) {
  const span = (TAU / count) * fill, out = [];
  for (let k = 0; k < count; k++) {
    const c = offset + (k / count) * TAU, pts = [], n = 10;
    for (let i = 0; i <= n; i++) { const a = c - span / 2 + (i / n) * span; pts.push([Math.cos(a) * R, 0, Math.sin(a) * R]); }
    out.push(E.loft(pts, {
      radius: (u) => r * (0.4 + 0.6 * Math.sqrt(Math.max(0, Math.sin(Math.PI * u)))),
      closed: false, caps: true, radialSegments, segments: Math.max(24, Math.round(96 * fill / count * 4)),
    }));
  }
  return E.mergeMeshes(out);
}

let _meshes = null;
const meshes = () => (_meshes ||= {
  core: ring(D.R, D.core, 16),
  sleeve: ring(D.R, D.sleeve, 28),
  wires: E.mergeMeshes([ring(D.wireA, D.wireR, 10), ring(D.wireB, D.wireR * 0.85, 10)]),
  segs: arcs(D.seg, D.segR, D.segCount, D.segFill),
  hair: arcs(D.hair, D.hairR, D.hairArcs, D.hairFill, 0.4, 8),
  floor: E.plane({ width: 240, depth: 240 }),
});

const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * Add the 광륜 prop (floating halo, optionally floor + environment; no plinth) to a scene.
 * opts: color ('#hex' glow colour), position [x,y,z] of the floor point under the halo, glow = 1 (emissive + light
 *       multiplier), facing (rad, yaw the tilt faces; default 0.55 = the test camera's yaw), tilt (rad, default HALO_DIMS.tilt),
 *       floor = true, environment = true, phase = 0, look = {} (overrides HALO_LOOK).
 * Returns { update(t, dt), setColor(hex), setGlow(k), dispose(), items, lights, dims: HALO_DIMS, ready: Promise<true> }.
 */
export function createHalo(engine, scene, opts = {}) {
  const look = { ...HALO_LOOK, ...(opts.look || {}) };
  const base = opts.position || [0, 0, 0];
  const M = meshes();
  let color = opts.color || look.color;
  let glow = opts.glow ?? 1;
  const facing = opts.facing ?? 0.55;
  const tilt = opts.tilt ?? D.tilt;
  const phase = opts.phase ?? 0;

  if (opts.environment !== false) {
    // dark, cool room so the glow carries the picture; low key light keeps a soft shadow
    scene.setEnvironment({
      skyTop: '#050A12', skyHorizon: '#131D2A', ground: '#060A10',
      sunDir: [0.5, 0.85, 0.3], sunColor: '#D4DEEC', sunIntensity: 0.5,
      ambient: 0.35, softbox: 0.4, fog: 0.05, fogColor: '#0D1520',
    });
  }

  const items = [];
  if (opts.floor !== false) {
    // floor a little above near-black so the light pool reads
    items.push(scene.add(M.floor, { color: '#2A3038', roughness: 0.7, castShadow: false }, { position: [...base] }));
  }
  const noShadow = { castShadow: false, receiveShadow: false };
  const core = scene.add(M.core, { color: '#FFFFFF', roughness: 0.4, emissive: color, emissiveStrength: look.coreStrength * glow, ...noShadow });
  const sleeve = scene.add(M.sleeve, sleeveMaterial(color));
  const wires = scene.add(M.wires, { color: look.wire, metal: 1, roughness: 0.22 });
  const segs = scene.add(M.segs, { color: '#FFFFFF', roughness: 0.4, emissive: color, emissiveStrength: look.segStrength * glow, ...noShadow });
  const hair = scene.add(M.hair, { color: '#FFFFFF', roughness: 0.4, emissive: color, emissiveStrength: look.hairStrength * glow, ...noShadow });
  items.push(core, sleeve, wires, segs, hair);

  function sleeveMaterial(hex) {
    return { color: '#FFFFFF', transmission: 1, ior: 1.5, roughness: 0.06, thickness: 0.08, refraction: 0.15,   // low: keeps the thin core's image inside the sleeve
      attenuationColor: lerp3(E.color(hex), [1, 1, 1], 0.7), attenuationDistance: 0.3, scatter: 0.15,
      dispersion: 0, specular: 1, castShadow: true, receiveShadow: false };
  }

  // six chord lights along the main ring (world space, refreshed every frame)
  const lights = [];
  for (let i = 0; i < 6; i++) {
    lights.push(scene.addLight({ type: 'line', position: [0, 1, 0], end: [0, 1, 0.01], color,
      intensity: look.lightIntensity * glow, radius: look.lightRadius, size: 0.03,
      haze: look.haze * glow, hazeRadius: 0.55, visible: glow > 0 }));
  }

  const { mat4 } = E;
  const spinOf = (it) => (it === segs ? look.segSpin : it === hair ? look.hairSpin : it === wires ? look.spin * 0.6 : look.spin);
  const parts = [core, sleeve, wires, segs, hair];
  const update = (t) => {   // idempotent in t
    const y = base[1] + D.height + look.bob * Math.sin(phase + t * look.bobSpeed);
    const sx = look.sway * Math.sin(phase * 0.7 + t * 0.61), sz = look.sway * 0.8 * Math.sin(phase * 1.3 + t * 0.47 + 1.1);
    let G = mat4.translation([base[0], y, base[2]]);
    G = mat4.multiply(G, mat4.rotY(facing));
    G = mat4.multiply(G, mat4.rotZ(sz));
    G = mat4.multiply(G, mat4.rotX(tilt + sx));
    for (const it of parts) it.matrix = mat4.multiply(G, mat4.rotY(phase + t * spinOf(it)));
    const pt = (a) => mat4.transformPoint(G, [Math.cos(a) * D.R, 0, Math.sin(a) * D.R]);
    for (let i = 0; i < 6; i++) {
      const l = lights[i];
      l.position = pt((i / 6) * TAU);
      l.end = pt(((i + 1) / 6) * TAU);
    }
  };
  update(0);
  let ownUpdate = false;
  if (!scene.update) { scene.update = update; ownUpdate = true; }

  function setColor(hex) {
    color = hex;
    core.set({ material: { emissive: hex } });
    segs.set({ material: { emissive: hex } });
    hair.set({ material: { emissive: hex } });
    sleeve.set({ material: sleeveMaterial(hex) });
    for (const l of lights) l.set({ color: hex });
  }
  function setGlow(k) {
    glow = Math.max(0, k);
    core.set({ material: { emissiveStrength: look.coreStrength * glow } });
    segs.set({ material: { emissiveStrength: look.segStrength * glow } });
    hair.set({ material: { emissiveStrength: look.hairStrength * glow } });
    for (const l of lights) l.set({ intensity: look.lightIntensity * glow, haze: look.haze * glow, visible: glow > 0 });
  }
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) scene.removeLight(l);
    if (ownUpdate && scene.update === update) scene.update = null;
    scene.changed();
  }
  return { update, setColor, setGlow, dispose, items: { core, sleeve, wires, segs, hair }, lights, dims: HALO_DIMS, ready: Promise.resolve(true) };
}
