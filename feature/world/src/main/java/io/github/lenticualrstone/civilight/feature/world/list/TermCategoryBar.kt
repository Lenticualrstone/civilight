package io.github.lenticualrstone.civilight.feature.world.list

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.rememberScrollState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.FilterChip
import io.github.lenticualrstone.civilight.designsystem.component.OutlinedSegmented
import io.github.lenticualrstone.civilight.designsystem.component.SegmentItem
import io.github.lenticualrstone.civilight.domain.world.term.TermCategoryCopy
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.project.TermCategory

/**
 * (0.9.3) The head of the 설정집 list: the visible switch `목록 · 카테고리별` and one horizontal row of chips
 * `전체 · <카테고리>…` (one at a time, `전체` by default). Drawn only while the project has a category.
 */
@Composable
fun TermCategoryBar(
    categories: List<TermCategory>,
    view: TermView,
    onGrouped: (Boolean) -> Unit,
    onFilter: (Key?) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (categories.isEmpty()) return
    val picked = view.categoryKey?.takeIf { k -> categories.any { it.key == k } }
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        OutlinedSegmented(
            items = listOf(SegmentItem(TermCategoryCopy.VIEW_LIST), SegmentItem(TermCategoryCopy.VIEW_GROUPED)),
            selectedIndex = if (view.grouped) 1 else 0,
            onSelect = { onGrouped(it == 1) },
            groupLabel = TermCategoryCopy.ROW,
        )
        Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            FilterChip(TermCategoryCopy.ALL, selected = picked == null, onClick = { onFilter(null) })
            categories.forEach { c ->
                FilterChip(c.name, selected = c.key == picked, onClick = { onFilter(if (c.key == picked) null else c.key) })
            }
        }
    }
}
