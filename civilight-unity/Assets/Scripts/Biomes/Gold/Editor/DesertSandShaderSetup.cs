#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Civilight.Unity.Biomes.Gold
{
    /// <summary>
    /// Ships Civilight/DesertSand (gold and black) in the player: DesertSandSurface loads
    /// Resources/CivilightMaterials/DesertSand.mat (a Resources material pulls the shader into the build; Shader.Find alone
    /// would not). Created on editor load and right before every player build (same pattern as CoastWaterShaderSetup).
    /// </summary>
    public static class DesertSandShaderSetup
    {
        private const string Path = "Assets/Resources/" + DesertSandSurface.MaterialResource + ".mat";

        [InitializeOnLoadMethod]
        private static void OnLoad()
        {
            EditorApplication.delayCall += () =>
            {
                if (EditorApplication.isCompiling || EditorApplication.isUpdating) return;
                Ensure(false);
            };
        }

        [MenuItem("Civilight/Biomes/Create desert sand material")]
        public static void RunFromMenu() => Ensure(true);

        public static void Ensure(bool log)
        {
            if (AssetDatabase.LoadAssetAtPath<Material>(Path) != null) return;
            var sh = Shader.Find(DesertSandSurface.ShaderName);
            if (sh == null) { if (log) Debug.LogWarning("[Civilight] Shader " + DesertSandSurface.ShaderName + " not found."); return; }
            if (!AssetDatabase.IsValidFolder("Assets/Resources")) AssetDatabase.CreateFolder("Assets", "Resources");
            if (!AssetDatabase.IsValidFolder("Assets/Resources/CivilightMaterials")) AssetDatabase.CreateFolder("Assets/Resources", "CivilightMaterials");
            var mat = new Material(sh) { name = "DesertSand", enableInstancing = false };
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
