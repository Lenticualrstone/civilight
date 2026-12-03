using UnityEngine;
using UnityEngine.Experimental.Rendering;
using UnityEngine.Rendering;
using UnityEngine.Rendering.RenderGraphModule;
using UnityEngine.Rendering.Universal;

namespace Civilight.Unity.Civilight.Render
{
    /// <summary>
    /// The engine's bloom + composite (engine.js :844-908 bloom, :970-1033 composite, :1440-1464 chain, :1650-1689 passes),
    /// replacing URP post-processing (spec 1.9). Camera post-processing must be OFF and no Volume tonemapping/bloom used.
    ///
    ///   bloom chain: level 0 = half res, halving until min(w,h) &lt;= 8 or `levels` (6). Down: 13-tap, taps clamped to 256,
    ///                level 0 with the soft-knee prefilter (threshold 1.2, knee 0.7) and Karis weights. Up: 9-tap tent
    ///                (radius 1) added into the next larger level.
    ///   composite:   h = hdr * exposure + bloom0 * (strength / levelCount) * bloom; Khronos PBR Neutral; clamp;
    ///                sRGB + (ign(fragCoord) - 0.5) / 255; written back as linear (the sRGB back buffer re-encodes, so
    ///                the dither lands in sRGB like the engine). Alpha = the camera colour's alpha (transparent clears stay).
    ///
    /// Writes a new non-MSAA texture and makes it the camera colour, so URP's final blit presents it.
    /// </summary>
    public sealed class CivilightPostFeature : ScriptableRendererFeature
    {
        [Tooltip("Hidden/Civilight/Post (assigned by CivilightProjectSetup so it ships in the build).")]
        public Shader shader;

        [Header("engine.js createEngine defaults (viewer.html uses them for every biome)")]
        public float bloomStrength = 0.06f;
        public float bloomThreshold = 1.2f;
        public float bloomKnee = 0.7f;
        [Range(1, 8)] public int bloomLevels = 6;
        public float bloomRadius = 1f;
        [Tooltip("viewport.exposure (1 in every biome)")]
        public float exposure = 1f;
        [Tooltip("viewport.bloom (1 in every biome)")]
        public float viewportBloom = 1f;

        private Material _material;
        private CivilightPostPass _pass;

        public override void Create()
        {
            if (shader == null) shader = Shader.Find("Hidden/Civilight/Post");
            if (_material != null) CoreUtils.Destroy(_material);
            _material = shader != null ? CoreUtils.CreateEngineMaterial(shader) : null;
            _pass = new CivilightPostPass(this) { renderPassEvent = RenderPassEvent.AfterRenderingPostProcessing };
            _pass.requiresIntermediateTexture = true;
        }

        public override void AddRenderPasses(ScriptableRenderer renderer, ref RenderingData renderingData)
        {
            if (_pass == null || _material == null) return;
            _pass.Material = _material;
            renderer.EnqueuePass(_pass);
        }

        protected override void Dispose(bool disposing)
        {
            CoreUtils.Destroy(_material);
            _material = null;
        }
    }

    internal sealed class CivilightPostPass : ScriptableRenderPass
    {
        private const int PassDownPrefilter = 0;
        private const int PassDown = 1;
        private const int PassUp = 2;
        private const int PassComposite = 3;
        private const int MaxLevels = 8;

        private static readonly int SrcId = Shader.PropertyToID("_CivSrc");
        private static readonly int BloomId = Shader.PropertyToID("_CivBloom");
        private static readonly int TexelId = Shader.PropertyToID("_CivTexel");
        private static readonly int BloomPrmId = Shader.PropertyToID("_CivBloomPrm");
        private static readonly int PostPrmId = Shader.PropertyToID("_CivPostPrm");

        private sealed class BlitData
        {
            public Material Material;
            public int Pass;
            public TextureHandle Source;
            public TextureHandle Bloom;
            public Vector4 Texel;
            public Vector4 BloomPrm;
            public Vector4 PostPrm;
            public readonly MaterialPropertyBlock Props = new MaterialPropertyBlock();
        }

        private readonly CivilightPostFeature _feature;
        private readonly TextureHandle[] _levels = new TextureHandle[MaxLevels];
        private readonly Vector2Int[] _dims = new Vector2Int[MaxLevels];
        private bool _warnedBackBuffer;

        public Material Material;

        public CivilightPostPass(CivilightPostFeature feature)
        {
            _feature = feature;
            profilingSampler = new ProfilingSampler("Civilight Post");
        }

