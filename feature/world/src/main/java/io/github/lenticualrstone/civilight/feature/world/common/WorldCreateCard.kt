package io.github.lenticualrstone.civilight.feature.world.common

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.ChipFlow
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.CivilightTextField
import io.github.lenticualrstone.civilight.designsystem.component.CreateCard
import io.github.lenticualrstone.civilight.designsystem.component.CreateCardMode
import io.github.lenticualrstone.civilight.designsystem.component.CreateCardOverlay
import io.github.lenticualrstone.civilight.designsystem.component.CreateField
import io.github.lenticualrstone.civilight.designsystem.component.CreateFields
import io.github.lenticualrstone.civilight.designsystem.component.CreateKind
import io.github.lenticualrstone.civilight.designsystem.component.FilterChip
import io.github.lenticualrstone.civilight.designsystem.component.RemovableChip
import io.github.lenticualrstone.civilight.designsystem.component.SegmentedControl
import io.github.lenticualrstone.civilight.designsystem.component.TextAction
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.domain.actions.TagCreate
import io.github.lenticualrstone.civilight.domain.world.item.NewWorldItem
import io.github.lenticualrstone.civilight.domain.world.item.WorldCreate
import io.github.lenticualrstone.civilight.domain.world.item.WorldKind
import io.github.lenticualrstone.civilight.domain.world.time.WorldClock
import io.github.lenticualrstone.civilight.feature.world.WorldCopy
import io.github.lenticualrstone.civilight.feature.world.time.EventDraft
import io.github.lenticualrstone.civilight.feature.world.time.EventForms
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.cast.TagScope
import io.github.lenticualrstone.civilight.model.cast.TagScopes
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.story.PlaceRef
import io.github.lenticualrstone.civilight.model.story.PlaceRefKind
import io.github.lenticualrstone.civilight.model.world.FactionKind
import io.github.lenticualrstone.civilight.navigation.WorldTab
import io.github.lenticualrstone.civilight.ui.labels.UnitLabels
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * (0.2.0, U-15, WLD-70, WLD-74; expanded 0.7.4) The draft of the unified world create overlay:
 * term (`TERM`), nation (`NATION`), faction (`FACTION`), place (`PLACE`), or event (`EVENT`).
 * Saved with the screen as JSON so pickers on top and process death preserve every typed field.
 */
