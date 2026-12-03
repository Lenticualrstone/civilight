using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using Civilight.Unity.Civilight.Core;
using UnityEngine;
using UnityEngine.Networking;
using UnityEngine.Rendering;

namespace Civilight.Unity.Core
{
    /// <summary>
    /// Legacy view of scene.json kept for CivilightDirector / CivilightOrbitCamera (camera + backdrop colours).
    /// The full v2 schema is <see cref="SceneMetaV2"/> (<see cref="BiomeLoader.LoadSceneMetaV2"/>).
    /// </summary>
    [Serializable]
    public sealed class BiomeSceneMeta
    {
        public string id;
        public string label;
        public string category;
        public bool cube;
        public string hint;
        /// <summary>viewer.html tap-only biome (cave, cforest, mesa).</summary>
        public bool tap;
        /// <summary>"" | "pointerdown" | "tap": the event a tap-only biome receives.</summary>
        public string tapType = "";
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
    /// Loads an extracted biome (StreamingAssets/Biomes/&lt;id&gt;/&lt;id&gt;.glb [+ &lt;id&gt;.data.bin], Resources/Biomes/&lt;id&gt;/scene.json):
    /// glTFast with <see cref="CivilightMaterialGenerator"/> (no glTFast shaders, no Shader.Find), every renderer bound to
    /// Civilight/Standard by <see cref="CivilightMaterialBinder"/>, the scene environment/lights/shadow settings in a
    /// <see cref="CivilightFrame"/> on the biome root, and a <see cref="BiomeRuntime"/> running the registered
    /// <see cref="ICivilightBiome"/> (if any).
    /// Node rules (SCHEMA.md): extras.visible=false -> SetActive(false); role custom with standIn=hide -> SetActive(false)
    /// (the biome script draws it); standIn=show -> drawn with Civilight/Standard as a stand-in.
    /// </summary>
    public sealed class BiomeLoader : MonoBehaviour
    {
        private CivilightMaterialSet _materials;

        public CivilightMaterialSet Materials => _materials ??= CivilightMaterialSet.Load();

        private void Awake()
        {
            _materials ??= CivilightMaterialSet.Load();
        }

        private static string ReadSceneJson(string biomeId)
        {
            var metaAsset = Resources.Load<TextAsset>($"Biomes/{biomeId}/scene");
            return metaAsset != null ? metaAsset.text : null;
        }

        public BiomeSceneMeta LoadMetadata(string biomeId)
        {
            var json = ReadSceneJson(biomeId);
            BiomeSceneMeta meta = null;
            if (json != null)
            {
                try { meta = JsonUtility.FromJson<BiomeSceneMeta>(json); }
                catch (Exception ex) { Debug.LogWarning($"[Civilight] scene.json for {biomeId} unreadable: {ex.Message}"); }
            }
            meta ??= new BiomeSceneMeta { id = biomeId, label = biomeId };
            meta.camera ??= new CameraMeta();
            meta.environment ??= new EnvMeta();
            meta.tapType ??= "";
            return meta;
        }

        /// <summary>The full scene.json v2 (never null; defaults when missing).</summary>
        public SceneMetaV2 LoadSceneMetaV2(string biomeId) => SceneMetaV2.Parse(ReadSceneJson(biomeId), biomeId);

