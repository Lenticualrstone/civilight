package io.github.lenticualrstone.civilight.feature.library.newproject

import io.github.lenticualrstone.civilight.domain.library.newproject.NewProjectDraft
import io.github.lenticualrstone.civilight.domain.library.newproject.NewProjectFlow
import io.github.lenticualrstone.civilight.domain.library.rating.NewProjectProtections
import io.github.lenticualrstone.civilight.domain.library.rating.R18DefaultsBlock
import io.github.lenticualrstone.civilight.domain.cast.field.BundleField
import io.github.lenticualrstone.civilight.domain.cast.field.FieldBundles
import io.github.lenticualrstone.civilight.domain.cast.field.FieldTemplates
import io.github.lenticualrstone.civilight.domain.cast.field.NewField
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.app.FieldTemplate
import io.github.lenticualrstone.civilight.model.app.RatingDefaults
import io.github.lenticualrstone.civilight.model.cast.DatePrecision
import io.github.lenticualrstone.civilight.model.cast.EntityKind
import io.github.lenticualrstone.civilight.model.cast.FieldLinkTargetKind
import io.github.lenticualrstone.civilight.model.cast.FieldType
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.project.FieldBundle
import io.github.lenticualrstone.civilight.model.project.ProjectFormat
import io.github.lenticualrstone.civilight.model.project.Rating
import io.github.lenticualrstone.civilight.model.project.StoryStructure
import io.github.lenticualrstone.civilight.model.project.StructurePreset
import io.github.lenticualrstone.civilight.model.project.WorldTimeMode
import io.github.lenticualrstone.civilight.navigation.NewProjectStep
import kotlinx.serialization.Serializable

/**
 * (0.8.4) One user-customized character attribute in the New Project wizard's custom field builder.
 */
@Serializable
data class CustomFieldDraft(
    val id: String,
    val name: String,
    val type: FieldType = FieldType.SHORT_TEXT,
    val inHeader: Boolean = false,
    val inList: Boolean = false,
    val inFilter: Boolean = false,
    val isSecret: Boolean = false,
    val unit: String = "",
    val options: List<String> = emptyList(),
    val allowFreeText: Boolean = true,
    val datePrecision: DatePrecision = DatePrecision.YEAR,
    val linkTargetKind: FieldLinkTargetKind = FieldLinkTargetKind.FACTION,
    val bundleOrigin: String? = null,
    val calcSourceOrigin: String? = null,
) {
    fun toBundleField(kind: EntityKind = EntityKind.CHARACTER): BundleField {
        val cleanName = name.trim()
        val cleanUnit = unit.trim().ifEmpty { null }
        val cleanOpts = options.map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        val origin = bundleOrigin ?: "custom:$id"
        return BundleField(
            origin = origin,
            field = NewField(
                name = cleanName,
                type = type,
                entityKind = kind,
                inHeader = inHeader,
                inList = inList,
                inFilter = inFilter,
                isSecret = isSecret,
                unit = if (type == FieldType.NUMBER) cleanUnit else null,
                options = if (type == FieldType.CHOICE || type == FieldType.MULTI_CHOICE) cleanOpts else emptyList(),
                allowFreeText = if (type == FieldType.CHOICE || type == FieldType.MULTI_CHOICE) allowFreeText else null,
                datePrecision = if (type == FieldType.DATE) datePrecision else null,
                linkTargetKind = if (type == FieldType.LINK) linkTargetKind else null,
                bundleOrigin = bundleOrigin,
            ),
            calcSourceOrigin = calcSourceOrigin,
        )
    }
}

