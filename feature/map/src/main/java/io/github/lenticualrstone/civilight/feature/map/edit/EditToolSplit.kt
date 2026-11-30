package io.github.lenticualrstone.civilight.feature.map.edit

/**
 * (2026-11-30, decision 4) The map editor's first screen is the image and its pins: the tool bar shows
 * `이동 · 핀` and a visible `도구` toggle; the toggle opens `영역 · 경로 · 라벨 · 레이어` and the inner side panel
 * (`속성 · 레이어 · 목록`). Folded, a picked pin's properties use the card above the tool bar, as on the cover.
 * Every tool stays one tap away. The tool in use is never hidden: while it is not a basic tool the bar counts as
 * open, and folding goes back to `이동` (drafts are kept, as with any tool change).
 *
 * 상세 지형 · 편집 has no `핀` tool and is itself an advanced screen (reached from `⋯`), so it is not split.
 * Open or folded is remembered for the app session only ([sessionOpen]); nothing is stored in the project.
 */
object EditToolSplit {
    /** The tools the folded bar shows. */
    val BASIC: List<EditTool> = listOf(EditTool.MOVE, EditTool.PIN)

    /** Last choice of the toggle in this process (not saved). */
    @Volatile
    var sessionOpen: Boolean = false

    /** Whether this editor offers the toggle at all. */
    fun splits(detail: Boolean): Boolean = !detail

    /** Whether the advanced tools are shown: chosen open, or the tool in use is one of them. */
    fun isOpen(detail: Boolean, open: Boolean, tool: EditTool): Boolean = !splits(detail) || open || tool !in BASIC

    /** The tool bar's cells. */
    fun shown(detail: Boolean, open: Boolean, tool: EditTool): List<EditTool> = when {
        detail -> EditTool.DETAIL
        isOpen(false, open, tool) -> EditTool.BASE
        else -> BASIC
    }

    /** Folding: back to `이동` when the tool in use would be hidden. */
    fun fold(s: EditorState): EditorState = if (s.tool in BASIC) s else Editor.chooseTool(s, EditTool.MOVE)
}
