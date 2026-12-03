using System;
using System.Collections.Generic;
using UnityEngine;

namespace Civilight.Unity.Civilight.Shared.Pick
{
    public enum PickKind
    {
        None = 0,
        /// <summary>The ground block (heightfield march).</summary>
        Block = 1,
        /// <summary>crystal-forest crown sphere.</summary>
        Crown = 2,
        /// <summary>crystal-forest trunk segment.</summary>
        Trunk = 3,
        /// <summary>crystal-cave sphere (cluster / pocket crystal).</summary>
        Sphere = 4,
        /// <summary>crystal-cave beam segment.</summary>
        Segment = 5,
        /// <summary>crystal-cave pool surface (web onPool = true).</summary>
        Pool = 6,
        /// <summary>crystal-cave rock field.</summary>
        Rock = 7,
    }

    /// <summary>A pickable sphere or segment, engine space (the web's <c>{ type: 'sphere' | 'seg', c | a, b, r, key }</c>).</summary>
    public readonly struct PickShape
    {
        public readonly bool IsSegment;
        /// <summary>Sphere centre, or segment start.</summary>
        public readonly Vector3 A;
        /// <summary>Segment end (unused for spheres).</summary>
        public readonly Vector3 B;
        public readonly float R;
        /// <summary>The web's <c>key</c> / palette index the caller maps to a tint (cave: 1 = accent crystal).</summary>
        public readonly int Key;

        PickShape(bool seg, Vector3 a, Vector3 b, float r, int key) { IsSegment = seg; A = a; B = b; R = r; Key = key; }
        public static PickShape Sphere(Vector3 centre, float radius, int key = 0) => new PickShape(false, centre, default, radius, key);
        public static PickShape Segment(Vector3 a, Vector3 b, float radius, int key = 0) => new PickShape(true, a, b, radius, key);
    }

    public struct ShapeHit
    {
        public Vector3 P;
        public PickKind Kind;
        /// <summary>Index into the shape list (crowns / trunks / shapes / pools); -1 for block and rock.</summary>
        public int Index;
        /// <summary>PickShape.Key of the hit shape, -1 otherwise.</summary>
        public int Key;
        public bool OnPool => Kind == PickKind.Pool;
    }

