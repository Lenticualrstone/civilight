package io.github.lenticualrstone.civilight.ui.window

import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.navigation.CastList
import io.github.lenticualrstone.civilight.navigation.CharacterProfile
import io.github.lenticualrstone.civilight.navigation.EventDetail
import io.github.lenticualrstone.civilight.navigation.ExampleTour
import io.github.lenticualrstone.civilight.navigation.FactionCard
import io.github.lenticualrstone.civilight.navigation.Gallery
import io.github.lenticualrstone.civilight.navigation.HiddenProjectLock
import io.github.lenticualrstone.civilight.navigation.HoloExperiment
import io.github.lenticualrstone.civilight.navigation.ImageCrop
import io.github.lenticualrstone.civilight.navigation.Library
import io.github.lenticualrstone.civilight.navigation.MapRoute
import io.github.lenticualrstone.civilight.navigation.Navigator
import io.github.lenticualrstone.civilight.navigation.NewProject
import io.github.lenticualrstone.civilight.navigation.Onboarding
import io.github.lenticualrstone.civilight.navigation.OpenFile
import io.github.lenticualrstone.civilight.navigation.OverlayRoute
import io.github.lenticualrstone.civilight.navigation.PlaceCard
import io.github.lenticualrstone.civilight.navigation.PlaceList
import io.github.lenticualrstone.civilight.navigation.ProjectHome
import io.github.lenticualrstone.civilight.navigation.ProjectSettings
import io.github.lenticualrstone.civilight.navigation.RecorderInbox
import io.github.lenticualrstone.civilight.navigation.Recording
import io.github.lenticualrstone.civilight.navigation.RelationMap
import io.github.lenticualrstone.civilight.navigation.RestoreBackup
import io.github.lenticualrstone.civilight.navigation.Restoring
import io.github.lenticualrstone.civilight.navigation.Route
import io.github.lenticualrstone.civilight.navigation.Script
import io.github.lenticualrstone.civilight.navigation.Settings
import io.github.lenticualrstone.civilight.navigation.SettingsBackup
import io.github.lenticualrstone.civilight.navigation.SettingsHiddenProjects
import io.github.lenticualrstone.civilight.navigation.StoryStructure
import io.github.lenticualrstone.civilight.navigation.TemplateList
import io.github.lenticualrstone.civilight.navigation.TermCard
import io.github.lenticualrstone.civilight.navigation.Timeline
import io.github.lenticualrstone.civilight.navigation.TimelineMap
import io.github.lenticualrstone.civilight.navigation.Trash
import io.github.lenticualrstone.civilight.navigation.Walkthrough
import io.github.lenticualrstone.civilight.navigation.World
import io.github.lenticualrstone.civilight.navigation.popTo
import io.github.lenticualrstone.civilight.navigation.resetTo
import io.github.lenticualrstone.civilight.ui.nav.SectionTabs

/** (0.9.3) One entry of the drawer and the rail: the same id, label and icon in both. */
enum class NavItemId {
    // 작품 모드
    PROJECT_HOME, SCRIPT, WORLDVIEW, MAP, GALLERY, PROJECT_SETTINGS, TO_LIBRARY, PROJECT_MEMO,

    // 서재 모드
    LIBRARY, NEW_PROJECT, TEMPLATES, MEMO, RECORDER, BACKUP, TRASH,

    // 둘 다
    HIDDEN, RELOCK, APP_SETTINGS,
}

data class NavItem(val id: NavItemId, val label: String, val icon: IconId)

/** [main] is drawn in groups with a hairline between them; [footer] is pinned to the bottom. */
data class NavSections(val main: List<List<NavItem>>, val footer: List<NavItem>) {
    val all: List<NavItem> get() = main.flatten() + footer
}

/**
 * (0.9.3) The one source of the drawer and the rail (the rail is the drawer collapsed): items, order, labels,
 * icons, which item is active and where it goes. Settings are not read: the list is fixed (an old
 * `miniRailProject` changes nothing). Pure, so the JVM tests check it.
 */
object WorkspaceNav {
    const val MENU_OPEN = "메뉴 열기"
    const val MENU_CLOSE = "메뉴 닫기"

    fun items(projectKey: Key?, hiddenGroupOpen: Boolean = false, anythingOpen: Boolean = false): NavSections {
        val hidden = NavItem(
            NavItemId.HIDDEN,
            if (hiddenGroupOpen) "가린 항목 · 열림" else "가린 항목",
            if (hiddenGroupOpen) IconId.Unlock else IconId.EyeOff,
        )
        val relock = NavItem(NavItemId.RELOCK, "다시 잠그기", IconId.Lock).takeIf { anythingOpen }
        val appSettings = NavItem(NavItemId.APP_SETTINGS, "앱 설정", IconId.Settings)
        return if (projectKey != null) {
            NavSections(
                main = listOf(
                    listOf(
                        NavItem(NavItemId.PROJECT_HOME, "작품 홈", IconId.Book),
                        NavItem(NavItemId.SCRIPT, "원고", IconId.Edit),
                        NavItem(NavItemId.WORLDVIEW, "세계관", IconId.Globe),
                        NavItem(NavItemId.MAP, "지도", IconId.Map),
                    ),
                    listOf(NavItem(NavItemId.GALLERY, "갤러리", IconId.Image)),
                    listOf(NavItem(NavItemId.PROJECT_SETTINGS, "프로젝트 설정", IconId.Sliders)),
                ),
                footer = listOfNotNull(
                    NavItem(NavItemId.TO_LIBRARY, "서재로 이동", IconId.Folder),
                    NavItem(NavItemId.PROJECT_MEMO, "빠른 메모", IconId.Text),
                    hidden,
                    relock,
                    appSettings,
                ),
            )
        } else {
            NavSections(
                main = listOf(
                    listOf(
                        NavItem(NavItemId.LIBRARY, "서재", IconId.Book),
                        NavItem(NavItemId.NEW_PROJECT, "새 프로젝트", IconId.Plus),
                        hidden,
                    ),
                    listOf(
                        NavItem(NavItemId.TEMPLATES, "인물 템플릿", IconId.User),
                        NavItem(NavItemId.MEMO, "빠른 메모", IconId.Text),
                        NavItem(NavItemId.RECORDER, "라이프 레코더", IconId.Mic),
                    ),
                    listOf(
                        NavItem(NavItemId.BACKUP, "백업 · 복원", IconId.Download),
                        NavItem(NavItemId.TRASH, "휴지통", IconId.Trash),
                    ),
                ),
                footer = listOfNotNull(relock, appSettings),
            )
        }
    }

