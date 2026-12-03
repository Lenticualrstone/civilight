// Civilight 3D host (0.11.0): the web prototype engine inside the app's WebView.
//
// The app sends the same JSON commands Unity's CivilightDirector took (UnityBridgeProtocol.kt):
//   setHero · clearHero · setGridSlots · setTune · setBackground · clearBackground · pointer · deviceTilt
//   setPaused · clear · requestSnapshot
// through window.civ.dispatch(json), and hears back through CivBridge.post(eventName, json):
//   OnReady · OnHeroLoaded · OnError
// Scenes, cameras and options come from the prototype viewer (design/3d-prototype/viewer.html), so a block looks
// exactly like the design boards.
import * as E from './engine.js';

// id → prototype scene (viewer.html BIOMES; same ids as BiomeCatalog.kt)
const BIOMES = [
  { id: 'coast', file: 'coast', fn: 'createCoast', dims: 'COAST_DIMS', lift: 0.22, pitch: 0.50, dist: 7.2 },
  { id: 'cave', file: 'crystal-cave', fn: 'createCrystalCave', dims: 'CAVE_DIMS', lift: 1.10, pitch: 0.20, dist: 8.6, tap: true },
  { id: 'island', file: 'island', fn: 'createIsland', dims: 'ISLAND_DIMS', lift: 0.30, pitch: 0.50, dist: 7.2 },
  { id: 'mountains', file: 'mountains', fn: 'createMountains', dims: 'MOUNTAIN_DIMS', lift: 0.50, pitch: 0.50, dist: 7.2 },
  { id: 'river', file: 'river', fn: 'createRiver', dims: 'RIVER_DIMS', lift: 0.22, pitch: 0.50, dist: 7.2 },
  { id: 'resort', file: 'resort', fn: 'createResort', dims: 'RESORT_DIMS', lift: 0.34, pitch: 0.50, dist: 7.2 },
  { id: 'glacier', file: 'glacier', fn: 'createGlacier', dims: 'GLACIER_DIMS', lift: 0.30, pitch: 0.50, dist: 7.2 },
  { id: 'snowfield', file: 'snowfield', fn: 'createSnowfield', dims: 'SNOWFIELD_DIMS', lift: 0.30, pitch: 0.50, dist: 7.2 },
  { id: 'aquarium', file: 'aquarium', fn: 'createAquarium', dims: 'AQUARIUM_DIMS', lift: 1.15, pitch: 0.38, dist: 10.2 },
  { id: 'deep', file: 'deep-sea', fn: 'createDeepSea', dims: 'DEEP_SEA_DIMS', lift: 1.15, pitch: 0.38, dist: 10.2 },
  { id: 'gold', file: 'desert-gold', fn: 'createDesertGold', dims: 'DESERT_GOLD_DIMS', lift: 0.26, pitch: 0.50, dist: 7.2 },
  { id: 'black', file: 'desert-black', fn: 'createBlackDesert', dims: 'BLACK_DESERT_DIMS', lift: 0.30, pitch: 0.50, dist: 7.2 },
  { id: 'basalt', file: 'basalt-cliffs', fn: 'createBasaltCliffs', dims: 'BASALT_DIMS', lift: 0.55, pitch: 0.36, dist: 7.4 },
  { id: 'cforest', file: 'crystal-forest', fn: 'createCrystalForest', dims: 'CRYSTAL_FOREST_DIMS', lift: 0.68, pitch: 0.38, dist: 7.4, tap: true },
  { id: 'coral', file: 'coral-reef', fn: 'createCoralReef', dims: 'CORAL_REEF_DIMS', lift: 0.95, pitch: 0.36, dist: 8.6 },
  { id: 'ruinsO', file: 'ruins', fn: 'createRuins', dims: 'RUINS_DIMS', lift: 0.72, pitch: 0.50, dist: 7.4, opts: { kind: 'overgrown' } },
  { id: 'ruinsF', file: 'ruins', fn: 'createRuins', dims: 'RUINS_DIMS', lift: 0.74, pitch: 0.52, dist: 7.4, opts: { kind: 'flooded' } },
  { id: 'ruinsS', file: 'ruins', fn: 'createRuins', dims: 'RUINS_DIMS', lift: 0.78, pitch: 0.46, dist: 7.6, opts: { kind: 'supernatural' } },
  { id: 'rainforest', file: 'rainforest', fn: 'createRainforest', dims: 'RAINFOREST_DIMS', lift: 0.90, pitch: 0.44, dist: 7.6 },
  { id: 'forest', file: 'forest', fn: 'createForest', dims: 'FOREST_DIMS', lift: 0.78, pitch: 0.44, dist: 7.6 },
  { id: 'lab', file: 'lab', fn: 'createLab', dims: 'LAB_DIMS', lift: 0.33, pitch: 0.52, dist: 6.6 },
  { id: 'uwcave', file: 'underwater-cave', fn: 'createUnderwaterCave', dims: 'UNDERWATER_CAVE_DIMS', lift: 1.00, pitch: 0.34, dist: 8.2 },
  { id: 'cavelake', file: 'cave-lake', fn: 'createCaveLake', dims: 'CAVE_LAKE_DIMS', lift: 1.00, pitch: 0.13, dist: 8.4 },
  { id: 'cyber', file: 'cyber-city', fn: 'createCyberCity', dims: 'CYBER_CITY_DIMS', lift: 0.90, pitch: 0.42, dist: 6.6 },
  { id: 'alienS', file: 'alien-ocean', fn: 'createAlienOcean', dims: 'ALIEN_OCEAN_DIMS', lift: 0.98, pitch: 0.36, dist: 8.6, opts: { kind: 'shallow' } },
  { id: 'alienM', file: 'alien-ocean', fn: 'createAlienOcean', dims: 'ALIEN_OCEAN_DIMS', lift: 1.02, pitch: 0.32, dist: 8.8, opts: { kind: 'mid' } },
  { id: 'alienD', file: 'alien-ocean', fn: 'createAlienOcean', dims: 'ALIEN_OCEAN_DIMS', lift: 1.00, pitch: 0.24, dist: 9.0, opts: { kind: 'deep', creaturePhase: 14 } },
  { id: 'mine', file: 'mine', fn: 'createMine', dims: 'MINE_DIMS', lift: 1.00, pitch: 0.17, dist: 8.8 },
  { id: 'lava', file: 'lava-field', fn: 'createLavaField', dims: 'LAVA_DIMS', lift: 0.30, pitch: 0.50, dist: 7.2 },
  { id: 'mesa', file: 'mesa-canyon', fn: 'createMesaCanyon', dims: 'MESA_DIMS', lift: 0.45, pitch: 0.46, dist: 6.7, tap: true, tapType: 'tap' },
  { id: 'trav', file: 'travertine', fn: 'createTravertine', dims: 'TRAVERTINE_DIMS', lift: 0.45, pitch: 0.44, dist: 6.7 },
  { id: 'station', file: 'space-station', fn: 'createSpaceStation', dims: 'SPACE_STATION_DIMS', lift: 1.10, pitch: 0.36, dist: 6.8 },
];
const BY_ID = new Map(BIOMES.map((b) => [b.id, b]));
const NO_PALETTE = new Set(['ruinsO', 'ruinsF', 'ruinsS', 'lab', 'cyber']);   // viewer.html: no colour sheet
const DEFAULT_YAW = 0.62;
const REBUILD_DELAY_MS = 450;
const MAX_SLOTS = 6;   // a slider moving a scene option rebuilds the scene once it rests

