using System;

namespace Civilight.Unity.Biomes.Glacier
{
    /// <summary>
    /// engine.js makeNoise(seed): the xorshift32 permutation shuffle and value2 (the only noise the glacier update uses:
    /// the current's meanders, glacier.js:846). Bit-exact with the JS: uint32 arithmetic, same shuffle order.
    /// </summary>
    internal sealed class GlacierNoise
    {
        private readonly byte[] _perm = new byte[512];

        public GlacierNoise(uint seed)
        {
            uint s = seed == 0u ? 1u : seed;
            var p = new byte[256];
            for (int i = 0; i < 256; i++) p[i] = (byte)i;
            for (int i = 255; i > 0; i--)
            {
                s ^= s << 13;
                s ^= s >> 17;
                s ^= s << 5;
                double r = s / 4294967296.0;
                int j = (int)Math.Floor(r * (i + 1));
                byte t = p[i];
                p[i] = p[j];
                p[j] = t;
            }
            for (int i = 0; i < 512; i++) _perm[i] = p[i & 255];
        }

        private static double Fade(double t) => t * t * t * (t * (t * 6.0 - 15.0) + 10.0);

        private double H2(int i, int j) => _perm[(i & 255) + _perm[j & 255]] / 127.5 - 1.0;

        public double Value2(double x, double y)
        {
            int xi = (int)Math.Floor(x), yi = (int)Math.Floor(y);
            double u = Fade(x - xi), v = Fade(y - yi);
            double a = H2(xi, yi), b = H2(xi + 1, yi), c = H2(xi, yi + 1), d = H2(xi + 1, yi + 1);
            double l0 = a + (b - a) * u, l1 = c + (d - c) * u;
            return l0 + (l1 - l0) * v;
        }
    }

    /// <summary>The tiny xorshift32 the press push uses for its random spin (JS draws it from the scene's seeded rng).</summary>
    internal sealed class GlacierRng
    {
        private uint _s;

        public GlacierRng(uint seed) { _s = seed == 0u ? 1u : seed; }

        public double Next()
        {
            _s ^= _s << 13;
            _s ^= _s >> 17;
            _s ^= _s << 5;
            return _s / 4294967296.0;
        }
    }
}