@Serializable
data class WorldCreateDraft(
    val kind: String,
    val mode: String = CreateCardMode.LIST.name,
    val name: String = "",
    val alias: String = "",
    val note: String = "",
    val parentKey: Key? = null,
    val year: String = "",
    val month: String = "",
    val day: String = "",
    val sceneKey: Key? = null,
    /** (0.2.0, WLD-74) An event's `관련 인물`. */
    val characterKeys: List<Key> = emptyList(),
    /** (0.7.4) Tags attached during creation. */
    val tagKeys: List<Key> = emptyList(),
    /** (0.7.4) Place's owning nation (`소속 국가`). */
    val nationKey: Key? = null,
    /** (0.7.4) Nation's `수도` or Faction's `거점`. */
    val baseKey: Key? = null,
    /** (0.7.4) Extra alias chips on terms and places. */
    val extraAliases: List<String> = emptyList(),
    /** (0.7.4) Term `원고 글자 찾기` toggle. */
    val textSearch: Boolean = true,
    /** (0.7.4) Event `이야기 사건` toggle (false = `세계 사건`). */
    val eventStory: Boolean = false,
    /** (0.7.4) Event place and related terms. */
    val eventPlaceKind: String? = null,
    val eventPlaceKey: Key? = null,
    val eventTermKeys: List<Key> = emptyList(),
) {
    val isEvent: Boolean get() = kind == EVENT
    val isNation: Boolean get() = kind == NATION
    val worldKind: WorldKind?
        get() = when (kind) {
            NATION -> WorldKind.FACTION
            else -> WorldKind.entries.firstOrNull { it.name == kind }
        }
    val cardMode: CreateCardMode get() = CreateCardMode.entries.firstOrNull { it.name == mode } ?: CreateCardMode.LIST

    val eventPlace: PlaceRef?
        get() = eventPlaceKey?.let { key -> PlaceRefKind.entries.firstOrNull { it.name == eventPlaceKind }?.let { PlaceRef(it, key) } }

    val tagScope: TagScope
        get() = when (kind) {
            WorldKind.TERM.name -> TagScope.TERM
            NATION -> TagScope.NATION
            WorldKind.FACTION.name -> TagScope.FACTION
            WorldKind.PLACE.name -> TagScope.PLACE
            EVENT -> TagScope.EVENT
            else -> TagScope.TERM
        }

    val targetTab: WorldTab
        get() = when (kind) {
            WorldKind.TERM.name -> WorldTab.TERMS
            NATION -> WorldTab.NATIONS
            WorldKind.FACTION.name -> WorldTab.FACTIONS
            WorldKind.PLACE.name -> WorldTab.PLACES
            EVENT -> WorldTab.EVENTS
            else -> WorldTab.TERMS
        }

    /** Switch page type inside the unified sheet while keeping name, description, and compatible mode. */
    fun switchKind(newKind: String): WorldCreateDraft =
        if (newKind == kind) this else copy(kind = newKind, tagKeys = emptyList())

    fun toggleTag(key: Key): WorldCreateDraft = copy(tagKeys = if (key in tagKeys) tagKeys - key else tagKeys + key)

    fun withEventPlace(ref: PlaceRef?): WorldCreateDraft = copy(eventPlaceKind = ref?.kind?.known?.name, eventPlaceKey = ref?.key)

    fun toggleEventTerm(key: Key): WorldCreateDraft = copy(eventTermKeys = if (key in eventTermKeys) eventTermKeys - key else eventTermKeys + key)

    /** Something typed or picked: a scrim tap then does nothing (DS-72). */
    val hasContent: Boolean
        get() = listOf(name, alias, note, year, month, day).any { it.isNotBlank() } ||
            parentKey != null || sceneKey != null || characterKeys.isNotEmpty() ||
            tagKeys.isNotEmpty() || nationKey != null || baseKey != null ||
            extraAliases.isNotEmpty() || eventPlaceKey != null || eventTermKeys.isNotEmpty()

    fun encode(): String = json.encodeToString(serializer(), this)

    companion object {
        const val EVENT = "EVENT"
        const val NATION = "NATION"

        /** (0.9.3) The kinds 세계관 creates: 용어 · 국가 · 세력. Places are made on 지도 › 장소, events on 연표. */
        val WORLDVIEW_KINDS: Set<String> = setOf(WorldKind.TERM.name, NATION, WorldKind.FACTION.name)

        /** (0.9.3) The kind 지도 › 장소 creates. */
        val PLACE_KINDS: Set<String> = setOf(WorldKind.PLACE.name)
        private val json = Json { ignoreUnknownKeys = true }

        fun decode(text: String?): WorldCreateDraft? = text?.let { runCatching { json.decodeFromString(serializer(), it) }.getOrNull() }

        fun of(kind: WorldKind, mode: CreateCardMode = CreateCardMode.LIST, query: String? = null): WorldCreateDraft =
            WorldCreateDraft(kind.name, mode.name, name = query?.trim().orEmpty())

        fun forTab(tab: WorldTab, mode: CreateCardMode = CreateCardMode.LIST): WorldCreateDraft = when (tab) {
            WorldTab.TERMS -> WorldCreateDraft(WorldKind.TERM.name, mode.name)
            WorldTab.NATIONS -> WorldCreateDraft(NATION, mode.name)
            WorldTab.FACTIONS -> WorldCreateDraft(WorldKind.FACTION.name, mode.name)
            WorldTab.PLACES -> WorldCreateDraft(WorldKind.PLACE.name, mode.name)
            WorldTab.EVENTS -> WorldCreateDraft(EVENT, mode.name)
        }

        fun event(): WorldCreateDraft = WorldCreateDraft(EVENT)
    }
}

/**
 * Pure rules of the world create cards (U-15.7; extended 0.7.4 for nations, events, tags and rich properties).
 */
