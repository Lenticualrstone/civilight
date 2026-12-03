using System;
using System.Collections.Generic;
using UnityEngine;

namespace Civilight.Unity.Civilight.Shared.Pick
{
    /// <summary>
    /// Analytic picking primitives, ported 1:1 from the web scenes (spec 2.1 "C-Pick"). Pure functions of an engine-space
    /// <see cref="CivRay"/>: no Physics colliders, no allocation. Every function names its web source.
    ///
    /// Expected values: tools/parity/pick-parity.mjs runs the same maths on the fixed rays A..L against the synthetic
    /// world defined at the top of that file; the numbers next to each function are its output (float tolerance ~1e-4,
    /// ~2e-3 for marches). CivPickParity.Run() re-checks all of them on device.
    /// </summary>
    public static class CivPick
    {
        /// <summary>
        /// Rounded-rectangle footprint signed distance, centre at the origin (coast.js:166, identical in aquarium.js:63,
        /// alien-ocean.js:105, ...). Negative inside.
        /// parity (hw=hd=1.2, r=0.15): (0,0) -1.2; (1.1,0.2) -0.1; (1.19,1.19) 0.04799; (1.3,-0.4) 0.1; (-1.15,1.1) -0.038197; (0.9,-1) -0.2
        /// </summary>
        public static float RoundedRectSdf(float x, float z, float hw, float hd, float r)
        {
            float qx = Mathf.Abs(x) - (hw - r), qz = Mathf.Abs(z) - (hd - r);
            float mx = Mathf.Max(qx, 0f), mz = Mathf.Max(qz, 0f);
            return Mathf.Sqrt(mx * mx + mz * mz) + Mathf.Min(Mathf.Max(qx, qz), 0f) - r;
        }

        /// <summary>
        /// Ray against the horizontal plane y = <paramref name="y"/>. Web: coast.js:721 hitWater / rainforest.js:2036 hitY
        /// (<c>|dy| &lt; 1e-6 -> miss; k = (wl - a.y)/dy; k &lt; 0 -> miss</c>, so t == 0 still hits: allowZero = true) and
        /// cave-lake.js:1244 (<c>tw &lt;= 0 -> miss</c>: allowZero = false). The web's dy is the UNNORMALISED far-near
        /// difference, the cave-lake one is the unit direction's; the eps only matters for near-horizontal rays that
        /// cannot reach a plane anyway, so one eps is used (pass 1e-6 / segmentLength to mimic coast exactly).
        /// t is the distance along the unit ray (point = ray.At(t)).
        /// parity wl = 0.35 (rays A..L): A -> (0.211972, 0.315493); B (-0.47619, 0.02381); F (0, 0); E (up) miss.
        /// </summary>
        public static bool PlaneY(in CivRay ray, float y, out float t, float eps = 1e-6f, bool allowZero = true)
        {
            t = 0f;
            float dy = ray.D.y;
            if (Mathf.Abs(dy) < eps) return false;
            float k = (y - ray.O.y) / dy;
            if (allowZero ? k < 0f : k <= 0f) return false;
            t = k;
            return true;
        }

        /// <summary>The (x, z) where the ray meets y = <paramref name="y"/> (rainforest.js hitY, coast.js px/pz).</summary>
        public static bool PlaneXZ(in CivRay ray, float y, out Vector2 xz, float eps = 1e-6f)
        {
            xz = default;
            if (!PlaneY(ray, y, out float t, eps, true)) return false;
            xz = new Vector2(ray.O.x + ray.D.x * t, ray.O.z + ray.D.z * t);
            return true;
        }

        /// <summary>
        /// Nearest forward hit on a sphere (crystal-cave.js:2135, crystal-forest.js:1403, ...):
        /// <c>b = dot(oc, d); c = |oc|^2 - r^2; disc = b^2 - c; disc &gt; 0; s = -b - sqrt(disc); s &gt; 0</c>.
        /// A ray starting inside the sphere does NOT hit (as on the web).
        /// parity (cave sphere (0.9,0.5,0.6) r0.2, ray K): hit (0.917025, 0.568101, 0.787276).
        /// </summary>
        public static bool Sphere(in CivRay ray, Vector3 c, float radius, out float s) => SphereSq(ray, c, radius * radius, out s);

        /// <summary>Same with the radius squared given directly (crystal-forest crowns use <c>r*r*0.7</c>).</summary>
        public static bool SphereSq(in CivRay ray, Vector3 c, float radiusSq, out float s)
        {
            s = 0f;
            float ox = ray.O.x - c.x, oy = ray.O.y - c.y, oz = ray.O.z - c.z;
            float b = ox * ray.D.x + oy * ray.D.y + oz * ray.D.z;
            float cc = ox * ox + oy * oy + oz * oz - radiusSq;
            float disc = b * b - cc;
            if (!(disc > 0f)) return false;
            float ss = -b - Mathf.Sqrt(disc);
            if (!(ss > 0f)) return false;
            s = ss;
            return true;
        }

