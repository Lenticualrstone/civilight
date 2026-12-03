// Civilight worldgen — vegetation as GPU instances (thousands of blades and leaves, not clay blobs).
// CPU side: tree skeletons (recursive branches → one trunk mesh) + leaf / blade / flower instances.
// Instance record (12 floats): pos xyz, size | dir xyz (blade: up+bend, leaf: facing normal), kind | colour rgb, wind.
// kind: 0 blade, 1 leaf (broad), 2 needle cluster, 3 flower head, 4 frond (palm / fern / big leaf).

import * as E from '../engine.js';
import { rng } from './seed.js';
import { _geo } from './props.js';

const { tubeOf, merge } = _geo;
const col = (h) => E.hexToSrgb(h);   // sRGB here; converted with lin() when stored
const V = E.vec3;
export const INST_FLOATS = 12;

export class InstanceList {
  constructor() { this.a = []; this.n = 0; }
  push(p, size, dir, kind, c, wind) { this.a.push(p[0], p[1], p[2], size, dir[0], dir[1], dir[2], kind, c[0], c[1], c[2], wind); this.n++; }
  array() { return new Float32Array(this.a); }
}
const lin = (c) => c.map(E.srgbToLinear);
const jitter = (c, r, k = 0.12) => { const f = 1 + (r() - 0.5) * 2 * k, h = (r() - 0.5) * k * 0.6; return [c[0] * f * (1 + h), c[1] * f, c[2] * f * (1 - h)]; };

// ───────────── trees ─────────────
const SPECIES = {
  broadleaf: { trunk: '#5A4636', leaf: ['#4E7A34', '#5C8A3A', '#3E6A2C'], h: [2.4, 3.6], lean: 0.15, levels: 3, spread: 0.75, branches: [3, 4], leafKind: 1, leafSize: 0.17, leafPer: 26, crown: 'round' },
  birch: { trunk: '#E6E2D8', leaf: ['#9ABA52', '#8AAE48'], h: [3, 4.2], lean: 0.1, levels: 3, spread: 0.45, branches: [2, 3], leafKind: 1, leafSize: 0.07, leafPer: 22, crown: 'tall' },
  willow: { trunk: '#5A4A3A', leaf: ['#8AA850', '#7A9A44'], h: [2.4, 3.2], lean: 0.2, levels: 3, spread: 0.9, branches: [4, 5], leafKind: 1, leafSize: 0.06, leafPer: 30, crown: 'weep' },
  acacia: { trunk: '#4A3A2C', leaf: ['#6A7A3A', '#7A8A42'], h: [2.2, 3], lean: 0.2, levels: 3, spread: 1.15, branches: [2, 3], leafKind: 1, leafSize: 0.06, leafPer: 26, crown: 'flat' },
  jungle: { trunk: '#6A5A48', leaf: ['#2F6B2A', '#3A7A30', '#245A22'], h: [4.5, 6.5], lean: 0.1, levels: 3, spread: 0.9, branches: [3, 4], leafKind: 1, leafSize: 0.24, leafPer: 26, crown: 'round' },
  conifer: { trunk: '#4A3A2C', leaf: ['#2E4A30', '#355236', '#2A4430'], h: [3, 5], lean: 0.03, levels: 1, spread: 0.3, branches: [0, 0], leafKind: 2, leafSize: 0.24, leafPer: 0, crown: 'cone' },
  palm: { trunk: '#8A7458', leaf: ['#3E7A32', '#4A8A3A'], h: [2.6, 3.8], lean: 0.6, levels: 1, spread: 0, branches: [0, 0], leafKind: 4, leafSize: 1.1, leafPer: 0, crown: 'palm' },
  dead: { trunk: '#6A5E52', leaf: null, h: [1.8, 2.6], lean: 0.2, levels: 4, spread: 0.7, branches: [2, 3], crown: 'none' },
  crystal: { trunk: '#BFE8FF', leaf: ['#C8F0FF', '#E0D0FF'], h: [2.2, 3.4], lean: 0.05, levels: 3, spread: 0.6, branches: [3, 3], leafKind: 2, leafSize: 0.12, leafPer: 12, crown: 'round' },
};
export function speciesFor(b) {
  return { palm: 'palm', conifer: 'conifer', broadleaf: 'broadleaf', birch: 'birch', willow: 'willow', acacia: 'acacia', jungleTree: 'jungle', deadTree: 'dead', mangrove: 'broadleaf', crystalTree: 'crystal' }[b] || null;
}

