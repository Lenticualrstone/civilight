using System;
using System.Collections.Generic;
using Civilight.Unity.Civilight.Core;
using UnityEngine;
using UnityEngine.Experimental.Rendering;
using UnityEngine.Rendering;
using UnityEngine.Rendering.RenderGraphModule;
using UnityEngine.Rendering.Universal;

namespace Civilight.Unity.Civilight.Render
{
    /// <summary>
    /// The engine's own shadow maps (engine.js :1552-1566 fit, :1595-1604 passes, :577-602 sampling), replacing URP
    /// main-light shadows (spec 1.5). Per camera: the biome is <see cref="CivilightFrame.For"/>(camera); one ortho light
    /// camera fitted to that biome (scene.shadow.fit or the caster AABB) renders
    ///   map A (_CivShadowMap):  opaque casters (queue &lt;= 2500) + <see cref="ShadowCasters"/> (engine scene.onShadow)
    ///   map B (_CivShadowMapT): transmissive casters (queue &gt; 2500)
    /// with the LightMode "CivShadow" pass, and the globals of Shaders/Civilight/Core/Shadow.hlsl are set for that camera.
    ///
    /// Casters are drawn explicitly from the biome's renderers (not from the camera's culling results), so a caster outside
    /// the view frustum still shadows what is inside it, exactly like the engine (which draws every item).
    ///
    /// Recorded at <see cref="RenderPassEvent.BeforeRendering"/>: URP sets the camera properties right after that event, and
    /// this pass never touches the camera matrices anyway (casters use _CivShadowViewProj).
    /// </summary>
    public sealed class CivilightShadowFeature : ScriptableRendererFeature
    {
        /// <summary>
        /// Extra casters for map A, the engine's scene.onShadow (instanced foliage, cave rock drawn without a Renderer).
        /// Called inside the shadow pass for every camera whose frame is <c>frame</c>; draw with the material's
        /// "CivShadow" pass (e.g. cmd.DrawMeshInstanced(mesh, 0, mat, mat.FindPass("CivShadow"), matrices)). The pass
        /// vertex shader must use CivShadowCasterClip (_CivShadowViewProj).
        /// </summary>
        public delegate void ShadowCasterDraw(RasterCommandBuffer cmd, Camera camera, CivilightFrame frame);

        /// <summary>Biome scripts add their onShadow draws here (and remove them in Dispose).</summary>
        public static event ShadowCasterDraw ShadowCasters;

        [Tooltip("engine.js o.shadowSize")]
        public int mapSize = 2048;

        [Tooltip("Frames between re-collecting each biome's renderers (items spawned later are picked up).")]
        public int rendererRefreshFrames = 30;

        private CivilightShadowPass _pass;

        public override void Create()
        {
            _pass = new CivilightShadowPass(this) { renderPassEvent = RenderPassEvent.BeforeRendering };
        }

        public override void AddRenderPasses(ScriptableRenderer renderer, ref RenderingData renderingData)
        {
            if (_pass != null) renderer.EnqueuePass(_pass);
        }

        internal static ShadowCasterDraw CurrentCasters => ShadowCasters;
    }

    internal sealed class CivilightShadowPass : ScriptableRenderPass
    {
        private static readonly int MapAId = Shader.PropertyToID("_CivShadowMap");
        private static readonly int MapBId = Shader.PropertyToID("_CivShadowMapT");
        private static readonly int MatrixId = Shader.PropertyToID("_CivShadowMatrix");
        private static readonly int ViewProjId = Shader.PropertyToID("_CivShadowViewProj");
        private static readonly int ParamsId = Shader.PropertyToID("_CivShadowParams");
        private static readonly int Params2Id = Shader.PropertyToID("_CivShadowParams2");

        private static readonly ShaderTagId LightModeTag = new ShaderTagId("LightMode");
        private static readonly ShaderTagId CivShadowTag = new ShaderTagId(CivilightMaterialBinder.ShadowPass);
        private static readonly Dictionary<Shader, int> PassIndexCache = new Dictionary<Shader, int>();

        private const int EmptyMapSize = 16;

        private struct DrawItem
        {
            public Renderer Renderer;
            public Material Material;
            public int Submesh;
            public int Pass;
        }

        private sealed class RendererCache
        {
            public readonly List<Renderer> Renderers = new List<Renderer>();
            public bool Valid;
            public int Frame;
        }

