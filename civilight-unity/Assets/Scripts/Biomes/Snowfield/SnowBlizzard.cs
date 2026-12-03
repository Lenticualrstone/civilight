using System;
using UnityEngine;
using global::Civilight.Unity.Civilight.Core;
using global::Civilight.Unity.Civilight.Shared.Particles;

namespace Civilight.Unity.Biomes.Snowfield
{
    /// <summary>
    /// createBlizzard (snowfield.js:~495-560): the airborne blizzard, one stateless draw of 6 vertices x (flakes + haze
    /// puffs) with the Civilight/Particles/Blizzard shader (BLIZZARD_WGSL port). The uniform BzU (16 floats) comes from the
    /// extractor sidecar entry "snowfield-blizzard" (the web's own values), or from the web defaults when it is missing.
    /// u = [hw, hd, r, base, windX, windZ, strength, speed, colR, colG, colB, top, bottom, flakes, puffs, haze].
    /// </summary>
    internal sealed class SnowBlizzard : IDisposable
    {
        public const string SidecarEntry = "snowfield-blizzard";
        /// <summary>Draw order inside the biome: the drift (CivSandWind) is 0, the blizzard 1 (web onTransparent order).</summary>
        public const int Order = 1;

        /// <summary>snowfield.js createSnowfield defaults: hw/hd = slab/2, r, base, WIND = -0.5, flake colour (linear), top = base + 1.3, bottom = base + 0.03, 24000 flakes, 140 puffs, haze 0.15.</summary>
        private static float[] Defaults()
        {
            const float wind = -0.5f;
            return new float[]
            {
                1.15f, 1.15f, 0.24f, 0.012f,
                Mathf.Cos(wind), Mathf.Sin(wind), 1f, 1f,
                0.904661f, 0.930111f, 0.964686f, 0.012f + 1.3f,
                0.012f + 0.03f, 24000f, 140f, 0.15f,
            };
        }

        private readonly float[] _u;
        private readonly CivParticleLayer _layer;
        private bool _disposed;

        public int Count => _layer != null ? _layer.Count : 0;

        public SnowBlizzard(BiomeContext ctx)
        {
            var u = ctx.Data != null ? ctx.Data.Floats(SidecarEntry) : null;
            if (u == null || u.Length < 16)
            {
                Debug.LogWarning("[Civilight] snowfield: no 'snowfield-blizzard' sidecar entry; using the web defaults.");
                u = Defaults();
            }
            _u = u;
            int count = Mathf.Max(0, (int)(_u[13] + 0.5f) + (int)(_u[14] + 0.5f));
            var mat = CivParticleShaders.CreateMaterial("Blizzard");
            _layer = CivParticleLayer.Create(ctx, "snowfield-blizzard", mat, count, Order);
            _layer.BoundsSize = 16f;
            Apply();
        }

        /// <summary>setStrength (blizzard opts: 0 = off, up to ~1.6 thicker).</summary>
        public void SetStrength(float v) { _u[6] = Mathf.Max(0f, float.IsNaN(v) ? 0f : v); Apply(); }

        /// <summary>setSpeed (wind speed of the airborne snow).</summary>
        public void SetSpeed(float v) { _u[7] = Mathf.Max(0f, float.IsNaN(v) ? 0f : v); Apply(); }

        /// <summary>opts.haze: whiteout puffs, the uniform carries 0.15 * haze.</summary>
        public void SetHaze(float v) { _u[15] = 0.15f * Mathf.Max(0f, float.IsNaN(v) ? 0f : v); Apply(); }

        private void Apply()
        {
            if (_layer == null) return;
            _layer.SetVector("_BzDims", _u[0], _u[1], _u[2], _u[3]);
            _layer.SetVector("_BzWind", _u[4], _u[5], _u[6], _u[7]);
            _layer.SetVector("_BzCol", _u[8], _u[9], _u[10], _u[11]);
            _layer.SetVector("_BzVol", _u[12], _u[13], _u[14], _u[15]);
            _layer.enabled = _u[6] > 0f;   // web draw(): skipped while strength <= 0
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            if (_layer != null) UnityEngine.Object.Destroy(_layer.gameObject);
        }
    }
}