/** Seed & reorder helpers for [CustomFieldDraft] lists in the New Project custom field builder. */
object CustomFieldSeeds {
    fun fromBundle(bundle: FieldBundle): List<CustomFieldDraft> =
        FieldBundles.fields(bundle, EntityKind.CHARACTER).mapIndexed { idx, bf ->
            CustomFieldDraft(
                id = bf.origin.ifBlank { "seed-$idx" },
                name = bf.field.name,
                type = bf.field.type,
                inHeader = bf.field.inHeader,
                inList = bf.field.inList,
                inFilter = bf.field.inFilter,
                isSecret = bf.field.isSecret,
                unit = bf.field.unit.orEmpty(),
                options = bf.field.options,
                allowFreeText = bf.field.allowFreeText ?: true,
                datePrecision = bf.field.datePrecision ?: DatePrecision.YEAR,
                linkTargetKind = bf.field.linkTargetKind ?: FieldLinkTargetKind.FACTION,
                bundleOrigin = bf.field.bundleOrigin,
                calcSourceOrigin = bf.calcSourceOrigin,
            )
        }

    fun fromProject(source: ProjectDoc, kind: EntityKind = EntityKind.CHARACTER): List<CustomFieldDraft> {
        val defs = source.index.fieldDefs(kind).filter { it.deletedAt == null && it.scopeCharacterKey == null }
        val originOf = defs.associate { it.key to (it.bundleOrigin ?: "project:${it.key}") }
        return defs.map { d ->
            CustomFieldDraft(
                id = d.key,
                name = d.name,
                type = d.type.known ?: FieldType.SHORT_TEXT,
                inHeader = d.inHeader,
                inList = d.inList,
                inFilter = d.inFilter,
                isSecret = d.isSecret,
                unit = d.unit.orEmpty(),
                options = d.options.orEmpty().sortedBy { it.order }.map { it.label },
                allowFreeText = d.allowFreeText ?: true,
                datePrecision = d.datePrecision?.known ?: DatePrecision.YEAR,
                linkTargetKind = d.linkTargetKind?.known ?: FieldLinkTargetKind.FACTION,
                bundleOrigin = d.bundleOrigin,
                calcSourceOrigin = d.calc?.sourceFieldDefKey?.let { originOf[it] },
            )
        }
    }

    fun fromTemplate(template: FieldTemplate, kind: EntityKind = EntityKind.CHARACTER): List<CustomFieldDraft> =
        template.fields
            .filter { it.entityKind.known == kind }
            .mapIndexed { idx, f ->
                CustomFieldDraft(
                    id = "tpl-$idx-${f.name}",
                    name = f.name,
                    type = f.type.known ?: FieldType.SHORT_TEXT,
                    inHeader = f.inHeader,
                    inList = f.inList,
                    inFilter = f.inFilter,
                    isSecret = f.isSecret,
                    unit = f.unit.orEmpty(),
                    options = f.options,
                    allowFreeText = f.allowFreeText ?: true,
                    datePrecision = f.datePrecision?.known ?: DatePrecision.YEAR,
                    linkTargetKind = f.linkTargetKind?.known ?: FieldLinkTargetKind.FACTION,
                )
            }

    fun fromBundleFields(list: List<BundleField>): List<CustomFieldDraft> =
        list.mapIndexed { idx, bf ->
            CustomFieldDraft(
                id = bf.origin.ifBlank { "bf-$idx" },
                name = bf.field.name,
                type = bf.field.type,
                inHeader = bf.field.inHeader,
                inList = bf.field.inList,
                inFilter = bf.field.inFilter,
                isSecret = bf.field.isSecret,
                unit = bf.field.unit.orEmpty(),
                options = bf.field.options,
                allowFreeText = bf.field.allowFreeText ?: true,
                datePrecision = bf.field.datePrecision ?: DatePrecision.YEAR,
                linkTargetKind = bf.field.linkTargetKind ?: FieldLinkTargetKind.FACTION,
                bundleOrigin = bf.field.bundleOrigin,
                calcSourceOrigin = bf.calcSourceOrigin,
            )
        }

    /** Nation (`국가`) starter preset for `EntityKind.FACTION`. */
    fun nationPreset(): List<CustomFieldDraft> = fromBundleFields(FieldBundles.NATION_DEFAULTS)

