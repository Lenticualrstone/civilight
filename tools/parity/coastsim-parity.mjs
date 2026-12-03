#!/usr/bin/env node
// Node-vs-C# parity check for the coast shallow-water sim (spec 3.3 task C1: N-step checksum parity <= 1e-4).
//
//   node tools/parity/coastsim-parity.mjs [protoDir] [--print]
//
// protoDir defaults to the reference prototype (../093-c/design/3d-prototype next to this worktree, or $CIV_PROTO).
// It imports the REAL CoastSim from <protoDir>/scenes/coast.js, runs the scripted scenarios below and compares the
// checksums with the numbers hard-coded in EXPECTED (taken from this script's own output; regenerate with --print
// only when coast.js changes on purpose). The C# side runs the identical scenarios in
// civilight-unity/Assets/Scripts/Civilight/Shared/Water/CoastSimParity.cs against the same EXPECTED numbers.
//
// Scenario A ("synthetic"): a 112x112 grid on the coast's rounded footprint with an analytic bed (only + - * / and
//   sqrt, so C# rebuilds it bit for bit), a press poke, a drag wake line, more pokes and a fixed advance sequence.
//   Run twice: default options (coast) and damping 0.25 (basalt).
// Scenario B ("coast"): the real coast bed as createCoast builds it (makeShape(7) + rock blockers), same script.
//   The C# side reads bed / inside from the extractor sidecar (coast.data.bin, entry coast-sim), so B also checks the
//   sidecar against the prototype. B is skipped in C# when the sidecar is not available.

import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const PRINT = args.includes('--print');
const protoArg = args.find((a) => !a.startsWith('--'));
const protoDir = protoArg || process.env.CIV_PROTO || path.resolve(here, '../../../093-c/design/3d-prototype');
if (!fs.existsSync(path.join(protoDir, 'scenes/coast.js'))) {
  console.error(`coastsim-parity: ${protoDir}/scenes/coast.js not found (pass the prototype dir as the first argument)`);
  process.exit(2);
}
const coast = await import(pathToFileURL(path.join(protoDir, 'scenes/coast.js')).href);
const E = await import(pathToFileURL(path.join(protoDir, 'engine.js')).href);
const { CoastSim, COAST_DIMS, COAST_ROCKS, _coastInternal } = coast;
const { rrSdf, makeShape } = _coastInternal;

// The drag wake exactly as coast.js:754-759 (inline in onPointer there); elapsed = (now - d.t) / 1000.
function wake(sim, from, to, elapsed, ampMax = -0.0055, sigma = 0.03, splash = 0.08) {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]), speed = len / Math.max(0.008, elapsed);
  const amp = ampMax * Math.max(0.25, Math.min(1, speed / 1.2));
  const n = Math.min(24, Math.ceil(len / 0.022));
  for (let k = 1; k <= n; k++) { const u = k / n; sim.poke(from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u, amp, sigma, splash); }
  return n;
}

const DTS = [1 / 60, 1 / 45, 1 / 120, 0.05, 0.1];
const CHECKPOINTS = [29, 119, 299];

function checksum(sim) {
  let sumH = 0, sumAbsH = 0, sumFoam = 0, wsum = 0, sumQx = 0, sumQz = 0;
  for (let c = 0; c < sim.h.length; c++) { sumH += sim.h[c]; sumAbsH += Math.abs(sim.h[c]); sumFoam += sim.foam[c]; wsum += sim.h[c] * ((c % 97) + 1); }
  for (let f = 0; f < sim.qx.length; f++) sumQx += sim.qx[f];
  for (let f = 0; f < sim.qz.length; f++) sumQz += sim.qz[f];
  const p = sim.cellAt(0.1, 0.2);
  return { sumH, sumAbsH, sumFoam, wsum, sumQx, sumQz, energy: sim.energy, volume: sim.volume(), probeH: p >= 0 ? sim.h[p] : 0, probeFoam: p >= 0 ? sim.foam[p] : 0, acc: sim.acc };
}

