#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using Civilight.Unity.Civilight.Render;

namespace Civilight.Unity.Editor
{
    /// <summary>
    /// Creates, idempotently and without the Unity editor UI, everything the code-only repository cannot commit
    /// as YAML: the URP pipeline asset + renderer, the graphics / quality / player settings it needs, and one
    /// material per Civilight shader under Resources (so the shaders and their variants ship, and BiomeLoader can
    /// load them with Resources.Load instead of Shader.Find).
    ///
    /// Runs from the menu and at the start of <see cref="CivilightAndroidExporter.ExportAndroidLibrary"/>.
    /// </summary>
    public static class CivilightProjectSetup
    {
        public const string SettingsDir = "Assets/Settings";
        public const string PipelineAssetPath = SettingsDir + "/CivilightURP.asset";
        public const string RendererDataPath = SettingsDir + "/CivilightURP_Renderer.asset";
        public const string MaterialsDir = "Assets/Resources/CivilightMaterials";
        private const string DefaultPostProcessDataPath = "Packages/com.unity.render-pipelines.universal/Runtime/Data/PostProcessData.asset";

        /// <summary>Resource name (under Resources/CivilightMaterials) → shader name. Read by BiomeLoader / CivilightDirector.</summary>
        public static readonly KeyValuePair<string, string>[] Materials =
        {
            new KeyValuePair<string, string>("Standard", "Civilight/Standard"),
            new KeyValuePair<string, string>("Backdrop", "Civilight/Backdrop"),
        };

        [MenuItem("Civilight/Set Up Project (URP, materials, player settings)")]
        public static void RunFromMenu() => EnsureAll();

        public static void EnsureAll()
        {
            EnsureFolder(SettingsDir);
            EnsureFolder(MaterialsDir);

            var pipeline = EnsurePipelineAsset();
            AssignPipeline(pipeline);
            EnsurePlayerSettings();
            var shaders = EnsureMaterials();
            EnsureAlwaysIncluded(shaders);

            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
            Debug.Log("[Civilight] Project setup done (URP asset, quality levels, player settings, materials).");
        }

        // ───────────────────────────── URP asset ─────────────────────────────

        private static UniversalRenderPipelineAsset EnsurePipelineAsset()
        {
            var rendererData = AssetDatabase.LoadAssetAtPath<UniversalRendererData>(RendererDataPath);
            if (rendererData == null)
            {
                rendererData = ScriptableObject.CreateInstance<UniversalRendererData>();
                rendererData.postProcessData = AssetDatabase.LoadAssetAtPath<PostProcessData>(DefaultPostProcessDataPath);
                if (rendererData.postProcessData == null)
                    Debug.LogWarning($"[Civilight] Default PostProcessData not found at {DefaultPostProcessDataPath}; post-processing stays off.");
                AssetDatabase.CreateAsset(rendererData, RendererDataPath);
                // As URP's own CreateRendererAsset does: fill the shader/texture resource references.
                try { ResourceReloader.TryReloadAllNullIn(rendererData, UniversalRenderPipelineAsset.packagePath); }
                catch (Exception ex) { Debug.LogWarning($"[Civilight] Renderer resource reload failed: {ex.Message}"); }
            }
            else if (rendererData.postProcessData == null)
            {
                rendererData.postProcessData = AssetDatabase.LoadAssetAtPath<PostProcessData>(DefaultPostProcessDataPath);
                EditorUtility.SetDirty(rendererData);
            }

            var asset = AssetDatabase.LoadAssetAtPath<UniversalRenderPipelineAsset>(PipelineAssetPath);
            if (asset == null)
            {
                asset = UniversalRenderPipelineAsset.Create(rendererData);
                AssetDatabase.CreateAsset(asset, PipelineAssetPath);
            }

            // Public setters.
            asset.supportsHDR = true;
            asset.msaaSampleCount = 4;
            asset.supportsCameraDepthTexture = true;
            asset.supportsCameraOpaqueTexture = true;
            asset.shadowDistance = 40f;
            asset.mainLightShadowmapResolution = 2048;

            // Internal setters / no setter: serialized field names from URP 17 (UniversalRenderPipelineAsset.cs).
            // Each one is guarded, so a renamed field logs a warning instead of failing the export.
            var so = new SerializedObject(asset);
            // Spec 1.5: CivilightShadowFeature renders the engine's own shadow maps; URP shadows (cascades, other fit,
            // no transmissive map) cannot match and only cost a pass.
            SetBool(so, "m_MainLightShadowsSupported", false);
            SetBool(so, "m_AdditionalLightShadowsSupported", false);
            SetBool(so, "m_SoftShadowsSupported", false);
            SetBool(so, "m_AllowPostProcessAlphaOutput", true);
            SetBool(so, "m_SupportsHDR", true);
            SetInt(so, "m_HDRColorBufferPrecision", 1);   // HDRColorBufferPrecision._64Bits = RGBA16F (engine rgba16float)
            SetBool(so, "m_RequireDepthTexture", true);
            SetBool(so, "m_RequireOpaqueTexture", true);
            SetInt(so, "m_OpaqueDownsampling", 0);         // Downsampling.None: full-res refraction source like the engine
            so.ApplyModifiedPropertiesWithoutUndo();

            var rso = new SerializedObject(rendererData);
            // Keep the default Forward path; make sure the renderer keeps transparent shadow receiving on.
            SetBool(rso, "m_ShadowTransparentReceive", true);
            rso.ApplyModifiedPropertiesWithoutUndo();

            EnsureRenderFeatures(rendererData);

            EditorUtility.SetDirty(asset);
            EditorUtility.SetDirty(rendererData);
            return asset;
        }

