package io.github.lenticualrstone.civilight.feature.world.common

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.ButtonRow
import io.github.lenticualrstone.civilight.designsystem.component.ButtonVariant
import io.github.lenticualrstone.civilight.designsystem.component.CivilightButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.FilterChip
import io.github.lenticualrstone.civilight.designsystem.component.SectionLabel
import io.github.lenticualrstone.civilight.designsystem.component.SheetHeader
import io.github.lenticualrstone.civilight.designsystem.component.SheetScrollBody
import io.github.lenticualrstone.civilight.designsystem.component.SwitchRow
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.domain.cast.EditContext
import io.github.lenticualrstone.civilight.domain.cast.field.BundleField
import io.github.lenticualrstone.civilight.domain.cast.field.FieldBundles
import io.github.lenticualrstone.civilight.domain.cast.field.FieldTypes
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.cast.EntityKind
import io.github.lenticualrstone.civilight.model.cast.FieldDef
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.nfc
import io.github.lenticualrstone.civilight.navigation.SheetKey
import io.github.lenticualrstone.civilight.ui.feature.SheetScope
import kotlinx.serialization.Serializable

/** Per-page attribute visibility toggle sheet for Nation/Faction and Event cards (0.9.0). */
@Serializable
data class PageFieldToggleSheet(val kind: EntityKind, val entityKey: Key) : SheetKey

/** A named category preset offered in [PageFieldToggleSheet] for 1-tap category toggling. */
data class FieldCategoryPreset(
    val id: String,
    val label: String,
    val fields: List<BundleField>,
)

/**
 * Pure per-page attribute toggle rules for shared project field lists (Nation/Faction & Event).
 *
 * Hiding a field on a page adds its [FieldDef.key] to the entity's `hiddenFieldKeys`; stored
 * values are never deleted and reappear immediately when toggled back on.
 */
object PageFieldToggleRules {
    val FACTION_PRESETS: List<FieldCategoryPreset> = listOf(
        FieldCategoryPreset("nation", "국가", FieldBundles.NATION_DEFAULTS),
        FieldCategoryPreset("faction", "일반 세력", FieldBundles.FACTION_DEFAULTS),
        FieldCategoryPreset("corp", "기업", FieldBundles.FACTION_CORP_DEFAULTS),
        FieldCategoryPreset("armed", "무장단체", FieldBundles.FACTION_ARMED_DEFAULTS),
    )

    val EVENT_PRESETS: List<FieldCategoryPreset> = listOf(
        FieldCategoryPreset("common", "사건 공통", FieldBundles.EVENT_COMMON_DEFAULTS),
        FieldCategoryPreset("war", "전쟁 · 전투", FieldBundles.EVENT_COMMON_DEFAULTS + FieldBundles.EVENT_WAR_DEFAULTS),
        FieldCategoryPreset("politics", "정치 · 조약", FieldBundles.EVENT_COMMON_DEFAULTS + FieldBundles.EVENT_POLITICS_DEFAULTS),
        FieldCategoryPreset("disaster", "재해 · 사고", FieldBundles.EVENT_COMMON_DEFAULTS + FieldBundles.EVENT_DISASTER_DEFAULTS),
    )

    fun presetsFor(kind: EntityKind): List<FieldCategoryPreset> = when (kind) {
        EntityKind.FACTION -> FACTION_PRESETS
        EntityKind.EVENT -> EVENT_PRESETS
        else -> emptyList()
    }

    /** Live shared definitions for [kind] (not definition-hidden). */
    fun liveDefs(doc: ProjectDoc, kind: EntityKind): List<FieldDef> =
        doc.index.fieldDefs(kind).filter { it.deletedAt == null && !it.definitionHidden }

    fun hiddenKeysOf(doc: ProjectDoc, kind: EntityKind, entityKey: Key): List<Key> = when (kind) {
        EntityKind.FACTION -> doc.index.faction(entityKey)?.hiddenFieldKeys.orEmpty()
        EntityKind.EVENT -> doc.index.event(entityKey)?.hiddenFieldKeys.orEmpty()
        else -> emptyList()
    }

