using UnityEngine;
using UnityEngine.Scripting;
using global::Civilight.Unity.Biomes.Gold;
using global::Civilight.Unity.Civilight.Core;
using global::Civilight.Unity.Civilight.Shared.Particles;

namespace Civilight.Unity.Biomes.Black
{
    /// <summary>
    /// 검은사막 (scenes/desert-black.js createBlackDesert). Same two custom draws as the gold desert with black parameters:
    ///   - onOpaque: the gold sand shader (Civilight/DesertSand) with the black uniform (sidecar block desert-black-sand:
    ///     glassy volcanic grains, blue-violet grazing sheen, sparse glints) on custom:sand;
    ///   - onTransparent: black grit blown by the shared CivSandWind (desert-black-wind tables).
    /// Items: 1 sand proxy (shadow caster), 2 skirt, 3 basalt columns (outcrops), 4 lava fragments (rocks).
    /// createBlackDesert.update is empty. Live viewer params: glint, sheen, haze, outcrops, rocks (hide).
    /// seed, relief, drift (not exposed by CivSandWind) and the rock count need a re-extraction.
    /// </summary>
    [Preserve]
    [CivilightBiome("black")]
    public sealed class BlackBiome : ICivilightBiome
    {
        public string Id => "black";

        private DesertSandSurface _sand;
        private CivSandWind _wind;

        [Preserve]
        public BlackBiome() { }

        public void Setup(BiomeContext ctx)
        {
            _sand = DesertSandSurface.Create(ctx, "desert-black-sand", DesertSandSurface.BlackFallback(ctx));
            if (_sand != null)
            {
                float glint = ctx.Param("glint", float.NaN);
                float sheen = ctx.Param("sheen", float.NaN);
                if (!float.IsNaN(glint)) _sand.U[2].w = 1.1f * Mathf.Max(0f, glint);     // u[11] = 1.1 * glint
                if (!float.IsNaN(sheen)) _sand.U[5].w = 0.035f * Mathf.Max(0f, sheen);   // u[23] = 0.035 * sheen
                _sand.Apply();
            }

            float haze = ctx.Param("haze", -1f);
            _wind = CivSandWind.FromSidecar(ctx, "desert-black-wind", 0, haze);

            // outcrops: false removes the basalt columns (item 3); rocks: 0 removes the lava fragments (item 4)
            if (ctx.Param("outcrops", 1f) < 0.5f) Hide(ctx, "3");
            if (ctx.Param("rocks", 110f) < 0.5f) Hide(ctx, "4");
        }

        private static void Hide(BiomeContext ctx, string key)
        {
            var t = ctx.Find(key);
            if (t != null) t.gameObject.SetActive(false);
        }

        public void Tick(float t, float dt) { }

        public bool OnPointer(in CivPointer e) { return false; }

        public void Dispose()
        {
            _wind?.Dispose();
            _wind = null;
            _sand?.Dispose();
            _sand = null;
        }
    }
}
