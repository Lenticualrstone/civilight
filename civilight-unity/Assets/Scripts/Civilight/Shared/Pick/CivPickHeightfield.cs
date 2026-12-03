using System;
using UnityEngine;
using Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Civilight.Shared.Pick
{
    /// <summary>What a surface sampler returns at (x, z) (the web's <c>surfAt</c> result).</summary>
    public struct PickSurfaceSample
    {
        /// <summary>Surface height above the biome base (terrain, or the water level where water covers it).</summary>
        public float Y;
        public bool Water;
        /// <summary>Terrain vertex/cell id the web reports (<c>k</c>): mesa rockfall reads the normal table at it, travertine its level.</summary>
        public int K;
        /// <summary>Pool level at K (travertine <c>T.LV[k]</c>; mesa: the river level there).</summary>
        public float Level;
    }

    /// <summary>A heightfield the ray can be marched over (mesa-canyon.js:1225 surfAt, travertine.js:1049 surfAt).</summary>
    public interface IPickSurface
    {
        /// <summary>False outside the grid (the web's <c>null</c>: treated as "above").</summary>
        bool Sample(float x, float z, out PickSurfaceSample s);
    }

    public struct PickHit
    {
        /// <summary>Engine space.</summary>
        public Vector3 P;
        public bool Water;
        public int K;
        public float Level;
    }

    /// <summary>
    /// Vertex grid (nx+1) x (nz+1) of heights Y[j*(nx+1)+i] at x = -hw + i*dx, z = -hd + j*dz, bilinear like the web
    /// (mesa-canyon.js:1226-1233; travertine.js:1050-1057). Data comes from the sidecar (see
    /// <see cref="CivPickHeightfield.ReadChannel"/>) or from the biome's own builder.
    /// </summary>
    public sealed class PickGrid
    {
        public readonly int Nx, Nz;
        public readonly float Hw, Hd, Dx, Dz;
        public readonly float[] Y;

        public PickGrid(int nx, int nz, float hw, float hd, float dx, float dz, float[] y)
        {
            Nx = nx; Nz = nz; Hw = hw; Hd = hd; Dx = dx; Dz = dz; Y = y;
        }

        /// <summary>The web grids use dx = 2*hw/nx, dz = 2*hd/nz.</summary>
        public PickGrid(int nx, int nz, float hw, float hd, float[] y) : this(nx, nz, hw, hd, 2f * hw / nx, 2f * hd / nz, y) { }

        /// <summary>
        /// Bilinear height and the nearest vertex <c>kk</c> (the corner of the cell chosen by <c>v &lt; 0.5, u &lt; 0.5</c>).
        /// False outside <c>[0, nx) x [0, nz)</c> cells.
        /// parity (synthetic H grid, 24x24, hw=hd=1.2): used by the mesa/trav marches below.
        /// </summary>
        public bool Bilinear(float x, float z, out float y, out int kk)
        {
            y = 0f; kk = 0;
            float fi = (x + Hw) / Dx, fj = (z + Hd) / Dz;
            if (fi < 0f || fj < 0f || fi >= Nx || fj >= Nz) return false;
            int i = Mathf.FloorToInt(fi), j = Mathf.FloorToInt(fj);
            float u = fi - i, v = fj - j;
            int k = j * (Nx + 1) + i;
            y = (Y[k] * (1f - u) + Y[k + 1] * u) * (1f - v) + (Y[k + Nx + 1] * (1f - u) + Y[k + Nx + 2] * u) * v;
            kk = v < 0.5f ? (u < 0.5f ? k : k + 1) : (u < 0.5f ? k + Nx + 1 : k + Nx + 2);
            return true;
        }
    }

    /// <summary>
    /// mesa-canyon.js:1225 surfAt: <c>wet = INC[kk] &amp;&amp; CD[kk] &lt; FH[kk] + 0.004</c>, <c>wl = bed + water + dipAt(x, z)</c>,
    /// y = wet ? max(y, wl) : y, water = wet &amp;&amp; wl &gt;= y - 0.001. Inc/Cd/Fh are the builder's per-vertex tables (T.INC, T.CD, T.FH).
    /// </summary>
    public sealed class MesaSurface : IPickSurface
    {
        public PickGrid Grid;
        public byte[] Inc;
        public float[] Cd, Fh;
        public float Bed, Water;
        /// <summary>shape.dipAt(x, z); null = 0.</summary>
        public Func<float, float, float> DipAt;

        public bool Sample(float x, float z, out PickSurfaceSample s)
        {
            s = default;
            if (!Grid.Bilinear(x, z, out float y, out int kk)) return false;
            bool wet = Inc[kk] != 0 && Cd[kk] < Fh[kk] + 0.004f;
            float wl = Bed + Water + (DipAt != null ? DipAt(x, z) : 0f);
            s.Y = wet ? Mathf.Max(y, wl) : y;
            s.Water = wet && wl >= y - 0.001f;
            s.K = kk;
            s.Level = wl;
            return true;
        }
    }

    /// <summary>
    /// travertine.js:1049 surfAt: <c>wet = WET[kk] &amp;&amp; LV[kk] &gt; y</c>, y = wet ? LV[kk] : y, level = LV[kk] (reported for any hit).
    /// </summary>
    public sealed class TravertineSurface : IPickSurface
    {
        public PickGrid Grid;
        public byte[] Wet;
        public float[] Lv;

        public bool Sample(float x, float z, out PickSurfaceSample s)
        {
            s = default;
            if (!Grid.Bilinear(x, z, out float y, out int kk)) return false;
            bool wet = Wet[kk] != 0 && Lv[kk] > y;
            s.Y = wet ? Lv[kk] : y;
            s.Water = wet;
            s.K = kk;
            s.Level = Lv[kk];
            return true;
        }
    }

    /// <summary>A plain height function (above the base) as a surface, for biomes that have one instead of a grid.</summary>
    public sealed class FuncSurface : IPickSurface
    {
        readonly Func<float, float, float> _height;
        public FuncSurface(Func<float, float, float> heightAboveBase) { _height = heightAboveBase; }
        public bool Sample(float x, float z, out PickSurfaceSample s)
        {
            s = default;
            s.Y = _height(x, z);
            return true;
        }
    }

    public static class CivPickHeightfield
    {
        /// <summary>mesa-canyon.js:1260 march step.</summary>
        public const float MesaStep = 0.003f;
        /// <summary>travertine.js:1071 march step.</summary>
        public const float TravertineStep = 0.0025f;

        /// <summary>
        /// The mesa/travertine pick (mesa-canyon.js:1247-1275, travertine.js:1062-1091): clip the ray to the block box
        /// (-hw, base, -hd)..(hw, base + top + 0.2, hd), march at <paramref name="step"/> until the ray is below the surface
        /// (<c>p.y - base - surf.y &lt; 0</c>; outside the grid counts as above), bisect 20 times, then reject hits outside the
        /// rounded footprint. top = D.top (mesa) / D.high (travertine).
        ///
        /// parity (synthetic world of pick-parity.mjs: base 0.05, hw=hd=1.2, rr=0.15, 24x24 grid, H(x,z)):
        ///  MesaSurface (bed 0.10, water 0.05, dip 0.01 sin 4z, INC = x &lt;= 0.9, CD = 0.01, FH = x &lt; 0.2 ? 0.02 : 0), top 0.9, step 0.003:
        ///    A (0.20478, 0.247874, 0.186038) dry k364;  B (-0.415998, 0.191996, -0.232007) water k258;
        ///    C (0.009578, 0.206705, 0.183717) water k362;  D (0.543821, 0.280896, 0.27191) dry k392;
        ///    G (-0.333923, 0.20657, 0.179217) water k359;  K (0.841608, 0.266433, -0.042308) dry k320;  E F H I J L miss.
        ///  TravertineSurface (WET = x &lt; 0.2, LV = 0.20), top 0.8, step 0.0025 (level 0.2):
        ///    A (0.20478, 0.247874, 0.186038) dry k364;  B (-0.438095, 0.25, -0.138095) water k283;
        ///    C (0.071429, 0.25, 0.078571) water k338;  D (0.543821, 0.280896, 0.27191) dry k392;
        ///    G (-0.384211, 0.25, 0.215789) water k358;  E F H I J miss.
        /// </summary>
        public static bool March<T>(in CivRay ray, T surf, float baseY, float top, float hw, float hd, float slabRadius,
            float step, out PickHit hit) where T : IPickSurface
        {
            hit = default;
            Vector3 o = ray.O, d = ray.D;
            var lo = new Vector3(-hw, baseY, -hd);
            var hi = new Vector3(hw, baseY + top + 0.2f, hd);
            if (!CivPick.SlabClip(ray, lo, hi, 1e3f, out double t0, out double t1)) return false;
            double prev = t0;
            for (double t = t0; t <= t1; t += step)
            {
                if (Above(o, d, t, surf, baseY) < 0f)
                {
                    double a = prev, b = t;
                    for (int k = 0; k < 20; k++)
                    {
                        double m = (a + b) / 2.0;
                        if (Above(o, d, m, surf, baseY) < 0f) b = m; else a = m;
                    }
                    float fb = (float)b;
                    Vector3 p = new Vector3(o.x + d.x * fb, o.y + d.y * fb, o.z + d.z * fb);
                    if (!surf.Sample(p.x, p.z, out PickSurfaceSample s) || CivPick.RoundedRectSdf(p.x, p.z, hw, hd, slabRadius) > 0f)
                        return false;
                    hit = new PickHit { P = p, Water = s.Water, K = s.K, Level = s.Level };
                    return true;
                }
                prev = t;
            }
            return false;
        }

        // the web's `above(t)`: p.y - base - surf.y, or 1 outside the grid
        static float Above<T>(Vector3 o, Vector3 d, double t, T surf, float baseY) where T : IPickSurface
        {
            float ft = (float)t;
            float px = o.x + d.x * ft, py = o.y + d.y * ft, pz = o.z + d.z * ft;
            return surf.Sample(px, pz, out PickSurfaceSample s) ? py - baseY - s.Y : 1f;
        }

        /// <summary>
        /// One channel of a sidecar texture/storage entry as floats (little endian), e.g. a height or wet-mask channel of an
        /// rgba32float table: float index = texel * (bytesPerPixel / 4) + channel. Returns null when the entry is missing.
        /// Channel layouts are per biome (the sim-state / bake layouts are documented in the biome's own adapter), so the
        /// caller names the channel. width/height come from the entry (height recomputed from the byte length when the
        /// entry has none).
        /// </summary>
        public static float[] ReadChannel(BiomeData data, string name, int channel, out int width, out int height)
        {
            width = 0; height = 0;
            if (data == null || !data.TryGet(name, out SceneSidecarEntryV2 e, out ArraySegment<byte> seg)) return null;
            int comps = e.bytesPerPixel >= 4 ? e.bytesPerPixel / 4 : 1;
            if (channel < 0 || channel >= comps) return null;
            int count = seg.Count / (comps * 4);
            var f = new float[count];
            for (int i = 0; i < count; i++)
                f[i] = BitConverter.ToSingle(seg.Array, seg.Offset + (i * comps + channel) * 4);
            width = e.width > 0 ? e.width : count;
            height = e.height > 0 ? e.height : (width > 0 ? count / width : 0);
            return f;
        }

        /// <summary>float[] -> byte mask (v &gt; threshold), for wet/inc tables read with <see cref="ReadChannel"/>.</summary>
        public static byte[] ToMask(float[] v, float threshold = 0.5f)
        {
            if (v == null) return null;
            var m = new byte[v.Length];
            for (int i = 0; i < v.Length; i++) m[i] = (byte)(v[i] > threshold ? 1 : 0);
            return m;
        }
    }
}
