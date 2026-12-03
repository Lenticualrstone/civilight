#!/usr/bin/env node
/**
 * Prints the update survey (what scene.update animates) for the 32 biomes: the "Upd" and "Passes" columns of
 * docs/spec/unity-parity.md section 2. With an outDir that already holds scene.json files it also (re)writes
 * their `animated` / `animatedDetail` keys (extract-biomes.mjs writes them too, so this is only needed to refresh).
 *
 *   node tools/scene-extractor/survey.mjs <protoDir> [outDir] [biomeId]
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { installBrowserGlobals } from './lib/mock.mjs';
import { BIOMES, loadBiome } from './lib/biomes.mjs';
import { runSurvey } from './lib/survey.mjs';

installBrowserGlobals();
const [protoDir = path.resolve('wt/093-c/design/3d-prototype'), outDir = '', filter = ''] = process.argv.slice(2);
const E = await import(pathToFileURL(path.join(protoDir, 'engine.js')).href);

console.log('id          items  moved  matAnim  lightsAnim/lights  spawned  env  hooks(O T S)  update-error');
let failed = 0;
for (const b of BIOMES.filter((x) => !filter || x.id === filter)) {
  try {
    const { engine, scene, handle } = await loadBiome(E, protoDir, b);
    const items = scene.items.slice();
    const sv = runSurvey(engine, scene);
    const hk = ['onOpaque', 'onTransparent', 'onShadow'].map((h) => (typeof scene[h] === 'function' ? 'x' : '-')).join(' ');
    console.log(`${b.id.padEnd(11)} ${String(items.length).padStart(5)} ${String(sv.moved.size).padStart(6)} ${String(sv.matAnim.size).padStart(8)} ` +
      `${String(sv.litAnim.size).padStart(8)}/${String(sv.startLights).padEnd(8)} ${String(sv.spawned).padStart(7)}  ${sv.envAnimated ? 'y' : '-'}   ${hk.padEnd(12)}  ${sv.error}`);
    const file = outDir && path.join(outDir, b.id, 'scene.json');
    if (file && fs.existsSync(file)) {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      const idx = new Set([...sv.moved, ...sv.matAnim].map((it) => items.indexOf(it)));
      const hit = (j.nodeIndex || []).filter((n) => idx.has(n.itemIndex));
      const stale = hit.some((n) => n.role !== 'anim' && n.role !== 'floor') || (j.nodeIndex || []).some((n) => n.role === 'anim' && !idx.has(n.itemIndex));
      if (stale) console.warn(`  ! ${b.id}: glb roles disagree with this survey, re-run extract-biomes.mjs`);
      j.animated = hit.filter((n) => n.role === 'anim').map((n) => n.name);
      j.animatedDetail = { ...(j.animatedDetail || {}), lights: [...sv.litAnim].map((l) => sv.lightIndex(l)).sort((a, c) => a - c), environment: sv.envAnimated };
      fs.writeFileSync(file, JSON.stringify(j, null, 2));
    }
    if (handle && typeof handle.dispose === 'function') { try { handle.dispose(); } catch {} }
  } catch (err) { failed++; console.error(`[FAIL] ${b.id}: ${err.message}`); }
}
if (failed) process.exit(1);