    /// <summary>
    /// Whole-scene picks that combine primitives the way a web scene's <c>pick</c> does (ordering and tolerances included).
    /// Parity numbers are from tools/parity/pick-parity.mjs (synthetic world described there; rays A..L).
    /// </summary>
    public static class CivPickShapes
    {
        /// <summary>
        /// crystal-forest.js:1400 pick (tap = chime): crown spheres (radius^2 * 0.7), trunk segments (max(r*1.6, 0.03)), then
        /// the ground block marched from the top of the bounding box (step 0.004, 3000 steps, <c>y &lt;= base + max(height, level)</c>).
        /// Strict <c>&lt; best</c> ordering: crowns, trunks, block.
        /// <paramref name="ground"/> = D.ground (box top = base + ground + 0.15), <paramref name="height"/> = shape.height(x, z).
        /// parity (crowns (0.3,0.9,0.2) r0.3 key0, (-0.5,0.8,-0.4) r0.25 key1; trunks (0.3,0.1,0.2)-(0.3,0.7,0.2) r0.03 and
        /// (-0.5,0.1,-0.4)-(-0.45,0.6,-0.35) r0.02; base 0.05, ground 0.2, level 0.18, height H, hw=hd 1.2, rr 0.15):
        ///   A block (0.204686, 0.246544, 0.184352);  B block (-0.430069, 0.228931, -0.172208);  C block (0.041071, 0.22875, 0.130179);
        ///   D crown0 (0.371991, 1.140044, 0.185996);  G block (-0.358988, 0.228217, 0.197446);  H crown0 (0.268502, 0.978745, 0.436235);
        ///   J trunk0 (0.3, 0.38, 0.2);  K block (0.841631, 0.266523, -0.042062);  L crown1 (-0.602062, 0.88165, -0.236701);  E F I miss.
        /// </summary>
        public static bool CrystalForest(in CivRay ray, IReadOnlyList<PickShape> crowns, IReadOnlyList<PickShape> trunks,
            float baseY, float ground, float level, float hw, float hd, float slabRadius,
            Func<float, float, float> height, out ShapeHit hit)
        {
            hit = default;
            Vector3 o = ray.O, d = ray.D;
            double best = double.PositiveInfinity;
            bool got = false;
            if (crowns != null)
                for (int i = 0; i < crowns.Count; i++)
                {
                    PickShape k = crowns[i];
                    if (CivPick.SphereSq(ray, k.A, k.R * k.R * 0.7f, out float s) && s < best)
                    {
                        best = s; got = true;
                        hit = new ShapeHit { P = ray.At(s), Kind = PickKind.Crown, Index = i, Key = k.Key };
                    }
                }
            if (trunks != null)
                for (int i = 0; i < trunks.Count; i++)
                {
                    PickShape k = trunks[i];
                    if (CivPick.CapsuleSampled(ray, k.A, k.B, Mathf.Max(k.R * 1.6f, 0.03f), out float sp) && sp < best)
                    {
                        best = sp; got = true;
                        hit = new ShapeHit { P = ray.At(sp), Kind = PickKind.Trunk, Index = i, Key = k.Key };
                    }
                }
            // block: march from the top of the bounding box
            float top = baseY + ground + 0.15f;
            double s0 = 0.0;
            if (o.y > top) { if (d.y >= 0f) s0 = double.PositiveInfinity; else s0 = (top - o.y) / d.y; }
            int n = 0;
            for (double s = s0; s < Math.Min(best, s0 + 12.0) && n < 3000; s += 0.004, n++)
            {
                float fs = (float)s;
                var p = new Vector3(o.x + d.x * fs, o.y + d.y * fs, o.z + d.z * fs);
                if (p.y < baseY - 0.01f) break;
                if (CivPick.RoundedRectSdf(p.x, p.z, hw, hd, slabRadius) > 0f) continue;
                if (p.y <= baseY + Mathf.Max(height(p.x, p.z), level))
                {
                    if (s < best)
                    {
                        best = s; got = true;
                        hit = new ShapeHit { P = p, Kind = PickKind.Block, Index = -1, Key = -1 };
                    }
                    break;
                }
            }
            return got;
        }

