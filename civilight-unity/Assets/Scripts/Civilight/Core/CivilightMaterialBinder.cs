using System;
using System.Collections.Generic;
using System.Text;
using UnityEngine;
using UnityEngine.Rendering;

namespace Civilight.Unity.Civilight.Core
{
    // ───────────────────────────── glb JSON (only what Civilight reads) ─────────────────────────────

    [Serializable]
    public sealed class GlbDoc
    {
        public GlbNodeJson[] nodes = new GlbNodeJson[0];
        public GlbMaterialJsonV2[] materials = new GlbMaterialJsonV2[0];
        public GlbMeshJsonV2[] meshes = new GlbMeshJsonV2[0];
    }

    [Serializable]
    public sealed class GlbNodeJson
    {
        public string name = "";
        public int mesh = -1;
        public GlbNodeExtras extras = new GlbNodeExtras();
    }

    /// <summary>Node extras (SCHEMA.md "Nodes").</summary>
    [Serializable]
    public sealed class GlbNodeExtras
    {
        public string role = "";
        public string key = "";
        public int itemIndex = -1;
        public bool transmissive;
        public bool visible = true;
        public string animKind = "";
        public string pass = "";
        public string blend = "";
        public string pipeline = "";
        public int drawOrder;
        public string kindGuess = "";
        public string standIn = "";
        public int instanced;
        public string instanceData = "";
        public string source = "";
    }

    [Serializable]
    public sealed class GlbBandJson
    {
        public float[] rgbLinear;
        public float at;
    }

    /// <summary>material.extras: every MATERIAL_DEFAULTS key resolved (linear colours). Initialisers = engine defaults.</summary>
    [Serializable]
    public sealed class GlbMaterialExtrasV2
    {
        public float[] color;
        public float roughness = 0.5f;
        public float roughnessEngine = -1f;
        public float metal;
        public float clearcoat;
        public float clearcoatRoughness = 0.06f;
        public float specular = 1f;
        public float[] emissive;
        public float emissiveStrength = 1f;
        public float[] emissiveHDR;
        public float scatter = 0.5f;
        public float transmission;
        public float ior = 1.45f;
        public float thickness = 1f;
        public float refraction = 1f;
        public float[] attenuationColor;
        public float attenuationDistance = 1f;
        public float dispersion;
        public GlbBandJson[] bands;
        public float bandSoftness = 0.05f;
        public float[] bandRange;
        public bool innerFaces;
        public bool vertexColors = true;
        public bool doubleSided;
        public bool castShadow = true;
        public bool receiveShadow = true;
        public bool water;
    }

    [Serializable]
    public sealed class GlbPbrV2
    {
        public float[] baseColorFactor;
        public float metallicFactor = 1f;
        public float roughnessFactor = 1f;
    }

    [Serializable]
    public sealed class GlbMaterialJsonV2
    {
        public string name = "";
        public bool doubleSided;
        public GlbPbrV2 pbrMetallicRoughness = new GlbPbrV2();
        public float[] emissiveFactor;
        public GlbMaterialExtrasV2 extras;
    }

    [Serializable]
    public sealed class GlbAttributesV2
    {
        public int COLOR_0 = -1;
        public int TEXCOORD_0 = -1;
    }

    [Serializable]
    public sealed class GlbPrimitiveV2
    {
        public GlbAttributesV2 attributes = new GlbAttributesV2();
        public int material = -1;
    }

    [Serializable]
    public sealed class GlbMeshJsonV2
    {
        public GlbPrimitiveV2[] primitives = new GlbPrimitiveV2[0];
    }