        // ───────────────────────────── Renderer features (R2) ─────────────────────────────

        public const string HazeShaderName = "Hidden/Civilight/Haze";
        public const string PostShaderName = "Hidden/Civilight/Post";

        /// <summary>
        /// Civilight shadow maps, light haze and bloom + neutral tone map + dither (spec 1.5, 1.8, 1.9), as sub-assets of
        /// the renderer data. The hidden shaders are referenced from the features, so they ship with the URP asset.
        /// Cameras must keep post-processing OFF (renderPostProcessing = false): CivilightPostFeature is the tone mapper.
        /// </summary>
        private static void EnsureRenderFeatures(UniversalRendererData rendererData)
        {
            EnsureRendererFeature<CivilightShadowFeature>(rendererData, "CivilightShadow", null);
            EnsureRendererFeature<CivilightHazeFeature>(rendererData, "CivilightHaze", f =>
            {
                var sh = Shader.Find(HazeShaderName);
                if (sh == null) Debug.LogError($"[Civilight] Shader '{HazeShaderName}' not found (compile error?).");
                f.shader = sh;
            });
            EnsureRendererFeature<CivilightPostFeature>(rendererData, "CivilightPost", f =>
            {
                var sh = Shader.Find(PostShaderName);
                if (sh == null) Debug.LogError($"[Civilight] Shader '{PostShaderName}' not found (compile error?).");
                f.shader = sh;
            });
            rendererData.SetDirty();
            EditorUtility.SetDirty(rendererData);
        }

        private static void EnsureRendererFeature<T>(UniversalRendererData rendererData, string name, Action<T> configure)
            where T : ScriptableRendererFeature
        {
            T feature = null;
            foreach (var f in rendererData.rendererFeatures)
            {
                if (f is T t) { feature = t; break; }
            }
            if (feature == null)
            {
                // As URP's ScriptableRendererDataEditor.AddComponent: sub-asset + feature list + local-id map.
                feature = ScriptableObject.CreateInstance<T>();
                feature.name = name;
                AssetDatabase.AddObjectToAsset(feature, rendererData);
                AssetDatabase.TryGetGUIDAndLocalFileIdentifier(feature, out string _, out long localId);

                var rso = new SerializedObject(rendererData);
                var list = rso.FindProperty("m_RendererFeatures");
                var map = rso.FindProperty("m_RendererFeatureMap");
                if (list == null || map == null)
                {
                    Debug.LogWarning("[Civilight] m_RendererFeatures / m_RendererFeatureMap not found; adding through the public list.");
                    rendererData.rendererFeatures.Add(feature);
                }
                else
                {
                    list.arraySize++;
                    list.GetArrayElementAtIndex(list.arraySize - 1).objectReferenceValue = feature;
                    map.arraySize++;
                    map.GetArrayElementAtIndex(map.arraySize - 1).longValue = localId;
                    rso.ApplyModifiedPropertiesWithoutUndo();
                }
            }
            configure?.Invoke(feature);
            feature.SetActive(true);
            EditorUtility.SetDirty(feature);
        }

        private static void AssignPipeline(UniversalRenderPipelineAsset asset)
        {
            GraphicsSettings.defaultRenderPipeline = asset;

            int current = QualitySettings.GetQualityLevel();
            int levels = QualitySettings.names.Length;
            for (int i = 0; i < levels; i++)
            {
                QualitySettings.SetQualityLevel(i, false);
                QualitySettings.renderPipeline = asset;
            }
            if (levels > 0) QualitySettings.SetQualityLevel(Mathf.Clamp(current, 0, levels - 1), false);
        }

        // ───────────────────────────── Player settings ─────────────────────────────

        private static void EnsurePlayerSettings()
        {
            PlayerSettings.colorSpace = ColorSpace.Linear;
            PlayerSettings.preserveFramebufferAlpha = true;
            PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.Android, false);
            PlayerSettings.SetGraphicsAPIs(BuildTarget.Android, new[] { GraphicsDeviceType.Vulkan, GraphicsDeviceType.OpenGLES3 });
        }

        // ───────────────────────────── Materials ─────────────────────────────