    /** Organization / Faction (`일반 세력`) starter preset for `EntityKind.FACTION`. */
    fun factionPreset(): List<CustomFieldDraft> = fromBundleFields(FieldBundles.FACTION_DEFAULTS)

    /** Corporation (`기업`) starter preset for `EntityKind.FACTION`. */
    fun corpPreset(): List<CustomFieldDraft> = fromBundleFields(FieldBundles.FACTION_CORP_DEFAULTS)

    /** Armed group (`무장단체`) starter preset for `EntityKind.FACTION`. */
    fun armedPreset(): List<CustomFieldDraft> = fromBundleFields(FieldBundles.FACTION_ARMED_DEFAULTS)

    /** Unified Nation + Faction + Corporation + Armed group shared pool (`통합`). */
    fun factionAllPreset(): List<CustomFieldDraft> = fromBundleFields(FieldBundles.FACTION_ALL_PRESET)

    /** Common Event (`사건 공통`) starter preset for `EntityKind.EVENT`. */
    fun eventCommonPreset(): List<CustomFieldDraft> = fromBundleFields(FieldBundles.EVENT_COMMON_DEFAULTS)

    /** War / Battle (`전쟁 · 전투`) starter preset for `EntityKind.EVENT`. */
    fun eventWarPreset(): List<CustomFieldDraft> = fromBundleFields(FieldBundles.EVENT_COMMON_DEFAULTS + FieldBundles.EVENT_WAR_DEFAULTS)

    /** Politics / Treaty (`정치 · 조약`) starter preset for `EntityKind.EVENT`. */
    fun eventPoliticsPreset(): List<CustomFieldDraft> = fromBundleFields(FieldBundles.EVENT_COMMON_DEFAULTS + FieldBundles.EVENT_POLITICS_DEFAULTS)

    /** Disaster / Incident (`재해 · 사고`) starter preset for `EntityKind.EVENT`. */
    fun eventDisasterPreset(): List<CustomFieldDraft> = fromBundleFields(FieldBundles.EVENT_COMMON_DEFAULTS + FieldBundles.EVENT_DISASTER_DEFAULTS)

    /** Unified Event shared pool (`통합`) combining all event categories. */
    fun eventAllPreset(): List<CustomFieldDraft> = fromBundleFields(FieldBundles.EVENT_ALL_PRESET)

    /** Subculture / visual-novel character profile starter preset. */
    fun subculturePreset(): List<CustomFieldDraft> = listOf(
        CustomFieldDraft("sub-gender", "성별", FieldType.CHOICE, inHeader = true, inFilter = true, options = listOf("여", "남", "기타"), allowFreeText = true),
        CustomFieldDraft("sub-age", "나이", FieldType.NUMBER, inHeader = true, inList = true, unit = "세"),
        CustomFieldDraft("sub-height", "신장", FieldType.NUMBER, inHeader = true, unit = "cm"),
        CustomFieldDraft("sub-three", "쓰리사이즈", FieldType.SHORT_TEXT, inHeader = false),
        CustomFieldDraft("sub-birthday", "생일", FieldType.ANNIVERSARY),
        CustomFieldDraft("sub-affil", "소속", FieldType.LINK, inHeader = true, inList = true, inFilter = true, linkTargetKind = FieldLinkTargetKind.FACTION),
        CustomFieldDraft("sub-appearance", "외형", FieldType.LONG_TEXT),
        CustomFieldDraft("sub-personality", "성격", FieldType.LONG_TEXT),
        CustomFieldDraft("sub-secret", "비밀 설정", FieldType.LONG_TEXT, isSecret = true),
    )