object WorldCreateCards {
    /** The DS create kind of a world kind. */
    fun createKind(kind: WorldKind): CreateKind = when (kind) {
        WorldKind.PLACE -> CreateKind.PLACE
        WorldKind.TERM -> CreateKind.TERM
        WorldKind.FACTION -> CreateKind.FACTION
    }

    /** Keys of the fields left out in 0.2.0 (images need an existing owner). */
    val HIDDEN_FIELD_KEYS: Set<String> = setOf(CreateFields.image.key)

    /** The drawn fields of [kind], in the order of U-15.7. */
    fun fields(kind: CreateKind): List<CreateField> = kind.fields.filterNot { it.key in HIDDEN_FIELD_KEYS }

    fun fields(draft: WorldCreateDraft): List<CreateField> =
        if (draft.isEvent) fields(CreateKind.EVENT) else draft.worldKind?.let { fields(createKind(it)) }.orEmpty()

    fun title(draft: WorldCreateDraft): String = when {
        draft.isEvent -> CreateCard.title(CreateKind.EVENT)
        draft.isNation -> "새 ${WorldCopy.TAB_NATIONS}"
        else -> CreateCard.title(createKind(draft.worldKind ?: WorldKind.TERM))
    }

    /** What `만들기` writes for a term, nation, faction or place. */
    fun item(draft: WorldCreateDraft): NewWorldItem = NewWorldItem(
        name = draft.name,
        description = draft.note,
        alias = if (draft.worldKind == WorldKind.TERM) draft.alias else "",
        parentPlaceKey = if (draft.worldKind == WorldKind.PLACE) draft.parentKey else null,
        nationKey = if (draft.worldKind == WorldKind.PLACE) draft.nationKey else null,
        baseKey = if (draft.worldKind == WorldKind.FACTION) draft.baseKey else null,
        factionKind = if (draft.isNation) FactionKind.NATION else FactionKind.FACTION,
        tagKeys = draft.tagKeys,
        extraAliases = when (draft.worldKind) {
            WorldKind.TERM -> draft.extraAliases
            WorldKind.PLACE -> (draft.extraAliases + listOfNotNull(draft.alias.trim().takeIf { it.isNotEmpty() })).distinct()
            else -> emptyList()
        },
        textSearch = draft.textSearch,
    )

    /** The event of the card (WLD-74; extended 0.7.4 with description, place, terms, tags, kind). */
    fun eventDraft(draft: WorldCreateDraft): EventDraft = EventDraft(
        story = draft.eventStory || draft.sceneKey != null,
        title = draft.name,
        description = draft.note,
        year = draft.year,
        month = draft.month,
        day = draft.day,
        sceneKey = draft.sceneKey,
        placeKind = draft.eventPlaceKind,
        placeKey = draft.eventPlaceKey,
        termKeys = draft.eventTermKeys,
        characterKeys = draft.characterKeys,
        tagKeys = draft.tagKeys,
    )

    fun canCreate(doc: ProjectDoc?, draft: WorldCreateDraft): Boolean {
        if (!WorldCreate.canCreate(draft.name)) return false
        if (!draft.isEvent) return true
        return doc != null && EventForms.ui(doc, eventDraft(draft), editing = false, hiddenOpen = true).canSave
    }

    /** Typing a year makes the event a world event (the scene is dropped), and the reverse. */
    fun withYear(draft: WorldCreateDraft, year: String): WorldCreateDraft = draft.copy(year = year, sceneKey = null, eventStory = false)

    fun withScene(draft: WorldCreateDraft, sceneKey: Key): WorldCreateDraft = draft.copy(sceneKey = sceneKey, eventStory = true, year = "", month = "", day = "")
}

private data class KindOption(val kindKey: String, val label: String)

private val KIND_OPTIONS = listOf(
    KindOption(WorldKind.TERM.name, WorldCopy.TAB_TERMS),
    KindOption(WorldCreateDraft.NATION, WorldCopy.TAB_NATIONS),
    KindOption(WorldKind.FACTION.name, WorldCopy.TAB_FACTIONS),
    KindOption(WorldKind.PLACE.name, WorldCopy.TAB_PLACES),
    KindOption(WorldCreateDraft.EVENT, WorldCopy.TAB_EVENTS),
)

