// Civilight worldgen — seed → world description. Pure (node-testable, no GPU).
//   const w = generateWorld('coast-48213', options);
// w = { seed, biome, recipe, type, climate, season, time, weather, rare, palette, terrain, props[], focus, views{}, block, toy }
// Separate random streams per aspect, so pinning one option (e.g. weather) never reshuffles the terrain.

import { BIOME_BY_KEY, COMMON_OPTIONS } from './biomes.js';
import { parseSeed, stream, rnd, hash32 } from './seed.js';
import { makeTerrain, WORLD, T } from './terrain.js';
import { makeNoise } from '../engine.js';
let w_trees = [];

const { sstep, clamp, lerp } = T;
export const GENERATOR_VERSION = 1;   // big shapes (terrain skeleton, placement) stay stable across versions (WORLDGEN.md 호환)

const deep = (a, b) => { const o = Array.isArray(a) ? [...a] : { ...a }; for (const k in b || {}) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) ? deep(a?.[k] || {}, b[k]) : b[k]; return o; };
export function defaultOptions() { return JSON.parse(JSON.stringify(COMMON_OPTIONS)); }

const allowed = (list, allow) => list.filter(([id]) => !(allow && allow[id] === false));

// ───────────── palettes ─────────────
const hex = (c) => c;
export const CLIMATE_TINT = {
  tropical: { grass: '#5E9A3A', foliage: '#3F7F2C', soil: '#8A6A45' },
  temperate: { grass: '#6E8F45', foliage: '#4C7434', soil: '#6B5540' },
  cold: { grass: '#7D8A5A', foliage: '#3E5A3A', soil: '#5B5048' },
  polar: { grass: '#8A8E78', foliage: '#4A5A48', soil: '#4E4A46' },
  arid: { grass: '#A69A5E', foliage: '#7A7A48', soil: '#A27A52' },
};
const SEASON_TINT = {
  spring: { grass: '#7BAA4E', foliage: '#6FA24A', flowers: '#F2B8C6' },
  summer: { grass: null, foliage: null, flowers: '#F4E27A' },
  autumn: { grass: '#A88F4A', foliage: '#C2682E', flowers: '#E08A3C' },
  winter: { grass: '#D9DEE2', foliage: '#4A5A4E', flowers: '#FFFFFF', snow: true },
};
export const TIME_PRESETS = {
  dawn: { sunEl: 0.16, sunCol: '#FFCCA6', I: 2.5, skyTop: '#5A72A0', horizon: '#F4C2A0', ground: '#6A6068', amb: 1.2 },
  day: { sunEl: 0.85, sunCol: '#FFF2E2', I: 2.6, skyTop: '#5B8CC8', horizon: '#C8DCEA', ground: '#7A8078', amb: 1.15 },
  dusk: { sunEl: 0.1, sunCol: '#FF9A5A', I: 2.4, skyTop: '#4A4878', horizon: '#F09A6A', ground: '#5A4848', amb: 0.95 },
  night: { sunEl: 0.6, sunCol: '#9FB8FF', I: 0.35, skyTop: '#040812', horizon: '#14213A', ground: '#05070C', amb: 0.35, stars: 1, moon: 1 },
  goldenHour: { sunEl: 0.2, sunCol: '#FFC27A', I: 2.8, skyTop: '#4A6FA6', horizon: '#F6C890', ground: '#4A4236', amb: 0.9 },
  alpenglow: { sunEl: 0.02, sunCol: '#FF7A8A', I: 1.6, skyTop: '#2A2E5A', horizon: '#E88AA0', ground: '#2E2A3A', amb: 0.7 },
  godrays: { sunEl: 0.55, sunCol: '#FFF0D0', I: 3.6, skyTop: '#486E9E', horizon: '#D6DEE4', ground: '#4E5A60', amb: 0.9, rays: 1 },
  lowSun: { sunEl: 0.15, sunCol: '#FFE0B8', I: 2.6, skyTop: '#4A72A8', horizon: '#DCE2E8', ground: '#4A5258', amb: 0.9 },
  whiteNight: { sunEl: 0.06, sunCol: '#FFD8B8', I: 2.0, skyTop: '#5A6E9E', horizon: '#F2D8D0', ground: '#6A6E78', amb: 1.0 },
  polarNight: { sunEl: 0.5, sunCol: '#8FA8E8', I: 0.3, skyTop: '#030612', horizon: '#0E1A34', ground: '#04060C', amb: 0.4, stars: 1, moon: 1 },
  // underwater / cave / alien (mapped from recipe ids)
  rays: { sunEl: 0.7, sunCol: '#E8F6FF', I: 3.0, skyTop: '#0E4A6E', horizon: '#1A6E8E', ground: '#062030', amb: 0.9, rays: 1 },
  glow: { sunEl: 0.9, sunCol: '#405870', I: 0.25, skyTop: '#020608', horizon: '#06121A', ground: '#020406', amb: 0.25 },
  alienDay: { sunEl: 0.7, sunCol: '#FFE6D0', I: 3.0, skyTop: '#6A3E8A', horizon: '#E8A08A', ground: '#3A2E3E', amb: 0.95, planet: 1 },
  twinSuns: { sunEl: 0.35, sunCol: '#FFD2A0', I: 3.2, skyTop: '#2E5A6E', horizon: '#F0C29A', ground: '#3A3A36', amb: 0.95, twin: 1 },
  moonNight: { sunEl: 0.6, sunCol: '#A0B8FF', I: 0.5, skyTop: '#060418', horizon: '#2A1E48', ground: '#06050C', amb: 0.45, stars: 1, planet: 1 },
  ringSky: { sunEl: 0.5, sunCol: '#FFF0E0', I: 2.6, skyTop: '#1E2A5A', horizon: '#9AA6D0', ground: '#2A2E3A', amb: 0.85, rings: 1 },
};
const timeAlias = (id, recipe) => {
  if (TIME_PRESETS[id]) return id;
  if (/night|dark|Night|biolum|Glow|glow|lamp|lantern|polar/.test(id)) return /lava|heat/.test(id) ? 'glow' : 'glow';
  if (/ray|beam|Beam|crack|Rays|skyHole|ceilingCrack|mouthLight|through/.test(id)) return 'rays';
  if (/dusk|Dusk|sunset|amber/.test(id)) return 'dusk';
  if (/dawn/.test(id)) return 'dawn';
  return recipe.underwater ? 'rays' : 'day';
};
export const WEATHER_PRESETS = {
  clear: { fog: 0.006, cloud: 0.1, particles: null, wave: 0.4 },
  overcast: { fog: 0.014, cloud: 0.85, particles: null, wave: 0.55, dim: 0.8 },
  fog: { fog: 0.06, cloud: 0.6, particles: null, wave: 0.35, dim: 0.75 },
  mist: { fog: 0.04, cloud: 0.3, particles: null, wave: 0.3, dim: 0.9 },
  rain: { fog: 0.025, cloud: 0.9, particles: 'rain', wave: 0.7, dim: 0.55, wet: 1 },
  squall: { fog: 0.03, cloud: 0.95, particles: 'rain', wave: 0.8, dim: 0.5, wet: 1 },
  shower: { fog: 0.02, cloud: 0.7, particles: 'rain', wave: 0.6, dim: 0.75, wet: 1, rainbow: 1 },
  storm: { fog: 0.035, cloud: 1, particles: 'rain', wave: 1, dim: 0.35, wet: 1, lightning: 1 },
  preStorm: { fog: 0.012, cloud: 0.8, particles: null, wave: 0.7, dim: 0.6, lightning: 1 },
  snow: { fog: 0.02, cloud: 0.8, particles: 'snow', wave: 0.5, dim: 0.75 },
  blizzard: { fog: 0.06, cloud: 1, particles: 'blizzard', wave: 0.8, dim: 0.6 },
  whiteout: { fog: 0.11, cloud: 1, particles: 'blizzard', wave: 0.6, dim: 0.85 },
  diamondDust: { fog: 0.01, cloud: 0.1, particles: 'sparkle', wave: 0.3 },
  sandstorm: { fog: 0.05, cloud: 0.5, particles: 'sand', wave: 0.5, dim: 0.7, tintFog: 1 },
  haze: { fog: 0.02, cloud: 0.1, particles: 'dust', wave: 0.3 },
  ash: { fog: 0.04, cloud: 0.9, particles: 'ash', wave: 0.5, dim: 0.55 },
  cloudBand: { fog: 0.01, cloud: 0.5, particles: null, wave: 0.4, cloudSea: 1 },
  alienStorm: { fog: 0.04, cloud: 0.9, particles: 'dust', wave: 0.9, dim: 0.6, lightning: 1 },
  // underwater / cave
  calm: { fog: 0.05, particles: 'plankton', wave: 0.2 }, current: { fog: 0.06, particles: 'plankton', wave: 0.5, current: 1 },
  plankton: { fog: 0.05, particles: 'plankton', wave: 0.2 }, silt: { fog: 0.09, particles: 'plankton', wave: 0.2 },
  still: { fog: 0.03, particles: 'dust', wave: 0.1 }, drip: { fog: 0.03, particles: 'drip', wave: 0.1 }, draft: { fog: 0.035, particles: 'dust', wave: 0.2 },
  crystalSnow: { fog: 0.01, cloud: 0.2, particles: 'sparkle', wave: 0.3 }, cloudShower: { fog: 0.02, cloud: 0.6, particles: 'rain', wave: 0.3, wet: 1 },
};

