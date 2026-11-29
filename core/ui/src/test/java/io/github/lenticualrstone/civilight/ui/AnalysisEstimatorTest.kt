package io.github.lenticualrstone.civilight.ui

import io.github.lenticualrstone.civilight.ui.feature.IllustrationBodyEstimator
import io.github.lenticualrstone.civilight.ui.feature.ManuscriptStyleAnalyzer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AnalysisEstimatorTest {

    @Test
    fun `face close-up marks all body dimensions unavailable while extracting hair and eyes`() {
        val result = IllustrationBodyEstimator.estimate(
            tagScores = mapOf(
                "1girl" to 0.96f,
                "portrait" to 0.82f,
                "close-up" to 0.70f,
                "silver_hair" to 0.91f,
                "long_hair" to 0.85f,
                "red_eyes" to 0.88f,
                "smile" to 0.60f,
            ),
            heightCm = 165,
        )
        assertFalse(result.bust.isMeasured)
        assertFalse(result.cup.isMeasured)
        assertFalse(result.waist.isMeasured)
        assertFalse(result.hips.isMeasured)
        assertTrue(result.bust.displayText.startsWith("측정 불가"))
        assertTrue(result.hips.displayText.startsWith("측정 불가"))
        assertTrue(result.summaryLine.contains("측정 불가"))
        assertTrue("은발" in result.hairTags)
        assertTrue("적안" in result.eyeTags)
    }

    @Test
    fun `upper body shot estimates bust and cup while excluding hips as unavailable`() {
        val result = IllustrationBodyEstimator.estimate(
            tagScores = mapOf(
                "1girl" to 0.95f,
                "upper_body" to 0.88f,
                "medium_breasts" to 0.78f,
                "black_hair" to 0.90f,
                "blue_eyes" to 0.80f,
            ),
            heightCm = 162,
        )
        assertTrue(result.bust.isMeasured)
        assertTrue(result.cup.isMeasured)
        assertFalse(result.hips.isMeasured)
        assertEquals("측정 불가 (하반신 미노출)", result.hips.displayText)
        assertTrue(result.summaryLine.contains("컵"))
    }

    @Test
    fun `heavy cloak occlusion excludes waist from estimation`() {
        val result = IllustrationBodyEstimator.estimate(
            tagScores = mapOf(
                "1girl" to 0.92f,
                "full_body" to 0.75f,
                "cloak" to 0.84f,
                "oversized_clothes" to 0.70f,
            ),
            heightCm = 160,
        )
        assertFalse(result.waist.isMeasured)
        assertEquals("측정 불가 (의상 가림)", result.waist.displayText)
        assertFalse(result.bust.isMeasured)
        assertEquals("측정 불가 (의상 가림)", result.bust.displayText)
    }

    @Test
    fun `male character excludes cup size as unavailable while measuring chest and waist`() {
        val result = IllustrationBodyEstimator.estimate(
            tagScores = mapOf(
                "1boy" to 0.95f,
                "male_focus" to 0.92f,
                "full_body" to 0.85f,
                "muscular" to 0.65f,
            ),
            heightCm = 182,
        )
        assertFalse(result.cup.isMeasured)
        assertEquals("측정 불가 (남성 캐릭터)", result.cup.displayText)
        assertTrue(result.bust.isMeasured)
        assertTrue(result.waist.isMeasured)
        assertTrue(result.hips.isMeasured)
    }

    @Test
    fun `full body female with large breasts and explicit height measures all fields consistently`() {
        val result = IllustrationBodyEstimator.estimate(
            tagScores = mapOf(
                "1girl" to 0.98f,
                "full_body" to 0.90f,
                "large_breasts" to 0.86f,
                "narrow_waist" to 0.60f,
                "curvy" to 0.55f,
                "wide_hips" to 0.50f,
            ),
            heightCm = 166,
        )
        assertFalse(result.heightWasEstimated)
        assertTrue(result.bust.isMeasured)
        assertTrue(result.cup.isMeasured)
        assertTrue(result.waist.isMeasured)
        assertTrue(result.hips.isMeasured)
        assertTrue(result.summaryLine.contains("B "))
        assertTrue(result.summaryLine.contains("W "))
        assertTrue(result.summaryLine.contains("H "))
    }

    @Test
    fun `manuscript style analyzer computes dialogue share and repeated endings`() {
        val report = ManuscriptStyleAnalyzer.analyze(
            dialogues = listOf(
                "리엔" to "잠깐만 기다려.",
                "하르트" to "왜 그래?",
                "리엔" to "저기 봐, 등불이 꺼졌어.",
            ),
            narrations = listOf(
                "복도 끝에서 바람이 불었다. 창문이 흔들렸다. 그림자가 길어졌다.",
                "그녀는 숨을 삼켰다.",
            ),
        )
        assertEquals(3, report.dialogueCount)
        assertEquals(2, report.narrationCount)
        assertEquals(60, report.dialogueRatioPercent)
        assertEquals("리엔" to 2, report.speakerShares.first())
        assertTrue(report.repeatedEndings.any { it.first == "~었다" || it.first == "~였다" || it.first == "~켰다" } || report.repeatedEndings.isEmpty())
    }
}
