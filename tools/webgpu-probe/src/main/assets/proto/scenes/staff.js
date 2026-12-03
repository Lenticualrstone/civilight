// 지팡이 — character prop preset for the Civilight 3D prototype.
// A scholar's staff standing on its tip: carved walnut shaft (fluted, slightly twisted, a little crooked,
// two knots, incised rings under the head, long-grain vertex colour), aged-brass ferrule and collar,
// an overlapping leather wrap grip between two brass rings, and a head of three carved wooden tendrils
// curling around a faceted gem seated in a brass bezel. The gem has a small emissive core (refracted
// through the stone) and a matching point light that warms the tendrils from inside.
// No plinth: the staff stands on a soft contact shadow on an unseen floor. Slow turntable.
// Engine materials only (no custom WGSL).
//
// Usage:
//   const staff = createStaff(engine, scene, { gemColor: '#4F8FE8' });
//   scene.update = (t, dt) => staff.update(t, dt);   // set automatically if scene.update was empty
//   staff.setGemColor('#D0445A'); staff.setGlow(0.5); staff.dispose();

import * as E from '../engine.js';

// ── look constants ──
export const STAFF_LOOK = {
  woodLight: '#7A5233',     // walnut, open grain (sRGB)
  woodMid: '#553521',
  woodDark: '#2E1B10',      // late-wood lines, knots
  leather: '#3B2418',
  leatherGroove: '#1A0E08',
  brass: '#B08D57',         // aged brass
  gemColor: '#4F8FE8',      // default gem colour
  coreStrength: 5,          // gem core emissive (× glow)
  lightIntensity: 0.9,      // gem point light (× glow)
  lightRadius: 1.5,
  haze: 0.3,                // soft halo around the gem (× glow); 0 = off
  spin: 0.3,                // turntable speed (rad/s)
};

// ── dimensions (staff space: tip of the ferrule at the origin, axis = +Y) ──
export const STAFF_DIMS = {
  height: 2.26,             // ferrule tip to tendril tips
  shaft0: 0.10, shaft1: 1.84,
  grip0: 1.08, grip1: 1.42,
  gemY: 2.0, gemR: 0.07, gemStretch: 1.25,
};
const D = STAFF_DIMS;
const TAU = Math.PI * 2;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// shaft centre line: a gentle natural crook, zero at both ends so ferrule and collar stay on the axis
const centre = (y) => {
  const u = Math.min(1, Math.max(0, (y - D.shaft0) / (D.shaft1 - D.shaft0)));
  return [0.013 * Math.sin(Math.PI * u), 0.007 * Math.sin(TAU * u)];
};
// base radius: thin at the foot, fuller under the head
const baseR = (y) => 0.025 + 0.011 * smooth(D.shaft0, 1.2, y) + 0.004 * smooth(1.45, 1.84, y);
const TWIST = 1.15;        // rad per unit height (slight twist of flutes and grain)
const FLUTES = 6;
const KNOTS = [{ y: 0.64, a: 1.0 }, { y: 1.57, a: 3.9 }, { y: 0.34, a: 4.6, s: 0.6 }];
const RINGS = [1.62, 1.655, 1.69, 1.745];   // incised rings under the head

function angDist(a, b) { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }

// generic ring-sweep builder around the shaft centre line (no seam: column index wraps)
function sweep(rows, cols, y0, y1, radiusAt, colourAt) {
  const nv = (rows + 1) * cols;
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
  let v = 0;
  for (let i = 0; i <= rows; i++) {
    const y = y0 + (y1 - y0) * (i / rows), [cx, cz] = centre(y);
    for (let j = 0; j < cols; j++, v++) {
      const th = (j / cols) * TAU, r = radiusAt(y, th);
      P[v * 3] = cx + r * Math.cos(th); P[v * 3 + 1] = y; P[v * 3 + 2] = cz + r * Math.sin(th);
      U[v * 2] = j / cols; U[v * 2 + 1] = i / rows;
      const c = colourAt(y, th, r);
      C[v * 3] = c[0]; C[v * 3 + 1] = c[1]; C[v * 3 + 2] = c[2];
    }
  }
  // (a: row i col j, b: row i+1 col j, c: row i+1 col j+1, d: row i col j+1) → outward CCW for this layout
  const I = new Uint32Array(rows * cols * 6);
  let k = 0;
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const j1 = (j + 1) % cols, a = i * cols + j, b = (i + 1) * cols + j, c = (i + 1) * cols + j1, d = i * cols + j1;
    I[k++] = a; I[k++] = b; I[k++] = c; I[k++] = a; I[k++] = c; I[k++] = d;
  }
  const m = { positions: P, normals: N, uvs: U, colors: C, indices: I };
  E.computeNormals(m);
  m.bounds = E.computeBounds(P);
  return m;
}

