using System;
using System.Collections.Generic;
using UnityEngine;
using global::Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Biomes.Aquarium
{
    /// <summary>AQUARIUM_DIMS (aquarium.js:24-33). Constants of the scene, not viewer params.</summary>
    public static class AquariumDims
    {
        public const float Width = 2.3f, Depth = 2.3f, Radius = 0.24f;
        public const float Base = 0.012f;
        public const float Height = 2.3f, Level = 2.3f, Rim = 2.3f;
        /// <summary>wl = base + level (water surface world y).</summary>
        public const float WaterLevel = Base + Level;
        /// <summary>base + rim (glass top).</summary>
        public const float RimTop = Base + Rim;
        public const float HalfWidth = Width * 0.5f, HalfDepth = Depth * 0.5f;
    }

    /// <summary>
    /// AQUARIUM_PALETTE (aquarium.js:35-44) as linear rgb, read from scene.json palette.entries; defaults are the same
    /// values (palette.linear in the committed scene.json).
    /// </summary>
    public sealed class AquariumPalette
    {
        public Vector3 Water = new Vector3(0.025187f, 0.254152f, 0.527115f);
        public Vector3 Shallow = new Vector3(0.048172f, 0.346704f, 0.47932f);
        public Vector3 Glass = new Vector3(0.62396f, 0.814847f, 0.760525f);
        public Vector3 Fish = new Vector3(0.061246f, 0.64448f, 0.871367f);
        public Vector3 Accent = new Vector3(0.686685f, 0.057805f, 0.042311f);

        public static AquariumPalette From(SceneMetaV2 meta)
        {
            var p = new AquariumPalette();
            var entries = meta?.palette?.entries;
            if (entries == null) return p;
            foreach (var e in entries)
            {
                if (e == null || e.linear == null || e.linear.Length < 3) continue;
                var c = new Vector3(e.linear[0], e.linear[1], e.linear[2]);
                switch (e.key)
                {
                    case "water": p.Water = c; break;
                    case "shallow": p.Shallow = c; break;
                    case "glass": p.Glass = c; break;
                    case "fish": p.Fish = c; break;
                    case "accent": p.Accent = c; break;
                }
            }
            return p;
        }
    }

    /// <summary>
    /// What the school steers around: the sand height field (aquarium.js makeShape().height), the rocks (aquarium.js
    /// :775-781) and the kelp holdfasts (buildPlants().stalks). The web keeps all of it in closures, so the extractor
    /// adapter (tools/scene-extractor/adapters/aquarium.mjs) bakes it into the sidecar:
    ///   aquarium-sand    float32 257 x 257  height above the block base on the grid -1.15..1.15 (row = z, column = x)
    ///   aquarium-rocks   float32 stride 4   c.x, c.y, c.z (world, base included), r
    ///   aquarium-stalks  float32 stride 2   x, z
    /// Without the sidecar (older extraction) the height falls back to the noise-free mound of makeShape, the rocks are
    /// recomputed from AQUARIUM_ROCKS with that height and there are no holdfasts (logged).
    /// </summary>
    public sealed class AquariumWorld
    {
        public const int GridN = 257;

        public readonly List<Vector4> Rocks = new List<Vector4>();
        public readonly List<Vector2> Stalks = new List<Vector2>();
        private float[] _sand;

        // aquarium.js:52-54: x, z, radius, vertical scale, optional lift above the sand
        private static readonly float[][] RockTable =
        {
            new[] { -0.52f, -0.48f, 0.34f, 1.45f, 0f }, new[] { -0.47f, -0.52f, 0.23f, 1.25f, 0.6f }, new[] { -0.55f, -0.44f, 0.14f, 1.1f, 0.98f },
            new[] { -0.12f, -0.78f, 0.15f, 0.9f, 0f }, new[] { 0.6f, -0.5f, 0.21f, 1.3f, 0f }, new[] { 0.66f, -0.36f, 0.12f, 1.0f, 0.36f },
            new[] { 0.48f, 0.56f, 0.13f, 0.75f, 0f }, new[] { -0.72f, 0.36f, 0.12f, 0.8f, 0f }, new[] { 0.06f, 0.12f, 0.07f, 0.6f, 0f },
        };

        public static AquariumWorld Load(BiomeContext ctx)
        {
            var w = new AquariumWorld();
            var data = ctx != null ? ctx.Data : null;
            float[] sand = data != null ? data.Floats("aquarium-sand") : null;
            float[] rocks = data != null ? data.Floats("aquarium-rocks") : null;
            float[] stalks = data != null ? data.Floats("aquarium-stalks") : null;
            if (sand != null && sand.Length >= GridN * GridN) w._sand = sand;
            if (rocks != null && rocks.Length >= 4)
                for (int i = 0; i + 3 < rocks.Length; i += 4) w.Rocks.Add(new Vector4(rocks[i], rocks[i + 1], rocks[i + 2], rocks[i + 3]));
            if (stalks != null)
                for (int i = 0; i + 1 < stalks.Length; i += 2) w.Stalks.Add(new Vector2(stalks[i], stalks[i + 1]));

            if (w._sand == null || w.Rocks.Count == 0)
            {
                Debug.LogWarning("[Civilight] aquarium: sidecar aquarium-sand / aquarium-rocks missing (extract with adapters/aquarium.mjs); " +
                                 "the school steers around an approximate sand mound and the rocks only.");
                if (w.Rocks.Count == 0) w.BuildRocksFallback();
            }
            return w;
        }

        private static float Sm(float a, float b, float x)
        {
            float t = Mathf.Clamp01((x - a) / (b - a));
            return t * t * (3f - 2f * t);
        }

        /// <summary>shape.height(x, z): sand height above the block base (the sim adds base + 0.12).</summary>
        public float SandHeight(float x, float z)
        {
            if (_sand == null)
            {
                // makeShape without the fbm / ripple noise (|error| < 0.02)
                float back = -(0.55f * x + 0.83f * z);
                return 0.16f + 0.13f * Sm(-0.6f, 1.1f, back);
            }
            const float hw = AquariumDims.HalfWidth, hd = AquariumDims.HalfDepth;
            float gx = Mathf.Clamp((x + hw) / (2f * hw), 0f, 1f) * (GridN - 1);
            float gz = Mathf.Clamp((z + hd) / (2f * hd), 0f, 1f) * (GridN - 1);
            int i0 = Mathf.Min((int)gx, GridN - 2), j0 = Mathf.Min((int)gz, GridN - 2);
            float fx = gx - i0, fz = gz - j0;
            float a = _sand[j0 * GridN + i0], b = _sand[j0 * GridN + i0 + 1];
            float c = _sand[(j0 + 1) * GridN + i0], d = _sand[(j0 + 1) * GridN + i0 + 1];
            return Mathf.Lerp(Mathf.Lerp(a, b, fx), Mathf.Lerp(c, d, fx), fz);
        }

        // aquarium.js:775-781
        private void BuildRocksFallback()
        {
            const float lift = 0.35f;
            foreach (var r in RockTable)
            {
                float x = r[0], z = r[1], rad = r[2], sy = r[3], up = r[4];
                float ground = SandHeight(x, z) + up;
                sy = Mathf.Min(sy, (AquariumDims.Level - 0.07f - ground) / (rad * (1f + lift)));
                Rocks.Add(new Vector4(x, AquariumDims.Base + ground + rad * sy * lift, z, rad * Mathf.Max(1.12f, sy) * 1.05f));
            }
        }
    }
}
