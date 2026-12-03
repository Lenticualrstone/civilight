using UnityEngine;
using UnityEngine.Scripting;
using global::Civilight.Unity.Civilight.Core;
using global::Civilight.Unity.Civilight.Shared.Particles;

namespace Civilight.Unity.Biomes.Gold
{
    /// <summary>
    /// 황금사막 (scenes/desert-gold.js createDesertGold). The static diorama (floor, sunk sand proxy that casts the dune
    /// shadows, skirt, 4 sandstone outcrops = items 3..6) comes from the glb as Civilight/Standard items. This script owns the
    /// two custom draws of the web scene:
    ///   - onOpaque: the granular sand shader on custom:sand (ripples, grains, glints, subsurface) = DesertSandSurface;
    ///   - onTransparent: blown sand (saltation, spindrift, dust sheets) = the shared CivSandWind built from the sidecar
    ///     tables (desert-gold-wind, -hm, -pt).
    /// Nothing moves on the CPU (createDesertGold.update is empty): the wind is time-driven in the vertex shader.
    /// Live viewer params: sparkle, subsurface, ripples (sand uniform), haze (wind strength), rocks (hides the outcrops).
    /// seed / wind change the dune geometry and need a re-extraction.
    /// </summary>
    [Preserve]
    [CivilightBiome("gold")]
    public sealed class GoldBiome : ICivilightBiome
    {
        public string Id => "gold";

        private DesertSandSurface _sand;
        private CivSandWind _wind;

        [Preserve]
        public GoldBiome() { }

        public void Setup(BiomeContext ctx)
        {
            _sand = DesertSandSurface.Create(ctx, "desert-gold", DesertSandSurface.GoldFallback(ctx));
            if (_sand != null)
            {
                float ripples = ctx.Param("ripples", float.NaN);
                float sparkle = ctx.Param("sparkle", float.NaN);
                float sub = ctx.Param("subsurface", float.NaN);
                if (!float.IsNaN(ripples)) _sand.U[1].w = 0.085f * ripples;          // u[7] = 0.085 * ripples
                if (!float.IsNaN(sparkle)) _sand.U[2].w = Mathf.Max(0f, sparkle);    // u[11] = sparkle
                if (!float.IsNaN(sub)) _sand.U[3].w = sub;                           // u[15] = subsurface
                _sand.Apply();
            }

            // haze = opts.haze: wind strength (0 hides the layer)
            float haze = ctx.Param("haze", -1f);
            _wind = CivSandWind.FromSidecar(ctx, "desert-gold-wind", 0, haze);

            // rocks: false removes the sandstone outcrops (items 3..6, add order after floor, proxy, skirt)
            if (ctx.Param("rocks", 1f) < 0.5f)
            {
                foreach (var key in new[] { "3", "4", "5", "6" })
                {
                    var t = ctx.Find(key);
                    if (t != null) t.gameObject.SetActive(false);
                }
            }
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
