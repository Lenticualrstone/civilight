#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Civilight.Unity.Biomes.Mountains
{
    /// <summary>
    /// Ships Civilight/MountainMist in the player: MountainsBiome loads Resources/CivilightMaterials/MountainMist.mat (a
    /// Resources material pulls the shader into the build; Shader.Find alone would not). Created on editor load and right
    /// before every player build (same pattern as CoastWaterShaderSetup).
    /// </summary>
    public static class MountainMistShaderSetup
    {
        private const string Path = "Assets/Resources/" + MountainsBiome.MaterialResource + ".mat";

        [InitializeOnLoadMethod]
        private static void OnLoad()
        {
            EditorApplication.delayCall += () =>
            {
                if (EditorApplication.isCompiling || EditorApplication.isUpdating) return;
                Ensure(false);
            };
        }

        [MenuItem("Civilight/Mountains/Create mist material")]
        public static void RunFromMenu() => Ensure(true);

        public static void Ensure(bool log)
        {
            if (AssetDatabase.LoadAssetAtPath<Material>(Path) != null) return;
            var sh = Shader.Find(MountainsBiome.ShaderName);
            if (sh == null) { if (log) Debug.LogWarning("[Civilight] Shader " + MountainsBiome.ShaderName + " not found."); return; }
            if (!AssetDatabase.IsValidFolder("Assets/Resources")) AssetDatabase.CreateFolder("Assets", "Resources");
            if (!AssetDatabase.IsValidFolder("Assets/Resources/CivilightMaterials")) AssetDatabase.CreateFolder("Assets/Resources", "CivilightMaterials");
            var mat = new Material(sh) { name = "MountainMist", enableInstancing = false };
            AssetDatabase.CreateAsset(mat, Path);
            AssetDatabase.SaveAssets();
            if (log) Debug.Log("[Civilight] Created " + Path);
        }

        public sealed class PreBuild : IPreprocessBuildWithReport
        {
            public int callbackOrder => -100;
            public void OnPreprocessBuild(BuildReport report) { Ensure(false); AssetDatabase.Refresh(); }
        }
    }
}
#endif