        /// <summary>
        /// "Capsule" test of crystal-forest.js:1409 / crystal-cave.js:2146: the closest approach between the ray and the segment a-b
        /// (clamped, not a true capsule intersection); hit when the gap is below <paramref name="radius"/>. sp = distance along
        /// the ray at the closest approach (the web's pick distance). The callers' extra conditions (<c>sp &lt; best</c>) stay with them.
        /// Forest trunks pass radius = max(r * 1.6, 0.03); cave beams pass r as stored (already *1.4 at build).
        /// parity (forest trunk a=(0.3,0.1,0.2) b=(0.3,0.7,0.2) r0.03, ray J): hit (0.3, 0.38, 0.2).
        /// </summary>
        public static bool CapsuleSampled(in CivRay ray, Vector3 a, Vector3 b, float radius, out float sp)
        {
            sp = 0f;
            Vector3 ab = b - a, w = ray.O - a, d = ray.D;
            float bb = Vector3.Dot(d, ab), cc = Vector3.Dot(ab, ab), dd = Vector3.Dot(d, w), ee = Vector3.Dot(ab, w);
            float den = Mathf.Max(cc - bb * bb, 1e-6f);
            float u0 = Mathf.Clamp01((ee - bb * dd) / den);
            float s = Mathf.Max(bb * u0 - dd, 0f);
            float u = Mathf.Clamp01((ee + bb * s) / cc);
            Vector3 q = (ray.O + d * s) - (a + ab * u);
            if (!(q.magnitude < radius)) return false;
            sp = s;
            return true;
        }

        /// <summary>
        /// Slab clip against an AABB, "mesa/travertine/cave" flavour (mesa-canyon.js:1250, travertine.js:1066, crystal-cave.js:2123):
        /// a ray parallel to an axis and outside that slab misses; t0 starts at 0 (a ray starting inside enters at 0),
        /// t1 at <paramref name="tMax"/> (1e3 mesa/trav, 60 cave); miss when t0 &gt; t1.
        /// Used inside the heightfield marches (see CivPickHeightfield.March for their parity values).
        /// </summary>
        public static bool SlabClip(in CivRay ray, Vector3 lo, Vector3 hi, float tMax, out double t0, out double t1)
        {
            t0 = 0.0; t1 = tMax;
            for (int k = 0; k < 3; k++)
            {
                float o = ray.O[k], d = ray.D[k], l = lo[k], h = hi[k];
                if (Mathf.Abs(d) < 1e-9f) { if (o < l || o > h) return false; continue; }
                double a = ((double)l - o) / d, b = ((double)h - o) / d;
                if (a > b) { double tmp = a; a = b; b = tmp; }
                t0 = Math.Max(t0, a); t1 = Math.Min(t1, b);
            }
            return t0 <= t1;
        }

        /// <summary>
        /// Slab clip, "coral/alien" flavour (coral-reef.js:1949, alien-ocean.js:2283): <c>inv = 1/(|d| &lt; 1e-9 ? 1e-9 : d)</c>
        /// (a tiny negative d becomes +1e-9, as on the web), t0 = 0, t1 = 1e9, miss when t0 &gt;= t1.
        /// parity (lo=(-1.2,0.05,-1.2) hi=(1.2,0.8,1.2)): A [1.292881, 2.504957]; D [2.254329, 3.02285]; E [0, 0.3];
        /// F [1.80025, 4.200583]; J [0, 2.407668]; K,L see CivPickParity.
        /// </summary>
        public static bool SlabClipClamped(in CivRay ray, Vector3 lo, Vector3 hi, out double t0, out double t1)
        {
            t0 = 0.0; t1 = 1e9;
            for (int c = 0; c < 3; c++)
            {
                float d = ray.D[c];
                double inv = 1.0 / (Mathf.Abs(d) < 1e-9f ? 1e-9 : (double)d);
                double ta = ((double)lo[c] - ray.O[c]) * inv, tb = ((double)hi[c] - ray.O[c]) * inv;
                if (ta > tb) { double tmp = ta; ta = tb; tb = tmp; }
                t0 = Math.Max(t0, ta); t1 = Math.Min(t1, tb);
            }
            return t0 < t1;
        }

        /// <summary>
        /// Sim cell under (x, z), x/z relative to the footprint centre (coast.js:118 cellAt): -1 outside.
        /// </summary>
        public static int CellAt(float x, float z, int nx, int nz, float dx, float dz)
        {
            int i = Mathf.FloorToInt((x + nx * dx / 2f) / dx), j = Mathf.FloorToInt((z + nz * dz / 2f) / dz);
            if (i < 0 || j < 0 || i >= nx || j >= nz) return -1;
            return j * nx + i;
        }
    }

