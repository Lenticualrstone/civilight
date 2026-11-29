package io.github.lenticualrstone.civilight.domain.cast.field

import io.github.lenticualrstone.civilight.domain.cast.CastCopy
import io.github.lenticualrstone.civilight.domain.cast.EditContext
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.OrderKeys
import io.github.lenticualrstone.civilight.model.app.LibraryEntry
import io.github.lenticualrstone.civilight.model.cast.CalcSpec
import io.github.lenticualrstone.civilight.model.cast.DatePrecision
import io.github.lenticualrstone.civilight.model.cast.EntityKind
import io.github.lenticualrstone.civilight.model.cast.FieldDef
import io.github.lenticualrstone.civilight.model.cast.FieldLinkTargetKind
import io.github.lenticualrstone.civilight.model.cast.FieldType
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.nfc
import io.github.lenticualrstone.civilight.model.open
import io.github.lenticualrstone.civilight.model.project.FieldBundle

/** One field of a start bundle; [origin] is the permanent bundle id (`basic.birth`). */
data class BundleField(
    val origin: String,
    val field: NewField,
    /** For `계산`: the origin of the source field. */
    val calcSourceOrigin: String? = null,
)

/** What `항목 더하기` did. */
data class BundleResult(val doc: ProjectDoc, val added: List<FieldDef>)

/**
 * Start bundles (CST-24): `기본`, `게임 프로필`, `비어 있음`, `다른 프로젝트에서`. Applying one only
 * adds missing fields (matched by bundle id, else by name) and never changes existing fields or
 * values. The default is always `기본`.
 */
object FieldBundles {
    const val ROW_TITLE = "인물 항목"
    val DEFAULT: FieldBundle = FieldBundle.BASIC

    fun label(bundle: FieldBundle): String = when (bundle) {
        FieldBundle.BASIC -> "기본"
        FieldBundle.GAME_PROFILE -> "게임 프로필"
        FieldBundle.EMPTY -> "비어 있음"
        FieldBundle.FROM_PROJECT -> "다른 프로젝트에서"
        FieldBundle.TEMPLATE -> "템플릿"
    }

    /** Picker order. */
    val PICKER: List<FieldBundle> = listOf(FieldBundle.BASIC, FieldBundle.GAME_PROFILE, FieldBundle.EMPTY, FieldBundle.FROM_PROJECT)

    private fun f(origin: String, field: NewField, calcSourceOrigin: String? = null) = BundleField(origin, field.copy(bundleOrigin = origin), calcSourceOrigin)

    /** `기본`: 출생 (날짜 · 연도) · 나이 (계산) · 생일 (기념일) · 소속 (연결 · 세력) · 성격 (긴 글). */
    val BASIC: List<BundleField> = listOf(
        f(FieldReader.ORIGIN_BIRTH, NewField("출생", FieldType.DATE, datePrecision = DatePrecision.YEAR)),
        f(FieldReader.ORIGIN_AGE, NewField("나이", FieldType.CALC, inHeader = true, inList = true), calcSourceOrigin = FieldReader.ORIGIN_BIRTH),
        f(FieldReader.ORIGIN_BIRTHDAY, NewField("생일", FieldType.ANNIVERSARY)),
        f(
            "basic.affiliation",
            NewField("소속", FieldType.LINK, inHeader = true, inList = true, inFilter = true, linkTargetKind = FieldLinkTargetKind.FACTION),
        ),
        f("basic.personality", NewField("성격", FieldType.LONG_TEXT)),
    )

    /** `게임 프로필` = 기본 + 코드네임 · 성별 · 종족 · 출신지 · 신장 · 특기. */
    val GAME_PROFILE: List<BundleField> = BASIC + listOf(
        f("gameProfile.codename", NewField("코드네임", FieldType.SHORT_TEXT, shortTextMultiple = false)),
        f("gameProfile.gender", NewField("성별", FieldType.CHOICE, inFilter = true, options = listOf("여", "남", "밝히지 않음"), allowFreeText = false)),
        f(
            "gameProfile.species",
            NewField("종족", FieldType.CHOICE, inHeader = true, inFilter = true, options = listOf("인간", "수인", "요정", "자동인형"), allowFreeText = false),
        ),
        f("gameProfile.origin", NewField("출신지", FieldType.LINK, inFilter = true, linkTargetKind = FieldLinkTargetKind.PLACE)),
        f("gameProfile.height", NewField("신장", FieldType.NUMBER, inHeader = true, unit = "cm", exportName = "height")),
        f(
            "gameProfile.specialty",
            NewField("특기", FieldType.MULTI_CHOICE, inFilter = true, options = listOf("등불 수리", "길 찾기", "검술", "기록", "흥정", "성직자", "치료")),
        ),
    )