    /** Whether [id] is the section [route] (the screen under any overlay) belongs to. */
    fun isActive(id: NavItemId, route: Route?): Boolean = when (id) {
        NavItemId.PROJECT_HOME -> route is ProjectHome
        NavItemId.SCRIPT -> route is StoryStructure || route is Script
        NavItemId.WORLDVIEW -> route is World || route is CastList || route is Timeline || route is TermCard ||
            route is FactionCard || route is CharacterProfile || route is EventDetail || route is TimelineMap ||
            route is RelationMap
        NavItemId.MAP -> route is MapRoute || route is PlaceList || route is PlaceCard
        NavItemId.GALLERY -> route is Gallery
        NavItemId.PROJECT_SETTINGS -> route is ProjectSettings
        NavItemId.LIBRARY -> route is Library
        NavItemId.NEW_PROJECT -> route is NewProject
        NavItemId.HIDDEN -> route is SettingsHiddenProjects
        NavItemId.TEMPLATES -> route is TemplateList
        NavItemId.RECORDER -> route is RecorderInbox
        NavItemId.BACKUP -> route is SettingsBackup
        NavItemId.TRASH -> route is Trash
        NavItemId.APP_SETTINGS -> route is Settings
        NavItemId.TO_LIBRARY, NavItemId.PROJECT_MEMO, NavItemId.MEMO, NavItemId.RELOCK -> false
    }

    /** The screen [id] pushes, or null when it is not a plain push (세계관 / 지도 return to an open tab; 다시 잠그기). */
    fun route(id: NavItemId, projectKey: Key?): Route? = when (id) {
        NavItemId.PROJECT_HOME -> projectKey?.let(::ProjectHome)
        NavItemId.SCRIPT -> projectKey?.let { StoryStructure(it) }
        NavItemId.GALLERY -> projectKey?.let { Gallery.ofProject(it) }
        NavItemId.PROJECT_SETTINGS -> projectKey?.let(::ProjectSettings)
        NavItemId.PROJECT_MEMO -> projectKey?.let { Recording(surface = "commandBar", projectKey = it, startTyped = true) }
        NavItemId.TO_LIBRARY, NavItemId.LIBRARY -> Library
        NavItemId.NEW_PROJECT -> NewProject()
        NavItemId.HIDDEN -> SettingsHiddenProjects
        NavItemId.TEMPLATES -> TemplateList()
        NavItemId.MEMO -> Recording(surface = "inbox", startTyped = true)
        NavItemId.RECORDER -> RecorderInbox()
        NavItemId.BACKUP -> SettingsBackup
        NavItemId.TRASH -> Trash()
        NavItemId.APP_SETTINGS -> Settings
        NavItemId.WORLDVIEW, NavItemId.MAP, NavItemId.RELOCK -> null
    }

    /** Goes to [id] from the drawer or the rail. [current] is the screen on top; [relock] runs `다시 잠그기`. */
    fun open(id: NavItemId, navigator: Navigator, projectKey: Key?, current: Route?, relock: () -> Unit) {
        when (id) {
            NavItemId.RELOCK -> relock()
            NavItemId.WORLDVIEW -> if (projectKey != null) SectionTabs.openWorldview(navigator, projectKey)
            NavItemId.MAP -> if (projectKey != null) SectionTabs.openMapSection(navigator, projectKey)
            else -> {
                val target = route(id, projectKey) ?: return
                if (current == target) return
                when (target) {
                    is Library -> if (!navigator.popTo(Library)) navigator.resetTo(Library)
                    is ProjectHome -> if (!navigator.popTo { it == target }) navigator.push(target)
                    else -> navigator.push(target)
                }
            }
        }
    }

    /**
     * Whether the unfolded screen shows the rail beside [base] (the top screen under any overlay): not on the
     * hidden-project lock, nor in the one-way flows that must finish first, nor on the full-screen image tools.
     */
    fun showsRail(base: Route?): Boolean = when (base) {
        null, is OverlayRoute, is HiddenProjectLock -> false
        is Onboarding, is Walkthrough, is ExampleTour, is NewProject -> false
        is OpenFile, is RestoreBackup, is Restoring -> false
        is ImageCrop, is HoloExperiment -> false
        else -> true
    }

    /** The screen drawn under the overlays of [backStack] (its last non-overlay route). */
    fun baseRoute(backStack: List<Any?>): Route? = backStack.lastOrNull { it is Route && it !is OverlayRoute } as? Route
}
