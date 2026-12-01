package io.github.lenticualrstone.civilight.scene3d.gl

import android.graphics.SurfaceTexture
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLExt
import android.opengl.EGLSurface
import android.opengl.GLES30
import io.github.lenticualrstone.civilight.scene3d.render.GlFeatures

/**
 * The one shared EGL context of the app (plan 7 "GL 컨텍스트"): ES 3.0, RGBA8 window config with 8-bit alpha (for
 * transparent library cards), no depth or MSAA on the window (the engine renders into its own FBOs), plus a 1×1
 * pbuffer so the context can be current with no view attached. Render thread only.
 */
internal class EglCore private constructor(
    val display: EGLDisplay,
    val config: EGLConfig,
    val context: EGLContext,
    private val pbuffer: EGLSurface,
) {
    fun makeCurrent(surface: EGLSurface?): Boolean {
        val s = surface ?: pbuffer
        return EGL14.eglMakeCurrent(display, s, s, context)
    }

    fun createWindow(texture: SurfaceTexture): EGLSurface? {
        val s = EGL14.eglCreateWindowSurface(display, config, texture, intArrayOf(EGL14.EGL_NONE), 0)
        return if (s == null || s == EGL14.EGL_NO_SURFACE) null else s
    }

    fun destroySurface(s: EGLSurface) {
        if (EGL14.eglGetCurrentSurface(EGL14.EGL_DRAW) == s) makeCurrent(null)
        EGL14.eglDestroySurface(display, s)
    }

    /** Returns the EGL error, or [EGL14.EGL_SUCCESS]. */
    fun swap(s: EGLSurface): Int = if (EGL14.eglSwapBuffers(display, s)) EGL14.EGL_SUCCESS else EGL14.eglGetError()

    fun release() {
        EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
        EGL14.eglDestroySurface(display, pbuffer)
        EGL14.eglDestroyContext(display, context)
        EGL14.eglReleaseThread()
    }

    /** Reads features with this context current (start probe, plan 7 "기능 검사"). */
    fun probe(): GlFeatures {
        val ext = (GLES30.glGetString(GLES30.GL_EXTENSIONS) ?: "").split(' ').filter { it.isNotBlank() }.toSet()
        val iv = IntArray(1)
        GLES30.glGetIntegerv(GLES30.GL_MAX_SAMPLES, iv, 0); val maxSamples = iv[0]
        GLES30.glGetIntegerv(GLES30.GL_MAX_TEXTURE_SIZE, iv, 0); val maxTex = iv[0]
        GLES30.glGetIntegerv(GLES30.GL_UNIFORM_BUFFER_OFFSET_ALIGNMENT, iv, 0); val align = iv[0]
        val n = IntArray(1)
        GLES30.glGetInternalformativ(GLES30.GL_RENDERBUFFER, GLES30.GL_RGBA16F, GLES30.GL_NUM_SAMPLE_COUNTS, 1, n, 0)
        val samples = IntArray(maxOf(0, n[0]))
        if (samples.isNotEmpty()) GLES30.glGetInternalformativ(GLES30.GL_RENDERBUFFER, GLES30.GL_RGBA16F, GLES30.GL_SAMPLES, samples.size, samples, 0)
        while (GLES30.glGetError() != GLES30.GL_NO_ERROR) { /* drain: some drivers reject the RGBA16F query */ }
        return GlFeatures(
            es3 = true, extensions = ext, maxSamples = maxSamples, rgba16fSamples = samples,
            maxTextureSize = maxTex, uboOffsetAlignment = if (align > 0) align else 256,
            renderer = GLES30.glGetString(GLES30.GL_RENDERER) ?: "",
        )
    }

    companion object {
        /** Creates the ES 3.0 context, or returns null (= no GL: every view shows its cover). */
        fun create(): EglCore? {
            val dpy = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
            if (dpy == null || dpy == EGL14.EGL_NO_DISPLAY) return null
            val ver = IntArray(2)
            if (!EGL14.eglInitialize(dpy, ver, 0, ver, 1)) return null
            val attrs = intArrayOf(
                EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8,
                EGL14.EGL_DEPTH_SIZE, 0, EGL14.EGL_STENCIL_SIZE, 0,
                EGL14.EGL_RENDERABLE_TYPE, EGLExt.EGL_OPENGL_ES3_BIT_KHR,
                EGL14.EGL_SURFACE_TYPE, EGL14.EGL_WINDOW_BIT or EGL14.EGL_PBUFFER_BIT,
                EGL14.EGL_NONE,
            )
            val configs = arrayOfNulls<EGLConfig>(8); val num = IntArray(1)
            if (!EGL14.eglChooseConfig(dpy, attrs, 0, configs, 0, configs.size, num, 0) || num[0] <= 0) return null
            // prefer an exact RGBA8888 config (some drivers list 10-bit ones first)
            val cfg = configs.take(num[0]).filterNotNull().firstOrNull { c ->
                listOf(EGL14.EGL_RED_SIZE, EGL14.EGL_GREEN_SIZE, EGL14.EGL_BLUE_SIZE, EGL14.EGL_ALPHA_SIZE).all { a ->
                    val v = IntArray(1); EGL14.eglGetConfigAttrib(dpy, c, a, v, 0) && v[0] == 8
                }
            } ?: configs[0] ?: return null
            val ctx = EGL14.eglCreateContext(dpy, cfg, EGL14.EGL_NO_CONTEXT, intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 3, EGL14.EGL_NONE), 0)
            if (ctx == null || ctx == EGL14.EGL_NO_CONTEXT) return null
            val pb = EGL14.eglCreatePbufferSurface(dpy, cfg, intArrayOf(EGL14.EGL_WIDTH, 1, EGL14.EGL_HEIGHT, 1, EGL14.EGL_NONE), 0)
            if (pb == null || pb == EGL14.EGL_NO_SURFACE) { EGL14.eglDestroyContext(dpy, ctx); return null }
            val core = EglCore(dpy, cfg, ctx, pb)
            if (!core.makeCurrent(null)) { core.release(); return null }
            val v = IntArray(1)
            GLES30.glGetIntegerv(GLES30.GL_MAJOR_VERSION, v, 0)
            if (GLES30.glGetError() != GLES30.GL_NO_ERROR || v[0] < 3) { core.release(); return null }
            return core
        }
    }
}