    /** (0.9.0) Standard Nation (`국가`) starter field bundle for `EntityKind.FACTION`. */
    val NATION_DEFAULTS: List<BundleField> = listOf(
        f("nation.polity", NewField("정체", FieldType.CHOICE, entityKind = EntityKind.FACTION, inHeader = true, inFilter = true, options = listOf("제국", "왕국", "공화국", "연방", "신정국", "자치령", "도시국가"), allowFreeText = true)),
        f("nation.ruler", NewField("통치자", FieldType.SHORT_TEXT, entityKind = EntityKind.FACTION, inHeader = true, inList = true)),
        f("nation.population", NewField("인구", FieldType.SHORT_TEXT, entityKind = EntityKind.FACTION)),
        f("nation.ideology", NewField("국교 · 이념", FieldType.SHORT_TEXT, entityKind = EntityKind.FACTION, inFilter = true)),
        f("nation.military", NewField("군사력 · 전력", FieldType.SHORT_TEXT, entityKind = EntityKind.FACTION)),
        f("nation.economy", NewField("경제 · 특산물", FieldType.SHORT_TEXT, entityKind = EntityKind.FACTION)),
        f("nation.diplomacy", NewField("외교 성향", FieldType.LONG_TEXT, entityKind = EntityKind.FACTION)),
        f("nation.history", NewField("건국 · 역사", FieldType.LONG_TEXT, entityKind = EntityKind.FACTION)),
        f("nation.secret", NewField("비밀 정보", FieldType.LONG_TEXT, entityKind = EntityKind.FACTION, isSecret = true)),
    )

    /** (0.9.0) Standard Faction/Organization (`조직 · 세력`) starter field bundle for `EntityKind.FACTION`. */
    val FACTION_DEFAULTS: List<BundleField> = listOf(
        f("faction.kind", NewField("유형", FieldType.CHOICE, entityKind = EntityKind.FACTION, inHeader = true, inFilter = true, options = listOf("길드", "기사단", "교단", "상단", "기업", "무장단체", "비밀결사", "학파"), allowFreeText = true)),
        f("faction.leader", NewField("수장", FieldType.SHORT_TEXT, entityKind = EntityKind.FACTION, inHeader = true, inList = true)),
        f("faction.scale", NewField("규모", FieldType.SHORT_TEXT, entityKind = EntityKind.FACTION)),
        f("faction.goal", NewField("목적 · 강령", FieldType.LONG_TEXT, entityKind = EntityKind.FACTION)),
        f("faction.activity", NewField("주요 활동", FieldType.LONG_TEXT, entityKind = EntityKind.FACTION)),
        f("faction.secret", NewField("비밀 정보", FieldType.LONG_TEXT, entityKind = EntityKind.FACTION, isSecret = true)),
    )

    /** (0.9.0) Corporation (`기업`) category fields for `EntityKind.FACTION`. */
    val FACTION_CORP_DEFAULTS: List<BundleField> = listOf(
        f("faction.corp.industry", NewField("업종 · 산업", FieldType.SHORT_TEXT, entityKind = EntityKind.FACTION, inHeader = true, inFilter = true)),
        f("faction.corp.ceo", NewField("대표자", FieldType.SHORT_TEXT, entityKind = EntityKind.FACTION, inHeader = true, inList = true)),
        f("faction.corp.hq", NewField("본사 위치", FieldType.LINK, entityKind = EntityKind.FACTION, linkTargetKind = FieldLinkTargetKind.PLACE)),
        f("faction.corp.assets", NewField("규모 · 자산", FieldType.SHORT_TEXT, entityKind = EntityKind.FACTION)),
        f("faction.corp.products", NewField("주력 제품 · 기술", FieldType.LONG_TEXT, entityKind = EntityKind.FACTION)),
        f("faction.corp.affiliates", NewField("계열사 · 제휴", FieldType.LONG_TEXT, entityKind = EntityKind.FACTION)),
        f("faction.secret", NewField("비밀 정보", FieldType.LONG_TEXT, entityKind = EntityKind.FACTION, isSecret = true)),
    )

