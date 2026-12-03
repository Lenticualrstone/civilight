#!/usr/bin/env node
/**
 * Extractor self-check. Re-reads every extracted glb + scene.json and verifies them against the engine itself
 * (a fresh factory run, E.mat4.trs) and against the spec tables in docs/spec/unity-parity.md.
 *
 *   node tools/scene-extractor/check.mjs <protoDir> <outDir>        exits 1 on any failure
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { installBrowserGlobals } from './lib/mock.mjs';
import { BIOMES, loadBiome } from './lib/biomes.mjs';
import { composeTRS } from './lib/util.mjs';

installBrowserGlobals();
const [protoDir = path.resolve('wt/093-c/design/3d-prototype'), outDir = path.resolve('civilight-unity/Assets/StreamingAssets/Biomes')] = process.argv.slice(2);
const E = await import(pathToFileURL(path.join(protoDir, 'engine.js')).href);

const problems = [];
const fail = (id, msg) => { problems.push(`${id}: ${msg}`); };

function readGlb(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546C67) throw new Error('not a glb');
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8, binLen = buf.readUInt32LE(20 + jsonLen);
  return { json, bin: buf.subarray(binStart, binStart + binLen) };
}
const nodeMatrix = (n) => n.matrix ? n.matrix : composeTRS(n.translation, n.rotation, n.scale);

// spec tables (docs/spec/unity-parity.md sections 1.5, 2)
const SOFTNESS = { basalt: 3, snowfield: 4, black: 4, ruinsO: 2.4, ruinsS: 2.4, ruinsF: 4.5, rainforest: 2.6, forest: 2.4, cyber: 2.6, lab: 3.2, station: 1.1 };
const FIT = { cave: [[0, 1.162, 0], 2.05], rainforest: [[0, 0.962, 0], 1.95], forest: [[0, 0.912, 0], 1.9] };
const LIGHTS = { coast: 0, cave: 8, cforest: 7, deep: 6, lab: 7, uwcave: 2, cavelake: 5, cyber: 8, alienS: 2, alienM: 5, alienD: 7, mine: 4, lava: 4, ruinsS: 1, station: 6 };
const TRANSMISSIVE = { glacier: 23, basalt: 51, snowfield: 2, lab: 3, mine: 2, station: 5, ruinsS: 1 };
const HDR = ['deep', 'cavelake', 'ruinsS', 'mine', 'lab', 'lava', 'station'];

let ok = 0;
for (const b of BIOMES) {
  const dir = path.join(outDir, b.id);
  const glbFile = path.join(dir, `${b.id}.glb`), metaFile = path.join(dir, 'scene.json');
  if (!fs.existsSync(glbFile) || !fs.existsSync(metaFile)) { fail(b.id, 'glb or scene.json missing'); continue; }
  const before = problems.length;
  let g, meta;
  try { g = readGlb(glbFile); meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch (e) { fail(b.id, `unreadable: ${e.message}`); continue; }
  const j = g.json;
  if (!(j.meshes && j.meshes.length > 0)) fail(b.id, 'mesh count 0');
  if (!(j.nodes && j.nodes.length > 0)) fail(b.id, 'node count 0');
  if (meta.schemaVersion !== 2) fail(b.id, `schemaVersion ${meta.schemaVersion}`);
  for (const k of ['camera', 'environment', 'shadow', 'lights', 'params', 'palette', 'animated', 'customDraws', 'sidecar', 'tap']) if (meta[k] === undefined) fail(b.id, `scene.json missing ${k}`);
  if (meta.captureErrors && meta.captureErrors.length) fail(b.id, `hook errors: ${meta.captureErrors.join('; ')}`);

  // structure: names, accessors, indices
  const seen = new Set();
  for (const n of j.nodes) {
    if (!/^(item|anim|floor|custom):.+/.test(n.name)) fail(b.id, `bad node name ${n.name}`);
    if (seen.has(n.name)) fail(b.id, `duplicate node name ${n.name}`);
    seen.add(n.name);
    if (!n.extras || n.extras.role === undefined || n.extras.key === undefined) fail(b.id, `node ${n.name} lacks extras`);
    else if (n.name !== `${n.extras.role}:${n.extras.key}` && !n.name.startsWith(`${n.extras.role}:${n.extras.key}~`)) fail(b.id, `node name ${n.name} != role:key`);
  }
  let hasColor = false;
  for (const m of j.meshes) for (const p of m.primitives) {
    const pos = j.accessors[p.attributes.POSITION], idx = j.accessors[p.indices];
    if (p.attributes.COLOR_0 !== undefined) hasColor = true;
    for (const acc of [pos, idx]) { const bv = j.bufferViews[acc.bufferView]; if (bv.byteOffset + bv.byteLength > g.bin.byteLength) fail(b.id, 'accessor out of buffer'); }
    const bv = j.bufferViews[idx.bufferView];
    const ia = new Uint32Array(g.bin.buffer, g.bin.byteOffset + bv.byteOffset, idx.count);
    let mx = 0; for (let i = 0; i < ia.length; i++) if (ia[i] > mx) mx = ia[i];
    if (mx >= pos.count) fail(b.id, `index ${mx} >= vertex count ${pos.count}`);
  }
  if (!hasColor) fail(b.id, 'no COLOR_0 anywhere');
  if (j.materials.some((m) => m.pbrMetallicRoughness.baseColorFactor[3] !== 1)) fail(b.id, 'baseColorFactor.a != 1');
  if (!j.nodes.some((n) => n.extras.role === 'floor') && b.id !== 'station') fail(b.id, 'no floor node');

  // emissive > 1 survives
  const maxHdr = Math.max(0, ...j.materials.map((m) => Math.max(...m.extras.emissiveHDR)));
  if (HDR.includes(b.id) && !(maxHdr > 1)) fail(b.id, `emissive HDR > 1 expected, max ${maxHdr}`);

  // spec tables
  if (meta.camera.fov !== 30 || meta.camera.yaw !== 0.62) fail(b.id, 'camera fov/yaw');
  if (Math.abs(meta.shadow.softness - (SOFTNESS[b.id] ?? 2.2)) > 1e-6) fail(b.id, `shadow softness ${meta.shadow.softness}`);
  if (b.id === 'station' ? Math.abs(meta.shadow.transmissiveStrength - 0.85) > 1e-6 : Math.abs(meta.shadow.transmissiveStrength - 0.35) > 1e-6) fail(b.id, `transmissiveStrength ${meta.shadow.transmissiveStrength}`);
  if (FIT[b.id]) { const f = FIT[b.id]; if (!meta.shadow.hasFit || meta.shadow.fitRadius !== f[1] || f[0].some((v, i) => Math.abs(v - meta.shadow.fitCenter[i]) > 1e-6)) fail(b.id, 'shadow fit'); } else if (meta.shadow.hasFit) fail(b.id, 'unexpected shadow fit');
  if (b.id in LIGHTS && meta.lights.length !== LIGHTS[b.id]) fail(b.id, `lights ${meta.lights.length} != ${LIGHTS[b.id]}`);
  if (b.id in TRANSMISSIVE) { const n = j.nodes.filter((x) => x.extras.transmissive).length; if (n !== TRANSMISSIVE[b.id]) fail(b.id, `transmissive nodes ${n} != ${TRANSMISSIVE[b.id]}`); }
  if (meta.sidecar.entries.length) {
    const bin = path.join(dir, meta.sidecar.file);
    if (!fs.existsSync(bin) || fs.statSync(bin).size !== meta.sidecar.bytes) fail(b.id, 'sidecar file missing or wrong size');
  }
  if (problems.length === before) ok++;
}

// rotation: every item with >= 2 non-zero Euler angles must equal E.mat4.trs
for (const id of ['coast', 'island', 'resort', 'glacier']) {
  const b = BIOMES.find((x) => x.id === id);
  const metaFile = path.join(outDir, id, `${id}.glb`);
  if (!fs.existsSync(metaFile)) continue;
  const { json } = readGlb(metaFile);
  const run = await loadBiome(E, protoDir, b);
  const byIndex = new Map(json.nodes.filter((n) => n.extras.itemIndex >= 0).map((n) => [n.extras.itemIndex, n]));
  let tested = 0;
  run.scene.items.forEach((it, i) => {
    if (it.matrix || it.rotation.filter((v) => v !== 0).length < 2) return;
    const n = byIndex.get(i);
    if (!n) return;
    const want = E.mat4.trs(it.position, it.rotation, it.scale);
    const got = nodeMatrix(n);
    // anim items were rotated by update after the snapshot in the live scene; compare only the static ones here
    if (n.extras.role === 'anim') return;
    tested++;
    for (let k = 0; k < 16; k++) if (Math.abs(want[k] - got[k]) > 1e-4) { fail(id, `item ${i} matrix[${k}] ${got[k]} != ${want[k]}`); break; }
  });
  console.log(`[rot] ${id}: ${tested} multi-axis items match E.mat4.trs`);
  if (id === 'coast' && tested === 0) fail(id, 'no multi-axis item found to verify rotation');
}

console.log(`\n${ok}/${BIOMES.length} biomes OK`);
if (problems.length) { console.error(problems.map((p) => '  FAIL ' + p).join('\n')); process.exit(1); }
