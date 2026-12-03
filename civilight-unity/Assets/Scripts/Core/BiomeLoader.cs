using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.Networking;
using UnityEngine.Rendering;

namespace Civilight.Unity.Core
{
    [Serializable]
    public sealed class BiomeSceneMeta
    {
        public string id;
        public string label;
        public string category;
        public bool cube;
        public string hint;
        public CameraMeta camera;
        public EnvMeta environment;
    }

    /// <summary>Camera preset from the web viewer (viewer.html): target = [0, base + lift, 0], fov 30, yaw 0.62.</summary>
    [Serializable]
    public sealed class CameraMeta
    {
        public float lift = 0.3f;
        public float @base = 0f;
        public float targetY = -1f;
        public float pitch = 0.5f;
        public float distance = 7.2f;
        public float fov = 30f;
        public float yaw = 0.62f;
        public float minDistance = -1f;
        public float maxDistance = -1f;
        public float minPitch = -1f;
        public float maxPitch = 1.35f;

        public float FocusY => targetY >= 0f ? targetY : @base + lift;
    }

    [Serializable]
    public sealed class EnvMeta
    {
        public string skyTop;
        public string skyHorizon;
        public string ground;
        public float[] sunDir;
        public string sunColor;
        public float sunIntensity = 3.0f;
        public float fog = 0f;
        public string fogColor;
    }

    /// <summary>Keeps a biome's glTFast import alive while its instance exists, and frees it with the instance.</summary>
    public sealed class GltfImportHandle : MonoBehaviour
    {
        public GLTFast.GltfImport Import;

        private void OnDestroy()
        {
            Import?.Dispose();
            Import = null;
        }
    }

    /// <summary>
    /// Loads an extracted biome (.glb from StreamingAssets + scene.json from Resources), builds Civilight
    /// materials for it through <see cref="CivilightMaterialGenerator"/> (no glTFast shaders, no Shader.Find),
    /// and puts a shadow catcher plane under the block.
    /// </summary>
    public sealed class BiomeLoader : MonoBehaviour
    {
        private CivilightMaterialSet _materials;

        public CivilightMaterialSet Materials => _materials ??= CivilightMaterialSet.Load();

        private void Awake()
        {
            _materials ??= CivilightMaterialSet.Load();
        }

        public BiomeSceneMeta LoadMetadata(string biomeId)
        {
            var metaAsset = Resources.Load<TextAsset>($"Biomes/{biomeId}/scene");
            BiomeSceneMeta meta = null;
            if (metaAsset != null)
            {
                try { meta = JsonUtility.FromJson<BiomeSceneMeta>(metaAsset.text); }
                catch (Exception ex) { Debug.LogWarning($"[Civilight] scene.json for {biomeId} unreadable: {ex.Message}"); }
            }
            meta ??= new BiomeSceneMeta { id = biomeId, label = biomeId };
            meta.camera ??= new CameraMeta();
            meta.environment ??= new EnvMeta();
            return meta;
        }

        public async Task<GameObject> InstantiateBiomeAsync(string biomeId, Transform parent, int layer, bool lowDetail)
        {
            var root = new GameObject($"Biome_{biomeId}");
            root.transform.SetParent(parent, false);
            root.layer = layer;

            var loaded = false;
            CivilightMaterialGenerator generator = null;
            var bytes = await ReadGlbAsync(biomeId);
            if (root == null) return null; // destroyed while reading

            if (bytes != null && bytes.Length > 20)
            {
                var table = GlbMaterialTable.Parse(bytes);
                generator = new CivilightMaterialGenerator(Materials, table, lowDetail);
                var import = new GLTFast.GltfImport(null, null, generator, null);
                try
                {
                    if (await import.LoadGltfBinary(bytes, null, null, CancellationToken.None))
                    {
                        if (root == null) { import.Dispose(); return null; }
                        loaded = await import.InstantiateMainSceneAsync(root.transform, CancellationToken.None);
                    }
                }
                catch (Exception ex)
                {
                    Debug.LogError($"[Civilight] glTF load failed for {biomeId}: {ex}");
                    loaded = false;
                }
                if (root == null) { import.Dispose(); return null; }
                if (loaded) root.AddComponent<GltfImportHandle>().Import = import;
                else import.Dispose();
            }

            if (!loaded)
            {
                // Procedural fallback block so the slot always renders something.
                BuildFallbackBlock(root.transform, biomeId);
            }

            ApplyRendererFlags(root, generator);
            AttachShadowCatcher(root.transform, layer);
            SetLayerRecursively(root, layer);
            return root;
        }