        /// <summary>
        /// <paramref name="tune"/> (docs/spec/biome-tune.md; null = none) is in place before the biome's Setup runs, so
        /// params that a biome only reads there are right from the first frame. Later changes: BiomeRuntime.SetTune.
        /// </summary>
        public async Task<GameObject> InstantiateBiomeAsync(string biomeId, Transform parent, int layer, bool lowDetail, BiomeTune tune = null)
        {
            var root = new GameObject($"Biome_{biomeId}");
            root.transform.SetParent(parent, false);
            root.layer = layer;

            var meta = LoadSceneMetaV2(biomeId);
            var binder = new CivilightMaterialBinder(Materials.Standard);
            var frame = root.AddComponent<CivilightFrame>();
            frame.Init(meta, CivilightLights.FromMeta(meta));

            var loaded = false;
            CivilightMaterialGenerator generator = null;
            GlbDoc doc = null;
            var bytes = await ReadStreamingAsync(Path.Combine("Biomes", biomeId, $"{biomeId}.glb"), warnIfMissing: true);
            if (root == null) return null; // destroyed while reading

            if (bytes != null && bytes.Length > 20)
            {
                doc = CivilightMaterialBinder.ParseGlb(bytes);
                generator = new CivilightMaterialGenerator(binder, doc);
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

            BindNodes(root.transform, doc ?? new GlbDoc(), generator, binder);

            BiomeData data = null;
            var entries = meta.sidecar?.entries;
            if (entries != null && entries.Length > 0)
            {
                var file = string.IsNullOrEmpty(meta.sidecar.file) ? $"{biomeId}.data.bin" : meta.sidecar.file;
                var blob = await ReadStreamingAsync(Path.Combine("Biomes", biomeId, file), warnIfMissing: true);
                if (root == null) return null;
                data = new BiomeData(blob, entries);
            }
            data ??= new BiomeData(null, null);

            SetLayerRecursively(root, layer);

            var ctx = new BiomeContext
            {
                BiomeId = biomeId,
                Root = root.transform,
                Meta = meta,
                Data = data,
                Frame = frame,
                Lights = frame.Lights,
                Layer = layer,
                LowDetail = lowDetail,
                Binder = binder,
            };
            if (meta.@params != null)
                foreach (var p in meta.@params)
                    if (p != null && !string.IsNullOrEmpty(p.key)) ctx.Params[p.key] = p.defaultValue;
            ctx.Index();
            ctx.SetTune(tune);
            frame.SetTune(ctx.Tune);

            var runtime = root.AddComponent<BiomeRuntime>();
            runtime.Init(ctx, CivilightBiomeRegistry.Create(biomeId));
            return root;
        }

        /// <summary>
        /// Gives every glTF node with a renderer its <see cref="CivilightNode"/> and Civilight/Standard material(s),
        /// then applies the visibility rules. Generator placeholder materials are destroyed afterwards.
        /// </summary>
        private static void BindNodes(Transform root, GlbDoc doc, CivilightMaterialGenerator generator, CivilightMaterialBinder binder)
        {
            var byName = new Dictionary<string, GlbNodeJson>(StringComparer.Ordinal);
            foreach (var n in doc.nodes)
                if (n != null && !string.IsNullOrEmpty(n.name) && !byName.ContainsKey(n.name)) byName[n.name] = n;

            var cache = new Dictionary<string, Material>(StringComparer.Ordinal);
            var hide = new List<GameObject>();
            foreach (var r in root.GetComponentsInChildren<Renderer>(true))
            {
                if (r == null) continue;
                GlbNodeJson json = null;
                Transform nodeT = r.transform;
                for (var t = r.transform; t != null && t != root; t = t.parent)
                {
                    if (byName.TryGetValue(t.name, out json)) { nodeT = t; break; }
                }
                var x = json?.extras ?? new GlbNodeExtras { role = "item", key = r.gameObject.name };

                var node = nodeT.GetComponent<CivilightNode>();
                if (node == null) node = nodeT.gameObject.AddComponent<CivilightNode>();
                node.Role = string.IsNullOrEmpty(x.role) ? "item" : x.role;
                node.Key = string.IsNullOrEmpty(x.key) ? nodeT.name : x.key;
                node.ItemIndex = x.itemIndex;
                node.StandIn = x.standIn ?? "";
                node.Pass = x.pass ?? "";
                node.Blend = x.blend ?? "";
                node.DrawOrder = x.drawOrder;
                node.KindGuess = x.kindGuess ?? "";
                node.Instanced = x.instanced;
                node.InstanceData = x.instanceData ?? "";
                node.AnimKind = x.animKind ?? "";
                node.Renderer = r;

                int matIndex = generator != null ? generator.IndexOf(r.sharedMaterial) : -1;
                node.MaterialIndex = matIndex;
                var desc = generator != null ? generator.DescOf(matIndex) : new CivMaterialDesc { Name = "fallback" };
                node.Transmissive = desc.Transmissive && node.Role != "custom";
                node.CastShadow = desc.CastShadow;

                var mf = r.GetComponent<MeshFilter>();
                bool hasColor = mf != null && mf.sharedMesh != null && mf.sharedMesh.HasVertexAttribute(VertexAttribute.Color);
                binder.BindRenderer(r, node, desc, hasColor, cache);

                if (!x.visible) hide.Add(nodeT.gameObject);
                else if (node.Role == "custom" && x.standIn != "show") hide.Add(nodeT.gameObject);
            }

            if (generator != null)
            {
                var used = new HashSet<Material>();
                foreach (var r in root.GetComponentsInChildren<Renderer>(true))
                    foreach (var m in r.sharedMaterials) if (m != null) used.Add(m);
                foreach (var m in generator.Generated)
                    if (m != null && !used.Contains(m)) Destroy(m);
            }

            foreach (var go in hide) go.SetActive(false);
        }

        private static async Task<byte[]> ReadStreamingAsync(string relativePath, bool warnIfMissing)
        {
            var path = Path.Combine(Application.streamingAssetsPath, relativePath);
            if (!path.Contains("://"))
            {
                // Editor / desktop: plain file.
                if (!File.Exists(path))
                {
                    if (warnIfMissing) Debug.LogWarning($"[Civilight] {path} missing");
                    return null;
                }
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
                    if (warnIfMissing) Debug.LogWarning($"[Civilight] {path}: {req.error}");
                    return null;
                }
                return req.downloadHandler.data;
            }
        }

        private static void BuildFallbackBlock(Transform parent, string biomeId)
        {
            var cube = GameObject.CreatePrimitive(PrimitiveType.Cube);
            cube.name = $"FallbackBlock_{biomeId}";
            cube.transform.SetParent(parent, false);
            cube.transform.localScale = new Vector3(2.2f, 0.52f, 2.2f);
            cube.transform.localPosition = new Vector3(0f, 0.26f, 0f);
            var col = cube.GetComponent<Collider>();
            if (col != null) Destroy(col);
        }

        private static void SetLayerRecursively(GameObject go, int layer)
        {
            go.layer = layer;
            foreach (Transform child in go.transform)
                SetLayerRecursively(child.gameObject, layer);
        }
    }
}
