// Civilight worldgen — biome recipes (data only).
// Every list mirrors WORLDGEN.md "바이옴별 사양": each candidate is included; the seed picks, advanced options allow/deny/pin.
// Entry ids map to shared builders: terrain kinds (terrain.js), prop builders (props.js), rare builders, time / weather presets
// and interaction handlers (render.js). Labels are Korean (UI).

const L = (s) => s.split('|').map((p) => { const [id, label] = p.split(':'); return [id.trim(), label.trim()]; });

// shared vocab
const TIME = L('dawn:새벽|day:한낮|dusk:석양|night:밤');
const WX = L('clear:맑음|overcast:흐림|fog:안개|rain:비|storm:폭풍');
const UW_WX = 'calm:잔잔함|current:해류|plankton:플랑크톤 반짝임|silt:부유물';
const CAVE_WX = 'still:고요|drip:물방울|mist:동굴 안개|draft:바람결';
const UW_LIGHT = L('day:한낮 코스틱|rays:비스듬한 빛줄기|dusk:석양 수면|overcast:흐린 빛|night:밤 발광');

function B(key, family, label, o) {
  return {
    key, family, label,
    kind: o.kind,                       // terrain kind (terrain.js)
    types: L(o.types), props: L(o.props), rare: L(o.rare), interact: L(o.interact),
    time: o.time ? L(o.time) : TIME, weather: o.weather ? L(o.weather) : WX, views: L(o.views),
    liquid: o.liquid ?? 'water',        // water | lava | brine | toxic | glow | none
    underwater: !!o.underwater, enclosed: !!o.enclosed, space: !!o.space,
    climate: o.climate ?? null,         // default climate, or null when the climate option does not apply
    palette: o.palette || {}, sky: o.sky || {}, scale: o.scale || {},
  };
}

