using System;
using UnityEngine;
using UnityEngine.Rendering;
using global::Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Biomes.River
{
    /// <summary>The "dims" object of the river scene.json (RIVER_DIMS, river.js:29-37; rainforest has its own RAINFOREST_DIMS).</summary>
    [Serializable]
    public sealed class RiverDims
    {
        [Serializable]
        public sealed class Slab
        {
            public double width = 2.3;
            public double depth = 2.3;
            public double radius = 0.24;
        }

        public Slab slab = new Slab();
        public double @base = 0.012;
        public double level = 0.40;
        public int tex = 192;

        [Serializable]
        private sealed class Wrapper { public RiverDims dims; }

        public static RiverDims Load(string biomeId)
        {
            try
            {
                var ta = Resources.Load<TextAsset>($"Biomes/{biomeId}/scene");
                if (ta != null)
                {
                    var w = JsonUtility.FromJson<Wrapper>(ta.text);
                    if (w != null && w.dims != null && w.dims.tex > 0 && w.dims.slab != null && w.dims.slab.width > 0) return w.dims;
                }
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[Civilight] {biomeId}: scene.json dims unreadable ({ex.Message}); using RIVER_DIMS.");
            }
            return new RiverDims();
        }
    }

    /// <summary>Everything that differs between river-shader instances. Defaults = river.js (opts defaults).</summary>
    public sealed class RiverWaterSettings
    {
        /// <summary>Key of the custom water mesh node (glb "custom:water").</summary>
        public string MeshKey = "water";
        /// <summary>Sidecar RGBA32F flow/bed texture (rg flow xz, b signed depth, a foam source) and the 32-float RiverU block.</summary>
        public string DataEntry = "river-data";
        public string UniformEntry = "river-water";
        public RiverDims Dims = new RiverDims();

        /// <summary>RiverU colours (linear), used when the sidecar uniform block is missing. RIVER_PALETTE.water / shallow / foam.</summary>
        public Vector3 Deep = new Vector3(0.026241f, 0.262251f, 0.47932f);
        public Vector3 Shallow = new Vector3(0.056128f, 0.366253f, 0.467784f);
        public Vector3 Foam = new Vector3(0.887923f, 0.904661f, 0.879622f);

        /// <summary>Scalar overrides of the uniform (NaN = keep the sidecar value / river default).</summary>
        public float Absorption = float.NaN, Refraction = float.NaN, Caustics = float.NaN, Flow = float.NaN, Ripples = float.NaN, FoamAmount = float.NaN;

        /// <summary>Transparent queue (spec 1.7: onTransparent draws at 3100+ in hook order).</summary>
        public int Queue = 3100;
    }

    /// <summary>
    /// The river water as a reusable component (port of the GPU side of createRiver, river.js:605-670): the flow / bed
    /// RGBA32F texture from the sidecar, the RiverU uniform block, the Civilight/RiverWater material and the water mesh
    /// renderer. Rainforest reuses it unchanged (its water is the same shader): see docs in <see cref="RiverBiome"/>.
    ///
    /// <code>
    ///   var s = new RiverWaterSettings { MeshKey = "water", DataEntry = "rainforest-water", UniformEntry = "rainforest-wateru",
    ///                                    Dims = RiverDims.Load(ctx.BiomeId) };
    ///   var water = RiverWaterSurface.Create(ctx, s);   // Setup
    ///   water.Tick();                                   // every frame (pushes the root matrix)
    ///   water.SetRipple(new Vector2(x, z), t, amplitude); // rainforest water press (RU.pad)
    ///   water.Dispose();
    /// </code>
    /// </summary>
    public sealed class RiverWaterSurface : IDisposable
    {
        public const string ShaderName = "Civilight/RiverWater";
        public const string MaterialResource = "CivilightMaterials/RiverWater";

        private static readonly int DataTexId = Shader.PropertyToID("_RiverData");
        private static readonly int DimsId = Shader.PropertyToID("_RDims");
        private static readonly int GridId = Shader.PropertyToID("_RGrid");
        private static readonly int OriginId = Shader.PropertyToID("_ROrigin");
        private static readonly int DeepId = Shader.PropertyToID("_RDeep");
        private static readonly int ShallowId = Shader.PropertyToID("_RShallow");
        private static readonly int FoamId = Shader.PropertyToID("_RFoam");
        private static readonly int FlowId = Shader.PropertyToID("_RFlow");
        private static readonly int PadId = Shader.PropertyToID("_RPad");
        private static readonly int EngineToWorldId = Shader.PropertyToID("_REngineToWorld");

        public RiverWaterSettings Settings { get; private set; }
        public Texture2D DataTexture { get; private set; }
        public Material Material { get; private set; }
        public Renderer Renderer { get; private set; }
        /// <summary>RiverU as uploaded: dims, grid, origin, deep, shallow, foamC, flow, pad (WGSL layout, 8 vec4).</summary>
        public readonly Vector4[] Uniform = new Vector4[8];

        private BiomeContext _ctx;
        private bool _disposed;

        /// <summary>
        /// Builds the water for <paramref name="ctx"/>. Never throws for missing data: logs and returns null (the water
        /// node then stays hidden, which beats an unlit placeholder).
        /// </summary>
        public static RiverWaterSurface Create(BiomeContext ctx, RiverWaterSettings s)
        {
            if (ctx == null || s == null) return null;
            var w = new RiverWaterSurface { _ctx = ctx, Settings = s };
            var d = s.Dims ?? new RiverDims();
            int tn = d.tex;

            var rgba = ctx.Data != null ? ctx.Data.Floats(s.DataEntry) : null;
            if (rgba == null || rgba.Length < tn * tn * 4)
            {
                Debug.LogError($"[Civilight] {ctx.BiomeId}: sidecar '{s.DataEntry}' missing or too small ({tn}x{tn} RGBA32F); the water needs its flow bake. " +
                               "Ship <id>.data.bin in StreamingAssets.");
                return null;
            }

            w.BuildUniform(ctx.Data.Floats(s.UniformEntry), d);

            w.DataTexture = new Texture2D(tn, tn, TextureFormat.RGBAFloat, false, true)
            {
                name = $"{ctx.BiomeId}-flow",
                filterMode = FilterMode.Point,   // read with Load only; the shader interpolates itself (WGSL dataAt)
                wrapMode = TextureWrapMode.Clamp,
                anisoLevel = 0,
            };
            w.DataTexture.SetPixelData(rgba, 0);
            w.DataTexture.Apply(false, false);

            w.Material = CreateMaterial();
            if (w.Material == null)
            {
                Debug.LogError($"[Civilight] {ctx.BiomeId}: shader '{ShaderName}' is not in the build (Resources/{MaterialResource}.mat is created by " +
                               "RiverWaterShaderSetup on editor load / pre-build). The water is not drawn.");
                return w;   // keep the texture alive for Dispose; no renderer
            }
            w.Material.name = $"{ctx.BiomeId}-water";
            w.Material.renderQueue = s.Queue;
            w.Material.SetTexture(DataTexId, w.DataTexture);
            w.ApplyUniform();

            w.AttachRenderer();
            w.Tick();
            return w;
        }

        private static Material CreateMaterial()
        {
            var template = Resources.Load<Material>(MaterialResource);
            if (template != null && template.shader != null && template.shader.isSupported) return new Material(template);
            var sh = Shader.Find(ShaderName);
            if (sh != null && sh.isSupported) return new Material(sh);
            return null;
        }

        private void BuildUniform(float[] sidecar, RiverDims d)
        {
            var s = Settings;
            if (sidecar != null && sidecar.Length >= 32)
            {
                for (int k = 0; k < 8; k++)
                    Uniform[k] = new Vector4(sidecar[k * 4], sidecar[k * 4 + 1], sidecar[k * 4 + 2], sidecar[k * 4 + 3]);
            }
            else
            {
                // river.js:628-640
                int tn = d.tex;
                float cellX = (float)(d.slab.width / tn), cellZ = (float)(d.slab.depth / tn);
                Uniform[0] = new Vector4((float)(d.slab.width / 2.0), (float)(d.slab.depth / 2.0), (float)d.slab.radius, cellX);
                Uniform[1] = new Vector4(tn, tn, 1f / cellX, 1f / cellZ);
                Uniform[2] = new Vector4(0f, (float)d.@base, 0f, (float)(d.@base + d.level));
                Uniform[3] = new Vector4(s.Deep.x, s.Deep.y, s.Deep.z, 0.9f);
                Uniform[4] = new Vector4(s.Shallow.x, s.Shallow.y, s.Shallow.z, 1f);
                Uniform[5] = new Vector4(s.Foam.x, s.Foam.y, s.Foam.z, 1.1f);
                Uniform[6] = new Vector4(1f, 1f, 1f, 0f);
                Uniform[7] = new Vector4(0f, 0f, -100f, 0f);
            }
            SetScalars(s.Absorption, s.Refraction, s.Caustics, s.Flow, s.Ripples, s.FoamAmount);
        }

        /// <summary>Live parameters (NaN = leave). absorption, refraction, caustics, flow, ripples, foam (the viewer OPTS).</summary>
        public void SetScalars(float absorption, float refraction, float caustics, float flow, float ripples, float foam)
        {
            if (!float.IsNaN(absorption)) Uniform[3].w = absorption;
            if (!float.IsNaN(refraction)) Uniform[4].w = refraction;
            if (!float.IsNaN(caustics)) Uniform[5].w = caustics;
            if (!float.IsNaN(flow)) Uniform[6].x = Mathf.Max(0f, flow);   // setFlow clamps at 0 (river.js:683)
            if (!float.IsNaN(ripples)) Uniform[6].y = ripples;
            if (!float.IsNaN(foam)) Uniform[6].z = foam;
        }

        /// <summary>The ripple ring of the rainforest patch: centre (engine x, z), start time (engine time), amplitude (0 = off).</summary>
        public void SetRipple(Vector2 enginePos, float startTime, float amplitude)
        {
            Uniform[7] = new Vector4(enginePos.x, enginePos.y, startTime, amplitude);
            if (Material != null) Material.SetVector(PadId, Uniform[7]);
        }

        /// <summary>Pushes <see cref="Uniform"/> to the material (call after changing it).</summary>
        public void ApplyUniform()
        {
            if (Material == null) return;
            Material.SetVector(DimsId, Uniform[0]);
            Material.SetVector(GridId, Uniform[1]);
            Material.SetVector(OriginId, Uniform[2]);
            Material.SetVector(DeepId, Uniform[3]);
            Material.SetVector(ShallowId, Uniform[4]);
            Material.SetVector(FoamId, Uniform[5]);
            Material.SetVector(FlowId, Uniform[6]);
            Material.SetVector(PadId, Uniform[7]);
        }

        private void AttachRenderer()
        {
            var ctx = _ctx;
            Transform node = string.IsNullOrEmpty(Settings.MeshKey) ? null : ctx.Find(Settings.MeshKey);
            MeshFilter mf = node != null ? node.GetComponent<MeshFilter>() : null;
            if (mf == null || mf.sharedMesh == null)
            {
                Debug.LogError($"[Civilight] {ctx.BiomeId}: custom node '{Settings.MeshKey}' (the water mesh) not found; no water.");
                return;
            }
            Renderer = node.GetComponent<MeshRenderer>();
            if (Renderer == null) return;
            node.gameObject.SetActive(true);   // BiomeLoader hides custom standIn=hide nodes
            CivilightMaterialBinder.ConfigureRenderer(Renderer);
            Renderer.shadowCastingMode = ShadowCastingMode.Off;
            Renderer.sharedMaterials = new[] { Material };
        }

        /// <summary>Per frame: the biome root may move (grid stage), so push the engine -> world matrix.</summary>
        public void Tick()
        {
            if (_disposed || Material == null) return;
            Material.SetMatrix(EngineToWorldId, _ctx.Frame != null ? _ctx.Frame.EngineToWorld : EngineSpace.EngineToWorld(_ctx.Root));
        }

        /// <summary>Pushes the live scalars and the root matrix (call from Tick after SetScalars).</summary>
        public void Flush()
        {
            if (_disposed || Material == null) return;
            Material.SetVector(DeepId, Uniform[3]);
            Material.SetVector(ShallowId, Uniform[4]);
            Material.SetVector(FoamId, Uniform[5]);
            Material.SetVector(FlowId, Uniform[6]);
            Tick();
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            if (Renderer != null) Renderer.gameObject.SetActive(false);
            DestroyObj(Material);
            DestroyObj(DataTexture);
            Material = null; DataTexture = null;
        }

        private static void DestroyObj(UnityEngine.Object o)
        {
            if (o == null) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(o);
            else UnityEngine.Object.DestroyImmediate(o);
        }
    }
}