        /// <summary>
        /// crystal-cave.js:2118 pick (tap = chime; a ripple when onPool): the rock field first (marched at 0.008 from where the ray
        /// enters the cube (-hw, base, -hw)..(hw, base + rockTop, hw), t1 capped at 60; web rockTop = 2.3), then every shape in list
        /// order with the +0.05 slack (<c>s &lt; best + 0.05</c>), then each pool plane with +0.02 slack, skipping
        /// <c>poolDn &gt; 0.98</c> or <c>floorAt &gt; level</c>. Order matters (a later shape within the slack wins).
        /// <paramref name="rockField"/> = rock.G.at(x, y - base, z) (negative inside rock); poolLevels[i] = pl.level (relative to base);
        /// poolDn(i, x, z) = shape.poolDn(pl_i, x, z); floorAt = shape.floor(x, z). Shape radii as stored (beam r already *1.4).
        /// parity (hw 1.2, rock = hypot(x-0.2, y-0.6, z+0.1) - 0.5, shapes [seg (0.3,0.1,0.2)-(0.3,0.7,0.2) r0.04 key0,
        /// sphere (-0.5,0.8,-0.4) r0.25 key1, sphere (0.9,0.5,0.6) r0.2 key0], pool level 0.25, poolDn = hypot(x,z)/0.8, floor = 0.1+0.05x):
        ///   A pool (0.208451, 0.3, 0.252113);  B pool (-0.457143, 0.3, -0.057143);  C rock (0.422162, 0.495513, -0.517675);
        ///   D rock (0.401691, 0.991547, 0.200845);  F rock (0, 0.354136, 0.248132);  G pool (-0.442105, 0.3, 0.257895);
        ///   H rock (0.287138, 0.932155, 0.296464);  J rock (-0.115465, 0.413237, 0.2);
        ///   K sphere#2 key0 (0.917025, 0.568101, 0.787276);  L sphere#1 key1 (-0.621988, 0.89759, -0.20482);  E I miss.
        /// </summary>
        public static bool CrystalCave(in CivRay ray, IReadOnlyList<PickShape> shapes, float baseY, float cubeHalf, float rockTop,
            Func<float, float, float, float> rockField,
            IReadOnlyList<float> poolLevels, Func<int, float, float, float> poolDn, Func<float, float, float> floorAt,
            out ShapeHit hit)
        {
            hit = default;
            Vector3 o = ray.O, d = ray.D;
            double rockS = double.PositiveInfinity;
            var lo = new Vector3(-cubeHalf, baseY, -cubeHalf);
            var hi = new Vector3(cubeHalf, baseY + rockTop, cubeHalf);
            if (rockField != null && CivPick.SlabClip(ray, lo, hi, 60f, out double t0, out double t1))
            {
                for (double s = t0; s < t1; s += 0.008)
                {
                    float fs = (float)s;
                    float px = o.x + d.x * fs, py = o.y + d.y * fs, pz = o.z + d.z * fs;
                    if (rockField(px, py - baseY, pz) < 0f) { rockS = s; break; }
                }
            }
            double best = rockS;
            bool got = false;
            if (rockS < double.PositiveInfinity)
            {
                got = true;
                hit = new ShapeHit { P = ray.At((float)rockS), Kind = PickKind.Rock, Index = -1, Key = -1 };
            }
            if (shapes != null)
                for (int i = 0; i < shapes.Count; i++)
                {
                    PickShape k = shapes[i];
                    if (!k.IsSegment)
                    {
                        if (CivPick.Sphere(ray, k.A, k.R, out float s) && s < best + 0.05)
                        {
                            best = s; got = true;
                            hit = new ShapeHit { P = ray.At(s), Kind = PickKind.Sphere, Index = i, Key = k.Key };
                        }
                    }
                    else if (CivPick.CapsuleSampled(ray, k.A, k.B, k.R, out float sp) && sp < best + 0.05)
                    {
                        best = sp; got = true;
                        hit = new ShapeHit { P = ray.At(sp), Kind = PickKind.Segment, Index = i, Key = k.Key };
                    }
                }
            if (poolLevels != null)
                for (int i = 0; i < poolLevels.Count; i++)
                {
                    if (Mathf.Abs(d.y) < 1e-6f) continue;
                    float level = poolLevels[i];
                    float s = (baseY + level - o.y) / d.y;
                    if (s <= 0f || s > best + 0.02) continue;
                    float px = o.x + d.x * s, pz = o.z + d.z * s;
                    if (poolDn(i, px, pz) > 0.98f || floorAt(px, pz) > level) continue;
                    best = s; got = true;
                    hit = new ShapeHit { P = new Vector3(px, baseY + level, pz), Kind = PickKind.Pool, Index = i, Key = -1 };
                }
            return got;
        }

        /// <summary>
        /// coral-reef.js:1945 tap target (fish flee + bubble burst at the returned point): clip to the cube
        /// (-w/2, base, -d/2)..(w/2, waterTop, d/2) with <see cref="CivPick.SlabClipClamped"/>, march at 0.01 for the first sample
        /// inside the footprint (sdf &lt; 0) and below <paramref name="ground"/>, return the point 0.01 before it (not before t0);
        /// with no reef hit take the middle of the water path (t0 + t1) / 2. False = the ray misses the cube (web returns false).
        /// The caller adds +0.01 to y for the bubble origin (<c>burst(at[0], at[1] + 0.01, at[2])</c>).
        /// parity (base 0.05, water top 0.8, slab 2.4 x 2.4 r0.15, ground = 0.1 + 0.1 sin(2x) cos(z)):
        ///   A (0.197472, 0.144101, 0.054494); B (-0.504762, 0.425, 0.145238); C (-0.184668, 0.070733, 0.513935);
        ///   D (0.561012, 0.194942, 0.280506); E (0.2, 0.65, 0.9); F (0, 0.35, 0); G (-0.172382, 0.067057, 0.061733);
        ///   H (0.413333, 0.616667, -0.65); I (-1.141079, 0.555172, -0.891304); J (0, 0.404, 0.2).
        /// </summary>
        public static bool ReefBurstPoint(in CivRay ray, float baseY, float waterTop, float slabWidth, float slabDepth, float slabRadius,
            Func<float, float, float> ground, out Vector3 at)
        {
            at = default;
            Vector3 o = ray.O, d = ray.D;
            var lo = new Vector3(-slabWidth / 2f, baseY, -slabDepth / 2f);
            var hi = new Vector3(slabWidth / 2f, waterTop, slabDepth / 2f);
            if (!CivPick.SlabClipClamped(ray, lo, hi, out double t0, out double t1)) return false;
            for (double s = t0; s <= t1; s += 0.01)
            {
                float fs = (float)s;
                float px = o.x + d.x * fs, py = o.y + d.y * fs, pz = o.z + d.z * fs;
                if (CivPick.RoundedRectSdf(px, pz, slabWidth / 2f, slabDepth / 2f, slabRadius) < 0f && py < ground(px, pz))
                {
                    at = ray.At((float)Math.Max(t0, s - 0.01));
                    return true;
                }
            }
            at = ray.At((float)((t0 + t1) / 2.0));
            return true;
        }