    /** (0.9.0) Armed group (`무장단체`) category fields for `EntityKind.FACTION`. */
    val FACTION_ARMED_DEFAULTS: List<BundleField> = listOf(
        f("faction.armed.type", NewField("무장 유형", FieldType.CHOICE, entityKind = EntityKind.FACTION, inHeader = true, inFilter = true, options = listOf("정규군", "용병단", "반군", "기사단", "민병대", "암살단", "사병조직"), allowFreeText = true)),
        f("faction.armed.commander", NewField("지휘관", FieldType.SHORT_TEXT, entityKind = EntityKind.FACTION, inHeader = true, inList = true)),
        f("faction.armed.troops", NewField("병력 규모", FieldType.SHORT_TEXT, entityKind = EntityKind.FACTION)),
        f("faction.armed.gear", NewField("주력 장비 · 전술", FieldType.LONG_TEXT, entityKind = EntityKind.FACTION)),
        f("faction.armed.zone", NewField("활동 지역", FieldType.LINK, entityKind = EntityKind.FACTION, linkTargetKind = FieldLinkTargetKind.PLACE)),
        f("faction.armed.rivals", NewField("적대 · 우호 세력", FieldType.LONG_TEXT, entityKind = EntityKind.FACTION)),
        f("faction.secret", NewField("비밀 정보", FieldType.LONG_TEXT, entityKind = EntityKind.FACTION, isSecret = true)),
    )

    /** (0.9.0) Deduplicated union of all Nation / Faction category fields for shared project pools. */
    val FACTION_ALL_PRESET: List<BundleField> =
        (NATION_DEFAULTS + FACTION_DEFAULTS + FACTION_CORP_DEFAULTS + FACTION_ARMED_DEFAULTS)
            .distinctBy { it.field.name }

    /** (0.9.0) Common Event (`사건 공통`) starter fields for `EntityKind.EVENT`. */
    val EVENT_COMMON_DEFAULTS: List<BundleField> = listOf(
        f("event.category", NewField("사건 유형", FieldType.CHOICE, entityKind = EntityKind.EVENT, inHeader = true, inFilter = true, options = listOf("전쟁 · 전투", "정치 · 조약", "재해 · 사고", "발견 · 기술", "종교 · 문화", "경제", "범죄 · 음모", "기타"), allowFreeText = true)),
        f("event.cause", NewField("발발 원인", FieldType.LONG_TEXT, entityKind = EntityKind.EVENT)),
        f("event.parties", NewField("핵심 당사자", FieldType.SHORT_TEXT, entityKind = EntityKind.EVENT, inHeader = true)),
        f("event.aftermath", NewField("결과 · 여파", FieldType.LONG_TEXT, entityKind = EntityKind.EVENT)),
        f("event.secret", NewField("비밀 내막", FieldType.LONG_TEXT, entityKind = EntityKind.EVENT, isSecret = true)),
    )

    /** (0.9.0) War / Battle (`전쟁 · 전투`) category fields for `EntityKind.EVENT`. */
    val EVENT_WAR_DEFAULTS: List<BundleField> = listOf(
        f("event.war.belligerents", NewField("교전 세력", FieldType.LINK, entityKind = EntityKind.EVENT, inHeader = true, linkTargetKind = FieldLinkTargetKind.FACTION)),
        f("event.war.front", NewField("전장 · 작전 지역", FieldType.LINK, entityKind = EntityKind.EVENT, linkTargetKind = FieldLinkTargetKind.PLACE)),
        f("event.war.commanders", NewField("지휘관", FieldType.SHORT_TEXT, entityKind = EntityKind.EVENT)),
        f("event.war.strength", NewField("동원 병력", FieldType.SHORT_TEXT, entityKind = EntityKind.EVENT)),
        f("event.war.casualties", NewField("사상자 · 피해", FieldType.SHORT_TEXT, entityKind = EntityKind.EVENT)),
        f("event.war.outcome", NewField("승패 · 전과", FieldType.LONG_TEXT, entityKind = EntityKind.EVENT)),
    )

    /** (0.9.0) Politics / Treaty (`정치 · 조약`) category fields for `EntityKind.EVENT`. */
    val EVENT_POLITICS_DEFAULTS: List<BundleField> = listOf(
        f("event.politics.signatories", NewField("체결 당사국 · 세력", FieldType.LINK, entityKind = EntityKind.EVENT, linkTargetKind = FieldLinkTargetKind.FACTION)),
        f("event.politics.terms", NewField("조약 · 핵심 내용", FieldType.LONG_TEXT, entityKind = EntityKind.EVENT)),
        f("event.politics.backers", NewField("이해관계 · 배후", FieldType.LONG_TEXT, entityKind = EntityKind.EVENT)),
        f("event.politics.impact", NewField("정치적 파장", FieldType.LONG_TEXT, entityKind = EntityKind.EVENT)),
    )

