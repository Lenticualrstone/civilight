package io.github.lenticualrstone.civilight.feature.world.term

import androidx.compose.foundation.layout.Arrangement
import androidx.lifecycle.viewModelScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.ButtonVariant
import io.github.lenticualrstone.civilight.designsystem.component.CivilightButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.CivilightTextField
import io.github.lenticualrstone.civilight.designsystem.component.IconAction
import io.github.lenticualrstone.civilight.designsystem.component.SheetActions
import io.github.lenticualrstone.civilight.designsystem.component.SheetHeader
import io.github.lenticualrstone.civilight.designsystem.component.TextAction
import io.github.lenticualrstone.civilight.designsystem.foundation.PressAction
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.foundation.topHairline
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.civilightItem
import io.github.lenticualrstone.civilight.domain.world.term.CategoryCreate
import io.github.lenticualrstone.civilight.domain.world.term.TermCategories
import io.github.lenticualrstone.civilight.domain.world.term.TermCategoryCopy
import io.github.lenticualrstone.civilight.feature.world.WorldCopy
import io.github.lenticualrstone.civilight.feature.world.common.WorldEnv
import io.github.lenticualrstone.civilight.feature.world.common.WorldViewModel
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.navigation.SheetKey
import io.github.lenticualrstone.civilight.navigation.TermCategorySettings
import io.github.lenticualrstone.civilight.ui.feature.FeatureDeps
import io.github.lenticualrstone.civilight.ui.feature.SheetScope
import io.github.lenticualrstone.civilight.ui.feature.entryViewModel
import io.github.lenticualrstone.civilight.ui.project.EditResult
import io.github.lenticualrstone.civilight.ui.reorder.ReorderLabels
import io.github.lenticualrstone.civilight.ui.reorder.ReorderList
import io.github.lenticualrstone.civilight.ui.reorder.rememberReorderState
import io.github.lenticualrstone.civilight.ui.scaffold.CivilightScreen
import io.github.lenticualrstone.civilight.ui.scaffold.rememberSheetHost
import io.github.lenticualrstone.civilight.ui.window.CenterColumn
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

/** Edits of the 설정집 카테고리 screen; each is one undo step. */
class TermCategorySettingsViewModel(projectKey: Key, env: WorldEnv) : WorldViewModel(projectKey, env) {
    suspend fun create(name: String): Boolean {
        val ctx = editContext()
        var made = false
        val r = apply(TermCategoryCopy.UNDO_CREATE) { d ->
            when (val c = TermCategories.create(d, name, ctx)) {
                is CategoryCreate.Created -> c.doc.also { made = true }
                else -> d
            }
        }
        return r == EditResult.APPLIED && made
    }

    fun rename(key: Key, name: String) {
        val ctx = editContext()
        viewModelScope.launch { apply(TermCategoryCopy.UNDO_RENAME) { d -> TermCategories.rename(d, key, name, ctx) } }
    }

    fun move(key: Key, toIndex: Int) {
        val ctx = editContext()
        viewModelScope.launch { apply(TermCategoryCopy.UNDO_ORDER) { d -> TermCategories.move(d, key, toIndex, ctx) } }
    }

    /** `지우기` (no trash): true when written, so the screen can offer `되돌리기`. */
    suspend fun delete(key: Key): Boolean {
        val ctx = editContext()
        return apply(TermCategoryCopy.UNDO_DELETE) { d -> TermCategories.delete(d, key, ctx) } == EditResult.APPLIED
    }
}

/** One category's sheet: `이름` with `지우기 · 저장`. */
@Serializable
data class TermCategoryEditSheet(val categoryKey: Key) : SheetKey

/**
 * (0.9.3) 프로젝트 설정 › 설정집 카테고리 (no board; DS rows only, as 태그 settings): `＋ 새 카테고리` opens `이름` with
 * `취소 · 만들기`; each category row shows `용어 n` and opens its sheet (rename, `지우기`); `순서 바꾸기` orders the rows.
 * `지우기` has no trash and no confirm: the category leaves every term at once and the toast offers `되돌리기`.
 */
