using System;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Scripting;
using global::Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Biomes.Mountains
{
    /// <summary>
    /// 산맥 (scenes/mountains.js createMountains). The static diorama (floor, terrain, skirt, conifers, stones) comes from
    /// the glb as Civilight/Standard items. This script owns the one run-time part of the web scene, the valley mist:
    ///   - the glb's custom:mist mesh (rounded box, 1764 indices) is drawn with Civilight/MountainMist, the port of
    ///     MIST_WGSL (height-falloff volume, 12-step ray march to the opaque depth / box exit), as onTransparent draw 1
    ///     (queue 3100, premultiplied blend, ZWrite Off);
    ///   - the web scene has no pointer reaction and nothing else in scene.update: createMountains' update is empty. The mist
    ///     drifts only with the frame time (_CivTime, the shader's F.camPos.w), so Tick has nothing to simulate;
    ///   - the uniform block is the sidecar entry "mountain-mist" (the WGSL MistU, 16 floats), rebuilt from the dims when the
    ///     sidecar is not shipped; viewer param "mist" (0 = off) scales MU.dims.w (live through SetMist).
    ///   seed / relief / snowLine / trees / stones change the baked terrain and need a re-extraction.
    /// </summary>
    [Preserve]
    [CivilightBiome("mountains")]
    public sealed class MountainsBiome : ICivilightBiome
    {
        public const string ShaderName = "Civilight/MountainMist";
        public const string MaterialResource = "CivilightMaterials/MountainMist";
        private const int Queue = 3100;   // onTransparent draw 1 (spec 1.7)

        public string Id => "mountains";

        private static readonly int DimsId = Shader.PropertyToID("_MistDims");
        private static readonly int HtsId = Shader.PropertyToID("_MistHts");
        private static readonly int ColId = Shader.PropertyToID("_MistCol");
        private static readonly int MiscId = Shader.PropertyToID("_MistMisc");

        private BiomeContext _ctx;
        private Material _material;
        private Renderer _renderer;
        private Vector4 _dims, _hts, _col, _misc;

        [Serializable]
        private sealed class DimsJson
        {
            [Serializable] public sealed class Slab { public double width = 2.3; public double depth = 2.3; public double radius = 0.24; }
            public Slab slab = new Slab();
            public double @base = 0.012;
            public double floor = 0.47;
            public double mistTop = 0.74;
        }

        [Serializable]
        private sealed class DimsWrapper { public DimsJson dims; }

        [Preserve]
        public MountainsBiome() { }

        public void Setup(BiomeContext ctx)
        {
            _ctx = ctx;
            BuildUniform(ctx);

            _material = CreateMaterial();
            if (_material == null)
            {
                Debug.LogError($"[Civilight] mountains: shader '{ShaderName}' is not in the build (Resources/{MaterialResource}.mat is created by " +
                               "MountainMistShaderSetup on editor load / pre-build). The valley mist is not drawn.");
                return;
            }
            _material.name = "mountains-mist";
            _material.renderQueue = Queue;
            ApplyUniform();

            var node = ctx.Find("mist");
            if (node == null) node = ctx.Find("custom:mist");
            var mr = node != null ? node.GetComponent<MeshRenderer>() : null;
            if (mr == null)
            {
                Debug.LogError("[Civilight] mountains: custom node 'mist' not found in the glb; no mist.");
                return;
            }
            _renderer = mr;
            node.gameObject.SetActive(true);   // BiomeLoader hides custom standIn=hide nodes
            CivilightMaterialBinder.ConfigureRenderer(mr);
            mr.shadowCastingMode = ShadowCastingMode.Off;
            mr.sharedMaterials = new[] { _material };
            mr.enabled = _dims.w > 0f;          // mist 0 = off (opts.mist, mountains.js:370)
        }

        public void Tick(float t, float dt)
        {
            // createMountains' update is empty; the drift is _CivTime inside the shader. Only the live viewer param mist.
            if (_ctx == null) return;
            float mist = Mathf.Max(0f, _ctx.Param("mist", _dims.w));
            if (mist != _dims.w) SetMist(mist);
        }

        public bool OnPointer(in CivPointer e)
        {
            return false;   // no press / tap reaction in mountains.js or viewer.html
        }

        /// <summary>mist strength (viewer "mist", 0..3): MU.dims.w. 0 hides the draw.</summary>
        public void SetMist(float v)
        {
            _dims.w = Mathf.Max(0f, v);
            ApplyUniform();
            if (_renderer != null) _renderer.enabled = _dims.w > 0f;
        }

        public void Dispose()
        {
            if (_renderer != null) _renderer.gameObject.SetActive(false);
            _renderer = null;
            if (_material != null)
            {
                if (Application.isPlaying) UnityEngine.Object.Destroy(_material);
                else UnityEngine.Object.DestroyImmediate(_material);
            }
            _material = null;
            _ctx = null;
        }

        private static Material CreateMaterial()
        {
            var template = Resources.Load<Material>(MaterialResource);
            if (template != null && template.shader != null && template.shader.isSupported) return new Material(template);
            var sh = Shader.Find(ShaderName);
            if (sh != null && sh.isSupported) return new Material(sh);
            return null;
        }

        private void ApplyUniform()
        {
            if (_material == null) return;
            _material.SetVector(DimsId, _dims);
            _material.SetVector(HtsId, _hts);
            _material.SetVector(ColId, _col);
            _material.SetVector(MiscId, _misc);
        }

        /// <summary>MistU (mountains.js writeU :390-397), from the sidecar block or rebuilt from dims + palette.</summary>
        private void BuildUniform(BiomeContext ctx)
        {
            var f = ctx.Data != null ? ctx.Data.Floats("mountain-mist") : null;
            if (f != null && f.Length >= 16)
            {
                _dims = new Vector4(f[0], f[1], f[2], f[3]);
                _hts = new Vector4(f[4], f[5], f[6], f[7]);
                _col = new Vector4(f[8], f[9], f[10], f[11]);
                _misc = new Vector4(f[12], f[13], f[14], f[15]);
            }
            else
            {
                var d = LoadDims(ctx.BiomeId);
                float hw = (float)(d.slab.width / 2.0), hd = (float)(d.slab.depth / 2.0);
                // the mesh is inset by 0.004; the uniform (ray box + edge fade) uses the full half extents, like writeU
                var mc = new Vector3(0.584f, 0.672f, 0.760f);   // linear(#C9D6E2)
                var entries = ctx.Meta != null && ctx.Meta.palette != null ? ctx.Meta.palette.entries : null;
                if (entries != null)
                    foreach (var e in entries)
                        if (e != null && e.key == "mist" && e.linear != null && e.linear.Length >= 3) mc = new Vector3(e.linear[0], e.linear[1], e.linear[2]);
                float b = (float)d.@base;
                _dims = new Vector4(hw, hd, (float)d.slab.radius, 1f);
                _hts = new Vector4(b + (float)d.floor - 0.02f, 0.085f, b + (float)d.mistTop, b);
                _col = new Vector4(mc.x, mc.y, mc.z, 7.0f);
                _misc = new Vector4(0.035f, 0f, 0f, 0f);
            }
            _dims.w = Mathf.Max(0f, ctx.Param("mist", _dims.w));
        }

        private static DimsJson LoadDims(string biomeId)
        {
            try
            {
                var ta = Resources.Load<TextAsset>($"Biomes/{biomeId}/scene");
                if (ta != null)
                {
                    var w = JsonUtility.FromJson<DimsWrapper>(ta.text);
                    if (w != null && w.dims != null && w.dims.slab != null && w.dims.slab.width > 0) return w.dims;
                }
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[Civilight] mountains: scene.json dims unreadable ({ex.Message}); using MOUNTAIN_DIMS.");
            }
            return new DimsJson();
        }
    }
}
