using System;
using System.Collections.Generic;
using System.Reflection;
using UnityEngine;
using UnityEngine.Rendering;

namespace Civilight.Unity.Civilight.Core
{
    /// <summary>
    /// A biome's script (spec 3.2): the port of the web scene's update / onPointer / custom passes. One instance per
    /// instantiated biome. Register with <see cref="CivilightBiomeAttribute"/>; no central list.
    /// Implementations need a public parameterless constructor (kept under IL2CPP stripping by link.xml in this folder).
    /// </summary>
    public interface ICivilightBiome
    {
        string Id { get; }
        /// <summary>Called once after the glb is instantiated and its materials are bound.</summary>
        void Setup(BiomeContext ctx);
        /// <summary>t = CivilightClock.Time (engine.time), dt clamped to 0.1 s. Called every frame by BiomeRuntime.</summary>
        void Tick(float t, float dt);
        /// <summary>true = consumed (a Down that returns true owns the pointer until Up/Cancel).</summary>
        bool OnPointer(in CivPointer e);
        void Dispose();
    }

    /// <summary>[CivilightBiome("ruinsO", "ruinsF", "ruinsS")] on an ICivilightBiome class.</summary>
    [AttributeUsage(AttributeTargets.Class, AllowMultiple = false, Inherited = false)]
    public sealed class CivilightBiomeAttribute : Attribute
    {
        public readonly string[] Ids;
        public CivilightBiomeAttribute(params string[] ids) { Ids = ids ?? new string[0]; }
    }

    /// <summary>The extractor sidecar (&lt;id&gt;.data.bin) with its scene.json descriptors.</summary>
    public sealed class BiomeData
    {
        public readonly byte[] Bytes;
        public readonly SceneSidecarEntryV2[] Entries;

        public BiomeData(byte[] bytes, SceneSidecarEntryV2[] entries)
        {
            Bytes = bytes;
            Entries = entries ?? new SceneSidecarEntryV2[0];
        }

        public bool IsEmpty => Bytes == null || Bytes.Length == 0;

        public bool TryGet(string name, out SceneSidecarEntryV2 entry, out ArraySegment<byte> data)
        {
            entry = null;
            data = default;
            if (Bytes == null) return false;
            foreach (var e in Entries)
            {
                if (e == null || e.name != name) continue;
                if (e.offset < 0 || e.byteLength < 0 || e.offset + e.byteLength > Bytes.Length) return false;
                entry = e;
                data = new ArraySegment<byte>(Bytes, (int)e.offset, (int)e.byteLength);
                return true;
            }
            return false;
        }

        /// <summary>The entry as float32 (little endian), or null.</summary>
        public float[] Floats(string name)
        {
            if (!TryGet(name, out _, out var seg)) return null;
            var f = new float[seg.Count / 4];
            Buffer.BlockCopy(seg.Array, seg.Offset, f, 0, f.Length * 4);
            return f;
        }
    }

    /// <summary>Everything a biome script gets in Setup (spec 3.2).</summary>
    public sealed class BiomeContext
    {
        public string BiomeId;
        /// <summary>The biome root (engine origin; child of the stage).</summary>
        public Transform Root;
        public SceneMetaV2 Meta;
        public BiomeData Data;
        public CivilightFrame Frame;
        public CivilightLights Lights;
        /// <summary>scene.json params defaults (booleans 0/1), overridable by the host.</summary>
        public Dictionary<string, float> Params = new Dictionary<string, float>();
        /// <summary>The tune of this instance (never null; <see cref="BiomeTune.Empty"/> = the prototype look).</summary>
        public BiomeTune Tune { get; private set; } = BiomeTune.Empty;
        public int Layer;
        public bool LowDetail;
        /// <summary>Creates Civilight/Standard materials (custom stand-ins, spawned items).</summary>
        public CivilightMaterialBinder Binder;

        private Dictionary<string, Transform> _byKey;
        private Dictionary<string, float> _baseParams;

        /// <summary>
        /// Sets the tune and rebuilds <see cref="Params"/> = the scene.json defaults (as they were at the first call) with
        /// the tune's params on top. Only keys the scene declares are taken; values are clamped to the declared range.
        /// Biomes read Params every Tick, so this is all a live param change needs.
        /// </summary>
        public void SetTune(BiomeTune tune)
        {
            Tune = tune ?? BiomeTune.Empty;
            if (Params == null) Params = new Dictionary<string, float>();
            if (_baseParams == null) _baseParams = new Dictionary<string, float>(Params);
            foreach (var kv in _baseParams) Params[kv.Key] = kv.Value;
            foreach (var kv in Tune.Params)
            {
                if (!_baseParams.ContainsKey(kv.Key)) continue;
                float v = kv.Value;
                var decl = Meta != null && Meta.@params != null ? Array.Find(Meta.@params, p => p != null && p.key == kv.Key) : null;
                if (decl != null)
                {
                    if (decl.isBool) v = v >= 0.5f ? 1f : 0f;
                    else if (decl.max > decl.min) v = Mathf.Clamp(v, decl.min, decl.max);
                }
                Params[kv.Key] = v;
            }
        }