// The scripted interaction (identical in CoastSimParity.cs).
function runScript(sim) {
  const out = [];
  let prev = null;
  for (let k = 0; k < 300; k++) {
    if (k === 0) sim.poke(0.1, 0.2, -0.022, 0.045, 0.6);                    // press (coast)
    if (k === 40) sim.poke(-0.3, 0.5, -0.03, 0.05, 0.7);                    // press (basalt amplitude)
    if (k >= 60 && k <= 90 && (k - 60) % 3 === 0) {                         // drag: wake from the last hit
      const p = [-0.5 + 0.03 * (k - 60), 0.3 + 0.01 * (k - 60)];
      if (prev) wake(sim, prev, p, 3 / 60);
      prev = p;
    }
    if (k === 95) wake(sim, [0.2, -0.1], [0.2, -0.1], 0.004);               // zero-length drag (no poke)
    if (k === 150) sim.poke(0.6, -0.4, -0.022, 0.045, 0.6);
    if (k === 200) sim.poke(5, 5, -0.022, 0.045, 0.6);                      // off the grid (returns false)
    sim.advance(Math.min(DTS[k % 5], 0.1));
    if (CHECKPOINTS.includes(k)) out.push({ k, ...checksum(sim) });
  }
  return out;
}

function syntheticField() {
  const { nx, nz, slab } = COAST_DIMS;
  const dx = slab.width / nx, dz = slab.depth / nz, hw = slab.width / 2, hd = slab.depth / 2;
  const N = nx * nz, bed = new Float32Array(N), wet = new Uint8Array(N);
  let nWet = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i, x = -hw + (i + 0.5) * dx, z = -hd + (j + 0.5) * dz;
    const inside = rrSdf(x, z, hw, hd, slab.radius) <= 0;
    const b = 0.26 + 0.2 * z - 0.35 * x * x + 0.1 * x * z;
    bed[c] = Math.max(0, b);
    wet[c] = inside && b > 0.004 ? 1 : 0;
    nWet += wet[c];
  }
  return { nx, nz, dx, dz, bed, wet, nWet };
}

// createCoast's bed (coast.js:592-616), seed 7, without the GPU part.
function coastField() {
  const D = COAST_DIMS, level = D.level, base = D.base, seed = 7;
  const shape = makeShape(seed);
  const hw = D.slab.width / 2, hd = D.slab.depth / 2, r = D.slab.radius, nx = D.nx, nz = D.nz, dx = D.slab.width / nx, dz = D.slab.depth / nz;
  const rockRng = E.makeNoise(seed + 31);
  const blockers = [];
  COAST_ROCKS.forEach(([x, z, rad, sy, lift], i) => {
    if (!sy) sy = Math.max(1, (level + 0.1 - shape.height(x, z)) / (rad * (1 + lift)));
    const m = E.icosphere({ radius: rad, detail: 2, flat: true, displace: (v) => 0.22 * rockRng.simplex3(v[0] * 2.1 + i * 3, v[1] * 2.1, v[2] * 2.1) });
    const stack = sy > 1.5;
    const tr = { position: [x, base + shape.height(x, z) + rad * sy * lift, z], scale: [1.15, sy, 1],
      rotation: stack ? [0.04 * i, i * 1.3, 0.03] : [0.2 * i, i * 1.3, 0.1 * i] };
    const M = E.mat4.trs(tr.position, tr.rotation, tr.scale), P = m.positions, wl = base + level;
    let rw = 0;
    for (let k = 0; k < P.length; k += 3) { const p = E.mat4.transformPoint(M, [P[k], P[k + 1], P[k + 2]]); if (Math.abs(p[1] - wl) < 0.025) rw = Math.max(rw, Math.hypot(p[0] - x, p[2] - z)); }
    if (rw > 0) blockers.push([x, z, rw * 0.75]);
  });
  const N = nx * nz, bed = new Float32Array(N), bedS = new Float32Array(N), wet = new Uint8Array(N), inside = new Uint8Array(N);
  let nWet = 0, nInside = 0, sumBedS = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i, x = -hw + (i + 0.5) * dx, z = -hd + (j + 0.5) * dz;
    inside[c] = rrSdf(x, z, hw, hd, r) <= 0 ? 1 : 0;
    let b = level - shape.height(x, z);
    for (const [bx, bz, br] of blockers) if (Math.hypot(x - bx, z - bz) < br) b = Math.min(b, -0.02);
    bedS[c] = Math.max(-0.05, b);
    bed[c] = Math.max(0, b);
    wet[c] = inside[c] && b > 0.004 ? 1 : 0;
    nWet += wet[c]; nInside += inside[c]; if (inside[c]) sumBedS += bedS[c];
  }
  return { nx, nz, dx, dz, bed, wet, nWet, nInside, sumBedS };
}