function palette(recipe, climate, season, R, opts) {
  const pick = (v, d) => Array.isArray(v) ? v[Math.floor(R.raw() * v.length)] : v ?? d;
  const ct = CLIMATE_TINT[climate || 'temperate'] || CLIMATE_TINT.temperate;
  const st = SEASON_TINT[season] || {};
  const waterByClimate = { tropical: ['#16B0A8', '#1AA0C0', '#1C8ED0'], temperate: ['#2C8AC0', '#1F78A8', '#1E9CA8'], cold: ['#1F5E86', '#215A7A'], polar: ['#1B4E6E', '#163E5E'], arid: ['#2A8AA0'] };
  const p = {
    water: pick(recipe.palette.water, pick(waterByClimate[climate || 'temperate'] || waterByClimate.temperate)),
    sand: pick(recipe.palette.sand, '#E6D4AE'),
    grass: st.grass || ct.grass, foliage: st.foliage || ct.foliage, soil: ct.soil, flowers: st.flowers || '#F2D24A',
    rock: pick(['#6F6B65', '#7A746C', '#5E5B58', '#86807A']), snow: '#EEF3F6', ice: '#9FD4EE', wood: '#8A6E52',
    snowCover: (!!st.snow && climate !== 'tropical' && climate !== 'arid') || climate === 'polar', season,
    strata: !!recipe.palette.strata,
  };
  const ALIEN = {
    alienMeadow: { grass: ['#3AB0A0', '#8A5AD0', '#D07A3A'], foliage: ['#5A3AA0', '#2A8A9A', '#C05A80'], water: '#3A7AB0' },
    toxicWorld: { grass: '#8A9A2A', foliage: '#6A7A1A', water: '#5A8A1A', sand: '#7A7040' },
    radioactiveWorld: { grass: '#3A4A3A', foliage: '#2A3A2A', rock: '#4A4A44', sand: '#5A5848' },
    iceWorld: { grass: '#C8C0E8', foliage: '#9A8AD0', rock: '#8A84A8' },
    barrenWorld: { grass: '#8A7A6A', foliage: '#6A5A4A', rock: '#7A6E62', sand: '#9A8A78' },
    megaflora: { grass: '#2A7A5A', foliage: '#1E6A6A', water: '#2A6A8A' },
    glowOceanWorld: { grass: '#2A3A5A', foliage: '#3A2A6A', water: '#0A2A4A', sand: '#C8B8E0' },
    crystalForest: { grass: '#9AB8D0', foliage: '#B8D0E8' },
  }[recipe.key];
  if (ALIEN) for (const k in ALIEN) p[k] = pick(ALIEN[k]);
  if (opts.liquid?.color) p.water = opts.liquid.color;
  if (opts.tint) { /* applied in render as hue/warmth shift */ p.tint = opts.tint; }
  return p;
}

