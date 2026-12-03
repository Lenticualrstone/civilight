using System;
using UnityEngine;
using UnityEngine.Rendering;
using global::Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Biomes.Resort
{
    /// <summary>RESORT_DIMS (resort.js:34-43) as read from scene.json "dims" (SceneMetaV2 leaves it out).</summary>
    [Serializable]
    public sealed class ResortDims
    {
        [Serializable]
        public sealed class Slab
        {
            public double width = 2.3;
            public double depth = 2.3;
            public double radius = 0.24;
        }

        [Serializable]
        public sealed class Pool
        {
            public double x0 = -0.62, x1 = 0.20, z0 = -0.47, z1 = -0.215, depth = 0.07, drop = 0.002, tile = 0.034;
        }

        public Slab slab = new Slab();
        public double @base = 0.012;
        public double level = 0.34;
        public double terrace = 0.50;
        public Pool pool = new Pool();
        public int n = 160;

        [Serializable]
        private sealed class Wrapper { public ResortDims dims; }

        public static ResortDims Load(string biomeId)
        {
            try
            {
                var ta = Resources.Load<TextAsset>($"Biomes/{biomeId}/scene");
                if (ta != null)
                {
                    var w = JsonUtility.FromJson<Wrapper>(ta.text);
                    if (w != null && w.dims != null && w.dims.slab != null && w.dims.pool != null && w.dims.n > 0 && w.dims.slab.width > 0)
                        return w.dims;
                }
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[Civilight] {biomeId}: scene.json dims unreadable ({ex.Message}); using RESORT_DIMS.");
            }
            return new ResortDims();
        }
    }

    /// <summary>
    /// The resort's water: sea top, glass sides and the infinity pool surface, one mesh (glb custom:water), one material
    /// (Civilight/ResortWater), one uniform block (resort.js ResortW, 9 x float4 = the sidecar "resort-water").
    /// No sim: everything moves from the frame time inside the shader (resort.js "water animates from frame time on the GPU").
    /// </summary>
    public sealed class ResortWater : IDisposable
    {
        public const string ShaderName = "Civilight/ResortWater";
        public const string MaterialResource = "CivilightMaterials/ResortWater";
        public const string SidecarEntry = "resort-water";
        public const string MeshKey = "water";
        /// <summary>Spec 1.7: onTransparent draws at 3100+ in hook order (the resort has one).</summary>
        public const int Queue = 3100;

        private static readonly int DimsId = Shader.PropertyToID("_RDims");
        private static readonly int OriginId = Shader.PropertyToID("_ROrigin");
        private static readonly int PoolId = Shader.PropertyToID("_RPool");
        private static readonly int PoolYId = Shader.PropertyToID("_RPoolY");
        private static readonly int DeepId = Shader.PropertyToID("_RDeep");
        private static readonly int ShallowId = Shader.PropertyToID("_RShallow");
        private static readonly int PoolCId = Shader.PropertyToID("_RPoolC");
        private static readonly int SwellId = Shader.PropertyToID("_RSwell");
        private static readonly int FoamId = Shader.PropertyToID("_RFoam");
        private static readonly int DbgId = Shader.PropertyToID("_RDbg");
        private static readonly int EngineToWorldId = Shader.PropertyToID("_REngineToWorld");

        /// <summary>ResortW as uploaded: dims, origin, pool, poolY, deep, shallow, poolC, swell, foamC (debug is separate).</summary>
        public readonly Vector4[] Uniform = new Vector4[9];
        public Material Material { get; private set; }
        public Renderer Renderer { get; private set; }

        private BiomeContext _ctx;
        private bool _disposed;

        /// <summary>Overrides are NaN when the viewer param is absent (keep the sidecar / web default).</summary>
        public static ResortWater Create(BiomeContext ctx, float absorption, float refraction, float caustics, float swell)
        {
            if (ctx == null) return null;
            var w = new ResortWater { _ctx = ctx };
            w.BuildUniform(ctx.Data != null ? ctx.Data.Floats(SidecarEntry) : null);
            if (!float.IsNaN(absorption)) w.Uniform[4].w = absorption;   // deep.w
            if (!float.IsNaN(refraction)) w.Uniform[5].w = refraction;   // shallow.w
            if (!float.IsNaN(caustics)) w.Uniform[8].w = caustics;       // foamC.w
            if (!float.IsNaN(swell)) w.Uniform[7].z = swell;             // swell.z

            w.Material = CreateMaterial();
            if (w.Material == null)
            {
                Debug.LogError($"[Civilight] {ctx.BiomeId}: shader '{ShaderName}' is not in the build (Resources/{MaterialResource}.mat is created by " +
                               "ResortWaterShaderSetup on editor load / pre-build). The water is not drawn.");
            }
            else
            {
                w.Material.name = $"{ctx.BiomeId}-water";
                w.Material.renderQueue = Queue;
                w.ApplyUniform();
            }
            w.AttachRenderer();
            w.UpdateRootMatrix();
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

        /// <summary>The sidecar block when shipped, else resort.js:673-690 rebuilt from scene.json dims + palette.</summary>
        private void BuildUniform(float[] sidecar)
        {
            if (sidecar != null && sidecar.Length >= 36)
            {
                for (int k = 0; k < 9; k++)
                    Uniform[k] = new Vector4(sidecar[k * 4], sidecar[k * 4 + 1], sidecar[k * 4 + 2], sidecar[k * 4 + 3]);
                return;
            }
            Debug.LogWarning("[Civilight] resort: no resort-water sidecar; water uniform rebuilt from scene.json dims and palette.");
            var d = ResortDims.Load(_ctx.BiomeId);
            double hw = d.slab.width / 2.0, hd = d.slab.depth / 2.0, dx = d.slab.width / d.n, dz = d.slab.depth / d.n;
            // makeLayout (resort.js:120-126): the pool rect snapped to the terrain grid (JS Math.round = floor(x + 0.5))
            double x0 = -hw + Math.Floor((d.pool.x0 + hw) / dx + 0.5) * dx;
            double x1 = -hw + Math.Floor((d.pool.x1 + hw) / dx + 0.5) * dx;
            double z0 = -hd + Math.Floor((d.pool.z0 + hd) / dz + 0.5) * dz;
            double z1 = -hd + Math.Floor((d.pool.z1 + hd) / dz + 0.5) * dz;

            Vector3 deep = new Vector3(0.025187f, 0.254152f, 0.527115f);       // RESORT_PALETTE.water / shallow / pool / foam
            Vector3 shallow = new Vector3(0.056128f, 0.386429f, 0.502886f);
            Vector3 poolC = new Vector3(0.046665f, 0.450786f, 0.584078f);
            Vector3 foam = new Vector3(0.904661f, 0.887923f, 0.838799f);
            var entries = _ctx.Meta?.palette?.entries;
            if (entries != null)
            {
                foreach (var e in entries)
                {
                    if (e == null || e.linear == null || e.linear.Length < 3) continue;
                    var c = new Vector3(e.linear[0], e.linear[1], e.linear[2]);
                    if (e.key == "water") deep = c;
                    else if (e.key == "shallow") shallow = c;
                    else if (e.key == "pool") poolC = c;
                    else if (e.key == "foam") foam = c;
                }
            }
            Uniform[0] = new Vector4((float)hw, (float)hd, (float)d.slab.radius, (float)d.pool.tile);
            Uniform[1] = new Vector4(0f, (float)d.@base, 0f, (float)(d.@base + d.level));
            Uniform[2] = new Vector4((float)x0, (float)z0, (float)x1, (float)z1);
            Uniform[3] = new Vector4((float)(d.@base + d.terrace - d.pool.drop), (float)(d.@base + d.terrace - d.pool.depth), 0f, 0f);
            Uniform[4] = new Vector4(deep.x, deep.y, deep.z, 1.9f);
            Uniform[5] = new Vector4(shallow.x, shallow.y, shallow.z, 1.0f);
            Uniform[6] = new Vector4(poolC.x, poolC.y, poolC.z, 0.9f);
            Uniform[7] = new Vector4(-0.4472136f, -0.8944272f, 0.0025f, 0.8f);   // normalize(-0.45, 0, -0.9) x, z
            Uniform[8] = new Vector4(foam.x, foam.y, foam.z, 1.1f);
        }

        /// <summary>Pushes <see cref="Uniform"/> to the material (call after changing it).</summary>
        public void ApplyUniform()
        {
            if (Material == null) return;
            Material.SetVector(DimsId, Uniform[0]);
            Material.SetVector(OriginId, Uniform[1]);
            Material.SetVector(PoolId, Uniform[2]);
            Material.SetVector(PoolYId, Uniform[3]);
            Material.SetVector(DeepId, Uniform[4]);
            Material.SetVector(ShallowId, Uniform[5]);
            Material.SetVector(PoolCId, Uniform[6]);
            Material.SetVector(SwellId, Uniform[7]);
            Material.SetVector(FoamId, Uniform[8]);
        }

        /// <summary>Shader debug view: 0 off, 2 bg, 3 floor pos, 4 T, 5 refl, 6 spec, 7 scat, 8 N, 9 (sh, fr, nv); NaN probes magenta.</summary>
        public void SetDebugView(int k)
        {
            if (Material != null) Material.SetVector(DbgId, new Vector4(k, 0f, 0f, 0f));
        }

        private void AttachRenderer()
        {
            var node = _ctx.Find(MeshKey);
            var mf = node != null ? node.GetComponent<MeshFilter>() : null;
            if (mf == null || mf.sharedMesh == null)
            {
                Debug.LogError($"[Civilight] {_ctx.BiomeId}: glb node 'custom:{MeshKey}' not found; the sea and the pool are not drawn.");
                return;
            }
            Renderer = node.GetComponent<MeshRenderer>();
            node.gameObject.SetActive(true);   // BiomeLoader hides custom standIn=hide nodes (the biome script draws them)
            if (Renderer == null) return;
            CivilightMaterialBinder.ConfigureRenderer(Renderer);
            Renderer.shadowCastingMode = ShadowCastingMode.Off;
            if (Material != null) Renderer.sharedMaterials = new[] { Material };
            // The vertex stage lifts the sea by the swell (a few millimetres): widen the culling bounds a little.
            var bnd = mf.sharedMesh.bounds;
            bnd.Expand(new Vector3(0f, 0.1f, 0f));
            mf.sharedMesh.bounds = bnd;
        }

        /// <summary>The biome root may move in a grid stage: keep the engine -> world matrix current.</summary>
        public void UpdateRootMatrix()
        {
            if (_disposed || Material == null) return;
            Material.SetMatrix(EngineToWorldId, _ctx.Frame != null ? _ctx.Frame.EngineToWorld : EngineSpace.EngineToWorld(_ctx.Root));
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            if (Material != null)
            {
                if (Application.isPlaying) UnityEngine.Object.Destroy(Material);
                else UnityEngine.Object.DestroyImmediate(Material);
                Material = null;
            }
            _ctx = null;
        }
    }
}
