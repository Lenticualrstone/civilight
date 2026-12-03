using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using global::Civilight.Unity.Civilight.Core;
using global::Civilight.Unity.Civilight.Shared.Pick;

namespace Civilight.Unity.Biomes.Cave
{
    /// <summary>
    /// The crystal cave's builder state, read from the sidecar written by tools/scene-extractor/adapters/cave.mjs
    /// (the web scene builds all of it inside createCrystalCave with seeded builders; nothing is re-derived here):
    ///   crystal-cave   the CvU uniform block the scene uploaded (268 floats, crystal-cave.js :1903-1934)
    ///   cave-rock-v    rock vertices, 15 floats (pos, normal, albedo, a = wet/druse/visibility/flow, b = translucency/glass)
    ///   cave-rock-i    rock triangles (uint32)
    ///   cave-field     G.S signed distance grid (NX^3, negative in rock), for the rock pick (G.at)
    ///   cave-floor     shape.floor on a FN x FN grid over [-1.15, 1.15]^2 (pool pick test)
    ///   cave-pools     x, z, r, lobe phase, level per pool (main first)
    ///   cave-picks     crystal pick shapes: type (0 sphere, 1 segment), a xyz, b xyz, radius, key
    ///   cave-grid      NX, h, ox, oy, oz, FN, base, rock vertex count
    /// Everything is ENGINE space; heights in field / floor / pools are above the cube bottom (base), like the web.
    /// </summary>
    internal sealed class CaveData
    {
        public const int BlockFloats = 268;
        // CvU float offsets (crystal-cave.js OFF :1905)
        public const int OffCols = 28, OffRip = 44, OffRipC = 60, OffDrip = 76, OffDripT = 108, OffSegA = 140, OffSegB = 204;

        public float[] Block;
        public float Base = 0.012f;

        public float[] Field;
        public int NX;
        public float H, Ox, Oy, Oz;

        public float[] Floor;
        public int FN;

        public struct Pool { public float X, Z, R, Ph, Level; }
        public Pool[] Pools = new Pool[0];
        public readonly List<float> PoolLevels = new List<float>();
        public readonly List<PickShape> Picks = new List<PickShape>();

        public bool HasField => Field != null && NX > 1;
        public bool HasFloor => Floor != null && FN > 1;

        public static CaveData Load(BiomeData d)
        {
            var c = new CaveData();
            if (d == null) return c;
            var blk = d.Floats("crystal-cave");
            if (blk != null && blk.Length >= BlockFloats) c.Block = blk;

            var grid = d.Floats("cave-grid");
            if (grid != null && grid.Length >= 7)
            {
                c.NX = Mathf.RoundToInt(grid[0]);
                c.H = grid[1]; c.Ox = grid[2]; c.Oy = grid[3]; c.Oz = grid[4];
                c.FN = Mathf.RoundToInt(grid[5]);
                c.Base = grid[6];
                var f = d.Floats("cave-field");
                if (f != null && c.NX > 1 && f.Length >= c.NX * c.NX * c.NX) c.Field = f;
                var fl = d.Floats("cave-floor");
                if (fl != null && c.FN > 1 && fl.Length >= c.FN * c.FN) c.Floor = fl;
            }

            var pools = d.Floats("cave-pools");
            if (pools != null)
            {
                int n = pools.Length / 5;
                c.Pools = new Pool[n];
                for (int i = 0; i < n; i++)
                {
                    c.Pools[i] = new Pool { X = pools[i * 5], Z = pools[i * 5 + 1], R = pools[i * 5 + 2], Ph = pools[i * 5 + 3], Level = pools[i * 5 + 4] };
                    c.PoolLevels.Add(c.Pools[i].Level);
                }
            }

            var picks = d.Floats("cave-picks");
            if (picks != null)
            {
                for (int i = 0; i + 9 <= picks.Length; i += 9)
                {
                    var a = new Vector3(picks[i + 1], picks[i + 2], picks[i + 3]);
                    int key = Mathf.RoundToInt(picks[i + 8]);
                    if (picks[i] < 0.5f) c.Picks.Add(PickShape.Sphere(a, picks[i + 7], key));
                    else c.Picks.Add(PickShape.Segment(a, new Vector3(picks[i + 4], picks[i + 5], picks[i + 6]), picks[i + 7], key));
                }
            }
            return c;
        }

        // ───────────────────────────── pick helpers (crystal-cave.js makeShape / buildField) ─────────────────────────────

        /// <summary>G.at: trilinear sample of the distance grid (clamped), local coordinates (y above the cube bottom).</summary>
        public float FieldAt(float x, float y, float z)
        {
            if (!HasField) return 1f;
            float fx = (x - Ox) / H, fy = (y - Oy) / H, fz = (z - Oz) / H;
            float mx = NX - 1.001f;
            fx = Mathf.Clamp(fx, 0f, mx); fy = Mathf.Clamp(fy, 0f, mx); fz = Mathf.Clamp(fz, 0f, mx);
            int i = (int)Math.Floor(fx), j = (int)Math.Floor(fy), k = (int)Math.Floor(fz);
            float tx = fx - i, ty = fy - j, tz = fz - k;
            int o = i + NX * (j + NX * k), sy = NX, sz = NX * NX;
            var S = Field;
            float a = S[o] + (S[o + 1] - S[o]) * tx, b = S[o + sy] + (S[o + sy + 1] - S[o + sy]) * tx;
            float c = S[o + sz] + (S[o + sz + 1] - S[o + sz]) * tx, d = S[o + sz + sy] + (S[o + sz + sy + 1] - S[o + sz + sy]) * tx;
            float e = a + (b - a) * ty, f = c + (d - c) * ty;
            return e + (f - e) * tz;
        }

