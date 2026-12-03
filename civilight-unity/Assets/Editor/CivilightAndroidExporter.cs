#if UNITY_EDITOR
using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace Civilight.Unity.Editor
{
    /// <summary>
    /// Headless CLI exporter for GitHub Actions (GameCI) or local batchmode:
    ///   unity-editor -batchmode -quit -projectPath civilight-unity \
    ///     -executeMethod Civilight.Unity.Editor.CivilightAndroidExporter.ExportAndroidLibrary
    /// </summary>
    public static class CivilightAndroidExporter
    {
        public static void ExportAndroidLibrary()
        {
            var outDir = Environment.GetEnvironmentVariable("CIVILIGHT_UNITY_EXPORT_DIR");
            if (string.IsNullOrEmpty(outDir))
                outDir = Path.GetFullPath(Path.Combine(Application.dataPath, "..", "build", "android-library"));

            Directory.CreateDirectory(outDir);

            // URP asset + quality levels, Linear / Vulkan+GLES3 / preserved alpha, Civilight materials in Resources.
            CivilightProjectSetup.EnsureAll();

            // Enforce arm64-v8a IL2CPP + URP mobile settings matching civilight-android (minSdk 29)
            EditorUserBuildSettings.exportAsGoogleAndroidProject = true;
            PlayerSettings.SetScriptingBackend(BuildTargetGroup.Android, ScriptingImplementation.IL2CPP);
            PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
            PlayerSettings.Android.minSdkVersion = AndroidSdkVersions.AndroidApiLevel29;
            PlayerSettings.Android.applicationEntry = AndroidApplicationEntry.Activity;
            PlayerSettings.SetApplicationIdentifier(BuildTargetGroup.Android, "io.github.lenticualrstone.civilight.unity");
            PlayerSettings.stripEngineCode = true;

            // Ensure bootstrap scene exists even in a code-only repository
            const string scenePath = "Assets/Scenes/CivilightBootstrap.unity";
            if (!File.Exists(Path.Combine(Application.dataPath, "Scenes", "CivilightBootstrap.unity")))
            {
                Directory.CreateDirectory(Path.Combine(Application.dataPath, "Scenes"));
                var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
                EditorSceneManager.SaveScene(scene, scenePath);
            }

            var options = new BuildPlayerOptions
            {
                scenes = new[] { scenePath },
                locationPathName = outDir,
                target = BuildTarget.Android,
                options = BuildOptions.None,
            };

            BuildReport report = BuildPipeline.BuildPlayer(options);
            if (report.summary.result != BuildResult.Succeeded)
            {
                throw new Exception($"Unity Android library export failed: {report.summary.result} ({report.summary.totalErrors} errors)");
            }

            Debug.Log($"[Civilight] Exported Android Unity Library to {outDir} ({report.summary.totalSize / (1024 * 1024)} MiB)");
        }
    }
}
#endif