    /// <summary>One engine material, resolved exactly as engine.js packMaterial (:1702-1719) packs it.</summary>
    public sealed class CivMaterialDesc
    {
        public string Name = "";
        public Vector3 Base = new Vector3(0.6038f, 0.6038f, 0.6038f);   // linear '#CCCCCC'
        public float Roughness = 0.5f;
        public float Metal;
        public float Clearcoat;
        public float ClearcoatRoughness = 0.06f;
        public float Specular = 1f;
        public Vector3 EmissiveHDR;
        public float Scatter = 0.5f;
        public float Transmission;
        public float Ior = 1.45f;
        public float Thickness = 1f;
        public float Refraction = 1f;
        public Vector3 AttenColor = Vector3.one;
        public float AttenDist = 1f;
        public float Dispersion;
        public Vector4[] Bands = new Vector4[4];
        public Vector4 BandP = new Vector4(0f, 0f, 0f, 1f);
        public bool InnerFaces;
        public bool VertexColors = true;
        public bool DoubleSided;
        public bool CastShadow = true;
        public bool ReceiveShadow = true;

        public bool Transmissive => Transmission > 0f;

        public static CivMaterialDesc FromJson(GlbMaterialJsonV2 m)
        {
            var d = new CivMaterialDesc();
            if (m == null) return d;
            d.Name = m.name ?? "";
            var x = m.extras;
            if (x == null)
            {
                // Not an extractor material: fall back to glTF core.
                var c = m.pbrMetallicRoughness?.baseColorFactor;
                if (c != null && c.Length >= 3) d.Base = new Vector3(c[0], c[1], c[2]);
                if (m.pbrMetallicRoughness != null)
                {
                    d.Metal = m.pbrMetallicRoughness.metallicFactor;
                    d.Roughness = Mathf.Max(0.02f, m.pbrMetallicRoughness.roughnessFactor);
                }
                var e = m.emissiveFactor;
                if (e != null && e.Length >= 3) d.EmissiveHDR = new Vector3(e[0], e[1], e[2]);
                d.DoubleSided = m.doubleSided;
                return d;
            }
            d.Base = EngineSpace.Vec3(x.color, d.Base);
            d.Roughness = Mathf.Max(0.02f, x.roughnessEngine >= 0f ? x.roughnessEngine : x.roughness);
            d.Metal = x.metal;
            d.Clearcoat = x.clearcoat;
            d.ClearcoatRoughness = Mathf.Max(0.02f, x.clearcoatRoughness);
            d.Specular = x.specular;
            if (x.emissiveHDR != null && x.emissiveHDR.Length >= 3) d.EmissiveHDR = EngineSpace.Vec3(x.emissiveHDR);
            else d.EmissiveHDR = EngineSpace.Vec3(x.emissive) * x.emissiveStrength;
            d.Scatter = x.scatter;
            d.Transmission = x.transmission;
            d.Ior = Mathf.Max(1.0001f, x.ior);
            d.Thickness = x.thickness;
            d.Refraction = x.refraction;
            d.AttenColor = EngineSpace.Vec3(x.attenuationColor, Vector3.one);
            d.AttenDist = x.attenuationDistance;
            d.Dispersion = x.dispersion;
            if (x.bands != null && x.bands.Length > 0)
            {
                int n = Mathf.Min(4, x.bands.Length);
                for (int k = 0; k < n; k++)
                {
                    var b = x.bands[k];
                    var rgb = b != null ? EngineSpace.Vec3(b.rgbLinear) : Vector3.zero;
                    d.Bands[k] = new Vector4(rgb.x, rgb.y, rgb.z, b != null ? b.at : (float)k / n);
                }
                float y0 = 0f, y1 = 1f;
                if (x.bandRange != null && x.bandRange.Length >= 2) { y0 = x.bandRange[0]; y1 = x.bandRange[1]; }
                d.BandP = new Vector4(n, x.bandSoftness, y0, y1);
            }
            d.InnerFaces = x.innerFaces;
            d.VertexColors = x.vertexColors;
            d.DoubleSided = x.doubleSided || m.doubleSided;
            d.CastShadow = x.castShadow;
            d.ReceiveShadow = x.receiveShadow;
            return d;
        }
    }

