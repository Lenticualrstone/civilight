// Civilight worldgen — big structural pieces that a heightfield cannot express.
//   floating islands + cloud sea, asteroid fields, space station, the world tree, town layouts (streets + buildings),
//   cave walls. Each builder returns [{ mesh, mat, at?: [x,y,z], anim?: {...} }] in world space. Pure geometry.

import * as E from '../engine.js';
import { rng, hash32 } from './seed.js';
import { buildProp, MAT, _geo } from './props.js';
import { tagSurf, SURF_MAT } from './surface.js';

const { xf, merge, paint, col, tint, rockMesh, tubeOf, cone, cyl, plank, blob, leafStrip, hexPrism } = _geo;
const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function floatingIsland(r, R, pal, { grassC = '#6E9A45', rockC = '#7A6E62', falls = false, roots = true } = {}) {
  const n = E.makeNoise((r() * 1e9) | 0), g = col(grassC), rc = col(rockC);
  const top = E.heightfield({ width: R * 2.2, depth: R * 2.2, nx: 40, nz: 40, height: (x, z) => { const d = Math.hypot(x, z) / R; return d > 1 ? -0.4 : (1 - d * d) * 0.35 + n.fbm2(x * 0.4, z * 0.4, { octaves: 3 }) * 0.15; } });
  // clip the square grid to the disc: push outside vertices onto the rim
  const P = top.positions; for (let i = 0; i < P.length; i += 3) { const d = Math.hypot(P[i], P[i + 2]); if (d > R) { P[i] *= R / d; P[i + 2] *= R / d; P[i + 1] = -0.05; } }
  E.computeNormals(top); paint(top, (p) => mixc(g, g.map((v) => v * 0.75), Math.max(0, n.simplex2(p[0], p[2]))));
  const under = E.lathe([[R * 1.0, 0], [R * 0.85, -R * 0.35], [R * 0.55, -R * 0.8], [R * 0.25, -R * 1.25], [0.001, -R * 1.6]], { segments: 18 });
  const nn = E.makeNoise((r() * 1e9) | 0);
  const UP = under.positions; for (let i = 0; i < UP.length; i += 3) { const k = 1 + nn.simplex3(UP[i] * 0.5, UP[i + 1] * 0.5, UP[i + 2] * 0.5) * 0.25; UP[i] *= k; UP[i + 2] *= k; }
  E.computeNormals(under); paint(under, (p) => rc.map((v) => v * (0.75 + 0.25 * (1 + p[1] / (R * 1.6)))));
  const parts = [{ mesh: top, mat: MAT.base }, { mesh: under, mat: MAT.rough }];
  if (roots) parts.push({ mesh: merge(Array.from({ length: 8 }, () => { const a = r() * 6.28, d = r() * R * 0.6; return tubeOf([[Math.cos(a) * d, -R * 0.3, Math.sin(a) * d], [Math.cos(a) * d * 0.8, -R * 0.9, Math.sin(a) * d * 0.8], [Math.cos(a) * d * 0.7, -R * (1.3 + r()), Math.sin(a) * d * 0.7]], 0.04, col('#5A4636'), 5); })), mat: MAT.base });
  if (falls) parts.push({ mesh: xf(E.lathe([[0.25, 0], [0.32, -R * 3], [0.6, -R * 6]], { segments: 10, color: col('#EAF6FF') }), [R * 0.85, 0, 0]), mat: { color: '#FFFFFF', roughness: 0.2, transmission: 0.6, emissive: '#DFF2FF', emissiveStrength: 0.3, castShadow: false } });
  return parts;
}

function cloudSea(r, size, y, c = '#F4F6FA') {
  const n = E.makeNoise((r() * 1e9) | 0);
  const m = E.heightfield({ width: size, depth: size, nx: 120, nz: 120, height: (x, z) => Math.max(0, n.fbm2(x * 0.05, z * 0.05, { octaves: 4 })) * 3 + n.fbm2(x * 0.2, z * 0.2, { octaves: 2 }) * 0.4 });
  paint(m, (p) => col(c).map((v) => v * (0.82 + 0.18 * Math.min(1, p[1] / 2))));
  return { mesh: m, mat: { color: '#FFFFFF', roughness: 1, specular: 0.2, castShadow: false, emissive: c, emissiveStrength: 0.08 }, at: [0, y, 0] };
}

