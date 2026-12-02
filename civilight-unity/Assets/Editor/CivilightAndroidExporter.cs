#if UNITY_EDITOR
using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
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

            // Enforce arm64-v8a IL2CPP + URP mobile settings matching civilight-android (minSdk 29)
            EditorUserBuildSettings.exportAsGoogleAndroidProject = true;
            PlayerSettings.SetScriptingBackend(BuildTargetGroup.Android, ScriptingImplementation.IL2CPP);
            PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
            PlayerSettings.Android.minSdkVersion = AndroidSdkVersions.AndroidApiLevel29;
            PlayerSettings.SetApplicationIdentifier(BuildTargetGroup.Android, "io.github.lenticualrstone.civilight.unity");
            PlayerSettings.stripEngineCode = true;

            var options = new BuildPlayerOptions
            {
                scenes = new[] { "Assets/Scenes/CivilightBootstrap.unity" },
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