        private sealed class PassData
        {
            public readonly List<DrawItem> Items = new List<DrawItem>();
            public bool SetGlobals;
            public bool InvokeCasters;
            public Matrix4x4 ShadowMatrix;
            public Matrix4x4 CasterViewProj;
            public Vector4 Params;
            public Vector4 Params2;
            public Camera Camera;
            public CivilightFrame Frame;
        }

        private readonly CivilightShadowFeature _feature;
        private readonly Dictionary<CivilightFrame, RendererCache> _renderers = new Dictionary<CivilightFrame, RendererCache>();
        private readonly List<Material> _materials = new List<Material>();
        private readonly List<DrawItem> _itemsA = new List<DrawItem>();
        private readonly List<DrawItem> _itemsB = new List<DrawItem>();
        private readonly List<CivilightFrame> _stale = new List<CivilightFrame>();

        public CivilightShadowPass(CivilightShadowFeature feature)
        {
            _feature = feature;
            profilingSampler = new ProfilingSampler("Civilight Shadow");
        }

        public override void RecordRenderGraph(RenderGraph renderGraph, ContextContainer frameData)
        {
            var cameraData = frameData.Get<UniversalCameraData>();
            if (cameraData.renderType == CameraRenderType.Overlay) return;   // the base camera already set the globals

            var cam = cameraData.camera;
            var frame = CivilightFrame.For(cam);
            var settings = frame != null ? frame.Shadow : null;
            bool enabled = frame != null && settings != null && settings.Enabled;

            int size = Mathf.Max(16, _feature != null ? _feature.mapSize : 2048);
            _itemsA.Clear();
            _itemsB.Clear();

            var shadowMatrix = Matrix4x4.identity;
            var casterVP = Matrix4x4.identity;
            float normalOffset = 0f;
            if (enabled)
            {
                ComputeLight(frame, out shadowMatrix, out casterVP, out float radius);
                normalOffset = (2f * radius / size) * 1.5f;   // engine Frame.shadow.x
                CollectCasters(frame);
            }
            bool anyB = enabled && _itemsB.Count > 0;

            // Engine packing: shadow = (normalOffset, 1/SS, softness, enabled), misc.zw = (bias, transStrength).
            var prm = enabled
                ? new Vector4(settings.Softness, settings.Bias, 1f, settings.TransmissiveStrength)
                : new Vector4(2.2f, 0.0006f, 0f, 0.35f);
            var prm2 = new Vector4(1f / size, normalOffset, anyB ? 1f : 0f, 0f);

            // The map texture is created like URP's own main-light shadow map (ShadowUtils.GetTemporaryShadowTextureDescriptor).
            TextureHandle mapA = CreateShadowMap(renderGraph, enabled ? size : EmptyMapSize, "_CivShadowMap");
            TextureHandle mapB = CreateShadowMap(renderGraph, anyB ? size : EmptyMapSize, "_CivShadowMapT");

            // Map A: also sets every non-texture global (one place, before anything of this camera draws).
            using (var builder = renderGraph.AddRasterRenderPass<PassData>("Civilight Shadow A", out var passData, profilingSampler))
            {
                passData.Items.Clear();
                passData.Items.AddRange(_itemsA);
                passData.SetGlobals = true;
                passData.InvokeCasters = enabled;
                passData.ShadowMatrix = shadowMatrix;
                passData.CasterViewProj = casterVP;
                passData.Params = prm;
                passData.Params2 = prm2;
                passData.Camera = cam;
                passData.Frame = frame;

                builder.SetRenderAttachmentDepth(mapA, AccessFlags.Write);
                builder.AllowPassCulling(false);                 // only consumed through a global texture
                builder.AllowGlobalStateModification(true);
                builder.SetGlobalTextureAfterPass(mapA, MapAId);
                builder.SetRenderFunc((PassData data, RasterGraphContext ctx) => Execute(data, ctx.cmd));
            }

            using (var builder = renderGraph.AddRasterRenderPass<PassData>("Civilight Shadow B", out var passData, profilingSampler))
            {
                passData.Items.Clear();
                if (anyB) passData.Items.AddRange(_itemsB);
                passData.SetGlobals = false;
                passData.InvokeCasters = false;
                passData.CasterViewProj = casterVP;
                passData.Camera = cam;
                passData.Frame = frame;

                builder.SetRenderAttachmentDepth(mapB, AccessFlags.Write);
                builder.AllowPassCulling(false);
                builder.AllowGlobalStateModification(true);
                builder.SetGlobalTextureAfterPass(mapB, MapBId);
                builder.SetRenderFunc((PassData data, RasterGraphContext ctx) => Execute(data, ctx.cmd));
            }

            PruneCache();
        }

