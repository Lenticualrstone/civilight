// Civilight worldgen — procedural prop meshes. Pure geometry (node-testable).
// build(id, variantSeed, ctx) → [{ mesh, mat, glow? }]  (parts share one transform)
// Colours are baked into vertex colours so many props merge into one draw with a white material.

import * as E from '../engine.js';
import { rng } from './seed.js';
import { tagSurf, SURF_MAT } from './surface.js';

const M = E.mat4;
const col = (h) => E.color(h).slice();   // linear (vertex colours are taken as linear)
const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const tint = (hexc, r, k = 0.12) => { const c = col(hexc); const f = 1 + (r() - 0.5) * 2 * k; return c.map((v) => Math.min(1, v * f)); };
const xf = (mesh, pos = [0, 0, 0], rot = [0, 0, 0], s = 1) => E.transformMesh(mesh, M.trs(pos, rot, typeof s === 'number' ? [s, s, s] : s));
const paint = (mesh, c) => E.paintMesh(mesh, c);
const merge = (arr) => E.mergeMeshes(arr.filter(Boolean));
const MAT = {
  base: { color: '#FFFFFF', roughness: 0.8 },
  rough: { color: '#FFFFFF', roughness: 0.92 },
  leaf: { color: '#FFFFFF', roughness: 0.65, doubleSided: true },
  wet: { color: '#FFFFFF', roughness: 0.35, clearcoat: 0.3 },
  metal: { color: '#FFFFFF', roughness: 0.35, metal: 0.8 },
  ice: { color: '#DDF2FF', roughness: 0.08, transmission: 0.85, ior: 1.31, thickness: 1.2, attenuationColor: [0.55, 0.82, 0.95], attenuationDistance: 1.2, scatter: 0.4, castShadow: true },
  glass: (c) => ({ color: c, roughness: 0.04, transmission: 0.92, ior: 1.5, thickness: 0.6, attenuationColor: col(c).map(E.srgbToLinear), attenuationDistance: 0.6, dispersion: 0.02, scatter: 0.3 }),
  glow: (c, k = 10) => ({ color: '#FFFFFF', emissive: c, emissiveStrength: k, castShadow: false, receiveShadow: false, roughness: 0.6 }),
};
export { MAT };

// ───────────── primitives ─────────────
function rockMesh(r, { rough = 0.28, detail = 4, squash = 0.75, color = '#77716A', mossy = false, ice = false, metal = false, flat = false } = {}) {
  const n = E.makeNoise((r() * 1e9) | 0);
  const m = E.icosphere({ radius: 0.42, detail, flat, displace: (v) => rough * n.simplex3(v[0] * 1.6, v[1] * 1.6, v[2] * 1.6) + 0.1 * n.simplex3(v[0] * 4, v[1] * 4, v[2] * 4) + 0.035 * n.simplex3(v[0] * 9, v[1] * 9, v[2] * 9) });
  const base = ice ? col('#CFE8F4') : metal ? col('#2A2B2E') : tint(color, r, 0.18);
  const moss = col('#4E6B34'), lichen = col('#B8B090');
  paint(m, (p, nn) => {
    const g = 0.78 + 0.22 * (p[1] / 0.42 + 1) / 2 + 0.08 * n.simplex3(p[0] * 14, p[1] * 14, p[2] * 14);
    let c = base.map((v) => v * g);
    if (mossy && nn[1] > 0.4) c = mixc(c, moss, Math.min(1, (nn[1] - 0.4) * 2.5));
    else if (!ice && !metal && nn[1] > 0.55) c = mixc(c, lichen, Math.max(0, n.simplex3(p[0] * 6, p[1] * 6, p[2] * 6)) * 0.35);
    return c;
  });
  return xf(m, [0, 0, 0], [0, 0, 0], [1.1, squash, 1]);
}
function blade(h, w, bend, c0, c1) {   // one tapered grass / reed blade (2 quads)
  const P = [], N = [], U = [], C = [], I = [];
  const seg = 3;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, ww = w * (1 - t * 0.9), x = bend * t * t, y = h * t;
    const c = mixc(c0, c1, t);
    P.push(-ww / 2 + x, y, 0, ww / 2 + x, y, 0); N.push(0, 0, 1, 0, 0, 1); U.push(0, t, 1, t); C.push(...c, ...c);
  }
  for (let i = 0; i < seg; i++) { const a = i * 2; I.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  return { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U), colors: new Float32Array(C), indices: new Uint32Array(I), bounds: E.computeBounds(new Float32Array(P)) };
}
function leafStrip(len, w, droop, c, segs = 6) {   // palm frond / big leaf: curved strip
  const P = [], N = [], U = [], C = [], I = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, ww = w * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.05)), x = len * t, y = -droop * t * t;
    P.push(x, y, -ww, x, y, ww); N.push(0, 1, 0, 0, 1, 0); U.push(t, 0, t, 1); C.push(...c, ...c);
  }
  for (let i = 0; i < segs; i++) { const a = i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const m = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U), colors: new Float32Array(C), indices: new Uint32Array(I) };
  E.computeNormals(m); m.bounds = E.computeBounds(m.positions); return m;
}
const cone = (r0, h, seg0 = 10, c, seg = Math.max(18, seg0 * 2)) => E.lathe([[r0, 0], [r0 * 0.02, h]], { segments: seg, color: c });
const cyl = (r0, r1, h, seg0 = 10, c, seg = Math.max(18, seg0 * 2)) => E.lathe([[r0, 0], [r1, h]], { segments: seg, color: c });
const blob = (r, s, c, rough = 0.15, det = 2) => { const n = E.makeNoise((r() * 1e9) | 0); const m = E.icosphere({ radius: 1, detail: det, displace: (v) => rough * n.simplex3(v[0] * 2, v[1] * 2, v[2] * 2) }); paint(m, c); return xf(m, [0, 0, 0], [0, 0, 0], s); };
const hexPrism = (rad, h, c, tipH = 0) => {
  const shape = []; for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; shape.push([Math.cos(a) * rad, Math.sin(a) * rad]); }
  let m = E.extrude(shape, { depth: h, bevel: Math.min(rad * 0.12, 0.03), bevelSegments: 1, color: c });
  m = xf(m, [0, h / 2, 0], [-Math.PI / 2, 0, 0]);
  if (tipH) m = merge([m, xf(E.lathe([[rad * 0.98, 0], [0.001, tipH]], { segments: 18, color: c }), [0, h, 0], [0, Math.PI / 6, 0])]);
  return m;
};
const tubeOf = (pts, rad, c, seg0 = 8) => E.loft(pts, { radius: rad, radialSegments: Math.max(12, seg0 * 2), segments: Math.max(24, pts.length * 10), color: c });

