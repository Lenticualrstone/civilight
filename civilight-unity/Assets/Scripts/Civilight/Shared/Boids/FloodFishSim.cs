using System;
using System.Collections.Generic;
using UnityEngine;

namespace Civilight.Unity.Civilight.Shared.Boids
{
    /// <summary>One solid of the ruins city (ruins.js city.solids: x, z, hx, hz, yaw, bot, top), block-local.</summary>
    public struct FishSolid
    {
        public float X, Z, Hx, Hz, Yaw, Bot, Top;
        public FishSolid(float x, float z, float hx, float hz, float yaw, float bot, float top)
        { X = x; Z = z; Hx = hx; Hz = hz; Yaw = yaw; Bot = bot; Top = top; }
    }

    /// <summary>
    /// The voxel grid the flooded-street fish steer around (ruins.js :1997-2012): walls, slabs, columns and cars
    /// rasterised at 0.022 x 0.016, plus the footprint, surface and ground tests. Block-local space (y above the block
    /// bottom, the same space as <see cref="FloodFishSim"/>).
    /// </summary>
    public sealed class FishVoxelGrid
    {
        private const float VX = 0.022f, VY = 0.016f;
        private readonly int _nv, _nyv;
        private readonly float _y0v, _level;
        private readonly byte[] _vox;
        private readonly Func<float, float, float> _groundHeight;

        /// <param name="solids">city.solids.</param>
        /// <param name="level">flood level above the block bottom (RUINS_DIMS.level 0.76, or the opts override).</param>
        /// <param name="ground">RUINS_DIMS.ground (0.42).</param>
        /// <param name="groundHeight">ground.height(x, z): terrain height at a point (block-local).</param>
        public FishVoxelGrid(IReadOnlyList<FishSolid> solids, float level, float ground, Func<float, float, float> groundHeight)
        {
            _level = level;
            _groundHeight = groundHeight;
            _nv = Mathf.CeilToInt(2.3f / VX);
            _y0v = ground - 0.03f;
            _nyv = Mathf.CeilToInt((level - _y0v) / VY) + 1;
            _vox = new byte[_nv * _nv * _nyv];
            if (solids == null) return;
            for (int s = 0; s < solids.Count; s++)
            {
                FishSolid so = solids[s];
                if (so.Bot > level) continue;
                float c = Mathf.Cos(so.Yaw), sn = Mathf.Sin(so.Yaw);
                float ex = Mathf.Abs(c) * so.Hx + Mathf.Abs(sn) * so.Hz + 0.006f;
                float ez = Mathf.Abs(sn) * so.Hx + Mathf.Abs(c) * so.Hz + 0.006f;
                int i0 = Mathf.Max(0, Mathf.FloorToInt((so.X - ex + 1.15f) / VX)), i1 = Mathf.Min(_nv - 1, Mathf.FloorToInt((so.X + ex + 1.15f) / VX));
                int k0 = Mathf.Max(0, Mathf.FloorToInt((so.Z - ez + 1.15f) / VX)), k1 = Mathf.Min(_nv - 1, Mathf.FloorToInt((so.Z + ez + 1.15f) / VX));
                int j0 = Mathf.Max(0, Mathf.FloorToInt((so.Bot - 0.004f - _y0v) / VY)), j1 = Mathf.Min(_nyv - 1, Mathf.FloorToInt((so.Top + 0.004f - _y0v) / VY));
                for (int k = k0; k <= k1; k++)
                    for (int i = i0; i <= i1; i++)
                        for (int j = j0; j <= j1; j++) _vox[(k * _nv + i) * _nyv + j] = 1;
            }
        }

        /// <summary>blockedAt(x, y, z).</summary>
        public bool BlockedAt(float x, float y, float z)
        {
            if (FishSim.RrSdf(x, z, 1.15f, 1.15f, 0.24f) > -0.05f || y > _level - 0.02f || y < (_groundHeight != null ? _groundHeight(x, z) : 0f) + 0.015f) return true;
            int i = Mathf.FloorToInt((x + 1.15f) / VX), k = Mathf.FloorToInt((z + 1.15f) / VX), j = Mathf.FloorToInt((y - _y0v) / VY);
            if (i < 0 || k < 0 || i >= _nv || k >= _nv || j < 0 || j >= _nyv) return true;
            return _vox[(k * _nv + i) * _nyv + j] == 1;
        }
    }

