using System;

namespace Civilight.Unity.Civilight.Shared.Boids
{
    /// <summary>
    /// Port of engine.js makeNoise (:114-171): the seeded xorshift32 <c>rand</c> plus <c>simplex3</c>, bit for bit
    /// (uint arithmetic where JS used int32 + >>> 0, double maths inside simplex3). The boid steppers draw from the
    /// same streams as the web scenes (E.makeNoise(seed + 13).rand for spawns / goals, makeNoise(seed + 19).simplex3
    /// for the wander), so a school started from the same seed swims the same way.
    /// </summary>
    public sealed class BoidNoise
    {
        private static readonly int[][] G3 =
        {
            new[] { 1, 1, 0 }, new[] { -1, 1, 0 }, new[] { 1, -1, 0 }, new[] { -1, -1, 0 },
            new[] { 1, 0, 1 }, new[] { -1, 0, 1 }, new[] { 1, 0, -1 }, new[] { -1, 0, -1 },
            new[] { 0, 1, 1 }, new[] { 0, -1, 1 }, new[] { 0, 1, -1 }, new[] { 0, -1, -1 },
        };

        private uint _s;
        private readonly byte[] _perm = new byte[512];

        public BoidNoise(int seed)
        {
            _s = unchecked((uint)seed);
            if (_s == 0u) _s = 1u;
            var p = new byte[256];
            for (int i = 0; i < 256; i++) p[i] = (byte)i;
            for (int i = 255; i > 0; i--)
            {
                int j = (int)Math.Floor(RandD() * (i + 1));
                byte t = p[i]; p[i] = p[j]; p[j] = t;
            }
            for (int i = 0; i < 512; i++) _perm[i] = p[i & 255];
        }

        /// <summary>xorshift32 in [0,1) as a double (exactly the JS value).</summary>
        public double RandD()
        {
            unchecked
            {
                _s ^= _s << 13;
                _s ^= _s >> 17;
                _s ^= _s << 5;
            }
            return _s / 4294967296.0;
        }

        /// <summary>The JS <c>rand()</c> as float (never returns 1).</summary>
        public float Rand()
        {
            float f = (float)RandD();
            return f >= 1f ? 0.99999994f : f;
        }

        /// <summary>engine.js simplex3 (about -1..1).</summary>
        public float Simplex3(double xin, double yin, double zin)
        {
            const double F3 = 1.0 / 3.0, G3c = 1.0 / 6.0;
            double s0 = (xin + yin + zin) * F3;
            int i = (int)Math.Floor(xin + s0), j = (int)Math.Floor(yin + s0), k = (int)Math.Floor(zin + s0);
            double t = (i + j + k) * G3c;
            double x0 = xin - (i - t), y0 = yin - (j - t), z0 = zin - (k - t);
            int i1, j1, k1, i2, j2, k2;
            if (x0 >= y0)
            {
                if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
                else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; }
                else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
            }
            else
            {
                if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; }
                else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; }
                else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
            }
            double x1 = x0 - i1 + G3c, y1 = y0 - j1 + G3c, z1 = z0 - k1 + G3c;
            double x2 = x0 - i2 + 2 * G3c, y2 = y0 - j2 + 2 * G3c, z2 = z0 - k2 + 2 * G3c;
            double x3 = x0 - 1 + 0.5, y3 = y0 - 1 + 0.5, z3 = z0 - 1 + 0.5;
            int ii = i & 255, jj = j & 255, kk = k & 255;
            double n0 = Corner(_perm[ii + _perm[jj + _perm[kk]]] % 12, x0, y0, z0);
            double n1 = Corner(_perm[ii + i1 + _perm[jj + j1 + _perm[kk + k1]]] % 12, x1, y1, z1);
            double n2 = Corner(_perm[ii + i2 + _perm[jj + j2 + _perm[kk + k2]]] % 12, x2, y2, z2);
            double n3 = Corner(_perm[ii + 1 + _perm[jj + 1 + _perm[kk + 1]]] % 12, x3, y3, z3);
            return (float)(32.0 * (n0 + n1 + n2 + n3));
        }

        private static double Corner(int gi, double x, double y, double z)
        {
            double tt = 0.6 - x * x - y * y - z * z;
            if (tt < 0) return 0;
            tt *= tt;
            int[] g = G3[gi];
            return tt * tt * (g[0] * x + g[1] * y + g[2] * z);
        }
    }

    /// <summary>
    /// ruins.js rng(seed) (:103-109): the mulberry32 variant the flooded-street fish spawn and goal picks use.
    /// <c>Next()</c> = f(), <c>Range(lo, hi)</c> = f.r, <c>Signed()</c> = f.s.
    /// </summary>
    public sealed class BoidMulberry
    {
        private uint _a;

        public BoidMulberry(int seed)
        {
            // (seed * 2654435761) >>> 0 || 1
            unchecked
            {
                _a = (uint)((ulong)(uint)seed * 2654435761UL);
                if (_a == 0u) _a = 1u;
            }
        }

        public float Next()
        {
            unchecked
            {
                _a += 0x6D2B79F5u;
                uint t = (_a ^ (_a >> 15)) * (1u | _a);
                t = (t + (t ^ (t >> 7)) * (61u | t)) ^ t;
                double v = (t ^ (t >> 14)) / 4294967296.0;
                float f = (float)v;
                return f >= 1f ? 0.99999994f : f;
            }
        }

        public float Range(float lo, float hi) => lo + (hi - lo) * Next();
        public float Signed() => Next() * 2f - 1f;
    }
}