    fun move(list: List<CustomFieldDraft>, fromIndex: Int, toIndex: Int): List<CustomFieldDraft> {
        if (fromIndex !in list.indices || toIndex !in list.indices || fromIndex == toIndex) return list
        val mutable = list.toMutableList()
        val item = mutable.removeAt(fromIndex)
        mutable.add(toIndex, item)
        return mutable
    }
}

/**
 * What the author typed and picked in the four steps (LIB-09 … LIB-12). Saved as JSON with each step
 * entry so it survives process death; nothing is created until `만들기`.
 */
@Serializable
data class NewProjectForm(
    val name: String = "",
    val oneLiner: String = "",
    val format: ProjectFormat = ProjectFormat.SERIAL,
    /** Step-1 default `ALL` (§6 Q11 `ED`). */
    val rating: Rating = Rating.ALL,
    val structurePreset: StructurePreset = StructurePreset.CHAPTER_EPISODE_SCENE,
    /** `직접 정하기` level names; seeded from the default levels the first time it is picked. */
    val customLevels: List<String> = emptyList(),
    val timeMode: WorldTimeMode = WorldTimeMode.YEAR_ONLY,
    val startYear: String = "",
    val protagonist: String = "",
    val firstSceneTitle: String = "",
    val linkedRecordKeys: List<Key> = emptyList(),
    val bundle: FieldBundle = FieldBundle.BASIC,
    /** The project whose field set `다른 프로젝트에서` copies. */
    val bundleSourceKey: Key? = null,
    /** The 인물 템플릿 picked at step 4 when [bundle] is `TEMPLATE` (CST-61); the key only, never its name. */
    val bundleTemplateKey: Key? = null,
    /** (0.8.4) Non-null when the author customized character attributes in the Custom Field Builder popup. */
    val customFields: List<CustomFieldDraft>? = null,
    /** (0.9.0) Non-null when the author customized Nation/Faction (`국가 · 세력`) attributes in the builder popup. */
    val customFactionFields: List<CustomFieldDraft>? = null,
    /** (0.9.0) Non-null when the author customized Event (`사건`) attributes in the builder popup. */
    val customEventFields: List<CustomFieldDraft>? = null,
    /** Step-4 switch as left by the author; null = untouched (follows the rating's default). */
    val step4Hide: Boolean? = null,
    /** True once the author changed the step-2 structure by hand; until then it follows the 형식 ([NewProjectRules.withFormat]). */
    val structureTouched: Boolean = false,
)

/** The rules of the four steps, pure (state in, state out). */
object NewProjectRules {
    const val STEPS = 4

    fun index(step: NewProjectStep): Int = step.ordinal

    /** `새 프로젝트 · k/4`. */
    fun smallLine(step: NewProjectStep): String = "${NewProjectCopy.SMALL} · ${step.ordinal + 1}/$STEPS"

    fun title(step: NewProjectStep): String = when (step) {
        NewProjectStep.NAME -> NewProjectCopy.TITLE_NAME
        NewProjectStep.STRUCTURE -> NewProjectCopy.TITLE_STRUCTURE
        NewProjectStep.TIME -> NewProjectCopy.TITLE_TIME
        NewProjectStep.START -> NewProjectCopy.TITLE_START
    }

    fun next(step: NewProjectStep): NewProjectStep? = NewProjectStep.entries.getOrNull(step.ordinal + 1)

    fun previous(step: NewProjectStep): NewProjectStep? = NewProjectStep.entries.getOrNull(step.ordinal - 1)

    /** Level names the form stands for now. */
    fun levels(form: NewProjectForm): List<String> = toDraft(form).levels

    /** `다음` / `만들기` enabled: a name (P-06); with `직접 정하기`, 1–4 named levels. */
    fun canProceed(form: NewProjectForm, step: NewProjectStep): Boolean = when (step) {
        NewProjectStep.NAME -> NewProjectFlow.canProceedFromName(form.name)
        NewProjectStep.STRUCTURE -> structureValid(form)
        NewProjectStep.TIME, NewProjectStep.START ->
            NewProjectFlow.canProceedFromName(form.name) && structureValid(form)
    }

