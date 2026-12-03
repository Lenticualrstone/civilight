#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Civilight.Unity.Biomes.River
{
    /// <summary>
    /// Ships Civilight/RiverWater in the player: RiverWaterSurface loads Resources/CivilightMaterials/RiverWater.mat (a
    /// Resources material pulls the shader into the build; Shader.Find alone would not). Created on editor load and
    /// right before every player build (same pattern as CoastWaterShaderSetup). Rainforest uses the same material.
    /// </summary>
    public static class RiverWaterShaderSetup
    {
        private const string Path = "Assets/Resources/" + RiverWaterSurface.MaterialResource + ".mat";

        [InitializeOnLoadMethod]
        private static void OnLoad()
        {
            EditorApplication.delayCall += () =>
            {
                if (EditorApplication.isCompiling || EditorApplication.isUpdating) return;
                Ensure(false);
            };
        }

        [MenuItem("Civilight/Water/Create river water material")]
        public static void RunFromMenu() => Ensure(true);

        public static void Ensure(bool log)
        {
            if (AssetDatabase.LoadAssetAtPath<Material>(Path) != null) return;
            var sh = Shader.Find(RiverWaterSurface.ShaderName);
            if (sh == null) { if (log) Debug.LogWarning("[Civilight] Shader " + RiverWaterSurface.ShaderName + " not found."); return; }
            if (!AssetDatabase.IsValidFolder("Assets/Resources")) AssetDatabase.CreateFolder("Assets", "Resources");
            if (!AssetDatabase.IsValidFolder("Assets/Resources/CivilightMaterials")) AssetDatabase.CreateFolder("Assets/Resources", "CivilightMaterials");
            var mat = new Material(sh) { name = "RiverWater", enableInstancing = false };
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
