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

        private BiomeContext _ctx;
        private DesertSandSurface _sand;
        private CivSandWind _wind;
        private float _glint = float.NaN, _sheen = float.NaN, _haze = -1f, _drift = 1f;
        private bool _outcropsOn = true, _rocksOn = true;

        [Preserve]
        public BlackBiome() { }

        public void Setup(BiomeContext ctx)
        {
            _ctx = ctx;
            _sand = DesertSandSurface.Create(ctx, "desert-black-sand", DesertSandSurface.BlackFallback(ctx));
            ApplySandParams(true);

            _haze = ctx.Param("haze", -1f);
            _wind = CivSandWind.FromSidecar(ctx, "desert-black-wind", 0, _haze);

            ApplyToggles();
        }

        /// <summary>glint, sheen into the sand uniform (written only when one changed).</summary>
        private void ApplySandParams(bool force)
        {
            if (_sand == null) return;
            float glint = _ctx.Param("glint", float.NaN);
            float sheen = _ctx.Param("sheen", float.NaN);
            if (!force && Same(glint, _glint) && Same(sheen, _sheen)) return;
            _glint = glint; _sheen = sheen;
            if (!float.IsNaN(glint)) _sand.U[2].w = 1.1f * Mathf.Max(0f, glint);     // u[11] = 1.1 * glint
            if (!float.IsNaN(sheen)) _sand.U[5].w = 0.035f * Mathf.Max(0f, sheen);   // u[23] = 0.035 * sheen
            _sand.Apply();
        }

        private static bool Same(float a, float b) => (float.IsNaN(a) && float.IsNaN(b)) || a == b;

        /// <summary>outcrops: false removes the basalt columns (item 3); rocks: 0 removes the lava fragments (item 4).</summary>
        private void ApplyToggles()
        {
            bool outcrops = _ctx.Param("outcrops", 1f) >= 0.5f, rocks = _ctx.Param("rocks", 110f) >= 0.5f;
            if (outcrops != _outcropsOn) { _outcropsOn = outcrops; Show("3", outcrops); }
            if (rocks != _rocksOn) { _rocksOn = rocks; Show("4", rocks); }
        }

        private void Show(string key, bool on)
        {
            var t = _ctx.Find(key);
            if (t != null) t.gameObject.SetActive(on);
        }

        /// <summary>The web update is empty; this only follows live viewer params (glint, sheen, haze, drift, outcrops, rocks).</summary>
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
            // drift = opts.drift: wind speed (the sidecar holds the speed at the default 1)
            float drift = _ctx.Param("drift", 1f);
            if (drift != _drift)
            {
                _drift = drift;
                _wind?.SetSpeedScale(drift);
            }
            ApplyToggles();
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