@Composable
fun TermCategorySettingsScreen(route: TermCategorySettings, deps: FeatureDeps) {
    val vm = entryViewModel { TermCategorySettingsViewModel(route.projectKey, WorldEnv.of(deps)) }
    val doc by vm.doc.collectAsState()
    val readOnly by vm.readOnly.collectAsState()
    val sheets = rememberSheetHost()
    val scope = rememberCoroutineScope()
    val reorder = rememberReorderState()
    var creating by rememberSaveable { mutableStateOf(false) }
    var name by rememberSaveable { mutableStateOf("") }
    val editable = !readOnly
    fun delete(key: Key, label: String) {
        scope.launch {
            if (vm.delete(key)) deps.toasts.show(TermCategoryCopy.deleted(label)) { vm.undoLast() }
        }
    }
    CenterColumn {
        CivilightScreen(
            title = TermCategoryCopy.SETTINGS,
            smallLine = WorldCopy.PROJECT_SETTINGS,
            back = IconAction(WorldCopy.BACK) { deps.navigator.pop() },
            sheets = sheets,
            localSheets = { key ->
                when (key) {
                    is TermCategoryEditSheet -> doc?.let { d -> { CategoryEditContent(key.categoryKey, d, vm, onDelete = ::delete) } }
                    else -> null
                }
            },
        ) { padding ->
            val d = doc ?: return@CivilightScreen
            val categories = remember(d) { TermCategories.all(d) }
            val counts = remember(d) {
                d.world.terms.filter { it.deletedAt == null }.flatMap { it.categoryKeys.distinct() }.groupingBy { it }.eachCount()
            }
            val colors = CivilightTheme.colors
            val type = CivilightTheme.type
            LaunchedEffect(categories.size) { if (categories.size < 2 && reorder.ordering) reorder.exit() }
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 24.dp, end = 24.dp, top = padding.calculateTopPadding() + 8.dp, bottom = padding.calculateBottomPadding() + 24.dp),
            ) {
                if (editable) {
                    item(key = "create") {
                        Column(civilightItem()) {
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .pressable(PressAction.Click(onClick = { creating = !creating; name = "" }), role = Role.Button, scaleOnPress = false)
                                    .heightIn(min = 48.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                CivilightText(TermCategoryCopy.NEW, type.label, Modifier.weight(1f), color = colors.acc)
                                if (categories.size > 1) {
                                    TextAction(
                                        if (reorder.ordering) TermCategoryCopy.REORDER_DONE else TermCategoryCopy.REORDER,
                                        { reorder.toggle() },
                                        color = if (reorder.ordering) colors.ink else colors.acc,
                                    )
                                }
                            }
                            if (creating) {
                                val taken = name.takeIf { it.isNotBlank() }?.let { TermCategories.named(d, it) }
                                CivilightTextField(name, { name = it }, Modifier.fillMaxWidth(), label = TermCategoryCopy.NAME, error = taken?.let { TermCategoryCopy.taken(it.name) })
                                Row(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                                    CivilightButton(TermCategoryCopy.CANCEL, { creating = false; name = "" }, variant = ButtonVariant.GHOST)
                                    CivilightButton(
                                        TermCategoryCopy.CREATE,
                                        {
                                            val typed = name
                                            scope.launch { if (vm.create(typed)) { creating = false; name = "" } }
                                        },
                                        enabled = name.isNotBlank() && taken == null,
                                    )
                                }
                            }
                        }
                    }
                }
                if (categories.isEmpty()) {
                    item(key = "none") { CivilightText(TermCategoryCopy.NONE, type.small, civilightItem().padding(vertical = 12.dp), color = colors.ink3) }
                }
                item(key = "rows") {
                    ReorderList(
                        state = reorder,
                        list = "termCategories",
                        keys = categories.map { it.key },
                        labels = ReorderLabels(TermCategoryCopy.MOVE_UP, TermCategoryCopy.MOVE_DOWN, TermCategoryCopy.GRIP),
                        enabled = editable,
                        onMove = vm::move,
                        modifier = civilightItem(),
                    ) { key, _ ->
                        val c = categories.first { it.key == key }
                        Row(
                            press
                                .fillMaxWidth()
                                .topHairline(colors.line)
                                .then(
                                    if (!ordering && editable) {
                                        Modifier.pressable(PressAction.Click({ sheets.open(TermCategoryEditSheet(c.key)) }), role = Role.Button, scaleOnPress = false)
                                    } else Modifier,
                                )
                                .heightIn(min = 52.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Handle()
                            CivilightText(c.name, type.label, Modifier.weight(1f), color = colors.ink, maxLines = 1)
                            CivilightText(TermCategoryCopy.count(counts[c.key] ?: 0), type.small, color = colors.ink3, maxLines = 1)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SheetScope.CategoryEditContent(key: Key, doc: ProjectDoc, vm: TermCategorySettingsViewModel, onDelete: (Key, String) -> Unit) {
    val current = doc.project.termCategories.firstOrNull { it.key == key }
    if (current == null) {
        LaunchedEffect(key) { close() }
        return
    }
    var name by rememberSaveable(key) { mutableStateOf(current.name) }
    val taken = TermCategories.named(doc, name, except = key)
    val usable = name.isNotBlank() && taken == null && name.trim() != current.name
    val sheet = this
    SheetHeader(current.name, onClose = ::close)
    CivilightTextField(name, { name = it }, Modifier.fillMaxWidth().padding(top = 14.dp), label = TermCategoryCopy.NAME, error = taken?.let { TermCategoryCopy.taken(it.name) })
    SheetActions {
        CivilightButton(TermCategoryCopy.DELETE, { sheet.close(); onDelete(current.key, current.name) }, Modifier.weight(1f), variant = ButtonVariant.GHOST)
        CivilightButton(TermCategoryCopy.SAVE, { vm.rename(current.key, name); sheet.close() }, Modifier.weight(1f), enabled = usable)
    }
}