/** One tree at the origin: { trunk: Mesh, leaves: InstanceList (local coords) }. */
export function buildTree(seed, speciesKey, o = {}) {
  const r = rng(seed), S0 = SPECIES[speciesKey] || SPECIES.broadleaf;
  const season = o.season, snowy = o.snowy;
  // individual character: crown width, upward habit, density, lean, branch count
  const S = { ...S0, spread: S0.spread * (0.65 + r() * 0.75), lean: S0.lean * (0.5 + r() * 2.2), leafPer: Math.round((S0.leafPer || 0) * (0.75 + r() * 0.5)),
    leafSize: (S0.leafSize || 0.1) * (0.85 + r() * 0.3), branches: S0.branches.map((b, i) => Math.max(0, b + (r() < 0.3 ? (i ? 1 : -1) : 0))), upK: 0.7 + r() * 0.6 };
  const H = (S.h[0] + r() * (S.h[1] - S.h[0])) * (o.young ? 0.45 : 1);
  const tubes = [], leaves = new InstanceList();
  let leafC = S.leaf ? S.leaf.map(col) : null;
  if (leafC && season === 'autumn' && speciesKey !== 'conifer' && speciesKey !== 'palm') { const turn = r(); leafC = (turn < 0.2 ? ['#6A8A3A', '#8A9A3A', '#B8A040'] : turn < 0.6 ? ['#C8682E', '#D8A03A', '#B84A2A', '#E0B850'] : ['#D8A83A', '#E8C850', '#C89A30']).map(col); }
  if (leafC) { const hue = (r() - 0.5) * 0.18, val = 0.85 + r() * 0.3; leafC = leafC.map((c) => [c[0] * val * (1 + hue), c[1] * val, c[2] * val * (1 - hue)]); }
  if (leafC && o.leafColor) leafC = [col(o.leafColor)];
  const bareWinter = season === 'winter' && (speciesKey === 'broadleaf' || speciesKey === 'birch' || speciesKey === 'willow');
  const addLeafCluster = (p, dir, n, rad) => {
    if (!leafC || bareWinter) return;
    for (let i = 0; i < n; i++) {
      const q = [p[0] + (r() - 0.5) * rad * 2, p[1] + (r() - 0.35) * rad * 1.6, p[2] + (r() - 0.5) * rad * 2];
      if (S.crown === 'weep') q[1] -= r() * rad * 3;
      const nrm = V.norm([q[0] - p[0] + dir[0] * 0.3 + (r() - 0.5), q[1] - p[1] + 0.6, q[2] - p[2] + dir[2] * 0.3 + (r() - 0.5)]);
      let c = jitter(leafC[Math.floor(r() * leafC.length)], r, 0.16);
      if (snowy && nrm[1] > 0.3) c = c.map((v) => v * 0.4 + 0.58);
      leaves.push(q, S.leafSize * (0.7 + r() * 0.6), nrm, S.leafKind, lin(c), 1);
    }
  };
  const tc = E.color(S.trunk).slice();
  // trunk
  const lean = [(r() - 0.5) * S.lean, 0, (r() - 0.5) * S.lean];
  const trunkPts = [[0, 0, 0], [lean[0] * 0.3, H * 0.35, lean[2] * 0.3], [lean[0] * 0.7, H * 0.7, lean[2] * 0.7], [lean[0], H, lean[2]]];
  const r0 = H * (speciesKey === 'palm' ? 0.035 : speciesKey === 'conifer' ? 0.04 : 0.05);
  tubes.push(E.loft(trunkPts, { radius: (u) => r0 * (1.25 - u * 0.75) * (u < 0.06 ? 1.4 - u * 6 : 1), radialSegments: 24, segments: 36, color: speciesKey === 'birch' ? (p) => (Math.sin(p[1] * 23 + p[0] * 40) > 0.85 ? col('#2A2622') : tc) : tc }));
  if (speciesKey === 'conifer') {
    // whorls of drooping branches, each covered in needle clusters
    const whorls = 9 + Math.floor(r() * 4);
    for (let w = 0; w < whorls; w++) {
      const t = 0.15 + (w / whorls) * 0.85, y = H * t, len = (1 - t) * H * 0.38 + 0.12, k = 5 + Math.floor(r() * 3);
      for (let b = 0; b < k; b++) {
        const a = (b / k) * 6.28 + w * 0.7 + r() * 0.4, d = [Math.cos(a), -0.25 - r() * 0.15, Math.sin(a)];
        const p0 = [lean[0] * t, y, lean[2] * t], p1 = V.add(p0, V.scale(d, len));
        if (len > 0.25) tubes.push(E.loft([p0, V.add(p0, V.scale(d, len * 0.5)), p1], { radius: (u) => (0.012 + len * 0.012) * (1 - u * 0.6), radialSegments: 10, segments: 10, caps: false, color: tc }));
        const nn = Math.round(len * 18);
        for (let i = 0; i < nn; i++) { const u = (i + r()) / nn; addLeafCluster(V.add(p0, V.scale(d, len * u)), d, 1, 0.09 + 0.06 * (1 - u)); }
      }
    }
    addLeafCluster([lean[0], H + 0.05, lean[2]], [0, 1, 0], 6, 0.06);
  } else if (speciesKey === 'palm') {
    const top = trunkPts[3];
    for (let f = 0; f < 11; f++) {
      const a = (f / 11) * 6.28 + r() * 0.3, droop = 0.3 + r() * 0.5;
      const dir = V.norm([Math.cos(a), 0.6 - droop, Math.sin(a)]);
      const c = jitter(leafC[Math.floor(r() * leafC.length)], r, 0.12);
      leaves.push(top, S.leafSize * (0.85 + r() * 0.35), dir, 4, lin(c), 1);
    }
  } else {
    // recursive branching from the upper trunk
    const grow = (p0, dir, len, rad, lvl) => {
      const p1 = V.add(p0, V.scale(dir, len));
      const mid = V.add(V.add(p0, V.scale(dir, len * 0.5)), [(r() - 0.5) * len * 0.15, (r() - 0.5) * len * 0.1, (r() - 0.5) * len * 0.15]);
      tubes.push(E.loft([p0, mid, p1], { radius: (u) => rad * (1 - u * 0.45), radialSegments: lvl > 2 ? 10 : 16, segments: 14, caps: false, color: tc }));
      if (lvl >= S.levels || rad < 0.008) { addLeafCluster(p1, dir, S.leafPer, len * 0.9 + 0.12); return; }
      const nb = S.branches[0] + Math.floor(r() * (S.branches[1] - S.branches[0] + 1));
      for (let i = 0; i < nb; i++) {
        const a = r() * 6.28, up = (S.crown === 'flat' ? 0.05 : S.crown === 'tall' ? 0.75 : S.crown === 'weep' ? 0.35 : 0.45) * S.upK;
        const nd = V.norm(V.add(V.scale(dir, 0.55), [Math.cos(a) * S.spread, up + (r() - 0.5) * 0.3, Math.sin(a) * S.spread]));
        grow(V.add(p0, V.scale(dir, len * (0.55 + r() * 0.45))), nd, len * (0.62 + r() * 0.2), rad * 0.62, lvl + 1);
      }
      if (lvl >= 2) addLeafCluster(p1, dir, Math.round(S.leafPer * 0.35), len * 0.6);
    };
    const start = (S.crown === 'flat' ? 0.55 : 0.4) + (r() - 0.5) * 0.2;
    const k = 2 + Math.floor(r() * 4);
    for (let i = 0; i < k; i++) {
      const t = start + (i / k) * (1 - start), a = (i / k) * 6.28 + r(), p0 = [lean[0] * t, H * t, lean[2] * t];
      const nd = V.norm([Math.cos(a) * S.spread, S.crown === 'flat' ? 0.35 : 0.8, Math.sin(a) * S.spread]);
      grow(p0, nd, H * (S.crown === 'flat' ? 0.45 : 0.36) * (1 - t * 0.3), r0 * 0.6, 1);
    }
    grow([lean[0], H, lean[2]], V.norm([lean[0], 1, lean[2]]), H * 0.3, r0 * 0.5, 2);
  }
  return { trunk: merge(tubes), leaves, height: H };
}