// ───────────── bridge ─────────────
function post(event, payload = {}) {
  try { window.CivBridge?.post(event, JSON.stringify(payload)); } catch (err) { console.warn('post', event, err); }
}
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

let manifest = {};   // biome-tune.json: which params are on / off switches
try { manifest = (await (await fetch('/biome-tune.json')).json()).biomes || {}; } catch { manifest = {}; }

const canvas = document.getElementById('gl');
const engine = await E.createEngine(canvas, { background: '#0B0C0E', fallbackParent: document.createElement('div') });
if (!engine) {
  post('OnError', { message: 'WebGPU 없음', fatal: true });
  throw new Error('no WebGPU');
}
// a lost device or a frame error stops the engine for good: tell the app so it shows the 2D cards again
const watchdog = setInterval(() => {
  if (!engine._stop) return;
  clearInterval(watchdog);
  post('OnError', { message: (window.__gpuErrors?.slice(-1)[0]?.message) || 'GPU 멈춤', fatal: true });
}, 1000);

// Every mesh a scene uploads (items, and meshes water / sand hooks upload while drawing) is freed with the scene.
const owned = new Map();   // scene -> Set<mesh>
let uploading = null;
{
  const up = engine._upload, rv = engine._renderViewport;
  engine._upload = function (mesh) {
    if (uploading) { let s = owned.get(uploading); if (!s) owned.set(uploading, s = new Set()); s.add(mesh); }
    return up.call(this, mesh);
  };
  engine._renderViewport = function (enc, vp, dt) { uploading = vp.scene; try { return rv.call(this, enc, vp, dt); } finally { uploading = null; } };
}