    private fun structureValid(form: NewProjectForm): Boolean =
        form.structurePreset != StructurePreset.CUSTOM || NewProjectFlow.levelsValid(form.customLevels)

    /**
     * Step-1 `형식`: while the structure is untouched it moves to the new format's default
     * ([NewProjectFlow.defaultStructure]: 단편 → one level `씬`); a structure picked by hand is kept.
     */
    fun withFormat(form: NewProjectForm, format: ProjectFormat): NewProjectForm {
        if (form.structureTouched) return form.copy(format = format)
        val (preset, levels) = NewProjectFlow.defaultStructure(format)
        return form.copy(
            format = format,
            structurePreset = preset,
            customLevels = if (preset == StructurePreset.CUSTOM) levels else emptyList(),
        )
    }

    fun withPreset(form: NewProjectForm, preset: StructurePreset): NewProjectForm = form.copy(
        structurePreset = preset,
        customLevels = if (preset == StructurePreset.CUSTOM && form.customLevels.isEmpty()) StoryStructure.DEFAULT_LEVELS else form.customLevels,
        // Re-tapping the card already selected is not a change: the structure keeps following the 형식.
        structureTouched = form.structureTouched || preset != form.structurePreset,
    )

    fun setLevel(form: NewProjectForm, index: Int, name: String): NewProjectForm =
        form.copy(customLevels = form.customLevels.mapIndexed { i, old -> if (i == index) name else old }, structureTouched = true)

    fun canAddLevel(form: NewProjectForm): Boolean = form.customLevels.size < NewProjectFlow.MAX_LEVELS

    fun canRemoveLevel(form: NewProjectForm): Boolean = form.customLevels.size > 1

    /** A new level goes below the others (`ED`), empty until named. */
    fun addLevel(form: NewProjectForm): NewProjectForm =
        if (canAddLevel(form)) form.copy(customLevels = form.customLevels + "", structureTouched = true) else form

    fun removeLevel(form: NewProjectForm, index: Int): NewProjectForm =
        if (canRemoveLevel(form)) form.copy(customLevels = form.customLevels.filterIndexed { i, _ -> i != index }, structureTouched = true) else form

    /** Digits only, at most 6 (`이야기가 시작되는 해`, an integer). */
    fun withYear(form: NewProjectForm, text: String): NewProjectForm =
        form.copy(startYear = text.filter(Char::isDigit).take(6))

    fun toggleRecord(form: NewProjectForm, recordKey: Key): NewProjectForm = form.copy(
        linkedRecordKeys = if (recordKey in form.linkedRecordKeys) form.linkedRecordKeys - recordKey else form.linkedRecordKeys + recordKey,
    )

    /**
     * The step-4 switch: the author's choice, else off (0.2.0, LIB-92 R-06: no rating to derive it from).
     * The stored `RatingDefaults` are never read for a new project.
     */
    fun hideSwitch(form: NewProjectForm): Boolean =
        form.step4Hide ?: NewProjectProtections.of(Rating.ALL, RatingDefaults(), null).step4ToggleInitial

    @Deprecated("0.2.0: new projects have no rating", ReplaceWith("hideSwitch(form)"))
    fun hideSwitch(form: NewProjectForm, @Suppress("UNUSED_PARAMETER") defaults: RatingDefaults): Boolean = hideSwitch(form)

    /** The tinted block under the R-18 cell (LIB-09), only while R-18 is picked. */
    fun r18Block(form: NewProjectForm, defaults: RatingDefaults, recoverySet: Boolean): R18DefaultsBlock? =
        if (form.rating == Rating.R18) R18DefaultsBlock.of(defaults, recoverySet) else null

    /**
     * What makes the step-2 `미리 보기` swap (crossfade + height) instead of updating in place: the picked
     * structure and the tree's shape (depths). Typing a level name keeps the key, so the text just changes.
     */
    fun previewSwapKey(form: NewProjectForm): Any = previewSwapKey(form.structurePreset, preview(form))

