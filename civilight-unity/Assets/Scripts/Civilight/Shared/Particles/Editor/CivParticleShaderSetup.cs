#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Civilight.Unity.Civilight.Shared.Particles
{
    /// <summary>
    /// Ships the particle shaders in the player. CivParticleShaders.CreateMaterial loads
    /// Resources/CivilightMaterials/Particles/&lt;name&gt;.mat first (a Resources material pulls its shader and the variants
    /// into the build, Shader.Find alone would not). The templates are (re)created on editor load and right before every
    /// player build, so CI needs no extra step. None of the particle shaders has a keyword: one variant each.
    /// </summary>
    public static class CivParticleShaderSetup
    {
        private const string Dir = "Assets/Resources/CivilightMaterials/Particles";
        private const string Prefix = "Civilight/Particles/";

        [InitializeOnLoadMethod]
        private static void OnLoad()
        {
            EditorApplication.delayCall += () =>
            {
                if (EditorApplication.isCompiling || EditorApplication.isUpdating) return;
                Ensure(false);
            };
        }

        [MenuItem("Civilight/Particles/Create shader materials")]
        public static void RunFromMenu() => Ensure(true);

        public static void Ensure(bool log)
        {
            bool changed = false;
            // Every shader named Civilight/Particles/<Name> (biome agents add their own ladders there): one template each.
            foreach (var info in ShaderUtil.GetAllShaderInfo())
            {
                if (info.name == null || !info.name.StartsWith(Prefix)) continue;
                var n = info.name.Substring(Prefix.Length);
                if (n.Length == 0 || n.Contains("/")) continue;
                var path = Dir + "/" + n + ".mat";
                if (AssetDatabase.LoadAssetAtPath<Material>(path) != null) continue;
                var sh = Shader.Find(info.name);
                if (sh == null) continue;
                EnsureFolders();
                var mat = new Material(sh) { name = n };
                AssetDatabase.CreateAsset(mat, path);
                changed = true;
            }
            if (changed)
            {
                AssetDatabase.SaveAssets();
                if (log) Debug.Log("[Civilight] Particle shader materials created under " + Dir);
            }
        }

        private static void EnsureFolders()
        {
            if (!AssetDatabase.IsValidFolder("Assets/Resources")) AssetDatabase.CreateFolder("Assets", "Resources");
            if (!AssetDatabase.IsValidFolder("Assets/Resources/CivilightMaterials")) AssetDatabase.CreateFolder("Assets/Resources", "CivilightMaterials");
            if (!AssetDatabase.IsValidFolder(Dir)) AssetDatabase.CreateFolder("Assets/Resources/CivilightMaterials", "Particles");
        }

        public sealed class PreBuild : IPreprocessBuildWithReport
        {
            public int callbackOrder => -100;
            public void OnPreprocessBuild(BuildReport report) { Ensure(false); AssetDatabase.Refresh(); }
        }
    }
}
#endif
