package io.github.lenticualrstone.civilight.feature.story

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.navigation3.runtime.NavKey
import io.github.lenticualrstone.civilight.navigation.CheckCenter
import io.github.lenticualrstone.civilight.navigation.MarksList
import io.github.lenticualrstone.civilight.navigation.ProjectHome
import io.github.lenticualrstone.civilight.navigation.Route
import io.github.lenticualrstone.civilight.ui.feature.FeatureDeps

/**
 * (0.9.3) Screens that were removed (점검 센터, 할 일 · 복선). Their route classes stay so a saved back
 * stack still decodes; entering one sends the user to the project home.
 */
object RemovedRoutes {
    fun target(route: NavKey): Route? = when (route) {
        is CheckCenter -> ProjectHome(route.projectKey)
        is MarksList -> ProjectHome(route.projectKey)
        else -> null
    }
}

@Composable
internal fun RemovedRouteRedirect(target: Route?, deps: FeatureDeps) {
    LaunchedEffect(target) { target?.let(deps.navigator::replace) }
}