// ───────────── placement ─────────────
// where: land | shore | shallow | water | deep | dune | slope | flat | air | floor | ceiling | anywhere
// group: static (merged) | sway (separate items, wind) | flock | school | herd | float (bobbing on water)
const S = (b, n, where, o = {}) => ({ b, n, where, ...o });
const LIFE = {
  coast: [S('gull', [6, 10], 'air', { group: 'flock' }), S('crab', [3, 6], 'shore', { group: 'herd', scale: [0.08, 0.12] }), S('fish', [14, 22], 'shallow', { group: 'school' })],
  tropicalIsland: [S('turtle', [1, 2], 'shallow', { group: 'school', scale: [0.3, 0.4] }), S('fish', [20, 30], 'shallow', { group: 'school' }), S('parrot', [4, 7], 'air', { group: 'flock' })],
  polarIsland: [S('penguin', [8, 14], 'shore', { group: 'herd' }), S('seal', [2, 4], 'shore', { group: 'herd' }), S('gull', [4, 8], 'air', { group: 'flock' })],
  mountains: [S('goat', [3, 6], 'slope', { group: 'herd' }), S('eagle', [1, 3], 'air', { group: 'flock', high: true }), S('sheep', [6, 10], 'flat', { group: 'herd' })],
  river: [S('fish', [10, 16], 'water', { group: 'school' }), S('heron', [1, 3], 'shore', { group: 'herd' }), S('firefly', [30, 50], 'air', { group: 'flock', night: true })],
  temperateForest: [S('deer', [2, 4], 'flat', { group: 'herd' }), S('bird', [6, 10], 'air', { group: 'flock' }), S('butterfly', [8, 14], 'air', { group: 'flock', low: true })],
  rainforest: [S('parrot', [5, 9], 'air', { group: 'flock' }), S('butterfly', [10, 16], 'air', { group: 'flock', low: true }), S('firefly', [30, 50], 'air', { group: 'flock', night: true })],
  wetland: [S('heron', [2, 5], 'shallow', { group: 'herd' }), S('dragonfly', [8, 14], 'air', { group: 'flock', low: true }), S('firefly', [30, 60], 'air', { group: 'flock', night: true })],
  grassland: [S('herdAnimal', [10, 22], 'flat', { group: 'herd' }), S('bird', [8, 14], 'air', { group: 'flock' })],
  default: [S('bird', [5, 9], 'air', { group: 'flock' })],
  underwater: [S('fish', [20, 36], 'water', { group: 'school' }), S('fish', [10, 16], 'water', { group: 'school', big: true })],
};
const HUMAN = {
  coast: [S('hut', [0, 1], 'shore'), S('pier', [1, 1], 'shore', { into: 'water' }), S('swimRing', [1, 3], 'shallow', { group: 'float' }), S('boat', [0, 1], 'shallow', { group: 'float' })],
  tropicalIsland: [S('bungalow', [2, 4], 'shallow'), S('hammock', [1, 1], 'shore'), S('canoe', [1, 2], 'shore'), S('campfire', [0, 1], 'shore')],
  polarIsland: [S('cabin', [1, 1], 'flat'), S('flag', [1, 2], 'land'), S('boat', [0, 1], 'shallow', { group: 'float' })],
  mountains: [S('cabin', [1, 1], 'flat'), S('cairn', [2, 4], 'land'), S('flag', [1, 2], 'high')],
  river: [S('waterwheel', [0, 1], 'shore'), S('stoneBridge', [1, 1], 'river'), S('boat', [0, 1], 'water', { group: 'float' })],
  default: [S('cabin', [0, 1], 'flat'), S('signpost', [1, 2], 'flat'), S('fence', [1, 3], 'flat')],
};
const SPAWN = {
  rocks: [S('rock', [10, 18], 'shore', { scale: [0.25, 0.9] }), S('rock', [8, 14], 'shallow', { scale: [0.3, 1.2] }), S('pebbles', [4, 6], 'shore')],
  scree: [S('rock', [24, 40], 'slope', { scale: [0.3, 1.1] })], boulders: [S('rock', [12, 20], 'land', { scale: [0.4, 1.4] })],
  metalRocks: [S('rock', [12, 20], 'land', { scale: [0.3, 1.0], metal: true })], iceRocks: [S('rock', [10, 18], 'land', { scale: [0.3, 1.0], ice: true })],
  moraine: [S('rock', [20, 30], 'land', { scale: [0.3, 1.0] })], rockIsles: [S('rock', [6, 10], 'water', { scale: [0.6, 1.6] })],
  dunePlants: [S('grassTuft', [60, 110], 'dune')], tallGrass: [S('grassTuft', [260, 380], 'land')], crystalGrass: [S('crystalTuft', [120, 200], 'land')],
  understory: [S('fern', [40, 70], 'land'), S('mushroom', [20, 40], 'land'), S('flowerPatch', [20, 30], 'land')],
  flowers: [S('flowerPatch', [60, 100], 'land')], shrubs: [S('bush', [24, 40], 'land', { dry: true }), S('cactus', [6, 14], 'land')],
  driftwood: [S('driftwood', [3, 6], 'shore'), S('shells', [8, 14], 'shore'), S('seaweedPile', [3, 6], 'shore')],
  palms: [S('palm', [8, 16], 'shore', { group: 'sway' }), S('bush', [10, 20], 'land')], conifers: [S('conifer', [40, 70], 'land', { group: 'sway' })],
  snowTrees: [S('conifer', [30, 60], 'land', { group: 'sway', snowy: true })], loneTree: [S('acacia', [2, 5], 'flat', { group: 'sway' })],
  buttress: [S('jungleTree', [24, 36], 'land', { group: 'sway' })], bigLeaves: [S('bigLeaf', [60, 100], 'land')], vines: [S('fern', [40, 60], 'land')],
  riverPlants: [S('willow', [6, 10], 'shore', { group: 'sway' }), S('reeds', [30, 50], 'shallow'), S('lilyPad', [20, 40], 'water')],
  reeds: [S('reeds', [80, 140], 'shallow')], lilies: [S('lilyPad', [60, 110], 'water')], roots: [S('mangrove', [14, 24], 'shallow', { group: 'sway' })],
  moss: [S('mossClump', [30, 60], 'land')], logs: [S('log', [6, 12], 'land'), S('rock', [8, 14], 'land', { scale: [0.3, 0.8], mossy: true })],
  reefBand: [S('coral', [40, 70], 'shallow')], corals: [S('coral', [80, 140], 'floor')], giantCoral: [S('coral', [40, 70], 'floor', { scale: [1.5, 3.5] })],
  anemones: [S('anemone', [20, 40], 'floor')], sponges: [S('sponge', [20, 40], 'floor')], kelp: [S('kelp', [60, 110], 'floor', { group: 'sway' })],
  seagrass: [S('reeds', [80, 140], 'floor', { sea: true })], urchins: [S('shells', [20, 40], 'floor')],
  hexColumns: [S('hexColumn', [28, 44], 'land', { scale: [0.8, 2.4] })], brokenColumns: [S('hexColumnBroken', [24, 40], 'land', { scale: [0.8, 1.6] })],
  columnStumps: [S('hexStumps', [16, 26], 'land', { scale: [0.8, 1.8] })], columnScatter: [S('hexColumnBroken', [30, 50], 'land', { scale: [0.4, 0.9] })],
  floes: [S('iceFloe', [10, 18], 'water', { group: 'float' }), S('iceberg', [1, 3], 'deep')], iceSpires: [S('iceSpire', [20, 30], 'land')],
  crystals: [S('crystal', [40, 70], 'floor'), S('crystal', [24, 40], 'ceiling')], giantCrystals: [S('crystal', [16, 26], 'floor', { scale: [2, 4] })],
  speleo: [S('stalagmite', [30, 50], 'floor'), S('stalactite', [40, 60], 'ceiling'), S('cavePillar', [3, 6], 'floor')],
  glowMush: [S('mushroom', [60, 100], 'floor', { glow: true }), S('giantMushroom', [4, 8], 'floor', { glow: true })],
  mushrooms: [S('giantMushroom', [10, 18], 'floor', { glow: true }), S('mushroom', [40, 70], 'floor', { glow: true })],
  chimneys: [S('chimney', [10, 18], 'floor')], tubeWorms: [S('tubeWorm', [20, 40], 'floor')], minerals: [S('crystal', [20, 30], 'floor', { mineral: true })],
  glowTrees: [S('glowTree', [12, 20], 'floor')], crystalTrees: [S('crystalTree', [30, 50], 'land')], alienPlants: [S('alienPlant', [40, 70], 'land', { group: 'sway' })],
  megaStems: [S('megaPlant', [10, 16], 'land', { group: 'sway' })], megaFlowers: [S('megaFlower', [6, 10], 'land')],
  radCrystals: [S('crystal', [30, 50], 'land', { glow: true, green: true })], sporePods: [S('sporePod', [20, 40], 'land')],
  paddyField: [S('paddy', [1, 1], 'flat')], fields: [S('paddy', [1, 1], 'flat', { field: true })],
  houses: [S('house', [10, 18], 'flat')], walls: [S('wall', [1, 1], 'flat')], towers: [S('tower', [3, 5], 'flat')], highrise: [S('building', [24, 40], 'flat')],
  brick: [S('building', [18, 28], 'flat', { brick: true })], neon: [S('building', [24, 36], 'flat', { neon: true })], modules: [S('stationModule', [1, 1], 'air')],
  boats: [S('boat', [4, 8], 'water', { group: 'float' })], docks: [S('pier', [2, 3], 'shore', { into: 'water' })], lighthouse: [S('lighthouse', [1, 1], 'shore')],
  mills: [S('windmill', [1, 2], 'flat')], iceCeiling: [], marineSnow: [], sporeClouds: [], dust: [], pollen: [], brine: [], lava: [], clearWater: [], glowWaves: [],
};
function spawnFor(recipe, id) {
  if (id === 'life' || id === 'life2') return recipe.underwater ? LIFE.underwater : (LIFE[recipe.key] || LIFE.default);
  if (id === 'human') return HUMAN[recipe.key] || HUMAN.default;
  if (SPAWN[id]) return SPAWN[id];
  return [S('rock', [6, 12], recipe.underwater || recipe.enclosed ? 'floor' : 'land', { scale: [0.3, 0.9], generic: id })];
}