        public override void RecordRenderGraph(RenderGraph renderGraph, ContextContainer frameData)
        {
            var cameraData = frameData.Get<UniversalCameraData>();
            var resourceData = frameData.Get<UniversalResourceData>();
            if (Material == null) return;
            if (cameraData.renderType == CameraRenderType.Overlay) return;   // tone-map once per stack
            if (cameraData.cameraType == CameraType.Preview || cameraData.cameraType == CameraType.Reflection) return;
            if (resourceData.isActiveTargetBackBuffer)
            {
                if (!_warnedBackBuffer)
                {
                    Debug.LogWarning("[Civilight] Post pass skipped: the camera renders straight to the back buffer.");
                    _warnedBackBuffer = true;
                }
                return;
            }

            TextureHandle src = resourceData.activeColorTexture;
            if (!src.IsValid()) return;

            var f = _feature;
            int W = Mathf.Max(1, cameraData.cameraTargetDescriptor.width);
            int H = Mathf.Max(1, cameraData.cameraTargetDescriptor.height);

            // Same formats as the camera colour (HDR 64-bit = RGBA16F), single sample, no depth.
            var colorDesc = cameraData.cameraTargetDescriptor;
            colorDesc.msaaSamples = 1;
            colorDesc.depthStencilFormat = GraphicsFormat.None;
            colorDesc.depthBufferBits = 0;
            colorDesc.useMipMap = false;
            colorDesc.autoGenerateMips = false;
            colorDesc.bindMS = false;

            // Bloom levels use the camera colour format too (HDR Precision 64-bit = RGBA16F, the engine's rgba16float).
            var bloomDesc = colorDesc;

            // ── bloom chain (engine _resize: level 0 = half res, down to <= 8 px or `levels`) ──
            bool bloomOn = f.bloomStrength > 0f;
            int levelCap = bloomOn ? Mathf.Clamp(f.bloomLevels, 1, MaxLevels) : 0;
            int n = 0;
            int lw = W, lh = H;
            for (int i = 0; i < levelCap; i++)
            {
                lw = Mathf.Max(1, lw >> 1);
                lh = Mathf.Max(1, lh >> 1);
                var d = bloomDesc;
                d.width = lw;
                d.height = lh;
                _levels[i] = UniversalRenderer.CreateRenderGraphTexture(renderGraph, d, "_CivBloom" + i, false, FilterMode.Bilinear, TextureWrapMode.Clamp);
                _dims[i] = new Vector2Int(lw, lh);
                n++;
                if (Mathf.Min(lw, lh) <= 8) break;
            }

            var bloomPrm = new Vector4(f.bloomThreshold, f.bloomKnee, 0f, 0f);
            if (bloomOn)
            {
                for (int i = 0; i < n; i++)
                {
                    int sw = i == 0 ? W : _dims[i - 1].x;
                    int sh = i == 0 ? H : _dims[i - 1].y;
                    AddBlit(renderGraph, i == 0 ? "Civilight Bloom Prefilter" : "Civilight Bloom Down",
                        i == 0 ? src : _levels[i - 1], TextureHandle.nullHandle, _levels[i], i == 0 ? PassDownPrefilter : PassDown,
                        new Vector4(1f / sw, 1f / sh, 0f, 1f), bloomPrm, Vector4.zero, false);
                }
                for (int i = n - 2; i >= 0; i--)
                {
                    AddBlit(renderGraph, "Civilight Bloom Up", _levels[i + 1], TextureHandle.nullHandle, _levels[i], PassUp,
                        new Vector4(1f / _dims[i + 1].x, 1f / _dims[i + 1].y, 0f, f.bloomRadius), bloomPrm, Vector4.zero, true);
                }
            }

            // ── composite into a fresh target, which becomes the camera colour ──
            var dst = UniversalRenderer.CreateRenderGraphTexture(renderGraph, colorDesc, "_CivPostColor", false, FilterMode.Bilinear, TextureWrapMode.Clamp);
            float bloomScale = bloomOn ? f.bloomStrength / n * f.viewportBloom : 0f;
            AddBlit(renderGraph, "Civilight Composite", src, bloomOn ? _levels[0] : TextureHandle.nullHandle, dst, PassComposite,
                new Vector4(1f / W, 1f / H, 0f, 0f), bloomPrm, new Vector4(f.exposure, bloomScale, 0f, 0f), false);

            resourceData.cameraColor = dst;
        }

        private void AddBlit(RenderGraph renderGraph, string name, TextureHandle source, TextureHandle bloom, TextureHandle target,
            int pass, Vector4 texel, Vector4 bloomPrm, Vector4 postPrm, bool additive)
        {
            using (var builder = renderGraph.AddRasterRenderPass<BlitData>(name, out var data, profilingSampler))
            {
                data.Material = Material;
                data.Pass = pass;
                data.Source = source;
                data.Bloom = bloom;
                data.Texel = texel;
                data.BloomPrm = bloomPrm;
                data.PostPrm = postPrm;

                builder.UseTexture(source, AccessFlags.Read);
                if (bloom.IsValid()) builder.UseTexture(bloom, AccessFlags.Read);
                // The up pass blends onto the level's down result: keep its contents.
                builder.SetRenderAttachment(target, 0, additive ? AccessFlags.ReadWrite : AccessFlags.Write);
                builder.SetRenderFunc((BlitData d, RasterGraphContext ctx) =>
                {
                    var props = d.Props;
                    props.Clear();
                    RTHandle srcHandle = d.Source;
                    props.SetTexture(SrcId, srcHandle);
                    if (d.Bloom.IsValid())
                    {
                        RTHandle bloomHandle = d.Bloom;
                        props.SetTexture(BloomId, bloomHandle);
                    }
                    props.SetVector(TexelId, d.Texel);
                    props.SetVector(BloomPrmId, d.BloomPrm);
                    props.SetVector(PostPrmId, d.PostPrm);
                    ctx.cmd.DrawProcedural(Matrix4x4.identity, d.Material, d.Pass, MeshTopology.Triangles, 3, 1, props);
                });
            }
        }
    }
}