        private static async Task<byte[]> ReadGlbAsync(string biomeId)
        {
            var path = Path.Combine(Application.streamingAssetsPath, "Biomes", biomeId, $"{biomeId}.glb");
            if (!path.Contains("://"))
            {
                // Editor / desktop: plain file.
                if (!File.Exists(path)) { Debug.LogWarning($"[Civilight] {path} missing"); return null; }
                try { return File.ReadAllBytes(path); }
                catch (Exception ex) { Debug.LogWarning($"[Civilight] {path} unreadable: {ex.Message}"); return null; }
            }

            // Android: StreamingAssets live inside the APK (jar:file://…!/assets/…); only UnityWebRequest reads them.
            using (var req = UnityWebRequest.Get(path))
            {
                var op = req.SendWebRequest();
                while (!op.isDone) await Task.Yield();
                if (req.result != UnityWebRequest.Result.Success)
                {
                    Debug.LogWarning($"[Civilight] {path}: {req.error}");
                    return null;
                }
                return req.downloadHandler.data;
            }
        }

        private void ApplyRendererFlags(GameObject root, CivilightMaterialGenerator generator)
        {
            foreach (var r in root.GetComponentsInChildren<Renderer>(true))
            {
                var mats = r.sharedMaterials;
                bool cast = true, receive = true;
                for (int i = 0; i < mats.Length; i++)
                {
                    if (mats[i] == null || generator?.InfoOf(mats[i]) == null)
                    {
                        // Not one of ours (fallback cube, or a material glTFast made itself): use the opaque template.
                        if (Materials.Opaque != null) mats[i] = new Material(Materials.Opaque);
                        continue;
                    }
                    var info = generator.InfoOf(mats[i]);
                    cast &= info.CastShadow && !info.Water && !info.IsGlass;
                    receive &= info.ReceiveShadow;
                }
                r.sharedMaterials = mats;
                r.shadowCastingMode = cast ? ShadowCastingMode.On : ShadowCastingMode.Off;
                r.receiveShadows = receive;
            }
        }

        private void AttachShadowCatcher(Transform parent, int layer)
        {
            if (Materials.ShadowCatcher == null) return;
            var plane = GameObject.CreatePrimitive(PrimitiveType.Plane);
            plane.name = "ShadowCatcher";
            plane.transform.SetParent(parent, false);
            plane.transform.localPosition = new Vector3(0f, -0.02f, 0f);
            plane.transform.localScale = new Vector3(0.55f, 1f, 0.55f);
            plane.layer = layer;
            var col = plane.GetComponent<Collider>();
            if (col != null) Destroy(col);
            var mr = plane.GetComponent<MeshRenderer>();
            mr.sharedMaterial = new Material(Materials.ShadowCatcher);
            mr.shadowCastingMode = ShadowCastingMode.Off;
            mr.receiveShadows = true;
        }

        private static void BuildFallbackBlock(Transform parent, string biomeId)
        {
            var cube = GameObject.CreatePrimitive(PrimitiveType.Cube);
            cube.name = $"FallbackBlock_{biomeId}";
            cube.transform.SetParent(parent, false);
            cube.transform.localScale = new Vector3(2.2f, 0.52f, 2.2f);
            cube.transform.localPosition = new Vector3(0f, 0.26f, 0f);
        }

        private static void SetLayerRecursively(GameObject go, int layer)
        {
            go.layer = layer;
            foreach (Transform child in go.transform)
                SetLayerRecursively(child.gameObject, layer);
        }
    }
}
