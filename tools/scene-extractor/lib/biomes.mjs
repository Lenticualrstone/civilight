/** Biome catalog (mirrors viewer.html; viewer.html wins when it is present, see lib/viewer.mjs) and the factory runner. */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createMockEngine, seedRandom } from './mock.mjs';

export const BIOMES = [
  { id: 'coast',      label: '해안',              category: '자연',     file: 'coast',           fn: 'createCoast',          dims: 'COAST_DIMS',           lift: 0.22, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'cave',       label: '크리스탈 동굴',      category: '지하',     file: 'crystal-cave',    fn: 'createCrystalCave',    dims: 'CAVE_DIMS',            lift: 1.10, pitch: 0.20, dist: 8.6,  cube: true,  hint: '짧게 누르기 · 수정 울림·물결 / 끌기 · 돌리기' },
  { id: 'island',     label: '섬',                category: '자연',     file: 'island',          fn: 'createIsland',         dims: 'ISLAND_DIMS',          lift: 0.30, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'mountains',  label: '산맥',              category: '자연',     file: 'mountains',       fn: 'createMountains',      dims: 'MOUNTAIN_DIMS',        lift: 0.50, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'river',      label: '강',                category: '자연',     file: 'river',           fn: 'createRiver',          dims: 'RIVER_DIMS',           lift: 0.22, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'resort',     label: '휴양지',            category: '인공',     file: 'resort',          fn: 'createResort',         dims: 'RESORT_DIMS',          lift: 0.34, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'glacier',    label: '빙하',              category: '자연',     file: 'glacier',         fn: 'createGlacier',        dims: 'GLACIER_DIMS',         lift: 0.30, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'snowfield',  label: '빙원',              category: '자연',     file: 'snowfield',       fn: 'createSnowfield',      dims: 'SNOWFIELD_DIMS',       lift: 0.30, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'aquarium',   label: '아쿠아리움',         category: '수중',     file: 'aquarium',        fn: 'createAquarium',       dims: 'AQUARIUM_DIMS',        lift: 1.15, pitch: 0.38, dist: 10.2, cube: true },
  { id: 'deep',       label: '심해',              category: '수중',     file: 'deep-sea',        fn: 'createDeepSea',        dims: 'DEEP_SEA_DIMS',        lift: 1.15, pitch: 0.38, dist: 10.2, cube: true },
  { id: 'gold',       label: '황금사막',           category: '자연',     file: 'desert-gold',     fn: 'createDesertGold',     dims: 'DESERT_GOLD_DIMS',     lift: 0.26, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'black',      label: '검은사막',           category: '자연',     file: 'desert-black',    fn: 'createBlackDesert',    dims: 'BLACK_DESERT_DIMS',    lift: 0.30, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'basalt',     label: '주상절리 절벽',      category: '자연',     file: 'basalt-cliffs',   fn: 'createBasaltCliffs',   dims: 'BASALT_DIMS',          lift: 0.55, pitch: 0.36, dist: 7.4,  cube: false },
  { id: 'cforest',    label: '크리스탈 숲',        category: '환상',     file: 'crystal-forest',  fn: 'createCrystalForest',  dims: 'CRYSTAL_FOREST_DIMS',  lift: 0.68, pitch: 0.38, dist: 7.4,  cube: false, hint: '짧게 누르기 · 수정 울림 / 끌기 · 돌리기' },
  { id: 'coral',      label: '산호초 지대',        category: '수중',     file: 'coral-reef',      fn: 'createCoralReef',      dims: 'CORAL_REEF_DIMS',      lift: 0.95, pitch: 0.36, dist: 8.6,  cube: true,  hint: '누르기 · 물고기 흩어짐·거품 / 끌기 · 돌리기' },
  { id: 'ruinsO',     label: '폐허 · 자연잠식',    category: '인공',     file: 'ruins',           fn: 'createRuins',          dims: 'RUINS_DIMS',           lift: 0.72, pitch: 0.50, dist: 7.4,  cube: false, opts: { kind: 'overgrown' },    hint: '누르기 · 바람 / 끌기 · 돌리기' },
  { id: 'ruinsF',     label: '폐허 · 침수',        category: '인공',     file: 'ruins',           fn: 'createRuins',          dims: 'RUINS_DIMS',           lift: 0.74, pitch: 0.52, dist: 7.4,  cube: false, opts: { kind: 'flooded' } },
  { id: 'ruinsS',     label: '폐허 · 초자연',      category: '인공',     file: 'ruins',           fn: 'createRuins',          dims: 'RUINS_DIMS',           lift: 0.78, pitch: 0.46, dist: 7.6,  cube: false, opts: { kind: 'supernatural' }, hint: '누르기 · 시간 흔들림 / 끌기 · 돌리기' },
  { id: 'rainforest', label: '열대우림',           category: '자연',     file: 'rainforest',      fn: 'createRainforest',     dims: 'RAINFOREST_DIMS',      lift: 0.90, pitch: 0.44, dist: 7.6,  cube: false, hint: '누르기 · 돌풍과 새 / 물 누르기 · 물결 / 끌기 · 돌리기' },
  { id: 'forest',     label: '우거진 숲',          category: '자연',     file: 'forest',          fn: 'createForest',         dims: 'FOREST_DIMS',          lift: 0.78, pitch: 0.44, dist: 7.6,  cube: false, hint: '누르기 · 돌풍 / 끌기 · 돌리기' },
  { id: 'lab',        label: '연구소',             category: '인공',     file: 'lab',             fn: 'createLab',            dims: 'LAB_DIMS',             lift: 0.33, pitch: 0.52, dist: 6.6,  cube: false, hint: '누르기 · 실험 서지 / 끌기 · 돌리기' },
  { id: 'uwcave',     label: '수중동굴',           category: '수중',     file: 'underwater-cave', fn: 'createUnderwaterCave', dims: 'UNDERWATER_CAVE_DIMS', lift: 1.00, pitch: 0.34, dist: 8.2,  cube: true,  hint: '누르기 · 거품 / 바닥 누르기 · 실트 / 끌기 · 돌리기' },
  { id: 'cavelake',   label: '동굴 속 깊은 호수',   category: '지하',     file: 'cave-lake',       fn: 'createCaveLake',       dims: 'CAVE_LAKE_DIMS',       lift: 1.00, pitch: 0.13, dist: 8.4,  cube: true,  hint: '물 누르기 · 물결 / 끌기 · 돌리기' },
  { id: 'cyber',      label: '사이버펑크 도시',     category: '인공',     file: 'cyber-city',      fn: 'createCyberCity',      dims: 'CYBER_CITY_DIMS',      lift: 0.90, pitch: 0.42, dist: 6.6,  cube: false, hint: '누르기 · 신호 파동·경적 / 끌기 · 돌리기' },
  { id: 'alienS',     label: '외계 바다 · 저층',    category: '외계',     file: 'alien-ocean',     fn: 'createAlienOcean',     dims: 'ALIEN_OCEAN_DIMS',     lift: 0.98, pitch: 0.36, dist: 8.6,  cube: true,  opts: { kind: 'shallow' }, hint: '누르기 · 물고기 흩어짐·거품 / 끌기 · 돌리기' },
  { id: 'alienM',     label: '외계 바다 · 중층',    category: '외계',     file: 'alien-ocean',     fn: 'createAlienOcean',     dims: 'ALIEN_OCEAN_DIMS',     lift: 1.02, pitch: 0.32, dist: 8.8,  cube: true,  opts: { kind: 'mid' },     hint: '누르기 · 빛 파동 / 끌기 · 돌리기' },
  { id: 'alienD',     label: '외계 바다 · 심층',    category: '외계',     file: 'alien-ocean',     fn: 'createAlienOcean',     dims: 'ALIEN_OCEAN_DIMS',     lift: 1.00, pitch: 0.24, dist: 9.0,  cube: true,  opts: { kind: 'deep', creaturePhase: 14 }, hint: '누르기 · 빛 파동 (무언가 다가옴) / 끌기 · 돌리기' },
  { id: 'mine',       label: '버려진 광산',        category: '지하',     file: 'mine',            fn: 'createMine',           dims: 'MINE_DIMS',            lift: 1.00, pitch: 0.17, dist: 8.8,  cube: true,  hint: '누르기 · 먼지·랜턴 흔들림 / 끌기 · 돌리기' },
  { id: 'lava',       label: '용암지대',           category: '자연',     file: 'lava-field',      fn: 'createLavaField',      dims: 'LAVA_DIMS',            lift: 0.30, pitch: 0.50, dist: 7.2,  cube: false, hint: '누르기 · 용암 튀김 / 끌기 · 돌리기' },
  { id: 'mesa',       label: '메사 협곡',          category: '자연',     file: 'mesa-canyon',     fn: 'createMesaCanyon',     dims: 'MESA_DIMS',            lift: 0.45, pitch: 0.46, dist: 6.7,  cube: false, hint: '짧게 누르기 · 강은 물결, 바위는 낙석 / 끌기 · 돌리기' },
  { id: 'trav',       label: '트래버틴 테라스',     category: '자연',     file: 'travertine',      fn: 'createTravertine',     dims: 'TRAVERTINE_DIMS',      lift: 0.45, pitch: 0.44, dist: 6.7,  cube: false, hint: '웅덩이 누르기 · 물결 / 끌기 · 돌리기' },
  { id: 'station',    label: '우주정거장',         category: '외계',     file: 'space-station',   fn: 'createSpaceStation',   dims: 'SPACE_STATION_DIMS',   lift: 1.10, pitch: 0.36, dist: 6.8,  cube: true,  hint: '누르기 · 자세 제어 분사 / 끌기 · 돌리기' },
];

for (const b of BIOMES) {
  if (['cave', 'cforest', 'mesa'].includes(b.id)) b.tap = true;
  if (b.id === 'mesa') b.tapType = 'tap';
}

/** Runs one biome factory against the mock engine. Returns everything later stages need. */
export async function loadBiome(E, protoDir, b) {
  seedRandom();
  const mod = await import(pathToFileURL(path.join(protoDir, 'scenes', `${b.file}.js`)).href);
  const factory = mod[b.fn];
  if (typeof factory !== 'function') throw new Error(`Missing export ${b.fn} in ${b.file}.js`);
  const engine = createMockEngine(E);
  const scene = engine.createScene();
  const opts = { ...(b.opts || {}) };
  const handle = factory(engine, scene, opts);
  if (handle && handle.ready && typeof handle.ready.then === 'function') await handle.ready;
  return { mod, engine, scene, handle, opts };
}