// ───────────── tune (docs/spec/biome-tune.md) ─────────────
const emptyTune = () => ({ params: {}, water: null, light: null, sky: null });
const normTune = (t) => ({ ...emptyTune(), ...(t || {}), params: { ...((t && t.params) || {}) } });
/** What needs a rebuild: scene options and the water palette. Sky and light are applied live. */
const rebuildKey = (t) => JSON.stringify([Object.entries(t.params).sort(), t.water || null]);

function optsOf(b, mod, tune) {
  const o = { ...(b.opts || {}) };
  const spec = manifest[b.id];
  for (const [k, v] of Object.entries(tune.params)) {
    const p = spec?.params?.find((x) => x.key === k);
    o[k] = p?.isBool ? v >= 0.5 : v;
  }
  if (tune.water && !NO_PALETTE.has(b.id)) {
    const pname = Object.keys(mod).find((k) => /_PALETTE$/.test(k));
    if (pname && mod[pname] && 'water' in mod[pname]) o.palette = { water: tune.water };
  }
  return o;
}

function applyLive(inst, tune) {
  const env = { ...inst.envBase };
  if (tune.sky) env.skyTop = tune.sky;
  const f = tune.light ? E.color(tune.light) : null;
  if (f) { const s = E.color(inst.envBase.sunColor ?? '#FFF4E6'); env.sunColor = [s[0] * f[0], s[1] * f[1], s[2] * f[2]]; }
  inst.scene.setEnvironment(env);
  inst.scene.lights.forEach((l, i) => {
    const base = inst.lightsBase[i];
    if (base === undefined) return;
    const c = E.color(base);
    l.set({ color: f ? [c[0] * f[0], c[1] * f[1], c[2] * f[2]] : base });
  });
}

// ───────────── scene instances ─────────────
const mods = {};
const loadMod = (file) => (mods[file] ||= import(`./scenes/${file}.js`));

/** Builds one biome scene. `forCard`: the wide flat floor goes, so the block stands on the shared sky. */
async function buildScene(b, tune, forCard) {
  const mod = await loadMod(b.file);
  await nextFrame();   // let the app's frame go out before the heavy build
  const scene = engine.createScene();
  let obj;
  uploading = scene;
  try { obj = mod[b.fn](engine, scene, optsOf(b, mod, tune)); }
  finally { uploading = null; }
  if (forCard) {
    for (const it of scene.items) {
      const bb = it.mesh?.bounds;
      if (bb && bb.max[0] - bb.min[0] > 20 && bb.max[1] - bb.min[1] < 0.01) it.set({ visible: false });
    }
  }
  const inst = { b, mod, scene, obj: obj || {}, D: mod[b.dims] || { base: 0 }, envBase: { ...scene.env }, lightsBase: scene.lights.map((l) => l.color), built: rebuildKey(tune) };
  applyLive(inst, tune);
  return inst;
}

function freeScene(inst) {
  if (!inst) return;
  try { inst.obj.dispose?.(); } catch (err) { console.warn('dispose', err); }
  for (const m of owned.get(inst.scene) || []) {
    const g = engine._meshes.get(m);
    if (g) { engine._meshes.delete(m); g.vb.destroy(); g.ib.destroy(); }
  }
  owned.delete(inst.scene);
  inst.scene._buf?.destroy();
}

function cameraFor(b, D, yaw = DEFAULT_YAW) {
  const dist = b.dist ?? 7.2, pitch = b.pitch ?? 0.5;
  return new E.OrbitCamera({ target: [0, (D.base ?? 0) + b.lift, 0], yaw, pitch, distance: dist, fov: 30,
    minDistance: dist * 0.7, maxDistance: dist * 2.2, minPitch: Math.min(0.08, pitch - 0.1), maxPitch: 1.35 });
}