// ───────────── builders ─────────────
const B = {};
B.rock = (r, o) => { const fam = Math.floor(r() * 4), m = fam === 0 ? rockMesh(r, { squash: 0.75 + r() * 0.35, color: o.pal?.rock || '#77716A', mossy: o.spec?.mossy }) : fam === 1 ? xf(rockMesh(r, { squash: 0.35 + r() * 0.15, rough: 0.18, color: o.pal?.rock || '#77716A', mossy: o.spec?.mossy }), [0, 0, 0], [0, 0, 0], [1.6, 1, 1.2]) : fam === 2 ? xf(rockMesh(r, { squash: 1, rough: 0.42, color: o.pal?.rock || '#77716A' }), [0, 0, 0], [0.3, 0, 0.2], [0.8, 1.5, 0.9]) : merge([0, 1, 2].map((i) => xf(rockMesh(r, { color: o.pal?.rock || '#77716A', mossy: o.spec?.mossy }), [(r() - 0.5) * 0.5, 0, (r() - 0.5) * 0.5], [r(), r() * 6, r()], 0.45 + r() * 0.4))); return [{ mesh: m, mat: MAT.base }]; };
B.rockOld = (r, o) => [{ mesh: rockMesh(r, { squash: 0.7 + r() * 0.45, color: o.pal?.rock || '#77716A', mossy: o.spec?.mossy, ice: o.spec?.ice, metal: o.spec?.metal }), mat: o.spec?.metal ? { ...MAT.metal, roughness: 0.3 } : MAT.base }];
B.pebbles = (r, o) => [{ mesh: merge(Array.from({ length: 10 }, () => xf(rockMesh(r, { detail: 2, color: o.pal?.rock }), [r() * 1.2 - 0.6, 0.02, r() * 1.2 - 0.6], [r() * 3, r() * 3, 0], 0.12 + r() * 0.15))), mat: MAT.base }];
B.grassTuft = (r, o) => {
  const g = o.dry ? col('#B8A46A') : col(o.pal?.grass || '#6E8F45');
  const tip = mixc(g, [0.95, 0.9, 0.7], 0.35);
  const n = 5 + Math.floor(r() * 5);
  return [{ mesh: merge(Array.from({ length: n }, () => xf(blade(0.25 + r() * 0.3, 0.035, (r() - 0.5) * 0.12, g.map((v) => v * 0.6), tip), [r() * 0.2 - 0.1, 0, r() * 0.2 - 0.1], [(r() - 0.5) * 0.3, r() * 6.28, 0]))), mat: MAT.leaf }];
};
B.crystalTuft = (r, o) => [{ mesh: merge(Array.from({ length: 5 }, () => xf(hexPrism(0.02, 0.18 + r() * 0.15, col('#BFE8FF'), 0.05), [r() * 0.2 - 0.1, 0, r() * 0.2 - 0.1], [(r() - 0.5) * 0.5, r() * 6, (r() - 0.5) * 0.5]))), mat: MAT.glass('#BDEBFF') }];
B.reeds = (r, o) => {
  const g = o.spec?.sea ? col('#3E7A4A') : col('#7C8A4A'), tip = o.spec?.sea ? col('#6FA86A') : col('#C2B070');
  const parts = Array.from({ length: 9 }, () => xf(blade(0.6 + r() * 0.6, 0.03, (r() - 0.5) * 0.2, g, tip), [r() * 0.3 - 0.15, 0, r() * 0.3 - 0.15], [0, r() * 6.28, 0]));
  if (!o.spec?.sea && r() < 0.6) parts.push(xf(cyl(0.025, 0.025, 0.12, 6, col('#6A4630')), [0.05, 0.9, 0]));
  return [{ mesh: merge(parts), mat: MAT.leaf }];
};
B.fern = (r, o) => { const c = col(o.pal?.foliage || '#4C7434'); return [{ mesh: merge(Array.from({ length: 7 }, (_, i) => xf(leafStrip(0.45 + r() * 0.2, 0.07, 0.18, c.map((v) => v * (0.8 + r() * 0.3))), [0, 0.03, 0], [0, (i / 7) * 6.28 + r(), 0.5]))), mat: MAT.leaf }]; };
B.bigLeaf = (r, o) => { const c = col('#2F6B2A'); return [{ mesh: merge(Array.from({ length: 5 }, (_, i) => xf(leafStrip(0.8 + r() * 0.5, 0.22, 0.45, c.map((v) => v * (0.8 + r() * 0.4)), 8), [0, 0.1 + r() * 0.3, 0], [0, (i / 5) * 6.28 + r(), 0.7]))), mat: MAT.leaf }]; };
B.flowerPatch = (r, o) => {
  const fc = col(o.pal?.flowers || '#F2D24A'), g = col(o.pal?.grass || '#6E8F45');
  const parts = [];
  for (let i = 0; i < 7; i++) { const x = r() * 0.4 - 0.2, z = r() * 0.4 - 0.2, h = 0.12 + r() * 0.15; parts.push(xf(cyl(0.006, 0.006, h, 4, g), [x, 0, z]), xf(E.icosphere({ radius: 0.025, detail: 1, color: r() < 0.3 ? col('#FFFFFF') : fc }), [x, h, z])); }
  return [{ mesh: merge(parts), mat: MAT.leaf }];
};
B.bush = (r, o) => { const c = o.spec?.dry ? col('#8A7E52') : col(o.pal?.foliage || '#4C7434'); return [{ mesh: merge(Array.from({ length: 4 }, () => xf(blob(r, 1, c.map((v) => v * (0.8 + r() * 0.35)), 0.25, 1), [r() * 0.4 - 0.2, 0.18 + r() * 0.12, r() * 0.4 - 0.2], [0, 0, 0], 0.18 + r() * 0.12))), mat: MAT.base }]; };
B.cactus = (r) => { const c = col('#5E7A3A'); const parts = [cyl(0.08, 0.07, 0.9, 10, c)]; for (let k = 0; k < 2; k++) { const s = k ? 1 : -1, y = 0.3 + r() * 0.3; parts.push(tubeOf([[0, y, 0], [s * 0.18, y + 0.02, 0], [s * 0.2, y + 0.3, 0]], 0.05, c)); } return [{ mesh: merge(parts), mat: MAT.base }]; };
B.driftwood = (r) => [{ mesh: tubeOf([[-0.5, 0.03, 0], [-0.1, 0.05, 0.05], [0.3, 0.04, -0.05], [0.6, 0.06, 0.02]], 0.04, col('#B8AA98')), mat: MAT.base }];
B.shells = (r) => [{ mesh: merge(Array.from({ length: 6 }, () => xf(E.lathe([[0.03, 0], [0.025, 0.015], [0.001, 0.02]], { segments: 21, color: r() < 0.5 ? col('#F2E6D8') : col('#E8B8A0') }), [r() * 0.6 - 0.3, 0, r() * 0.6 - 0.3], [0, r() * 6, 0]))), mat: MAT.base }];
B.seaweedPile = (r) => [{ mesh: xf(blob(r, 1, col('#3A4A2A'), 0.3, 1), [0, 0.02, 0], [0, 0, 0], [0.25, 0.05, 0.18]), mat: MAT.wet }];
B.mossClump = (r) => [{ mesh: xf(blob(r, 1, col('#4E6B34'), 0.3, 1), [0, 0.02, 0], [0, 0, 0], [0.3, 0.08, 0.3]), mat: MAT.rough }];
B.log = (r) => [{ mesh: merge([tubeOf([[-0.8, 0.12, 0], [0, 0.13, 0.05], [0.8, 0.12, 0]], 0.12, col('#5A4636')), xf(E.icosphere({ radius: 0.11, detail: 2, color: col('#B89A70') }), [0.8, 0.12, 0], [0, 0, 0], [0.2, 1, 1])]), mat: MAT.base }];

