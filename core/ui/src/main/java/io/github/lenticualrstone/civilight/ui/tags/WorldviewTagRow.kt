package io.github.lenticualrstone.civilight.ui.tags

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.rememberScrollState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import io.github.lenticualrstone.civilight.designsystem.component.FilterChip
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.cast.Tag
import io.github.lenticualrstone.civilight.navigation.TagItems
import io.github.lenticualrstone.civilight.ui.feature.LocalFeatureDeps
import androidx.compose.ui.unit.dp

/**
 * (0.9.3) The 세계관 tag row: one chip per offered tag (`TagOverview.tags`, tag order, palette dot), on a single
 * horizontal scroll; a chip opens 태그 모아보기 (`TagItems`). Drawn directly under the 세계관 tab row on all five
 * tabs. No tags, no row.
 */
@Composable
fun WorldviewTagRow(tags: List<Tag>, projectKey: Key, modifier: Modifier = Modifier) {
    if (tags.isEmpty()) return
    val navigator = LocalFeatureDeps.current.navigator
    Row(modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        tags.forEach { tag ->
            FilterChip(tag.name, selected = false, onClick = { navigator.push(TagItems(projectKey, tag.key)) }, tagColor = tag.color)
        }
    }
}