function woodColour(look, nz) {
  const L = E.color(look.woodLight), M = E.color(look.woodMid), Dk = E.color(look.woodDark);
  // p: point in "grain space" (twisted back), returns linear rgb
  return (px, py, pz, knot = 0) => {
    const w = nz.fbm3(px * 9, py * 0.9, pz * 9, { octaves: 4 });          // long streaks along the length
    const fine = nz.value3(px * 60, py * 3.5, pz * 60);                  // fine pores
    const lines = Math.pow(Math.abs(Math.sin((w * 5.5 + px * 22 + pz * 17) * Math.PI)), 10);  // late-wood lines
    let c = mix3(M, L, Math.min(1, Math.max(0, 0.5 + 0.75 * w)));
    c = mix3(c, Dk, 0.42 * lines + 0.08 * (0.5 + 0.5 * fine));
    if (knot > 0) c = mix3(c, Dk, Math.min(0.85, knot));
    return c;
  };
}

function shaftMesh(look, nz) {
  const wood = woodColour(look, nz);
  const knotField = (y, th) => {
    let k = 0, ring = 0;
    for (const kn of KNOTS) {
      const s = kn.s ?? 1, dy = (y - kn.y) / (0.03 * s), da = angDist(th - TWIST * y, kn.a) / (0.42 * s);
      const q = dy * dy + da * da; k += Math.exp(-q) * s;
      ring += Math.exp(-q * 0.35) * Math.pow(Math.abs(Math.sin(Math.sqrt(q) * 4.2)), 6) * s;
    }
    return [k, ring];
  };
  const radius = (y, th) => {
    const b = baseR(y), tw = th - TWIST * y;
    let r = b * (1 + 0.032 * Math.cos(FLUTES * tw) + 0.006 * nz.value3(Math.cos(tw) * 3, y * 6, Math.sin(tw) * 3));
    const [k] = knotField(y, th); r += 0.0065 * k;
    for (const ry of RINGS) r -= 0.0028 * Math.exp(-(((y - ry) / 0.0035) ** 2));
    return r;
  };
  const colour = (y, th, r) => {
    const tw = th - TWIST * y, [k, ring] = knotField(y, th);
    let c = wood(Math.cos(tw) * r, y, Math.sin(tw) * r, 0.55 * k + 0.35 * ring);
    // flute valleys and incised rings hold darker oil
    const valley = 0.5 - 0.5 * Math.cos(FLUTES * tw);
    let groove = 0; for (const ry of RINGS) groove += Math.exp(-(((y - ry) / 0.004) ** 2));
    return mix3(c, E.color(look.woodDark), 0.18 * (1 - valley) + 0.55 * Math.min(1, groove));
  };
  return sweep(440, 72, D.shaft0, D.shaft1, radius, colour);
}

// overlapping leather wrap: a helical strap whose edge steps over the turn below (sawtooth profile)
const WRAP_PITCH = 0.028;
function leatherMesh(look) {
  const Lc = E.color(look.leather), Gc = E.color(look.leatherGroove);
  const strap = (y, th) => {
    const s = ((th / TAU + (y - D.grip0) / WRAP_PITCH) % 1 + 1) % 1;
    return s;
  };
  const prof = (s) => (s < 0.9 ? 0.25 + 0.75 * Math.sin((s / 0.9) * Math.PI * 0.5) : 1 - (s - 0.9) / 0.1);
  const radius = (y, th) => baseR(y) * 1.035 + 0.0035 + 0.0032 * prof(strap(y, th));
  const colour = (y, th) => {
    const s = strap(y, th), p = prof(s);
    const n = E.noise.value3(Math.cos(th) * 18, y * 140, Math.sin(th) * 18);
    let c = mix3(Gc, Lc, Math.min(1, 0.25 + 0.85 * p));
    return mix3(c, Gc, 0.12 * (0.5 + 0.5 * n));
  };
  return sweep(220, 128, D.grip0, D.grip1, radius, colour);
}