    /// <summary>Per-node Civilight info, added to every glTF node GameObject that has a renderer (BiomeLoader).</summary>
    [DisallowMultipleComponent]
    public sealed class CivilightNode : MonoBehaviour
    {
        public string Role = "";
        public string Key = "";
        public int ItemIndex = -1;
        public bool Transmissive;
        public bool CastShadow = true;
        public string StandIn = "";
        public string Pass = "";
        public string Blend = "";
        public int DrawOrder;
        public string KindGuess = "";
        public int Instanced;
        public string InstanceData = "";
        public string AnimKind = "";
        public int MaterialIndex = -1;
        public Renderer Renderer;
        /// <summary>The Civilight/Standard colour material (transmissive ones are per renderer, for back-to-front queues).</summary>
        public Material MainMaterial;
        /// <summary>innerFaces back-wall material (CivBack), or null.</summary>
        public Material BackMaterial;
    }

    /// <summary>
    /// glb material extras -> Civilight/Standard material properties, keywords, queues and passes (spec 1.4).
    /// Colours are written with SetVector (linear), never SetColor.
    /// </summary>
    public sealed class CivilightMaterialBinder
    {
        public enum Mode { Opaque, Back, Transmissive }

        public const string KeywordBack = "_CIV_BACK";
        public const string KeywordTrans = "_CIV_TRANS";
        public const string ShadowPass = "CivShadow";
        public const string DepthPass = "DepthOnly";
        public const int QueueOpaque = (int)RenderQueue.Geometry;        // 2000
        public const int QueueTransmissive = (int)RenderQueue.Transparent; // 3000..3099 (sorted per camera by BiomeRuntime)

        private static readonly int BaseColorId = Shader.PropertyToID("_BaseColor");
        private static readonly int RoughnessId = Shader.PropertyToID("_Roughness");
        private static readonly int MetalId = Shader.PropertyToID("_Metal");
        private static readonly int ClearcoatId = Shader.PropertyToID("_Clearcoat");
        private static readonly int ClearcoatRoughnessId = Shader.PropertyToID("_ClearcoatRoughness");
        private static readonly int SpecularId = Shader.PropertyToID("_Specular");
        private static readonly int EmissiveHDRId = Shader.PropertyToID("_EmissiveHDR");
        private static readonly int ScatterId = Shader.PropertyToID("_Scatter");
        private static readonly int TransmissionId = Shader.PropertyToID("_Transmission");
        private static readonly int IorId = Shader.PropertyToID("_IOR");
        private static readonly int ThicknessId = Shader.PropertyToID("_Thickness");
        private static readonly int RefractionId = Shader.PropertyToID("_Refraction");
        private static readonly int AttenColorId = Shader.PropertyToID("_AttenColor");
        private static readonly int AttenDistId = Shader.PropertyToID("_AttenDist");
        private static readonly int DispersionId = Shader.PropertyToID("_Dispersion");
        private static readonly int[] BandIds =
        {
            Shader.PropertyToID("_Band0"), Shader.PropertyToID("_Band1"), Shader.PropertyToID("_Band2"), Shader.PropertyToID("_Band3"),
        };
        private static readonly int BandPId = Shader.PropertyToID("_BandP");
        private static readonly int VertexColorMixId = Shader.PropertyToID("_VertexColorMix");
        private static readonly int ReceiveShadowId = Shader.PropertyToID("_ReceiveShadow");
        private static readonly int CullId = Shader.PropertyToID("_Cull");
        private static readonly int ZWriteId = Shader.PropertyToID("_ZWrite");

        private readonly Material _template;

        /// <param name="template">A material using Civilight/Standard (Resources/CivilightMaterials/Standard).</param>
        public CivilightMaterialBinder(Material template)
        {
            _template = template;
        }

        public bool HasTemplate => _template != null;

        // ───────────────────────────── glb JSON ─────────────────────────────

        private const uint MagicGltf = 0x46546C67; // "glTF"
        private const uint ChunkJson = 0x4E4F534A; // "JSON"

