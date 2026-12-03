#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Civilight.Unity.Biomes.Basalt
{
    /// <summary>
    /// Ships the basalt shaders in the player. BasaltBiome and BasaltSurf load Resources templates first (a Resources
    /// material pulls its shader into the build, Shader.Find alone would not):
    ///   Resources/CivilightMaterials/BasaltGlassDepth.mat           Civilight/BasaltGlassDepth
    ///   Resources/CivilightMaterials/Particles/BasaltSpray.mat      Civilight/Particles/BasaltSpray (CivParticleShaderSetup
    ///                                                               also discovers it; this makes the biome self-contained)
    /// Created on editor load and right before every player build (same pattern as CoastWaterShaderSetup). Neither shader
    /// has a keyword: one variant each.
    /// </summary>
    public static class BasaltShaderSetup
    {
        private const string Root = "Assets/Resources/CivilightMaterials";
        private const string ParticlesDir = Root + "/Particles";

        [InitializeOnLoadMethod]
        private static void OnLoad()
        {
            EditorApplication.delayCall += () =>
            {
                if (EditorApplication.isCompiling || EditorApplication.isUpdating) return;
                Ensure(false);
            };
        }

        [MenuItem("Civilight/Basalt/Create shader materials")]
        public static void RunFromMenu() => Ensure(true);

        public static void Ensure(bool log)
        {
            bool changed = false;
            changed |= EnsureOne("Civilight/BasaltGlassDepth", Root, "BasaltGlassDepth", log);
            changed |= EnsureOne("Civilight/Particles/BasaltSpray", ParticlesDir, "BasaltSpray", log);
            if (changed) AssetDatabase.SaveAssets();
        }

        private static bool EnsureOne(string shaderName, string dir, string matName, bool log)
        {
            string path = dir + "/" + matName + ".mat";
            if (AssetDatabase.LoadAssetAtPath<Material>(path) != null) return false;
            var sh = Shader.Find(shaderName);
            if (sh == null)
            {
                if (log) Debug.LogWarning("[Civilight] Shader " + shaderName + " not found.");
                return false;
            }
            EnsureFolders();
            var mat = new Material(sh) { name = matName, enableInstancing = false };
            AssetDatabase.CreateAsset(mat, path);
            if (log) Debug.Log("[Civilight] Created " + path);
            return true;
        }

        private static void EnsureFolders()
        {
            if (!AssetDatabase.IsValidFolder("Assets/Resources")) AssetDatabase.CreateFolder("Assets", "Resources");
            if (!AssetDatabase.IsValidFolder(Root)) AssetDatabase.CreateFolder("Assets/Resources", "CivilightMaterials");
            if (!AssetDatabase.IsValidFolder(ParticlesDir)) AssetDatabase.CreateFolder(Root, "Particles");
        }

        public sealed class PreBuild : IPreprocessBuildWithReport
        {
            public int callbackOrder => -100;
            public void OnPreprocessBuild(BuildReport report) { Ensure(false); AssetDatabase.Refresh(); }
        }
    }
}
#endif
