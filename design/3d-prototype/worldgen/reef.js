// Civilight worldgen — underwater life: dense reefs, kelp forests, seagrass meadows (high-poly + GPU instances).
// Returns { surf: Mesh[] (tagged coral / rock surfaces, world space), strip: InstanceList, card: InstanceList }.

import * as E from '../engine.js';
import { rng, hash32 } from './seed.js';
import { InstanceList } from './foliage.js';
import { tagSurf } from './surface.js';
import { _geo } from './props.js';

const V = E.vec3, M4 = E.mat4;
const { xf, merge } = _geo;
const lin = (h) => E.color(h).slice();
const CORAL = ['#E8745A', '#F2A65A', '#D85A8A', '#9A6AD0', '#E8C85A', '#5AC0B0', '#F08A9A', '#C8503A', '#7AB8E8', '#E86AB0'];
const jit = (c, r, k = 0.15) => c.map((v) => Math.max(0, v * (1 + (r() - 0.5) * 2 * k)));

// branching coral skeleton: recursive tapered tubes, polyp cards at the tips
function branchCoral(r, colorHex, kind) {
  const tubes = [], tips = [], c = lin(colorHex);
  const grow = (p0, dir, len, rad, lvl) => {
    const p1 = V.add(p0, V.scale(dir, len));
    const mid = V.add(V.add(p0, V.scale(dir, len * 0.5)), [(r() - 0.5) * len * 0.2, 0, (r() - 0.5) * len * 0.2]);
    tubes.push(E.loft([p0, mid, p1], { radius: (u) => rad * (1 - u * 0.35), radialSegments: 9, segments: 6, caps: false, color: jit(c, r, 0.08) }));
    if (lvl >= (kind === 'bush' ? 4 : 3) || rad < 0.008) { tips.push([p1, dir]); return; }
    const nb = kind === 'bush' ? 3 : 2;
    for (let i = 0; i < nb; i++) {
      const a = r() * 6.28, nd = V.norm(V.add(V.scale(dir, kind === 'stag' ? 0.8 : 0.55), [Math.cos(a) * 0.6, 0.5, Math.sin(a) * 0.6]));
      grow(V.add(p0, V.scale(dir, len * (0.5 + r() * 0.5))), nd, len * (0.68 + r() * 0.2), rad * 0.72, lvl + 1);
    }
  };
  const k = kind === 'bush' ? 4 : 3;
  for (let i = 0; i < k; i++) { const a = (i / k) * 6.28 + r(); grow([0, 0, 0], V.norm([Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5]), kind === 'stag' ? 0.22 : 0.13, kind === 'stag' ? 0.03 : 0.025, 1); }
  return { mesh: merge(tubes), tips, color: c };
}