const results = {};
{
  const f = syntheticField();
  const simA = new CoastSim({ nx: f.nx, nz: f.nz, dx: f.dx, dz: f.dz, bed: f.bed, wet: f.wet });
  results.A_default = { nWet: f.nWet, cfl: simA.cfl, steps: runScript(simA) };
  const f2 = syntheticField();
  const simB = new CoastSim({ nx: f2.nx, nz: f2.nz, dx: f2.dx, dz: f2.dz, bed: f2.bed, wet: f2.wet, damping: 0.25 });
  results.A_damping025 = { nWet: f2.nWet, cfl: simB.cfl, steps: runScript(simB) };
}
{
  const f = coastField();
  const sim = new CoastSim({ nx: f.nx, nz: f.nz, dx: f.dx, dz: f.dz, bed: f.bed, wet: f.wet });
  results.B_coast = { nWet: f.nWet, nInside: f.nInside, sumBedS: f.sumBedS, cfl: sim.cfl, steps: runScript(sim) };
}

if (PRINT) { console.log(JSON.stringify(results, null, 1)); process.exit(0); }

// ─── expected: printed by this script (--print) against the 2026-12-03 prototype; mirrored in CoastSimParity.cs ───
const EXPECTED = {
  A_default: { nWet: 8869, cfl: 0.4969979188255724, steps: [
    { k: 29, sumH: 3.3271818161084373e-09, sumAbsH: 0.9778151835331893, sumFoam: 1.7366033956641331, wsum: 0.1912682188956924, sumQx: -4.0839467320647816e-05, sumQz: -3.661001348630821e-05, energy: 0.0005213155253860572, volume: 1.4031243468760869e-12, probeH: -5.987537406326737e-06, probeFoam: 0.18184614181518555, acc: 1.0408340855860843e-17 },
    { k: 119, sumH: 3.397093095713899e-08, sumAbsH: 2.7760936878902065, sumFoam: 4.0014659560390555, wsum: -1.0774397265952445, sumQx: -0.0013217085738039813, sumQz: 0.004281473146990122, energy: 0.0018097610987301903, volume: 1.4326070213908264e-11, probeH: -0.00026675546541810036, probeFoam: 0.011002926155924797, acc: 1.0408340855860843e-17 },
    { k: 299, sumH: 5.70744331795936e-08, sumAbsH: 0.5916593203855358, sumFoam: 0.16245697752759902, wsum: -0.003282814141090995, sumQx: -0.0029153654404420193, sumQz: -0.003456726567892976, energy: 7.340956095490049e-05, volume: 2.4069176619901953e-11, probeH: 2.4614771973574534e-05, probeFoam: 4.028247712994926e-05, acc: 1.0408340855860843e-17 },
  ] },
  A_damping025: { nWet: 8869, cfl: 0.4969979188255724, steps: [
    { k: 29, sumH: 8.440762420743148e-09, sumAbsH: 1.1103623550436996, sumFoam: 1.7377624228829518, wsum: 0.20370372934194564, sumQx: -4.58175490452876e-05, sumQz: -4.031204389430887e-05, energy: 0.0006735107033405075, volume: 3.5596008614262796e-12, probeH: -7.108423687895993e-06, probeFoam: 0.18219660222530365, acc: 1.0408340855860843e-17 },
    { k: 119, sumH: 4.006363241160216e-09, sumAbsH: 3.5844569709224423, sumFoam: 4.003350411366, wsum: -1.368419391683112, sumQx: -0.0016515640657666086, sumQz: 0.005162488904696061, energy: 0.0029349115176099793, volume: 1.6895457227150464e-12, probeH: -0.0003629728453233838, probeFoam: 0.011024130508303642, acc: 1.0408340855860843e-17 },
    { k: 299, sumH: -2.8747958680241936e-08, sumAbsH: 1.5807358631526505, sumFoam: 0.17795412242134212, wsum: -0.19383447589921232, sumQx: -0.005223732435695183, sumQz: -0.008067326274693976, energy: 0.0005219984230154059, volume: -1.212346152889667e-11, probeH: 4.615289071807638e-05, probeFoam: 4.0360122511629015e-05, acc: 1.0408340855860843e-17 },
  ] },
  B_coast: { nWet: 8983, nInside: 12436, sumBedS: 1483.5720170263057, cfl: 0.49261333545026215, steps: [
    { k: 29, sumH: 2.2521521876820397e-09, sumAbsH: 0.9374797498237927, sumFoam: 1.7569654301041737, wsum: 0.5778625074072105, sumQx: -0.0009637461703138892, sumQz: -0.0013204893195517904, energy: 0.0005176153313943338, volume: 9.49767623791294e-13, probeH: -2.9510365493479185e-05, probeFoam: 0.1873496174812317, acc: 1.0408340855860843e-17 },
    { k: 119, sumH: -9.992758620569475e-09, sumAbsH: 2.9016353718900216, sumFoam: 4.026116211257204, wsum: 0.8222107708419273, sumQx: -0.0031507906230294758, sumQz: -0.003938881509054859, energy: 0.001744625464953639, volume: -4.214101809854314e-12, probeH: 0.0002588273782748729, probeFoam: 0.01133592240512371, acc: 1.0408340855860843e-17 },
    { k: 299, sumH: -1.0491430169068394e-08, sumAbsH: 0.6542130902673586, sumFoam: 0.05730490240142849, wsum: -0.48490032269146655, sumQx: 0.003096032458558523, sumQz: 0.0018868140026579994, energy: 8.64850622633631e-05, volume: -4.424399361796222e-12, probeH: 2.6945061108563095e-05, probeFoam: 4.150163658778183e-05, acc: 1.0408340855860843e-17 },
  ] },
};

