using System;
using System.IO;
using System.Threading.Tasks;
using GLTFast;
using UnityEngine;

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

    [Serializable]
    public sealed class CameraMeta
    {
        public float lift = 0.3f;
        public float pitch = 0.42f;
        public float distance = 7.0f;
        public float fov = 32f;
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

    /// <summary>
    /// Loads extracted biome .glb + scene.json, binds Civilight URP master shaders,
    /// and attaches an invisible ShadowCatcher plane beneath the block.
    /// </summary>
    public sealed class BiomeLoader : MonoBehaviour
    {
        private Shader _opaqueShader;
        private Shader _waterShader;
        private Shader _crystalShader;
        private Shader _shadowCatcherShader;

        private void Awake()
        {
            _opaqueShader = Shader.Find("Civilight/BlockOpaque");
            _waterShader = Shader.Find("Civilight/StylizedWater");
            _crystalShader = Shader.Find("Civilight/CrystalGlass");
            _shadowCatcherShader = Shader.Find("Civilight/ShadowCatcher");
        }

        public BiomeSceneMeta LoadMetadata(string biomeId)
        {
            var metaAsset = Resources.Load<TextAsset>($"Biomes/{biomeId}/scene");
            if (metaAsset == null)
            {
                return new BiomeSceneMeta
                {
                    id = biomeId,
                    label = biomeId,
                    camera = new CameraMeta(),
                    environment = new EnvMeta(),
                };
            }
            return JsonUtility.FromJson<BiomeSceneMeta>(metaAsset.text);
        }

        public async Task<GameObject> InstantiateBiomeAsync(string biomeId, Transform parent, int layer, bool lowDetail)
        {
            var root = new GameObject($"Biome_{biomeId}");
            root.transform.SetParent(parent, false);
            root.layer = layer;

            var glbPath = Path.Combine(Application.streamingAssetsPath, "Biomes", biomeId, $"{biomeId}.glb");
            var loaded = false;

            if (File.Exists(glbPath) || glbPath.Contains("://"))
            {
                var gltf = new GltfImport();
                if (await gltf.Load(glbPath))
                {
                    loaded = await gltf.InstantiateMainSceneAsync(root.transform);
                }
            }

            if (!loaded)
            {
                // Procedural fallback block so the slot always renders cleanly even before .glb streaming
                BuildFallbackBlock(root.transform, biomeId);
            }

            ApplyUrpMaterials(root, lowDetail);
            AttachShadowCatcher(root.transform, layer);
            SetLayerRecursively(root, layer);
            return root;
        }

        private void ApplyUrpMaterials(GameObject root, bool lowDetail)
        {
            foreach (var r in root.GetComponentsInChildren<Renderer>(true))
            {
                var mats = r.sharedMaterials;
                for (int i = 0; i < mats.Length; i++)
                {
                    var m = mats[i];
                    if (m == null) continue;
                    var isTransparent = m.renderQueue >= 3000 || (m.HasProperty("_BaseColor") && m.GetColor("_BaseColor").a < 0.95f);
                    if (isTransparent && _crystalShader != null)
                    {
                        var upgraded = new Material(_crystalShader);
                        if (m.HasProperty("_BaseColor")) upgraded.SetColor("_BaseColor", m.GetColor("_BaseColor"));
                        mats[i] = upgraded;
                    }
                    else if (!isTransparent && _opaqueShader != null)
                    {
                        var upgraded = new Material(_opaqueShader);
                        if (m.HasProperty("_BaseColor")) upgraded.SetColor("_BaseColor", m.GetColor("_BaseColor"));
                        upgraded.SetFloat("_GrainStrength", lowDetail ? 0.0f : 0.04f);
                        mats[i] = upgraded;
                    }
                }
                r.sharedMaterials = mats;
                r.shadowCastingMode = lowDetail
                    ? UnityEngine.Rendering.ShadowCastingMode.Off
                    : UnityEngine.Rendering.ShadowCastingMode.On;
            }
        }

        private void AttachShadowCatcher(Transform parent, int layer)
        {
            if (_shadowCatcherShader == null) return;
            var plane = GameObject.CreatePrimitive(PrimitiveType.Plane);
            plane.name = "ShadowCatcher";
            plane.transform.SetParent(parent, false);
            plane.transform.localPosition = new Vector3(0f, -0.02f, 0f);
            plane.transform.localScale = new Vector3(0.55f, 1f, 0.55f);
            plane.layer = layer;
            var col = plane.GetComponent<Collider>();
            if (col != null) Destroy(col);
            var mr = plane.GetComponent<MeshRenderer>();
            mr.sharedMaterial = new Material(_shadowCatcherShader);
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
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
