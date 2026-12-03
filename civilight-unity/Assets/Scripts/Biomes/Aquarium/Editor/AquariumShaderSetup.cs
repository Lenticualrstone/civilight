#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Civilight.Unity.Biomes.Aquarium
{
    /// <summary>
    /// Ships the aquarium's shaders in the player. A shader that is only used at runtime is stripped unless a Resources
    /// material references it, so this creates (editor load and right before every player build, like CoastWaterShaderSetup):
    ///   Resources/CivilightMaterials/AquariumWater.mat   Civilight/AquariumWater
    ///   Resources/CivilightMaterials/AquariumKelp.mat    Civilight/AquariumKelp
    ///   Resources/CivilightMaterials/Fish.mat            Civilight/Fish, enableInstancing = true
    /// The Fish material is the template FishRenderer clones (FishRenderer.ResourceName). It was missing from the last CI
    /// build, so the instanced fish had no shader in the player. It needs enableInstancing, otherwise the
    /// multi_compile_instancing variant that Graphics.RenderMeshInstanced uses is stripped; an existing Fish.mat without
    /// it is fixed up. Existing materials are otherwise left alone.
    /// </summary>
    public static class AquariumShaderSetup
    {
        private const string WaterShader = "Civilight/AquariumWater";
        private const string KelpShader = "Civilight/AquariumKelp";
        private const string FishShader = "Civilight/Fish";
        private const string Dir = "Assets/Resources/CivilightMaterials/";

        [InitializeOnLoadMethod]
        private static void OnLoad()
        {
            EditorApplication.delayCall += () =>
            {
                if (EditorApplication.isCompiling || EditorApplication.isUpdating) return;
                Ensure(false);
            };
        }

        [MenuItem("Civilight/Aquarium/Create water, kelp and fish materials")]
        public static void RunFromMenu() => Ensure(true);

        public static void Ensure(bool log)
        {
            bool dirty = false;
            dirty |= EnsureMaterial("AquariumWater", WaterShader, false, log);
            dirty |= EnsureMaterial("AquariumKelp", KelpShader, false, log);
            dirty |= EnsureMaterial("Fish", FishShader, true, log);
            if (dirty) AssetDatabase.SaveAssets();
        }

        private static bool EnsureMaterial(string name, string shaderName, bool instancing, bool log)
        {
            string path = Dir + name + ".mat";
            var existing = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (existing != null)
            {
                if (instancing && existing.shader != null && existing.shader.name == shaderName && !existing.enableInstancing)
                {
                    existing.enableInstancing = true;
                    EditorUtility.SetDirty(existing);
                    if (log) Debug.Log("[Civilight] Enabled GPU instancing on " + path);
                    return true;
                }
                return false;
            }
            var sh = Shader.Find(shaderName);
            if (sh == null)
            {
                if (log) Debug.LogWarning("[Civilight] Shader " + shaderName + " not found.");
                return false;
            }
            if (!AssetDatabase.IsValidFolder("Assets/Resources")) AssetDatabase.CreateFolder("Assets", "Resources");
            if (!AssetDatabase.IsValidFolder("Assets/Resources/CivilightMaterials")) AssetDatabase.CreateFolder("Assets/Resources", "CivilightMaterials");
            var mat = new Material(sh) { name = name, enableInstancing = instancing };
            AssetDatabase.CreateAsset(mat, path);
            if (log) Debug.Log("[Civilight] Created " + path);
            return true;
        }

        public sealed class PreBuild : IPreprocessBuildWithReport
        {
            public int callbackOrder => -100;
            public void OnPreprocessBuild(BuildReport report) { Ensure(false); AssetDatabase.Refresh(); }
        }
    }
}
#endif
