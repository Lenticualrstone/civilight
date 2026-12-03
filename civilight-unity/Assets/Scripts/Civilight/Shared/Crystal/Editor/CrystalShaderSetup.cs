#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Civilight.Unity.Civilight.Shared.Crystal
{
    /// <summary>
    /// Ships Civilight/Crystal in the player: CrystalSet loads Resources/CivilightMaterials/Crystal.mat (a Resources material pulls
    /// the shader and both keyword variants into the build; Shader.Find alone would not). Created on editor load and right before
    /// every player build, so CI needs no extra step (same pattern as CivParticleShaderSetup).
    /// </summary>
    public static class CrystalShaderSetup
    {
        private const string Path = "Assets/Resources/CivilightMaterials/Crystal.mat";

        [InitializeOnLoadMethod]
        private static void OnLoad()
        {
            EditorApplication.delayCall += () =>
            {
                if (EditorApplication.isCompiling || EditorApplication.isUpdating) return;
                Ensure(false);
            };
        }

        [MenuItem("Civilight/Crystal/Create shader material")]
        public static void RunFromMenu() => Ensure(true);

        public static void Ensure(bool log)
        {
            if (AssetDatabase.LoadAssetAtPath<Material>(Path) != null) return;
            var sh = Shader.Find(CrystalSet.ShaderName);
            if (sh == null) { if (log) Debug.LogWarning("[Civilight] Shader " + CrystalSet.ShaderName + " not found."); return; }
            if (!AssetDatabase.IsValidFolder("Assets/Resources")) AssetDatabase.CreateFolder("Assets", "Resources");
            if (!AssetDatabase.IsValidFolder("Assets/Resources/CivilightMaterials")) AssetDatabase.CreateFolder("Assets/Resources", "CivilightMaterials");
            AssetDatabase.CreateAsset(new Material(sh) { name = "Crystal" }, Path);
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
