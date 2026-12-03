#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Civilight.Unity.Biomes.Cave
{
    /// <summary>
    /// Ships the cave shaders in the player. CaveBiome loads Resources templates first (a Resources material pulls its
    /// shader into the build, Shader.Find alone would not):
    ///   Resources/CivilightMaterials/Cave/Rock.mat   Civilight/Cave/Rock
    ///   Resources/CivilightMaterials/Cave/Pool.mat   Civilight/Cave/Pool
    ///   Resources/CivilightMaterials/Cave/Beam.mat   Civilight/Cave/Beam
    ///   Resources/CivilightMaterials/Cave/Drop.mat   Civilight/Cave/Drop
    ///   Resources/CivilightMaterials/Cave/Mote.mat   Civilight/Cave/Mote
    /// Created on editor load and right before every player build (same pattern as CoastWaterShaderSetup / BasaltShaderSetup).
    /// None of the shaders has a keyword: one variant each. The crystals use the shared Crystal.mat (CrystalShaderSetup).
    /// </summary>
    public static class CaveShaderSetup
    {
        private const string Root = "Assets/Resources/CivilightMaterials";
        private const string Dir = Root + "/Cave";
        private static readonly string[] Names = { "Rock", "Pool", "Beam", "Drop", "Mote" };

        [InitializeOnLoadMethod]
        private static void OnLoad()
        {
            EditorApplication.delayCall += () =>
            {
                if (EditorApplication.isCompiling || EditorApplication.isUpdating) return;
                Ensure(false);
            };
        }

        [MenuItem("Civilight/Cave/Create shader materials")]
        public static void RunFromMenu() => Ensure(true);

        public static void Ensure(bool log)
        {
            bool changed = false;
            foreach (var n in Names) changed |= EnsureOne("Civilight/Cave/" + n, n, log);
            if (changed) AssetDatabase.SaveAssets();
        }

        private static bool EnsureOne(string shaderName, string matName, bool log)
        {
            string path = Dir + "/" + matName + ".mat";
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
            if (!AssetDatabase.IsValidFolder(Dir)) AssetDatabase.CreateFolder(Root, "Cave");
        }

        public sealed class PreBuild : IPreprocessBuildWithReport
        {
            public int callbackOrder => -100;
            public void OnPreprocessBuild(BuildReport report) { Ensure(false); AssetDatabase.Refresh(); }
        }
    }
}
#endif
