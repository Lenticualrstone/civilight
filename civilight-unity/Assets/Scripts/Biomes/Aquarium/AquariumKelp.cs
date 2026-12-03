using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using global::Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Biomes.Aquarium
{
    /// <summary>
    /// Kelp and seagrass (aquarium.js LIFE_WGSL vs_kelp / fs_kelp, drawn in onOpaque :972-979): the glb's custom:kelp mesh
    /// with the Civilight/AquariumKelp material (sway in the vertex shader, forward + depth pass, opaque queue, no shadow
    /// casting). The Civilight/Standard stand-in the loader put on the node is replaced.
    /// </summary>
    public sealed class AquariumKelp : IDisposable
    {
        public const string ShaderName = "Civilight/AquariumKelp";
        public const string MaterialResource = "CivilightMaterials/AquariumKelp";

        private static readonly int PrmId = Shader.PropertyToID("_KPrm");
        private static readonly int FlipVId = Shader.PropertyToID("_KFlipV");
        private static readonly int EngineToWorldId = Shader.PropertyToID("_KEngineToWorld");

        /// <summary>writeLife prm: kelp sway = 0.24 * sway, kelp tempo = 1 (aquarium.js:904).</summary>
        private Vector4 _prm = new Vector4(0f, 0.07f, 0.24f, 1f);
        private BiomeContext _ctx;
        private Material _material;
        private Renderer _renderer;
        private bool _disposed;

        public Material Material => _material;

        public static AquariumKelp Create(BiomeContext ctx, float sway)
        {
            if (ctx == null) return null;
            var k = new AquariumKelp { _ctx = ctx };
            k._prm.z = 0.24f * sway;

            var template = Resources.Load<Material>(MaterialResource);
            if (template != null && template.shader != null && template.shader.isSupported) k._material = new Material(template);
            else
            {
                var sh = Shader.Find(ShaderName);
                if (sh != null && sh.isSupported) k._material = new Material(sh);
            }
            if (k._material == null)
            {
                Debug.LogError($"[Civilight] {ctx.BiomeId}: shader '{ShaderName}' is not in the build (Resources/{MaterialResource}.mat is created by " +
                               "AquariumShaderSetup). The kelp keeps its Standard stand-in (no sway).");
                return k;
            }
            k._material.name = $"{ctx.BiomeId}-kelp";
            k._material.renderQueue = (int)RenderQueue.Geometry;   // opaque: lands in the opaque / depth copies the water reads

            var node = ctx.Find("kelp");
            var mf = node != null ? node.GetComponent<MeshFilter>() : null;
            if (mf == null || mf.sharedMesh == null)
            {
                Debug.LogError($"[Civilight] {ctx.BiomeId}: custom node 'kelp' not found; no kelp.");
                return k;
            }
            k._renderer = node.GetComponent<MeshRenderer>();
            if (k._renderer == null) return k;
            node.gameObject.SetActive(true);
            CivilightMaterialBinder.ConfigureRenderer(k._renderer);
            k._renderer.shadowCastingMode = ShadowCastingMode.Off;   // the web scene has no onShadow: kelp casts nothing
            k._renderer.sharedMaterials = new[] { k._material };
            k._material.SetFloat(FlipVId, DetectFlipV(mf.sharedMesh));
            // the sway moves vertices far outside the rest bounds (up to ~0.15 * sway); keep the kelp from being culled
            var b = mf.sharedMesh.bounds;
            b.Expand(1.2f);
            mf.sharedMesh.bounds = b;
            k.Tick();
            return k;
        }

        /// <summary>Viewer param sway (aq.opts.sway): kelp sway = 0.24 * sway.</summary>
        public void SetSway(float sway) { _prm.z = 0.24f * sway; }

        /// <summary>
        /// glTFast stores v as 1 - v (glTF uv origin is top-left); the kelp's uv.y is 0 at the root and 1 at the tip.
        /// Tips are higher than roots, so the sign of cov(uv.y, y) tells whether it was flipped (negative = flipped).
        /// Mesh not readable: assume the glTFast default (flipped).
        /// </summary>
        private static float DetectFlipV(Mesh m)
        {
            if (m == null || !m.isReadable) return 1f;
            var uv = new List<Vector2>();
            var vs = new List<Vector3>();
            m.GetUVs(0, uv);
            m.GetVertices(vs);
            int n = Math.Min(uv.Count, vs.Count);
            if (n == 0) return 1f;
            double mu = 0, my = 0;
            for (int i = 0; i < n; i++) { mu += uv[i].y; my += vs[i].y; }
            mu /= n; my /= n;
            double cov = 0;
            for (int i = 0; i < n; i++) cov += (uv[i].y - mu) * (vs[i].y - my);
            return cov < 0 ? 1f : 0f;
        }

        public void Tick()
        {
            if (_disposed || _material == null) return;
            _material.SetVector(PrmId, _prm);
            _material.SetMatrix(EngineToWorldId, _ctx.Frame != null ? _ctx.Frame.EngineToWorld : EngineSpace.EngineToWorld(_ctx.Root));
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            if (_renderer != null) _renderer.gameObject.SetActive(false);
            if (_material != null)
            {
                if (Application.isPlaying) UnityEngine.Object.Destroy(_material);
                else UnityEngine.Object.DestroyImmediate(_material);
            }
            _material = null;
        }
    }
}
