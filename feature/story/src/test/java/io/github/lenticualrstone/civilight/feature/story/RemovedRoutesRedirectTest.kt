package io.github.lenticualrstone.civilight.feature.story

import io.github.lenticualrstone.civilight.navigation.CheckCenter
import io.github.lenticualrstone.civilight.navigation.CheckCenterFilter
import io.github.lenticualrstone.civilight.navigation.MarksList
import io.github.lenticualrstone.civilight.navigation.ProjectHome
import io.github.lenticualrstone.civilight.navigation.RouteCodec
import io.github.lenticualrstone.civilight.navigation.StoryStructure
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** 0.9.3: the 점검 센터 and 할 일 · 복선 screens are gone; a back stack saved by 0.9.2 still decodes and lands on the home. */
@Suppress("DEPRECATION")
class RemovedRoutesRedirectTest {
    @Test
    fun `saved routes of the removed screens decode and redirect to the project home`() {
        for (route in listOf(CheckCenter("P"), CheckCenter("P", CheckCenterFilter.TRAVEL), MarksList("P"), MarksList("P", "DONE"))) {
            val decoded = RouteCodec.decode(RouteCodec.encode(route))
            assertEquals(route, decoded)
            assertEquals(ProjectHome("P"), RemovedRoutes.target(decoded))
        }
    }

    @Test
    fun `a route that is still alive is not redirected`() {
        assertNull(RemovedRoutes.target(ProjectHome("P")))
        assertNull(RemovedRoutes.target(StoryStructure("P")))
    }
}