    /// <summary>Water targeting, one function per web family.</summary>
    public static class CivPickWater
    {
        /// <summary>
        /// coast / island / basalt / glacier / ruinsF press target (coast.js:721 hitWater, island.js:427, basalt-cliffs.js:579,
        /// glacier.js:943): plane y = base + level, then the sim cell must be wet.
        /// <paramref name="wet"/> = the sim's wet mask (nx*nz, nonzero = water; coast sim state), <paramref name="reject"/> =
        /// glacier's <c>iceDist(px, pz) &lt;= 0</c> (the fast ice is solid: return true to reject), null elsewhere.
        /// xz is relative to the footprint centre in engine space, exactly the web's [px, pz]; cell = sim cell index.
        /// parity (wl 0.35, synthetic wet mask (i*7+j*3)%6 != 0): A (0.211972, 0.315493) cell 374; B (-0.47619, 0.02381) cell 295;
        /// C (0.214286, -0.164286) 254; D (0.53, 0.265) 353; F (0,0) 276; G (-0.5, 0.3) 367; K (0.8625, 0.1875) 332;
        /// E, H, I (dry cell), J miss.
        /// </summary>
        public static bool HitWetGrid(in CivRay ray, float waterY, int nx, int nz, float dx, float dz, byte[] wet,
            out Vector2 xz, out int cell, Func<float, float, bool> reject = null, float eps = 1e-6f)
        {
            cell = -1;
            if (!CivPick.PlaneXZ(ray, waterY, out xz, eps)) return false;
            int c = CivPick.CellAt(xz.x, xz.y, nx, nz, dx, dz);
            if (c < 0 || wet == null || c >= wet.Length || wet[c] == 0) return false;
            if (reject != null && reject(xz.x, xz.y)) return false;
            cell = c;
            return true;
        }

        /// <summary>
        /// rainforest.js:2056 water test: the plane y = wl hit must be inside the pool (<c>rrSdf(pw, hw, hw, slabRadius) &lt; -0.01</c>,
        /// web hw = hd = 1.15) and the ground there below the water (<c>height(pw) &lt; level - 0.004</c>).
        /// A false result means the web takes the gust branch: use <see cref="CivPick.PlaneXZ"/> at base + ground + 0.3 and fall back to (0,0).
        /// parity (wl 0.35, level 0.30, height = H): A, B, C, D, F, G, J water; E, H, I gust.
        /// </summary>
        public static bool RainforestWater(in CivRay ray, float waterY, float hw, float slabRadius, float level,
            Func<float, float, float> height, out Vector2 xz)
        {
            if (!CivPick.PlaneXZ(ray, waterY, out xz)) return false;
            return CivPick.RoundedRectSdf(xz.x, xz.y, hw, hw, slabRadius) < -0.01f && height(xz.x, xz.y) < level - 0.004f;
        }

        /// <summary>
        /// cave-lake.js:1243 tap: the ray must reach the lake plane without passing through rock. March (step 0.01) until the
        /// plane distance; inside the footprint and between base and base + top, the sample must lie between
        /// floorAt and ceil (both relative to base) or the tap is blocked. The hit must be inside the slab (sdf &lt;= -0.005)
        /// and over a floor below the surface (<c>floorAt &lt; level - 0.002</c>).
        /// parity (L 0.25, top 1.0, floor = 0.05+0.03 sin 2x, ceil = 0.9+0.05 cos z): C (0.142857, 0.3, -0.042857);
        /// G (-0.442105, 0.3, 0.257895); K (0.85, 0.3, 0.05); others miss.
        /// </summary>
        public static bool CaveLake(in CivRay ray, float baseY, float level, float top, float hw, float hd, float slabRadius,
            Func<float, float, float> floorAt, Func<float, float, float> ceil, out Vector3 hit)
        {
            hit = default;
            float wl = baseY + level;
            Vector3 o = ray.O, d = ray.D;
            if (Mathf.Abs(d.y) < 1e-6f) return false;
            float tw = (wl - o.y) / d.y;
            if (tw <= 0f) return false;
            for (double s = 0.0; s < tw; s += 0.01)
            {
                float fs = (float)s;
                float px = o.x + d.x * fs, py = o.y + d.y * fs, pz = o.z + d.z * fs;
                if (CivPick.RoundedRectSdf(px, pz, hw, hd, slabRadius) > 0f || py < baseY || py > baseY + top) continue;
                float y = py - baseY;
                if (y < floorAt(px, pz) || y > ceil(px, pz)) return false;
            }
            Vector3 h = new Vector3(o.x + d.x * tw, o.y + d.y * tw, o.z + d.z * tw);
            if (CivPick.RoundedRectSdf(h.x, h.z, hw, hd, slabRadius) > -0.005f) return false;
            if (floorAt(h.x, h.z) >= level - 0.002f) return false;
            hit = h;
            return true;
        }
    }
}
