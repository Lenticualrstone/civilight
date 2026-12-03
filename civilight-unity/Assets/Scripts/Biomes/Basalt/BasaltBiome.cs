using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Scripting;
using global::Civilight.Unity.Civilight.Core;
using global::Civilight.Unity.Civilight.Shared.Water;

namespace Civilight.Unity.Biomes.Basalt
{
    /// <summary>
    /// 주상절리 절벽 (scenes/basalt-cliffs.js createBasaltCliffs). The static diorama (floor, terrain, skirt, basalt columns,
    /// debris, steppe turf, 51 aqua glass columns + their opaque core) comes from the glb as Civilight/Standard items (the
    /// glass columns transmissive with innerFaces); this script owns what the web scene does at run time:
    ///   - the heavy sea: CoastSim 112x112 (damping 0.25) on the glb's custom:water mesh with Civilight/CoastWater, advanced by
    ///     <see cref="BasaltSurf"/>: sponge layer along the rim, wave sets launched from the open-sea side (wave maker),
    ///     breakers that throw spray bursts where the water piles up against a column (Civilight/Particles/BasaltSpray,
    ///     10 slots x 200 particles, queue 3101 right after the water);
    ///   - the glass columns' depth-only back-face pass (basalt-depth, onOpaque), as one extra material per glass renderer;
    ///   - press on the water = poke(-0.03, 0.05, 0.7), drag = wake (-0.0065, 0.03, 0.1) (CoastPointerSettings.Basalt);
    ///   - viewer params surf, spray, absorption, refraction, caustics, swell are read live. seed and glass change the
    ///     columns and need a re-extraction.
    /// The glass columns share one origin, so the engine's back-to-front sort is a tie that JS resolves by scene order
    /// (stable sort); BiomeRuntime's List.Sort is not stable, so this biome re-assigns the 51 queues with an ItemIndex
    /// tie-break after BiomeRuntime has run (it subscribes later to the same beginCameraRendering event).
    /// </summary>
    [Preserve]
    [CivilightBiome("basalt")]
    public sealed class BasaltBiome : ICivilightBiome, ICivTunable
    {
        public string Id => "basalt";

        private BiomeContext _ctx;
        private CoastWaterSurface _water;
        private BasaltSurf _surf;
        private Material _depthMaterial;
        private readonly List<CivilightNode> _glass = new List<CivilightNode>();
        private readonly List<KeyValuePair<float, CivilightNode>> _sort = new List<KeyValuePair<float, CivilightNode>>();
        private bool _hooked;
        private float _absorption = float.NaN, _refraction = float.NaN, _caustics = float.NaN, _swell = float.NaN;
        private readonly CivTuneRgb _body = new CivTuneRgb();

        [Preserve]
        public BasaltBiome() { }

        /// <summary>Tune water = the deep colour (WaterU.deep rgb).</summary>
        public void ApplyTune(BiomeTune tune)
        {
            if (_water == null) return;
            if (_body.Apply(ref _water.Uniform[3], tune != null ? tune.Water : null)) _water.ApplyUniform();
        }


        public void Setup(BiomeContext ctx)
        {
            _ctx = ctx;
            SetupWater(ctx);
            SetupGlass(ctx);
        }

        // ───────────────────────────── water ─────────────────────────────

        private void SetupWater(BiomeContext ctx)
        {
            var dims = CoastDims.Load(ctx.BiomeId);
            var s = new CoastWaterSettings
            {
                MeshKey = "water",
                SimEntry = "basalt-sim",
                UniformEntry = "basalt-water",
                Dims = dims,
                Damping = 0.25,                                   // new CoastSim({..., damping: 0.25})
                Absorption = ctx.Param("absorption", 1.1f),
                Refraction = ctx.Param("refraction", 1.0f),
                Caustics = ctx.Param("caustics", 0.7f),
                Swell = ctx.Param("swell", 0.0055f),
                SwellSpeed = 1.35f,
                SwellDir = new Vector2(-0.4472136f, -0.8944272f), // normalize(-0.45, 0, -0.9)
                Pointer = CoastPointerSettings.Basalt,
            };
            ApplyPalette(ctx, s);

            if (ctx.Data == null || ctx.Data.Floats(s.SimEntry) == null)
            {
                Debug.LogError("[Civilight] basalt: sidecar 'basalt-sim' missing (ship basalt.data.bin in StreamingAssets); no sea.");
                return;
            }
            _water = CoastWaterSurface.Create(ctx, s);
            if (_water == null) return;
            _absorption = s.Absorption; _refraction = s.Refraction; _caustics = s.Caustics; _swell = s.Swell;
            _surf = new BasaltSurf(ctx, _water, dims)
            {
                Surf = Mathf.Max(0f, ctx.Param("surf", 1f)),
                Spray = Mathf.Max(0f, ctx.Param("spray", 1f)),
            };
        }

        /// <summary>Uniform colours when the sidecar uniform is missing: scene.json palette (water, shallow, foam).</summary>
        private static void ApplyPalette(BiomeContext ctx, CoastWaterSettings s)
        {
            var entries = ctx.Meta?.palette?.entries;
            if (entries == null) return;
            foreach (var e in entries)
            {
                if (e == null || e.linear == null || e.linear.Length < 3) continue;
                var c = new Vector3(e.linear[0], e.linear[1], e.linear[2]);
                if (e.key == "water") s.Deep = c;
                else if (e.key == "shallow") s.Shallow = c;
                else if (e.key == "foam") s.Foam = c;
            }
        }

        // ───────────────────────────── glass columns ─────────────────────────────