/**
 * The unified world create overlay (DS-72; upgraded 0.7.4):
 * - Optional top page-type switcher (`용어 · 국가 · 세력 · 장소 · 사건`) when opened from the World FAB.
 * - Name, multi-line description, interactive tag picker + inline `+ 새 태그` creator, and kind-specific attributes.
 */
@Composable
fun WorldCreateCard(
    draft: WorldCreateDraft,
    doc: ProjectDoc?,
    hiddenOpen: Boolean,
    onChange: (WorldCreateDraft) -> Unit,
    onCancel: () -> Unit,
    onCreate: () -> Unit,
    onCreateAndOpen: () -> Unit,
    onPickParent: () -> Unit = {},
    onPickNation: () -> Unit = {},
    onPickBase: () -> Unit = {},
    onPickScene: () -> Unit = {},
    onPickEventPlace: () -> Unit = {},
    onPickPeople: () -> Unit = {},
    onPickTerms: () -> Unit = {},
    showKindSwitcher: Boolean = false,
    onCreateTag: (suspend (name: String, scope: TagScope) -> TagCreate)? = null,
    kinds: Set<String> = WorldCreateDraft.WORLDVIEW_KINDS,
) {
    CreateCardOverlay(
        title = WorldCreateCards.title(draft),
        mode = draft.cardMode,
        canCreate = WorldCreateCards.canCreate(doc, draft),
        onCancel = onCancel,
        onCreate = onCreate,
        onCreateAndOpen = onCreateAndOpen,
        dismissOnScrim = !draft.hasContent,
    ) {
        WorldCreateFieldsContent(
            draft = draft,
            doc = doc,
            hiddenOpen = hiddenOpen,
            showKindSwitcher = showKindSwitcher,
            kinds = kinds,
            onChange = onChange,
            onPickParent = onPickParent,
            onPickNation = onPickNation,
            onPickBase = onPickBase,
            onPickScene = onPickScene,
            onPickEventPlace = onPickEventPlace,
            onPickPeople = onPickPeople,
            onPickTerms = onPickTerms,
            onCreateTag = onCreateTag,
        )
    }
}