    /// <summary>Scene constants for <see cref="FloodFishSim"/> (ruins.js flooded).</summary>
    public sealed class FloodFishParams
    {
        /// <summary>opts.seed ?? 5. Spawn rng = BoidMulberry(seed + 77), wander noise = BoidNoise(seed + 5).</summary>
        public int Seed = 5;
        /// <summary>opts.fish ?? 1 (> 0 spawns the 54 fish; 0 none).</summary>
        public float FishAmount = 1f;
        /// <summary>RUINS_DIMS.ground.</summary>
        public float Ground = 0.42f;
        /// <summary>Flood level above the block bottom.</summary>
        public float Level = 0.76f;
        /// <summary>lvlOf(PARK, 1): street level of the park slab (goal 1 height base).</summary>
        public float ParkLevel1;
        /// <summary>block-local blockedAt (usually <see cref="FishVoxelGrid.BlockedAt"/>).</summary>
        public Func<float, float, float, bool> BlockedAt;
        /// <summary>Linear colours of the three species: '#A9C2CE' (sp 1), '#E0B848' (sp 0), '#8C9474' (sp 2); null = defaults.</summary>
        public Vector3? SchoolColorA, SchoolColorB, SoloColor;
    }

    /// <summary>
    /// ruins.js flooded fish (spawn :1995-2026, stepFish :2029-2098): 28 + 20 school fish and 6 solo fish through the
    /// drowned street, steering around the voxelised city (look-ahead, whiskers, bounce on blocked cells), heading =
    /// velocity (no smoothing), a decaying flee vector from <see cref="Dart"/>. Single step with the engine dt (no
    /// substeps). Sim space is block-local: <see cref="FishRenderer.Draw"/> must be given yOffset = base.
    /// </summary>
    public sealed class FloodFishSim : FishSim
    {
        public const int MaxFish = 64;
        private readonly FloodFishParams _p;
        private readonly BoidMulberry _r;
        private readonly BoidNoise _fishNoise;
        private readonly Func<float, float, float, bool> _blocked;

        public FloodFishSim(FloodFishParams p) : base(p.Seed)
        {
            _p = p;
            _r = new BoidMulberry(p.Seed + 77);
            _fishNoise = new BoidNoise(p.Seed + 5);
            _blocked = p.BlockedAt ?? ((x, y, z) => false);
            if (p.FishAmount > 0f) Spawn();
        }

        private bool Free(Vector3 c, float r, out Vector3 p)
        {
            for (int t = 0; t < 200; t++)
            {
                p = new Vector3(c.x + _r.Signed() * r, c.y + _r.Signed() * r * 0.4f, c.z + _r.Signed() * r);
                if (!_blocked(p.x, p.y, p.z)) return true;
            }
            p = default;
            return false;
        }

        private void Add1(FishKind kind, int group, float s, Vector2 speed, Vector3 ca, int sp, float spread, Vector3 c)
        {
            if (!Free(c, spread, out Vector3 p)) return;
            float a = _r.Next() * 6.28f;
            var f = new FishAgent
            {
                Kind = kind, Group = group, S = s, Speed = speed, CA = ca, Species = sp, P = p,
                V = new Vector3(Mathf.Cos(a) * speed.x, 0f, Mathf.Sin(a) * speed.x),
            };
            f.Ph = _r.Next() * 6f;
            f.Tone = _r.Range(0.85f, 1.15f);
            f.H = Norm(f.V);
            Fish.Add(f);
        }

        private void Spawn()
        {
            float G = _p.Ground;
            Vector3 cA = _p.SchoolColorA ?? global::Civilight.Unity.Civilight.Core.CivColor.Linear("#A9C2CE");
            Vector3 cB = _p.SchoolColorB ?? global::Civilight.Unity.Civilight.Core.CivColor.Linear("#E0B848");
            Vector3 cS = _p.SoloColor ?? global::Civilight.Unity.Civilight.Core.CivColor.Linear("#8C9474");
            for (int i = 0; i < 28; i++) { float s = _r.Range(0.045f, 0.055f); Add1(FishKind.School, 0, s, new Vector2(0.08f, 0.16f), cA, 1, 0.15f, new Vector3(-0.3f, G + 0.12f, 0.45f)); }
            for (int i = 0; i < 20; i++) { float s = _r.Range(0.038f, 0.046f); Add1(FishKind.School, 1, s, new Vector2(0.07f, 0.14f), cB, 0, 0.12f, new Vector3(0.6f, G + 0.2f, 0.05f)); }
            for (int i = 0; i < 6; i++) { float s = _r.Range(0.09f, 0.12f); Add1(FishKind.Solo, 0, s, new Vector2(0.035f, 0.07f), cS, 2, 0.5f, new Vector3(0f, G + 0.15f, 0.2f)); }
        }