        private void SetupGlass(BiomeContext ctx)
        {
            // adapters/basalt.mjs keys the 51 transmissive columns "glass:<n>" (scene order)
            foreach (var t in ctx.FindAll("glass:"))
            {
                var n = t.GetComponent<CivilightNode>();
                if (n != null && n.MainMaterial != null) _glass.Add(n);
            }
            if (_glass.Count == 0)
            {
                foreach (var n in ctx.Root.GetComponentsInChildren<CivilightNode>(true))
                    if (n != null && n.Transmissive && n.Role != "custom" && n.MainMaterial != null) _glass.Add(n);
                if (_glass.Count > 0) Debug.LogWarning("[Civilight] basalt: no 'glass:<n>' nodes (old scene.json); using every transmissive node.");
            }
            if (_glass.Count == 0) return;

            // basalt-depth (onOpaque): back faces of every glass column, depth only, so the water never paints over glass in
            // front of it. The web draws one merged mesh; here the same triangles ride on each glass renderer as one extra
            // material (the last submesh is re-drawn), which needs no readable mesh.
            _depthMaterial = CreateDepthMaterial();
            if (_depthMaterial != null)
            {
                foreach (var n in _glass)
                {
                    var r = n.Renderer != null ? n.Renderer : n.GetComponent<Renderer>();
                    if (r == null) continue;
                    var mats = r.sharedMaterials;
                    var next = new Material[mats.Length + 1];
                    for (int i = 0; i < mats.Length; i++) next[i] = mats[i];
                    next[mats.Length] = _depthMaterial;
                    r.sharedMaterials = next;
                }
            }
            else
            {
                Debug.LogError("[Civilight] basalt: shader 'Civilight/BasaltGlassDepth' is not in the build (Resources/CivilightMaterials/BasaltGlassDepth.mat is created by BasaltShaderSetup).");
            }

            RenderPipelineManager.beginCameraRendering += OnBeginCamera;
            _hooked = true;
        }

        private static Material CreateDepthMaterial()
        {
            var tpl = Resources.Load<Material>("CivilightMaterials/BasaltGlassDepth");
            if (tpl != null && tpl.shader != null && tpl.shader.isSupported) return new Material(tpl) { name = "basalt-glass-depth" };
            var sh = Shader.Find("Civilight/BasaltGlassDepth");
            if (sh != null && sh.isSupported) return new Material(sh) { name = "basalt-glass-depth" };
            return null;
        }

        /// <summary>
        /// engine.js:1637-1638 back to front by item origin, ties in scene order (JS stable sort). Runs after BiomeRuntime's
        /// own handler (same event, subscribed later) and overwrites its queues for these nodes.
        /// </summary>
        private void OnBeginCamera(ScriptableRenderContext rc, Camera cam)
        {
            if (cam == null || _glass.Count == 0 || _ctx == null) return;
            var frame = _ctx.Frame;
            if (frame != null && CivilightFrame.For(cam) != frame) return;
            Vector3 eye = cam.transform.position;
            _sort.Clear();
            foreach (var n in _glass)
            {
                if (n == null || n.MainMaterial == null) continue;
                _sort.Add(new KeyValuePair<float, CivilightNode>((n.transform.position - eye).sqrMagnitude, n));
            }
            _sort.Sort((a, b) =>
            {
                int c = b.Key.CompareTo(a.Key);                    // far first
                return c != 0 ? c : a.Value.ItemIndex.CompareTo(b.Value.ItemIndex);
            });
            for (int i = 0; i < _sort.Count; i++)
                _sort[i].Value.MainMaterial.renderQueue = CivilightMaterialBinder.QueueTransmissive + Mathf.Min(i, 99);
        }

        // ───────────────────────────── per frame / pointer ─────────────────────────────

        public void Tick(float t, float dt)
        {
            if (_water == null || _surf == null) return;
            _surf.Surf = Mathf.Max(0f, _ctx.Param("surf", 1f));
            _surf.Spray = Mathf.Max(0f, _ctx.Param("spray", 1f));
            ApplyLiveWaterParams();
            _surf.Update(t, dt);
        }

        /// <summary>The viewer's water sliders (absorption, refraction, caustics, swell) write into the water uniform.</summary>
        private void ApplyLiveWaterParams()
        {
            float a = _ctx.Param("absorption", _absorption), r = _ctx.Param("refraction", _refraction);
            float c = _ctx.Param("caustics", _caustics), s = _ctx.Param("swell", _swell);
            if (a == _absorption && r == _refraction && c == _caustics && s == _swell) return;
            _absorption = a; _refraction = r; _caustics = c; _swell = s;
            _water.Uniform[3].w = a;
            _water.Uniform[4].w = r;
            _water.Uniform[5].w = c;
            _water.Uniform[6].z = s;
            _water.ApplyUniform();
        }

        public bool OnPointer(in CivPointer e)
        {
            return _water != null && _water.HandlePointer(e, CoastPointerSettings.Basalt);
        }

        public void Dispose()
        {
            if (_hooked)
            {
                RenderPipelineManager.beginCameraRendering -= OnBeginCamera;
                _hooked = false;
            }
            _surf?.Dispose();
            _surf = null;
            _water?.Dispose();
            _water = null;
            if (_depthMaterial != null)
            {
                if (Application.isPlaying) UnityEngine.Object.Destroy(_depthMaterial);
                else UnityEngine.Object.DestroyImmediate(_depthMaterial);
                _depthMaterial = null;
            }
            _glass.Clear();
            _sort.Clear();
            _ctx = null;
        }
    }
}