// trees (one item each so wind can sway them)
B.palm = (r, o) => {
  const h = 2.2 + r() * 1.2, lean = 0.4 + r() * 0.5;
  const trunk = tubeOf([[0, 0, 0], [lean * 0.2, h * 0.35, 0], [lean * 0.55, h * 0.7, 0], [lean, h, 0]], 0.07, col('#8A7458'), 7);
  const fc = col('#3E7A32');
  const fr = Array.from({ length: 9 }, (_, i) => xf(leafStrip(1.1 + r() * 0.4, 0.16, 0.7, fc.map((v) => v * (0.8 + r() * 0.4)), 8), [lean, h, 0], [0, (i / 9) * 6.28 + r() * 0.3, 0.25 + r() * 0.3]));
  const nuts = merge(Array.from({ length: 3 }, (_, i) => xf(E.icosphere({ radius: 0.07, detail: 2, color: col('#6A5A30') }), [lean + Math.cos(i * 2) * 0.08, h - 0.08, Math.sin(i * 2) * 0.08])));
  return [{ mesh: merge([trunk, nuts]), mat: MAT.base }, { mesh: merge(fr), mat: MAT.leaf }];
};
B.conifer = (r, o) => {
  const h = 1.4 + r() * 1.8, w = h * (0.28 + r() * 0.08);
  const g = col(o.pal?.foliage || '#3E5A3A').map((v) => v * 0.8), sn = col('#F2F6F8');
  const tiers = [];
  for (let i = 0; i < 4; i++) { const t = i / 4, y = h * (0.18 + t * 0.62), rr = w * (1 - t * 0.7); const c = o.snowy || o.spec?.snowy || o.pal?.snowCover ? mixc(g, sn, 0.55) : g.map((v) => v * (0.9 + r() * 0.2)); tiers.push(xf(cone(rr, h * 0.45, 9, c), [0, y, 0], [0, r() * 3, 0])); }
  return [{ mesh: merge([cyl(0.06, 0.04, h * 0.3, 6, col('#4A3A2C')), ...tiers]), mat: MAT.base }];
};
const canopyTree = (r, o, { h = 2, crown = 0.9, trunkC = '#5A4636', leafC = null, blobs = 5, spread = 0.6, flat = 1 } = {}) => {
  const lc = col(leafC || o.pal?.foliage || '#4C7434');
  const trunk = tubeOf([[0, 0, 0], [(r() - 0.5) * 0.2, h * 0.5, (r() - 0.5) * 0.2], [(r() - 0.5) * 0.3, h, (r() - 0.5) * 0.3]], 0.08 * h / 2, col(trunkC), 7);
  const cr = Array.from({ length: blobs }, () => xf(blob(r, 1, lc.map((v) => v * (0.75 + r() * 0.4)), 0.25, 1), [(r() - 0.5) * spread * 2, h + (r() - 0.3) * crown * 0.6, (r() - 0.5) * spread * 2], [0, 0, 0], [crown * (0.6 + r() * 0.4), crown * 0.55 * flat, crown * (0.6 + r() * 0.4)]));
  return [{ mesh: trunk, mat: MAT.base }, { mesh: merge(cr), mat: MAT.base }];
};
B.broadleaf = (r, o) => canopyTree(r, o, { h: 1.6 + r() * 0.8, crown: 0.9 });
B.birch = (r, o) => canopyTree(r, o, { h: 2.2 + r(), crown: 0.6, trunkC: '#E8E4DC', leafC: o.pal?.season === 'autumn' ? '#D8A83A' : '#8AAE4A', spread: 0.3 });
B.willow = (r, o) => canopyTree(r, o, { h: 1.6, crown: 1.1, leafC: '#7A9A48', flat: 1.4 });
B.acacia = (r, o) => canopyTree(r, o, { h: 1.8, crown: 1.3, trunkC: '#4A3A2C', leafC: '#6A7A3A', flat: 0.35, spread: 0.9 });
B.jungleTree = (r, o) => canopyTree(r, o, { h: 3.2 + r() * 1.5, crown: 1.5, trunkC: '#6A5A48', leafC: '#2F6B2A', blobs: 7, spread: 1.1 });
B.mangrove = (r, o) => {
  const roots = Array.from({ length: 7 }, (_, i) => { const a = (i / 7) * 6.28; return tubeOf([[Math.cos(a) * 0.6, -0.2, Math.sin(a) * 0.6], [Math.cos(a) * 0.35, 0.35, Math.sin(a) * 0.35], [0, 0.6, 0]], 0.03, col('#5A4A3A'), 5); });
  const t = canopyTree(r, o, { h: 1.4, crown: 0.9, leafC: '#3E6A32' });
  return [{ mesh: merge([t[0].mesh, ...roots].map((m, i) => i ? m : xf(m, [0, 0.55, 0]))), mat: MAT.base }, { mesh: xf(t[1].mesh, [0, 0.55, 0]), mat: MAT.base }];
};
B.baobab = (r) => [{ mesh: merge([E.lathe([[0.55, 0], [0.62, 0.6], [0.5, 1.8], [0.35, 2.2], [0.001, 2.25]], { segments: 36, color: col('#8A7A68') }), ...Array.from({ length: 8 }, (_, i) => tubeOf([[0, 2.1, 0], [Math.cos(i) * 0.5, 2.5, Math.sin(i) * 0.5], [Math.cos(i) * 0.9, 2.6, Math.sin(i) * 0.9]], 0.06, col('#7A6A58'), 5))]), mat: MAT.base }];
B.deadTree = (r) => [{ mesh: merge([tubeOf([[0, 0, 0], [0.1, 1, 0], [0, 1.8, 0.1]], 0.07, col('#6A5E52'), 6), ...Array.from({ length: 4 }, (_, i) => tubeOf([[0.05, 0.8 + i * 0.25, 0], [Math.cos(i * 2) * 0.5, 1.1 + i * 0.25, Math.sin(i * 2) * 0.5]], 0.025, col('#6A5E52'), 5))]), mat: MAT.base }];

// water & reef
B.lilyPad = (r) => { const pads = Array.from({ length: 3 }, () => { const m = E.lathe([[0.001, 0], [0.16 + r() * 0.08, 0.004]], { segments: 42, color: col('#4E7A34') }); return xf(m, [r() * 0.4 - 0.2, 0.01, r() * 0.4 - 0.2], [0, r() * 6, 0]); }); if (r() < 0.4) pads.push(xf(E.icosphere({ radius: 0.04, detail: 2, color: col('#F4C8D8') }), [0, 0.04, 0], [0, 0, 0], [1, 0.6, 1])); return [{ mesh: merge(pads), mat: { ...MAT.wet, castShadow: false } }]; };
const coralC = ['#E8745A', '#F2A65A', '#D85A8A', '#9A6AD0', '#E8C85A', '#5AC0B0', '#F08A9A'];
B.coral = (r, o) => {
  const c = col(coralC[Math.floor(r() * coralC.length)]); const kind = r();
  let m;
  if (kind < 0.4) m = merge(Array.from({ length: 6 }, () => { const a = r() * 6.28, h = 0.3 + r() * 0.4; return tubeOf([[0, 0, 0], [Math.cos(a) * 0.08, h * 0.5, Math.sin(a) * 0.08], [Math.cos(a) * 0.18, h, Math.sin(a) * 0.18]], 0.03, c, 6); }));
  else if (kind < 0.7) m = merge([cyl(0.05, 0.04, 0.25, 6, c), xf(E.lathe([[0.001, 0], [0.4, 0.02], [0.42, 0.05], [0.001, 0.04]], { segments: 42, color: c }), [0, 0.25, 0])]);
  else m = xf(blob(r, 1, c, 0.35, 2), [0, 0.1, 0], [0, 0, 0], [0.25, 0.18, 0.25]);
  return [{ mesh: m, mat: { color: '#FFFFFF', roughness: 0.7, emissive: o.night ? coralC[1] : [0, 0, 0], emissiveStrength: 0 } }];
};
B.anemone = (r) => { const c = col(['#F07AA0', '#F0B05A', '#9AD0F0'][Math.floor(r() * 3)]); return [{ mesh: merge([cyl(0.08, 0.1, 0.1, 8, c.map((v) => v * 0.7)), ...Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * 6.28; return tubeOf([[Math.cos(a) * 0.06, 0.1, Math.sin(a) * 0.06], [Math.cos(a) * 0.12, 0.2, Math.sin(a) * 0.12], [Math.cos(a) * 0.14, 0.28, Math.sin(a) * 0.14]], 0.012, c, 4); })]), mat: MAT.base }]; };
B.sponge = (r) => [{ mesh: E.lathe([[0.12, 0], [0.14, 0.2], [0.11, 0.45], [0.09, 0.46], [0.08, 0.2]], { segments: 30, color: col(['#D8A040', '#C86A4A', '#9A7AC0'][Math.floor(r() * 3)]) }), mat: MAT.rough }];
B.kelp = (r) => {
  const h = 4 + r() * 4, pts = Array.from({ length: 8 }, (_, i) => [Math.sin(i * 0.7 + r()) * 0.25, (i / 7) * h, Math.cos(i * 0.5) * 0.2]);
  const c = col('#6A7A2A');
  const bl = Array.from({ length: 10 }, (_, i) => { const p = pts[1 + (i % 6)]; return xf(leafStrip(0.6, 0.08, -0.2, c.map((v) => v * 1.2), 5), p, [0, i * 2.4, -0.6]); });
  return [{ mesh: merge([tubeOf(pts, 0.025, c, 5), ...bl]), mat: MAT.leaf }];
};
B.tubeWorm = (r) => [{ mesh: merge(Array.from({ length: 6 }, () => { const x = r() * 0.3 - 0.15, z = r() * 0.3 - 0.15, h = 0.3 + r() * 0.4; return merge([xf(cyl(0.02, 0.02, h, 6, col('#EDE8DC')), [x, 0, z]), xf(E.icosphere({ radius: 0.035, detail: 2, color: col('#D8283A') }), [x, h, z])]); })), mat: MAT.base }];
B.chimney = (r) => { const h = 1.5 + r() * 3; return [{ mesh: E.lathe([[0.5, 0], [0.35, h * 0.3], [0.28, h * 0.7], [0.18, h], [0.1, h]], { segments: 30, color: col('#2A2622') }), mat: MAT.rough, light: { y: h, color: '#FF6A2A', i: 1.5 } }]; };

