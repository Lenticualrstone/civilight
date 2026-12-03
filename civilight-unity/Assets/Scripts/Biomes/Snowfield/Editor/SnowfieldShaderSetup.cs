#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Civilight.Unity.Biomes.Snowfield
{
    /// <summary>
    /// Ships Civilight/Particles/Blizzard in the player: SnowBlizzard loads it through CivParticleShaders.CreateMaterial,
    /// which reads Resources/CivilightMaterials/Particles/Blizzard.mat first (a Resources material pulls the shader into the
    /// build, Shader.Find alone would not). Created on editor load and before every player build. CivParticleShaderSetup
    /// also discovers Civilight/Particles/* shaders; both skip an existing asset.
    /// </summary>
    public static class SnowfieldShaderSetup
    {
        private const string Dir = "Assets/Resources/CivilightMaterials/Particles";
        private const string Path = Dir + "/Blizzard.mat";
        private const string ShaderName = "Civilight/Particles/Blizzard";

        [InitializeOnLoadMethod]
        private static void OnLoad()
        {
            EditorApplication.delayCall += () =>
            {
                if (EditorApplication.isCompiling || EditorApplication.isUpdating) return;
                Ensure(false);
            };
        }

        [MenuItem("Civilight/Snowfield/Create blizzard material")]
        public static void RunFromMenu() => Ensure(true);

        public static void Ensure(bool log)
        {
            if (AssetDatabase.LoadAssetAtPath<Material>(Path) != null) return;
            var sh = Shader.Find(ShaderName);
            if (sh == null) { if (log) Debug.LogWarning("[Civilight] Shader " + ShaderName + " not found."); return; }
            if (!AssetDatabase.IsValidFolder("Assets/Resources")) AssetDatabase.CreateFolder("Assets", "Resources");
            if (!AssetDatabase.IsValidFolder("Assets/Resources/CivilightMaterials")) AssetDatabase.CreateFolder("Assets/Resources", "CivilightMaterials");
            if (!AssetDatabase.IsValidFolder(Dir)) AssetDatabase.CreateFolder("Assets/Resources/CivilightMaterials", "Particles");
            AssetDatabase.CreateAsset(new Material(sh) { name = "Blizzard" }, Path);
            AssetDatabase.SaveAssets();
            if (log) Debug.Log("[Civilight] Blizzard material created at " + Path);
        }

        public sealed class PreBuild : IPreprocessBuildWithReport
        {
            public int callbackOrder => -99;
            public void OnPreprocessBuild(BuildReport report) { Ensure(false); AssetDatabase.Refresh(); }
        }
    }
}
#endif