export const BIOMES = [
  // ───────────── A 지상 자연 ─────────────
  B('coast', 'A', '해안', {
    kind: 'shore', climate: 'temperate',
    types: 'sandBay:모래 만|rocky:바위 해안|cliff:절벽 해안|lagoon:석호·모래톱',
    props: 'rocks:바위·조약돌·암초|dunePlants:해안 식물|driftwood:표류물|life:갈매기·게·물고기 그림자|human:오두막·선착장·튜브',
    rare: 'seaArch:바다 아치|shipwreck:난파선|whaleBones:거대 동물 뼈|seaCave:해식 동굴|blackSand:검은 모래사장|glowShore:빛나는 해안',
    interact: 'ripple:물결·물 자국|creatures:생물 반응|sandTrail:모래 자국|glowRipple:생물발광 반응',
    weather: 'clear:맑음|overcast:흐림|fog:안개|rain:비|storm:폭풍',
    views: 'beachEye:해변 눈높이|hill:언덕 위|lowWater:물가 낮게|headland:바위 곶 위|pierEnd:부두 끝',
    palette: { water: ['#1E9CA8', '#2C8AC0', '#1F6FA8', '#174E86'], sand: ['#EFE6D2', '#E6D4AE', '#D9C08A', '#CFAE6E'] },
  }),
  B('tropicalIsland', 'A', '열대 섬', {
    kind: 'island', climate: 'tropical',
    types: 'lowSand:낮은 모래섬|volcanic:화산섬|atoll:환초|islets:여러 작은 섬|chain:열도|rockIsland:바위섬',
    props: 'palms:야자수·열대 식물|reefBand:산호초 띠|human:방갈로·해먹·카누·모닥불·튜브|life:거북이·열대어·앵무새',
    rare: 'waterfallLake:폭포·내륙 호수|statue:고대 석상·토템|treasure:보물 상자|blueHole:블루홀',
    interact: 'ripple:물결·물 자국|creatures:생물 반응|sandTrail:모래 자국|palmShake:야자수 흔들기|volcanoSmoke:화산 연기',
    weather: 'clear:맑음|overcast:흐림|fog:안개|squall:스콜|storm:폭풍',
    views: 'beachEye:해변 눈높이|hill:섬 위 언덕|lagoon:석호 수면 위|offshore:바다에서 섬 쪽',
    palette: { water: ['#18B5B0', '#1CA6C4', '#2B9BD4'], sand: ['#F6F0DF', '#EFE4C6'] },
  }),
  B('polarIsland', 'A', '극지 섬', {
    kind: 'island', climate: 'polar',
    types: 'snowRock:눈 덮인 바위섬|fjord:피오르드 섬|iceShelf:빙붕 가장자리|volcanicIce:화산 빙섬',
    props: 'floes:유빙·빙산|life:펭귄·물범·바다새·고래|human:관측소·깃발·갇힌 배|moss:이끼·작은 풀',
    rare: 'aurora:오로라|iceCave:푸른 얼음 동굴|frozenWreck:얼어붙은 난파선|frozenGiant:얼음에 갇힌 거대 생물',
    interact: 'ripple:물결·물 자국|creatures:생물 반응|pushFloe:유빙 밀기|snowTrail:눈 자국|shakeSnow:눈 털기',
    time: 'whiteNight:백야·낮은 해|polarNight:극야·밤|day:한낮|dawn:새벽',
    weather: 'clear:맑음|snow:눈발|blizzard:눈보라|fog:안개·해무',
    views: 'rockTop:바위섬 위|floeWater:유빙 사이 수면|fjordWall:피오르드 벽 아래|shelfEdge:빙붕 끝',
    palette: { water: ['#1B5E7E', '#164C6E', '#215F70'], sand: ['#5C5E62', '#4A4D52'] },
  }),
  B('mountains', 'A', '산맥', {
    kind: 'mountains', climate: 'temperate',
    types: 'alpine:알프스형 설산|hills:완만한 구릉|karst:바위 봉우리·수묵화형|tableTop:고원·테이블 마운틴',
    props: 'conifers:침엽수·고산 식물|scree:바위·너덜|human:산장·등산로·돌탑·흔들다리·깃발|life:산양·독수리·양 떼',
    rare: 'cliffTemple:절벽 사원|glacierLake:빙하호·폭포|naturalArch:자연 다리·바위 창|seaOfClouds:구름바다 위 일출',
    interact: 'cloudPart:구름 헤치기|avalanche:눈사태·낙석|wind:바람|creatures:생물 반응',
    time: 'dawn:새벽|day:한낮|dusk:석양|alpenglow:알펜글로|night:밤·은하수|godrays:빛내림',
    weather: 'clear:맑음|cloudBand:운해·구름 걸림|snow:눈발·눈보라|storm:비·뇌우',
    views: 'valley:계곡 바닥에서 올려다봄|ridge:능선 위에서 내려다봄|slope:반대편 봉우리 중턱|aboveClouds:구름 위',
    liquid: 'none',
  }),
  B('river', 'A', '강 계곡', {
    kind: 'river', climate: 'temperate',
    types: 'meander:굽이치는 강|gorge:깊은 협곡 급류|cascade:계단식 폭포|bigFall:대폭포|braided:갈래 강|delta:삼각주·하구|creek:산골 개울|lakeInlet:고요한 호수 유입|paddies:강 주변 경작지',
    props: 'paddyField:논|riverPlants:버드나무·갈대·수련·이끼|rocks:바위·자갈·쓰러진 나무|human:물레방아·다리·나룻배·낚시터|life:연어·왜가리·수달·반딧불',
    rare: 'rainbowFall:무지개 폭포|fallCave:폭포 뒤 동굴|sunkRuins:반쯤 잠긴 유적|ancientTree:거대 고목',
    interact: 'ripple:물결·물 자국|channel:물줄기 바꾸기|float:떠내려 보내기|creatures:물고기 반응|fireflies:반딧불 흩어짐|spray:폭포 물보라|paddyWind:논 물결·바람|wheel:물레방아·나룻배',
    views: 'bridge:다리 위에서 강 따라|lowWater:물가 낮게|cliffTop:절벽 위 내려다봄|fallFront:폭포 정면',
  }),
  B('temperateForest', 'A', '온대 숲', {
    kind: 'plains', climate: 'temperate',
    types: 'broadleaf:활엽수림|conifer:침엽수림|birch:자작나무 숲|bamboo:대나무 숲|mossy:이끼 숲|clearing:숲 속 빈터|pond:숲과 연못|hillPath:언덕 숲길',
    props: 'understory:고사리·버섯·들꽃·덩굴|logs:쓰러진 나무·그루터기·바위|human:오두막·표지판·나무 더미·해먹|life:사슴·여우·다람쥐·새·나비',
    rare: 'lightClearing:빛내림 빈터|giantTree:거대 나무|mossRuins:이끼 덮인 석조 유적|fairyRing:요정의 고리',
    interact: 'sway:나뭇가지 흔들기|wind:바람 불기|creatures:생물 반응|lightPart:빛 헤치기|spores:버섯 포자|fireflies:반딧불·요정 빛|ripple:연못 물결|leafTrail:낙엽 자국',
    time: 'dawn:새벽 안개|day:한낮 잎사귀 빛|dusk:석양|night:밤·달빛',
    weather: 'clear:맑음|mist:안개|rain:비·안개비|overcast:흐림',
    views: 'forestEye:숲 안 눈높이|canopy:수관 위|clearingEdge:빈터 가장자리|ground:바닥 가까이',
  }),
  B('rainforest', 'A', '열대우림', {
    kind: 'plains', climate: 'tropical',
    types: 'floor:우림 바닥|cloudForest:고산 운무림|riverJungle:강이 흐르는 정글|karstJungle:카르스트 정글|canopySea:수관 위 녹색 바다|fallGorge:정글 폭포 협곡',
    props: 'buttress:판근 거목|vines:덩굴·착생식물|bigLeaves:넓은 잎|logs:이끼 바위·쓰러진 거목|human:나무 위 집·밧줄 다리·오솔길·카누|life:앵무새·원숭이·나비·개구리·반딧불',
    rare: 'stepTemple:계단식 신전|emeraldPool:폭포와 에메랄드 소|cenote:싱크홀(세노테)|giantFlower:거대 꽃|goldIdol:황금 신상|glowFloor:발광 버섯 바닥',
    interact: 'sway:덩굴·잎 흔들기|wind:바람|creatures:생물 반응|lightPart:빛 헤치기|frogRipple:개구리 울음 파문|ripple:물웅덩이 물결',
    time: 'dawn:아침 안개·빛줄기|day:한낮 습한 빛|dusk:석양|night:밤',
    weather: 'clear:맑음|mist:안개|squall:스콜|storm:뇌우',
    views: 'floorEye:바닥 눈높이|ropeBridge:밧줄 다리 위|canopy:수관 위|fallFront:폭포 정면|canoe:강 위 카누',
  }),
  B('wetland', 'A', '습지·맹그로브', {
    kind: 'wetland', climate: 'temperate',
    types: 'mangrove:맹그로브|reeds:갈대 습지|peat:이탄 습지|cypress:사이프러스 늪|lotus:연꽃 늪|saltMarsh:염습지',
    props: 'reeds:갈대·부들|lilies:수련·연잎|roots:맹그로브 뿌리·잠긴 나무|moss:이끼·물풀|human:데크 길·장대 집·쪽배·통발|life:왜가리·홍학·개구리·잠자리·악어',
    rare: 'willOWisp:도깨비불|giantLilies:거대 연잎 군락|sunkBoat:잠긴 옛 배|whiteSnags:하얀 고사목 숲|witchHut:늪 속 마녀의 집|fireflyTree:반딧불 나무',
    interact: 'ripple:물결·물 자국|lilySway:연잎 흔들기|reedWind:갈대 바람|creatures:생물 반응|fireflies:반딧불·도깨비불|mistPart:물안개 헤치기',
    time: 'dawn:새벽 물안개|day:한낮 거울 수면|dusk:석양 반사|night:밤',
    weather: 'clear:맑음|overcast:흐림|mist:물안개|rain:비',
    views: 'deck:데크 위 눈높이|water:수면 바로 위|skiff:쪽배 위|stiltHouse:장대 집 위',
  }),
  B('grassland', 'A', '초원·사바나', {
    kind: 'plains', climate: 'temperate',
    types: 'prairie:온대 초원|savanna:사바나|wildflower:들꽃 초원|highland:고원 초원|kopje:바위 언덕 평원|waterhole:물웅덩이 평원',
    props: 'tallGrass:긴 풀|flowers:들꽃|loneTree:외딴 나무|rocks:바위|human:천막·울타리·풍차·흙길|life:누·얼룩말·말·양 떼·새·기린',
    rare: 'baobab:거대 바오밥|standingStones:선돌·돌 원|abandonedMill:버려진 오두막과 풍차|stormCell:거대한 폭풍 구름|whiteFlowers:흰 들꽃 바다|balloon:열기구',
    interact: 'grassWind:풀 바람|herd:무리 반응|petals:꽃잎 날림|dust:마른 풀 먼지|cloudShadow:구름 그림자 밀기',
    time: 'goldenHour:황금 시간|day:한낮|dusk:석양 실루엣|night:밤·은하수',
    weather: 'clear:맑음|preStorm:폭풍 전야|shower:소나기와 무지개|overcast:흐림',
    views: 'grassLow:풀 높이 낮게|hill:언덕 위|underTree:나무 아래|kopjeTop:바위 언덕 꼭대기',
    liquid: 'water',
  }),
  B('desertGold', 'A', '황금사막', {
    kind: 'dunes', climate: 'arid',
    types: 'ergs:거대 사구 바다|duneRock:사구와 바위 고원|oasis:오아시스 사막|reg:자갈 사막|saltLake:소금 호수 가장자리|canyonDesert:바위 협곡 사막',
    props: 'rocks:바위·버섯바위|shrubs:마른 덤불·선인장|bones:동물 뼈|human:대상 행렬·천막·항아리·낙타|life:도마뱀·딱정벌레·독수리·사막여우',
    rare: 'buriedTemple:묻힌 석상·신전|oasisPalms:오아시스|fulgurite:유리화된 모래|fossil:거대 생물 화석|mirage:신기루 도시|desertRose:사막 장미 결정밭',
    interact: 'sandGust:모랫바람 돌풍|sandTrail:모래 자국|duneSlide:사구 흘러내림|creatures:생물 반응|heatHaze:아지랑이',
    time: 'dawn:새벽 푸른 그림자|day:한낮 작열|dusk:석양 긴 그림자|night:밤·은하수',
    weather: 'clear:맑음|haze:아지랑이|sandstorm:모래폭풍|overcast:흐림',
    views: 'duneRidge:사구 능선 위|duneTrough:사구 골짜기|oasisEdge:오아시스 가|plateau:바위 고원 위',
    liquid: 'none', palette: { sand: ['#E2B66E', '#D9A65A', '#E8C27E'] },
  }),
  B('desertBlack', 'A', '검은사막', {
    kind: 'dunes', climate: 'arid',
    types: 'blackErg:검은 사구 바다|columnPlain:육각기둥 평원|ashPlateau:화산재 고원|saltContrast:검은 사구와 흰 소금 평원|blackCoast:검은 해안 사구',
    props: 'hexColumns:육각기둥(군집·부러짐)|metalRocks:금속 광택 바위|shrubs:마른 덤불|human:탐사 장비·표지 기둥|life:딱정벌레·까마귀',
    rare: 'giantColumns:거대 육각기둥 군집|meteorCrater:운석 크레이터|ferroSpikes:자력 분진 가시|buriedMetal:묻힌 금속 구조물|glassColumns:유리기둥 군집',
    interact: 'sandGust:금속 분진 바람|sandTrail:모래 자국|rollColumn:기둥 굴리기|magnet:분진 모였다 흩어짐|creatures:생물 반응',
    time: 'day:한낮 강한 반사|dusk:석양|night:밤|dawn:새벽',
    weather: 'clear:맑음|overcast:흐림(무채색)|sandstorm:분진 폭풍|haze:아지랑이',
    views: 'columnFront:기둥 군집 앞|duneRidge:사구 능선|ground:낮은 지면|craterRim:크레이터 가장자리',
    liquid: 'none', palette: { sand: ['#1E1E21', '#262628', '#1A1B1E'] },
  }),
  B('mesa', 'A', '메사 협곡', {
    kind: 'canyon', climate: 'arid',
    types: 'mesaPlain:테이블 메사·뷰트|deepCanyon:깊은 협곡과 강|slot:슬롯 캐니언|hoodoos:후두 숲|arches:아치 바위 지대|horseshoe:말굽 굽이',
    props: 'shrubs:관목·선인장|boulders:굴러떨어진 바위|human:절벽 주거지·흙길·울타리·폐역|life:독수리·들소·코요테·도마뱀',
    rare: 'bigArch:거대 아치|cliffDwelling:절벽 주거 유적|slotBeam:슬롯 캐니언 빛기둥|dinoFossil:공룡 화석|canyonFall:협곡 속 폭포',
    interact: 'avalanche:낙석|dust:먼지 바람|echo:메아리 파문|creatures:생물 반응|ripple:강 물결',
    time: 'dawn:새벽 붉은 빛|day:한낮|dusk:석양 불타는 벽|night:밤',
    weather: 'clear:맑음|storm:뇌우|overcast:흐림|haze:먼지',
    views: 'rim:협곡 가장자리|floor:협곡 바닥|mesaTop:메사 꼭대기|underArch:아치 아래',
    palette: { strata: true },
  }),
  B('volcano', 'A', '화산', {
    kind: 'volcano', climate: 'temperate',
    types: 'summit:분화구 정상|lavaField:용암 평원|lavaCoast:용암 해안|caldera:칼데라 호수|fumarole:분기공 지대|forestEdge:화산 사면 숲 경계',
    props: 'basalt:굳은 현무암|bombs:화산탄|sulfur:유황 결정|charred:타다 남은 나무|human:관측 장비·묻힌 지붕|life:먼 새 떼·새싹',
    rare: 'lavaFountain:용암 분수|lavaTube:용암 동굴 입구|obsidian:흑요석 지대|volcLightning:화산 번개|acidLake:산성 청록 호수',
    interact: 'lavaCrack:용암 누르기|steam:증기 분출|ashWind:재 바람|rumble:땅 울림|seaSteam:용암-바다 증기',
    time: 'night:밤(용암 발광)|day:한낮 재 하늘|dusk:석양|dawn:새벽',
    weather: 'clear:맑음|ash:화산재 강하|overcast:흐림|storm:화산 폭풍',
    views: 'craterRim:분화구 가장자리|lavaRiver:용암 강 옆|steamFront:해안 증기 앞|calderaShore:칼데라 호숫가',
    liquid: 'lava',
  }),
  B('glacier', 'A', '빙하', {
    kind: 'glacier', climate: 'polar',
    types: 'tongue:빙하 혀|crevasses:크레바스 지대|valley:빙하 계곡|moraineLake:빙퇴석과 빙하호|seracs:세락 지대',
    props: 'floes:유빙·빙산|moraine:빙퇴석 바위|iceCaveMouth:얼음 동굴 입구|human:깃발·로프·텐트|life:바다새·물범',
    rare: 'iceCave:푸른 얼음 동굴|calving:빙하 붕괴|iceRelic:얼음 속 고대 유물|meltRiver:빙하 위 물길|moulin:빙하 물레구멍',
    interact: 'iceCrack:얼음 균열|calving:빙하 붕괴|pushFloe:물결·유빙 밀기|snowWind:눈바람|sparkle:얼음 반짝임',
    time: 'day:맑은 낮|lowSun:낮은 해|night:밤|dawn:새벽',
    weather: 'clear:맑음|overcast:흐림|snow:눈발|fog:안개',
    views: 'iceFront:얼음 벽 정면|crevasseEdge:크레바스 가|onIce:빙하 위|acrossLake:빙하호 건너편',
  }),
  B('snowfield', 'A', '빙원', {
    kind: 'snowfield', climate: 'polar',
    types: 'endless:끝없는 설원|hillsForest:눈 언덕과 침엽수|frozenLake:얼어붙은 호수|sastrugi:사스트루기 평원|snowRocks:눈 덮인 바위 지대',
    props: 'snowTrees:눈 덮인 침엽수|iceRocks:얼음 바위|drifts:눈더미|human:썰매 자국·오두막·이글루·장대|life:북극여우·순록·흰 올빼미',
    rare: 'iceColumns:얼음 기둥 숲|aurora:오로라|mammoth:얼음 속 매머드|glowLake:빛나는 얼음 호수|dogHouse:버려진 썰매 개 집',
    interact: 'blizzard:눈보라|snowTrail:눈 자국|iceCrack:얼음 호수 균열|creatures:생물 반응|shakeSnow:눈 털기',
    time: 'whiteNight:백야|polarNight:극야|day:한낮|dawn:새벽',
    weather: 'diamondDust:다이아몬드 더스트|blizzard:눈보라|whiteout:화이트아웃|snow:눈발',
    views: 'fieldEye:설원 눈높이|hill:언덕 위|onLake:호수 위|forestEdge:숲 가장자리',
    liquid: 'none',
  }),
  B('basaltCliffs', 'A', '주상절리 해안', {
    kind: 'cliffs', climate: 'temperate',
    types: 'cliffWall:주상절리 절벽|steps:기둥 계단|columnCave:기둥 해식 동굴|columnIsles:기둥 섬|cove:기둥 만',
    props: 'brokenColumns:부서진 기둥|tidePools:조수 웅덩이|seaweed:해조류|human:등대·데크 계단|life:바다새·물범·퍼핀',
    rare: 'glassCave:거대 유리기둥 동굴|columnArch:기둥 아치|glowGlass:빛나는 유리 기둥|blowhole:분수공|loneLighthouse:외딴 등대',
    interact: 'bigWave:파도 부서짐|ripple:물결·물 자국|glassChime:유리기둥 울림|creatures:바다새 반응',
    views: 'cliffTop:절벽 위|stepsBelow:기둥 계단 아래|seaFront:바다 쪽 정면|inCave:해식 동굴 안',
    palette: { water: ['#1A6E78', '#1D5F82', '#15506E'] },
  }),

  // ───────────── B 수중 ─────────────
  B('coralShallows', 'B', '산호 얕은 바다', {
    kind: 'seabed', underwater: true, climate: 'tropical',
    types: 'garden:산호 정원|moundsSand:산호 언덕과 모래 골|seagrassEdge:해초 평원 가장자리|lagoonFloor:석호 바닥|dropoff:산호 벽',
    props: 'corals:가지·탁자·뇌 산호|anemones:말미잘·성게·조개|sponges:해면·부채산호|life:열대어·흰동가리·거북이·가오리|human:닻·잠수 표지',
    rare: 'giantClam:대왕조개|coralArch:산호 아치|sunkStatue:가라앉은 동상|whaleShark:고래상어|spawning:산호 산란',
    interact: 'fish:물고기 떼 회피|anemoneClose:말미잘 오므라듦|silt:모래 피어오름|bubbles:거품|caustics:코스틱 흔들림',
    time: UW_LIGHT.map(([a, b]) => `${a}:${b}`).join('|'), weather: UW_WX,
    views: 'floor:바닥 가까이|underSurface:수면 바로 아래|mound:산호 언덕 위|wallEdge:산호 벽 가장자리',
  }),
  B('kelpForest', 'B', '해조 숲', {
    kind: 'seabed', underwater: true, climate: 'temperate',
    types: 'tallKelp:해조 기둥 숲|kelpClearing:해조 숲 빈터|rockKelp:바위 협곡 해조|kelpCliff:숲 가장자리 절벽',
    props: 'kelp:해조|rocks:바위·자갈|urchins:성게·불가사리|life:물고기·물범·해달·문어|human:부표 줄·통발',
    rare: 'kelpWreck:해조 숲 난파선|glowKelp:빛나는 해조|giantOctopus:거대 문어|kelpCathedral:빛기둥 성당|redKelp:붉은 해조 군락',
    interact: 'kelpPart:해조 헤치기|fish:물고기 떼 회피|swayWater:물결 흔들림|bubbles:거품|current:해류',
    time: 'rays:빛줄기|greenGloom:흐린 녹색 빛|dusk:석양 호박빛|stormLight:폭풍 위 출렁이는 빛|night:밤 발광', weather: UW_WX,
    views: 'floorUp:숲 바닥에서 위로|mid:숲 중간|clearingEdge:빈터 가장자리|underSurface:수면 바로 아래',
  }),
  B('seaMushrooms', 'B', '해저 버섯 숲', {
    kind: 'seabed', underwater: true,
    types: 'capForest:거대 버섯 갓 숲|mushHill:버섯 언덕|mushCave:버섯 동굴 입구|mushSlope:버섯 계단 사면',
    props: 'mushrooms:거대·작은 버섯|sporeClouds:포자 구름|vines:덩굴·해면|life:발광 물고기·해파리·새우',
    rare: 'mushTree:초거대 버섯 나무|sporeFountain:포자 분수|mushRuins:고대 구조물|airPocket:공기 주머니|glowEggs:빛나는 알',
    interact: 'sporePulse:포자·빛 맥동|jellyScatter:해파리 흩어짐|bubbles:거품|capBounce:갓 출렁임',
    time: 'blueGlow:푸른 발광|violetGlow:보라 발광|dimTop:위쪽 희미한 빛|sparkle:포자 반짝임', weather: UW_WX,
    views: 'underCap:갓 아래|hillTop:언덕 위|caveMouth:동굴 입구|above:숲 위',
  }),
  B('seaCanyon', 'B', '모래 평원·해저 협곡', {
    kind: 'seabed', underwater: true,
    types: 'sandPlain:모래 평원|rift:해저 균열|seaCliff:해저 절벽|rippleSand:모래 물결 평원|rockPillars:바위 기둥 평원',
    props: 'sandRipples:모래 물결|rocks:바위|sponges:해면·바다 풀|life:가오리·장어·넙치·정원장어|human:케이블·잔해',
    rare: 'endlessRift:끝없는 균열|giantSkeleton:거대 골격|sunkPlane:가라앉은 비행기|sandFall:모래 폭포|bubbleColumn:거품 기둥',
    interact: 'silt:모래 피어오름|flounder:넙치 드러남|eels:정원장어 숨음|swayWater:물결|bubbles:거품',
    time: 'blueDay:푸른 낮빛|rays:빛줄기|deepDark:깊이별 어둠|night:밤', weather: UW_WX,
    views: 'plain:평원 위|riftEdge:균열 가장자리|cliffBase:절벽 아래|inRift:균열 안에서 위로',
  }),
  B('hydrothermal', 'B', '열수구 지대', {
    kind: 'seabed', underwater: true,
    types: 'chimneyForest:검은 굴뚝 숲|ventPlain:열수구 평원|sulfurPools:유황 웅덩이|volcSlope:해저 화산 사면|whiteTowers:흰 굴뚝',
    props: 'chimneys:연기 뿜는 굴뚝|minerals:광물 결정|tubeWorms:관벌레 군락|life:흰 게·새우·문어',
    rare: 'giantChimney:거대 굴뚝 탑|seaLava:해저 용암|metalVein:금속 광맥|brinePool:소금물 호수|goldChimney:황금빛 굴뚝',
    interact: 'ventBurst:분출 강해짐|heatShimmer:아지랑이|wormsHide:관벌레 움츠림|bubbles:거품|creatures:생물 흩어짐',
    time: 'heatGlow:붉은 열빛|mineral:광물 반사|biolum:생물발광|lamp:탐사등', weather: UW_WX,
    views: 'between:굴뚝 사이|slope:사면 위|front:굴뚝 정면|low:평원 낮게',
  }),
  B('deepSea', 'B', '심해 해구', {
    kind: 'seabed', underwater: true,
    types: 'trenchFloor:해구 바닥|trenchWall:해구 벽|abyssPlain:심해 평원|seamount:해산|abyssCanyon:심해 협곡',
    props: 'marineSnow:마린 스노|sponges:해면·바다나리|deepCoral:심해 산호|life:아귀·해파리·오징어·발광 물고기',
    rare: 'whaleFall:고래 낙하|giantSquid:거대 오징어|jellySwarm:해파리 무리|unknownStructure:미지의 구조물|subWreck:잠수정 잔해',
    interact: 'bioPulse:생물발광 맥동|fish:물고기 회피|snowSwirl:마린 스노 소용돌이|anglerFollow:아귀 등불',
    time: 'dark:거의 어둠|biolum:생물발광|lamp:점광|faintBlue:위쪽 희미한 푸름', weather: UW_WX,
    views: 'floor:바닥 위|wall:해구 벽 앞|above:위에서 내려다봄|seamountTop:해산 꼭대기',
  }),
  B('brineRiver', 'B', '해저 발광 강', {
    kind: 'seabed', underwater: true, liquid: 'brine',
    types: 'brineRiver:염수 강|brineFall:염수 폭포|glowBank:발광 강가|brineLake:염수 호수',
    props: 'brine:염수 강|glowTrees:발광 나무형 식생|bones:뼈|life:발광 물고기·장어·게',
    rare: 'boneBridge:뼈 다리|bigBrineFall:염수 폭포|glowGrove:빛나는 나무 군락|brineRuins:염수 속 유적',
    interact: 'brineRipple:염수 수면 물결|glowPulse:식생 빛 맥동|creatures:생물 반응|lightDrops:빛 방울',
    time: 'greenGlow:초록 발광|tealGlow:청록 발광|dark:어두운 주변|brineSheen:염수 반사', weather: UW_WX,
    views: 'bank:강가|aboveRiver:강 위|fallFront:폭포 앞|onBridge:뼈 다리 위',
  }),
  B('underIce', 'B', '빙붕 아래 바다', {
    kind: 'seabed', underwater: true, climate: 'polar',
    types: 'iceCeiling:얼음 천장 아래|brinicles:브리니클|iceChannel:얼음 동굴 수로|bergRoots:빙산 뿌리',
    props: 'iceCeiling:얼음 천장|iceCrystals:얼음 결정|sponges:해저 해면|life:물범·크릴·얼음 물고기',
    rare: 'briForest:브리니클 숲|trapped:얼음 속 생물|holeBeam:천장 구멍 빛기둥|whaleUnder:얼음 아래 고래',
    interact: 'ceilingCrack:천장 균열 빛|krill:크릴 떼 회피|bubbleCeiling:천장에 고인 거품|briGrow:브리니클 자라남',
    time: 'blueThrough:천장 투과 푸른 빛|crackRays:틈 빛줄기|whiteNight:백야 빛|polarNight:극야 어둠', weather: UW_WX,
    views: 'underCeiling:천장 아래|floor:바닥|channel:수로 안|underHole:구멍 아래',
  }),
  B('aquarium', 'B', '아쿠아리움', {
    kind: 'tank', underwater: true,
    types: 'bigTank:큰 수조|tunnel:터널 수조|jellyTube:해파리 원통 수조|tropicalTank:열대 수조|plantTank:해초 수조',
    props: 'plants:수초|stones:돌·유목|decor:장식물|life:열대어·해파리·가오리·상어',
    rare: 'shark:상어|whaleShark:고래상어|jellyShow:해파리 쇼|wreckDecor:침몰선 장식|sunfish:개복치',
    interact: 'fish:물고기 회피·모여듦|glassTap:유리 두드리기|bubbles:거품|feed:먹이 주기',
    time: 'tankLight:수조 조명|darkHall:어두운 전시실|topLight:위 조명|jellyLight:해파리 조명', weather: 'calm:잔잔함|filter:여과 물결|plankton:반짝이는 입자|bubbles:기포',
    views: 'glassFront:유리 앞|inTunnel:터널 안|top:위에서|inTank:수조 안',
  }),
  B('seaCrystalCave', 'B', '수중 크리스탈 동굴', {
    kind: 'cave', underwater: true, enclosed: true,
    types: 'shallowCave:얕은 수중 동굴|crystalHall:크리스탈 홀|narrow:좁은 수로|mouthCave:입구 동굴',
    props: 'crystals:크리스탈 군집|rocks:바위|moss:해면·이끼|life:발광 물고기·새우',
    rare: 'crystalPillar:거대 크리스탈 기둥|airPocket:공기 주머니|fossilCrystal:크리스탈 속 화석|colorGrove:다른 색 군락',
    interact: 'crystalPulse:빛 울림·맥동|fish:물고기 회피|bubbles:거품|reflect:반사 따라가기',
    time: 'crystalGlow:크리스탈 발광|mouthLight:입구 빛|refracted:굴절 빛 무늬|dark:어둠', weather: UW_WX,
    views: 'inside:동굴 안|mouthIn:입구에서 안으로|hallCenter:홀 가운데|channel:수로 안',
  }),
  B('deepCrystalCave', 'B', '심층 수중 크리스탈 동굴', {
    kind: 'cave', underwater: true, enclosed: true,
    types: 'cavity:거대 크리스탈 동공|crystalRift:크리스탈 협곡|glowGrove:발광 크리스탈 숲|crystalWell:크리스탈 우물',
    props: 'giantCrystals:거대 크리스탈|veins:광맥|rocks:바위|life:심해 발광 생물',
    rare: 'heart:크리스탈 심장|trappedGiant:갇힌 거대 생물|ventCrystal:열수 크리스탈|crystalRain:크리스탈 비',
    interact: 'chainPulse:연쇄 빛 울림|creatures:생물 반응|resonance:공명음|bubbles:거품',
    time: 'crystalGlow:크리스탈 발광|dark:어둠|colorBleed:색 번짐|pulse:맥동 빛', weather: UW_WX,
    views: 'center:동공 가운데|rift:협곡 안|wellEdge:우물 가장자리|grove:숲 안',
  }),
  B('coralExpanse', 'B', '산호 지대', {
    kind: 'seabed', underwater: true, climate: 'tropical',
    types: 'expanse:광대한 산호 지대|coralTowers:거대 산호 구조물|coralCliff:산호 절벽|coralCave:산호 동굴',
    props: 'giantCoral:거대 산호|sponges:해면|seagrass:해초|life:대형 물고기 떼·가오리·거대 생물 그림자',
    rare: 'archCorridor:산호 아치 회랑|migration:거대 생물 무리|glowCoral:발광 산호 숲|coralRuins:고대 산호 유적',
    interact: 'fluorPulse:형광 맥동|fish:물고기 떼 회피|bubbles:거품|current:해류',
    time: 'blueDay:낮 푸른 빛|rays:빛줄기|deepDark:깊이별 어둠|night:밤 형광', weather: UW_WX,
    views: 'above:산호 위|cliffEdge:절벽 가장자리|corridor:회랑 안|caveMouth:동굴 입구',
  }),

  // ───────────── C 지하 ─────────────
  B('crystalCave', 'C', '크리스탈 동굴', {
    kind: 'cave', enclosed: true, liquid: 'none',
    types: 'cavity:동공|speleoHall:종유석·석순 회랑|pillarHall:기둥 홀|crystalGarden:크리스탈 정원|shaft:크리스탈 수직갱',
    props: 'crystals:크리스탈|speleo:종유석·석순|pearls:동굴 진주·유석|life:박쥐·동굴 곤충',
    rare: 'selenite:초거대 크리스탈 기둥|crystalLake:지하 크리스탈 호수|geode:정동|glowCore:빛나는 핵|prismHall:무지개 굴절 홀',
    interact: 'crystalPulse:크리스탈 맥동·울림|drip:물방울|creatures:박쥐 반응|reflect:반사 따라가기',
    time: 'crystalGlow:크리스탈 발광|ceilingCrack:천장 틈 빛|prism:굴절 무지개|lantern:등불', weather: CAVE_WX,
    views: 'center:동공 가운데|hallMouth:회랑 입구|low:바닥 낮게|pillarTop:기둥 위',
  }),
  B('glowMushroomCave', 'C', '발광 버섯 동굴', {
    kind: 'cave', enclosed: true,
    types: 'mushForest:버섯 숲 동굴|mushHill:버섯 언덕|creekMush:지하 개울가|pillarHall:버섯 기둥 홀',
    props: 'glowMush:발광 버섯|spores:포자|moss:이끼|life:발광 곤충·도롱뇽',
    rare: 'capRoof:거대 버섯 갓 지붕|sporeStorm:포자 폭풍|eatenHomes:먹힌 옛 거주지|colorRing:색이 바뀌는 고리',
    interact: 'sporePulse:포자·빛 퍼짐|creatures:곤충 흩어짐|ripple:개울 물결|capBounce:버섯 튕김',
    time: 'blueGlow:푸른 발광|greenGlow:초록 발광|pinkGlow:분홍·보라 발광|sparkle:포자 반짝임', weather: CAVE_WX,
    views: 'forest:버섯 숲 안|hill:언덕 위|creek:개울가|underCap:갓 아래',
  }),
  B('undergroundLake', 'C', '지하 호수', {
    kind: 'cave', enclosed: true,
    types: 'mirror:거울 지하 호수|beamLake:빛기둥 호수|caveRiver:동굴 강|islandLake:석순 섬 호수',
    props: 'clearWater:맑은 물|speleo:석순|rockIsles:바위 섬|life:동굴 물고기|human:나룻배·등불',
    rare: 'beam:천장 구멍 빛기둥|sunkRuins:잠긴 유적|glowWater:발광 물|caveFall:지하 폭포',
    interact: 'ripple:물결·물 자국|drip:물방울 파문|creatures:물고기 반응|boatRock:나룻배 흔들림',
    time: 'beam:천장 빛기둥|lantern:등불|darkReflect:어둠 반사|shimmer:물빛 일렁임', weather: CAVE_WX,
    views: 'shore:호숫가|surface:수면 위|boat:나룻배 위|underBeam:틈 아래',
  }),
  B('lavaCave', 'C', '용암 동굴', {
    kind: 'cave', enclosed: true, liquid: 'lava',
    types: 'tube:용암 튜브|lavaLakeHall:용암 호수 홀|cooledHall:굳은 용암 회랑|lavaRiverGorge:용암 강 협곡',
    props: 'lava:흐르는 용암|obsidian:흑요석|sulfur:유황|columns:굳은 용암 기둥',
    rare: 'lavaFall:용암 폭포|obsidianHall:흑요석 결정 홀|skyHole:천장 구멍 하늘|risingRuins:떠오르는 유적',
    interact: 'lavaCrack:용암 갈라짐 빛|heatShimmer:열기 아지랑이|steam:증기|sparks:불똥',
    time: 'lavaGlow:용암 빛|obsidianSheen:흑요석 반사|steamScatter:증기 산란|skyHole:천장 구멍 빛', weather: CAVE_WX,
    views: 'lakeShore:용암 호숫가|hall:회랑 안|aboveRiver:용암 강 위|hallTop:홀 위',
  }),

  // ───────────── D 환상 ─────────────
  B('floatingIslands', 'D', '떠 있는 섬', {
    kind: 'floating', liquid: 'none',
    types: 'chunks:구름 위 덩어리 섬|fallIsle:허공 폭포 섬|rootIsle:뿌리 늘어진 섬|bridged:섬 사이 다리|archipelago:섬 무리',
    props: 'grassTrees:풀·나무|roots:드리운 뿌리|rocks:바위|human:밧줄 다리·정자·등불|life:새 떼·하늘 고래',
    rare: 'skyWhale:하늘 고래|brokenTemple:부서진 하늘 사원|invertedIsle:거꾸로 선 섬|crystalCore:빛나는 수정 핵',
    interact: 'pushIsle:섬 밀기|spray:폭포 물안개|cloudPart:구름 헤치기|creatures:생물 반응',
    time: 'dawn:구름바다 해돋이|day:한낮|dusk:석양|night:밤(별)', weather: 'clear:맑음|cloudShower:구름 소나기|fog:안개|overcast:흐림',
    views: 'isleEdge:섬 가장자리|between:섬 사이 허공|aboveClouds:구름 위|below:섬 아래에서 올려다봄',
  }),
  B('crystalForest', 'D', '크리스탈 숲', {
    kind: 'plains', liquid: 'water',
    types: 'crystalTrees:결정 나무 숲|crystalMeadow:결정 초원|crystalValley:결정 계곡|crystalLakeside:결정 호숫가',
    props: 'crystalTrees:결정 나무|crystalGrass:결정 풀|rocks:바위|life:유리 나비·빛 새',
    rare: 'giantCrystalTree:거대 결정 나무|rainbowSplit:빛 분산 무지개|crystalLake:결정 호수|singing:노래하는 결정',
    interact: 'crystalPulse:결정 울림·맥동|reflect:굴절 따라가기|creatures:생물 반응|wind:결정 풀 바람',
    time: 'day:한낮 분산 빛|dusk:석양|night:밤 발광|dawn:새벽', weather: 'clear:맑음|crystalSnow:결정 눈|fog:안개|overcast:흐림',
    views: 'inside:숲 안|hill:언덕 위|lakeside:호숫가|underTree:나무 아래',
  }),
  B('worldTree', 'D', '거대 나무', {
    kind: 'worldTree', liquid: 'water',
    types: 'branches:가지 위 생태|rootWorld:뿌리 아래 세계|crown:수관 위|spiralPath:나선 길',
    props: 'bigBranches:거대 가지|moss:이끼|airGardens:공중 정원|human:가지 위 마을·사다리|life:새·작은 짐승',
    rare: 'glowFruit:빛나는 열매|trunkShrine:줄기 속 성소|rootLake:뿌리 아래 호수|branchFall:가지 위 폭포',
    interact: 'sway:잎 흔들기|fruitDrop:열매 떨어짐|creatures:생물 반응|wind:바람',
    time: 'day:잎 사이 빛|dusk:석양|night:밤(빛나는 열매)|dawn:새벽', weather: 'clear:맑음|rain:비|mist:안개|overcast:흐림',
    views: 'onBranch:가지 위|underRoots:뿌리 아래|farUp:멀리서 올려다봄|aboveCrown:수관 위',
  }),
  B('cloudSea', 'D', '구름바다·하늘 섬', {
    kind: 'floating', liquid: 'none',
    types: 'endless:끝없는 구름바다|skyIsles:구름 위 섬|cloudFalls:구름 폭포|thunderheads:뇌운 사이',
    props: 'cloudMasses:구름 덩어리|smallIsles:작은 섬|lights:빛|life:하늘 물고기·새',
    rare: 'cloudCastle:구름 속 성|rainbowRing:무지개 고리|stormSpirit:번개 정령|cloudWhale:구름 고래',
    interact: 'cloudPart:구름 헤치기·휘젓기|lightning:번개|creatures:생물 반응|cloudFlow:구름 폭포 흐름',
    time: 'dawn:일출|dusk:석양|day:한낮|night:밤(달)', weather: 'clear:맑음|storm:뇌운|fog:안개|overcast:흐림',
    views: 'above:구름 위|inside:구름 속|onIsle:섬 위|stormFront:뇌운 앞',
  }),
  B('mirrorFlat', 'D', '거울 소금 평원', {
    kind: 'saltflat', liquid: 'water',
    types: 'mirror:하늘을 비추는 물막|polygons:소금 다각형 평원|saltIsle:소금 섬|lakeEdge:소금 호수 가장자리',
    props: 'saltPolygons:소금 다각형|saltMounds:소금 더미|human:발자국·먼 차량|life:홍학',
    rare: 'perfectMirror:완전한 거울|starMirror:별 반사|saltTower:소금 결정 탑|pinkLake:분홍 소금 호수',
    interact: 'ripple:물결이 거울을 깸|sandTrail:발자국|creatures:홍학 반응|sparkle:소금 반짝임',
    time: 'dawn:일출|dusk:석양|day:한낮|night:밤(은하수 반사)', weather: 'clear:맑음|overcast:흐림|fog:안개|rain:비',
    views: 'eye:평원 눈높이|low:낮게|onIsle:소금 섬 위|top:위에서 내려다봄',
  }),

  // ───────────── E 외계 ─────────────
  ...[
    ['alienMeadow', '이국 초원 행성', 'plains', 'meadow:이국 풀 평원|oddForest:기묘한 나무 숲|roundHills:둥근 언덕|poolPlain:물웅덩이 평원', 'alienPlants:이국 식물|rocks:바위|life:초식 무리·날짐승|human:착륙선·신호기', 'bigMoon:거대 위성 근접|glowPlants:빛나는 식물 군락|alienPillars:고대 외계 기둥|floatRocks:떠다니는 바위', 'plantRecoil:식물 움츠림·튕김|herd:무리 반응|wind:바람|pollenLight:꽃가루 빛', 'meadow:들판|hill:언덕 위|forestEdge:숲 가장자리|lander:착륙선 옆', 'water'],
    ['toxicWorld', '독성 행성', 'wetland', 'sporeSwamp:포자 안개 늪|bloatForest:부풀어 오른 식물 숲|toxicPools:독성 웅덩이 평원|acidCanyon:산성 비 협곡', 'sporePods:포자 주머니|toxicPools:발광 독성 웅덩이|thorns:가시 식물|life:기어 다니는 생물', 'sporeStorm:포자 폭풍|sporeTower:거대 포자 탑|toxicLakeIsle:독성 호수 섬|purifier:버려진 정화 기지', 'podPop:포자 주머니 터뜨림|ripple:웅덩이 물결|creatures:생물 반응|mistPart:안개 헤치기', 'fog:안개 속|poolEdge:웅덩이 가|canyonTop:협곡 위|towerBase:포자 탑 아래', 'toxic'],
    ['radioactiveWorld', '방사능 행성', 'canyon', 'glowPlain:녹광 결정 평원|radCanyon:방사능 협곡|glassLand:유리화된 대지|crystalMount:결정 산', 'radCrystals:빛나는 결정|cracks:금 간 땅|meltRock:녹은 바위|life:방사능 생물', 'giantRadCrystal:거대 빛 결정|radStorm:방사능 폭풍|crashedShip:추락한 우주선|crystalGeyser:결정 간헐천', 'crystalPulse:결정 맥동|groundCrack:지면 빛 균열|storm:폭풍|shatter:결정 깨짐', 'plain:평원|canyon:협곡|mountTop:결정 산 위|wreck:우주선 잔해 옆', 'none'],
    ['iceWorld', '얼음 행성', 'snowfield', 'spires:얼음 첨탑|iceOcean:얼음 바다|iceCaves:얼음 동굴|geyserPlain:간헐천 평원', 'iceSpires:얼음 첨탑|iceFlowers:얼음 꽃|snow:눈|life:얼음 생물', 'iceGeyser:얼음 간헐천|frozenGiant:얼어붙은 거대 생물|ringedSky:고리 행성 하늘|iceCity:얼음 속 빛 도시', 'iceCrack:얼음 균열|geyser:간헐천 분출|snowWind:눈바람|sparkle:얼음 꽃 반짝임', 'spires:첨탑 사이|ocean:얼음 바다 위|caveMouth:동굴 입구|geyser:간헐천 앞', 'none'],
    ['barrenWorld', '메마른 바위 행성', 'craters', 'craterPlain:크레이터 평원|rockPlateau:바위 고원|barrenCanyon:협곡|archDesert:바위 아치 사막', 'rocks:바위|craters:크레이터|dust:먼지|human:탐사 기지·로버 자국', 'ringedSky:거대 고리 행성 하늘|meteor:운석 낙하|abandonedBase:버려진 기지|alienRelic:거대 외계 유물', 'lowGDust:저중력 먼지|meteor:운석|rover:로버 반응|rollRock:바위 굴림', 'craterRim:크레이터 가|plateau:고원 위|canyon:협곡 안|base:기지 옆', 'none'],
    ['megaflora', '거대 식물 행성', 'plains', 'megaForest:거대 식물 숲|megaFlowers:거대 꽃 평원|megaMush:거대 버섯 숲|vineCanyon:거대 덩굴 협곡', 'megaStems:거대 줄기·잎|megaFlowers:거대 꽃|pollen:꽃가루|life:거대 곤충', 'glowMegaFlower:빛나는 거대 꽃|pollenStorm:꽃가루 폭풍|giantSeed:거대 씨앗|flytrap:식충 식물 거인', 'sway:잎 흔들기|petals:꽃가루 날림|creatures:생물 반응|flowerClose:꽃 오므림', 'groundUp:바닥에서 올려다봄|onLeaf:잎 위|inFlower:꽃 안|above:숲 위', 'water'],
    ['asteroidField', '소행성·무중력 암석', 'asteroids', 'drift:떠다니는 바위 무리|bigRock:큰 소행성 표면|shattered:부서진 행성 잔해|iceBelt:얼음 소행성대', 'rocks:바위|iceChunks:얼음 조각|dust:먼지|human:채굴 장비·신호기', 'oreRock:빛나는 광맥 소행성|megaStructure:부서진 거대 구조물|comet:혜성|lonelyHouse:소행성 위 외딴 집', 'pushRock:바위 밀기|debris:충돌 파편|dust:먼지|spin:회전', 'among:무리 사이|surface:소행성 표면|far:무리 밖 멀리|inside:잔해 안', 'none'],
    ['glowOceanWorld', '발광 바다 행성', 'shore', 'glowSea:발광 밤바다|glowCoast:발광 해안|glowIsle:발광 섬|glowLagoon:발광 산호 석호', 'glowWaves:발광 물결|rocks:바위|alienPlants:이국 식물|life:발광 해양 생물', 'glowGiant:거대 발광 생물|twinMoons:위성 두 개|glowFall:발광 폭포|lightVortex:빛 소용돌이', 'glowRipple:물이 빛으로 번짐|creatures:생물 반응|waveLight:파도 빛|glowSpray:발광 물보라', 'shore:해안|surface:수면 위|isle:섬 위|halfUnder:물속 반쯤', 'glow'],
  ].map(([key, label, kind, types, props, rare, interact, views, liquid]) => B(key, 'E', label, {
    kind, types, props, rare, interact, views, liquid, space: kind === 'asteroids',
    time: 'alienDay:낮(이국 하늘)|twinSuns:두 개의 해|moonNight:위성이 뜬 밤|ringSky:행성 고리 하늘',
    weather: 'clear:맑음|alienStorm:행성 폭풍|fog:안개|overcast:흐림',
    sky: { alien: true },
  })),

  // ───────────── F 인공·도시 ─────────────
  ...[
    ['medievalVillage', '중세 마을', 'hillTown:언덕 마을|riverTown:강가 마을|forestTown:숲 속 마을|farmland:농촌|lakeTown:호숫가 마을', 'houses:초가·목조 집|walls:돌담|mills:풍차·우물|fields:밭|life:사람·가축', 'festival:축제|witchHut:마녀의 오두막|greatTree:고목 광장|pilgrims:순례자 행렬', 'windmill:풍차 돌리기|chimney:굴뚝 연기|creatures:가축 반응|lanterns:등불 켜기', 'above:마을 위|square:광장 눈높이|hillRoad:언덕 길|acrossRiver:강 건너'],
    ['castle', '성채', 'hillCastle:언덕 위 성|walledCity:성곽 도시|seaFort:해안 요새|cliffCastle:절벽 성|lakeCastle:호수 위 성', 'walls:성벽|towers:탑|gate:성문·다리|flags:깃발|town:성 아래 마을', 'dragonNest:용의 둥지|secretPath:비밀 통로|castleAurora:성 위 오로라|siege:공성 흔적', 'flags:깃발 바람|gate:성문|torches:횃불|ripple:해자 물결', 'below:성 아래|onWall:성벽 위|towerTop:탑 꼭대기|farHill:멀리 언덕'],
    ['industrialCity', '근대 도시', 'brickSteam:벽돌·증기 도시|canalCity:운하 도시|ironworks:철교와 공장|stationStreet:기차역 거리', 'brick:벽돌 건물|stacks:굴뚝|gaslamps:가스등|canal:운하|engines:증기 기관', 'airship:비행선|clockTower:시계탑|ironBridge:대형 철교|crystalPalace:박람회 유리궁', 'steam:증기|lanterns:가스등|ripple:운하 물결|train:기차 지나감', 'canalSide:운하 옆|roof:지붕 위|onBridge:철교 위|station:역 앞'],
    ['harborCity', '항구 도시', 'port:항구|hillPort:언덕 항구 마을|lighthouseCape:등대 곶|fishingVillage:어촌|canalPort:운하 항구', 'boats:배|docks:부두|warehouses:창고·크레인|lighthouse:등대|fishMarket:어시장', 'tallShip:대형 범선|fireworks:축제 불꽃|seaMonster:바다 괴물 그림자|ghostShip:유령선', 'ripple:물결|boatRock:배 흔들림|creatures:갈매기|beacon:등대 빛', 'dock:부두|hill:언덕 위|lighthouseTop:등대 위|fromSea:바다에서 항구 쪽'],
    ['modernCity', '현대 도시', 'towers:빌딩 숲|riverside:강변 도시|suburb:주택가|nightscape:야경|seaside:해안 도시', 'highrise:고층 빌딩|roads:도로·차량 불빛|parks:공원|bridges:다리', 'megaTower:초고층 탑|fireworks:불꽃놀이|ufo:비행 물체|blackoutStars:정전 별하늘', 'lightsOn:불빛 켜짐|traffic:차량 흐름|rainReflect:비 반사|signals:신호등', 'rooftop:옥상|street:거리|acrossRiver:강 건너|sky:하늘에서'],
    ['cyberpunk', '사이버펑크 도심', 'neonCore:네온 도심|skyways:고가 도로 층|slumAlley:빈민가 골목|corpTower:거대 기업 탑|waterMarket:수상 시장', 'neon:네온 간판|holograms:홀로그램|skyways:고가 도로|flyingCars:비행 차량|cables:전선 다발', 'giantHolo:거대 홀로그램|corpTop:기업 탑 정상|blackout:정전|adBlimp:광고 비행선', 'neonFlicker:네온 깜빡임|rainReflect:비 웅덩이 반사|holoReact:홀로그램 반응|flyBy:비행 차량', 'alley:골목|skyway:고가 위|towerTop:탑 위|carSide:비행 차량 옆'],
    ['spaceStation', '우주정거장', 'orbital:행성 궤도 정거장|ringStation:고리형 정거장|asteroidBase:소행성 기지|moonBase:달 표면 기지', 'modules:모듈|solar:태양광 판|dockedShips:도킹 우주선|planet:행성 배경', 'bigShip:대형 함선 도착|eclipse:일식|auroraOrbit:오로라 궤도|spacewalker:우주 유영자', 'rotate:회전|lights:불빛|shipTraffic:우주선 출입|solarTilt:태양광 판 각도', 'outside:정거장 밖|window:창 안|dock:도킹 구역|far:멀리서'],
  ].map(([key, label, types, props, rare, interact, views]) => B(key, 'F', label, {
    kind: key === 'spaceStation' ? 'station' : 'town', types, props, rare, interact, views,
    liquid: ['riverTown', 'industrialCity', 'harborCity', 'modernCity', 'castle', 'cyberpunk'].includes(key) ? 'water' : 'water',
    space: key === 'spaceStation', climate: key === 'spaceStation' ? null : 'temperate',
    time: 'dawn:새벽|day:한낮|dusk:석양|night:밤(창문 불빛)',
    weather: 'clear:맑음|rain:비|snow:눈|fog:안개',
  })),
];

