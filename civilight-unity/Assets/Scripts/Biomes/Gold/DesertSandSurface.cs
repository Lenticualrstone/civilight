using System;
using UnityEngine;
using global::Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Biomes.Gold
{
    /// <summary>
    /// The granular sand of desert-gold.js / desert-black.js (SAND_WGSL, the web's onOpaque draw) on the glb's custom:sand mesh,
    /// drawn with Civilight/DesertSand. One shader and one component serve both deserts: the 7 x vec4 uniform (DesertU) is read
    /// from the sidecar block ("desert-gold" for gold, "desert-black-sand" for black), the rest of the look is baked in the
    /// mesh (COLOR_0 albedo, TEXCOORD_0 = crest mask + slip flag).
    ///
    /// DesertU float layout (28 floats):
    ///   0..3 dims (hw, hd, r, base)   4..7 wind (dir x, z, ripple cycles 46, ripple slope 0.085*ripples)
    ///   8..11 tint rgb + sparkle      12..15 sss rgb + strength   16..19 haze/sheen rgb + 0
    ///   20..23 misc (drift, facet blend, grain, sheen strength)   24..27 surf (glint share, dry specular, roughness, 0)
    /// </summary>
    public sealed class DesertSandSurface : IDisposable
    {
        public const string ShaderName = "Civilight/DesertSand";
        public const string MaterialResource = "CivilightMaterials/DesertSand";

        private static readonly int DimsId = Shader.PropertyToID("_DDims");
        private static readonly int WindId = Shader.PropertyToID("_DWind");
        private static readonly int TintId = Shader.PropertyToID("_DTint");
        private static readonly int SssId = Shader.PropertyToID("_DSss");
        private static readonly int HazeId = Shader.PropertyToID("_DHaze");
        private static readonly int MiscId = Shader.PropertyToID("_DMisc");
        private static readonly int SurfId = Shader.PropertyToID("_DSurf");
        private static readonly int FlipVId = Shader.PropertyToID("_DFlipV");

        /// <summary>DesertU as uploaded (dims, wind, tint, sss, haze, misc, surf).</summary>
        public readonly Vector4[] U = new Vector4[7];
        public Material Material { get; private set; }
        public Renderer Renderer { get; private set; }

        private float _flipV = 1f;
        private bool _disposed;

        /// <summary>
        /// Builds the sand for <paramref name="ctx"/>: uniform from the sidecar entry <paramref name="uniformEntry"/> (or the
        /// 28-float <paramref name="fallback"/>), the material, and the renderer of the custom:sand node. Returns null when the
        /// shader is not available (error logged); a missing node logs an error and leaves <see cref="Renderer"/> null.
        /// </summary>
        public static DesertSandSurface Create(BiomeContext ctx, string uniformEntry, float[] fallback)
        {
            if (ctx == null) return null;
            var s = new DesertSandSurface();
            var f = ctx.Data != null ? ctx.Data.Floats(uniformEntry) : null;
            if (f == null || f.Length < 28)
            {
                Debug.LogWarning($"[Civilight] {ctx.BiomeId}: sidecar uniform '{uniformEntry}' missing; using the scene defaults.");
                f = fallback;
            }
            for (int k = 0; k < 7; k++) s.U[k] = new Vector4(f[k * 4], f[k * 4 + 1], f[k * 4 + 2], f[k * 4 + 3]);

            s.Material = CreateMaterial();
            if (s.Material == null)
            {
                Debug.LogError($"[Civilight] {ctx.BiomeId}: shader '{ShaderName}' is not in the build (Resources/{MaterialResource}.mat is created by " +
                               "DesertSandShaderSetup on editor load / pre-build). The sand is not drawn.");
                return s;
            }
            s.Material.name = $"{ctx.BiomeId}-sand";

            Transform node = ctx.Find("custom:sand");
            if (node == null) node = ctx.Find("sand");
            var mf = node != null ? node.GetComponent<MeshFilter>() : null;
            var mr = node != null ? node.GetComponent<MeshRenderer>() : null;
            if (mr == null || mf == null)
            {
                Debug.LogError($"[Civilight] {ctx.BiomeId}: custom node 'sand' not found in the glb; the sand is not drawn.");
                return s;
            }
            node.gameObject.SetActive(true);   // BiomeLoader hides custom nodes unless standIn = show
            s._flipV = DetectFlipV(mf.sharedMesh);
            CivilightMaterialBinder.ConfigureRenderer(mr);   // no URP shadows: the sunk proxy item casts the dune shadows
            mr.sharedMaterials = new[] { s.Material };
            s.Renderer = mr;
            s.Apply();
            return s;
        }

        /// <summary>Pushes <see cref="U"/> to the material (call after changing it, e.g. a live parameter).</summary>
        public void Apply()
        {
            if (Material == null) return;
            Material.SetVector(DimsId, U[0]);
            Material.SetVector(WindId, U[1]);
            Material.SetVector(TintId, U[2]);
            Material.SetVector(SssId, U[3]);
            Material.SetVector(HazeId, U[4]);
            Material.SetVector(MiscId, U[5]);
            Material.SetVector(SurfId, U[6]);
            Material.SetFloat(FlipVId, _flipV);
        }

        /// <summary>
        /// glTFast stores v as 1 - v (glTF uv origin is top-left). The extractor's uv.y is the slip-face flag, which is 1 on about
        /// a fifth of the surface only, so when the mesh is readable the share of uv.y &gt; 0.5 tells whether it was flipped.
        /// Not readable: assume the glTFast default (flipped).
        /// </summary>
        private static float DetectFlipV(Mesh m)
        {
            if (m == null || !m.isReadable) return 1f;
            var uv = m.uv;
            if (uv == null || uv.Length == 0) return 1f;
            int hi = 0;
            for (int i = 0; i < uv.Length; i++) if (uv[i].y > 0.5f) hi++;
            return hi * 2 > uv.Length ? 1f : 0f;
        }

        private static Material CreateMaterial()
        {
            var template = Resources.Load<Material>(MaterialResource);
            if (template != null && template.shader != null && template.shader.isSupported) return new Material(template);
            var sh = Shader.Find(ShaderName);
            if (sh != null && sh.isSupported) return new Material(sh);
            return null;
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            if (Material != null) UnityEngine.Object.Destroy(Material);
            Material = null;
        }

        /// <summary>desert-gold.js:765-774 with the default opts (used only when the sidecar block is missing).</summary>
        public static float[] GoldFallback(BiomeContext ctx)
        {
            var sss = Palette(ctx, "sss", "#FF8A3A");
            var haze = Palette(ctx, "haze", "#E6B67C");
            float wa = ctx != null ? ctx.Param("wind", -0.35f) : -0.35f;
            return new[]
            {
                1.15f, 1.15f, 0.24f, 0.012f,
                Mathf.Cos(wa), Mathf.Sin(wa), 46f, 0.085f,
                1f, 0.96f, 0.9f, 1f,
                sss.x, sss.y, sss.z, 1f,
                haze.x, haze.y, haze.z, 0f,
                1f, 0f, 1f, 0f,
                0.16f, 0.06f, 1f, 0f,
            };
        }

        /// <summary>desert-black.js:366-373 with the default opts (WIND 0.34).</summary>
        public static float[] BlackFallback(BiomeContext ctx)
        {
            var glint = Palette(ctx, "glint", "#F4F6FF");
            var sheen = Palette(ctx, "sheen", "#8E86E0");
            const float wa = 0.34f;
            return new[]
            {
                1.15f, 1.15f, 0.24f, 0.012f,
                Mathf.Cos(wa), Mathf.Sin(wa), 46f, 0.085f,
                glint.x, glint.y, glint.z, 1.1f,
                0.5f, 0.55f, 0.75f, 0.25f,
                sheen.x, sheen.y, sheen.z, 0f,
                1f, 0f, 1.3f, 0.035f,
                0.12f, 0.35f, 0.62f, 0f,
            };
        }

        private static Vector3 Palette(BiomeContext ctx, string key, string hex)
        {
            var entries = ctx?.Meta?.palette?.entries;
            if (entries != null)
                foreach (var e in entries)
                    if (e != null && e.key == key && e.linear != null && e.linear.Length >= 3)
                        return new Vector3(e.linear[0], e.linear[1], e.linear[2]);
            return CivColor.Linear(hex);
        }
    }
}
