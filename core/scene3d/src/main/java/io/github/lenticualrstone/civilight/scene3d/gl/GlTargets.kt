package io.github.lenticualrstone.civilight.scene3d.gl

import android.opengl.GLES30
import io.github.lenticualrstone.civilight.scene3d.render.RenderBudget
import io.github.lenticualrstone.civilight.scene3d.render.TextureSpec
import io.github.lenticualrstone.civilight.scene3d.render.TextureTable

/** A 2D texture with its own FBO. */
internal class TexTarget(val tex: Int, val fbo: Int, val w: Int, val h: Int) {
    fun delete() {
        GLES30.glDeleteFramebuffers(1, intArrayOf(fbo), 0)
        GLES30.glDeleteTextures(1, intArrayOf(tex), 0)
    }
}

internal fun fboComplete(): Boolean =
    GLES30.glCheckFramebufferStatus(GLES30.GL_FRAMEBUFFER) == GLES30.GL_FRAMEBUFFER_COMPLETE

internal fun colorTexture(spec: TextureSpec, w: Int, h: Int, hdr: Boolean): Int {
    val t = gen(GLES30::glGenTextures)
    GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, t)
    if (hdr) GLES30.glTexStorage2D(GLES30.GL_TEXTURE_2D, 1, GLES30.GL_RGBA16F, w, h)
    else GLES30.glTexStorage2D(GLES30.GL_TEXTURE_2D, 1, GLES30.GL_RGBA8, w, h)
    applySpec(spec)
    return t
}

internal fun depthTexture(spec: TextureSpec, w: Int, h: Int): Int {
    val t = gen(GLES30::glGenTextures)
    GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, t)
    GLES30.glTexStorage2D(GLES30.GL_TEXTURE_2D, 1, GLES30.GL_DEPTH_COMPONENT32F, w, h)
    applySpec(spec)
    return t
}

/** Shadow maps A (opaque casters) and B (transmissive casters), depth-only FBOs. */
internal class ShadowMaps(val size: Int) {
    val a: TexTarget = make(TextureTable.SHADOW_A)
    val b: TexTarget = make(TextureTable.SHADOW_B)
    val ok: Boolean

    init {
        GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, a.fbo); val okA = fboComplete()
        GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, b.fbo); val okB = fboComplete()
        GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, 0)
        ok = okA && okB
    }

    private fun make(spec: TextureSpec): TexTarget {
        val t = depthTexture(spec, size, size)
        val f = gen(GLES30::glGenFramebuffers)
        GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, f)
        GLES30.glFramebufferTexture2D(GLES30.GL_FRAMEBUFFER, GLES30.GL_DEPTH_ATTACHMENT, GLES30.GL_TEXTURE_2D, t, 0)
        GLES30.glDrawBuffers(1, intArrayOf(GLES30.GL_NONE), 0)
        GLES30.glReadBuffer(GLES30.GL_NONE)
        return TexTarget(t, f, size, size)
    }

    fun delete() { a.delete(); b.delete() }
}

/**
 * The offscreen targets of one surface kind (plan 7: two sets, card and hero), sized to the largest view drawn
 * with them ("scratch", grows only):
 * - `ms`: colour + depth renderbuffers with [samples] (0 = single-sample; still separate from the resolve
 *   textures so sampling them is never a feedback loop);
 * - `resolve`: `opaqueTex` + `sceneDepth` (one FBO, blitted from `ms`), read by the transparent pass and haze;
 * - `final`: the finished HDR frame, read by bloom and composite;
 * - bloom mip chain (HDR only).
 */