// ───────────── backdrop (setBackground) ─────────────
let bgVp = null;
const bgScene = engine.createScene();
bgScene.shadow.enabled = false;
function ensureBackdrop() {
  if (!bgVp) bgVp = engine.addViewport({ scene: bgScene, camera: new E.OrbitCamera({ mode: 'static' }), radius: 0, interactive: false, screenSky: true });
  const i = engine.viewports.indexOf(bgVp);   // drawn first: every card copies over it
  if (i > 0) { engine.viewports.splice(i, 1); engine.viewports.unshift(bgVp); }
}
function setBackground(c) {
  const lerp = (a, b, t) => { const x = E.color(a), y = E.color(b); return [0, 1, 2].map((k) => x[k] + (y[k] - x[k]) * t); };
  const t = Math.max(0, Math.min(1, c.t ?? 0));
  engine.screenSky = {
    top: lerp(c.topHex, c.toTopHex ?? c.topHex, t),
    horizon: lerp(c.horizonHex, c.toHorizonHex ?? c.horizonHex, t),
    ground: lerp(c.groundHex, c.toGroundHex ?? c.groundHex, t),
  };
  ensureBackdrop();
  engine.invalidateAll();
}
function clearBackground() {
  engine.screenSky = null;
  if (bgVp) { engine.removeViewport(bgVp); bgVp = null; }
  engine.invalidateAll();
}

// ───────────── grid slots (library cards) ─────────────
const slots = new Map();   // slotId -> { dto, tune, inst, vp, cam, loading }
let gridGen = 0;
let creating = false;

function slotRect(s) {
  const d = s.dto, W = window.innerWidth, H = window.innerHeight;
  if (!d || d.alpha < 0.02) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: d.x * W, y: (1 - d.y - d.h) * H, w: d.w * W, h: d.h * H };
}

/** The most visible card animates; the others draw only when something changes (as on the design board). */
function updateFocus() {
  let best = null, area = 0;
  for (const s of slots.values()) {
    if (!s.vp) continue;
    const r = slotRect(s), W = window.innerWidth, H = window.innerHeight;
    const a = Math.max(0, Math.min(W, r.x + r.w) - Math.max(0, r.x)) * Math.max(0, Math.min(H, r.y + r.h) - Math.max(0, r.y));
    if (a > area) { area = a; best = s; }
  }
  for (const s of slots.values()) if (s.vp && s.vp.live !== (s === best)) s.vp.setLive(s === best);
  if (hero?.vp && !hero.vp.live) hero.vp.setLive(true);
}

function dropSlot(id) {
  const s = slots.get(id);
  if (!s) return;
  slots.delete(id);
  clearTimeout(s.rebuildTimer);
  if (s.vp) engine.removeViewport(s.vp);
  freeScene(s.inst);
}

function attachSlotViewport(s) {
  if (s.vp) engine.removeViewport(s.vp);
  s.cam ||= cameraFor(s.inst.b, s.inst.D);
  s.vp = engine.addViewport({ rect: () => slotRect(s), scene: s.inst.scene, camera: s.cam, radius: 0, interactive: false, screenSky: true });
  if (bgVp) ensureBackdrop();
}

async function createMissingSlots() {
  if (creating) return;
  creating = true;
  try {
    for (;;) {
      const gen = gridGen;
      const s = [...slots.values()].find((x) => !x.inst && !x.failed);
      if (!s) break;
      const b = BY_ID.get(s.dto.biomeId);
      if (!b) { s.failed = true; continue; }
      let inst;
      try { inst = await buildScene(b, s.tune, true); }
      catch (err) { s.failed = true; post('OnError', { message: `${b.id}: ${err.message || err}` }); continue; }
      // cleared, removed or switched biome while it was building
      if (gen !== gridGen && slots.get(s.dto.slotId) !== s) { freeScene(inst); continue; }
      if (slots.get(s.dto.slotId) !== s || s.dto.biomeId !== b.id) { freeScene(inst); continue; }
      // Unity drew at most 6 cards; the engine stops at 32 viewports. Past the cap a card keeps its 2D look.
      if ([...slots.values()].filter((x) => x.vp).length >= MAX_SLOTS) { freeScene(inst); s.failed = true; continue; }
      s.inst = inst;
      if (rebuildKey(s.tune) !== inst.built) scheduleRebuild(s); else applyLive(inst, s.tune);
      attachSlotViewport(s);
      updateFocus();
    }
  } finally { creating = false; }
}