    fun filledKeysOf(doc: ProjectDoc, kind: EntityKind, entityKey: Key): Set<Key> = when (kind) {
        EntityKind.FACTION -> doc.index.faction(entityKey)?.fields?.keys.orEmpty()
        EntityKind.EVENT -> doc.index.event(entityKey)?.fields?.keys.orEmpty()
        else -> emptySet()
    }

    /** Toggles one field definition on/off for [entityKey]. */
    fun setFieldVisible(
        doc: ProjectDoc,
        kind: EntityKind,
        entityKey: Key,
        defKey: Key,
        visible: Boolean,
        now: Long,
        device: String,
    ): ProjectDoc {
        val current = hiddenKeysOf(doc, kind, entityKey)
        val next = if (visible) current - defKey else (current + defKey).distinct()
        return writeHiddenKeys(doc, kind, entityKey, next, now, device)
    }

    /** Turns all live shared definitions on ([visible]=true) or off ([visible]=false) for [entityKey]. */
    fun setAllVisible(
        doc: ProjectDoc,
        kind: EntityKind,
        entityKey: Key,
        visible: Boolean,
        now: Long,
        device: String,
    ): ProjectDoc {
        val next = if (visible) emptyList() else liveDefs(doc, kind).map { it.key }
        return writeHiddenKeys(doc, kind, entityKey, next, now, device)
    }

    /**
     * Applies [preset] to [entityKey]:
     * 1) Adds any missing definitions of [preset] into the project's shared pool for [kind].
     * 2) On this page, keeps [preset] fields, already-filled fields, and custom (non-preset) user
     *    fields visible, while hiding fields belonging exclusively to other built-in categories.
     */
    fun applyCategoryPreset(
        doc: ProjectDoc,
        kind: EntityKind,
        entityKey: Key,
        preset: FieldCategoryPreset,
        ctx: EditContext,
    ): ProjectDoc {
        val withFields = FieldBundles.addFields(doc, preset.fields, kind, ctx).doc
        val defs = liveDefs(withFields, kind)
        val presetOrigins = preset.fields.map { it.origin }.toSet()
        val presetNames = preset.fields.map { it.field.name.nfc() }.toSet()
        val allPresetOrigins = presetsFor(kind).flatMap { it.fields }.map { it.origin }.toSet()
        val allPresetNames = presetsFor(kind).flatMap { it.fields }.map { it.field.name.nfc() }.toSet()
        val filled = filledKeysOf(withFields, kind, entityKey)

        val hidden = defs.filter { def ->
            val inTarget = (def.bundleOrigin != null && def.bundleOrigin in presetOrigins) || def.name.nfc() in presetNames
            val inOtherBuiltIn = (def.bundleOrigin != null && def.bundleOrigin in allPresetOrigins) || def.name.nfc() in allPresetNames
            !inTarget && inOtherBuiltIn && def.key !in filled
        }.map { it.key }

        return writeHiddenKeys(withFields, kind, entityKey, hidden, ctx.now, ctx.device)
    }

    private fun writeHiddenKeys(
        doc: ProjectDoc,
        kind: EntityKind,
        entityKey: Key,
        hiddenKeys: List<Key>,
        now: Long,
        device: String,
    ): ProjectDoc = when (kind) {
        EntityKind.FACTION -> doc.copy(
            world = doc.world.copy(
                factions = doc.world.factions.map { f ->
                    if (f.key != entityKey) f else f.copy(hiddenFieldKeys = hiddenKeys, updatedAt = now, updatedBy = device)
                },
            ),
        )
        EntityKind.EVENT -> doc.copy(
            world = doc.world.copy(
                events = doc.world.events.map { e ->
                    if (e.key != entityKey) e else e.copy(hiddenFieldKeys = hiddenKeys, updatedAt = now, updatedBy = device)
                },
            ),
        )
        else -> doc
    }
}