export function buildReef(w, { cx, cz, half, density = 0.6, low = false, inScope = () => true }) {
  const key = w.recipe.key, ty = w.type, ter = w.terrain;
  const r = rng(hash32(w.seed + '#reef'));
  const surf = [], strip = new InstanceList(), card = new InstanceList();
  const D = (low ? 0.25 : 1) * (density / 0.6);
  const big = key === 'coralExpanse' ? 2.2 : 1;
  const place = (fn, n, filter) => {
    for (let i = 0, tries = 0; i < n && tries < n * 4; tries++) {
      const x = cx + (r() * 2 - 1) * half, z = cz + (r() * 2 - 1) * half;
      if (!inScope(x, z)) continue;
      const y = ter.h(x, z), e = 0.2, sl = Math.hypot(ter.h(x + e, z) - ter.h(x - e, z), ter.h(x, z + e) - ter.h(x, z - e)) / (2 * e);
      if (filter && !filter(x, y, z, sl)) continue;
      fn(x, y, z, sl); i++;
    }
  };
  const reef = key === 'coralShallows' || key === 'coralExpanse' || (key === 'aquarium' && ty !== 'plantTank' && ty !== 'jellyTube');
  const kelp = key === 'kelpForest' || (key === 'aquarium' && ty === 'plantTank');
  const meadow = reef || kelp || key === 'seaCanyon' || key === 'aquarium';
  // ── corals ──
  if (reef) {
    const variants = [];
    for (let v = 0; v < 8; v++) variants.push(branchCoral(r, CORAL[v % CORAL.length], v % 3 === 0 ? 'stag' : 'bush'));
    const branchMeshes = [];
    place((x, y, z) => {
      const V0 = variants[Math.floor(r() * variants.length)], s = (0.8 + r() * 1.4) * big, rot = r() * 6.28;
      const M = M4.trs([x, y - 0.03, z], [0, rot, 0], [s, s, s]);
      branchMeshes.push(E.transformMesh(V0.mesh, M));
      for (const [p, d] of V0.tips) { const q = M4.transformPoint(M, p); card.push(q, 0.012 * s + 0.006, V.norm([d[0], d[1] + 0.5, d[2]]), 3, jit(V0.color.map((c) => Math.min(1, c * 1.5 + 0.05)), r, 0.1), 0.3); }
    }, Math.round(260 * D), (x, y, z, sl) => sl < 1.2);
    for (let i = 0; i < branchMeshes.length; i += 120) surf.push(tagSurf(merge(branchMeshes.slice(i, i + 120)), 11, 0));
    // brain corals
    const brains = [];
    place((x, y, z) => { const s = (0.18 + r() * 0.45) * big; const m = E.icosphere({ radius: 1, detail: 4, color: jit(lin(CORAL[Math.floor(r() * CORAL.length)]), r) }); brains.push(E.transformMesh(m, M4.trs([x, y - s * 0.25, z], [0, r() * 6, 0], [s, s * 0.7, s]))); }, Math.round(110 * D));
    for (let i = 0; i < brains.length; i += 40) surf.push(tagSurf(merge(brains.slice(i, i + 40)), 11, 1));
    // table corals and tube sponges
    const tables = [];
    place((x, y, z) => {
      const s = (0.5 + r() * 0.9) * big, c = jit(lin(CORAL[Math.floor(r() * CORAL.length)]), r);
      if (r() < 0.5) tables.push(E.transformMesh(merge([E.lathe([[0.05, 0], [0.04, 0.22], [0.001, 0.22]], { segments: 24, color: c }), E.lathe([[0.001, 0.2], [0.45, 0.23], [0.5, 0.27], [0.46, 0.29], [0.001, 0.27]], { segments: 48, color: c })]), M4.trs([x, y - 0.02, z], [0, r() * 6, (r() - 0.5) * 0.25], [s, s, s])));
      else { const parts = []; for (let k = 0; k < 3 + Math.floor(r() * 4); k++) { const h = 0.2 + r() * 0.5, rr = 0.04 + r() * 0.04; parts.push(xf(E.lathe([[rr * 1.1, 0], [rr, h], [rr * 0.75, h], [rr * 0.7, h * 0.2]], { segments: 24, color: c }), [(r() - 0.5) * 0.18, 0, (r() - 0.5) * 0.18], [(r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3])); } tables.push(E.transformMesh(merge(parts), M4.trs([x, y - 0.02, z], [0, r() * 6, 0], [s, s, s]))); }
    }, Math.round(90 * D));
    for (let i = 0; i < tables.length; i += 60) surf.push(tagSurf(merge(tables.slice(i, i + 60)), 11, 0));
    // sea fans: lattice cards standing across the current
    place((x, y, z) => { const s = (0.18 + r() * 0.3) * big, a = r() * 6.28; card.push([x, y + s * 0.85, z], s, [Math.cos(a), 0, Math.sin(a)], 5, jit(lin(CORAL[Math.floor(r() * CORAL.length)]), r), 0.25); }, Math.round(180 * D));
    // anemones: tentacle bundles
    place((x, y, z) => {
      const c = jit(lin(['#F07AA0', '#F0B05A', '#9AD0F0', '#C8F07A'][Math.floor(r() * 4)]), r), n = 34, s = 0.1 + r() * 0.08;
      for (let k = 0; k < n; k++) { const a = (k / n) * 6.28 + r() * 0.2, rr = r() * 0.06; strip.push([x + Math.cos(a) * rr, y + 0.02, z + Math.sin(a) * rr], s * (0.8 + r() * 0.5), V.norm([Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6]), 0, c, 0.7); }
    }, Math.round(90 * D));
  }
  // ── kelp forest: tall stipes with several long blades swaying in the current ──
  if (kelp) {
    const top = ter.surface ?? 7;
    place((x, y, z) => {
      const H = Math.min(top - y - 0.3, 3.5 + r() * 4.5); if (H < 1) return;
      const c = jit(lin(key === 'kelpForest' && ty === 'kelpCliff' && r() < 0.2 ? '#8A3A2A' : '#6A7A2A'), r, 0.18);
      for (let k = 0; k < 4 + Math.floor(r() * 4); k++) strip.push([x + (r() - 0.5) * 0.15, y, z + (r() - 0.5) * 0.15], H * (0.65 + r() * 0.4), V.norm([(r() - 0.5) * 0.2, 1, (r() - 0.5) * 0.2]), 0, c, 1.6);
    }, Math.round((ty === 'kelpClearing' ? 220 : 520) * D));
  }
  // ── seagrass meadow on sandy flats ──
  if (meadow) {
    const gC = lin('#3E7A4A'), gC2 = lin('#6FA86A');
    const n = Math.round((reef ? 9000 : kelp ? 6000 : 4000) * D);
    for (let i = 0, tries = 0; i < n && tries < n * 3; tries++) {
      const a = r() * 6.28, d = Math.pow(r(), 0.7) * half, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (!inScope(x, z)) continue;
      const y = ter.h(x, z), patch = ter.h(x * 1.7 + 50, z * 1.7);
      if ((patch * 10) % 1 < 0.35) continue;
      for (let k = 0; k < 8; k++) strip.push([x + (r() - 0.5) * 0.2, y - 0.01, z + (r() - 0.5) * 0.2], 0.25 + r() * 0.35, V.norm([(r() - 0.5) * 0.4, 1, (r() - 0.5) * 0.4]), 0, jit(k % 2 ? gC : gC2, r, 0.12), 0.9);
      i++;
    }
  }
  // ── deep / vent / canyon specifics ──
  if (key === 'hydrothermal') place((x, y, z) => { for (let k = 0; k < 24; k++) { const xx = x + (r() - 0.5) * 0.5, zz = z + (r() - 0.5) * 0.5, h = 0.25 + r() * 0.5; strip.push([xx, y, zz], h, [0, 1, 0], 0, lin('#EDE8DC'), 0.2); card.push([xx, y + h, zz], 0.035, [0, 1, 0], 3, lin('#D8283A'), 0.2); } }, Math.round(120 * D));
  if (key === 'deepSea' || key === 'seaCanyon' || key === 'underIce') place((x, y, z) => { const c = lin(['#D8A040', '#C86A4A', '#9A7AC0', '#E8E0D0'][Math.floor(r() * 4)]); if (r() < 0.5) card.push([x, y + 0.3, z], 0.3, [r() - 0.5, 0, r() - 0.5], 5, c, 0.2); else surf.push(tagSurf(E.transformMesh(E.lathe([[0.1, 0], [0.12, 0.25], [0.09, 0.5], [0.07, 0.5], [0.06, 0.1]], { segments: 24, color: c }), M4.trs([x, y, z], [0, 0, 0], [1.5, 1.5, 1.5])), 11, 0)); }, Math.round(70 * D));
  return { surf, strip, card };
}
