package io.github.lenticualrstone.civilight.feature.cast.create

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.ChipFlow
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.CivilightTextField
import io.github.lenticualrstone.civilight.designsystem.component.CreateCard
import io.github.lenticualrstone.civilight.designsystem.component.CreateCardOverlay
import io.github.lenticualrstone.civilight.designsystem.component.CreateCardState
import io.github.lenticualrstone.civilight.designsystem.component.CreateField
import io.github.lenticualrstone.civilight.designsystem.component.CreateFieldType
import io.github.lenticualrstone.civilight.designsystem.component.CreateFields
import io.github.lenticualrstone.civilight.designsystem.component.FilterChip
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.model.cast.Tag

/**
 * The DS-72 create card with the cast's field set: text fields (name focused on open, caret at its
 * end so a picker's query is ready to edit) and the `태그` chips of the live project tags (several
 * may be checked; no tag is created from inside this card, CST-66 / §8.3 Q43). Fields without a
 * working control are not drawn ([CastCreate.fields]).
 */
@Composable
fun CastCreateCard(
    state: CreateCardState,
    onChange: (CreateCardState) -> Unit,
    onCancel: () -> Unit,
    onCreate: () -> Unit,
    onCreateAndOpen: () -> Unit = {},
    canCreate: Boolean = CastCreate.canCreate(state),
    tags: List<Tag> = emptyList(),
    fields: List<CreateField> = CastCreate.fields(state.kind),
    onCreateTag: ((name: String, onCreated: (io.github.lenticualrstone.civilight.model.Key) -> Unit) -> Unit)? = null,
    extra: (@Composable ColumnScope.() -> Unit)? = null,
) {
    CreateCardOverlay(
        title = CreateCard.title(state.kind),
        mode = state.mode,
        canCreate = canCreate,
        onCancel = onCancel,
        onCreate = onCreate,
        onCreateAndOpen = onCreateAndOpen,
        dismissOnScrim = CreateCard.dismissOnScrim(state),
    ) {
        CastCardFields(state, fields, onChange, tags, onCreateTag)
        // (2026-11-26) Below the fields: the same-name line and, in tag settings, the scope radios.
        extra?.invoke(this)
    }
}

@Composable
private fun ColumnScope.CastCardFields(
    state: CreateCardState,
    fields: List<CreateField>,
    onChange: (CreateCardState) -> Unit,
    tags: List<Tag>,
    onCreateTag: ((name: String, onCreated: (io.github.lenticualrstone.civilight.model.Key) -> Unit) -> Unit)?,
) {
    val focus = remember { FocusRequester() }
    var addingTag by remember { mutableStateOf(false) }
    var newTagName by remember { mutableStateOf("") }
    for (field in fields) {
        when (field.type) {
            CreateFieldType.TEXT -> CivilightTextField(
                value = state.values[field.key].orEmpty(),
                onValueChange = { onChange(state.with(field.key, it)) },
                label = field.label,
                singleLine = field.key != CreateFields.oneLineIntro.key,
                modifier = if (field.key == CreateFields.NAME) Modifier.focusRequester(focus) else Modifier,
            )
            CreateFieldType.MULTI_PICK -> if (field.key == CreateFields.tags.key && (tags.isNotEmpty() || onCreateTag != null)) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    CivilightText(field.label, CivilightTheme.type.label, color = CivilightTheme.colors.ink2)
                    val picked = CastCreate.tagKeys(state)
                    ChipFlow {
                        for (tag in tags) FilterChip(tag.name, tag.key in picked, { onChange(CastCreate.toggleTag(state, tag.key)) }, tagColor = tag.color)
                        if (onCreateTag != null && !addingTag) {
                            FilterChip("＋ 새 태그", selected = false, onClick = { addingTag = true })
                        }
                    }
                    if (addingTag && onCreateTag != null) {
                        androidx.compose.foundation.layout.Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
                        ) {
                            CivilightTextField(
                                value = newTagName,
                                onValueChange = { newTagName = it },
                                label = "새 태그 이름",
                                modifier = Modifier.weight(1f),
                            )
                            if (newTagName.isNotBlank()) {
                                io.github.lenticualrstone.civilight.designsystem.component.TextAction(
                                    text = "추가",
                                    onClick = {
                                        val clean = newTagName.trim()
                                        if (clean.isNotEmpty()) {
                                            onCreateTag(clean) { createdKey ->
                                                if (createdKey !in CastCreate.tagKeys(state)) {
                                                    onChange(CastCreate.toggleTag(state, createdKey))
                                                }
                                                newTagName = ""
                                                addingTag = false
                                            }
                                        }
                                    },
                                )
                            }
                        }
                    }
                }
            }
            // CST-75 `색`: `없음` and the palette swatches.
            CreateFieldType.COLOR -> Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                CivilightText(field.label, CivilightTheme.type.label, color = CivilightTheme.colors.ink2)
                io.github.lenticualrstone.civilight.designsystem.component.TagColorRow(
                    selected = CastCreate.tagColor(state),
                    onPick = { onChange(state.with(CreateFields.color.key, it.orEmpty())) },
                )
            }
            else -> Unit
        }
    }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
}
