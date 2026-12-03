#!/usr/bin/env node
/**
 * Civilight 0.10.0 — Headless WebGPU scene -> glTF 2.0 (.glb) + scene.json v2 (+ optional .data.bin) extractor.
 *
 *   node tools/scene-extractor/extract-biomes.mjs <protoDir> <outDir> [biomeId]
 *
 * Runs the 32 biome factories from <protoDir>/scenes/*.js in plain Node against a mock WebGPU engine and writes
 *   <outDir>/<id>/<id>.glb         every engine item, plus geometry the biome only draws in custom passes (role custom)
 *   <outDir>/<id>/scene.json       schema v2, see SCHEMA.md
 *   <outDir>/<id>/<id>.data.bin    sidecar blobs (only when the scene wrote sim/bake textures or storage buffers)
 *   <outDir>/biomes-manifest.json  catalog
 * Optional per-biome hooks live in adapters/<id>.mjs. No npm dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { installBrowserGlobals } from './lib/mock.mjs';
import { BIOMES, loadBiome } from './lib/biomes.mjs';
import { readViewer } from './lib/viewer.mjs';
import { replayHooks, decodeDraws } from './lib/capture.mjs';
import { runSurvey } from './lib/survey.mjs';
import { buildGlb } from './lib/glb.mjs';
import { SidecarWriter, collectDeviceData } from './lib/sidecar.mjs';
import { buildCamera, buildEnvironment, buildShadow, buildLights, buildParams, buildPalette } from './lib/scenemeta.mjs';
import { normScale, round } from './lib/util.mjs';

installBrowserGlobals();
export { BIOMES };

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_VERSION = 2;
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(Array.isArray(v) || ArrayBuffer.isView(v) ? Array.from(v) : v)));

async function loadAdapter(id) {
  const file = path.join(HERE, 'adapters', `${id}.mjs`);
  if (!fs.existsSync(file)) return null;
  return (await import(pathToFileURL(file).href)).default || null;
}

/** Deep-ish copy of everything an item exports, taken before scene.update runs. */
function snapshotItems(scene) {
  return scene.items.map((it, index) => ({
    item: it, index, mesh: it.mesh, material: { ...it.material },
    position: clone(it.position), rotation: clone(it.rotation), scale: normScale(it.scale), matrix: it.matrix ? Array.from(it.matrix) : null,
    visible: it.visible !== false,
  }));
}

const isFloor = (s) => {
  const bb = s.mesh && s.mesh.bounds;
  return s.material.castShadow === false && bb && ((bb.max[0] - bb.min[0]) > 40 || (bb.max[2] - bb.min[2]) > 40);
};