export function buildLandmarks(w, mode) {
  const r = rng(hash32(w.seed + '#landmarks')), R = w.recipe, P = w.palette, out = [];
  const key = R.key, ty = w.type;
  if (key === 'floatingIslands' || key === 'cloudSea') {
    const n = key === 'cloudSea' ? (ty === 'endless' ? 2 : 5) : ty === 'archipelago' ? 11 : 7;
    const isles = [];
    for (let i = 0; i < n; i++) {
      const R0 = i === 0 ? 4.2 : 1.2 + r() * 2.4, a = r() * 6.28, d = i === 0 ? 0 : 6 + r() * 12;
      const at = [Math.cos(a) * d, (i === 0 ? 0 : (r() - 0.4) * 6), Math.sin(a) * d];
      isles.push([at, R0]);
      const an = { bob: 0.12 + r() * 0.2, phase: r() * 6 };
      for (const p of floatingIsland(r, R0, P, { falls: (ty === 'fallIsle' || i === 0) && r() < 0.8, roots: ty !== 'chunks' || r() < 0.5, grassC: key === 'cloudSea' ? '#8AB06A' : P.grass })) out.push({ ...p, at, anim: an });
      // trees on top
      const trees = Math.round(R0 * 2);
      for (let k = 0; k < trees; k++) { const ta = r() * 6.28, td = Math.sqrt(r()) * R0 * 0.7; const parts = buildProp(r() < 0.5 ? 'broadleaf' : 'conifer', hash32(w.seed + i + ':' + k), { pal: P }); for (const p of parts) out.push({ mesh: xf(p.mesh, [Math.cos(ta) * td, 0.25, Math.sin(ta) * td], [0, r() * 6, 0], 0.5 + r() * 0.4), mat: p.mat, at, anim: an }); }
    }
    if (ty === 'bridged' || ty === 'archipelago') for (let i = 1; i < Math.min(4, isles.length); i++) { const [a] = isles[0], [b] = isles[i]; out.push({ mesh: tubeOf([[a[0], a[1] + 0.3, a[2]], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.8, (a[2] + b[2]) / 2], [b[0], b[1] + 0.3, b[2]]], 0.06, col('#8A6E52'), 5), mat: MAT.base }); }
    out.push(cloudSea(r, 320, -9, key === 'cloudSea' && ty === 'thunderheads' ? '#A8B0BE' : '#F4F6FA'));
    if (ty === 'thunderheads' || ty === 'cloudFalls') for (let k = 0; k < 6; k++) out.push({ mesh: xf(blob(r, 1, col('#E8ECF2'), 0.35, 2), [(r() - 0.5) * 40, -4 + r() * 6, (r() - 0.5) * 40], [0, 0, 0], [4 + r() * 4, 5 + r() * 6, 4 + r() * 4]), mat: { color: '#FFFFFF', roughness: 1, castShadow: false } });
    w.focusY = 0.3;
  }
  if (key === 'asteroidField' || (key === 'spaceStation' && ty === 'asteroidBase')) {
    const n = ty === 'bigRock' ? 30 : 70;
    if (ty === 'bigRock' || key === 'spaceStation') out.push({ mesh: xf(rockMesh(r, { color: '#6A6460', rough: 0.35, detail: 4 }), [0, 0, 0], [0, 0, 0], 26), mat: MAT.rough, at: [0, -10, 0] });
    for (let i = 0; i < n; i++) {
      const s = Math.pow(r(), 2.5) * 3 + 0.2, at = [(r() - 0.5) * 50, (r() - 0.5) * 20, (r() - 0.5) * 50];
      const ice = ty === 'iceBelt' && r() < 0.7, ore = r() < 0.06;
      out.push({ mesh: rockMesh(r, { color: ice ? '#CFE2EE' : '#6A645C', rough: 0.4, ice }), mat: ore ? { ...MAT.base, emissive: '#7AF0C8', emissiveStrength: 0.6 } : MAT.base, at, scale: s, anim: { spin: (r() - 0.5) * 0.3, drift: [(r() - 0.5) * 0.08, (r() - 0.5) * 0.03, (r() - 0.5) * 0.08], phase: r() * 6 } });
    }
    w.focusY = 0;
  }
  if (key === 'spaceStation') {
    const st = buildProp('stationModule', hash32(w.seed + 'st'), { pal: P });
    for (const p of st) out.push({ ...p, at: [0, 2, 0], scale: 1.2, anim: { spin: 0.05, axis: 'z' } });
    for (let i = 0; i < 4; i++) out.push({ mesh: merge([xf(E.lathe([[0.001, 0], [0.3, 0.4], [0.32, 1.4], [0.001, 1.8]], { segments: 10, color: col('#C8CCD4') }), [0, 0, 0], [Math.PI / 2, 0, 0]), xf(plank(1.6, 0.04, 0.4, col('#2A3A6A')), [0, 0, -0.4])]), mat: { color: '#FFFFFF', roughness: 0.3, metal: 0.5 }, at: [(r() - 0.5) * 16, 2 + (r() - 0.5) * 6, (r() - 0.5) * 16], anim: { orbit: 6 + i * 2, phase: r() * 6, speed: 0.05 + r() * 0.05 } });
    if (ty === 'moonBase') out.push({ mesh: E.heightfield({ width: 80, depth: 80, nx: 80, nz: 80, height: (x, z) => Math.sin(x * 0.2) * Math.cos(z * 0.17) * 0.4 }), mat: { color: '#9A9690', roughness: 0.95 }, at: [0, -2, 0] });
    w.focusY = 2;
  }
  if (key === 'worldTree') {
    const H = 22, base = w.terrain.h(0, 0);
    const trunk = E.lathe([[5, 0], [3.4, 2], [2.6, 8], [2.2, 14], [1.6, H]], { segments: 28 });
    const n = E.makeNoise(7); const TP = trunk.positions; for (let i = 0; i < TP.length; i += 3) { const a = Math.atan2(TP[i + 2], TP[i]); const k = 1 + 0.12 * Math.sin(a * 7 + TP[i + 1] * 0.4) + n.simplex3(TP[i] * 0.3, TP[i + 1] * 0.3, TP[i + 2] * 0.3) * 0.08; TP[i] *= k; TP[i + 2] *= k; }
    E.computeNormals(trunk); paint(trunk, (p) => col('#5A4A3C').map((v) => v * (0.8 + 0.2 * Math.sin(p[1] * 3 + Math.atan2(p[2], p[0]) * 9))));
    out.push({ mesh: trunk, mat: MAT.rough, at: [0, base - 0.5, 0] });
    const branches = [], crowns = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.28 + r() * 0.4, y = 10 + r() * 10, L = 7 + r() * 6;
      const end = [Math.cos(a) * L, y + 2 + r() * 3, Math.sin(a) * L];
      branches.push(tubeOf([[Math.cos(a) * 1.8, y, Math.sin(a) * 1.8], [Math.cos(a) * L * 0.5, y + 1.5, Math.sin(a) * L * 0.5], end], 0.7, col('#5A4A3C'), 9));
      for (let k = 0; k < 4; k++) crowns.push(xf(blob(r, 1, col(P.foliage).map((v) => v * (0.8 + r() * 0.4)), 0.3, 2), [end[0] + (r() - 0.5) * 4, end[1] + r() * 2, end[2] + (r() - 0.5) * 4], [0, 0, 0], [3 + r() * 2, 2 + r(), 3 + r() * 2]));
    }
    for (let k = 0; k < 8; k++) crowns.push(xf(blob(r, 1, col(P.foliage), 0.3, 2), [(r() - 0.5) * 6, H + r() * 4, (r() - 0.5) * 6], [0, 0, 0], [4, 2.5, 4]));
    out.push({ mesh: merge(branches), mat: MAT.rough, at: [0, base, 0] }, { mesh: merge(crowns), mat: MAT.base, at: [0, base, 0] });
    // roots spreading over the ground
    out.push({ mesh: merge(Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * 6.28; return tubeOf([[Math.cos(a) * 3, 1.2, Math.sin(a) * 3], [Math.cos(a) * 7, 0.2, Math.sin(a) * 7], [Math.cos(a) * 11, -0.3, Math.sin(a) * 11]], 0.6, col('#5A4A3C'), 7); })), mat: MAT.rough, at: [0, base, 0] });
    if (w.rare === 'glowFruit' || w.timeAlias === 'glow' || /night/.test(w.time)) out.push({ mesh: merge(Array.from({ length: 30 }, () => xf(E.icosphere({ radius: 0.35, detail: 1, color: col('#FFD86A') }), [(r() - 0.5) * 20, 12 + r() * 10, (r() - 0.5) * 20]))), mat: MAT.glow('#FFC85A', 6), at: [0, base, 0] });
    w.focus = [8, 4]; w.focusY = w.terrain.h(8, 4);
  }
  if (R.kind === 'town') out.push(...townLayout(w, r));
  return out;
}