function sampleWhere(where, ter, R, focus, opts) {
  const half = WORLD.size / 2 - 0.5;
  for (let tries = 0; tries < 40; tries++) {
    const x = R.f(-half, half), z = R.f(-half, half);
    const y = ter.h(x, z), lv = ter.level ? ter.level(x, z) : -999;
    const e = 0.25, sl = Math.hypot(ter.h(x + e, z) - ter.h(x - e, z), ter.h(x, z + e) - ter.h(x, z - e)) / (2 * e);
    const dw = y - lv;  // height above liquid
    let ok = false;
    switch (where) {
      case 'shore': ok = dw > 0.02 && dw < 0.6 && sl < 0.6; break;
      case 'shallow': ok = dw < -0.05 && dw > -0.9; break;
      case 'water': ok = dw < -0.25; break;
      case 'deep': ok = dw < -1.5; break;
      case 'dune': ok = dw > 0.4 && sl < 0.9; break;
      case 'slope': ok = sl > 0.5 && sl < 2.2 && dw > 0.2; break;
      case 'flat': ok = sl < 0.25 && dw > 0.15; break;
      case 'high': ok = dw > 2; break;
      case 'land': ok = dw > 0.12 && sl < 1.2; break;
      case 'floor': ok = sl < 1.5 && (ter.cave || ter.surface || dw > -100); break;
      case 'ceiling': ok = !!ter.ceil; break;
      case 'river': ok = !!ter.river; break;
      case 'air': ok = true; break;
      default: ok = true;
    }
    if (ok) return [x, where === 'ceiling' ? ter.ceil(x, z) : y, z, sl];
  }
  return null;
}

