using System;
using System.Collections.Generic;
using UnityEngine;

namespace Civilight.Unity.Civilight.Shared.Boids
{
    public enum ReefVariant
    {
        /// <summary>coral-reef.js (stepFish :1708-1790, spawn :1662-1680, steerSoft :1685, fleeOf :1696).</summary>
        Coral,
        /// <summary>alien-ocean.js shallow / mid / deep (stepFish :1898-1960, spawn :1856-1869).</summary>
        Alien,
    }

    /// <summary>Scene geometry and constants for <see cref="ReefFishSim"/>.</summary>
    public sealed class ReefFishParams
    {
        public ReefVariant Variant = ReefVariant.Coral;
        /// <summary>opts.seed ?? 7 (coral) / 23 (alien).</summary>
        public int Seed = 7;
        /// <summary>D.base (block bottom world y).</summary>
        public float Base = 0.012f;
        /// <summary>wl = base + D.level.</summary>
        public float WaterLevel = 2.312f;
        public float SlabHalfWidth = 1.15f;
        public float SlabHalfDepth = 1.15f;
        public float SlabRadius = 0.24f;
        /// <summary>
        /// coral: <c>ground(x, z) = base + max(shape.height, rockTopAt)</c>. alien: <c>g &lt; -0.5 ? -1 : base + groundAt(x, z)</c>
        /// (a negative result = open void; the alien sim then uses base + 0.12 as the floor).
        /// </summary>
        public Func<float, float, float> Ground;
        /// <summary>Obstacle spheres (x, y, z world engine incl. base, w = radius).</summary>
        public IReadOnlyList<Vector4> Obstacles;
        /// <summary>alien only: kind === 'mid' replaces school goal 0 (B kind of the variant).</summary>
        public bool AlienMid;
    }

    /// <summary>
    /// CPU boids for the coral reef and the alien ocean (one sim, two variants; the steppers are the same code with the
    /// scene-specific constants / floor rules selected by <see cref="ReefFishParams.Variant"/>). Kinds: school (boids,
    /// per-group goals, alignment only inside the group, separation across groups), solo (random goals), clown
    /// (coral: hover in the anemone, no wall / floor steering) and drift (alien: slow, lazy heading).
    ///
    /// Press reactions: <see cref="Scatter"/> (coral: with a bubble burst, alien shallow: with a bubble burst) sets the
    /// same threat the web <c>onPointer</c> sets; fish within 0.6 / 0.65 of the tap ray flee for 3 s and run up to 3.2x
    /// faster. The sim keeps its own accumulated time (web simT) for the threat age, like the scenes.
    /// </summary>
    public sealed class ReefFishSim : FishSim
    {
        public const int MaxFish = 72;
        private readonly ReefFishParams _p;
        private readonly float _hwB, _hdB, _rB, _yHi, _yLo;
        private float _simT;
        private bool _threatOn;
        private Vector3 _threatO, _threatD;
        private float _threatT0;

        public ReefFishSim(ReefFishParams p) : base(p.Seed)
        {
            _p = p;
            bool coral = p.Variant == ReefVariant.Coral;
            float m = coral ? 0.28f : 0.26f;
            _hwB = p.SlabHalfWidth - m;
            _hdB = p.SlabHalfDepth - m;
            _rB = p.SlabRadius;
            _yHi = p.WaterLevel - (coral ? 0.16f : 0.14f);
            _yLo = p.Base + 0.12f;
        }

        /// <summary>Web simT: time accumulated by the 1/60 substeps.</summary>
        public float SimTime => _simT;

        /// <summary>True while a tap threat is active (coral's eagle ray speeds up 1.6x meanwhile).</summary>
        public bool HasThreat => _threatOn;

        /// <summary>alien: simT starts at opts.creaturePhase (default 0); set before the first Update.</summary>
        public void SetSimTime(float t) { _simT = t; }

        /// <summary>
        /// The press reaction: fish near the tap ray flee (coral onPointer :1960, alien :2301). Ray in ENGINE space
        /// (CivPointer.RayOrigin / RayDir), relative to the biome root. The caller emits the bubble burst itself.
        /// </summary>
        public void Scatter(Vector3 rayOriginEngine, Vector3 rayDirEngine)
        {
            _threatOn = true;
            _threatO = rayOriginEngine;
            _threatD = Norm(rayDirEngine);
            _threatT0 = _simT;
        }