function townLayout(w, r) {
  const out = [], key = w.recipe.key, ty = w.type, ter = w.terrain, P = w.palette, lv = ter.level;
  const [fx, fz] = w.focus;
  const style = key;
  const blocks = [];
  const grid = key === 'modernCity' || key === 'cyberpunk' || key === 'industrialCity' ? 2.6 : 1.7;
  const span = key === 'medievalVillage' ? 8 : key === 'castle' ? 7 : 11;
  const roadC = col(key === 'cyberpunk' ? '#1A1C22' : key === 'modernCity' ? '#3A3C42' : key === 'industrialCity' ? '#4A4440' : '#9A8A6A');
  const roads = [];
  const ang = r() * 0.6;
  const rot = (x, z) => [fx + x * Math.cos(ang) - z * Math.sin(ang), fz + x * Math.sin(ang) + z * Math.cos(ang)];
  for (let gx = -span; gx <= span; gx += grid) for (let gz = -span; gz <= span; gz += grid) {
    const [x, z] = rot(gx, gz);
    const y = ter.h(x, z), water = lv ? lv(x, z) : -99;
    if (y < water + 0.12) continue;
    const dist = Math.hypot(gx, gz) / span;
    if (key === 'medievalVillage' && r() < dist * 0.8) continue;
    if (r() < 0.12) continue;
    blocks.push([x, y, z, dist]);
  }
  // streets: thin dark ribbons along grid lines through the centre
  for (const k of [-1, 0, 1]) for (const axis of [0, 1]) {
    const pts = [];
    for (let t = -span; t <= span; t += 0.5) { const [x, z] = axis ? rot(t, k * grid * 2 - grid / 2) : rot(k * grid * 2 - grid / 2, t); const y = ter.h(x, z); if (lv && y < lv(x, z)) continue; pts.push([x, y + 0.03, z]); }
    if (pts.length > 3) roads.push(...pts.slice(0, -1).map((p, i) => { const q = pts[i + 1]; const dx = q[0] - p[0], dz = q[2] - p[2], L = Math.hypot(dx, dz); return L > 0.9 ? null : xf(plank(L + 0.05, key === 'medievalVillage' ? 0.35 : 0.55, 0.02, roadC), [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], [0, -Math.atan2(dz, dx), 0]); }).filter(Boolean));
  }
  if (roads.length) out.push({ mesh: tagSurf(merge(roads), key === 'modernCity' || key === 'cyberpunk' ? 3 : 7), mat: SURF_MAT });
  const night = /night|Night/.test(w.time);
  const houses = [], towers = [], neon = [], windows = [];
  for (const [x, y, z, d] of blocks) {
    let parts;
    if (key === 'medievalVillage' || key === 'harborCity' || key === 'castle') parts = buildProp('house', hash32(w.seed + x + z), { pal: P });
    else parts = buildProp('building', hash32(w.seed + x + z), { pal: P, spec: { brick: key === 'industrialCity', neon: key === 'cyberpunk' } });
    const sc = key === 'modernCity' || key === 'cyberpunk' ? 1 + (1 - d) * 1.6 : 1;
    for (const p of parts) houses.push(xf(p.mesh, [x, y, z], [0, ang + (r() < 0.5 ? 0 : Math.PI / 2), 0], [1, sc, 1]));
    const hgt = parts[0].windows?.h * sc || 1;
    if ((night || key === 'cyberpunk') && parts[0].windows && key !== 'modernCity' && key !== 'cyberpunk') {   // lit windows: thin emissive bands on two faces
      const ww = parts[0].windows.w;
      for (let k = 0.4; k < hgt - 0.2; k += 0.45) if (r() < 0.65) windows.push(xf(plank(ww * 0.8, 0.02, 0.12, col('#FFD9A0')), [x, y + k, z + ww / 2 + 0.01], [0, ang, 0]), xf(plank(0.02, ww * 0.8, 0.12, col('#FFD9A0')), [x + ww / 2 + 0.01, y + k, z], [0, ang, 0]));
    }
    if (key === 'cyberpunk' && r() < 0.5) neon.push(xf(plank(0.04, 0.9, 0.5 + r() * 1.5, col(['#FF3AC8', '#3AF0FF', '#FFE03A', '#8A3AFF'][Math.floor(r() * 4)])), [x + 0.55, y + 1 + r() * hgt * 0.6, z], [0, ang, 0]));
  }
  for (let i = 0; i < houses.length; i += 300) out.push({ mesh: merge(houses.slice(i, i + 300)), mat: SURF_MAT });
  if (windows.length) out.push({ mesh: merge(windows), mat: MAT.glow('#FFC880', night ? 3 : 0.8) });
  if (neon.length) out.push({ mesh: merge(neon), mat: { color: '#FFFFFF', emissive: '#FFFFFF', emissiveStrength: 6, castShadow: false, receiveShadow: false } });
  // landmarks per style
  const y0 = ter.h(fx, fz);
  if (key === 'medievalVillage') { for (const p of buildProp('windmill', 3, { pal: P })) out.push({ ...p, at: [fx + 5, ter.h(fx + 5, fz - 3), fz - 3] }); out.push({ mesh: merge([xf(plank(1.2, 2, 1.4, col('#B8B0A0')), [0, 0.7, 0]), xf(E.lathe([[0.45, 0], [0.4, 2.6], [0.001, 3.6]], { segments: 4, color: col('#8A847A') }), [0, 1.4, 0.6])]), mat: MAT.base, at: [fx, y0, fz] }); }
  if (key === 'castle') {
    const walls = buildProp('wall', 1, { pal: P })[0].mesh;
    out.push({ mesh: walls, mat: MAT.base, at: [fx, y0, fz] });
    for (let i = 0; i < 4; i++) { const a = i * 1.5708 + 0.785; for (const p of buildProp('tower', i, { pal: P })) out.push({ ...p, at: [fx + Math.cos(a) * 6, ter.h(fx + Math.cos(a) * 6, fz + Math.sin(a) * 6), fz + Math.sin(a) * 6] }); }
    out.push({ mesh: merge([xf(plank(2.6, 2.6, 3.2, col('#A8A090')), [0, 1.6, 0]), xf(cone(2, 1.6, 4, col('#4A4A6A')), [0, 3.2, 0], [0, 0.785, 0])]), mat: MAT.base, at: [fx, y0, fz] });
    for (let i = 0; i < 4; i++) for (const p of buildProp('flag', i, { pal: P })) out.push({ ...p, at: [fx + Math.cos(i * 1.57 + 0.785) * 6, ter.h(fx, fz) + 4, fz + Math.sin(i * 1.57 + 0.785) * 6] });
  }
  if (key === 'industrialCity') for (let i = 0; i < 5; i++) out.push({ mesh: cyl(0.25, 0.2, 4 + r() * 2, 10, col('#5A3A30')), mat: MAT.rough, at: [fx + (r() - 0.5) * 12, y0, fz + (r() - 0.5) * 12], smoke: true });
  if (key === 'harborCity') { for (const p of buildProp('lighthouse', 2, { pal: P })) out.push({ ...p, at: [fx - 6, ter.h(fx - 6, fz + 4) + 0.1, fz + 4] }); }
  if (key === 'modernCity' || key === 'cyberpunk') out.push({ mesh: xf(E.roundedBox({ width: 2, height: 14, depth: 2, radius: 0.1, segments: 1, inner: 1, color: col(key === 'cyberpunk' ? '#1E2230' : '#8A98A8') }), [0, 7, 0]), mat: { color: '#FFFFFF', roughness: 0.25, metal: 0.5 }, at: [fx + 2, y0, fz - 2] });
  return out;
}
