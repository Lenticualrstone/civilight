using System;
using UnityEngine;
using global::Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Biomes.Coral
{
    /// <summary>
    /// The reef floor as the web fish and the tap pick see it: <c>ground(x, z) = base + max(shape.height(x, z), rockTopAt(x, z))</c>
    /// (coral-reef.js:1650, shape :233-261, rockTopAt :271-279).
    ///
    /// shape.height needs the seeded fbm / simplex noise of the extractor's engine, which Unity does not re-port, so the
    /// adapter (tools/scene-extractor/adapters/coral.mjs) bakes it into the sidecar entry "coral-height" (R32F, 385 x 385 on the
    /// closed square [-1.15, 1.15]^2, row = z, column = x) and this class reads it bilinearly. DEVIATION: the grid step is
    /// 0.006 world units, so the floor under a fish can differ from the analytic height by a few 1e-4. The rock outcrops
    /// (entry "coral-rocks": x, z, rx, ry, rz, rot, cy) are evaluated analytically, so their edges stay exact.
    /// </summary>
    internal sealed class CoralGround
    {
        public const string HeightEntry = "coral-height";
        public const string RocksEntry = "coral-rocks";
        private const float Half = 1.15f;

        private readonly float[] _h;
        private readonly int _n;
        private readonly float _step;
        private readonly float _base;
        private readonly float[] _rocks;   // x, z, rx, ry, rz, rot, cy
        private readonly float[] _cos, _sin;

        private CoralGround(float[] h, int n, float[] rocks, float baseY)
        {
            _h = h;
            _n = n;
            _step = 2f * Half / (n - 1);
            _base = baseY;
            _rocks = rocks ?? new float[0];
            int rc = _rocks.Length / 7;
            _cos = new float[rc];
            _sin = new float[rc];
            for (int i = 0; i < rc; i++)
            {
                _cos[i] = Mathf.Cos(_rocks[i * 7 + 5]);
                _sin[i] = Mathf.Sin(_rocks[i * 7 + 5]);
            }
        }

        /// <summary>Reads the sidecar; null when the height grid is missing.</summary>
        public static CoralGround FromSidecar(BiomeData data, float baseY)
        {
            if (data == null) return null;
            var h = data.Floats(HeightEntry);
            if (h == null || h.Length < 4) return null;
            int n = Mathf.RoundToInt(Mathf.Sqrt(h.Length));
            if (n < 2 || n * n != h.Length) return null;
            return new CoralGround(h, n, data.Floats(RocksEntry), baseY);
        }

        /// <summary>shape.height(x, z), block-local (the base is not added).</summary>
        public float Height(float x, float z)
        {
            float gx = Mathf.Clamp((x + Half) / _step, 0f, _n - 1);
            float gz = Mathf.Clamp((z + Half) / _step, 0f, _n - 1);
            int i0 = Mathf.Min((int)gx, _n - 2), j0 = Mathf.Min((int)gz, _n - 2);
            float fx = gx - i0, fz = gz - j0;
            int c = j0 * _n + i0;
            float a = _h[c] + (_h[c + 1] - _h[c]) * fx;
            float b = _h[c + _n] + (_h[c + _n + 1] - _h[c + _n]) * fx;
            return a + (b - a) * fz;
        }

        /// <summary>Height of the rock surfaces above (x, z) (block-local) or -1.</summary>
        public float RockTop(float x, float z)
        {
            float best = -1f;
            int rc = _rocks.Length / 7;
            for (int i = 0; i < rc; i++)
            {
                int o = i * 7;
                float dx = x - _rocks[o], dz = z - _rocks[o + 1];
                float c = _cos[i], s = _sin[i];
                float lx = (c * dx - s * dz) / _rocks[o + 2], lz = (s * dx + c * dz) / _rocks[o + 4];
                float q = lx * lx + lz * lz;
                if (q < 0.92f) best = Mathf.Max(best, _rocks[o + 6] + _rocks[o + 3] * Mathf.Sqrt(1f - q) * 0.9f);
            }
            return best;
        }

        /// <summary>World (engine) y of the floor: base + max(height, rock top).</summary>
        public float Ground(float x, float z) => _base + Mathf.Max(Height(x, z), RockTop(x, z));
    }
}