async function extractBiome(E, protoDir, b, viewer, outDir) {
  const t0 = Date.now();
  if (viewer && viewer.biomes[b.id]) {              // viewer.html is the reference host: its camera / tap / hint / options win
    const v = viewer.biomes[b.id];
    for (const k of ['lift', 'pitch', 'dist', 'tap', 'tapType', 'hint']) if (v[k] !== undefined) b[k] = v[k];
    if (v.opts) b.opts = v.opts;
  }
  const adapter = await loadAdapter(b.id);
  const run = await loadBiome(E, protoDir, b);
  const { mod, engine, scene, handle, opts } = run;
  const dims = mod[b.dims] || null;
  const camera = buildCamera(b, dims);

  // 1. state at frame 0
  const snap = snapshotItems(scene);
  const environment = buildEnvironment(E, scene.env);
  const shadow = buildShadow(scene.shadow);
  const lights = buildLights(E, scene.lights);
  const hooks = { update: typeof scene.update === 'function', onOpaque: typeof scene.onOpaque === 'function', onTransparent: typeof scene.onTransparent === 'function', onShadow: typeof scene.onShadow === 'function' };

  // 2. custom-pass geometry + everything the scene wrote to the GPU that is not a mesh
  const t = camera.targetY, cp = Math.cos(camera.pitch);
  const eye = [cp * Math.sin(camera.yaw) * camera.distance, t + Math.sin(camera.pitch) * camera.distance, cp * Math.cos(camera.yaw) * camera.distance];
  const replay = replayHooks(E, engine, scene, { eye, target: [0, t, 0], fov: camera.fov });
  const { log: customDraws, meshes: customMeshes } = decodeDraws(replay.draws);
  const sidecar = new SidecarWriter();
  collectDeviceData(engine.device, sidecar);

  // 3. what update() animates
  const survey = runSurvey(engine, scene);
  const movedItems = new Map(snap.map((s) => [s.item, s]));

  // 4. node specs
  const ctx = { E, b, mod, engine, scene, handle, opts, snap, camera, sidecar, protoDir, survey };
  const nodeSpecs = [];
  const used = new Set();
  const uniqueKey = (role, key) => { let k = key, n = 2; while (used.has(`${role}:${k}`)) k = `${key}~${n++}`; used.add(`${role}:${k}`); return k; };
  let hiddenSkipped = 0;
  const animatedNames = [], movedNames = [], materialNames = [];
  for (const s of snap) {
    const moved = survey.moved.has(s.item), matAnim = survey.matAnim.has(s.item);
    const floor = isFloor(s);
    const anim = !floor && (moved || matAnim);
    if (!s.visible) hiddenSkipped++;
    const role = floor ? 'floor' : anim ? 'anim' : 'item';
    let key = floor ? 'floor' : String(s.index), extras = {};
    const custom = adapter && adapter.keyFor && adapter.keyFor(s, { ...ctx, role });
    if (custom) { if (typeof custom === 'string') key = custom; else { key = custom.key || key; extras = custom.extras || {}; } }
    key = uniqueKey(role, key);
    const name = `${role}:${key}`;
    if (anim) { extras = { ...extras, animKind: moved && matAnim ? 'both' : moved ? 'move' : 'material' }; animatedNames.push(name); if (moved) movedNames.push(name); if (matAnim) materialNames.push(name); }
    nodeSpecs.push({ name, role, key, itemIndex: s.index, mesh: s.mesh, material: s.material, position: s.position, rotation: s.rotation, scale: s.scale, matrix: s.matrix, visible: s.visible, transmissive: (s.material.transmission || 0) > 0, extras });
  }

  const have = new Set(nodeSpecs.filter((n) => n.visible).map((n) => n.mesh));
  const customCounts = {};
  for (const c of customMeshes) {
    if (have.has(c.mesh)) { c.entry.skip = 'already-an-item'; continue; }
    const tail = (c.label || 'draw').split('-').pop() || 'draw';
    let key = adapter && adapter.customKey ? adapter.customKey(c, ctx) : '';
    if (!key) { customCounts[tail] = (customCounts[tail] || 0) + 1; key = customCounts[tail] > 1 ? `${tail}:${customCounts[tail] - 1}` : tail; }
    key = uniqueKey('custom', key);
    const extras = { pass: c.pass, blend: c.blend, pipeline: c.label, drawOrder: c.entry.order, kindGuess: c.kindGuess, standIn: c.standIn, instanced: c.instanced ? c.instanced.count : 0, layout: c.layoutFormats };
    if (c.instanced && c.instanced.buffer && c.instanced.buffer._bytes) {
      const e = sidecar.add(`instances:${key}`, c.instanced.buffer._bytes, { kind: 'instances', stride: (c.instanced.layout && c.instanced.layout.arrayStride) || 0, elementType: 'float32' });
      if (e) extras.instanceData = e.name;
    }
    c.entry.exported = `custom:${key}`;
    nodeSpecs.push({
      name: `custom:${key}`, role: 'custom', key, itemIndex: -1, mesh: c.mesh, visible: true, transmissive: false, extras,
      material: { name: `custom_${tail}`, color: '#FFFFFF', roughness: 0.8, metal: 0, vertexColors: true, castShadow: c.pass === 'opaque', receiveShadow: true, doubleSided: c.doubleSided },
    });
    have.add(c.mesh);
  }
  if (adapter && adapter.customs) {
    for (const c of (await adapter.customs(ctx)) || []) {
      const key = uniqueKey(c.role || 'custom', c.key);
      nodeSpecs.push({ visible: true, transmissive: false, itemIndex: -1, ...c, key, role: c.role || 'custom', name: `${c.role || 'custom'}:${key}`, extras: { source: 'adapter', ...(c.extras || {}) } });
    }
  }
  if (adapter && adapter.sidecar) await adapter.sidecar(ctx, sidecar);

  // meshes the scene uploaded but no draw/item ever referenced: listed, never exported as white items
  const exported = new Set(nodeSpecs.map((n) => n.mesh));
  const uncaptured = engine.uploadedList.filter((m) => !exported.has(m) && m.positions && m.indices && m.indices.length)
    .map((m) => ({ vertices: m.positions.length / 3, triangles: Math.floor(m.indices.length / 3) }));

  // 5. write
  const { glb, stats } = buildGlb(nodeSpecs, E);
  const biomeDir = path.join(outDir, b.id);
  fs.mkdirSync(biomeDir, { recursive: true });
  fs.writeFileSync(path.join(biomeDir, `${b.id}.glb`), glb);
  const sc = sidecar.finish(`${b.id}.data.bin`);
  const binPath = path.join(biomeDir, `${b.id}.data.bin`);
  if (sc.bin) fs.writeFileSync(binPath, sc.bin); else if (fs.existsSync(binPath)) fs.rmSync(binPath);

  const palette = buildPalette(E, mod, b.id, viewer && viewer.NO_PALETTE);
  const sceneMeta = {
    schemaVersion: SCHEMA_VERSION, extractor: 'civilight-scene-extractor-0.10.0',
    id: b.id, label: b.label, category: b.category, cube: b.cube,
    hint: b.hint || '끌기 · 돌리기 / 두 손가락 · 확대',
    tap: !!b.tap, tapType: b.tapType || (b.tap ? 'pointerdown' : ''),
    camera, dims, environment, shadow, lights,
    params: buildParams(viewer && viewer.OPTS, b.id), palette,
    animated: animatedNames,
    nodeIndex: nodeSpecs.filter((n) => n.itemIndex >= 0).map((n) => ({ name: n.name, role: n.role, itemIndex: n.itemIndex })),
    animatedDetail: {
      moved: movedNames, materials: materialNames, lights: [...survey.litAnim].map((l) => survey.lightIndex(l)).sort((a, c) => a - c),
      environment: survey.envAnimated, shadow: survey.shadowAnimated, spawnedItems: survey.spawned, removedItems: survey.removed,
      frames: survey.frames, dt: round(survey.dt), updateError: survey.error,
    },
    hooks, hasCustomOpaquePass: hooks.onOpaque, hasCustomTransparentPass: hooks.onTransparent,
    customDraws, captureErrors: replay.errors, uncaptured, hiddenItems: hiddenSkipped,
    sidecar: sc.descriptor,
    adapter: { used: !!adapter, meta: adapter && adapter.meta ? await adapter.meta(ctx) : {} },
    stats: { ...stats, glbBytes: glb.byteLength, sidecarBytes: sc.bin ? sc.bin.byteLength : 0 },
  };
  fs.writeFileSync(path.join(biomeDir, 'scene.json'), JSON.stringify(sceneMeta, null, 2));
  if (handle && typeof handle.dispose === 'function') { try { handle.dispose(); } catch {} }

  const ms = Date.now() - t0;
  console.log(
    `[OK] ${b.id.padEnd(11)} nodes=${String(stats.nodes).padStart(4)} (${Object.entries(stats.roles).map(([r, n]) => `${r}:${n}`).join(' ')}) ` +
    `verts=${String(stats.vertices).padStart(7)} glb=${(glb.byteLength / 1024).toFixed(0).padStart(6)}KB data=${sc.bin ? (sc.bin.byteLength / 1024).toFixed(0) : 0}KB ` +
    `anim=${animatedNames.length} lights~${sceneMeta.animatedDetail.lights.length} ${replay.errors.length ? `HOOK-ERR(${replay.errors.length}) ` : ''}${ms}ms`,
  );
  return {
    manifest: {
      id: b.id, label: b.label, category: b.category, cube: b.cube, schemaVersion: SCHEMA_VERSION,
      glb: `${b.id}/${b.id}.glb`, meta: `${b.id}/scene.json`, data: sc.bin ? `${b.id}/${b.id}.data.bin` : '',
      glbBytes: glb.byteLength, sidecarBytes: sc.bin ? sc.bin.byteLength : 0, vertices: stats.vertices, triangles: stats.triangles, nodes: stats.nodes,
      animated: animatedNames.length, skyTop: environment.skyTop, skyHorizon: environment.skyHorizon,
    },
    errors: replay.errors,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const protoDir = args[0] || path.resolve('wt/093-c/design/3d-prototype');
  const outDir = args[1] || path.resolve('civilight-unity/Assets/Resources/Biomes');
  const filterArg = args[2];
  const E = await import(pathToFileURL(path.join(protoDir, 'engine.js')).href);
  const viewer = readViewer(protoDir);
  fs.mkdirSync(outDir, { recursive: true });
  const targets = filterArg ? BIOMES.filter((b) => b.id === filterArg) : BIOMES;
  if (targets.length === 0) { console.error(`Unknown biome filter: ${filterArg}`); process.exit(1); }
  const manifest = [];
  let failed = 0, hookErrors = 0;
  for (const b of targets) {
    try {
      const r = await extractBiome(E, protoDir, { ...b }, viewer, outDir);
      manifest.push(r.manifest);
      if (r.errors.length) { hookErrors++; for (const e of r.errors) console.warn(`  [hook] ${b.id}: ${e}`); }
    } catch (err) {
      failed++;
      console.error(`[FAIL] ${b.id}: ${err.stack || err.message}`);
    }
  }
  if (!filterArg) fs.writeFileSync(path.join(outDir, 'biomes-manifest.json'), JSON.stringify({ version: '0.10.0', schemaVersion: SCHEMA_VERSION, count: manifest.length, biomes: manifest }, null, 2));
  console.log(`\nDone: ${manifest.length}/${targets.length} extracted, ${failed} failed, ${hookErrors} with hook errors.`);
  if (failed > 0) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
