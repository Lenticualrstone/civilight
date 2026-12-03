using System;
using System.Collections.Generic;
using System.Text;
using UnityEngine;

namespace Civilight.Unity.Core
{
    // Minimal views of the glTF JSON chunk the Civilight extractor writes (tools/scene-extractor). JsonUtility
    // ignores everything not declared here and keeps field initialisers for missing keys.

    [Serializable]
    public sealed class GlbPbr
    {
        public float[] baseColorFactor;
        public float metallicFactor = 1f;
        public float roughnessFactor = 1f;
    }

    [Serializable]
    public sealed class GlbExtras
    {
        public float transmission;
        public float ior = 1.45f;
        public float clearcoat;
        public float emissiveStrength = 1f;
        public bool castShadow = true;
        public bool receiveShadow = true;
        public bool vertexColors = true;
        public bool water;
    }

    [Serializable]
    public sealed class GlbMaterialJson
    {
        public string name;
        public GlbPbr pbrMetallicRoughness;
        public float[] emissiveFactor;
        public string alphaMode;
        public bool doubleSided;
        public GlbExtras extras;
    }

    [Serializable]
    public sealed class GlbAttributesJson
    {
        public int COLOR_0 = -1;
    }

    [Serializable]
    public sealed class GlbPrimitiveJson
    {
        public GlbAttributesJson attributes;
        public int material = -1;
    }

    [Serializable]
    public sealed class GlbMeshJson
    {
        public GlbPrimitiveJson[] primitives;
    }

    [Serializable]
    public sealed class GlbRootJson
    {
        public GlbMaterialJson[] materials;
        public GlbMeshJson[] meshes;
    }

    /// <summary>One glb material as the Civilight shaders need it (factors are linear, as in glTF).</summary>
    public sealed class GlbMaterialInfo
    {
        public int Index;
        public string Name;
        public Color BaseColorLinear = Color.white;
        public float Metallic;
        public float Roughness = 0.5f;
        public Color EmissiveLinear = Color.black;
        public float EmissiveStrength = 1f;
        public bool Blend;
        public bool DoubleSided;
        public float Transmission;
        public float Ior = 1.45f;
        public bool Water;
        public bool CastShadow = true;
        public bool ReceiveShadow = true;
        public bool HasVertexColor;

        public bool IsGlass => Transmission > 0f || (Blend && !Water);
    }

    /// <summary>
    /// Parses the JSON chunk of a .glb (header: magic, version, length; chunk 0: length, type 'JSON', bytes) so
    /// material extras glTFast does not expose (transmission, ior, emissiveStrength, castShadow, water…) are
    /// known per material name.
    /// </summary>
    public static class GlbMaterialTable
    {
        private const uint MagicGltf = 0x46546C67; // "glTF"
        private const uint ChunkJson = 0x4E4F534A; // "JSON"

        public static Dictionary<string, GlbMaterialInfo> Parse(byte[] glb)
        {
            var table = new Dictionary<string, GlbMaterialInfo>(StringComparer.Ordinal);
            if (glb == null || glb.Length < 20) return table;
            if (BitConverter.ToUInt32(glb, 0) != MagicGltf) return table;
            int jsonLength = (int)BitConverter.ToUInt32(glb, 12);
            if (BitConverter.ToUInt32(glb, 16) != ChunkJson || jsonLength <= 0 || 20 + jsonLength > glb.Length) return table;

            GlbRootJson root;
            try
            {
                root = JsonUtility.FromJson<GlbRootJson>(Encoding.UTF8.GetString(glb, 20, jsonLength));
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[Civilight] glb JSON parse failed: {ex.Message}");
                return table;
            }
            if (root?.materials == null) return table;

            var hasColor = new bool[root.materials.Length];
            if (root.meshes != null)
            {
                foreach (var mesh in root.meshes)
                {
                    if (mesh?.primitives == null) continue;
                    foreach (var prim in mesh.primitives)
                    {
                        if (prim == null || prim.material < 0 || prim.material >= hasColor.Length) continue;
                        if (prim.attributes != null && prim.attributes.COLOR_0 >= 0) hasColor[prim.material] = true;
                    }
                }
            }

            for (int i = 0; i < root.materials.Length; i++)
            {
                var m = root.materials[i];
                if (m == null) continue;
                var info = new GlbMaterialInfo { Index = i, Name = string.IsNullOrEmpty(m.name) ? $"mat_{i}" : m.name };
                var pbr = m.pbrMetallicRoughness;
                if (pbr != null)
                {
                    var c = pbr.baseColorFactor;
                    if (c != null && c.Length >= 3) info.BaseColorLinear = new Color(c[0], c[1], c[2], c.Length >= 4 ? c[3] : 1f);
                    info.Metallic = Mathf.Clamp01(pbr.metallicFactor);
                    info.Roughness = Mathf.Clamp(pbr.roughnessFactor, 0.02f, 1f);
                }
                var e = m.emissiveFactor;
                if (e != null && e.Length >= 3) info.EmissiveLinear = new Color(e[0], e[1], e[2], 1f);
                info.Blend = string.Equals(m.alphaMode, "BLEND", StringComparison.OrdinalIgnoreCase);
                info.DoubleSided = m.doubleSided;
                var x = m.extras;
                if (x != null)
                {
                    info.Transmission = Mathf.Clamp01(x.transmission);
                    info.Ior = Mathf.Max(1.0001f, x.ior);
                    info.EmissiveStrength = Mathf.Max(0f, x.emissiveStrength);
                    info.CastShadow = x.castShadow;
                    info.ReceiveShadow = x.receiveShadow;
                    info.Water = x.water;
                }
                info.HasVertexColor = hasColor[i] && (x == null || x.vertexColors);
                table[info.Name] = info;
            }
            return table;
        }
    }
}
