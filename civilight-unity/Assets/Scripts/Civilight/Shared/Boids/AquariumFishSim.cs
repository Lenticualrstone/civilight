using System;
using System.Collections.Generic;
using UnityEngine;

namespace Civilight.Unity.Civilight.Shared.Boids
{
    /// <summary>Scene geometry the aquarium school swims in (aquarium.js createAquarium: shape, rocks, plants, dims).</summary>
    public sealed class AquariumFishParams
    {
        /// <summary>opts.seed ?? 11</summary>
        public int Seed = 11;
        /// <summary>opts.fish ?? 22, clamped 0..32.</summary>
        public int Count = 22;
        /// <summary>AQUARIUM_DIMS.base (block bottom world y).</summary>
        public float Base = 0.012f;
        /// <summary>wl = base + AQUARIUM_DIMS.level (water surface world y).</summary>
        public float WaterLevel = 2.312f;
        /// <summary>AQUARIUM_DIMS.slab.width / 2, depth / 2, radius.</summary>
        public float SlabHalfWidth = 1.15f;
        public float SlabHalfDepth = 1.15f;
        public float SlabRadius = 0.24f;
        /// <summary>shape.height(x, z): sand surface height above the block base (the sim adds base + 0.12).</summary>
        public Func<float, float, float> SandHeight;
        /// <summary>rocks[i].c (world engine xyz) and rocks[i].r (w).</summary>
        public IReadOnlyList<Vector4> Rocks;
        /// <summary>plants.stalks (kelp holdfasts: x, z).</summary>
        public IReadOnlyList<Vector2> Stalks;
        /// <summary>palette.fish as linear rgb (the neon stripe colour).</summary>
        public Vector3 StripeColor = new Vector3(0.0612f, 0.6445f, 0.8714f);
    }

    /// <summary>
    /// aquarium.js stepBoids (:819-884) + spawn (:804-818). One school of up to 32 tetra, every fish counts for
    /// alignment / cohesion, the goal drifts round the tank, glass walls / sand / surface / rocks / kelp holdfasts push
    /// back. Substeps of 1/60 s that all receive the same t (the web passes t, not an accumulated time).
    /// </summary>
    public sealed class AquariumFishSim : FishSim
    {
        public const int MaxFish = 32;
        private readonly AquariumFishParams _p;
        private readonly float _hwB, _hdB, _rB, _yHi;
        private readonly Vector2 _speed = new Vector2(0.12f, 0.3f);