// ice & stone
B.hexColumn = (r, o) => {   // a tight cluster: packed hexagons of different heights, tops slightly tilted / chipped
  const n = 7 + Math.floor(r() * 12), parts = [], R = 0.11;
  const cells = [[0, 0]]; for (let ring = 1; cells.length < n; ring++) for (let k = 0; k < 6 * ring && cells.length < n; k++) { const a = (k / (6 * ring)) * 6.28; cells.push([Math.cos(a) * ring * R * 1.75, Math.sin(a) * ring * R * 1.75]); }
  for (const [x, z] of cells) { const h = 0.3 + r() * 1.8 * (1 - Math.hypot(x, z) * 1.2); if (h < 0.15) continue; const c = tint('#3A3A40', r, 0.15); parts.push(xf(hexPrism(R * (0.92 + r() * 0.08), h, c), [x, 0, z], [(r() - 0.5) * 0.06, r() * 0.2, (r() - 0.5) * 0.06])); }
  return [{ mesh: tagSurf(merge(parts), 1, 1), mat: SURF_MAT }];
};
B.hexColumnBroken = (r) => { const pieces = 1 + Math.floor(r() * 3), parts = []; let x = 0; for (let i = 0; i < pieces; i++) { const L = 0.25 + r() * 0.5; parts.push(xf(hexPrism(0.1, L, tint('#3A3A40', r, 0.15)), [x, 0.09, (r() - 0.5) * 0.1], [Math.PI / 2, r() * 0.3, Math.PI / 2 + (r() - 0.5) * 0.2])); x += L + 0.03 + r() * 0.1; } return [{ mesh: tagSurf(merge(parts), 1, 1), mat: SURF_MAT }]; };
B.hexStumps = (r) => { const parts = []; for (let i = 0; i < 6 + Math.floor(r() * 6); i++) { const a = (i / 6) * 6.28, d = i ? 0.19 * (1 + Math.floor(i / 6)) : 0; parts.push(xf(hexPrism(0.1, 0.05 + r() * 0.2, tint('#3A3A40', r)), [Math.cos(a) * d, 0, Math.sin(a) * d])); } return [{ mesh: tagSurf(merge(parts), 1, 1), mat: SURF_MAT }]; };
B.glassColumns = (r, o) => { const gc = o.glassColor || '#3FE0C0'; const n = 4 + Math.floor(r() * 6); return [{ mesh: merge(Array.from({ length: n }, (_, i) => { const a = r() * 6.28, d = r() * 0.4; return xf(hexPrism(0.09 + r() * 0.05, 0.5 + r() * 1.4, col('#FFFFFF')), [Math.cos(a) * d, 0, Math.sin(a) * d]); })), mat: MAT.glass(gc) }]; };
B.iceFloe = (r) => { const sh = Array.from({ length: 7 }, (_, i) => { const a = (i / 7) * 6.28, rr = 0.4 + r() * 0.5; return [Math.cos(a) * rr, Math.sin(a) * rr]; }); return [{ mesh: xf(E.extrude(sh, { depth: 0.14, bevel: 0.04, bevelSegments: 2, color: col('#F2F8FC') }), [0, 0.02, 0], [-Math.PI / 2, 0, 0]), mat: { color: '#FFFFFF', roughness: 0.4 } }]; };
B.iceberg = (r) => [{ mesh: xf(rockMesh(r, { color: '#E8F4FA', rough: 0.35 }), [0, 0.5, 0], [0, 0, 0], [1.6, 1.4, 1.3]), mat: { color: '#FFFFFF', roughness: 0.3, clearcoat: 0.4 } }];
B.iceSpire = (r) => [{ mesh: E.lathe([[0.4, 0], [0.25, 1.5], [0.08, 3 + r() * 2], [0.001, 3.6 + r() * 2]], { segments: 21, color: col('#CFE8F6') }), mat: { color: '#FFFFFF', roughness: 0.2, clearcoat: 0.6 } }];
B.crystal = (r, o) => {
  const cc = o.spec?.green ? '#7CFF8A' : o.spec?.mineral ? '#E8C86A' : o.crystalColor || ['#9AD8FF', '#C8A0FF', '#7FF0E0', '#FFB0E0'][Math.floor(r() * 4)];
  const n = 3 + Math.floor(r() * 4);
  const m = merge(Array.from({ length: n }, (_, i) => xf(hexPrism(0.05 + r() * 0.07, 0.25 + r() * 0.6, col('#FFFFFF'), 0.12), [r() * 0.2 - 0.1, 0, r() * 0.2 - 0.1], [(r() - 0.5) * 0.9, r() * 6, (r() - 0.5) * 0.9])));
  return [{ mesh: m, mat: { ...MAT.glass(cc), emissive: cc, emissiveStrength: o.spec?.glow === false ? 0 : 2.4 }, light: { y: 0.4, color: cc, i: 0.8 } }];
};
B.stalagmite = (r) => [{ mesh: E.lathe([[0.18, 0], [0.12, 0.4], [0.04, 0.9 + r() * 0.8], [0.001, 1.1 + r() * 0.9]], { segments: 24, color: tint('#B8A890', r) }), mat: MAT.wet }];
B.stalactite = (r) => [{ mesh: xf(E.lathe([[0.15, 0], [0.08, 0.4], [0.001, 0.8 + r() * 0.8]], { segments: 24, color: tint('#B8A890', r) }), [0, 0, 0], [Math.PI, 0, 0]), mat: MAT.wet, hang: true }];
B.cavePillar = (r) => [{ mesh: E.lathe([[0.6, 0], [0.35, 1.2], [0.25, 3], [0.35, 5], [0.7, 7]], { segments: 30, color: tint('#A89A84', r) }), mat: MAT.wet, pillar: true }];
B.mushroom = (r, o) => {
  const h = 0.12 + r() * 0.2, cap = 0.06 + r() * 0.08;
  const cc = o.spec?.glow ? ['#5AF0FF', '#9A7AFF', '#7AFF9A', '#FF8AE0'][Math.floor(r() * 4)] : '#B8503A';
  return [{ mesh: cyl(0.02, 0.015, h, 6, col('#EDE6D6')), mat: MAT.base }, { mesh: xf(E.lathe([[0.001, 0], [cap, 0.01], [cap * 0.8, cap * 0.5], [0.001, cap * 0.7]], { segments: 30, color: col(cc) }), [0, h, 0]), mat: o.spec?.glow ? MAT.glow(cc, 3) : MAT.base }];
};
B.giantMushroom = (r, o) => {
  const h = 1.5 + r() * 2.5, cap = 0.8 + r() * 1.2, cc = o.spec?.glow ? ['#5AF0FF', '#9A7AFF', '#7AFF9A', '#FF8AE0'][Math.floor(r() * 4)] : '#C8603A';
  return [{ mesh: tubeOf([[0, 0, 0], [(r() - 0.5) * 0.4, h * 0.5, 0], [(r() - 0.5) * 0.3, h, (r() - 0.5) * 0.3]], 0.12, col('#E8E2D2'), 8), mat: MAT.base },
    { mesh: xf(E.lathe([[0.001, -0.05], [cap, 0.05], [cap * 0.85, cap * 0.35], [0.001, cap * 0.45]], { segments: 48, color: col(cc) }), [0, h, 0]), mat: o.spec?.glow ? { ...MAT.glow(cc, 1.6), color: cc } : MAT.base, light: o.spec?.glow ? { y: h, color: cc, i: 1.2 } : null }];
};
B.glowTree = (r) => { const c = '#3AF0C0'; return [{ mesh: tubeOf([[0, 0, 0], [0.1, 0.8, 0], [0, 1.6, 0.1]], 0.06, col('#2A3A3A'), 6), mat: MAT.base }, { mesh: merge(Array.from({ length: 6 }, () => xf(E.icosphere({ radius: 0.12, detail: 2, color: col(c) }), [r() - 0.5, 1.2 + r() * 0.6, r() - 0.5]))), mat: MAT.glow(c, 4), light: { y: 1.5, color: c, i: 0.8 } }]; };
B.crystalTree = (r) => { const c = ['#BFE8FF', '#E0C8FF', '#C8FFF0'][Math.floor(r() * 3)]; return [{ mesh: merge([hexPrism(0.06, 1.4, col('#FFFFFF')), ...Array.from({ length: 6 }, (_, i) => xf(hexPrism(0.04, 0.6 + r() * 0.4, col('#FFFFFF'), 0.1), [0, 0.8 + i * 0.1, 0], [0.8, i * 1.05, 0]))]), mat: { ...MAT.glass(c), emissive: c, emissiveStrength: 0.3 } }]; };
B.alienPlant = (r) => { const c = col(['#E05AA0', '#5AE0C8', '#E0A040', '#8A6AFF'][Math.floor(r() * 4)]); const k = r(); return [{ mesh: k < 0.5 ? merge([tubeOf(Array.from({ length: 6 }, (_, i) => [Math.cos(i * 1.2) * 0.15 * i / 5, i * 0.25, Math.sin(i * 1.2) * 0.15 * i / 5]), 0.04, c, 6), xf(E.icosphere({ radius: 0.15, detail: 2, color: c.map((v) => Math.min(1, v * 1.3)) }), [0, 1.3, 0])]) : merge([cyl(0.04, 0.03, 0.8, 6, c), xf(E.icosphere({ radius: 0.3, detail: 3, color: c }), [0, 1.0, 0], [0, 0, 0], [1, 1.2, 1])]), mat: MAT.base }]; };
B.megaPlant = (r) => { const h = 6 + r() * 6; return [{ mesh: tubeOf([[0, 0, 0], [0.4, h * 0.5, 0], [0, h, 0.4]], 0.3, col('#4A7A3A'), 8), mat: MAT.base }, { mesh: merge(Array.from({ length: 5 }, (_, i) => xf(leafStrip(3 + r() * 2, 0.9, 1.4, col('#3E8A3A'), 8), [0, h * (0.6 + i * 0.08), 0], [0, i * 1.3, 0.4]))), mat: MAT.leaf }]; };
B.megaFlower = (r) => { const c = ['#F05A8A', '#F0C040', '#8A6AFF'][Math.floor(r() * 3)], h = 4 + r() * 3; return [{ mesh: cyl(0.15, 0.12, h, 8, col('#4A7A3A')), mat: MAT.base }, { mesh: merge(Array.from({ length: 6 }, (_, i) => xf(leafStrip(1.4, 0.6, -0.3, col(c), 6), [0, h, 0], [0, i * 1.05, -0.4]))), mat: MAT.leaf }]; };
B.sporePod = (r) => [{ mesh: xf(blob(r, 1, col('#B8C83A'), 0.2, 2), [0, 0.3, 0], [0, 0, 0], [0.3, 0.4, 0.3]), mat: MAT.glow('#C8F03A', 1.2) }];