function setGridSlots(list) {
  list = list || [];
  if (list.length) clearHero();
  gridGen++;
  const wanted = new Map(list.map((d) => [d.slotId, d]));
  for (const [id, s] of [...slots]) {
    const d = wanted.get(id);
    if (!d || d.biomeId !== s.dto.biomeId) dropSlot(id);
  }
  for (const d of list) {
    const s = slots.get(d.slotId);
    if (s) {
      s.dto = d;
      setSlotTune(s, d.tune);
      if (s.vp) s.vp.dirty = true;
    } else {
      slots.set(d.slotId, { dto: d, tune: normTune(d.tune) });
    }
  }
  updateFocus();
  createMissingSlots();
}

// ───────────── tune targets ─────────────
function scheduleRebuild(target) {
  clearTimeout(target.rebuildTimer);
  target.rebuildTimer = setTimeout(async () => {
    const old = target.inst;
    if (!old || rebuildKey(target.tune) === old.built) return;
    const isHero = target === hero;
    let inst;
    try { inst = await buildScene(old.b, target.tune, !isHero); }
    catch (err) { post('OnError', { message: `${old.b.id}: ${err.message || err}` }); return; }
    if (target.inst !== old || (isHero ? hero !== target : !slots.has(target.dto.slotId))) { freeScene(inst); return; }
    target.inst = inst;
    if (rebuildKey(target.tune) !== inst.built) scheduleRebuild(target); else applyLive(inst, target.tune);
    if (isHero) attachHeroViewport(); else attachSlotViewport(target);
    freeScene(old);
    updateFocus();
  }, REBUILD_DELAY_MS);
}

function setTargetTune(target, raw) {
  target.tune = normTune(raw);
  if (!target.inst) return;   // still loading: the build reads target.tune when it ends
  applyLive(target.inst, target.tune);
  if (rebuildKey(target.tune) !== target.inst.built) scheduleRebuild(target);
}
function setSlotTune(s, raw) {
  if (JSON.stringify(normTune(raw)) === JSON.stringify(s.tune)) return;
  setTargetTune(s, raw);
}

function setTune(targetId, raw) {
  if (targetId === 'hero') { if (hero) setTargetTune(hero, raw); return; }
  const s = slots.get(targetId);
  if (s) setTargetTune(s, raw);
}

// ───────────── hero (full-screen, interactive) ─────────────
const heroEl = document.getElementById('hero');
let hero = null;   // { id, tune, inst, vp, cam, token }
let heroToken = 0, heroYaw = DEFAULT_YAW;

function attachHeroViewport() {
  if (!hero?.inst) return;
  if (hero.vp) engine.removeViewport(hero.vp);
  if (!hero.cam) hero.cam = cameraFor(hero.inst.b, hero.inst.D, heroYaw);
  hero.vp = engine.addViewport({ element: heroEl, scene: hero.inst.scene, camera: hero.cam, radius: 0, live: true, screenSky: false });
  if (bgVp) ensureBackdrop();
}

async function setHero(biomeId, rawTune) {
  const b = BY_ID.get(biomeId);
  if (!b) { post('OnError', { message: 'unknown biome ' + biomeId }); return; }
  for (const id of [...slots.keys()]) dropSlot(id);
  if (hero?.id === biomeId) { setTargetTune(hero, rawTune); return; }
  clearHero();
  const my = ++heroToken;
  hero = { id: biomeId, tune: normTune(rawTune) };
  heroEl.hidden = false;
  let inst;
  try { inst = await buildScene(b, hero.tune, false); }
  catch (err) { post('OnError', { message: `${b.id}: ${err.message || err}` }); return; }
  if (my !== heroToken || !hero) { freeScene(inst); return; }
  hero.inst = inst;
  if (rebuildKey(hero.tune) !== inst.built) scheduleRebuild(hero); else applyLive(inst, hero.tune);
  attachHeroViewport();
  post('OnHeroLoaded', { biomeId });
}