export const BIOME_KEYS = BIOMES.map((b) => b.key);
export const BIOME_BY_KEY = Object.fromEntries(BIOMES.map((b) => [b.key, b]));
export const FAMILIES = { A: '지상 자연', B: '수중', C: '지하', D: '환상', E: '외계', F: '인공·도시' };

// Common advanced options (WORLDGEN.md "생성기 화면 · 고급 옵션"); null = seed decides.
export const COMMON_OPTIONS = {
  terrain: { height: null, relief: null, waterRatio: null },     // 0..1 sliders
  density: null,                                                 // props density 0..1
  time: null, weather: null,                                     // pinned ids
  climate: null, season: null,                                   // tropical|temperate|cold|polar ; spring|summer|autumn|winter
  tint: null,                                                    // -1..1 hue / warmth shift
  liquid: { kind: null, color: null },                           // water|lava|acid|mercury|blood|glow ; '#hex'
  devastation: { dead: 0, burnt: 0, toxic: 0, ruins: 0, flooded: 0, overgrown: 0, supernatural: 0 },
  columns: { on: null, glass: 0, glassColor: '#3FE0C0' },        // 주상절리 + 유리기둥 군집
  mine: false,                                                   // 버려진 광산
  strata: { on: null, strength: 0.6, bands: 5 },
  allow: {},                                                     // { props: {id:false}, rare: {...}, types: {...}, ... }
  rareForce: null,                                               // pin a rare feature id
};

export const CLIMATES = L('tropical:열대|temperate:온대|cold:한대|polar:극지|arid:건조');
export const SEASONS = L('spring:봄|summer:여름|autumn:가을|winter:겨울');
export const LIQUIDS = L('water:물|lava:용암|acid:산성액|mercury:수은|blood:붉은 액체|glow:발광 액체|brine:염수|toxic:독성 액체');
export const DEVASTATION = L('dead:고사·메마름|burnt:불탐·재|toxic:오염·변이|ruins:폐허화|flooded:수몰|overgrown:식물 잠식|supernatural:초자연 멸망');
