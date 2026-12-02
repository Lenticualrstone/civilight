package io.github.lenticualrstone.civilight.feature.library.shelf.atelier

import io.github.lenticualrstone.civilight.feature.library.shelf.ShelfViewInput
import io.github.lenticualrstone.civilight.feature.library.shelf.ShelfViewRenderer
import io.github.lenticualrstone.civilight.model.app.LibraryStyle

/**
 * Single registry for all 6 handcrafted Atelier library views:
 * 1 hyper-detailed 3D physical object view (CD Jewel Case)
 * + 5 tactile kinetic workspace views.
 */
object AtelierRegistry {
    /** (0.10.0) Unified single library view: Horizontal Swipe with 3D landscape blocks. */
    val spatialStyles: List<LibraryStyle> = emptyList()

    val kineticStyles: List<LibraryStyle> = listOf(
        LibraryStyle.HORIZONTAL_SWIPE,
    )

    val allStyles: List<LibraryStyle> = listOf(LibraryStyle.HORIZONTAL_SWIPE)

    /** Legacy stored styles gracefully route to HorizontalSwipeView without breaking saved settings. */
    val renderers: Map<LibraryStyle, ShelfViewRenderer> = mapOf(
        LibraryStyle.CD_JEWEL_CASE to { input: ShelfViewInput -> HorizontalSwipeView(input) },
        LibraryStyle.KINETIC_DECK to { input: ShelfViewInput -> HorizontalSwipeView(input) },
        LibraryStyle.HORIZONTAL_SWIPE to { input: ShelfViewInput -> HorizontalSwipeView(input) },
        LibraryStyle.BENTO_MOSAIC to { input: ShelfViewInput -> HorizontalSwipeView(input) },
        LibraryStyle.FILM_REEL to { input: ShelfViewInput -> HorizontalSwipeView(input) },
        LibraryStyle.PULSE_TIMELINE to { input: ShelfViewInput -> HorizontalSwipeView(input) },
        LibraryStyle.LIST to { input: ShelfViewInput -> HorizontalSwipeView(input) },
    )

    /** 24x24 outline stroke SVG path for each Atelier view. */
    fun glyph(style: LibraryStyle): String = when (style) {
        LibraryStyle.CD_JEWEL_CASE -> "M3 5h12v14H3zM6 5v14M15 7a5 5 0 1 1 0 10M15 10.5a1.5 1.5 0 1 1 0 3"
        LibraryStyle.KINETIC_DECK -> "M7 6h10v13H7zM4 8.5l3-1v10l-3-1zM20 8.5l-3-1v10l-3-1z"
        LibraryStyle.HORIZONTAL_SWIPE -> "M7 5h10v14H7zM2 7h3v10H2zM19 7h3v10h-3z"
        LibraryStyle.BENTO_MOSAIC -> "M4 4h16v6H4zM4 12h7v8H4zM13 12h7v8h-7z"
        LibraryStyle.FILM_REEL -> "M4 5h16v14H4zM4 8h16M4 16h16M9 8v8M15 8v8"
        LibraryStyle.PULSE_TIMELINE -> "M6 4v16M6 8h14M6 16h14M4 8a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"
        LibraryStyle.LIST -> "M4 6h16M4 12h16M4 18h16"
    }
}