        public float Param(string key, float fallback = 0f) => Params != null && Params.TryGetValue(key, out var v) ? v : fallback;

        /// <summary>
        /// Node by key ("palm:0:trunk" matches anim:palm:0:trunk or item:palm:0:trunk), or by full name ("custom:water").
        /// Includes inactive nodes (hidden custom stand-ins, invisible items).
        /// </summary>
        public Transform Find(string key)
        {
            if (string.IsNullOrEmpty(key) || Root == null) return null;
            if (_byKey == null) Index();
            if (_byKey.TryGetValue(key, out var t) && t != null) return t;
            return null;
        }

        /// <summary>Every node whose key starts with <paramref name="prefix"/> (e.g. "floe:"), in hierarchy order.</summary>
        public List<Transform> FindAll(string prefix)
        {
            var list = new List<Transform>();
            if (Root == null) return list;
            foreach (var n in Root.GetComponentsInChildren<CivilightNode>(true))
                if (n != null && n.Key != null && n.Key.StartsWith(prefix, StringComparison.Ordinal)) list.Add(n.transform);
            return list;
        }

        public CivilightNode Node(string key)
        {
            var t = Find(key);
            return t != null ? t.GetComponent<CivilightNode>() : null;
        }

        /// <summary>Re-index after adding or renaming nodes.</summary>
        public void Index()
        {
            _byKey = new Dictionary<string, Transform>(StringComparer.Ordinal);
            if (Root == null) return;
            foreach (var n in Root.GetComponentsInChildren<CivilightNode>(true))
            {
                if (n == null) continue;
                var name = n.gameObject.name;
                if (!string.IsNullOrEmpty(name) && !_byKey.ContainsKey(name)) _byKey[name] = n.transform;
                if (!string.IsNullOrEmpty(n.Key) && !_byKey.ContainsKey(n.Key)) _byKey[n.Key] = n.transform;
            }
        }
    }

    /// <summary>Reflection registry of [CivilightBiome] classes (built once, lazily).</summary>
    public static class CivilightBiomeRegistry
    {
        private static Dictionary<string, Type> _types;

        public static bool Has(string biomeId)
        {
            Build();
            return !string.IsNullOrEmpty(biomeId) && _types.ContainsKey(biomeId);
        }

        public static ICivilightBiome Create(string biomeId)
        {
            Build();
            if (string.IsNullOrEmpty(biomeId) || !_types.TryGetValue(biomeId, out var t)) return null;
            try { return (ICivilightBiome)Activator.CreateInstance(t); }
            catch (Exception ex)
            {
                Debug.LogError($"[Civilight] Biome {biomeId} ({t.FullName}) could not be created: {ex}");
                return null;
            }
        }

        private static void Build()
        {
            if (_types != null) return;
            _types = new Dictionary<string, Type>(StringComparer.Ordinal);
            foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
            {
                Type[] types;
                try { types = asm.GetTypes(); }
                catch (ReflectionTypeLoadException ex) { types = ex.Types; }
                catch (Exception) { continue; }
                if (types == null) continue;
                foreach (var t in types)
                {
                    if (t == null || t.IsAbstract || !typeof(ICivilightBiome).IsAssignableFrom(t)) continue;
                    var attr = t.GetCustomAttribute<CivilightBiomeAttribute>(false);
                    if (attr == null) continue;
                    foreach (var id in attr.Ids)
                    {
                        if (string.IsNullOrEmpty(id)) continue;
                        if (_types.TryGetValue(id, out var prev))
                            Debug.LogWarning($"[Civilight] Biome id '{id}' registered by {prev.FullName} and {t.FullName}; keeping the first.");
                        else _types[id] = t;
                    }
                }
            }
        }
    }