        public AquariumFishSim(AquariumFishParams p) : base(p.Seed)
        {
            _p = p;
            _hwB = p.SlabHalfWidth - 0.3f;
            _hdB = p.SlabHalfDepth - 0.3f;
            _rB = p.SlabRadius;
            _yHi = p.WaterLevel - 0.14f;
            int n = Mathf.Clamp(Mathf.RoundToInt(p.Count), 0, MaxFish);
            for (int i = 0; i < n; i++)
            {
                float a = Rng.Rand() * Mathf.PI * 2f;
                float px = 0.25f + (Rng.Rand() - 0.5f) * 0.5f;
                float py = p.Base + 1.0f + (Rng.Rand() - 0.5f) * 0.3f;
                float pz = 0.3f + (Rng.Rand() - 0.5f) * 0.5f;
                var f = new FishAgent
                {
                    Kind = FishKind.School,
                    P = new Vector3(px, py, pz),
                    V = new Vector3(Mathf.Cos(a) * 0.15f, 0f, Mathf.Sin(a) * 0.15f),
                    H = new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)),
                    Speed = _speed,
                    CA = p.StripeColor,
                };
                f.Ph = Rng.Rand() * 6.28f;
                f.S = 0.19f + 0.04f * Rng.Rand();
                f.Tone = 0.88f + 0.24f * Rng.Rand();
                Fish.Add(f);
            }
        }

        /// <summary>aq.setFishColor: stripe colour (linear).</summary>
        public void SetStripeColor(Vector3 linear)
        {
            _p.StripeColor = linear;
            foreach (var f in Fish) f.CA = linear;
        }

        public override void Update(float t, float dt)
        {
            if (!float.IsNaN(LastT) && t == LastT) return;
            LastT = t;
            float rem = Mathf.Min(Mathf.Max(dt, 0f), 0.1f);
            while (rem > 1e-6f)
            {
                float h = Mathf.Min(rem, 1f / 60f);
                StepBoids(t, h);
                rem -= h;
            }
        }

        private float YLo(float x, float z) => _p.Base + (_p.SandHeight != null ? _p.SandHeight(x, z) : 0f) + 0.12f;

        private void StepBoids(float t, float dt)
        {
            const float R2 = 0.45f * 0.45f, SEP = 0.2f;
            float bs = _p.Base;
            // the school's goal drifts round the tank and slowly up and down through the middle of the cube
            var goal = new Vector3(Mathf.Cos(t * 0.11f) * 0.42f, bs + 1.05f + 0.42f * Mathf.Sin(t * 0.07f + 1.0f), Mathf.Sin(t * 0.11f) * 0.36f);
            int n = Fish.Count;
            for (int i = 0; i < n; i++)
            {
                var f = Fish[i];
                Vector3 p = f.P;
                Vector3 ali = Vector3.zero, coh = Vector3.zero, sep = Vector3.zero;
                int cnt = 0;
                for (int j = 0; j < n; j++)
                {
                    if (j == i) continue;
                    var g = Fish[j];
                    Vector3 q = g.P;
                    float dx = p.x - q.x, dy = p.y - q.y, dz = p.z - q.z, d2 = dx * dx + dy * dy + dz * dz;
                    if (d2 > R2) continue;
                    cnt++;
                    ali += g.V;
                    coh += q;
                    if (d2 < SEP * SEP)
                    {
                        float k = 1f / Mathf.Max(d2, 1e-4f) * 0.011f;
                        sep.x += dx * k; sep.y += dy * k; sep.z += dz * k;
                    }
                }
                Vector3 acc = Vector3.zero;
                if (cnt > 0)
                {
                    acc.x += (ali.x / cnt - f.V.x) * 1.1f + (coh.x / cnt - p.x) * 0.8f;
                    acc.y += (ali.y / cnt - f.V.y) * 1.1f + (coh.y / cnt - p.y) * 0.8f;
                    acc.z += (ali.z / cnt - f.V.z) * 1.1f + (coh.z / cnt - p.z) * 0.8f;
                }
                acc.x += sep.x * 2.2f + (goal.x - p.x) * 0.22f;
                acc.y += sep.y * 2.2f + (goal.y - p.y) * 0.22f;
                acc.z += sep.z * 2.2f + (goal.z - p.z) * 0.22f;
                // wander
                acc.x += 0.06f * Wn.Simplex3(i * 7.1, t * 0.35, 0);
                acc.z += 0.06f * Wn.Simplex3(i * 7.1, t * 0.35, 5);
                acc.y += 0.02f * Wn.Simplex3(i * 7.1, t * 0.3, 9);
                // glass walls
                float sd = RrSdf(p.x, p.z, _hwB, _hdB, _rB);
                if (sd > -0.15f)
                {
                    float k = (sd + 0.15f) / 0.15f * 1.6f;
                    float l = Mathf.Sqrt(p.x * p.x + p.z * p.z); if (l == 0f) l = 1f;
                    acc.x -= p.x / l * k; acc.z -= p.z / l * k;
                }
                // sand and surface
                float lo = YLo(p.x, p.z);
                if (p.y < lo + 0.06f) acc.y += (lo + 0.06f - p.y) * 18f;
                if (p.y > _yHi - 0.06f) acc.y -= (p.y - _yHi + 0.06f) * 18f;
                // rocks
                if (_p.Rocks != null)
                {
                    for (int r = 0; r < _p.Rocks.Count; r++)
                    {
                        Vector4 rk = _p.Rocks[r];
                        float dx = p.x - rk.x, dy = p.y - rk.y, dz = p.z - rk.z;
                        float d = Mathf.Sqrt(dx * dx + dy * dy + dz * dz); if (d == 0f) d = 1f;
                        float m = rk.w + 0.14f;
                        if (d < m)
                        {
                            float k = (m - d) * 14f / d;
                            acc.x += dx * k; acc.y += dy * k * 0.5f; acc.z += dz * k;
                        }
                    }
                }
                // kelp holdfasts
                if (_p.Stalks != null)
                {
                    for (int s = 0; s < _p.Stalks.Count; s++)
                    {
                        Vector2 st = _p.Stalks[s];
                        float dx = p.x - st.x, dz = p.z - st.y;
                        float d = Mathf.Sqrt(dx * dx + dz * dz); if (d == 0f) d = 1f;
                        if (d < 0.13f)
                        {
                            float k = (0.13f - d) * 10f / d;
                            acc.x += dx * k; acc.z += dz * k;
                        }
                    }
                }
                f.A = acc;
            }
            for (int i = 0; i < n; i++)
            {
                var f = Fish[i];
                Vector3 v = f.V, p = f.P;
                v += f.A * dt;
                float sp = Mathf.Sqrt(v.x * v.x + v.y * v.y + v.z * v.z); if (sp == 0f) sp = 1e-3f;
                float lim = Mathf.Max(_speed.x, Mathf.Min(_speed.y, sp));
                v *= lim / sp;
                sp = lim;
                float vyMax = 0.35f * sp;
                if (Mathf.Abs(v.y) > vyMax) v.y = Sign(v.y) * vyMax;
                p += v * dt;
                // hard limits: stay inside the glass, above the sand, below the surface
                float sd = RrSdf(p.x, p.z, _hwB + 0.1f, _hdB + 0.1f, _rB);
                if (sd > 0f)
                {
                    float l = Mathf.Sqrt(p.x * p.x + p.z * p.z); if (l == 0f) l = 1f;
                    p.x -= p.x / l * sd; p.z -= p.z / l * sd;
                }
                p.y = Mathf.Max(YLo(p.x, p.z), Mathf.Min(_yHi, p.y));
                // smooth heading (no jitter), tail beat follows speed
                float k2 = 1f - Mathf.Exp(-dt * 6f);
                Vector3 hv = Norm(v);
                f.H = Norm(new Vector3(f.H.x + (hv.x - f.H.x) * k2, f.H.y + (hv.y - f.H.y) * k2, f.H.z + (hv.z - f.H.z) * k2));
                f.Ph += dt * (7f + sp * 45f);
                f.V = v; f.P = p;
            }
        }
    }
}
