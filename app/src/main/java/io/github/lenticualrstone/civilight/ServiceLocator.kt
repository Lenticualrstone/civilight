package io.github.lenticualrstone.civilight

import android.content.Context
import io.github.lenticualrstone.civilight.model.app.AppSettings
import io.github.lenticualrstone.civilight.navigation.NavResults
import io.github.lenticualrstone.civilight.navigation.Route
import io.github.lenticualrstone.civilight.shell.Startup
import io.github.lenticualrstone.civilight.shell.StartupPurge
import io.github.lenticualrstone.civilight.feature.recorder.speech.SpeechEngines
import io.github.lenticualrstone.civilight.model.recorder.TranscriptionMode
import io.github.lenticualrstone.civilight.studio.AndroidSpeechEngine
import io.github.lenticualrstone.civilight.studio.AndroidStudioAiBridge
import io.github.lenticualrstone.civilight.studio.AndroidStudioDictionaryBridge
import io.github.lenticualrstone.civilight.studio.AndroidStudioVoiceBridge
import io.github.lenticualrstone.civilight.store.StoreContainer
import io.github.lenticualrstone.civilight.ui.feature.StartupHooks
import io.github.lenticualrstone.civilight.ui.project.ProjectSessions
import io.github.lenticualrstone.civilight.ui.scaffold.ToastController
import io.github.lenticualrstone.civilight.ui.security.UnlockController
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Process-wide objects, made once by [CivilightApp]. Activity-bound pieces (navigator, biometric
 * prompt, window protection, sheet registry) are made per activity in the shell.
 */
class ServiceLocator(context: Context) {
    /** Main-thread scope for the whole process (never cancelled). */
    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    val stores: StoreContainer = StoreContainer.get(context)

    private val _settings = MutableStateFlow(AppSettings())

    /** Settings as state; holds the stored values before the first frame (startup reads them first). */
    val settings: StateFlow<AppSettings> = _settings.asStateFlow()

    val projects = ProjectSessions(appScope, stores.library)

    val unlock = UnlockController(
        now = { stores.clock.now() },
        policy = { settings.value.relockPolicy },
        appLockEnabled = { settings.value.appLock },
    )

    val toasts = ToastController(appScope)

    val results = NavResults()

    /** Features' one-time start-up hooks (LRC-09); run once per process by the shell. */
    val startup = StartupHooks()

    /** ML Kit Subject Segmentation (gallery cutout). */
    val studioAi = AndroidStudioAiBridge(context.applicationContext)

    /** Platform on-device speech recognition for saved recorder audio. */
    val studioVoice = AndroidStudioVoiceBridge(context.applicationContext)

    /** (0.8.1) Bundled 365k-entry offline Korean dictionary & synonym SQLite bridge. */
    val studioDict = AndroidStudioDictionaryBridge(context.applicationContext)

    private val _start = MutableStateFlow<List<Route>?>(null)

    /** The first back stack (LIB-08 routing), null until settings, onboarding and the seed are ready. */
    val start: StateFlow<List<Route>?> = _start.asStateFlow()

    /**
     * Called by each new activity before it draws: once [start] is known, a fresh activity ([restored]
     * false) gets its first back stack from the live onboarding state. The process can outlive the first
     * run (back to the launcher, opened again), and the routes [Startup.prepare] chose then would show
     * onboarding again after it was finished.
     */
    fun refreshStartForNewActivity(restored: Boolean) {
        val next = Startup.forNewActivity(_start.value, restored) { Startup(stores).currentRoutes() }
        if (next != null) _start.value = next
    }

    init {
        // Platform SpeechRecognizer for Life Recorder live STT: `기기` mode is on-device only (no network fallback).
        val appContext = context.applicationContext
        SpeechEngines.factory = { mode ->
            AndroidSpeechEngine(appContext, onDeviceOnly = mode == TranscriptionMode.ON_DEVICE)
        }
        appScope.launch {
            val result = Startup(stores).prepare()
            _settings.value = result.settings
            unlock.onStart(appLockOn = result.settings.appLock)
            _start.value = result.routes
            stores.settings.settings.collect { _settings.value = it }
        }
        // Start-up maintenance off the main thread: whole projects, records, rows trashed inside projects, blobs.
        appScope.launch(Dispatchers.IO) { StartupPurge(stores, projects).run() }
        // Removed downloadable models (2026-11-30): drop installed packs and partial downloads.
        appScope.launch(Dispatchers.IO) { AndroidStudioVoiceBridge.purgeRemovedModelFiles(appContext) }
    }
}