/** Turn a recipe + options into a concrete world description. */
export function generateWorld(seedText, userOpts = {}) {
  const parsed = parseSeed(seedText);
  if (!parsed.ok) throw new Error('bad seed: ' + seedText);
  const seed = parsed.seed, recipe = BIOME_BY_KEY[parsed.biome];
  const opts = deep(defaultOptions(), userOpts);
  const A = opts.allow || {};
  const R = (name) => rnd(stream(seed, name));
  const rT = R('type'), rC = R('climate'), rW = R('weather'), rR = R('rare'), rP = R('palette'), rV = R('views');

  const types = allowed(recipe.types, A.types);
  const type = (opts.type && recipe.types.find(([id]) => id === opts.type)) ? opts.type : rT.pick(types.length ? types : recipe.types)[0];
  const climate = opts.climate || recipe.climate;
  const seasonPool = { temperate: ['spring', 'summer', 'summer', 'autumn', 'autumn', 'winter'], cold: ['spring', 'summer', 'autumn', 'winter', 'winter'], polar: ['winter'], tropical: ['summer'], arid: ['summer'] }[climate] || ['summer'];
  const season = opts.season || (recipe.climate && !recipe.underwater && !recipe.enclosed && !/desert|mesa|volcano|glacier|snowfield/.test(recipe.key) ? rC.pick(seasonPool) : climate === 'polar' ? 'winter' : 'summer');
  const timeList = allowed(recipe.time, A.time), wxList = allowed(recipe.weather, A.weather);
  const timeId = opts.time || rW.weighted(timeList.map(([id], i) => [id, i === 0 || /day|한낮/.test(id) ? 2 : 1]));
  const weatherId = opts.weather || rW.weighted(wxList.map(([id], i) => [id, i === 0 ? 4 : 1]));
  const rareList = allowed(recipe.rare, A.rare);
  const rare = opts.rareForce || (rR.chance(0.1) && rareList.length ? rR.pick(rareList)[0] : null);

  const th = (k, d) => opts.terrain?.[k] ?? d;
  const terSeed = hash32(seed + '#terrain');
  const terrain = makeTerrain({
    kind: recipe.kind, type, seed: terSeed, r: R('terrain'), biome: recipe.key,
    height: th('height', R('h').f(0.3, 0.8)), relief: th('relief', R('rf').f(0.3, 0.8)), waterRatio: th('waterRatio', 0.5),
    liquidLevel: recipe.key === 'undergroundLake' || recipe.key === 'lavaCave' ? 0.35 : null,
  });
  const pal = palette(recipe, climate, season, R('palette').raw ? rP : rP, opts);

  // focus: the most interesting spot (rare feature, else a biome-specific landmark, else the centre)
  let focus = [0, 0];
  if (terrain.marks.shoreAt) focus = terrain.marks.shoreAt(R('focus').f(-3, 3));
  else if (terrain.marks.pond) focus = terrain.marks.pond;
  else if (terrain.marks.center) focus = [R('focus').f(-1.5, 1.5), R('focus').f(-1.5, 1.5)];
  const fy = (x, z) => terrain.void ? 0 : terrain.h(x, z);
  if (opts.focus) focus = opts.focus;
  const rareAt = rare ? [focus[0] + rR.f(-2.5, 2.5), focus[1] + rR.f(-2.5, 2.5)] : null;

  // props
  const density = opts.density ?? 0.6;
  const props = [];
  const rS = R('spawn');
  for (const [id, label] of allowed(recipe.props, A.props)) {
    for (const sp of spawnFor(recipe, id)) {
      const n = Math.round(rS.i(sp.n[0], sp.n[1]) * (sp.group === 'flock' || sp.group === 'school' || sp.b === 'pier' || sp.b === 'paddy' ? 1 : lerp(0.25, 1.6, density)));
      for (let k = 0; k < n; k++) {
        const at = sp.where === 'air' ? [rS.f(-10, 10), 0, rS.f(-10, 10), 0] : sampleWhere(sp.where, terrain, rS, focus, opts);
        if (!at) continue;
        const sc = sp.scale ? rS.f(sp.scale[0], sp.scale[1]) : rS.f(0.7, 1.3);
        props.push({ cat: id, b: sp.b, x: at[0], y: at[1], z: at[2], slope: at[3], s: sc, rot: rS.f(0, Math.PI * 2), group: sp.group || 'static', spec: sp, rnd: rS.raw() });
      }
    }
  }

  // trees: every vegetated biome gets a real tree population (species by type / climate)
  const TREES = {
    coast: [['conifer', 6], ['broadleaf', 6]], river: [['willow', 10], ['broadleaf', 24], ['conifer', 10]], wetland: [['willow', 26], ['broadleaf', 16]],
    temperateForest: { broadleaf: [['broadleaf', 150]], conifer: [['conifer', 170]], birch: [['birch', 160]], bamboo: [['birch', 90], ['broadleaf', 40]], mossy: [['broadleaf', 120], ['willow', 30]],
      clearing: [['broadleaf', 110], ['conifer', 40]], pond: [['broadleaf', 90], ['willow', 20]], hillPath: [['broadleaf', 80], ['conifer', 60]] },
    rainforest: [['jungle', 120], ['palm', 16]], tropicalIsland: [['palm', 26]], grassland: { savanna: [['acacia', 10]], default: [['broadleaf', 6], ['acacia', 3]] },
    mountains: [['conifer', 110]], snowfield: { hillsForest: [['conifer', 90]], default: [['conifer', 12]] }, medievalVillage: [['broadleaf', 16]], castle: [['broadleaf', 10]], worldTree: [['broadleaf', 24]],
    crystalForest: [['crystalTree', 60]], volcano: { forestEdge: [['conifer', 40]] }, alienMeadow: [['broadleaf', 30]],
  }[recipe.key];
  const treeList = Array.isArray(TREES) ? TREES : TREES ? (TREES[type] || TREES.default || []) : [];
  const rTree = R('trees'), dens2 = lerp(0.35, 1.6, density);
  const BB = { conifer: 'conifer', broadleaf: 'broadleaf', willow: 'willow', birch: 'birch', jungle: 'jungleTree', palm: 'palm', acacia: 'acacia', crystalTree: 'crystalTree' };
  // ecology: a grove field (forest masses and clearings) + a moisture bonus near water
  const gN = makeNoise(hash32(seed + '#grove'));
  const grove = (x, z) => { const g = gN.fbm2(x * 0.075, z * 0.075, { octaves: 3 }) * 0.5 + 0.5; let v = sstep(0.36, 0.62, g); if (terrain.level) { const d = terrain.h(x, z) - terrain.level(x, z); if (d > 0 && d < 1.2) v = Math.min(1, v + 0.25); } return type === 'clearing' && Math.hypot(x - focus[0], z - focus[1]) < 5 ? 0 : v; };
  const allTrees = [];
  const mixPool = treeList.map(([b]) => b);
  for (const [b, n] of treeList) {
    const cnt = Math.round(n * dens2 * 1.35);
    for (let k = 0; k < cnt; k++) {
      const at = sampleWhere(b === 'palm' || b === 'willow' ? 'shore' : 'land', terrain, rTree, focus, opts);
      if (!at) continue;
      if (recipe.kind === 'mountains' && at[1] > 5.5 - rTree.f(0, 1.5)) continue;
      if (at[3] > 0.7 || rTree.raw() > grove(at[0], at[2]) * 0.95 + 0.05) continue;
      const near = allTrees.some((t) => Math.hypot(t[0] - at[0], t[1] - at[2]) < 0.55);
      if (near) continue;
      // size: few giants, many young trees; some trees of the minor species mixed in
      const u = rTree.raw(), s = u < 0.25 ? rTree.f(0.35, 0.6) : u < 0.85 ? rTree.f(0.7, 1.1) : rTree.f(1.15, 1.5);
      const sp = rTree.chance(0.15) && mixPool.length > 1 ? rTree.pick(mixPool) : b;
      const dead = recipe.climate !== 'tropical' && rTree.chance(0.03);
      allTrees.push([at[0], at[2], s]);
      props.push({ cat: 'trees', b: dead ? 'deadTree' : BB[sp], x: at[0], y: at[1], z: at[2], slope: at[3], s, rot: rTree.f(0, 6.28), group: 'sway', spec: {}, rnd: rTree.raw() });
    }
  }
  // forest floor and edges: stumps, fallen logs, mushrooms at the trunks, shrubs where the grove thins out, leaf litter
  if (allTrees.length > 8) {
    const fl = R('floor');
    for (const [x, z, s] of allTrees) {
      const y = terrain.h(x, z);
      if (fl.chance(0.06)) props.push({ cat: 'floor', b: 'fallenLog', x: x + fl.f(-1.5, 1.5), y: terrain.h(x + 1, z), z: z + fl.f(-1.5, 1.5), s: fl.f(0.7, 1.2), rot: fl.f(0, 6.28), group: 'static', spec: {}, rnd: fl.raw() });
      if (fl.chance(0.05)) props.push({ cat: 'floor', b: 'stump', x: x + fl.f(-2, 2), y, z: z + fl.f(-2, 2), s: fl.f(0.6, 1.2), rot: fl.f(0, 6.28), group: 'static', spec: {}, rnd: fl.raw() });
      if (fl.chance(0.12) && recipe.climate !== 'arid') for (let m = 0; m < 4; m++) { const a = fl.f(0, 6.28), d = 0.18 * s + fl.f(0, 0.2); props.push({ cat: 'floor', b: 'mushroom', x: x + Math.cos(a) * d, y: terrain.h(x + Math.cos(a) * d, z + Math.sin(a) * d), z: z + Math.sin(a) * d, s: fl.f(0.6, 1.3), rot: fl.f(0, 6.28), group: 'static', spec: {}, rnd: fl.raw() }); }
    }
    for (let k = 0; k < 120 * dens2; k++) {   // edge shrubs: where the grove field is in between
      const at = sampleWhere('land', terrain, fl, focus, opts); if (!at) continue;
      const g = grove(at[0], at[2]); if (g < 0.15 || g > 0.6) continue;
      props.push({ cat: 'floor', b: 'bush', x: at[0], y: at[1], z: at[2], s: fl.f(0.8, 1.8), rot: fl.f(0, 6.28), group: 'static', spec: {}, rnd: fl.raw() });
    }
  }
  // rocks come in clusters (a big one with a scree of small ones), not evenly sprinkled
  const rockP = props.filter((p) => p.b === 'rock');
  const rc = R('rockcluster');
  for (const p of rockP) if (rc.chance(0.5)) for (let m = 0; m < rc.i(2, 6); m++) { const a = rc.f(0, 6.28), d = p.s * rc.f(0.5, 1.4), x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d; props.push({ ...p, x, z, y: terrain.h(x, z), s: p.s * rc.f(0.2, 0.55), rot: rc.f(0, 6.28), rnd: rc.raw() }); }
  w_trees = allTrees;
  // views: detail viewpoints (seed picks one, user can change)
  const vlist = allowed(recipe.views, A.views);
  const viewId = opts.view || rV.pick(vlist.length ? vlist : recipe.views)[0];
  const sea = terrain.seaward || [0, -1];
  const views = {};
  for (const [id] of recipe.views) views[id] = viewpoint(id, terrain, focus, sea, recipe);

  const block = { cx: focus[0], cz: focus[1], size: 7, rot: rV.f(-0.4, 0.4), height: 0.25, bottom: null, ...(opts.block || {}) };
  const toy = { yaw: rV.f(0, Math.PI * 2), pitch: rV.f(0.7, 0.95), distance: rV.f(22, 27), ...(opts.toyCam || {}) };

  return {
    version: GENERATOR_VERSION, seed, biome: recipe.key, recipe, type, climate, season, time: timeId, weather: weatherId,
    timePreset: TIME_PRESETS[timeAlias(timeId, recipe)] || TIME_PRESETS.day, timeAlias: timeAlias(timeId, recipe),
    weatherPreset: WEATHER_PRESETS[weatherId] || WEATHER_PRESETS.clear,
    rare, rareAt, palette: pal, terrain, props, trees: w_trees, focus, focusY: fy(focus[0], focus[1]), views, view: viewId, block, toy, options: opts,
    sunAz: R('sun').f(0, Math.PI * 2),
  };
}