        /// <summary>Parses the JSON chunk of a .glb (nodes, materials, meshes). Never null.</summary>
        public static GlbDoc ParseGlb(byte[] glb)
        {
            var empty = new GlbDoc();
            if (glb == null || glb.Length < 20) return empty;
            if (BitConverter.ToUInt32(glb, 0) != MagicGltf) return empty;
            int jsonLength = (int)BitConverter.ToUInt32(glb, 12);
            if (BitConverter.ToUInt32(glb, 16) != ChunkJson || jsonLength <= 0 || 20 + jsonLength > glb.Length) return empty;
            try
            {
                var doc = JsonUtility.FromJson<GlbDoc>(Encoding.UTF8.GetString(glb, 20, jsonLength)) ?? empty;
                doc.nodes ??= new GlbNodeJson[0];
                doc.materials ??= new GlbMaterialJsonV2[0];
                doc.meshes ??= new GlbMeshJsonV2[0];
                return doc;
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[Civilight] glb JSON parse failed: {ex.Message}");
                return empty;
            }
        }

        /// <summary>True when every primitive of glTF mesh <paramref name="meshIndex"/> has COLOR_0.</summary>
        public static bool MeshHasColor(GlbDoc doc, int meshIndex)
        {
            if (doc?.meshes == null || meshIndex < 0 || meshIndex >= doc.meshes.Length) return false;
            var prims = doc.meshes[meshIndex]?.primitives;
            if (prims == null || prims.Length == 0) return false;
            foreach (var p in prims)
                if (p?.attributes == null || p.attributes.COLOR_0 < 0) return false;
            return true;
        }

        // ───────────────────────────── materials ─────────────────────────────

        public Material Create(CivMaterialDesc d, Mode mode, bool meshHasColor = true)
        {
            if (_template == null) return null;
            var m = new Material(_template) { name = string.IsNullOrEmpty(d?.Name) ? "civ" : d.Name };
            Apply(m, d ?? new CivMaterialDesc(), mode, meshHasColor);
            return m;
        }

        /// <summary>Writes every property, keyword, render state, queue and pass toggle for <paramref name="mode"/>.</summary>
        public static void Apply(Material m, CivMaterialDesc d, Mode mode, bool meshHasColor = true)
        {
            if (m == null || d == null) return;
            m.SetVector(BaseColorId, new Vector4(d.Base.x, d.Base.y, d.Base.z, 1f));
            m.SetFloat(RoughnessId, d.Roughness);
            m.SetFloat(MetalId, d.Metal);
            m.SetFloat(ClearcoatId, d.Clearcoat);
            m.SetFloat(ClearcoatRoughnessId, d.ClearcoatRoughness);
            m.SetFloat(SpecularId, d.Specular);
            m.SetVector(EmissiveHDRId, new Vector4(d.EmissiveHDR.x, d.EmissiveHDR.y, d.EmissiveHDR.z, 0f));
            m.SetFloat(ScatterId, d.Scatter);
            m.SetFloat(TransmissionId, d.Transmission);
            m.SetFloat(IorId, d.Ior);
            m.SetFloat(ThicknessId, d.Thickness);
            m.SetFloat(RefractionId, d.Refraction);
            m.SetVector(AttenColorId, new Vector4(d.AttenColor.x, d.AttenColor.y, d.AttenColor.z, 0f));
            m.SetFloat(AttenDistId, d.AttenDist);
            m.SetFloat(DispersionId, d.Dispersion);
            for (int k = 0; k < 4; k++) m.SetVector(BandIds[k], d.Bands[k]);
            m.SetVector(BandPId, d.BandP);
            m.SetFloat(VertexColorMixId, d.VertexColors && meshHasColor ? 1f : 0f);
            m.SetFloat(ReceiveShadowId, d.ReceiveShadow ? 1f : 0f);
            SetMode(m, mode, d.DoubleSided, d.CastShadow);
        }