@Composable
private fun ColumnScope.WorldCreateFieldsContent(
    draft: WorldCreateDraft,
    doc: ProjectDoc?,
    hiddenOpen: Boolean,
    showKindSwitcher: Boolean,
    kinds: Set<String>,
    onChange: (WorldCreateDraft) -> Unit,
    onPickParent: () -> Unit,
    onPickNation: () -> Unit,
    onPickBase: () -> Unit,
    onPickScene: () -> Unit,
    onPickEventPlace: () -> Unit,
    onPickPeople: () -> Unit,
    onPickTerms: () -> Unit,
    onCreateTag: (suspend (name: String, scope: TagScope) -> TagCreate)?,
) {
    val focus = remember { FocusRequester() }
    val scope = rememberCoroutineScope()

    // (0.9.3) Only the kinds of the hosting list ([kinds]); one kind alone draws no switcher.
    val kindOptions = KIND_OPTIONS.filter { it.kindKey in kinds }
    if (showKindSwitcher && kindOptions.size > 1) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            CivilightText(WorldCopy.CREATE_KIND_LABEL, CivilightTheme.type.label, color = CivilightTheme.colors.ink2)
            ChipFlow {
                kindOptions.forEach { opt ->
                    FilterChip(
                        label = opt.label,
                        selected = draft.kind == opt.kindKey,
                        onClick = { onChange(draft.switchKind(opt.kindKey)) },
                    )
                }
            }
        }
    }

    // 1. Name (required, auto-focused)
    CivilightTextField(
        value = draft.name,
        onValueChange = { onChange(draft.copy(name = it)) },
        label = WorldCopy.NAME,
        modifier = Modifier.fillMaxWidth().focusRequester(focus),
    )

    // 2. Multi-line Description (all 5 kinds)
    CivilightTextField(
        value = draft.note,
        onValueChange = { onChange(draft.copy(note = it)) },
        label = WorldCopy.DESCRIPTION,
        singleLine = false,
        modifier = Modifier.fillMaxWidth(),
    )

    // 3. Tags + Inline `+ 새 태그` (all 5 kinds when doc is available)
    if (doc != null) {
        val availableTags = remember(doc, draft.tagScope) { TagScopes.tagsFor(doc, draft.tagScope) }
        var addingTag by remember(draft.kind) { mutableStateOf(false) }
        var newTagName by remember(draft.kind) { mutableStateOf("") }
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            CivilightText(WorldCopy.ROW_TAGS, CivilightTheme.type.label, color = CivilightTheme.colors.ink2)
            ChipFlow {
                availableTags.forEach { tag ->
                    FilterChip(
                        label = tag.name,
                        selected = tag.key in draft.tagKeys,
                        onClick = { onChange(draft.toggleTag(tag.key)) },
                        tagColor = tag.color,
                    )
                }
                if (onCreateTag != null && !addingTag) {
                    FilterChip(
                        label = WorldCopy.NEW_TAG,
                        selected = false,
                        onClick = { addingTag = true },
                    )
                }
            }
            if (addingTag && onCreateTag != null) {
                Row(
                    Modifier.fillMaxWidth().padding(top = 2.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    CivilightTextField(
                        value = newTagName,
                        onValueChange = { newTagName = it },
                        label = WorldCopy.TAG_NEW_HINT,
                        modifier = Modifier.weight(1f),
                    )
                    if (newTagName.isNotBlank()) {
                        TextAction(
                            text = WorldCopy.BTN_ADD,
                            onClick = {
                                val trimmed = newTagName.trim()
                                if (trimmed.isNotEmpty()) {
                                    scope.launch {
                                        when (val r = onCreateTag(trimmed, draft.tagScope)) {
                                            is TagCreate.Created -> {
                                                if (r.tag.key !in draft.tagKeys) onChange(draft.copy(tagKeys = draft.tagKeys + r.tag.key))
                                                newTagName = ""
                                                addingTag = false
                                            }
                                            is TagCreate.NameTaken -> {
                                                if (r.fits && r.existing.key !in draft.tagKeys) {
                                                    onChange(draft.copy(tagKeys = draft.tagKeys + r.existing.key))
                                                }
                                                newTagName = ""
                                                addingTag = false
                                            }
                                            TagCreate.Blank -> Unit
                                        }
                                    }
                                }
                            },
                        )
                    }
                }
            }
        }
    }

    // 4. Kind-specific rich attributes (0.8.0 progressive disclosure: collapsed by default for fast 3s capture, auto-open if filled)
    val hasRichDetails = draft.alias.isNotBlank() ||
        draft.extraAliases.isNotEmpty() ||
        draft.parentKey != null ||
        draft.nationKey != null ||
        draft.baseKey != null ||
        draft.year.isNotBlank() ||
        draft.month.isNotBlank() ||
        draft.day.isNotBlank() ||
        draft.sceneKey != null ||
        draft.characterKeys.isNotEmpty() ||
        draft.eventPlaceKey != null ||
        draft.eventTermKeys.isNotEmpty()
    var detailsExpanded by remember(draft.kind) { mutableStateOf(hasRichDetails || draft.isEvent) }
    Row(
        Modifier.fillMaxWidth().padding(top = 2.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CivilightText("세부 연결 · 속성", CivilightTheme.type.label, color = CivilightTheme.colors.ink3)
        TextAction(
            text = if (detailsExpanded) "접기" else "펼치기",
            onClick = { detailsExpanded = !detailsExpanded },
            color = CivilightTheme.colors.acc,
        )
    }
    io.github.lenticualrstone.civilight.designsystem.theme.FoldReveal(visible = detailsExpanded, label = "worldCreateDetails") {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
    when {
        draft.worldKind == WorldKind.TERM -> {
            AliasesInputSection(draft, onChange)
            FilterChip(
                label = WorldCopy.TEXT_SEARCH_LABEL,
                selected = draft.textSearch,
                onClick = { onChange(draft.copy(textSearch = !draft.textSearch)) },
            )
        }
        draft.isNation -> {
            PickField(
                label = WorldCopy.ROW_CAPITAL,
                value = draft.baseKey?.let { key -> doc?.index?.place(key)?.let { if (it.hidden && !hiddenOpen) WorldCopy.HIDDEN_ITEM else it.name } },
                action = WorldCopy.PICK_PLACE,
                onPick = onPickBase,
                onClear = if (draft.baseKey != null) ({ onChange(draft.copy(baseKey = null)) }) else null,
            )
        }
        draft.worldKind == WorldKind.FACTION -> {
            PickField(
                label = io.github.lenticualrstone.civilight.feature.world.place.PlaceCopy.BASE,
                value = draft.baseKey?.let { key -> doc?.index?.place(key)?.let { if (it.hidden && !hiddenOpen) WorldCopy.HIDDEN_ITEM else it.name } },
                action = WorldCopy.PICK_PLACE,
                onPick = onPickBase,
                onClear = if (draft.baseKey != null) ({ onChange(draft.copy(baseKey = null)) }) else null,
            )
        }
        draft.worldKind == WorldKind.PLACE -> {
            if (showKindSwitcher) {
                PickField(
                    label = WorldCopy.ROW_NATION,
                    value = draft.nationKey?.let { key -> doc?.index?.faction(key)?.let { if (it.hidden && !hiddenOpen) WorldCopy.HIDDEN_ITEM else it.name } },
                    action = WorldCopy.PICK_NATION,
                    onPick = onPickNation,
                    onClear = if (draft.nationKey != null) ({ onChange(draft.copy(nationKey = null)) }) else null,
                )
            }
            PickField(
                label = WorldCopy.ROW_PARENT,
                value = draft.parentKey?.let { key -> doc?.index?.place(key)?.let { if (it.hidden && !hiddenOpen) WorldCopy.HIDDEN_ITEM else it.name } },
                action = WorldCopy.PICK_PLACE,
                onPick = onPickParent,
                onClear = if (draft.parentKey != null) ({ onChange(draft.copy(parentKey = null)) }) else null,
            )
            if (showKindSwitcher) {
                AliasesInputSection(draft, onChange)
            }
        }
        draft.isEvent && doc != null -> {
            val isStory = draft.eventStory || draft.sceneKey != null
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                CivilightText(WorldCopy.EVENT_KIND, CivilightTheme.type.label, color = CivilightTheme.colors.ink2)
                SegmentedControl(
                    options = listOf(WorldCopy.EVENT_WORLD, WorldCopy.EVENT_STORY),
                    selectedIndex = if (isStory) 1 else 0,
                    onSelect = { idx ->
                        onChange(
                            if (idx == 1) draft.copy(eventStory = true, year = "", month = "", day = "")
                            else draft.copy(eventStory = false, sceneKey = null),
                        )
                    },
                )
            }
            EventTimeField(CreateFields.time.label, draft, doc, isStory, onChange, onPickScene)
            if (showKindSwitcher) {
                PickField(
                    label = WorldCopy.EVENT_PLACE,
                    value = EventForms.placeLabel(doc, draft.eventPlace, hiddenOpen).takeIf { draft.eventPlace != null },
                    action = WorldCopy.PICK_PLACE,
                    onPick = onPickEventPlace,
                    onClear = if (draft.eventPlace != null) ({ onChange(draft.withEventPlace(null)) }) else null,
                )
            }
            PickField(
                label = WorldCopy.EVENT_PEOPLE,
                value = EventForms.peopleLabel(doc, draft.characterKeys, hiddenOpen).takeIf { draft.characterKeys.isNotEmpty() },
                action = WorldCopy.PICK_PEOPLE,
                onPick = onPickPeople,
            )
            if (showKindSwitcher) {
                val termsValue = draft.eventTermKeys.mapNotNull { key ->
                    doc.index.term(key)?.takeIf { it.deletedAt == null }?.let { if (it.hidden && !hiddenOpen) WorldCopy.HIDDEN_ITEM else it.name }
                }.joinToString(WorldCopy.SEP).takeIf { it.isNotEmpty() }
                PickField(
                    label = WorldCopy.EVENT_TERMS,
                    value = termsValue,
                    action = WorldCopy.BTN_ADD,
                    onPick = onPickTerms,
                )
            }
        }
    }
    }
    }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
}

