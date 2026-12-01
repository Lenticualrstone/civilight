package io.github.lenticualrstone.civilight.feature.world.term

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.ButtonVariant
import io.github.lenticualrstone.civilight.designsystem.component.CheckboxRow
import io.github.lenticualrstone.civilight.designsystem.component.CivilightButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.CivilightTextField
import io.github.lenticualrstone.civilight.designsystem.component.SheetHeader
import io.github.lenticualrstone.civilight.designsystem.component.SheetScrollBody
import io.github.lenticualrstone.civilight.designsystem.foundation.PressAction
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.foundation.topHairline
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.FoldReveal
import io.github.lenticualrstone.civilight.designsystem.theme.FoldRevealValue
import io.github.lenticualrstone.civilight.domain.world.term.CategoryCreate
import io.github.lenticualrstone.civilight.domain.world.term.TermCategories
import io.github.lenticualrstone.civilight.domain.world.term.TermCategoryCopy
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.navigation.SheetKey
import io.github.lenticualrstone.civilight.ui.feature.SheetScope
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

/** (0.9.3) The term card's `카테고리` row: pick many categories, or make one (`＋ 새 카테고리`). */
@Serializable
data class TermCategorySheet(val termKey: Key) : SheetKey

/**
 * The category picker (the shared tag sheet's pattern, without scope): title `카테고리`; a checkbox row per category
 * (many); `＋ 새 카테고리` opens `이름` with `취소 · 만들기` (a taken name shows `이미 있음 · <이름>` and `만들기` stays
 * off). A new category is put on the term in the same undo step.
 */
@Composable
internal fun SheetScope.TermCategoryContent(termKey: Key, doc: ProjectDoc, readOnly: Boolean, vm: TermCardViewModel) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val scope = rememberCoroutineScope()
    val held = doc.index.term(termKey)?.categoryKeys?.toSet().orEmpty()
    val categories = TermCategories.all(doc)
    var open by rememberSaveable { mutableStateOf(false) }
    var name by rememberSaveable { mutableStateOf("") }
    val taken = name.takeIf { it.isNotBlank() }?.let { TermCategories.named(doc, it) }
    SheetHeader(title = TermCategoryCopy.ROW, onClose = ::close)
    SheetScrollBody(Modifier.padding(top = 8.dp)) {
        if (categories.isEmpty()) {
            CivilightText(TermCategoryCopy.NONE, type.small, Modifier.padding(vertical = 12.dp), color = colors.ink3)
        }
        categories.forEach { c ->
            CheckboxRow(label = c.name, checked = c.key in held, onCheckedChange = { vm.toggleCategory(c.key) }, enabled = !readOnly)
        }
        if (readOnly) {
            CivilightText(TermCategoryCopy.READ_ONLY, type.small, Modifier.padding(top = 12.dp), color = colors.ink3)
            return@SheetScrollBody
        }
        Row(
            Modifier
                .fillMaxWidth()
                .topHairline(colors.line)
                .pressable(PressAction.Click(onClick = { open = !open; name = "" }), role = Role.Button, scaleOnPress = false)
                .heightIn(min = 48.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CivilightText(TermCategoryCopy.NEW, type.label, color = colors.acc)
        }
        FoldReveal(open) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .padding(top = 4.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .background(colors.tint)
                    .padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                CivilightTextField(value = name, onValueChange = { name = it }, label = TermCategoryCopy.NAME, modifier = Modifier.fillMaxWidth())
                FoldRevealValue(taken) { t -> CivilightText(TermCategoryCopy.taken(t.name), type.small, color = colors.warn) }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                    CivilightButton(TermCategoryCopy.CANCEL, { open = false; name = "" }, variant = ButtonVariant.GHOST)
                    CivilightButton(
                        TermCategoryCopy.CREATE,
                        {
                            val typed = name
                            scope.launch {
                                if (vm.createCategory(typed) is CategoryCreate.Created) {
                                    open = false
                                    name = ""
                                }
                            }
                        },
                        enabled = name.isNotBlank() && taken == null,
                    )
                }
            }
        }
    }
}
