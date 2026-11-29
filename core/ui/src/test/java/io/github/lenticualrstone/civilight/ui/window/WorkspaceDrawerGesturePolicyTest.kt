package io.github.lenticualrstone.civilight.ui.window

import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.asset.ImageOwnerKind
import io.github.lenticualrstone.civilight.model.asset.ImageSlot
import io.github.lenticualrstone.civilight.navigation.AppLock
import io.github.lenticualrstone.civilight.navigation.CanvasBoard
import io.github.lenticualrstone.civilight.navigation.CastList
import io.github.lenticualrstone.civilight.navigation.CharacterProfile
import io.github.lenticualrstone.civilight.navigation.HiddenProjectLock
import io.github.lenticualrstone.civilight.navigation.HoloExperiment
import io.github.lenticualrstone.civilight.navigation.ImageCrop
import io.github.lenticualrstone.civilight.navigation.Library
import io.github.lenticualrstone.civilight.navigation.MapEdit
import io.github.lenticualrstone.civilight.navigation.MapList
import io.github.lenticualrstone.civilight.navigation.MapView
import io.github.lenticualrstone.civilight.navigation.ProjectHome
import io.github.lenticualrstone.civilight.navigation.Recording
import io.github.lenticualrstone.civilight.navigation.RelationMap
import io.github.lenticualrstone.civilight.navigation.Settings
import io.github.lenticualrstone.civilight.navigation.StoryStructure
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WorkspaceDrawerGesturePolicyTest {
    private val projectKey: Key = "proj_1"
    private val itemKey: Key = "item_1"

    @Test
    fun allowSwipeOpen_enablesHomeProjectAndCharacterDetailRoutes() {
        assertTrue(WorkspaceDrawerGesturePolicy.allowSwipeOpen(Library, otherLayersOpen = false))
        assertTrue(WorkspaceDrawerGesturePolicy.allowSwipeOpen(ProjectHome(projectKey), otherLayersOpen = false))
        assertTrue(WorkspaceDrawerGesturePolicy.allowSwipeOpen(StoryStructure(projectKey), otherLayersOpen = false))
        assertTrue(WorkspaceDrawerGesturePolicy.allowSwipeOpen(CastList(projectKey), otherLayersOpen = false))
        assertTrue(WorkspaceDrawerGesturePolicy.allowSwipeOpen(CharacterProfile(projectKey, itemKey), otherLayersOpen = false))
        assertTrue(WorkspaceDrawerGesturePolicy.allowSwipeOpen(MapList(projectKey), otherLayersOpen = false))
        assertTrue(WorkspaceDrawerGesturePolicy.allowSwipeOpen(Settings, otherLayersOpen = false))
    }

    @Test
    fun allowSwipeOpen_blocksWhenOtherLayersOpenOrFreePanningRoutes() {
        assertFalse(WorkspaceDrawerGesturePolicy.allowSwipeOpen(ProjectHome(projectKey), otherLayersOpen = true))
        assertFalse(WorkspaceDrawerGesturePolicy.allowSwipeOpen(null, otherLayersOpen = false))
        assertFalse(WorkspaceDrawerGesturePolicy.allowSwipeOpen(AppLock, otherLayersOpen = false))
        assertFalse(WorkspaceDrawerGesturePolicy.allowSwipeOpen(HiddenProjectLock(projectKey), otherLayersOpen = false))
        assertFalse(WorkspaceDrawerGesturePolicy.allowSwipeOpen(Recording(surface = "inbox"), otherLayersOpen = false))
        assertFalse(WorkspaceDrawerGesturePolicy.allowSwipeOpen(MapView(projectKey, itemKey), otherLayersOpen = false))
        assertFalse(WorkspaceDrawerGesturePolicy.allowSwipeOpen(MapEdit(projectKey, itemKey), otherLayersOpen = false))
        assertFalse(WorkspaceDrawerGesturePolicy.allowSwipeOpen(CanvasBoard(projectKey), otherLayersOpen = false))
        assertFalse(WorkspaceDrawerGesturePolicy.allowSwipeOpen(RelationMap(projectKey), otherLayersOpen = false))
        assertFalse(WorkspaceDrawerGesturePolicy.allowSwipeOpen(HoloExperiment, otherLayersOpen = false))
        assertFalse(
            WorkspaceDrawerGesturePolicy.allowSwipeOpen(
                ImageCrop(projectKey, ImageOwnerKind.CHARACTER, itemKey, ImageSlot.CHARACTER_PORTRAIT, "abc"),
                otherLayersOpen = false,
            ),
        )
    }

    @Test
    fun isHorizontalGesture_requiresSlopAndClearHorizontalBias() {
        assertFalse(WorkspaceDrawerGesturePolicy.isHorizontalGesture(totalDx = 10f, totalDy = 0f, touchSlop = 16f))
        assertFalse(WorkspaceDrawerGesturePolicy.isHorizontalGesture(totalDx = 24f, totalDy = 20f, touchSlop = 16f))
        assertTrue(WorkspaceDrawerGesturePolicy.isHorizontalGesture(totalDx = 24f, totalDy = 10f, touchSlop = 16f))
        assertTrue(WorkspaceDrawerGesturePolicy.isHorizontalGesture(totalDx = -30f, totalDy = 12f, touchSlop = 16f))
    }

    @Test
    fun shouldSettleOpen_respectsFlingVelocityAndAsymmetricThresholds() {
        // Strong fling right opens even from small progress.
        assertTrue(WorkspaceDrawerGesturePolicy.shouldSettleOpen(0.10f, velocityPxPerSec = 900f, flingThresholdPxPerSec = 600f, wasOpen = false))
        // Strong fling left closes even from high progress.
        assertFalse(WorkspaceDrawerGesturePolicy.shouldSettleOpen(0.90f, velocityPxPerSec = -900f, flingThresholdPxPerSec = 600f, wasOpen = true))
        // Low velocity opening threshold (35%).
        assertFalse(WorkspaceDrawerGesturePolicy.shouldSettleOpen(0.30f, velocityPxPerSec = 0f, flingThresholdPxPerSec = 600f, wasOpen = false))
        assertTrue(WorkspaceDrawerGesturePolicy.shouldSettleOpen(0.36f, velocityPxPerSec = 0f, flingThresholdPxPerSec = 600f, wasOpen = false))
        // Low velocity closing threshold (65%).
        assertTrue(WorkspaceDrawerGesturePolicy.shouldSettleOpen(0.70f, velocityPxPerSec = 0f, flingThresholdPxPerSec = 600f, wasOpen = true))
        assertFalse(WorkspaceDrawerGesturePolicy.shouldSettleOpen(0.60f, velocityPxPerSec = 0f, flingThresholdPxPerSec = 600f, wasOpen = true))
    }
}
