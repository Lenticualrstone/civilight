#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace Civilight.Unity.Biomes.Coral
{
    /// <summary>
    /// Ships the coral shaders in the player: CoralBiome loads Resources/CivilightMaterials/CoralReef.mat, CoralRay.mat and
    /// CoralWater.mat, and the bubble layer loads Resources/CivilightMaterials/Particles/CoralBubbles.mat (a Resources material
    /// pulls its shader into the build; Shader.Find alone would not). None of the four shaders has a keyword, so one variant
    /// each. Created on editor load and right before every player build, so CI needs no extra step (same pattern as
    /// CoastWaterShaderSetup). The bubble template is also created by the shared CivParticleShaderSetup (same path; whichever
    /// runs first wins). The shared Civilight/Fish shader is shipped by its own setup, not here.
    /// </summary>
    public static class CoralShaderSetup
    {
        private const string Root = "Assets/Resources/CivilightMaterials";

        private static readonly string[][] Materials =
        {
            // { asset path under Root, shader name }
            new[] { "CoralReef", CoralBiome.ReefShader },
            new[] { "CoralRay", CoralBiome.RayShader },
            new[] { "CoralWater", CoralBiome.WaterShader },
            new[] { "Particles/CoralBubbles", "Civilight/Particles/CoralBubbles" },
        };

        [InitializeOnLoadMethod]
        private static void OnLoad()
        {
            EditorApplication.delayCall += () =>
            {
                if (EditorApplication.isCompiling || EditorApplication.isUpdating) return;
                Ensure(false);
            };
        }

        [MenuItem("Civilight/Coral/Create coral shader materials")]
        public static void RunFromMenu() => Ensure(true);

        public static void Ensure(bool log)
        {
            bool changed = false;
            foreach (var m in Materials)
            {
                var path = Root + "/" + m[0] + ".mat";
                if (AssetDatabase.LoadAssetAtPath<Material>(path) != null) continue;
                var sh = Shader.Find(m[1]);
                if (sh == null) { if (log) Debug.LogWarning("[Civilight] Shader " + m[1] + " not found."); continue; }
                EnsureFolders(m[0]);
                var mat = new Material(sh) { name = System.IO.Path.GetFileName(m[0]), enableInstancing = false };
                AssetDatabase.CreateAsset(mat, path);
                changed = true;
                if (log) Debug.Log("[Civilight] Created " + path);
            }
            if (changed) AssetDatabase.SaveAssets();
        }

        private static void EnsureFolders(string relative)
        {
            if (!AssetDatabase.IsValidFolder("Assets/Resources")) AssetDatabase.CreateFolder("Assets", "Resources");
            if (!AssetDatabase.IsValidFolder(Root)) AssetDatabase.CreateFolder("Assets/Resources", "CivilightMaterials");
            int slash = relative.LastIndexOf('/');
            if (slash > 0)
            {
                var sub = relative.Substring(0, slash);
                if (!AssetDatabase.IsValidFolder(Root + "/" + sub)) AssetDatabase.CreateFolder(Root, sub);
            }
        }

        public sealed class PreBuild : IPreprocessBuildWithReport
        {
            public int callbackOrder => -100;
            public void OnPreprocessBuild(BuildReport report) { Ensure(false); AssetDatabase.Refresh(); }
        }
    }
}
#endif
