using System;
using System.Collections.Generic;
using UnityEngine;

namespace Civilight.Unity.Civilight.Shared.Boids
{
    /// <summary>
    /// Shared state of a school simulation. The four concrete steppers (<see cref="AquariumFishSim"/>,
    /// <see cref="ReefFishSim"/> for coral + alien, <see cref="FloodFishSim"/> for ruins) are line-by-line ports of the
    /// web scenes' boid code, because the scenes differ in structure (time base, neighbour rules, steering), not just
    /// in constants. All positions are engine space relative to the biome root; the host (the biome script) calls
    /// <see cref="Update"/> from Tick and then <see cref="FishRenderer.Draw"/>.
    /// </summary>
    public abstract class FishSim
    {
        public readonly List<FishAgent> Fish = new List<FishAgent>();

        protected float LastT = float.NaN;

        /// <summary>The shared <c>E.makeNoise(seed + 13).rand</c> stream (spawn, goals; coral and alien also bubbles).</summary>
        public readonly BoidNoise Rng;
        /// <summary>The <c>E.makeNoise(seed + 19)</c> noise the wander term reads.</summary>
        public readonly BoidNoise Wn;

        protected FishSim(int seed)
        {
            Rng = new BoidNoise(seed + 13);
            Wn = new BoidNoise(seed + 19);
        }

        /// <summary>One web rng() draw (use it for coral's bubbles / solo homes so the stream order matches).</summary>
        public float Rand() => Rng.Rand();

        /// <summary>Advance by <paramref name="dt"/> (clamped to 0.1 s like the web scenes). t = CivilightClock.Time.</summary>
        public abstract void Update(float t, float dt);

        // ───────────── shared math (engine.js V.*, scenes' rrSdf) ─────────────

        /// <summary>engine.js V.norm: divides by the length, or by 1 when it is 0.</summary>
        public static Vector3 Norm(Vector3 a)
        {
            float l = Mathf.Sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
            if (l == 0f) l = 1f;
            return new Vector3(a.x / l, a.y / l, a.z / l);
        }

        /// <summary>Math.hypot(x, y, z) || fallback.</summary>
        public static float Hypot3(Vector3 a, float fallback)
        {
            float l = Mathf.Sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
            return l == 0f ? fallback : l;
        }

        /// <summary>Rounded-rectangle signed distance (scenes' rrSdf).</summary>
        public static float RrSdf(float x, float z, float hw, float hd, float r)
        {
            float qx = Mathf.Abs(x) - (hw - r), qz = Mathf.Abs(z) - (hd - r);
            float mx = Mathf.Max(qx, 0f), mz = Mathf.Max(qz, 0f);
            return Mathf.Sqrt(mx * mx + mz * mz) + Mathf.Min(Mathf.Max(qx, qz), 0f) - r;
        }

        /// <summary>JS Math.sign (0 for 0).</summary>
        protected static float Sign(float x) => x > 0f ? 1f : (x < 0f ? -1f : 0f);

        /// <summary>Stable sort by species (the alien scene's fish.sort keeps spawn order inside a species).</summary>
        protected void SortBySpecies()
        {
            var tmp = new List<FishAgent>(Fish);
            Fish.Clear();
            for (int sp = 0; sp < 64; sp++)
                for (int i = 0; i < tmp.Count; i++)
                    if (tmp[i].Species == sp) Fish.Add(tmp[i]);
            for (int i = 0; i < tmp.Count; i++)
                if (tmp[i].Species >= 64 || tmp[i].Species < 0) Fish.Add(tmp[i]);
        }
    }
}