        /// <summary>
        /// alien-ocean.js:2280 tap target (shallow: fish scatter + bubbles at the point; mid/deep: bioluminescence pulse):
        /// same slab clip, then march at 0.01 to the first thing the ray meets: inside the footprint (sdf &lt;= 0 passes) the ground
        /// (<c>g &gt; 0 &amp;&amp; y &lt; g</c>, hit at s - 0.015) or, unless <paramref name="shallow"/>, an obstacle sphere
        /// (<c>dist &lt; r * 0.8</c>, hit at s - 0.02; obstacles are (x, y, z, r)). Fallback is t0 + (t1 - t0) * 0.45.
        /// parity (base 0.05, water top 0.8, slab 2.4 x 2.4 r0.15, ground = x &gt; 0 ? 0.25 : 0, obstacle (-0.3, 0.4, 0.2, 0.2)):
        ///   shallow: A (0.205533, 0.258574, 0.1996); B (-0.519048, 0.4625, 0.205952); C (0.075743, 0.25302, 0.071236);
        ///            D (0.548325, 0.258375, 0.274162); E (0.2, 0.635, 0.9); F (0, 0.352, 0.12); G (-0.630263, 0.4625, 0.394737);
        ///            H (0.406, 0.635, -0.595); I (-1.140015, 0.579655, -0.860435); J (-0.12, 0.4136, 0.2);
        ///   mid:     as shallow except J (-0.472325, 0.441786, 0.2) (obstacle hit).
        /// </summary>
        public static bool AlienBurstPoint(in CivRay ray, float baseY, float waterTop, float slabWidth, float slabDepth, float slabRadius,
            Func<float, float, float> ground, IReadOnlyList<Vector4> obstacles, bool shallow, out Vector3 at)
        {
            at = default;
            Vector3 o = ray.O, d = ray.D;
            var lo = new Vector3(-slabWidth / 2f, baseY, -slabDepth / 2f);
            var hi = new Vector3(slabWidth / 2f, waterTop, slabDepth / 2f);
            if (!CivPick.SlabClipClamped(ray, lo, hi, out double t0, out double t1)) return false;
            bool found = false;
            Vector3 hitP = default;
            for (double s = t0; s <= t1 && !found; s += 0.01)
            {
                float fs = (float)s;
                float px = o.x + d.x * fs, py = o.y + d.y * fs, pz = o.z + d.z * fs;
                if (CivPick.RoundedRectSdf(px, pz, slabWidth / 2f, slabDepth / 2f, slabRadius) > 0f) continue;
                float g = ground(px, pz);
                if (g > 0f && py < g)
                {
                    hitP = ray.At((float)Math.Max(t0, s - 0.015)); found = true;
                }
                else if (!shallow && obstacles != null)
                {
                    for (int i = 0; i < obstacles.Count; i++)
                    {
                        Vector4 ob = obstacles[i];
                        float dx = px - ob.x, dy = py - ob.y, dz = pz - ob.z;
                        if (Mathf.Sqrt(dx * dx + dy * dy + dz * dz) < ob.w * 0.8f)
                        {
                            hitP = ray.At((float)Math.Max(t0, s - 0.02)); found = true;
                            break;
                        }
                    }
                }
            }
            at = found ? hitP : ray.At((float)(t0 + (t1 - t0) * 0.45));
            return true;
        }
    }
}