        /// <summary>shape.floor(x, z) (above the cube bottom), bilinear on the adapter's fine grid.</summary>
        public float FloorAt(float x, float z)
        {
            if (!HasFloor) return float.NegativeInfinity;
            float step = 2.3f / (FN - 1);
            float fx = Mathf.Clamp((x + 1.15f) / step, 0f, FN - 1.001f), fz = Mathf.Clamp((z + 1.15f) / step, 0f, FN - 1.001f);
            int i = (int)Math.Floor(fx), k = (int)Math.Floor(fz);
            float tx = fx - i, tz = fz - k;
            int o = i + k * FN;
            float a = Floor[o] + (Floor[o + 1] - Floor[o]) * tx, b = Floor[o + FN] + (Floor[o + FN + 1] - Floor[o + FN]) * tx;
            return a + (b - a) * tz;
        }

        /// <summary>shape.poolDn: distance from the pool centre over the lobed (scalloped) radius.</summary>
        public float PoolDn(int index, float x, float z)
        {
            if (index < 0 || index >= Pools.Length) return float.PositiveInfinity;
            var p = Pools[index];
            float dx = x - p.X, dz = z - p.Z;
            float a = Mathf.Atan2(dz, dx);
            float lobe = p.R * (1f + 0.09f * Mathf.Sin(5f * a + p.Ph) + 0.05f * Mathf.Sin(11f * a + 2f * p.Ph) + 0.04f * Mathf.Sin(3f * a - p.Ph));
            return Mathf.Sqrt(dx * dx + dz * dz) / lobe;
        }

        // ───────────────────────────── rock mesh ─────────────────────────────

        /// <summary>
        /// The rock mesh (rb.pack(base) + rb.I) as a Unity mesh for a child of the biome root at identity: positions and
        /// normals mirrored to Unity (x negated) and the winding reversed, like glTFast does with glb meshes.
        /// UV0 = a (wet, druse, visibility, flow), UV1 = (albedo rgb, translucency), UV2.x = glass. Null when missing.
        /// </summary>
        public static Mesh BuildRockMesh(BiomeData d, out string error)
        {
            error = null;
            var v = d != null ? d.Floats("cave-rock-v") : null;
            if (v == null || v.Length < 15) { error = "sidecar 'cave-rock-v' missing"; return null; }
            if (d == null || !d.TryGet("cave-rock-i", out _, out var seg) || seg.Count < 12) { error = "sidecar 'cave-rock-i' missing"; return null; }

            int n = v.Length / 15;
            var idx = new int[seg.Count / 4];
            Buffer.BlockCopy(seg.Array, seg.Offset, idx, 0, idx.Length * 4);
            int triCount = idx.Length / 3;
            for (int t = 0; t < triCount; t++)
            {
                int o = t * 3;
                int i1 = idx[o + 1];
                idx[o + 1] = idx[o + 2];
                idx[o + 2] = i1;
                if ((uint)idx[o] >= (uint)n || (uint)idx[o + 1] >= (uint)n || (uint)idx[o + 2] >= (uint)n)
                {
                    error = "rock index out of range";
                    return null;
                }
            }
            if (triCount * 3 != idx.Length) Array.Resize(ref idx, triCount * 3);

            var pos = new Vector3[n];
            var nrm = new Vector3[n];
            var uv0 = new Vector4[n];
            var uv1 = new Vector4[n];
            var uv2 = new Vector2[n];
            for (int i = 0; i < n; i++)
            {
                int o = i * 15;
                pos[i] = new Vector3(-v[o], v[o + 1], v[o + 2]);
                nrm[i] = new Vector3(-v[o + 3], v[o + 4], v[o + 5]);
                uv1[i] = new Vector4(v[o + 6], v[o + 7], v[o + 8], v[o + 13]);
                uv0[i] = new Vector4(v[o + 9], v[o + 10], v[o + 11], v[o + 12]);
                uv2[i] = new Vector2(v[o + 14], 0f);
            }

            var mesh = new Mesh { name = "cave-rock", indexFormat = IndexFormat.UInt32 };
            mesh.SetVertices(pos);
            mesh.SetNormals(nrm);
            mesh.SetUVs(0, uv0);
            mesh.SetUVs(1, uv1);
            mesh.SetUVs(2, uv2);
            mesh.SetIndices(idx, MeshTopology.Triangles, 0, false);
            mesh.RecalculateBounds();
            mesh.UploadMeshData(true);
            return mesh;
        }
    }
}
