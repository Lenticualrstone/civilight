package io.github.lenticualrstone.civilight.feature.story.home

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.AddChip
import io.github.lenticualrstone.civilight.designsystem.component.ButtonRow
import io.github.lenticualrstone.civilight.designsystem.component.ButtonVariant
import io.github.lenticualrstone.civilight.designsystem.component.ChipFlow
import io.github.lenticualrstone.civilight.designsystem.component.CivilightButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightTextField
import io.github.lenticualrstone.civilight.designsystem.component.ListRow
import io.github.lenticualrstone.civilight.designsystem.component.SettingsRow
import io.github.lenticualrstone.civilight.designsystem.component.SheetHeader
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.domain.library.newproject.ProjectMenus
import io.github.lenticualrstone.civilight.domain.library.rating.RatingLabels
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.project.Rating
import io.github.lenticualrstone.civilight.navigation.SheetKey
import io.github.lenticualrstone.civilight.ui.feature.SheetScope
import kotlinx.serialization.Serializable

/**
 * Home head `⋯` (2026-11-30, board `Frame` project menu): `프로젝트 숨기기` (`숨김 풀기` when hidden) `· 내보내기 · 백업 ·
 * 휴지통 · 프로젝트 설정 전체`.
 * The rating is the `등급` row of the panel.
 */
@Serializable
data class HomeMenuSheet(val projectKey: Key) : SheetKey

/**
 * Command bar `+` on home: 빠른 추가, tiles `씬 · 인물 · 용어 · 메모` and chips `장소 · 국가 · 세력 · 사건`, each into
 * the existing create flow. `할 일 · 복선` have no create flow outside the manuscript and are not offered.
 */
@Serializable
data class HomeAddSheet(val projectKey: Key) : SheetKey

/** The `등급` row: the three ratings; another than the current one goes on to `바뀌는 것` (`RatingChangeSheet`). */
@Serializable
data class HomeRatingSheet(val projectKey: Key) : SheetKey

/** Tap on the title: the project's name. */
@Serializable
data class HomeRenameSheet(val projectKey: Key) : SheetKey

/** What a row of [HomeMenuContent] does. */
enum class HomeMenuAction(val label: String) {
    HIDE(HomeCopy.MENU_HIDE),

    /** A hidden project's row in place of [HIDE]: the LIB-32 prompt first, as 프로젝트 설정's switch asks it. */
    UNHIDE(HomeCopy.MENU_UNHIDE),
    EXPORT(HomeCopy.MENU_EXPORT),
    BACKUP(HomeCopy.MENU_BACKUP),
    TRASH(HomeCopy.MENU_TRASH),
    SETTINGS(HomeCopy.MENU_SETTINGS),
    ;

    companion object {
        /**
         * The rows offered: `프로젝트 숨기기` on a visible project, `숨김 풀기` in the same place on a hidden one; a
         * read-only project (the example) has neither, nor `내보내기 · 백업`.
         */
        fun shown(readOnly: Boolean, hidden: Boolean): List<HomeMenuAction> = entries.filterNot {
            (readOnly && (it == HIDE || it == UNHIDE || it == EXPORT || it == BACKUP)) ||
                (hidden && it == HIDE) || (!hidden && it == UNHIDE)
        }
    }
}

/** What a tile or chip of [HomeAddContent] does. */
enum class HomeAddAction(val label: String) {
    SCENE(HomeCopy.ADD_SCENE_TILE),
    CHARACTER(HomeCopy.ADD_CHARACTER),
    TERM(HomeCopy.ADD_TERM),
    MEMO(HomeCopy.ADD_MEMO),
    PLACE(HomeCopy.ADD_PLACE),
    FACTION(HomeCopy.ADD_FACTION),
    EVENT(HomeCopy.ADD_EVENT),
    ;

    companion object {
        val TILES = listOf(SCENE, CHARACTER, TERM, MEMO)
        val CHIPS = listOf(PLACE, FACTION, EVENT)
    }
}

@Composable
internal fun SheetScope.HomeMenuContent(name: String, readOnly: Boolean, hidden: Boolean, onAction: (HomeMenuAction) -> Unit) {
    val host = this
    SheetHeader(title = name, onClose = host::close)
    Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
        HomeMenuAction.shown(readOnly, hidden)
            .forEach { action -> SettingsRow(title = action.label, onClick = { host.close(); onAction(action) }) }
    }
}

/** [hasScene]: `씬` has somewhere to go; [memo]: the 메모 tile (the recorder's memo sheet, with the 라이프 레코더 on). */
@Composable
internal fun SheetScope.HomeAddContent(hasScene: Boolean, memo: Boolean, onAction: (HomeAddAction) -> Unit) {
    val host = this
    SheetHeader(title = HomeCopy.ADD_TITLE, onClose = host::close)
    val tiles = HomeAddAction.TILES.filter { it != HomeAddAction.MEMO || memo }
    ButtonRow(Modifier.fillMaxWidth().padding(top = 14.dp)) {
        tiles.forEach { action ->
            CivilightButton(
                text = action.label,
                onClick = { host.close(); onAction(action) },
                modifier = Modifier.weight(1f),
                variant = ButtonVariant.GHOST,
                icon = IconId.Plus,
                enabled = action != HomeAddAction.SCENE || hasScene,
            )
        }
    }
    ChipFlow(Modifier.fillMaxWidth().padding(top = 14.dp, bottom = 8.dp)) {
        HomeAddAction.CHIPS.forEach { action -> AddChip(action.label, onClick = { host.close(); onAction(action) }) }
    }
}

@Composable
internal fun SheetScope.HomeRatingContent(current: Rating?, onPick: (Rating) -> Unit) {
    val host = this
    SheetHeader(title = HomeCopy.FACT_RATING, onClose = host::close)
    Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
        Rating.entries.forEach { r ->
            ListRow(
                title = RatingLabels.badge(r),
                subtitle = RatingLabels.gloss(r),
                selected = r == current,
                compact = true,
                onClick = { host.close(); if (r != current) onPick(r) },
            )
        }
    }
}

@Composable
internal fun SheetScope.HomeRenameContent(name: String, onSave: (String) -> Unit) {
    val host = this
    var text by rememberSaveable { mutableStateOf(name) }
    val clean = ProjectMenus.rename(text)
    SheetHeader(title = HomeCopy.NAME, onClose = host::close)
    Column(Modifier.fillMaxWidth().padding(top = 14.dp, bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        CivilightTextField(value = text, onValueChange = { text = it })
        ButtonRow(Modifier.fillMaxWidth()) {
            CivilightButton(
                HomeCopy.SAVE,
                onClick = { clean?.let(onSave); host.close() },
                modifier = Modifier.weight(1f),
                enabled = clean != null,
            )
        }
    }
}