    /** (0.9.0) Disaster / Incident (`재해 · 사고`) category fields for `EntityKind.EVENT`. */
    val EVENT_DISASTER_DEFAULTS: List<BundleField> = listOf(
        f("event.disaster.area", NewField("피해 지역", FieldType.LINK, entityKind = EntityKind.EVENT, linkTargetKind = FieldLinkTargetKind.PLACE)),
        f("event.disaster.scale", NewField("피해 규모", FieldType.SHORT_TEXT, entityKind = EntityKind.EVENT)),
        f("event.disaster.victims", NewField("인명 피해", FieldType.SHORT_TEXT, entityKind = EntityKind.EVENT)),
        f("event.disaster.response", NewField("복구 · 대응", FieldType.LONG_TEXT, entityKind = EntityKind.EVENT)),
    )

    /** (0.9.0) Deduplicated union of all Event category fields for shared project pools. */
    val EVENT_ALL_PRESET: List<BundleField> =
        (EVENT_COMMON_DEFAULTS + EVENT_WAR_DEFAULTS + EVENT_POLITICS_DEFAULTS + EVENT_DISASTER_DEFAULTS)
            .distinctBy { it.field.name }

    /** Fields of a built-in bundle for a kind (only characters have bundles; other kinds start empty). */
    fun fields(bundle: FieldBundle, kind: EntityKind = EntityKind.CHARACTER): List<BundleField> =
        if (kind != EntityKind.CHARACTER) emptyList() else when (bundle) {
            FieldBundle.BASIC -> BASIC
            FieldBundle.GAME_PROFILE -> GAME_PROFILE
            FieldBundle.EMPTY, FieldBundle.FROM_PROJECT, FieldBundle.TEMPLATE -> emptyList()
        }

    /** New-project step 4 row: `인물 항목 | 출생 · 나이 · 생일 · 소속 · 성격 | 기본 ›` (TC-F-15). */
    fun newProjectRow(bundle: FieldBundle = DEFAULT): Triple<String, String, String> =
        Triple(ROW_TITLE, CastCopy.joinAll(fields(bundle).map { it.field.name }), "${label(bundle)} ›")

    /** Adds the bundle's missing fields at the end, in bundle order (`항목 더하기`). */
    fun apply(doc: ProjectDoc, bundle: FieldBundle, ctx: EditContext, kind: EntityKind = EntityKind.CHARACTER): BundleResult {
        val result = addMissing(doc, fields(bundle, kind), kind, ctx)
        val names = result.doc.project.cast.bundleName
        val named = when (kind) {
            EntityKind.CHARACTER -> names.copy(character = label(bundle))
            EntityKind.PLACE -> names.copy(place = label(bundle))
            EntityKind.TERM -> names.copy(term = label(bundle))
            EntityKind.FACTION -> names.copy(faction = label(bundle))
            EntityKind.EVENT -> names.copy(event = label(bundle))
        }
        val p = result.doc.project
        return BundleResult(result.doc.copy(project = p.copy(cast = p.cast.copy(bundleName = named))), result.added)
    }

    /**
     * `다른 프로젝트에서`: copies [source]'s field definitions of [kind] (definitions only, no values;
     * character-only fields are skipped) with new keys.
     */
    fun applyFromProject(doc: ProjectDoc, source: ProjectDoc, ctx: EditContext, kind: EntityKind = EntityKind.CHARACTER): BundleResult {
        val defs = source.index.fieldDefs(kind).filter { it.deletedAt == null && it.scopeCharacterKey == null }
        val originOf = defs.associate { it.key to (it.bundleOrigin ?: "project:${it.key}") }
        val bundle = defs.map { d ->
            val type = d.type.known ?: FieldType.SHORT_TEXT
            BundleField(
                origin = originOf.getValue(d.key),
                field = NewField(
                    name = d.name, type = type, entityKind = kind, exportName = d.exportName,
                    inHeader = d.inHeader, inList = d.inList, inFilter = d.inFilter, isSecret = d.isSecret,
                    shortTextMultiple = d.shortTextMultiple, unit = d.unit,
                    options = d.options.orEmpty().sortedBy { it.order }.map { it.label },
                    allowFreeText = d.allowFreeText, datePrecision = d.datePrecision?.known,
                    linkTargetKind = d.linkTargetKind?.known, bundleOrigin = d.bundleOrigin,
                ),
                calcSourceOrigin = d.calc?.sourceFieldDefKey?.let { originOf[it] },
            )
        }
        return addMissing(doc, bundle, kind, ctx, keepOrigin = { b -> b.field.bundleOrigin })
    }