// brass parts
function ferruleMesh() {
  const p = [[0, 0], [0.009, 0.001], [0.016, 0.006], [0.02, 0.014], [0.022, 0.026], [0.0235, 0.06], [0.026, 0.095],
    [0.026, 0.095], [0.0305, 0.098], [0.0315, 0.104], [0.0315, 0.112], [0.0315, 0.112], [0.0295, 0.116],
    [0.0295, 0.124], [0.0295, 0.124], [0.0285, 0.128], [0.0265, 0.13], [0.0265, 0.13], [0.022, 0.13]];
  return E.lathe(p, { segments: 72 });
}
function bead(y, rIn, rOut, h, segments = 72) {   // closed ring with a rounded outer face
  const p = [[rIn, y - h / 2], [rIn, y - h / 2]];
  for (let k = 0; k <= 8; k++) { const a = -Math.PI / 2 + (k / 8) * Math.PI; p.push([rOut - h / 2 + (h / 2) * Math.cos(a), y + (h / 2) * Math.sin(a)]); }
  p.push([rIn, y + h / 2], [rIn, y + h / 2]);
  return E.lathe(p, { segments });
}
function gripRing(y) {
  const [cx, cz] = centre(y), r = baseR(y) * 1.035;
  return E.transformMesh(bead(y, r - 0.004, r + 0.0115, 0.012), E.mat4.translation([cx, 0, cz]));
}
function collarMesh() {
  const y0 = 1.795, r = baseR(1.84) * 1.04;
  const p = [[r - 0.004, y0], [r - 0.004, y0], [r + 0.003, y0], [r + 0.006, y0 + 0.004], [r + 0.006, y0 + 0.012], [r + 0.006, y0 + 0.012],
    [r + 0.003, y0 + 0.016], [r + 0.003, y0 + 0.04], [r + 0.003, y0 + 0.04], [r + 0.008, y0 + 0.045], [r + 0.009, y0 + 0.054],
    [r + 0.007, y0 + 0.062], [r + 0.002, y0 + 0.068], [r - 0.012, y0 + 0.072], [0, y0 + 0.073]];
  return E.lathe(p, { segments: 72 });
}
function bezelMesh() {
  const p = [[0, 1.862], [0.018, 1.864], [0.03, 1.885], [0.044, 1.91], [0.056, 1.932], [0.061, 1.944], [0.061, 1.944],
    [0.0605, 1.951], [0.0565, 1.955], [0.0525, 1.952], [0.0525, 1.952], [0.049, 1.94]];
  const cup = E.lathe(p, { segments: 72 });
  // four small claws lapping over the stone
  const claws = [];
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + Math.PI / 4, ca = Math.cos(a), sa = Math.sin(a);
    const pts = [[0.058, 1.94], [0.066, 1.958], [0.071, 1.975], [0.07, 1.99]].map(([r, y]) => [r * ca, y, r * sa]);
    claws.push(E.loft(pts, { radius: (u) => 0.0068 * (1 - 0.45 * u), radialSegments: 12, segments: 16 }));
  }
  return E.mergeMeshes([cup, ...claws]);
}

// head: three carved tendrils rising from the collar, cradling the gem and curling out at the tips
function tendrilMeshes(look, nz) {
  const wood = woodColour(look, nz);
  const ctrl = [[1.8, 0.018], [1.88, 0.058], [1.945, 0.104], [2.01, 0.118], [2.075, 0.1], [2.13, 0.064], [2.175, 0.05], [2.215, 0.07], [2.24, 0.098], [2.245, 0.12]];
  const out = [];
  for (let k = 0; k < 3; k++) {
    const a0 = (k / 3) * TAU + 0.35;
    const pts = ctrl.map(([y, rho], i) => {
      const t = i / (ctrl.length - 1), a = a0 + 1.05 * t + 0.12 * Math.sin(k * 2.1);
      return [rho * Math.cos(a), y + 0.012 * Math.sin(k * 1.7) * t, rho * Math.sin(a)];
    });
    const rad = (u) => (0.021 - 0.014 * Math.pow(u, 1.25)) * (1 + 0.05 * Math.sin(u * 23 + k));
    const m = E.loft(pts, { radius: rad, radialSegments: 22, segments: 120 });
    E.paintMesh(m, (p) => {
      const tw = Math.atan2(p[2], p[0]) - TWIST * p[1];
      const r = Math.hypot(p[0], p[2]);
      return wood(Math.cos(tw) * r * 1.6 + k * 0.37, p[1] * 1.6, Math.sin(tw) * r * 1.6);
    });
    out.push(m);
  }
  return E.mergeMeshes(out);
}

function gemMesh() {
  const g = E.icosphere({ radius: D.gemR, detail: 1, flat: true });
  return E.transformMesh(g, E.mat4.multiply(E.mat4.translation([0, D.gemY, 0]), E.mat4.scaling([1, D.gemStretch, 1])));
}
function coreMesh() {
  return E.transformMesh(E.icosphere({ radius: 0.022, detail: 2 }), E.mat4.translation([0, D.gemY, 0]));
}