// creatures (tiny low-poly; animated by groups)
B.gull = (r) => { const w = merge([xf(leafStrip(0.22, 0.04, -0.05, col('#F4F4F2'), 3), [0, 0, 0], [0, 0, 0.25]), xf(leafStrip(0.22, 0.04, -0.05, col('#F4F4F2'), 3), [0, 0, 0], [0, Math.PI, 0.25])]); return [{ mesh: merge([w, xf(E.icosphere({ radius: 0.04, detail: 2, color: col('#F4F4F2') }), [0, 0, 0], [0, 0, 0], [0.6, 0.6, 1.8])]), mat: { ...MAT.leaf, castShadow: true } }]; };
B.bird = (r) => B.gull(r).map((p) => ({ ...p, mesh: paint(p.mesh, col('#3A3430')) }));
B.eagle = (r) => B.gull(r).map((p) => ({ ...p, mesh: paint(xf(p.mesh, [0, 0, 0], [0, 0, 0], 2.2), col('#4A3A2A')) }));
B.parrot = (r) => B.gull(r).map((p) => ({ ...p, mesh: paint(p.mesh, col(['#E83A2A', '#2AA0E8', '#3AC83A'][Math.floor(r() * 3)])) }));
B.butterfly = (r) => [{ mesh: merge([xf(leafStrip(0.05, 0.03, 0, col('#F0B03A'), 2), [0, 0, 0], [0, 0, 0.5]), xf(leafStrip(0.05, 0.03, 0, col('#F0B03A'), 2), [0, 0, 0], [0, Math.PI, 0.5])]), mat: MAT.leaf }];
B.dragonfly = (r) => B.butterfly(r).map((p) => ({ ...p, mesh: paint(p.mesh, col('#6AD0E0')) }));
B.firefly = () => [{ mesh: E.icosphere({ radius: 0.015, detail: 1, color: col('#FFFFFF') }), mat: MAT.glow('#D8FF6A', 14) }];
B.fish = (r, o) => { const c = col(o.spec?.big ? '#7A8A9A' : ['#F0A03A', '#4AA0F0', '#F0E05A', '#E85A5A', '#C0C8D0'][Math.floor(r() * 5)]); const s = o.spec?.big ? 2.5 : 1; return [{ mesh: xf(merge([xf(E.icosphere({ radius: 0.05, detail: 2, color: c }), [0, 0, 0], [0, 0, 0], [0.5, 0.8, 1.6]), xf(cone(0.04, 0.06, 4, c), [0, 0, -0.08], [-Math.PI / 2, 0, 0], [0.3, 1, 1])]), [0, 0, 0], [0, 0, 0], s), mat: { ...MAT.wet, castShadow: false } }]; };
B.crab = (r) => [{ mesh: merge([xf(E.icosphere({ radius: 0.5, detail: 2, color: col('#D8502A') }), [0, 0.3, 0], [0, 0, 0], [1, 0.45, 0.8]), ...[-1, 1].flatMap((s) => [0, 1, 2].map((k) => tubeOf([[s * 0.3, 0.3, (k - 1) * 0.25], [s * 0.6, 0.35, (k - 1) * 0.35], [s * 0.75, 0, (k - 1) * 0.4]], 0.05, col('#C8402A'), 4)))]), mat: MAT.wet }];
B.turtle = (r) => [{ mesh: merge([xf(E.icosphere({ radius: 0.5, detail: 2, color: col('#5A6A3A') }), [0, 0, 0], [0, 0, 0], [1, 0.4, 1.2]), xf(E.icosphere({ radius: 0.15, detail: 2, color: col('#8A9A6A') }), [0, 0, 0.6])]), mat: MAT.base }];
const quad = (r, c, s = [1, 1, 1], neck = 0.3) => merge([xf(E.icosphere({ radius: 0.5, detail: 2, color: c }), [0, 0.6, 0], [0, 0, 0], [0.45, 0.4, 0.8]), xf(E.icosphere({ radius: 0.2, detail: 2, color: c }), [0, 0.75 + neck * 0.5, 0.5], [0, 0, 0], [0.8, 0.9, 1.3]),
  ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => xf(cyl(0.05, 0.04, 0.45, 5, c.map((v) => v * 0.7)), [a * 0.15, 0.05, b * 0.28]))]);
B.goat = (r) => [{ mesh: xf(quad(r, col('#E8E2D6')), [0, 0, 0], [0, 0, 0], 0.35), mat: MAT.base }];
B.sheep = (r) => [{ mesh: xf(quad(r, col('#F2EEE6')), [0, 0, 0], [0, 0, 0], 0.3), mat: MAT.rough }];
B.deer = (r) => [{ mesh: xf(quad(r, col('#9A6A42'), undefined, 0.6), [0, 0, 0], [0, 0, 0], 0.45), mat: MAT.base }];
B.herdAnimal = (r) => [{ mesh: xf(quad(r, col(['#6A5A48', '#3A3632', '#D8D0C0'][Math.floor(r() * 3)])), [0, 0, 0], [0, 0, 0], 0.45), mat: MAT.base }];
B.penguin = (r) => [{ mesh: merge([xf(E.icosphere({ radius: 0.5, detail: 3, color: col('#1E2226') }), [0, 0.5, 0], [0, 0, 0], [0.5, 1, 0.45]), xf(E.icosphere({ radius: 0.45, detail: 3, color: col('#F2F2EE') }), [0, 0.45, 0.06], [0, 0, 0], [0.42, 0.85, 0.4])]), mat: MAT.wet, scale: 0.25 }];
B.seal = (r) => [{ mesh: xf(E.icosphere({ radius: 0.5, detail: 3, color: col('#6A6660') }), [0, 0.2, 0], [0, 0, 0], [0.4, 0.35, 1.1]), mat: MAT.wet, scale: 0.6 }];
B.heron = (r) => [{ mesh: merge([xf(E.icosphere({ radius: 0.15, detail: 2, color: col('#C8CCD0') }), [0, 0.6, 0], [0, 0, 0], [0.6, 0.7, 1.4]), tubeOf([[0, 0.65, 0.15], [0, 0.85, 0.2], [0, 0.95, 0.28]], 0.02, col('#C8CCD0'), 4), xf(cyl(0.01, 0.01, 0.5, 4, col('#4A4A40')), [0, 0.1, 0])]), mat: MAT.base }];