        private static List<Shader> EnsureMaterials()
        {
            var shaders = new List<Shader>();
            foreach (var kv in Materials)
            {
                var shader = Shader.Find(kv.Value);
                if (shader == null)
                {
                    Debug.LogError($"[Civilight] Shader '{kv.Value}' not found (compile error?). Material {kv.Key} not created.");
                    continue;
                }
                shaders.Add(shader);

                var path = $"{MaterialsDir}/{kv.Key}.mat";
                var mat = AssetDatabase.LoadAssetAtPath<Material>(path);
                if (mat == null)
                {
                    mat = new Material(shader) { name = kv.Key };
                    AssetDatabase.CreateAsset(mat, path);
                }
                else if (mat.shader != shader)
                {
                    mat.shader = shader;
                    EditorUtility.SetDirty(mat);
                }
                // Civilight/Standard declares no instancing variant: keep instancing off (no extra variants).
                if (mat.enableInstancing)
                {
                    mat.enableInstancing = false;
                    EditorUtility.SetDirty(mat);
                }
            }
            return shaders;
        }

        /// <summary>Second safety net: the Civilight shaders in Graphics Settings › Always Included Shaders.</summary>
        private static void EnsureAlwaysIncluded(List<Shader> shaders)
        {
            try
            {
                var gs = AssetDatabase.LoadAssetAtPath<UnityEngine.Object>("ProjectSettings/GraphicsSettings.asset");
                if (gs == null)
                {
                    Debug.LogWarning("[Civilight] ProjectSettings/GraphicsSettings.asset not loadable; skipped Always Included Shaders.");
                    return;
                }
                var so = new SerializedObject(gs);
                var arr = so.FindProperty("m_AlwaysIncludedShaders");
                if (arr == null || !arr.isArray)
                {
                    Debug.LogWarning("[Civilight] m_AlwaysIncludedShaders not found; skipped Always Included Shaders.");
                    return;
                }
                // URP Lit (and other big URP shaders) must never be Always Included: every variant is then
                // compiled into the player (9.4M variants for Lit) and the build fails. Drop any that got in.
                for (int i = arr.arraySize - 1; i >= 0; i--)
                {
                    var s = arr.GetArrayElementAtIndex(i).objectReferenceValue as Shader;
                    if (s == null || shaders.Contains(s)) continue;
                    if (!s.name.StartsWith("Universal Render Pipeline/") && !s.name.StartsWith("Shader Graphs/")) continue;
                    Debug.Log($"[Civilight] Removing '{s.name}' from Always Included Shaders.");
                    arr.GetArrayElementAtIndex(i).objectReferenceValue = null;
                    arr.DeleteArrayElementAtIndex(i);
                }
                foreach (var shader in shaders)
                {
                    bool present = false;
                    for (int i = 0; i < arr.arraySize; i++)
                    {
                        if (arr.GetArrayElementAtIndex(i).objectReferenceValue == shader) { present = true; break; }
                    }
                    if (present) continue;
                    int idx = arr.arraySize;
                    arr.InsertArrayElementAtIndex(idx);
                    arr.GetArrayElementAtIndex(idx).objectReferenceValue = shader;
                }
                // The bootstrap scene is empty, so automatic fog stripping would drop every fog variant and make
                // RenderSettings.fog a no-op at runtime: keep them explicitly (custom stripping, all modes kept).
                SetInt(so, "m_FogStripping", 1);
                SetBool(so, "m_FogKeepLinear", true);
                SetBool(so, "m_FogKeepExp", true);
                SetBool(so, "m_FogKeepExp2", true);
                so.ApplyModifiedPropertiesWithoutUndo();
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[Civilight] Always Included Shaders update failed: {ex.Message}");
            }
        }

        // ───────────────────────────── Helpers ─────────────────────────────

        private static void SetBool(SerializedObject so, string property, bool value)
        {
            var p = so.FindProperty(property);
            if (p == null || p.propertyType != SerializedPropertyType.Boolean)
            {
                Debug.LogWarning($"[Civilight] {so.targetObject.GetType().Name}.{property} not found as a bool; left unchanged.");
                return;
            }
            p.boolValue = value;
        }

        private static void SetInt(SerializedObject so, string property, int value)
        {
            var p = so.FindProperty(property);
            if (p == null || p.propertyType != SerializedPropertyType.Integer)
            {
                // Enum-backed settings serialise as Enum in some versions.
                if (p != null && p.propertyType == SerializedPropertyType.Enum) { p.enumValueIndex = value; return; }
                Debug.LogWarning($"[Civilight] {so.targetObject.GetType().Name}.{property} not found as an int; left unchanged.");
                return;
            }
            p.intValue = value;
        }

        private static void EnsureFolder(string assetPath)
        {
            if (AssetDatabase.IsValidFolder(assetPath)) return;
            var parent = Path.GetDirectoryName(assetPath)?.Replace('\\', '/');
            if (!string.IsNullOrEmpty(parent) && !AssetDatabase.IsValidFolder(parent)) EnsureFolder(parent);
            AssetDatabase.CreateFolder(parent, Path.GetFileName(assetPath));
        }
    }
}
#endif
