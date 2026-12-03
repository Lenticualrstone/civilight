using System;
using UnityEngine;
using UnityEngine.Rendering;
using global::Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Biomes.Aquarium
{
    /// <summary>
    /// The aquarium water body (the GPU side of createAquarium, aquarium.js:885-917 and the onTransparent draw :981-988):
    /// the AquaW uniform block, the Civilight/AquariumWater material and the renderer on the glb's custom:water mesh
    /// (COLOR_0.x = 1 on the flat top, COLOR_0.y = 1 on the glass-side walls). Queue 3100, Blend Off.
    /// The glass rim draws (glassBack / glassFront) do not exist here: AQUARIUM_DIMS.rim == level, so the web builds no rim.
    /// </summary>
    public sealed class AquariumWater : IDisposable
    {
        public const string ShaderName = "Civilight/AquariumWater";
        public const string MaterialResource = "CivilightMaterials/AquariumWater";

        private static readonly int DimsId = Shader.PropertyToID("_AWDims");
        private static readonly int OriginId = Shader.PropertyToID("_AWOrigin");
        private static readonly int DeepId = Shader.PropertyToID("_AWDeep");
        private static readonly int TintId = Shader.PropertyToID("_AWTint");
        private static readonly int FxId = Shader.PropertyToID("_AWFx");
        private static readonly int GlassId = Shader.PropertyToID("_AWGlass");
        private static readonly int EngineToWorldId = Shader.PropertyToID("_AWEngineToWorld");

        /// <summary>AquaW as uploaded (aquarium.js writeWater :891-901): dims, origin, deep, tint, fx, glass.</summary>
        public readonly Vector4[] Uniform = new Vector4[6];
        public Material Material { get; private set; }
        public Renderer Renderer { get; private set; }

        private BiomeContext _ctx;
        private bool _disposed;

        /// <summary>opts defaults: absorption 0.18, refraction 0.4, waves 0.0022, caustics 1.2, shafts 1.0.</summary>
        public static AquariumWater Create(BiomeContext ctx, AquariumPalette pal, float caustics, float shafts, float absorption, float refraction, float waves)
        {
            if (ctx == null) return null;
            var w = new AquariumWater { _ctx = ctx };
            w.BuildUniform(pal ?? new AquariumPalette(), caustics, shafts, absorption, refraction, waves);

            w.Material = CreateMaterial();
            if (w.Material == null)
            {
                Debug.LogError($"[Civilight] {ctx.BiomeId}: shader '{ShaderName}' is not in the build (Resources/{MaterialResource}.mat is created by " +
                               "AquariumShaderSetup on editor load / pre-build). The water is not drawn.");
                return w;
            }
            w.Material.name = $"{ctx.BiomeId}-water";
            w.Material.renderQueue = 3100;   // spec 1.7: onTransparent draws at 3100+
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

        private void BuildUniform(AquariumPalette pal, float caustics, float shafts, float absorption, float refraction, float waves)
        {
            // aquarium.js:893-900
            Uniform[0] = new Vector4(AquariumDims.HalfWidth, AquariumDims.HalfDepth, AquariumDims.Radius, AquariumDims.RimTop);
            Uniform[1] = new Vector4(0f, AquariumDims.Base, 0f, AquariumDims.WaterLevel);
            Uniform[2] = new Vector4(pal.Water.x, pal.Water.y, pal.Water.z, absorption);
            Uniform[3] = new Vector4(pal.Shallow.x, pal.Shallow.y, pal.Shallow.z, refraction);
            Uniform[4] = new Vector4(caustics, shafts, waves, 1f);
            Uniform[5] = new Vector4(pal.Glass.x, pal.Glass.y, pal.Glass.z, 0.06f);
        }

        /// <summary>Live params (NaN = leave): caustics, shafts, absorption, refraction, waves (aq.setCaustics / setShafts clamp at 0).</summary>
        public void SetScalars(float caustics, float shafts, float absorption, float refraction, float waves)
        {
            if (!float.IsNaN(caustics)) Uniform[4].x = Mathf.Max(0f, caustics);
            if (!float.IsNaN(shafts)) Uniform[4].y = Mathf.Max(0f, shafts);
            if (!float.IsNaN(waves)) Uniform[4].z = waves;
            if (!float.IsNaN(absorption)) Uniform[2].w = absorption;
            if (!float.IsNaN(refraction)) Uniform[3].w = refraction;
        }

        public void ApplyUniform()
        {
            if (Material == null) return;
            Material.SetVector(DimsId, Uniform[0]);
            Material.SetVector(OriginId, Uniform[1]);
            Material.SetVector(DeepId, Uniform[2]);
            Material.SetVector(TintId, Uniform[3]);
            Material.SetVector(FxId, Uniform[4]);
            Material.SetVector(GlassId, Uniform[5]);
        }

        private void AttachRenderer()
        {
            var node = _ctx.Find("water");
            var mf = node != null ? node.GetComponent<MeshFilter>() : null;
            if (mf == null || mf.sharedMesh == null)
            {
                Debug.LogError($"[Civilight] {_ctx.BiomeId}: custom node 'water' (the water mesh) not found; no water.");
                return;
            }
            Renderer = node.GetComponent<MeshRenderer>();
            if (Renderer == null) return;
            node.gameObject.SetActive(true);   // BiomeLoader hides custom standIn=hide nodes
            CivilightMaterialBinder.ConfigureRenderer(Renderer);
            Renderer.shadowCastingMode = ShadowCastingMode.Off;
            Renderer.sharedMaterials = new[] { Material };
            // the top vertices move by the wave height in the vertex shader
            var b = mf.sharedMesh.bounds;
            b.Expand(0.1f);
            mf.sharedMesh.bounds = b;
        }

        /// <summary>Per frame: pushes the live scalars and the engine -> world matrix (the biome root may move).</summary>
        public void Tick()
        {
            if (_disposed || Material == null) return;
            Material.SetVector(DeepId, Uniform[2]);
            Material.SetVector(TintId, Uniform[3]);
            Material.SetVector(FxId, Uniform[4]);
            Material.SetMatrix(EngineToWorldId, _ctx.Frame != null ? _ctx.Frame.EngineToWorld : EngineSpace.EngineToWorld(_ctx.Root));
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            if (Renderer != null) Renderer.gameObject.SetActive(false);
            if (Material != null)
            {
                if (Application.isPlaying) UnityEngine.Object.Destroy(Material);
                else UnityEngine.Object.DestroyImmediate(Material);
            }
            Material = null;
        }
    }
}
