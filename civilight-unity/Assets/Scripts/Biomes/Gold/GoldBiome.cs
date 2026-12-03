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

        private BiomeContext _ctx;
        private DesertSandSurface _sand;
        private CivSandWind _wind;
        private float _ripples = float.NaN, _sparkle = float.NaN, _sub = float.NaN, _haze = -1f;
        private bool _rocksOn = true;

        [Preserve]
        public GoldBiome() { }

        public void Setup(BiomeContext ctx)
        {
            _ctx = ctx;
            _sand = DesertSandSurface.Create(ctx, "desert-gold", DesertSandSurface.GoldFallback(ctx));
            ApplySandParams(true);

            // haze = opts.haze: wind strength (0 hides the layer)
            _haze = ctx.Param("haze", -1f);
            _wind = CivSandWind.FromSidecar(ctx, "desert-gold-wind", 0, _haze);

            ApplyRocks();
        }

        /// <summary>ripples, sparkle, subsurface into the sand uniform (written only when one changed).</summary>
        private void ApplySandParams(bool force)
        {
            if (_sand == null) return;
            float ripples = _ctx.Param("ripples", float.NaN);
            float sparkle = _ctx.Param("sparkle", float.NaN);
            float sub = _ctx.Param("subsurface", float.NaN);
            if (!force && Same(ripples, _ripples) && Same(sparkle, _sparkle) && Same(sub, _sub)) return;
            _ripples = ripples; _sparkle = sparkle; _sub = sub;
            if (!float.IsNaN(ripples)) _sand.U[1].w = 0.085f * ripples;          // u[7] = 0.085 * ripples
            if (!float.IsNaN(sparkle)) _sand.U[2].w = Mathf.Max(0f, sparkle);    // u[11] = sparkle
            if (!float.IsNaN(sub)) _sand.U[3].w = sub;                           // u[15] = subsurface
            _sand.Apply();
        }

        private static bool Same(float a, float b) => (float.IsNaN(a) && float.IsNaN(b)) || a == b;

        /// <summary>rocks: false removes the sandstone outcrops (items 3..6, add order after floor, proxy, skirt).</summary>
        private void ApplyRocks()
        {
            bool on = _ctx.Param("rocks", 1f) >= 0.5f;
            if (on == _rocksOn) return;
            _rocksOn = on;
            foreach (var key in new[] { "3", "4", "5", "6" })
            {
                var t = _ctx.Find(key);
                if (t != null) t.gameObject.SetActive(on);
            }
        }

        /// <summary>The web update is empty; this only follows live viewer params (ripples, sparkle, subsurface, haze, rocks).</summary>
        public void Tick(float t, float dt)
        {
            if (_ctx == null) return;
            ApplySandParams(false);
            float haze = _ctx.Param("haze", -1f);
            if (haze != _haze)
            {
                _haze = haze;
                if (haze >= 0f) _wind?.SetStrength(haze);
            }
            ApplyRocks();
        }

        public bool OnPointer(in CivPointer e) { return false; }

        public void Dispose()
        {
            _wind?.Dispose();
            _wind = null;
            _sand?.Dispose();
            _sand = null;
            _ctx = null;
        }
    }
}