        private static void Execute(PassData data, RasterCommandBuffer cmd)
        {
            if (data.SetGlobals)
            {
                cmd.SetGlobalMatrix(MatrixId, data.ShadowMatrix);
                cmd.SetGlobalVector(ParamsId, data.Params);
                cmd.SetGlobalVector(Params2Id, data.Params2);
            }
            cmd.SetGlobalMatrix(ViewProjId, data.CasterViewProj);

            var items = data.Items;
            for (int i = 0; i < items.Count; i++)
            {
                var it = items[i];
                if (it.Renderer == null || it.Material == null) continue;
                cmd.DrawRenderer(it.Renderer, it.Material, it.Submesh, it.Pass);
            }

            if (data.InvokeCasters)
            {
                var casters = CivilightShadowFeature.CurrentCasters;
                if (casters != null)
                {
                    foreach (CivilightShadowFeature.ShadowCasterDraw d in casters.GetInvocationList())
                    {
                        try { d(cmd, data.Camera, data.Frame); }
                        catch (Exception ex) { Debug.LogException(ex); }
                    }
                }
            }
        }

        private static TextureHandle CreateShadowMap(RenderGraph renderGraph, int size, string name)
        {
            var depthFormat = GraphicsFormatUtility.GetDepthStencilFormat(32, 0);
            var rtd = new RenderTextureDescriptor(size, size, GraphicsFormat.None, depthFormat);
            rtd.shadowSamplingMode = SystemInfo.SupportsRenderTextureFormat(RenderTextureFormat.Shadowmap)
                ? ShadowSamplingMode.CompareDepths
                : ShadowSamplingMode.None;
            rtd.msaaSamples = 1;
            // clear = true: cleared to the far plane, i.e. "lit" everywhere until a caster writes.
            return UniversalRenderer.CreateRenderGraphTexture(renderGraph, rtd, name, true, FilterMode.Bilinear, TextureWrapMode.Clamp);
        }

        /// <summary>
        /// engine.js :1552-1566, built in ENGINE space (so the map is the engine's, texel for texel) and taken to Unity
        /// world with the biome's WorldToEngine (X mirror + root offset).
        /// </summary>
        private static void ComputeLight(CivilightFrame frame, out Matrix4x4 shadowMatrix, out Matrix4x4 casterViewProj, out float radius)
        {
            frame.ComputeShadowFit(out Vector3 ctr, out radius);
            radius = Mathf.Max(radius, 1e-3f);
            var sun = frame.SunDirEngine;
            sun = sun.sqrMagnitude > 1e-12f ? sun.normalized : Vector3.up;
            var eye = ctr + sun * (radius * 2f);
            var up = Mathf.Abs(sun.y) > 0.99f ? new Vector3(0f, 0f, 1f) : Vector3.up;

            Matrix4x4 viewEngine = LookAtRH(eye, ctr, up);
            Matrix4x4 view = viewEngine * frame.WorldToEngine;   // Unity world -> light view (right-handed, looks down -z)
            // OpenGL-convention ortho (z -1..1); the WebGPU 0..1 ortho differs only by the depth remap the GPU matrix does.
            Matrix4x4 proj = Matrix4x4.Ortho(-radius, radius, -radius, radius, 0.01f, radius * 4f);

            casterViewProj = GL.GetGPUProjectionMatrix(proj, true) * view;
            shadowMatrix = ShadowTransform(proj, view);
        }

        /// <summary>gl-matrix / engine mat4.lookAt: z = normalize(eye - target), x = normalize(cross(up, z)), y = cross(z, x).</summary>
        private static Matrix4x4 LookAtRH(Vector3 eye, Vector3 target, Vector3 up)
        {
            var z = (eye - target).normalized;
            var x = Vector3.Cross(up, z);
            x = x.sqrMagnitude > 1e-12f ? x.normalized : Vector3.right;
            var y = Vector3.Cross(z, x);
            var m = Matrix4x4.identity;
            m.SetRow(0, new Vector4(x.x, x.y, x.z, -Vector3.Dot(x, eye)));
            m.SetRow(1, new Vector4(y.x, y.y, y.z, -Vector3.Dot(y, eye)));
            m.SetRow(2, new Vector4(z.x, z.y, z.z, -Vector3.Dot(z, eye)));
            m.SetRow(3, new Vector4(0f, 0f, 0f, 1f));
            return m;
        }

