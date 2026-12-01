package io.github.lenticualrstone.civilight.feature.world.tag

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.IconAction
import io.github.lenticualrstone.civilight.designsystem.component.ListRow
import io.github.lenticualrstone.civilight.designsystem.component.NoResults
import io.github.lenticualrstone.civilight.designsystem.component.SectionLabel
import io.github.lenticualrstone.civilight.designsystem.theme.civilightItem
import io.github.lenticualrstone.civilight.domain.world.item.TagGroupKind
import io.github.lenticualrstone.civilight.domain.world.item.TagOverview
import io.github.lenticualrstone.civilight.domain.world.item.TagOverviewItem
import io.github.lenticualrstone.civilight.feature.world.WorldCopy
import io.github.lenticualrstone.civilight.feature.world.common.WorldEnv
import io.github.lenticualrstone.civilight.feature.world.common.WorldViewModel
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.navigation.CharacterProfile
import io.github.lenticualrstone.civilight.navigation.EventDetail
import io.github.lenticualrstone.civilight.navigation.FactionCard
import io.github.lenticualrstone.civilight.navigation.PlaceCard
import io.github.lenticualrstone.civilight.navigation.Route
import io.github.lenticualrstone.civilight.navigation.TagItems
import io.github.lenticualrstone.civilight.navigation.TermCard
import io.github.lenticualrstone.civilight.ui.feature.FeatureDeps
import io.github.lenticualrstone.civilight.ui.feature.entryViewModel
import io.github.lenticualrstone.civilight.ui.project.ProjectLoad
import io.github.lenticualrstone.civilight.ui.scaffold.CivilightScreen
import io.github.lenticualrstone.civilight.ui.window.CenterColumn

class TagItemsViewModel(projectKey: Key, env: WorldEnv) : WorldViewModel(projectKey, env)

/** (0.9.3) Copy of 태그 모아보기 (no board: DS rows and `.sec` heads only). */
object TagItemsCopy {
    const val SMALL_LINE = "태그"
    const val NO_TAG = "태그 없음"
    const val NO_ITEMS = "항목 없음"
}

/** (0.9.3) Where a 태그 모아보기 row goes: the item's own card, profile or event. */
object TagItemsTargets {
    fun of(projectKey: Key, item: TagOverviewItem): Route = when (item.kind) {
        TagGroupKind.TERM -> TermCard(projectKey, item.key)
        TagGroupKind.NATION, TagGroupKind.FACTION -> FactionCard(projectKey, item.key)
        TagGroupKind.CHARACTER -> CharacterProfile(projectKey, item.key)
        TagGroupKind.EVENT -> EventDetail(projectKey, item.key)
        TagGroupKind.PLACE -> PlaceCard(projectKey, item.key)
    }
}

/**
 * (0.9.3) 태그 모아보기 (`TagItems`): the items carrying one tag, grouped `설정집 · 국가 · 세력 · 인물 · 연표 · 장소`
 * under `.sec` heads. Hidden items show only while the project's hidden items are open. A tag trashed since the
 * route was stored reads `태그 없음`.
 */
@Composable
fun TagItemsScreen(route: TagItems, deps: FeatureDeps) {
    val vm = entryViewModel(key = "tag:${route.tagKey}") { TagItemsViewModel(route.projectKey, WorldEnv.of(deps)) }
    val load by vm.state.collectAsState()
    val hiddenOpen by vm.hiddenOpen.collectAsState()
    val doc = (load as? ProjectLoad.Ready)?.doc ?: return
    val tag = remember(doc, route.tagKey) { TagOverview.tags(doc).firstOrNull { it.key == route.tagKey } }
    val groups = remember(doc, route.tagKey, hiddenOpen) { TagOverview.of(doc, route.tagKey, hiddenOpen) }
    CenterColumn {
        CivilightScreen(
            title = tag?.name ?: TagItemsCopy.NO_TAG,
            smallLine = TagItemsCopy.SMALL_LINE,
            back = IconAction(WorldCopy.BACK) { deps.navigator.pop() },
        ) { padding ->
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 24.dp, end = 24.dp, top = padding.calculateTopPadding() + 8.dp, bottom = padding.calculateBottomPadding() + 24.dp),
            ) {
                if (groups.isEmpty()) {
                    item(key = "empty") { NoResults(if (tag == null) TagItemsCopy.NO_TAG else TagItemsCopy.NO_ITEMS, civilightItem(), icon = null) }
                }
                groups.forEach { group ->
                    item(key = "h:${group.kind}") { SectionLabel(group.header, civilightItem().padding(top = 14.dp, bottom = 6.dp)) }
                    items(group.items, key = { "${it.kind}:${it.key}" }) { item ->
                        ListRow(item.name, civilightItem(), compact = true, onClick = { deps.navigator.push(TagItemsTargets.of(route.projectKey, item)) })
                    }
                }
            }
        }
    }
}