internal class FrameTargets private constructor(
    val w: Int, val h: Int, val samples: Int, val hdr: Boolean, val bloomLevels: Int,
) {
    var msFbo = 0; var msColor = 0; var msDepth = 0
    lateinit var resolve: TexTarget
    var depthTex = 0
    lateinit var final: TexTarget
    val bloom = ArrayList<TexTarget>()

    fun delete() {
        GLES30.glDeleteFramebuffers(1, intArrayOf(msFbo), 0)
        GLES30.glDeleteRenderbuffers(2, intArrayOf(msColor, msDepth), 0)
        if (::resolve.isInitialized) { resolve.delete(); GLES30.glDeleteTextures(1, intArrayOf(depthTex), 0) }
        if (::final.isInitialized) final.delete()
        bloom.forEach { it.delete() }; bloom.clear()
    }

    companion object {
        /** Builds the targets or returns null when any FBO is incomplete (caller steps the tier down). */
        fun create(w: Int, h: Int, samples: Int, hdr: Boolean, bloomMax: Int): FrameTargets? {
            val t = FrameTargets(w, h, samples, hdr, if (hdr) bloomMax else 0)
            val cf = if (hdr) GLES30.GL_RGBA16F else GLES30.GL_RGBA8
            t.msColor = gen(GLES30::glGenRenderbuffers)
            GLES30.glBindRenderbuffer(GLES30.GL_RENDERBUFFER, t.msColor)
            GLES30.glRenderbufferStorageMultisample(GLES30.GL_RENDERBUFFER, samples, cf, w, h)
            t.msDepth = gen(GLES30::glGenRenderbuffers)
            GLES30.glBindRenderbuffer(GLES30.GL_RENDERBUFFER, t.msDepth)
            GLES30.glRenderbufferStorageMultisample(GLES30.GL_RENDERBUFFER, samples, GLES30.GL_DEPTH_COMPONENT32F, w, h)
            t.msFbo = gen(GLES30::glGenFramebuffers)
            GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, t.msFbo)
            GLES30.glFramebufferRenderbuffer(GLES30.GL_FRAMEBUFFER, GLES30.GL_COLOR_ATTACHMENT0, GLES30.GL_RENDERBUFFER, t.msColor)
            GLES30.glFramebufferRenderbuffer(GLES30.GL_FRAMEBUFFER, GLES30.GL_DEPTH_ATTACHMENT, GLES30.GL_RENDERBUFFER, t.msDepth)
            var ok = fboComplete() && GLES30.glGetError() == GLES30.GL_NO_ERROR

            val opaque = colorTexture(TextureTable.OPAQUE, w, h, hdr)
            t.depthTex = depthTexture(TextureTable.SCENE_DEPTH, w, h)
            val rf = gen(GLES30::glGenFramebuffers)
            GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, rf)
            GLES30.glFramebufferTexture2D(GLES30.GL_FRAMEBUFFER, GLES30.GL_COLOR_ATTACHMENT0, GLES30.GL_TEXTURE_2D, opaque, 0)
            GLES30.glFramebufferTexture2D(GLES30.GL_FRAMEBUFFER, GLES30.GL_DEPTH_ATTACHMENT, GLES30.GL_TEXTURE_2D, t.depthTex, 0)
            t.resolve = TexTarget(opaque, rf, w, h)
            ok = ok && fboComplete()

            t.final = texTarget(TextureTable.FINAL, w, h, hdr)
            ok = ok && fboComplete()

            if (hdr) for ((lw, lh) in RenderBudget.bloomLevels(w, h, bloomMax)) {
                t.bloom.add(texTarget(TextureTable.BLOOM, lw, lh, true))
                ok = ok && fboComplete()
            }
            GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, 0)
            ok = ok && GLES30.glGetError() == GLES30.GL_NO_ERROR
            if (!ok) { t.delete(); return null }
            return t
        }

        private fun texTarget(spec: TextureSpec, w: Int, h: Int, hdr: Boolean): TexTarget {
            val tex = colorTexture(spec, w, h, hdr)
            val f = gen(GLES30::glGenFramebuffers)
            GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, f)
            GLES30.glFramebufferTexture2D(GLES30.GL_FRAMEBUFFER, GLES30.GL_COLOR_ATTACHMENT0, GLES30.GL_TEXTURE_2D, tex, 0)
            return TexTarget(tex, f, w, h)
        }
    }
}
