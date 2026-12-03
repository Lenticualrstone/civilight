#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Civilight.Unity.Civilight.Shared.Water
{
    /// <summary>
    /// Ships Civilight/CoastWater in the player: CoastWaterSurface loads Resources/CivilightMaterials/CoastWater.mat (a
    /// Resources material pulls the shader and its 8 multi_compile_local variants into the build; Shader.Find alone would
    /// not). Created on editor load and right before every player build, so CI needs no extra step (same pattern as
    /// CrystalShaderSetup / CivParticleShaderSetup).
    /// </summary>
    public static class CoastWaterShaderSetup
    {
        private const string Path = "Assets/Resources/" + CoastWaterSurface.MaterialResource + ".mat";

        [InitializeOnLoadMethod]
        private static void OnLoad()
        {
            EditorApplication.delayCall += () =>
            {
                if (EditorApplication.isCompiling || EditorApplication.isUpdating) return;
                Ensure(false);
            };
        }

        [MenuItem("Civilight/Water/Create coast water material")]
        public static void RunFromMenu() => Ensure(true);

        public static void Ensure(bool log)
        {
            if (AssetDatabase.LoadAssetAtPath<Material>(Path) != null) return;
            var sh = Shader.Find(CoastWaterSurface.ShaderName);
            if (sh == null) { if (log) Debug.LogWarning("[Civilight] Shader " + CoastWaterSurface.ShaderName + " not found."); return; }
            if (!AssetDatabase.IsValidFolder("Assets/Resources")) AssetDatabase.CreateFolder("Assets", "Resources");
            if (!AssetDatabase.IsValidFolder("Assets/Resources/CivilightMaterials")) AssetDatabase.CreateFolder("Assets/Resources", "CivilightMaterials");
            var mat = new Material(sh) { name = "CoastWater", enableInstancing = false };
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