let _meshes = null;
const meshes = (look) => (_meshes ||= (() => {
  const nz = E.makeNoise(4242);
  return {
    shaft: shaftMesh(look, nz),
    leather: leatherMesh(look),
    brass: E.mergeMeshes([ferruleMesh(), gripRing(D.grip0 - 0.003), gripRing(D.grip1 + 0.003), collarMesh(), bezelMesh()]),
    head: tendrilMeshes(look, nz),
    gem: gemMesh(),
    core: coreMesh(),
    floor: E.plane({ width: 240, depth: 240 }),
  };
})());

/**
 * Add the 지팡이 prop (staff, optionally floor + environment; no plinth) to a scene.
 * opts: gemColor ('#hex'), position [x,y,z] of the ferrule tip (floor level), glow = 1 (gem core + light + halo multiplier),
 *       floor = true, environment = true, phase = -0.6 (start angle), look = {} (overrides STAFF_LOOK; wood/leather colours
 *       apply on first build only, meshes are cached).
 * Returns { update(t, dt), setGemColor(hex), setGlow(k), dispose(), items, light, dims: STAFF_DIMS, ready: Promise<true> }.
 */
export function createStaff(engine, scene, opts = {}) {
  const look = { ...STAFF_LOOK, ...(opts.look || {}) };
  const base = opts.position || [0, 0, 0];
  const M = meshes(look);
  let gemColor = opts.gemColor || look.gemColor;
  let glow = opts.glow ?? 1;

  if (opts.environment !== false) {
    scene.setEnvironment({ skyTop: '#06182C', skyHorizon: '#2C4762', ground: '#08131F', softbox: 1.35, fog: 0.04, fogColor: '#13283F' });
  }
  const items = [];
  const at = { position: [base[0], base[1] + 0.001, base[2]] };
  if (opts.floor !== false) items.push(scene.add(M.floor, { color: '#0C1A2A', roughness: 0.92, castShadow: false }, { position: [...base] }));
  const shaft = scene.add(M.shaft, { color: '#FFFFFF', roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.28, specular: 0.7 }, { ...at });
  const head = scene.add(M.head, { color: '#FFFFFF', roughness: 0.48, clearcoat: 0.35, clearcoatRoughness: 0.26, specular: 0.7 }, { ...at });
  const leather = scene.add(M.leather, { color: '#FFFFFF', roughness: 0.62, specular: 0.55, clearcoat: 0.08, clearcoatRoughness: 0.4 }, { ...at });
  const brass = scene.add(M.brass, { color: look.brass, metal: 1, roughness: 0.3 }, { ...at });
  const core = scene.add(M.core, { color: '#FFFFFF', emissive: gemColor, emissiveStrength: look.coreStrength * glow, castShadow: false, receiveShadow: false }, { ...at });
  const gem = scene.add(M.gem, gemMaterial(gemColor), { ...at });
  items.push(shaft, head, leather, brass, core, gem);

  const light = scene.addLight({
    type: 'point', position: [base[0], base[1] + D.gemY, base[2]], color: gemColor,
    intensity: look.lightIntensity * glow, radius: look.lightRadius, size: 0.05,
    haze: look.haze * glow, hazeRadius: 0.32,
  });

  function gemMaterial(hex) {
    return { color: hex, transmission: 1, ior: 1.62, roughness: 0.04, thickness: 0.16, refraction: 1,
      attenuationColor: hex, attenuationDistance: 0.12, scatter: 0.35, dispersion: 0.025, specular: 1 };
  }

  const parts = [shaft, head, leather, brass, core, gem];
  const phase = opts.phase ?? -0.6;
  const update = (t) => {   // idempotent in t
    const a = phase + t * look.spin;
    for (const it of parts) it.rotation = [0, a, 0];
  };
  update(0);
  let ownUpdate = false;
  if (!scene.update) { scene.update = update; ownUpdate = true; }

  function setGemColor(hex) {
    gemColor = hex;
    gem.set({ material: gemMaterial(hex) });
    core.set({ material: { emissive: hex } });
    light.set({ color: hex });
  }
  function setGlow(k) {
    glow = Math.max(0, k);
    core.set({ material: { emissiveStrength: look.coreStrength * glow } });
    light.set({ intensity: look.lightIntensity * glow, haze: look.haze * glow, visible: glow > 0 });
  }
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    scene.removeLight(light);
    if (ownUpdate && scene.update === update) scene.update = null;
    scene.changed();
  }
  return { update, setGemColor, setGlow, dispose, items: { shaft, head, leather, brass, gem, core }, light, dims: STAFF_DIMS, ready: Promise.resolve(true) };
}