// human traces
const plank = (w, d, h, c) => E.roundedBox({ width: w, height: h, depth: d, radius: Math.min(w, h, d) * 0.2, segments: 16, inner: 1, color: c });
B.hut = (r) => { const wc = col('#8A6E52'), rc = col('#B89A60'); return [{ mesh: merge([xf(plank(1.2, 1, 0.8, wc), [0, 0.4, 0]), xf(E.lathe([[0.95, 0], [0.001, 0.7]], { segments: 16, color: rc }), [0, 0.8, 0], [0, Math.PI / 4, 0]), xf(plank(0.25, 0.05, 0.45, col('#4A3A2A')), [0, 0.25, 0.51])]), mat: MAT.base }]; };
B.bungalow = (r) => { const h = B.hut(r)[0].mesh; return [{ mesh: merge([xf(h, [0, 0.5, 0]), ...[[-0.5, -0.4], [0.5, -0.4], [-0.5, 0.4], [0.5, 0.4]].map(([x, z]) => xf(cyl(0.04, 0.04, 1.3, 5, col('#5A4636')), [x, -0.8, z])), xf(plank(1.6, 1.4, 0.06, col('#9A7A58')), [0, 0.5, 0])]), mat: MAT.base }]; };
B.cabin = (r, o) => { const wc = col('#7A5A3E'), rc = col(o.pal?.snowCover ? '#EEF2F4' : '#5A3A2A'); return [{ mesh: merge([xf(plank(1.3, 1, 0.75, wc), [0, 0.37, 0]), xf(E.extrude([[-0.75, 0], [0.75, 0], [0, 0.55]], { depth: 1.15, bevel: 0.02, color: rc }), [0, 0.75, 0]), xf(plank(0.15, 0.15, 0.5, col('#4A4A4A')), [0.4, 1.1, 0.2])]), mat: MAT.base, light: o.night ? { y: 0.5, color: '#FFB060', i: 1.2, at: [0, 0.4, 0.6] } : null }]; };
B.pier = (r, o) => { const len = 3 + r() * 2.5; const planks = Array.from({ length: Math.round(len / 0.22) }, (_, i) => xf(plank(0.7, 0.2, 0.04, tint('#8A6E52', r, 0.15)), [0, 0.28, i * 0.22])); const posts = Array.from({ length: Math.round(len / 1.1) + 1 }, (_, i) => [-0.33, 0.33].map((x) => xf(cyl(0.04, 0.04, 1.4, 6, col('#5B4836')), [x, -1.1, i * 1.1]))).flat(); return [{ mesh: merge([...planks, ...posts]), mat: MAT.base, pier: len }]; };
B.swimRing = (r) => { const c = r() < 0.5 ? '#F05A3A' : '#F0C83A'; const m = E.loft(Array.from({ length: 17 }, (_, i) => [Math.cos((i / 16) * 6.28) * 0.22, 0, Math.sin((i / 16) * 6.28) * 0.22]), { radius: 0.07, closed: true, radialSegments: 16, segments: 96, color: (p) => (Math.floor(Math.atan2(p[2], p[0]) * 4 / Math.PI) & 1 ? col('#FFFFFF') : col(c)) }); return [{ mesh: m, mat: { color: '#FFFFFF', roughness: 0.35, clearcoat: 0.6 } }]; };
B.boat = (r) => { const c = col(['#E8E2D6', '#3A6A9A', '#C8503A'][Math.floor(r() * 3)]); return [{ mesh: merge([xf(E.lathe([[0.001, 0], [0.35, 0.08], [0.45, 0.3]], { segments: 30, color: c }), [0, 0, 0], [0, 0, 0], [1, 1, 3]), xf(plank(0.7, 0.2, 0.04, col('#8A6E52')), [0, 0.25, 0.2])]), mat: MAT.base }]; };
B.canoe = (r) => [{ mesh: xf(E.lathe([[0.001, 0], [0.2, 0.06], [0.25, 0.18]], { segments: 30, color: col('#8A5A3A') }), [0, 0, 0], [0, 0, 0], [1, 1, 4]), mat: MAT.base }];
B.hammock = (r) => [{ mesh: merge([xf(cyl(0.05, 0.04, 1.2, 6, col('#6A5A40')), [-0.8, 0, 0]), xf(cyl(0.05, 0.04, 1.2, 6, col('#6A5A40')), [0.8, 0, 0]), E.loft([[-0.8, 0.95, 0], [0, 0.55, 0], [0.8, 0.95, 0]], { radius: 0.15, radialSegments: 12, segments: 48, color: col('#E8D8B0') })]), mat: MAT.leaf }];
B.campfire = (r) => [{ mesh: merge(Array.from({ length: 4 }, (_, i) => xf(cyl(0.03, 0.03, 0.4, 5, col('#4A3A2A')), [0, 0.05, 0], [Math.PI / 2 - 0.3, i * 1.57, 0]))), mat: MAT.base }, { mesh: xf(cone(0.1, 0.25, 6, col('#FFB040')), [0, 0.05, 0]), mat: MAT.glow('#FF9A3A', 12), light: { y: 0.25, color: '#FF9A4A', i: 2.5, flicker: true } }];
B.flag = (r) => [{ mesh: merge([cyl(0.015, 0.015, 1.4, 5, col('#C8C8C8')), xf(leafStrip(0.4, 0.13, 0, col(['#E83A3A', '#3A6AE8', '#F0C83A'][Math.floor(r() * 3)]), 3), [0, 1.25, 0], [Math.PI / 2, 0, 0])]), mat: MAT.leaf }];
B.cairn = (r, o) => [{ mesh: merge(Array.from({ length: 5 }, (_, i) => xf(rockMesh(r, { detail: 2, color: o.pal?.rock }), [0, 0.06 + i * 0.1, 0], [0, r() * 3, 0], 0.3 - i * 0.045))), mat: MAT.base }];
B.signpost = (r) => [{ mesh: merge([cyl(0.03, 0.03, 0.9, 5, col('#6A5040')), xf(plank(0.4, 0.04, 0.12, col('#8A6E52')), [0.12, 0.75, 0])]), mat: MAT.base }];
B.fence = (r) => [{ mesh: merge([...Array.from({ length: 5 }, (_, i) => xf(cyl(0.025, 0.025, 0.5, 5, col('#7A6048')), [i * 0.45 - 0.9, 0, 0])), xf(plank(1.9, 0.03, 0.04, col('#8A6E52')), [0, 0.35, 0]), xf(plank(1.9, 0.03, 0.04, col('#8A6E52')), [0, 0.18, 0])]), mat: MAT.base }];
B.waterwheel = (r) => [{ mesh: merge([B.hut(r)[0].mesh, xf(merge(Array.from({ length: 8 }, (_, i) => xf(plank(0.05, 0.3, 0.6, col('#6A5040')), [0, 0, 0], [i * 0.785, 0, 0]))), [0.75, 0.45, 0])]), mat: MAT.base }];
B.stoneBridge = (r) => [{ mesh: xf(E.extrude([[-1.8, 0], [-1.2, 0], [-0.6, 0.45], [0.6, 0.45], [1.2, 0], [1.8, 0], [1.8, 0.75], [-1.8, 0.75]], { depth: 0.9, bevel: 0.05, color: col('#8A847A') }), [0, -0.2, 0]), mat: MAT.base, bridge: true }];
B.lighthouse = (r) => [{ mesh: E.lathe([[0.45, 0], [0.32, 2.6], [0.38, 2.65], [0.38, 2.75], [0.001, 2.8]], { segments: 42, color: (p) => (Math.floor(p[1] / 0.55) & 1 ? col('#C83A3A') : col('#F2F0EA')) }), mat: MAT.base }, { mesh: xf(cyl(0.25, 0.25, 0.4, 10, col('#FFF0C0')), [0, 2.8, 0]), mat: MAT.glow('#FFE8A0', 8), light: { y: 3, color: '#FFE0A0', i: 3 } }, { mesh: xf(cone(0.35, 0.35, 10, col('#2A2A2A')), [0, 3.2, 0]), mat: MAT.base }];
B.windmill = (r) => [{ mesh: E.lathe([[0.5, 0], [0.38, 1.8], [0.001, 2.3]], { segments: 30, color: col('#E8E0D0') }), mat: MAT.base }, { mesh: merge(Array.from({ length: 4 }, (_, i) => xf(plank(0.2, 0.02, 1.2, col('#8A6E52')), [Math.cos(i * 1.5708) * 0.6, Math.sin(i * 1.5708) * 0.6, 0], [0, 0, i * 1.5708 + 1.5708]))), mat: MAT.base, spin: { at: [0, 1.8, 0.45] } }];
B.house = (r, o) => {
  const w = 0.8 + r() * 0.6, d = 0.7 + r() * 0.4, h = 0.6 + r() * 0.5;
  const wallId = [3, 3, 5, 2][Math.floor(r() * 4)];
  const wc = col(wallId === 5 ? '#8A6A4A' : wallId === 2 ? '#9A5A44' : ['#E8DCC8', '#D8C8B0', '#E4D8C0'][Math.floor(r() * 3)]), rc = col(['#7A3A2A', '#5A4A42', '#4A4A52', '#9A5A3A'][Math.floor(r() * 4)]);
  const walls = merge([xf(plank(w, d, h, wc), [0, h / 2, 0]), xf(E.extrude([[-w / 2, 0], [w / 2, 0], [0, h * 0.62]], { depth: d * 0.98, bevel: 0.01, color: wc }), [0, h, 0]),
    ...[-1, 1].map((sd) => xf(plank(0.16, 0.03, 0.2, col('#3A3A3E')), [sd * w * 0.22, h * 0.55, d / 2 + 0.01])), xf(plank(0.16, 0.03, 0.3, col('#4A3626')), [0, 0.15, d / 2 + 0.01])]);
  const pitch = Math.atan2(h * 0.62, w / 2), L = Math.hypot(w / 2, h * 0.62) + 0.1;
  const roof = merge([-1, 1].map((sd) => xf(plank(L, d + 0.16, 0.05, rc), [sd * (w / 4), h + h * 0.31 + 0.03, 0], [0, 0, -sd * pitch])));
  const chimney = xf(plank(0.12, 0.12, 0.35, col('#7A6A5E')), [w * 0.25, h + h * 0.5, -d * 0.2]);
  return [{ mesh: tagSurf(walls, wallId), mat: SURF_MAT, windows: { h, w, d } }, { mesh: tagSurf(roof, 4), mat: SURF_MAT }, { mesh: tagSurf(chimney, 2), mat: SURF_MAT }];
};
B.wall = (r) => [{ mesh: merge(Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * 6.28; return xf(plank(2.4, 0.4, 1.2 + (i % 2) * 0.3, col('#9A9284')), [Math.cos(a) * 6, 0.6, Math.sin(a) * 6], [0, -a + Math.PI / 2, 0]); })), mat: MAT.base }];
B.tower = (r) => [{ mesh: merge([E.lathe([[0.7, 0], [0.6, 3.5], [0.75, 3.6], [0.75, 4.0]], { segments: 36, color: col('#A09888') }), xf(cone(0.85, 1.4, 12, col('#4A4A6A')), [0, 4, 0])]), mat: MAT.base }];
B.building = (r, o) => {
  const w = 0.8 + r() * 1.2, h = (o.spec?.brick ? 1.2 : 2) + r() * (o.spec?.brick ? 1.5 : 7);
  const c = o.spec?.brick ? tint('#8A4A3A', r) : tint(['#9AA4B0', '#6A7482', '#C8CCD0', '#4A5260'][Math.floor(r() * 4)], r);
  const body = xf(E.roundedBox({ width: w, height: h, depth: w, radius: 0.02, segments: 2, inner: Math.max(2, Math.round(h * 3)), color: c }), [0, h / 2, 0]);
  const cap = xf(E.roundedBox({ width: w + 0.06, height: 0.08, depth: w + 0.06, radius: 0.01, segments: 1, inner: 1, color: col('#5A5E66') }), [0, h + 0.04, 0]);
  const roofBox = xf(plank(w * 0.4, w * 0.3, 0.2, col('#6A6E76')), [w * 0.15, h + 0.18, 0]);
  return [{ mesh: tagSurf(body, o.spec?.brick ? 2 : 6), mat: SURF_MAT, windows: { h, w, d: w, neon: o.spec?.neon } }, { mesh: tagSurf(merge([cap, roofBox]), 9), mat: SURF_MAT }];
};
B.stationModule = (r) => [{ mesh: merge([xf(cyl(1, 1, 6, 16, col('#D8DCE0')), [0, 0, -3], [Math.PI / 2, 0, 0]), xf(plank(8, 0.05, 2, col('#2A3A6A')), [0, 0, 0]), xf(E.loft(Array.from({ length: 33 }, (_, i) => [Math.cos(i / 32 * 6.28) * 5, Math.sin(i / 32 * 6.28) * 5, 0]), { radius: 0.4, closed: true, radialSegments: 16, segments: 192, color: col('#C8CCD0') }), [0, 0, 0])]), mat: { color: '#FFFFFF', roughness: 0.3, metal: 0.6 } }];
B.paddy = (r) => [];   // fields are painted into the terrain colours
B.logPile = B.log;
B.stump = (r) => [{ mesh: tagSurf(merge([E.lathe([[0.26, 0], [0.2, 0.06], [0.16, 0.18 + r() * 0.15], [0.001, 0.2 + r() * 0.15]], { segments: 28, color: col('#5A4636') }), ...Array.from({ length: 5 }, (_, i) => { const a = (i / 5) * 6.28 + r(); return tubeOf([[Math.cos(a) * 0.12, 0.08, Math.sin(a) * 0.12], [Math.cos(a) * 0.3, 0.02, Math.sin(a) * 0.3], [Math.cos(a) * 0.45, -0.04, Math.sin(a) * 0.45]], 0.035, col('#5A4636'), 8); })]), 10), mat: SURF_MAT }];
B.fallenLog = (r) => { const L = 1.2 + r() * 1.6; return [{ mesh: tagSurf(merge([E.loft([[-L / 2, 0.12, 0], [0, 0.14, (r() - 0.5) * 0.2], [L / 2, 0.1, 0]], { radius: (u) => 0.13 * (1 - u * 0.3), radialSegments: 20, segments: 20, color: col('#5A4636') }), ...Array.from({ length: 3 }, () => { const u = r() - 0.5; return tubeOf([[u * L, 0.18, 0], [u * L + 0.2, 0.35, 0.1], [u * L + 0.3, 0.42, 0.25]], 0.025, col('#5A4636'), 6); })]), 10), mat: SURF_MAT }]; };

