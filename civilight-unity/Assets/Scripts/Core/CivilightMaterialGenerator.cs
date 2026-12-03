using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Civilight.Unity.Core
{
    /// <summary>The Civilight template materials under Resources/CivilightMaterials (created by CivilightProjectSetup).</summary>
    public sealed class CivilightMaterialSet
    {
        public UnityEngine.Material Opaque;
        public UnityEngine.Material Glass;
        public UnityEngine.Material Water;
        public UnityEngine.Material ShadowCatcher;
        public UnityEngine.Material Backdrop;

        public static CivilightMaterialSet Load()
        {
            var set = new CivilightMaterialSet
            {
                Opaque = Resources.Load<UnityEngine.Material>("CivilightMaterials/BlockOpaque"),
                Glass = Resources.Load<UnityEngine.Material>("CivilightMaterials/CrystalGlass"),
                Water = Resources.Load<UnityEngine.Material>("CivilightMaterials/StylizedWater"),
                ShadowCatcher = Resources.Load<UnityEngine.Material>("CivilightMaterials/ShadowCatcher"),
                Backdrop = Resources.Load<UnityEngine.Material>("CivilightMaterials/Backdrop"),
            };
            if (set.Opaque == null) Debug.LogError("[Civilight] Resources/CivilightMaterials/BlockOpaque missing (run Civilight › Set Up Project).");
            if (set.Glass == null) Debug.LogWarning("[Civilight] Resources/CivilightMaterials/CrystalGlass missing.");
            if (set.Water == null) Debug.LogWarning("[Civilight] Resources/CivilightMaterials/StylizedWater missing.");
            if (set.ShadowCatcher == null) Debug.LogWarning("[Civilight] Resources/CivilightMaterials/ShadowCatcher missing.");
            if (set.Backdrop == null) Debug.LogWarning("[Civilight] Resources/CivilightMaterials/Backdrop missing.");
            return set;
        }
    }

    /// <summary>
    /// glTFast material generator that never touches glTFast's own shaders (they are not in the player build):
    /// every glTF material becomes a clone of a Civilight template, filled from the glb's own JSON (looked up by
    /// material name, which the extractor makes unique as "&lt;role&gt;_&lt;index&gt;").
    /// </summary>
    public sealed class CivilightMaterialGenerator : GLTFast.Materials.IMaterialGenerator
    {
        private static readonly int BaseColorId = Shader.PropertyToID("_BaseColor");
        private static readonly int UseVertexColorId = Shader.PropertyToID("_UseVertexColor");
        private static readonly int RoughnessId = Shader.PropertyToID("_Roughness");
        private static readonly int MetallicId = Shader.PropertyToID("_Metallic");
        private static readonly int EmissionColorId = Shader.PropertyToID("_EmissionColor");
        private static readonly int EmissionStrengthId = Shader.PropertyToID("_EmissionStrength");
        private static readonly int GrainStrengthId = Shader.PropertyToID("_GrainStrength");
        private static readonly int ReceiveShadowsId = Shader.PropertyToID("_ReceiveShadows");
        private static readonly int CullId = Shader.PropertyToID("_Cull");
        private static readonly int TransmissionId = Shader.PropertyToID("_Transmission");
        private static readonly int IorId = Shader.PropertyToID("_IOR");

        private readonly CivilightMaterialSet _templates;
        private readonly Dictionary<string, GlbMaterialInfo> _byName;
        private readonly bool _lowDetail;
        private readonly Dictionary<UnityEngine.Material, GlbMaterialInfo> _generated = new Dictionary<UnityEngine.Material, GlbMaterialInfo>();

        public CivilightMaterialGenerator(CivilightMaterialSet templates, Dictionary<string, GlbMaterialInfo> byName, bool lowDetail)
        {
            _templates = templates;
            _byName = byName ?? new Dictionary<string, GlbMaterialInfo>();
            _lowDetail = lowDetail;
        }

        /// <summary>The glb info a generated material came from (null for materials this generator did not make).</summary>
        public GlbMaterialInfo InfoOf(UnityEngine.Material m)
        {
            if (m == null) return null;
            return _generated.TryGetValue(m, out var info) ? info : null;
        }

        public UnityEngine.Material GetDefaultMaterial(bool pointsSupport = false)
        {
            return MakeOpaque(new GlbMaterialInfo { Name = "default", HasVertexColor = true });
        }

        public UnityEngine.Material GenerateMaterial(
            GLTFast.Schema.MaterialBase gltfMaterial,
            GLTFast.IGltfReadable gltf,
            bool pointsSupport = false)
        {
            var name = gltfMaterial != null ? gltfMaterial.name : null;
            GlbMaterialInfo info = null;
            if (!string.IsNullOrEmpty(name)) _byName.TryGetValue(name, out info);
            if (info == null) info = new GlbMaterialInfo { Name = name ?? "unnamed", HasVertexColor = true };

            UnityEngine.Material m;
            if (info.Water && _templates.Water != null) m = MakeWater(info);
            else if (info.IsGlass && _templates.Glass != null) m = MakeGlass(info);
            else m = MakeOpaque(info);
            return m;
        }

        public void SetLogger(GLTFast.Logging.ICodeLogger logger)
        {
            // Civilight logs through Debug.Log; nothing to keep.
        }

        private UnityEngine.Material MakeOpaque(GlbMaterialInfo info)
        {
            if (_templates.Opaque == null) return null;
            var m = new UnityEngine.Material(_templates.Opaque) { name = info.Name };
            // glTF factors are linear; Material.SetColor expects sRGB and linearises in a Linear project.
            m.SetColor(BaseColorId, info.BaseColorLinear.gamma);
            m.SetFloat(UseVertexColorId, info.HasVertexColor ? 1f : 0f);
            m.SetFloat(RoughnessId, info.Roughness);
            m.SetFloat(MetallicId, info.Metallic);
            m.SetColor(EmissionColorId, info.EmissiveLinear.gamma);
            m.SetFloat(EmissionStrengthId, info.EmissiveStrength);
            m.SetFloat(GrainStrengthId, _lowDetail ? 0f : 0.04f);
            m.SetFloat(ReceiveShadowsId, info.ReceiveShadow ? 1f : 0f);
            m.SetFloat(CullId, info.DoubleSided ? (float)CullMode.Off : (float)CullMode.Back);
            _generated[m] = info;
            return m;
        }

        private UnityEngine.Material MakeGlass(GlbMaterialInfo info)
        {
            var m = new UnityEngine.Material(_templates.Glass) { name = info.Name };
            var c = info.BaseColorLinear;
            m.SetColor(BaseColorId, new Color(c.r, c.g, c.b, 1f).gamma);
            m.SetFloat(UseVertexColorId, info.HasVertexColor ? 1f : 0f);
            m.SetFloat(TransmissionId, info.Transmission > 0f ? info.Transmission : 0.85f);
            m.SetFloat(IorId, info.Ior);
            m.SetFloat(RoughnessId, info.Roughness);
            m.SetColor(EmissionColorId, info.EmissiveLinear.gamma);
            m.SetFloat(EmissionStrengthId, info.EmissiveStrength);
            m.SetFloat(CullId, info.DoubleSided ? (float)CullMode.Off : (float)CullMode.Back);
            _generated[m] = info;
            return m;
        }

        private UnityEngine.Material MakeWater(GlbMaterialInfo info)
        {
            var m = new UnityEngine.Material(_templates.Water) { name = info.Name };
            _generated[m] = info;
            return m;
        }
    }
}