    /** [previewSwapKey] from a preset (null when unknown) and the preview lines. */
    fun previewSwapKey(preset: StructurePreset?, lines: List<Pair<Int, String>>): Any = preset to lines.map { it.first }

    /** Step-2 `미리 보기` lines (depth, text); empty while a custom level is unnamed. */
    fun preview(form: NewProjectForm): List<Pair<Int, String>> {
        val levels = levels(form)
        return if (NewProjectFlow.levelsValid(levels)) NewProjectFlow.previewTree(levels) else emptyList()
    }

    /**
     * The step-4 `인물 항목` row (CST-61, TC-F-39, TC-F-42): a built-in bundle's row, or for a template
     * `인물 항목 | 인물 10 · 장소 1 | 내 기본 ›`; a hidden template while the group is locked reads
     * `인물 항목 | 숨긴 템플릿 ›` with no counts; a template that is gone reads as `기본`.
     */
    fun bundleRow(form: NewProjectForm, templates: List<FieldTemplate>, hiddenUnlocked: Boolean): Triple<String, String, String> {
        if (form.customFields != null || form.customFactionFields != null || form.customEventFields != null) {
            val charFields = form.customFields ?: CustomFieldSeeds.fromBundle(form.bundle)
            val facFields = form.customFactionFields.orEmpty()
            val evtFields = form.customEventFields.orEmpty()
            val sub = buildList {
                if (charFields.isNotEmpty()) add("인물: ${charFields.joinToString(" · ") { it.name }}")
                if (facFields.isNotEmpty()) add("국가·세력: ${facFields.joinToString(" · ") { it.name }}")
                if (evtFields.isNotEmpty()) add("사건: ${evtFields.joinToString(" · ") { it.name }}")
            }.joinToString(" / ")
            val trailing = if (facFields.isNotEmpty() || evtFields.isNotEmpty()) {
                buildList {
                    add("인물 ${charFields.size}")
                    if (facFields.isNotEmpty()) add("국가 ${facFields.size}")
                    if (evtFields.isNotEmpty()) add("사건 ${evtFields.size}")
                }.joinToString(" · ") + " ›"
            } else {
                "사용자 지정 (${charFields.size}) ›"
            }
            return Triple(FieldBundles.ROW_TITLE, sub, trailing)
        }
        if (form.bundle != FieldBundle.TEMPLATE) return FieldBundles.newProjectRow(form.bundle)
        val t = templates.firstOrNull { it.key == form.bundleTemplateKey && it.deletedAt == null }
            ?: return FieldBundles.newProjectRow(FieldBundles.DEFAULT)
        if (t.hidden && !hiddenUnlocked) return Triple(FieldBundles.ROW_TITLE, "", "${FieldTemplates.HIDDEN_NAME} ›")
        return Triple(FieldBundles.ROW_TITLE, FieldTemplates.kindCounts(t), "${t.name} ›")
    }

    /** The domain draft for `만들기`; record links are made by the recorder path, so none here. */
    fun toDraft(form: NewProjectForm): NewProjectDraft = NewProjectDraft(
        name = form.name,
        oneLiner = form.oneLiner.ifBlank { null },
        format = form.format,
        // (0.2.0, LIB-92) The step-1 picker is gone, so the form keeps its default `all`.
        rating = form.rating,
        structurePreset = form.structurePreset,
        customLevels = form.customLevels,
        timeMode = form.timeMode,
        startYear = if (form.timeMode == WorldTimeMode.NONE) null else form.startYear.toIntOrNull(),
        protagonist = form.protagonist,
        firstSceneTitle = form.firstSceneTitle,
        linkedRecordKeys = emptyList(),
        bundle = form.bundle,
        step4Hide = form.step4Hide,
    )
}