        /// <summary>URP ShadowUtils.GetShadowTransform (private there): world -> (uv, stored depth) of a map rendered with
        /// GL.GetGPUProjectionMatrix(proj, true) * view.</summary>
        private static Matrix4x4 ShadowTransform(Matrix4x4 proj, Matrix4x4 view)
        {
            if (SystemInfo.usesReversedZBuffer)
            {
                proj.m20 = -proj.m20;
                proj.m21 = -proj.m21;
                proj.m22 = -proj.m22;
                proj.m23 = -proj.m23;
            }
            var worldToShadow = proj * view;
            var scaleBias = Matrix4x4.identity;
            scaleBias.m00 = 0.5f;
            scaleBias.m11 = 0.5f;
            scaleBias.m22 = 0.5f;
            scaleBias.m03 = 0.5f;
            scaleBias.m13 = 0.5f;
            scaleBias.m23 = 0.5f;
            return scaleBias * worldToShadow;
        }

        /// <summary>
        /// Every active renderer under the biome root whose material has an enabled "CivShadow" pass: queue &lt;= 2500 to
        /// map A, above to map B (engine: castShadow !== false, split by item.transmissive). Custom and floor nodes cast
        /// only when their material keeps the pass enabled (the binder disables it for castShadow=false).
        /// </summary>
        private void CollectCasters(CivilightFrame frame)
        {
            if (!_renderers.TryGetValue(frame, out var cache))
            {
                cache = new RendererCache();
                _renderers[frame] = cache;
            }
            int interval = Mathf.Max(1, _feature != null ? _feature.rendererRefreshFrames : 30);
            if (!cache.Valid || Time.frameCount - cache.Frame >= interval || Time.frameCount < cache.Frame)
            {
                cache.Valid = true;
                cache.Renderers.Clear();
                frame.GetComponentsInChildren(true, cache.Renderers);
                cache.Frame = Time.frameCount;
            }

            var list = cache.Renderers;
            for (int i = 0; i < list.Count; i++)
            {
                var r = list[i];
                if (r == null || !r.enabled || !r.gameObject.activeInHierarchy) continue;
                if (!(r is MeshRenderer) && !(r is SkinnedMeshRenderer)) continue;

                int subCount = SubmeshCount(r);
                if (subCount <= 0) continue;
                _materials.Clear();
                r.GetSharedMaterials(_materials);
                for (int m = 0; m < _materials.Count; m++)
                {
                    var mat = _materials[m];
                    if (mat == null) continue;
                    int pass = CivShadowPassIndex(mat);
                    if (pass < 0) continue;
                    var item = new DrawItem { Renderer = r, Material = mat, Submesh = Mathf.Min(m, subCount - 1), Pass = pass };
                    if (mat.renderQueue > (int)RenderQueue.GeometryLast) _itemsB.Add(item);
                    else _itemsA.Add(item);
                }
            }
        }

        private static int SubmeshCount(Renderer r)
        {
            if (r is SkinnedMeshRenderer smr) return smr.sharedMesh != null ? smr.sharedMesh.subMeshCount : 0;
            if (r.TryGetComponent<MeshFilter>(out var mf) && mf.sharedMesh != null) return mf.sharedMesh.subMeshCount;
            return 0;
        }

        private static int CivShadowPassIndex(Material mat)
        {
            var shader = mat.shader;
            if (shader == null) return -1;
            if (!PassIndexCache.TryGetValue(shader, out int index))
            {
                index = -1;
                for (int p = 0; p < shader.passCount; p++)
                {
                    if (shader.FindPassTagValue(p, LightModeTag) == CivShadowTag) { index = p; break; }
                }
                PassIndexCache[shader] = index;
            }
            if (index < 0) return -1;
            return mat.GetShaderPassEnabled(CivilightMaterialBinder.ShadowPass) ? index : -1;
        }

        private void PruneCache()
        {
            if (_renderers.Count == 0) return;
            _stale.Clear();
            foreach (var kv in _renderers)
                if (kv.Key == null) _stale.Add(kv.Key);
            foreach (var k in _stale) _renderers.Remove(k);
        }
    }
}