        /// <summary>
        /// The press reaction (ruins onPointer :2365): fish within 0.3 (xz) of the tap point on the water surface dart
        /// away: flee = (dx/d * 1.2, -0.2, dz/d * 1.2). Block-local x, z.
        /// </summary>
        public void Dart(float x, float z)
        {
            foreach (var f in Fish)
            {
                float dx = f.P.x - x, dz = f.P.z - z, d = Mathf.Sqrt(dx * dx + dz * dz);
                if (d < 0.3f)
                {
                    float dd = d == 0f ? 1f : d;
                    f.Flee = new Vector3(dx / dd * 1.2f, -0.2f, dz / dd * 1.2f);
                    f.HasFlee = true;
                }
            }
        }

        public override void Update(float t, float dt)
        {
            // the web calls stepFish(t, dt) once per scene.update (no guard, no substeps)
            StepFish(t, dt);
        }

        private void StepFish(float t, float dt)
        {
            if (Fish.Count == 0) return;
            float G = _p.Ground, level = _p.Level;
            Vector3 g0 = new Vector3(0.8f * Mathf.Sin(t * 0.06f), G + 0.14f + 0.06f * Mathf.Sin(t * 0.13f), 0.5f + 0.2f * Mathf.Sin(t * 0.11f));
            Vector3 g1 = new Vector3(0.66f + 0.2f * Mathf.Cos(t * 0.08f), _p.ParkLevel1 + 0.05f, -0.64f + 0.22f * Mathf.Sin(t * 0.08f));
            Vector3[] dirs = { new Vector3(1, 0, 0), new Vector3(-1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, -1, 0), new Vector3(0, 0, 1), new Vector3(0, 0, -1) };
            int n = Fish.Count;
            for (int i = 0; i < n; i++)
            {
                var f = Fish[i];
                Vector3 p = f.P;
                Vector3 acc = Vector3.zero;
                if (f.Kind == FishKind.School)
                {
                    Vector3 ali = Vector3.zero, coh = Vector3.zero, sep = Vector3.zero;
                    int cnt = 0;
                    for (int j = 0; j < n; j++)
                    {
                        var g = Fish[j];
                        if (j == i) continue;
                        float dx = p.x - g.P.x, dy = p.y - g.P.y, dz = p.z - g.P.z, d2 = dx * dx + dy * dy + dz * dz;
                        if (d2 > 0.04f) continue;
                        if (d2 < 0.0016f)
                        {
                            float k = 0.004f / Mathf.Max(d2, 1e-4f);
                            sep.x += dx * k; sep.y += dy * k; sep.z += dz * k;
                        }
                        if (g.Group != f.Group || g.Kind != FishKind.School) continue;
                        cnt++;
                        ali += g.V; coh += g.P;
                    }
                    if (cnt > 0)
                    {
                        acc.x += (ali.x / cnt - f.V.x) * 1.0f + (coh.x / cnt - p.x) * 0.9f;
                        acc.y += (ali.y / cnt - f.V.y) * 1.0f + (coh.y / cnt - p.y) * 0.9f;
                        acc.z += (ali.z / cnt - f.V.z) * 1.0f + (coh.z / cnt - p.z) * 0.9f;
                    }
                    Vector3 goal = f.Group == 1 ? g1 : g0;
                    acc.x += sep.x * 2.0f + (goal.x - p.x) * 0.2f;
                    acc.y += sep.y * 2.0f + (goal.y - p.y) * 0.2f;
                    acc.z += sep.z * 2.0f + (goal.z - p.z) * 0.2f;
                    acc.x += 0.05f * _fishNoise.Simplex3(i * 7.1, t * 0.35, 0);
                    acc.z += 0.05f * _fishNoise.Simplex3(i * 7.1, t * 0.35, 5);
                }
                else
                {
                    if (!f.HasGoal || t > f.GoalT || Mathf.Sqrt((f.Goal.x - p.x) * (f.Goal.x - p.x) + (f.Goal.z - p.z) * (f.Goal.z - p.z)) < 0.08f)
                    {
                        for (int k = 0; k < 40; k++)
                        {
                            Vector3 q = new Vector3(_r.Range(-0.95f, 0.95f), _r.Range(G + 0.04f, level - 0.06f), _r.Range(-0.9f, 0.95f));
                            if (!_blocked(q.x, q.y, q.z)) { f.Goal = q; f.HasGoal = true; break; }
                        }
                        f.GoalT = t + 8f + _r.Next() * 8f;
                    }
                    if (f.HasGoal)
                    {
                        acc.x += (f.Goal.x - p.x) * 0.3f; acc.y += (f.Goal.y - p.y) * 0.3f; acc.z += (f.Goal.z - p.z) * 0.3f;
                    }
                }
                // obstacle avoidance: look ahead along the heading, push away from blocked neighbours
                float sp0 = Mathf.Sqrt(f.V.x * f.V.x + f.V.y * f.V.y + f.V.z * f.V.z); if (sp0 == 0f) sp0 = 1e-3f;
                float look = 0.045f + f.S * 0.6f;
                Vector3 vn = new Vector3(f.V.x / sp0, f.V.y / sp0, f.V.z / sp0);
                if (_blocked(p.x + vn.x * look, p.y + vn.y * look, p.z + vn.z * look))
                {
                    bool have = false; Vector3 best = Vector3.zero; float bd = -1f;
                    for (int k = 0; k < 8; k++)
                    {
                        float a = k / 8f * Mathf.PI * 2f;
                        Vector3 dv = Norm(new Vector3(vn.x + Mathf.Cos(a) * 0.9f, vn.y + Mathf.Sin(a) * 0.5f, vn.z + Mathf.Sin(a) * 0.9f * ((k % 2) != 0 ? 1f : -1f)));
                        if (!_blocked(p.x + dv.x * look, p.y + dv.y * look, p.z + dv.z * look))
                        {
                            float sc = dv.x * vn.x + dv.y * vn.y + dv.z * vn.z;
                            if (sc > bd) { bd = sc; best = dv; have = true; }
                        }
                    }
                    if (have)
                    {
                        acc.x += (best.x * sp0 - f.V.x) * 6f; acc.y += (best.y * sp0 - f.V.y) * 6f; acc.z += (best.z * sp0 - f.V.z) * 6f;
                    }
                    else
                    {
                        acc.x -= f.V.x * 4f; acc.y -= f.V.y * 4f; acc.z -= f.V.z * 4f;
                    }
                }
                for (int di = 0; di < 6; di++)
                {
                    Vector3 d = dirs[di];
                    if (_blocked(p.x + d.x * 0.025f, p.y + d.y * 0.02f, p.z + d.z * 0.025f)) { acc.x -= d.x * 0.5f; acc.y -= d.y * 0.5f; acc.z -= d.z * 0.5f; }
                }
                if (f.HasFlee)
                {
                    acc += f.Flee;
                    f.Flee *= Mathf.Exp(-3f * dt);
                    if (f.Flee.magnitude < 0.01f) f.HasFlee = false;
                }
                f.A = acc;
            }
            for (int i = 0; i < n; i++)
            {
                var f = Fish[i];
                Vector3 v = f.V, p = f.P;
                v += f.A * dt;
                float sp = Mathf.Sqrt(v.x * v.x + v.y * v.y + v.z * v.z); if (sp == 0f) sp = 1e-3f;
                float lim = Mathf.Max(f.Speed.x, Mathf.Min(f.Speed.y * (f.HasFlee ? 2.5f : 1f), sp));
                v *= lim / sp;
                if (Mathf.Abs(v.y) > 0.35f * lim) v.y = Sign(v.y) * 0.35f * lim;
                Vector3 np = p + v * dt;
                if (!_blocked(np.x, np.y, np.z)) p = np;
                else v *= -0.5f;
                f.Ph += dt * (6f + 14f * lim / f.Speed.y);
                f.V = v; f.P = p;
                float sh = Mathf.Sqrt(v.x * v.x + v.y * v.y + v.z * v.z); if (sh == 0f) sh = 1f;
                f.H = new Vector3(v.x / sh, v.y / sh, v.z / sh);
            }
        }
    }
}