// ───────────── rare features ─────────────
const R = {};
R.seaArch = (r, o) => [{ mesh: merge([xf(rockMesh(r, { color: o.pal?.rock, rough: 0.2 }), [-1.2, 1, 0], [0, 0, 0], [0.8, 1.6, 0.9]), xf(rockMesh(r, { color: o.pal?.rock, rough: 0.2 }), [1.2, 1, 0], [0, 0, 0], [0.8, 1.6, 0.9]), xf(tubeOf([[-1.3, 1.6, 0], [0, 2.6, 0], [1.3, 1.6, 0]], 0.55, tint(o.pal?.rock || '#77716A', r), 10), [0, 0, 0])]), mat: MAT.base }];
R.naturalArch = R.seaArch; R.bigArch = (r, o) => R.seaArch(r, { pal: { rock: '#B8643A' } }).map((p) => ({ ...p, mesh: xf(p.mesh, [0, 0, 0], [0, 0, 0], 2) })); R.columnArch = (r) => R.seaArch(r, { pal: { rock: '#2A2A2C' } }); R.coralArch = (r) => R.seaArch(r, { pal: { rock: '#E8745A' } }); R.archCorridor = R.coralArch;
R.shipwreck = (r) => [{ mesh: merge([xf(E.lathe([[0.001, 0], [0.9, 0.3], [1.1, 1.1]], { segments: 36, color: col('#5A4636') }), [0, 0.2, 0], [0.25, 0, 0.4], [1, 1, 3.2]), xf(cyl(0.08, 0.06, 3, 6, col('#4A3A2A')), [0, 0.8, 0.5], [0.6, 0, 0.5])]), mat: MAT.base }];
for (const k of ['frozenWreck', 'kelpWreck', 'sunkBoat', 'ghostShip', 'wreckDecor', 'subWreck', 'sunkPlane', 'crashedShip', 'tallShip']) R[k] = R.shipwreck;
R.whaleBones = (r) => [{ mesh: merge([tubeOf(Array.from({ length: 9 }, (_, i) => [0, 0.15 + Math.sin(i / 8 * 3.14) * 0.2, i * 0.45 - 1.8]), 0.08, col('#EDE6D6'), 6), ...Array.from({ length: 8 }, (_, i) => [-1, 1].map((s) => tubeOf([[0, 0.3, i * 0.45 - 1.6], [s * 0.6, 0.9, i * 0.45 - 1.6], [s * 0.9, 0.05, i * 0.45 - 1.5]], 0.04, col('#EDE6D6'), 5))).flat()]), mat: MAT.base }];
for (const k of ['fossil', 'giantSkeleton', 'dinoFossil', 'boneBridge', 'whaleFall', 'mammoth']) R[k] = R.whaleBones;
R.statue = (r) => [{ mesh: merge([xf(E.roundedBox({ width: 0.7, height: 1.8, depth: 0.6, radius: 0.2, segments: 16, inner: 2, color: col('#7A746A') }), [0, 0.9, 0]), xf(E.roundedBox({ width: 0.75, height: 0.25, depth: 0.7, radius: 0.08, segments: 16, inner: 1, color: col('#6A645A') }), [0, 1.7, 0.08])]), mat: MAT.rough }];
for (const k of ['sunkStatue', 'goldIdol', 'alienPillars', 'standingStones', 'buriedTemple', 'alienRelic']) R[k] = R.statue;
R.treasure = (r) => [{ mesh: merge([plank(0.5, 0.32, 0.3, col('#6A4A2A')), xf(E.lathe([[0.001, 0], [0.18, 0.05]], { segments: 30, color: col('#E8C04A') }), [0, 0.16, 0])]), mat: MAT.base }, { mesh: xf(E.icosphere({ radius: 0.12, detail: 2, color: col('#F2D060') }), [0, 0.2, 0], [0, 0, 0], [1, 0.4, 1]), mat: { color: '#FFFFFF', metal: 1, roughness: 0.2 } }];
R.crystalPillar = (r, o) => [{ mesh: hexPrism(0.5, 5, col('#FFFFFF'), 0.8), mat: { ...MAT.glass(o.crystalColor || '#9AD8FF'), emissive: '#9AD8FF', emissiveStrength: 1.5 }, light: { y: 2.5, color: '#9AD8FF', i: 3 } }];
for (const k of ['selenite', 'giantCrystalTree', 'heart', 'giantRadCrystal', 'glowCore', 'crystalCore', 'giantColumns', 'iceColumns']) R[k] = R.crystalPillar;
R.glassColumns = (r, o) => B.glassColumns(r, o).map((p) => ({ ...p, mesh: xf(p.mesh, [0, 0, 0], [0, 0, 0], 2.2) }));
R.glassCave = R.glassColumns; R.glowGlass = R.glassColumns;
R.giantTree = (r, o) => canopyTree(r, o, { h: 6, crown: 3.2, blobs: 9, spread: 2.2, trunkC: '#5A4636' }).map((p) => p);
for (const k of ['ancientTree', 'greatTree', 'baobab', 'mushTree', 'giantFlower', 'glowMegaFlower']) R[k] = R.giantTree;
R.fairyRing = (r) => [{ mesh: merge(Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * 6.28; return xf(B.mushroom(r, { spec: { glow: true } })[1].mesh, [Math.cos(a) * 0.8, -0.15, Math.sin(a) * 0.8]); })), mat: MAT.glow('#9AF0FF', 4), light: { y: 0.3, color: '#9AF0FF', i: 1.5 } }];
R.colorRing = R.fairyRing; R.glowGrove = R.fairyRing;
R.ruins = (r) => [{ mesh: merge([...Array.from({ length: 6 }, (_, i) => xf(cyl(0.18, 0.18, 0.6 + r() * 1.6, 10, col('#B8B0A0')), [Math.cos(i) * 1.5, 0, Math.sin(i) * 1.2])), ...Array.from({ length: 5 }, () => xf(plank(0.6, 0.4, 0.3, col('#A8A090')), [r() * 3 - 1.5, 0.15, r() * 3 - 1.5], [0, r() * 3, r() * 0.4]))]), mat: MAT.rough }];
for (const k of ['mossRuins', 'sunkRuins', 'mushRuins', 'coralRuins', 'brineRuins', 'risingRuins', 'cliffDwelling', 'brokenTemple', 'eatenHomes', 'iceRelic', 'buriedMetal', 'abandonedBase', 'unknownStructure', 'megaStructure', 'purifier']) R[k] = R.ruins;
R.stepTemple = (r) => [{ mesh: merge(Array.from({ length: 5 }, (_, i) => xf(plank(3 - i * 0.55, 3 - i * 0.55, 0.45, col('#8A8A70')), [0, 0.22 + i * 0.45, 0]))), mat: MAT.rough }];
for (const k of ['cliffTemple', 'trunkShrine', 'cloudCastle', 'secretPath']) R[k] = R.stepTemple;
R.lightBeam = (r, o) => [{ mesh: cyl(0.6, 0.9, 12, 12, col('#FFFFFF')), mat: { color: '#FFFFFF', emissive: o.beamColor || '#FFF2D0', emissiveStrength: 0.25, transmission: 0.95, roughness: 0.9, castShadow: false, receiveShadow: false, doubleSided: true } }];
for (const k of ['lightClearing', 'slotBeam', 'holeBeam', 'beam', 'skyHole']) R[k] = R.lightBeam;
R.glowShore = () => [];   // handled by the water shader (shore foam glows) + lights
R.blackSand = () => [];   // palette swap
R.aurora = () => [];      // sky ribbon
R.giantCreature = (r) => [{ mesh: merge([xf(E.icosphere({ radius: 1, detail: 3, color: col('#3A4A5A') }), [0, 0, 0], [0, 0, 0], [1.2, 1, 4]), xf(cone(0.8, 1.6, 6, col('#3A4A5A')), [0, 0, -4.4], [-Math.PI / 2, 0, 0], [1.6, 1, 0.5])]), mat: MAT.wet }];
for (const k of ['whaleShark', 'skyWhale', 'cloudWhale', 'whaleUnder', 'giantSquid', 'giantOctopus', 'frozenGiant', 'trappedGiant', 'glowGiant', 'seaMonster', 'migration', 'shark', 'sunfish']) R[k] = R.giantCreature;
R.waterfall = () => [];  // terrain-based
R.blueHole = () => [];