        public static void SetMode(Material m, Mode mode, bool doubleSided, bool castShadow)
        {
            m.DisableKeyword(KeywordBack);
            m.DisableKeyword(KeywordTrans);
            switch (mode)
            {
                case Mode.Back:
                    // fs_back: pipeline 'transBack' cullMode front, depth write, opaque pass.
                    m.EnableKeyword(KeywordBack);
                    m.SetFloat(CullId, (float)CullMode.Front);
                    m.SetFloat(ZWriteId, 1f);
                    m.SetOverrideTag("RenderType", "Opaque");
                    m.renderQueue = QueueOpaque;
                    m.SetShaderPassEnabled(ShadowPass, false);   // the transmissive item casts into map B through its main material
                    m.SetShaderPassEnabled(DepthPass, true);
                    break;
                case Mode.Transmissive:
                    m.EnableKeyword(KeywordTrans);
                    m.SetFloat(CullId, doubleSided ? (float)CullMode.Off : (float)CullMode.Back);
                    m.SetFloat(ZWriteId, 0f);
                    m.SetOverrideTag("RenderType", "Transparent");
                    m.renderQueue = QueueTransmissive;
                    m.SetShaderPassEnabled(ShadowPass, castShadow);
                    m.SetShaderPassEnabled(DepthPass, false);
                    break;
                default:
                    m.SetFloat(CullId, doubleSided ? (float)CullMode.Off : (float)CullMode.Back);
                    m.SetFloat(ZWriteId, 1f);
                    m.SetOverrideTag("RenderType", "Opaque");
                    m.renderQueue = QueueOpaque;
                    m.SetShaderPassEnabled(ShadowPass, castShadow);
                    m.SetShaderPassEnabled(DepthPass, true);
                    break;
            }
        }

        /// <summary>Renderer flags: no URP lighting features (Civilight shades everything from its own globals).</summary>
        public static void ConfigureRenderer(Renderer r)
        {
            if (r == null) return;
            r.shadowCastingMode = ShadowCastingMode.Off;   // URP shadow casters are not used (Civilight CivShadow pass instead)
            r.receiveShadows = false;
            r.lightProbeUsage = LightProbeUsage.Off;
            r.reflectionProbeUsage = ReflectionProbeUsage.Off;
            r.allowOcclusionWhenDynamic = false;
        }

        /// <summary>
        /// Binds one node renderer: opaque Standard, or (transmission &gt; 0) a per-renderer transmissive material plus,
        /// for innerFaces &amp;&amp; !doubleSided, the shared back-wall material as a second material on the same submesh.
        /// </summary>
        public void BindRenderer(Renderer r, CivilightNode node, CivMaterialDesc d, bool meshHasColor,
            Dictionary<string, Material> sharedCache)
        {
            if (r == null || d == null || _template == null) return;
            ConfigureRenderer(r);
            bool trans = d.Transmissive && node != null && node.Role != "custom";
            string vc = d.VertexColors && meshHasColor ? "c" : "n";
            if (!trans)
            {
                var key = $"o:{node?.MaterialIndex ?? -1}:{d.Name}:{vc}";
                if (!sharedCache.TryGetValue(key, out var mat) || mat == null)
                {
                    mat = Create(d, Mode.Opaque, meshHasColor);
                    sharedCache[key] = mat;
                }
                r.sharedMaterials = new[] { mat };
                if (node != null) { node.MainMaterial = mat; node.BackMaterial = null; }
                return;
            }
            var tm = Create(d, Mode.Transmissive, meshHasColor);
            Material back = null;
            if (d.InnerFaces && !d.DoubleSided)
            {
                var key = $"b:{node.MaterialIndex}:{d.Name}:{vc}";
                if (!sharedCache.TryGetValue(key, out back) || back == null)
                {
                    back = Create(d, Mode.Back, meshHasColor);
                    sharedCache[key] = back;
                }
            }
            r.sharedMaterials = back != null ? new[] { tm, back } : new[] { tm };
            node.MainMaterial = tm;
            node.BackMaterial = back;
        }
    }
}