function viewpoint(id, ter, focus, sea, recipe) {
  const k = id.toLowerCase();
  const low = /low|water|ground|floor|surface|grass|eye|deck|skiff|canoe|street|alley|square|dock|shore|bank|beach|meadow|field|inside|among|in[a-z]/.test(k);
  const high = /hill|ridge|top|above|cliff|canopy|crown|roof|over|far|sky|plateau|rim|tower|mount|onwall|lighthouse/.test(k);
  const up = /valley|below|under|up|base|front|farup/.test(k);
  const dist = high ? 9 : up ? 6 : 4.2;
  const pref = Math.atan2(sea[1], sea[0]) + (/offshore|fromsea|seafront|acrossriver|acrosslake/.test(k) ? 0 : Math.PI) + (/side|slope|edge/.test(k) ? 0.9 : 0);
  const eyeH = ter.cave ? 1.2 : recipe.underwater ? 1.5 : high ? 3.5 : low ? 0.8 : 1.15;
  const ty = (ter.void ? 0 : ter.h(focus[0], focus[1])) + (up ? 2 : 0.3);
  // try 16 directions around the preferred one; keep the one whose sight line needs the least lifting
  let best = null;
  for (let c = 0; c < 16; c++) {
    const ang = pref + (c % 2 ? 1 : -1) * Math.ceil(c / 2) * (Math.PI / 8);
    const ex = focus[0] + Math.cos(ang) * dist, ez = focus[1] + Math.sin(ang) * dist;
    const g = ter.void ? 0 : Math.max(ter.h(ex, ez), ter.level ? ter.level(ex, ez) : -99);
    let ey = g + eyeH, lift = 0;
    if (!ter.void) for (let s = 1; s < 24; s++) {
      const u = s / 24, x = ex + (focus[0] - ex) * u, z = ez + (focus[1] - ez) * u;
      const need = ter.h(x, z) + 0.35 - (ty - ey) * u;
      if (need > ey) { lift = Math.max(lift, need - ey); }
    }
    const score = lift * 3 + Math.max(0, ty - ey) * 2.5 + c * 0.05;
    if (!best || score < best.score) best = { score, eye: [ex, ey + lift, ez] };
  }
  if (ter.ceil) best.eye[1] = Math.min(best.eye[1], ter.ceil(best.eye[0], best.eye[2]) - 0.6);
  return { eye: best.eye, target: [focus[0], up ? ty : Math.max(ty, best.eye[1] - (high ? 2.5 : 0.25)), focus[1]] };
}