const SURF_OF = { rock: 1, pebbles: 1, cairn: 1, hexColumn: 1, hexColumnBroken: 1, stalagmite: 1, stalactite: 1, cavePillar: 1, chimney: 1, iceberg: 8, iceSpire: 8, hut: 5, cabin: 5, wall: 7, tower: 7, stoneBridge: 7, lighthouse: 3, waterwheel: 5, boulder: 1 };
const RSURF_OF = { ruins: 7, statue: 1, stepTemple: 7, seaArch: 1, whaleBones: 3 };
const surfWrap = (parts, id) => parts && id != null ? parts.map((p, i) => (i === 0 || p.mat === MAT.base || p.mat === MAT.rough || p.mat === MAT.wet ? { ...p, mesh: tagSurf(p.mesh, id), mat: SURF_MAT } : p)) : parts;
export function buildProp(id, variant, ctx = {}) {
  const r = rng(variant >>> 0);
  const f = B[id];
  if (!f) return null;
  return surfWrap(f(r, ctx), SURF_OF[id]);
}
export function buildRare(id, variant, ctx = {}) {
  const r = rng(variant >>> 0);
  const f = R[id] || R.ruins;
  const key = R[id] ? Object.keys(RSURF_OF).find((k) => R[k] === f) : 'ruins';
  return surfWrap(f(r, ctx), key ? RSURF_OF[key] : null);
}
export const PROP_IDS = Object.keys(B), RARE_IDS = Object.keys(R);
export const _geo = { xf, merge, paint, col, tint, rockMesh, hexPrism, tubeOf, leafStrip, cone, cyl, plank, blob };