        public void ClearThreat() { _threatOn = false; }

        // ───────────────────────────── spawn ─────────────────────────────

        /// <summary>
        /// coral spawn(n, cfg): n fish around <paramref name="home"/>() (call <see cref="FishSim.Rand"/> inside the delegate
        /// when the web home does, e.g. the solo fish), capped at <see cref="MaxFish"/>. Draw order of the web:
        /// a, home(), p (3), ph, size, tone, wander.
        /// </summary>
        public void SpawnCoral(int n, FishSpec cfg, Func<Vector3> home)
        {
            for (int i = 0; i < n && Fish.Count < MaxFish; i++)
            {
                float a = Rng.Rand() * Mathf.PI * 2f;
                Vector3 c = home();
                float px = c.x + (Rng.Rand() - 0.5f) * 0.3f;
                float py = c.y + (Rng.Rand() - 0.5f) * 0.2f;
                float pz = c.z + (Rng.Rand() - 0.5f) * 0.3f;
                var f = new FishAgent
                {
                    Kind = cfg.Kind, Group = cfg.Group, Species = cfg.Species, CA = cfg.CA, CB = cfg.CB, Hgt = cfg.Hgt,
                    Speed = cfg.Speed, Host = cfg.Host, Home = c,
                    P = new Vector3(px, py, pz),
                    V = new Vector3(Mathf.Cos(a) * 0.12f, 0f, Mathf.Sin(a) * 0.12f),
                    H = new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)),
                };
                f.Ph = Rng.Rand() * 6.28f;
                f.S = cfg.Size * (0.85f + 0.3f * Rng.Rand());
                f.Tone = 0.88f + 0.24f * Rng.Rand();
                f.Wander = Rng.Rand() * 100f;
                f.Goal = c; f.GoalT = 0f; f.HasGoal = true;
                Fish.Add(f);
            }
        }

        /// <summary>
        /// alien spawn of one B.fish entry: school sizes scale with <paramref name="fishScale"/> (opts.fish), others use
        /// cfg.N. cfg.Home is block-local (y relative to the base). Call every spec in order, then
        /// <see cref="FinishAlienSpawn"/> (the web sorts by species).
        /// </summary>
        public void SpawnAlien(FishSpec cfg, float fishScale)
        {
            int nn = cfg.Kind == FishKind.School ? Mathf.RoundToInt(cfg.N * fishScale) : cfg.N;
            for (int i = 0; i < nn && Fish.Count < MaxFish; i++)
            {
                float a = Rng.Rand() * Mathf.PI * 2f;
                Vector3 h = cfg.Home;
                Vector3 p;
                if (cfg.Kind == FishKind.School)
                {
                    float x = h.x + (Rng.Rand() - 0.5f) * 0.3f;
                    float y = _p.Base + h.y + (Rng.Rand() - 0.5f) * 0.2f;
                    float z = h.z + (Rng.Rand() - 0.5f) * 0.3f;
                    p = new Vector3(x, y, z);
                }
                else
                {
                    float x = (Rng.Rand() - 0.5f) * 1.3f;
                    float y = _p.Base + h.y + (Rng.Rand() - 0.5f) * 0.6f;
                    float z = (Rng.Rand() - 0.5f) * 1.3f;
                    p = new Vector3(x, y, z);
                }
                var f = new FishAgent
                {
                    Kind = cfg.Kind, Group = cfg.Group, Species = cfg.Species, CA = cfg.CA, CB = cfg.CB, Hgt = cfg.Hgt,
                    Speed = cfg.Speed, Home = cfg.Home, P = p,
                    V = new Vector3(Mathf.Cos(a) * 0.1f, 0f, Mathf.Sin(a) * 0.1f),
                    H = new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)),
                };
                f.Ph = Rng.Rand() * 6.28f;
                f.S = cfg.Size * (0.85f + 0.3f * Rng.Rand());
                f.Tone = 0.88f + 0.24f * Rng.Rand();
                f.Goal = p; f.GoalT = 0f; f.HasGoal = true;
                Fish.Add(f);
            }
        }

        /// <summary>alien: fish.sort((a, b) => a.species - b.species) (stable), draw ranges are per species.</summary>
        public void FinishAlienSpawn() { SortBySpecies(); }

        // ───────────────────────────── update ─────────────────────────────

        public override void Update(float t, float dt)
        {
            if (!float.IsNaN(LastT) && t == LastT) return;
            LastT = t;
            // coral: clamp 0.1 / substep 1/60; alien: clamp 0.25 / substep 1/30
            float rem = Mathf.Min(Mathf.Max(dt, 0f), Coral ? 0.1f : 0.25f);
            float sub = Coral ? 1f / 60f : 1f / 30f;
            while (rem > 1e-6f)
            {
                float h = Mathf.Min(rem, sub);
                _simT += h;
                if (Fish.Count > 0) StepFish(_simT, h);
                rem -= h;
            }
        }

        private bool Coral => _p.Variant == ReefVariant.Coral;

        private float Ground(float x, float z) => _p.Ground != null ? _p.Ground(x, z) : _p.Base;

        /// <summary>alien groundLo: g &lt; 0 ? yLo : max(yLo, g + 0.08).</summary>
        private float GroundLo(float x, float z)
        {
            float g = Ground(x, z);
            return g < 0f ? _yLo : Mathf.Max(_yLo, g + 0.08f);
        }

        private void SteerSoft(FishAgent f, ref Vector3 acc)
        {
            Vector3 p = f.P;
            float sd = RrSdf(p.x, p.z, _hwB, _hdB, _rB);
            if (sd > -0.15f)
            {
                float k = (sd + 0.15f) / 0.15f * 1.8f;
                float l = Mathf.Sqrt(p.x * p.x + p.z * p.z); if (l == 0f) l = 1f;
                acc.x -= p.x / l * k; acc.z -= p.z / l * k;
            }
            float lo = Coral ? Ground(p.x, p.z) + 0.09f : GroundLo(p.x, p.z);
            if (p.y < lo + 0.08f) acc.y += (lo + 0.08f - p.y) * 16f;
            if (p.y > _yHi - 0.06f) acc.y -= (p.y - _yHi + 0.06f) * 16f;
            float pad = Coral ? 0.08f : (f.Kind == FishKind.Drift ? 0.16f : 0.06f);
            if (_p.Obstacles != null)
            {
                for (int i = 0; i < _p.Obstacles.Count; i++)
                {
                    Vector4 o = _p.Obstacles[i];
                    float dx = p.x - o.x, dy = p.y - o.y, dz = p.z - o.z;
                    float d = Mathf.Sqrt(dx * dx + dy * dy + dz * dz); if (d == 0f) d = 1f;
                    float m = o.w + pad;
                    if (d < m)
                    {
                        float k = (m - d) * 12f / d;
                        acc.x += dx * k; acc.y += dy * k * 0.6f; acc.z += dz * k;
                    }
                }
            }
        }

        private float FleeOf(FishAgent f, float t)
        {
            if (!_threatOn) return 0f;
            float age = t - _threatT0;
            if (age > 3f) { _threatOn = false; return 0f; }
            Vector3 q = f.P - _threatO;
            float along = Mathf.Max(0f, q.x * _threatD.x + q.y * _threatD.y + q.z * _threatD.z);
            Vector3 c = _threatO + _threatD * along;
            float dx = f.P.x - c.x, dy = f.P.y - c.y, dz = f.P.z - c.z;
            float d = Mathf.Sqrt(dx * dx + dy * dy + dz * dz); if (d == 0f) d = 1e-3f;
            float R = Coral ? 0.6f : 0.65f;
            if (d > R) return 0f;
            float k = (1f - d / R) * Mathf.Exp(-age * 1.2f) * 9f;
            f.A.x += dx / d * k; f.A.y += dy / d * k * 0.5f; f.A.z += dz / d * k;
            return Mathf.Exp(-age * 1.2f) * (1f - d / R);
        }

        private void StepFish(float t, float dt)
        {
            bool coral = Coral;
            float bs = _p.Base;
            float R2 = 0.4f * 0.4f, SEP = coral ? 0.12f : 0.11f;
            Vector3 g0, g1;
            if (coral)
            {
                g0 = new Vector3(Mathf.Cos(t * 0.1f) * 0.45f, bs + 1.15f + 0.3f * Mathf.Sin(t * 0.07f + 1.0f), Mathf.Sin(t * 0.1f) * 0.38f);
                g1 = new Vector3(-0.3f + 0.25f * Mathf.Sin(t * 0.13f), bs + 0.95f + 0.18f * Mathf.Sin(t * 0.09f), -0.15f + 0.25f * Mathf.Cos(t * 0.11f));
            }
            else
            {
                g0 = new Vector3(Mathf.Cos(t * 0.1f) * 0.42f, bs + 1.25f + 0.3f * Mathf.Sin(t * 0.07f + 1.0f), Mathf.Sin(t * 0.1f) * 0.36f);
                g1 = new Vector3(-0.25f + 0.3f * Mathf.Sin(t * 0.13f), bs + 0.9f + 0.2f * Mathf.Sin(t * 0.09f), 0.1f + 0.3f * Mathf.Cos(t * 0.11f));
                if (_p.AlienMid) g0 = new Vector3(0.35f * Mathf.Cos(t * 0.08f), bs + 1.35f + 0.15f * Mathf.Sin(t * 0.1f), 0.35f * Mathf.Sin(t * 0.08f));
            }
            int n = Fish.Count;
            for (int i = 0; i < n; i++)
            {
                var f = Fish[i];
                Vector3 p = f.P;
                Vector3 acc = Vector3.zero;
                f.A = acc;
                if (f.Kind == FishKind.School)
                {
                    Vector3 ali = Vector3.zero, coh = Vector3.zero, sep = Vector3.zero;
                    int cnt = 0;
                    for (int j = 0; j < n; j++)
                    {
                        var g = Fish[j];
                        if (j == i || g.Kind != FishKind.School) continue;
                        Vector3 q = g.P;
                        float dx = p.x - q.x, dy = p.y - q.y, dz = p.z - q.z, d2 = dx * dx + dy * dy + dz * dz;
                        if (d2 > R2) continue;
                        if (d2 < SEP * SEP)
                        {
                            float k = 1f / Mathf.Max(d2, 1e-4f) * 0.008f;
                            sep.x += dx * k; sep.y += dy * k; sep.z += dz * k;
                        }
                        if (g.Group != f.Group) continue;
                        cnt++;
                        ali += g.V; coh += q;
                    }
                    if (cnt > 0)
                    {
                        acc.x += (ali.x / cnt - f.V.x) * 1.1f + (coh.x / cnt - p.x) * 0.8f;
                        acc.y += (ali.y / cnt - f.V.y) * 1.1f + (coh.y / cnt - p.y) * 0.8f;
                        acc.z += (ali.z / cnt - f.V.z) * 1.1f + (coh.z / cnt - p.z) * 0.8f;
                    }
                    Vector3 goal = f.Group == 1 ? g1 : g0;   // web: goals[group] (alien: || goals[0])
                    acc.x += sep.x * 2.2f + (goal.x - p.x) * 0.22f;
                    acc.y += sep.y * 2.2f + (goal.y - p.y) * 0.22f;
                    acc.z += sep.z * 2.2f + (goal.z - p.z) * 0.22f;
                    acc.x += 0.06f * Wn.Simplex3(i * 7.1, t * 0.35, 0);
                    acc.z += 0.06f * Wn.Simplex3(i * 7.1, t * 0.35, 5);
                    acc.y += 0.02f * Wn.Simplex3(i * 7.1, t * 0.3, 9);
                }
                else if (f.Kind == FishKind.Solo || (!coral && f.Kind == FishKind.Drift))
                {
                    if (t > f.GoalT || Mathf.Sqrt((f.Goal.x - p.x) * (f.Goal.x - p.x) + (f.Goal.z - p.z) * (f.Goal.z - p.z)) < 0.1f)
                    {
                        if (coral)
                        {
                            float gx = (Rng.Rand() * 2f - 1f) * 0.75f, gz = (Rng.Rand() * 2f - 1f) * 0.75f;
                            float gy = Mathf.Max(Ground(gx, gz) + 0.18f, bs + 0.55f) + Rng.Rand() * 0.45f;
                            f.Goal = new Vector3(gx, gy, gz);
                            f.GoalT = t + 6f + Rng.Rand() * 6f;
                        }
                        else
                        {
                            float gx = (Rng.Rand() * 2f - 1f) * 0.7f, gz = (Rng.Rand() * 2f - 1f) * 0.7f;
                            float lo = GroundLo(gx, gz) + 0.15f;
                            float gy = Mathf.Min(_yHi - 0.2f, Mathf.Max(lo, bs + f.Home.y + (Rng.Rand() - 0.5f) * 0.7f));
                            f.Goal = new Vector3(gx, gy, gz);
                            f.GoalT = t + 8f + Rng.Rand() * 8f;
                        }
                    }
                    float kk = coral ? 0.35f : (f.Kind == FishKind.Drift ? 0.12f : 0.35f);
                    acc.x += (f.Goal.x - p.x) * kk; acc.y += (f.Goal.y - p.y) * kk; acc.z += (f.Goal.z - p.z) * kk;
                    if (coral)
                    {
                        acc.x += 0.04f * Wn.Simplex3(i * 3.3, t * 0.25, 1);
                        acc.z += 0.04f * Wn.Simplex3(i * 3.3, t * 0.25, 4);
                    }
                    else
                    {
                        acc.x += 0.03f * Wn.Simplex3(i * 3.3, t * 0.2, 1);
                        acc.z += 0.03f * Wn.Simplex3(i * 3.3, t * 0.2, 4);
                    }
                }
                else if (f.Kind == FishKind.Clown)
                {
                    // clownfish: hover in their anemone
                    Vector4 h = f.Host;
                    float k = i * 1.7f;
                    Vector3 tgt = new Vector3(h.x + Mathf.Cos(t * 0.6f + k) * h.w * 0.7f, h.y + 0.03f + 0.02f * Mathf.Sin(t * 0.9f + k), h.z + Mathf.Sin(t * 0.5f + k) * h.w * 0.7f);
                    acc.x += (tgt.x - p.x) * 2.5f - f.V.x * 1.2f;
                    acc.y += (tgt.y - p.y) * 2.5f - f.V.y * 1.2f;
                    acc.z += (tgt.z - p.z) * 2.5f - f.V.z * 1.2f;
                }
                f.A = acc;
                if (!(coral && f.Kind == FishKind.Clown)) { Vector3 a2 = f.A; SteerSoft(f, ref a2); f.A = a2; }
                f.Fear = FleeOf(f, t);
            }
            for (int i = 0; i < n; i++)
            {
                var f = Fish[i];
                Vector3 v = f.V, p = f.P;
                v += f.A * dt;
                float sp = Mathf.Sqrt(v.x * v.x + v.y * v.y + v.z * v.z); if (sp == 0f) sp = 1e-3f;
                float hi = f.Speed.y * (1f + 2.2f * f.Fear);
                float lim = Mathf.Max(f.Speed.x, Mathf.Min(hi, sp));
                v *= lim / sp;
                sp = lim;
                float vyMax = 0.4f * sp;
                if (Mathf.Abs(v.y) > vyMax) v.y = Sign(v.y) * vyMax;
                p += v * dt;
                if (coral)
                {
                    if (f.Kind != FishKind.Clown)
                    {
                        float sd = RrSdf(p.x, p.z, _hwB + 0.12f, _hdB + 0.12f, _rB);
                        if (sd > 0f) { float l = Mathf.Sqrt(p.x * p.x + p.z * p.z); if (l == 0f) l = 1f; p.x -= p.x / l * sd; p.z -= p.z / l * sd; }
                        p.y = Mathf.Max(Ground(p.x, p.z) + 0.05f, Mathf.Min(_yHi, p.y));
                    }
                }
                else
                {
                    float sd = RrSdf(p.x, p.z, _hwB + 0.12f, _hdB + 0.12f, _rB);
                    if (sd > 0f) { float l = Mathf.Sqrt(p.x * p.x + p.z * p.z); if (l == 0f) l = 1f; p.x -= p.x / l * sd; p.z -= p.z / l * sd; }
                    p.y = Mathf.Max(GroundLo(p.x, p.z) - 0.03f, Mathf.Min(_yHi, p.y));
                }
                bool drift = !coral && f.Kind == FishKind.Drift;
                float k = 1f - Mathf.Exp(-dt * (drift ? 1.5f : 6f));
                Vector3 hv = Norm(new Vector3(v.x, v.y * (drift ? 0.3f : 1f), v.z));
                f.H = Norm(new Vector3(f.H.x + (hv.x - f.H.x) * k, f.H.y + (hv.y - f.H.y) * k, f.H.z + (hv.z - f.H.z) * k));
                f.Ph += dt * (drift ? 1.6f + sp * 8f : 7f + sp * 45f);
                f.V = v; f.P = p;
            }
        }
    }
}