    /** Projects offered by `다른 프로젝트에서`: not this one, not in the trash; hidden ones only while unlocked (TC-F-16). */
    fun sourceProjects(entries: List<LibraryEntry>, currentKey: Key, hiddenUnlocked: Boolean): List<LibraryEntry> =
        entries.filter { it.key != currentKey && it.deletedAt == null && (!it.hidden || hiddenUnlocked) }

    /**
     * Adds [fields] of [kind] that are missing, at the end in their order (`항목 더하기`), with the
     * same matching as the built-in bundles: [match] finds the existing field a bundle field stands
     * for (default: bundle id, else name), and [skip] leaves fields out without matching them (a
     * template's `◇ 같은 이름 · 다른 종류`). A `계산` field takes the matched or newly added field of
     * its source origin; a skipped source gives no source (typed age). Existing fields never change.
     */
    fun addFields(
        doc: ProjectDoc,
        fields: List<BundleField>,
        kind: EntityKind,
        ctx: EditContext,
        match: ((BundleField) -> FieldDef?)? = null,
        skip: (BundleField) -> Boolean = { false },
        keepOrigin: (BundleField) -> String? = { it.origin },
    ): BundleResult = addMissing(doc, fields, kind, ctx, keepOrigin, match, skip)

    private fun addMissing(
        doc: ProjectDoc,
        bundle: List<BundleField>,
        kind: EntityKind,
        ctx: EditContext,
        keepOrigin: (BundleField) -> String? = { it.origin },
        customMatch: ((BundleField) -> FieldDef?)? = null,
        skip: (BundleField) -> Boolean = { false },
    ): BundleResult {
        val existing = FieldDefinitions.live(doc, kind)
        val byOrigin = existing.filter { it.bundleOrigin != null }.associateBy { it.bundleOrigin!! }
        val byName = existing.associateBy { it.name.nfc() }
        fun match(b: BundleField): FieldDef? = if (customMatch != null) {
            customMatch(b)
        } else {
            byOrigin[b.origin] ?: b.field.bundleOrigin?.let { byOrigin[it] } ?: byName[b.field.name.nfc()]
        }

        val missing = bundle.filter { !skip(it) && match(it) == null }
        if (missing.isEmpty()) return BundleResult(doc, emptyList())
        val orders = OrderKeys.between(existing.maxOfOrNull { it.order }, null, missing.size)
        val newKeys = missing.associate { it.origin to ctx.newKey() }
        val added = missing.mapIndexed { i, b ->
            val f = b.field
            val calcSource = b.calcSourceOrigin?.let { src ->
                newKeys[src] ?: bundle.firstOrNull { it.origin == src }?.takeIf { !skip(it) }?.let(::match)?.key
            }
            FieldDef(
                key = newKeys.getValue(b.origin),
                entityKind = kind.open(),
                name = f.name.nfc(),
                exportName = f.exportName,
                type = f.type.open(),
                order = orders[i],
                inHeader = f.inHeader,
                inList = f.inList,
                inFilter = f.inFilter && FieldTypes.canFilter(f.type),
                isSecret = f.isSecret,
                shortTextMultiple = if (f.type == FieldType.SHORT_TEXT) f.shortTextMultiple ?: false else null,
                unit = if (f.type == FieldType.NUMBER) f.unit else null,
                options = if (FieldTypes.hasOptions(f.type)) FieldDefinitions.newOptions(f.options, ctx) else null,
                allowFreeText = if (f.type == FieldType.CHOICE) f.allowFreeText ?: false else null,
                datePrecision = if (f.type == FieldType.DATE) (f.datePrecision ?: DatePrecision.YEAR).open() else null,
                linkTargetKind = if (f.type == FieldType.LINK) (f.linkTargetKind ?: FieldLinkTargetKind.FACTION).open() else null,
                calc = if (f.type == FieldType.CALC) calcSource?.let { CalcSpec(sourceFieldDefKey = it) } else null,
                bundleOrigin = keepOrigin(b),
                updatedAt = ctx.now,
                updatedBy = ctx.device,
            )
        }
        return BundleResult(FieldDefinitions.withDefs(doc, doc.project.fieldDefs + added, ctx), added)
    }
}
