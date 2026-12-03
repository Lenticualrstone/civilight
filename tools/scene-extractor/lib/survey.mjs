/**
 * Update survey: runs scene.update for N frames against the mock and reports which items move, which
 * materials animate, which lights animate (compared by object identity against the state at frame 0).
 * Shared by extract-biomes.mjs (roles + `animated` keys) and survey.mjs (CLI table).
 */
import { normScale } from './util.mjs';

const num = (a, b) => {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a));
  return false;
};
function sameVal(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (typeof a === 'object' || typeof b === 'object') {
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (ArrayBuffer.isView(a) || Array.isArray(a)) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (!sameVal(a[i], b[i])) return false;
      return true;
    }
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => sameVal(a[k], b[k]));
  }
  return num(a, b);
}
const clone = (v) => {
  if (Array.isArray(v)) return v.map(clone);
  if (ArrayBuffer.isView(v)) return Array.from(v);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x !== 'function').map(([k, x]) => [k, clone(x)]));
  return v;
};
const itemState = (it) => ({
  position: clone(it.position), rotation: clone(it.rotation), scale: normScale(it.scale), matrix: it.matrix ? Array.from(it.matrix) : null,
  visible: it.visible !== false, mesh: it.mesh,
});
const LIGHT_KEYS = ['type', 'position', 'end', 'color', 'intensity', 'radius', 'size', 'haze', 'hazeRadius', 'visible'];
const lightState = (l) => Object.fromEntries(LIGHT_KEYS.map((k) => [k, clone(l[k])]));

export function runSurvey(engine, scene, { frames = 240, dt = 1 / 30, every = 6 } = {}) {
  const items0 = new Map(), mat0 = new Map(), lights0 = new Map();
  for (const it of scene.items) { items0.set(it, itemState(it)); mat0.set(it, clone(it.material)); }
  for (const l of scene.lights) lights0.set(l, lightState(l));
  const env0 = clone(scene.env), shadow0 = clone(scene.shadow);
  const startCount = scene.items.length, startLights = scene.lights.length;
  const moved = new Set(), matAnim = new Set(), litAnim = new Set();
  let envAnimated = false, shadowAnimated = false, error = '';
  const maxItems = new Set(scene.items);
  if (typeof scene.update === 'function') {
    try {
      for (let f = 1; f <= frames; f++) {
        engine.time += Math.min(0.1, dt);
        scene.update(engine.time, Math.min(0.1, dt));
        if (f % every && f !== frames) continue;
        for (const it of scene.items) maxItems.add(it);
        for (const [it, s0] of items0) {
          if (moved.has(it)) continue;
          if (!sameVal(itemState(it), s0)) moved.add(it);
        }
        for (const [it, m0] of mat0) {
          if (matAnim.has(it)) continue;
          if (!sameVal(clone(it.material), m0)) matAnim.add(it);
        }
        for (const [l, s0] of lights0) {
          if (litAnim.has(l)) continue;
          if (!sameVal(lightState(l), s0)) litAnim.add(l);
        }
        if (!envAnimated && !sameVal(clone(scene.env), env0)) envAnimated = true;
        if (!shadowAnimated && !sameVal(clone(scene.shadow), shadow0)) shadowAnimated = true;
      }
    } catch (err) { error = err.message; }
  }
  const spawned = [...maxItems].filter((it) => !items0.has(it));
  const removed = [...items0.keys()].filter((it) => !scene.items.includes(it));
  return {
    hasUpdate: typeof scene.update === 'function', frames, dt, error,
    moved, matAnim, litAnim, envAnimated, shadowAnimated,
    spawned: spawned.length, removed: removed.length,
    lightIndex: (l) => [...lights0.keys()].indexOf(l),
    startCount, startLights, lights: [...lights0.keys()],
  };
}