function clearHero() {
  heroToken++;
  if (!hero) return;
  clearTimeout(hero.rebuildTimer);
  if (hero.cam) heroYaw = hero.cam.yaw ?? heroYaw;
  if (hero.vp) engine.removeViewport(hero.vp);
  freeScene(hero.inst);
  hero = null;
  heroEl.hidden = true;
  own.clear();
}

// Pointer input arrives from the app (the WebView sits under the Compose UI) and is replayed as DOM pointer events
// on the hero box, so the scene's own press handling and the orbit camera work exactly as in the viewer.
const own = new Set();
let tapStart = null;
heroEl.addEventListener('pointerdown', (e) => { tapStart = hero?.inst?.b.tap ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; }, { capture: true });
heroEl.addEventListener('pointerup', (e) => {
  const cur = hero?.inst;
  if (!tapStart || !cur?.b.tap) return;
  const moved = Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y), quick = performance.now() - tapStart.t < 450;
  tapStart = null;
  if (moved < 8 && quick) (cur.obj.onTap ?? cur.obj.onPointer)?.({ type: cur.b.tapType || 'pointerdown', clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId }, hero.vp);
}, { capture: true });
heroEl.addEventListener('pointerdown', (e) => {
  const cur = hero?.inst;
  if (!cur || cur.b.tap) return;
  if (own.size === 0 && typeof cur.obj.onPointer === 'function' && cur.obj.onPointer(e, hero.vp)) {
    own.add(e.pointerId); e.stopImmediatePropagation();
  }
}, { capture: true });
heroEl.addEventListener('pointermove', (e) => { if (own.has(e.pointerId)) hero?.inst?.obj.onPointer?.(e, hero.vp); }, { capture: true });
const endPtr = (e) => { if (own.delete(e.pointerId)) hero?.inst?.obj.onPointer?.(e, hero.vp); };
heroEl.addEventListener('pointerup', endPtr, { capture: true });
heroEl.addEventListener('pointercancel', endPtr, { capture: true });

const PHASE = { down: 'pointerdown', move: 'pointermove', up: 'pointerup', cancel: 'pointercancel' };
function pointer(c) {
  if (!hero || heroEl.hidden) return;
  const type = PHASE[c.pointerKind];
  if (!type) return;
  const W = window.innerWidth, H = window.innerHeight;
  const x = (c.x / Math.max(1, c.boxW)) * W, y = (c.y / Math.max(1, c.boxH)) * H;
  heroEl.dispatchEvent(new PointerEvent(type, {
    pointerId: (c.pointerId | 0) + 1, pointerType: 'touch', isPrimary: own.size === 0,
    clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
    bubbles: true, cancelable: true,
  }));
}

// ───────────── dispatch ─────────────
function clearAll() {
  clearHero();
  for (const id of [...slots.keys()]) dropSlot(id);
  clearBackground();
}

function dispatch(json) {
  let c;
  try { c = typeof json === 'string' ? JSON.parse(json) : json; } catch { return; }
  try {
    switch (c?.type) {
      case 'setHero': setHero(c.biomeId, c.tune); break;
      case 'clearHero': clearHero(); break;
      case 'setGridSlots': setGridSlots(c.slots); break;
      case 'setTune': setTune(c.target, c.tune); break;
      case 'setBackground': setBackground(c); break;
      case 'clearBackground': clearBackground(); break;
      case 'pointer': pointer(c); break;
      case 'clear': clearAll(); break;
      // the engine reads the WebView's own device orientation; pausing is the WebView's onPause
      case 'deviceTilt': case 'setPaused': break;
      case 'requestSnapshot': break;   // no caller in the app (0.11.0); kept so the protocol stays the same
      default: console.warn('unknown command', c?.type);
    }
  } catch (err) {
    console.error(err);
    post('OnError', { message: String(err?.message || err) });
  }
}

window.addEventListener('resize', () => { engine.invalidateAll(); updateFocus(); });
// state() is read-only, for checking on a computer (chrome://inspect) and in tests
const state = () => ({
  slots: [...slots.values()].map((s) => ({ id: s.dto.slotId, biome: s.dto.biomeId, built: !!s.inst, failed: !!s.failed })),
  hero: hero ? { id: hero.id, built: !!hero.inst } : null, viewports: engine.viewports.length, stopped: !!engine._stop,
});
window.civ = { dispatch, state };
post('OnReady', { version: 'webview-0.11.0' });