// ───────────── ground cover ─────────────
/**
 * Scatter grass clumps / flowers / ferns. sample(x, z) → null | { y, n:[nx,ny,nz], kind:'grass'|'dry'|'reed'|'fern'|'flower'|'moss', c:[r,g,b] srgb, h }.
 */
export function scatterCover(seed, { cx = 0, cz = 0, half = 16, count = 30000, sample, flowerColor = '#F2D24A', ring = null }) {
  const r = rng(seed), out = new InstanceList();
  let tries = 0;
  while (out.n < count && tries < count * 3) {
    tries++;
    let x, z;
    if (ring) { const a = r() * 6.28, d = Math.pow(r(), 0.85) * ring.radius; x = ring.cx + Math.cos(a) * d; z = ring.cz + Math.sin(a) * d; }
    else if (r() < 0.6) { const a = r() * 6.28, d = Math.pow(r(), 0.75) * half * 0.6; x = cx + Math.cos(a) * d; z = cz + Math.sin(a) * d; }   // denser where the eye rests
    else { x = cx + (r() * 2 - 1) * half; z = cz + (r() * 2 - 1) * half; }
    const s = sample(x, z);
    if (!s) continue;
    const species = s.kind === 'grass' ? (r() < 0.55 ? 'fine' : r() < 0.7 ? 'broad' : 'clover') : s.kind;
    if (species === 'clover') { for (let i = 0; i < 14; i++) out.push([x + (r() - 0.5) * 0.3, s.y + 0.02 + r() * 0.03, z + (r() - 0.5) * 0.3], 0.022 + r() * 0.01, V.norm([(r() - 0.5) * 0.6, 1, (r() - 0.5) * 0.6]), 1, lin(jitter(s.c.map((v) => v * 0.85), r, 0.1)), 0.2); if (r() < 0.3) out.push([x, s.y + 0.06, z], 0.018, [0, 1, 0], 3, lin([0.95, 0.95, 0.9]), 0.3); continue; }
    const wf = species === 'broad' ? 1.9 : species === 'fine' ? 0.65 : 1;
    const blades = s.kind === 'fern' ? 1 : s.kind === 'flower' ? 3 : species === 'broad' ? 5 + Math.floor(r() * 4) : 10 + Math.floor(r() * 10);
    const base = s.c;
    for (let i = 0; i < blades; i++) {
      const ox = x + (r() - 0.5) * 0.22, oz = z + (r() - 0.5) * 0.22;
      const y = s.y - 0.01;
      const tilt = [(r() - 0.5) * 0.5 + s.n[0] * 0.3, 1, (r() - 0.5) * 0.5 + s.n[2] * 0.3];
      if (s.kind === 'fern') { for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.28 + r(); out.push([x, y, z], 0.35 + r() * 0.2, V.norm([Math.cos(a), 0.55, Math.sin(a)]), 4, lin(jitter(base, r, 0.12)), 0.6); } break; }
      if (s.kind === 'flower' && i === 0) { out.push([ox, y + s.h * (0.8 + r() * 0.3), oz], 0.035 + r() * 0.02, [0, 1, 0], 3, lin(jitter(col(flowerColor), r, 0.1)), 1); }
      const h = s.h * (0.6 + r() * 0.7);
      const tipC = s.kind === 'dry' ? base.map((v) => Math.min(1, v * 1.25)) : base.map((v, k) => Math.min(1, v * 1.18 + (k === 0 ? 0.04 : 0)));
      out.push([ox, y, oz], h * (species === 'broad' ? 0.8 : 1), V.scale(V.norm(tilt), wf), 0, lin(jitter(i % 2 ? tipC : base, r, 0.1)), s.kind === 'reed' ? 0.5 : 1);
    }
  }
  return out;
}