@Composable
private fun AliasesInputSection(draft: WorldCreateDraft, onChange: (WorldCreateDraft) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (draft.extraAliases.isNotEmpty()) {
            ChipFlow {
                draft.extraAliases.forEach { alias ->
                    RemovableChip(
                        label = alias,
                        onRemove = { onChange(draft.copy(extraAliases = draft.extraAliases - alias)) },
                        removeLabel = WorldCopy.removeAlias(alias),
                    )
                }
            }
        }
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CivilightTextField(
                value = draft.alias,
                onValueChange = { onChange(draft.copy(alias = it)) },
                label = WorldCopy.ROW_ALIASES,
                modifier = Modifier.weight(1f),
            )
            if (draft.alias.isNotBlank()) {
                TextAction(
                    text = WorldCopy.ALIAS_ADD,
                    onClick = {
                        val clean = draft.alias.trim()
                        if (clean.isNotEmpty() && clean !in draft.extraAliases) {
                            onChange(draft.copy(alias = "", extraAliases = draft.extraAliases + clean))
                        }
                    },
                )
            }
        }
    }
}

/** A field whose value is picked in a sheet: the label, the value (`—` when none) and the text button. */
@Composable
private fun PickField(label: String, value: String?, action: String, onPick: () -> Unit, onClear: (() -> Unit)? = null) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        CivilightText(label, CivilightTheme.type.label, color = CivilightTheme.colors.ink2)
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            CivilightText(value ?: WorldCopy.EMPTY_VALUE, CivilightTheme.type.body, Modifier.weight(1f), maxLines = 1)
            if (onClear != null) TextAction(WorldCopy.BTN_CLEAR, onClear, color = CivilightTheme.colors.ink3)
            TextAction(action, onPick)
        }
    }
}