// Tolerance: 1e-4 relative to the quantity's scale. Sums that cancel to ~0 (sumH, wsum, volume) are measured
// against sumAbsH (their natural magnitude), so float noise in a near-zero sum cannot fail the check.
const TOL = 1e-4;
let bad = 0, checked = 0;
const cmp = (label, a, b, ref) => {
  checked++;
  const d = Math.abs(a - b), s = Math.max(Math.abs(b), ref || 0);
  if (!(d <= TOL * s + 1e-12)) { bad++; console.log(`MISMATCH ${label}: got ${a} expected ${b}`); }
};
for (const key of Object.keys(EXPECTED)) {
  const e = EXPECTED[key], r = results[key];
  if (!r) { bad++; console.log(`missing scenario ${key}`); continue; }
  for (const f of ['nWet', 'nInside', 'sumBedS', 'cfl']) if (f in e) cmp(`${key}.${f}`, r[f], e[f]);
  e.steps.forEach((es, i) => {
    const rs = r.steps[i], area = (2.3 / 112) * (2.3 / 112);
    for (const f of Object.keys(es)) {
      const ref = f === 'sumH' || f === 'wsum' ? es.sumAbsH : f === 'volume' ? es.sumAbsH * area : f === 'acc' ? 1e-9 : 0;
      cmp(`${key}.k${es.k}.${f}`, rs[f], es[f], ref);
    }
  });
}
console.log(bad ? `coastsim-parity: ${bad} of ${checked} values differ (tolerance ${TOL})` : `coastsim-parity: OK (${checked} values within ${TOL})`);
process.exit(bad ? 1 : 0);