@Composable
fun SheetScope.PageFieldToggleContent(
    doc: ProjectDoc,
    kind: EntityKind,
    entityKey: Key,
    readOnly: Boolean,
    onToggleField: (Key, Boolean) -> Unit,
    onSetAll: (Boolean) -> Unit,
    onApplyPreset: (FieldCategoryPreset) -> Unit,
    onOpenSettings: () -> Unit,
    onAddField: () -> Unit,
) {
    val scope = this
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val defs = PageFieldToggleRules.liveDefs(doc, kind)
    val hidden = PageFieldToggleRules.hiddenKeysOf(doc, kind, entityKey).toSet()
    val filled = PageFieldToggleRules.filledKeysOf(doc, kind, entityKey)
    val presets = PageFieldToggleRules.presetsFor(kind)
    val shownCount = defs.count { it.key !in hidden }

    SheetHeader(title = "이 페이지 표시 속성", onClose = scope::close)
    SheetScrollBody(Modifier.padding(top = 6.dp)) {
        CivilightText(
            "프로젝트 공통 목록에서 이 페이지에 표시할 속성만 토글 · 숨겨도 입력값은 유지",
            type.small,
            color = colors.ink3,
        )
        Spacer(Modifier.height(10.dp))

        if (!readOnly) {
            SectionLabel("카테고리 빠른 토글")
            Spacer(Modifier.height(6.dp))
            Row(
                Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                presets.forEach { preset ->
                    FilterChip(
                        label = preset.label,
                        selected = false,
                        onClick = { onApplyPreset(preset) },
                    )
                }
                if (defs.isNotEmpty()) {
                    FilterChip(
                        label = "전체 켜기",
                        selected = hidden.isEmpty(),
                        onClick = { onSetAll(true) },
                    )
                    FilterChip(
                        label = "전체 끄기",
                        selected = shownCount == 0,
                        onClick = { onSetAll(false) },
                    )
                }
            }
            Spacer(Modifier.height(14.dp))
        }

        SectionLabel("공통 속성 · 표시 $shownCount/${defs.size}")
        Spacer(Modifier.height(4.dp))

        if (defs.isEmpty()) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(colors.tint)
                    .padding(horizontal = 16.dp, vertical = 18.dp),
                contentAlignment = Alignment.Center,
            ) {
                CivilightText(
                    "등록된 공통 속성이 없음 · 위 카테고리 칩을 누르거나 새 속성 추가",
                    type.small,
                    color = colors.ink3,
                )
            }
        } else {
            Column(Modifier.fillMaxWidth()) {
                defs.forEachIndexed { idx, def ->
                    val checked = def.key !in hidden
                    val typeLabel = def.type.known?.let(FieldTypes::label) ?: def.type.raw
                    val sub = buildList {
                        add(typeLabel)
                        if (def.key in filled) add("값 있음")
                        if (def.isSecret) add("비밀")
                    }.joinToString(" · ")
                    SwitchRow(
                        title = def.name,
                        checked = checked,
                        onCheckedChange = { on -> onToggleField(def.key, on) },
                        subtitle = sub,
                        divider = idx > 0,
                        enabled = !readOnly,
                    )
                }
            }
        }

        if (!readOnly) {
            Spacer(Modifier.height(16.dp))
            ButtonRow(Modifier.fillMaxWidth()) {
                CivilightButton(
                    text = "공통 목록 구성",
                    onClick = {
                        scope.close()
                        onOpenSettings()
                    },
                    modifier = Modifier.weight(1f),
                    variant = ButtonVariant.GHOST,
                    icon = IconId.Sliders,
                )
                CivilightButton(
                    text = "새 속성 추가",
                    onClick = {
                        scope.close()
                        onAddField()
                    },
                    modifier = Modifier.weight(1f),
                    variant = ButtonVariant.PRIMARY,
                    icon = IconId.Plus,
                )
            }
        }
        Spacer(Modifier.height(8.dp))
    }
}
