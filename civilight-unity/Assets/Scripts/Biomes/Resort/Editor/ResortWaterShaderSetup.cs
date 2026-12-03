#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Civilight.Unity.Biomes.Resort
{
    /// <summary>
    /// Ships Civilight/ResortWater in the player: ResortWater loads Resources/CivilightMaterials/ResortWater.mat (a Resources
    /// material pulls the shader into the build; Shader.Find alone would not). Created on editor load and right before every
    /// player build, so CI needs no extra step (same pattern as CoastWaterShaderSetup).
    /// </summary>
    public static class ResortWaterShaderSetup
    {
        private const string Path = "Assets/Resources/" + ResortWater.MaterialResource + ".mat";

        [InitializeOnLoadMethod]
        private static void OnLoad()
        {
            EditorApplication.delayCall += () =>
            {
                if (EditorApplication.isCompiling || EditorApplication.isUpdating) return;
                Ensure(false);
            };
        }

        [MenuItem("Civilight/Water/Create resort water material")]
        public static void RunFromMenu() => Ensure(true);

        public static void Ensure(bool log)
        {
            if (AssetDatabase.LoadAssetAtPath<Material>(Path) != null) return;
            var sh = Shader.Find(ResortWater.ShaderName);
            if (sh == null) { if (log) Debug.LogWarning("[Civilight] Shader " + ResortWater.ShaderName + " not found."); return; }
            if (!AssetDatabase.IsValidFolder("Assets/Resources")) AssetDatabase.CreateFolder("Assets", "Resources");
            if (!AssetDatabase.IsValidFolder("Assets/Resources/CivilightMaterials")) AssetDatabase.CreateFolder("Assets/Resources", "CivilightMaterials");
            var mat = new Material(sh) { name = "ResortWater", enableInstancing = false };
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