    /// <summary>
    /// Lives on the biome root. Ticks the registered biome every frame itself (Tick(CivilightClock.Time, DeltaTime)),
    /// forwards pointers (ICivPointerTarget, found by CivilightDirector), and sorts transmissive items back to front by
    /// item origin per camera (engine.js :1637-1638) through their material render queues (3000..3099).
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class BiomeRuntime : MonoBehaviour, ICivPointerTarget
    {
        public string BiomeId = "";
        public BiomeContext Context { get; private set; }
        public ICivilightBiome Biome { get; private set; }

        private readonly List<CivilightNode> _transmissive = new List<CivilightNode>();
        private readonly List<KeyValuePair<float, CivilightNode>> _sort = new List<KeyValuePair<float, CivilightNode>>();
        private bool _hooked;

        /// <summary>Called by BiomeLoader after binding. <paramref name="biome"/> may be null (static biome).</summary>
        public void Init(BiomeContext ctx, ICivilightBiome biome)
        {
            Context = ctx;
            BiomeId = ctx?.BiomeId ?? "";
            RefreshTransmissive();
            Biome = biome;
            if (Biome != null)
            {
                try { Biome.Setup(ctx); }
                catch (Exception ex)
                {
                    Debug.LogError($"[Civilight] {BiomeId} Setup failed: {ex}");
                    Biome = null;
                }
            }
            if (ctx != null && !ctx.Tune.IsEmpty) ApplyTuneToBiome(ctx.Tune);
        }

        /// <summary>
        /// Live tune change (docs/spec/biome-tune.md), no reload: params into the context (the biome reads them in its
        /// next Tick), light and sky into the frame (applied at upload), the rest to the biome (ICivTunable: water colour).
        /// null or <see cref="BiomeTune.Empty"/> restores the prototype look.
        /// </summary>
        public void SetTune(BiomeTune tune)
        {
            tune = tune ?? BiomeTune.Empty;
            var ctx = Context;
            if (ctx == null) return;
            ctx.SetTune(tune);
            if (ctx.Frame != null) ctx.Frame.SetTune(tune);
            ApplyTuneToBiome(tune);
        }

        private void ApplyTuneToBiome(BiomeTune tune)
        {
            if (!(Biome is ICivTunable tunable)) return;
            try { tunable.ApplyTune(tune); }
            catch (Exception ex) { Debug.LogError($"[Civilight] {BiomeId} ApplyTune failed: {ex}"); }
        }

        /// <summary>Re-collect the transmissive nodes (call after a biome spawns or removes items).</summary>
        public void RefreshTransmissive()
        {
            _transmissive.Clear();
            foreach (var n in GetComponentsInChildren<CivilightNode>(true))
                if (n != null && n.MainMaterial != null && n.MainMaterial.IsKeywordEnabled(CivilightMaterialBinder.KeywordTrans))
                    _transmissive.Add(n);
        }

        private void OnEnable()
        {
            CivilightClock.Ensure();
            if (!_hooked)
            {
                RenderPipelineManager.beginCameraRendering += OnBeginCamera;
                _hooked = true;
            }
        }

        private void OnDisable()
        {
            if (_hooked)
            {
                RenderPipelineManager.beginCameraRendering -= OnBeginCamera;
                _hooked = false;
            }
        }

        private void Update()
        {
            if (Biome == null) return;
            try { Biome.Tick(CivilightClock.Time, CivilightClock.DeltaTime); }
            catch (Exception ex)
            {
                Debug.LogError($"[Civilight] {BiomeId} Tick failed: {ex}");
                Biome = null;
            }
        }

        public bool OnPointer(in CivPointer e)
        {
            if (Biome == null) return false;
            try { return Biome.OnPointer(e); }
            catch (Exception ex)
            {
                Debug.LogError($"[Civilight] {BiomeId} OnPointer failed: {ex}");
                return false;
            }
        }

        private void OnBeginCamera(ScriptableRenderContext ctx, Camera cam)
        {
            if (_transmissive.Count == 0 || cam == null) return;
            var frame = Context?.Frame;
            if (frame != null && CivilightFrame.For(cam) != frame) return;
            var eye = cam.transform.position;
            _sort.Clear();
            foreach (var n in _transmissive)
            {
                if (n == null || n.MainMaterial == null) continue;
                _sort.Add(new KeyValuePair<float, CivilightNode>((n.transform.position - eye).sqrMagnitude, n));
            }
            _sort.Sort((a, b) =>
            {
                int c = b.Key.CompareTo(a.Key);                 // far first
                return c != 0 ? c : a.Value.ItemIndex.CompareTo(b.Value.ItemIndex);   // ties: scene order, like the engine
            });
            for (int i = 0; i < _sort.Count; i++)
                _sort[i].Value.MainMaterial.renderQueue = CivilightMaterialBinder.QueueTransmissive + Mathf.Min(i, 99);
        }

        private void OnDestroy()
        {
            if (_hooked)
            {
                RenderPipelineManager.beginCameraRendering -= OnBeginCamera;
                _hooked = false;
            }
            if (Biome != null)
            {
                try { Biome.Dispose(); }
                catch (Exception ex) { Debug.LogError($"[Civilight] {BiomeId} Dispose failed: {ex}"); }
                Biome = null;
            }
            // Materials created for this instance (opaque shared + per-renderer transmissive) die with it.
            var mats = new HashSet<Material>();
            foreach (var n in GetComponentsInChildren<CivilightNode>(true))
            {
                if (n == null) continue;
                if (n.MainMaterial != null) mats.Add(n.MainMaterial);
                if (n.BackMaterial != null) mats.Add(n.BackMaterial);
            }
            foreach (var m in mats) Destroy(m);
        }
    }
}