/** `때`: the year (and month, day with a world calendar) or a scene picked with `씬 고르기` (WLD-74). */
@Composable
private fun EventTimeField(
    label: String,
    draft: WorldCreateDraft,
    doc: ProjectDoc,
    isStory: Boolean,
    onChange: (WorldCreateDraft) -> Unit,
    onPickScene: () -> Unit,
) {
    val clock = WorldClock(doc.project.worldTime)
    val numbers = KeyboardOptions(keyboardType = KeyboardType.Number)
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        CivilightText(label, CivilightTheme.type.label, color = CivilightTheme.colors.ink2)
        if (!isStory && clock.hasTimeline) {
            CivilightTextField(
                value = draft.year,
                onValueChange = { onChange(WorldCreateCards.withYear(draft, it)) },
                label = WorldCopy.EVENT_YEAR,
                modifier = Modifier.fillMaxWidth(),
                keyboardOptions = numbers,
            )
            if (clock.calendar != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CivilightTextField(draft.month, { onChange(draft.copy(month = it, sceneKey = null)) }, Modifier.weight(1f), label = WorldCopy.EVENT_MONTH, keyboardOptions = numbers)
                    CivilightTextField(draft.day, { onChange(draft.copy(day = it, sceneKey = null)) }, Modifier.weight(1f), label = WorldCopy.EVENT_DAY, keyboardOptions = numbers)
                }
            }
        }
        if (isStory) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                val scene = draft.sceneKey?.let { doc.index.unit(it) }?.let { UnitLabels(doc).reference(it) }
                CivilightText(scene ?: WorldCopy.EMPTY_VALUE, CivilightTheme.type.body, Modifier.weight(1f), maxLines = 1)
                TextAction(WorldCopy.PICK_SCENE, onPickScene)
            }
        }
    }
}
