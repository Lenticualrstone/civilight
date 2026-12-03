using Civilight.Unity.Civilight.Core;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.RenderGraphModule;
using UnityEngine.Rendering.Universal;

namespace Civilight.Unity.Civilight.Render
{
    /// <summary>
    /// Screen-space light haze (engine.js :917-947, drawn last in the transparent pass :1640): closed-form in-scatter of
    /// each hazy point / line light along the view ray up to the opaque depth, added to the camera colour (alpha kept).
    /// Reads the lights from the CivilightFrame globals (_CivLightInfo / _CivLightPR / EN / Col / HZ, engine space) and
    /// _CameraDepthTexture (URP "Depth Texture" on). Skipped when the camera's frame has no hazy light.
    /// </summary>
    public sealed class CivilightHazeFeature : ScriptableRendererFeature
    {
        [Tooltip("Hidden/Civilight/Haze (assigned by CivilightProjectSetup so it ships in the build).")]
        public Shader shader;

        private Material _material;
        private CivilightHazePass _pass;

        public override void Create()
        {
            if (shader == null) shader = Shader.Find("Hidden/Civilight/Haze");
            if (_material != null) CoreUtils.Destroy(_material);
            _material = shader != null ? CoreUtils.CreateEngineMaterial(shader) : null;
            _pass = new CivilightHazePass { renderPassEvent = RenderPassEvent.AfterRenderingTransparents };
            _pass.ConfigureInput(ScriptableRenderPassInput.Depth);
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

    internal sealed class CivilightHazePass : ScriptableRenderPass
    {
        private sealed class PassData
        {
            public Material Material;
        }

        public Material Material;

        public CivilightHazePass()
        {
            profilingSampler = new ProfilingSampler("Civilight Haze");
        }

        public override void RecordRenderGraph(RenderGraph renderGraph, ContextContainer frameData)
        {
            if (Material == null) return;
            var cameraData = frameData.Get<UniversalCameraData>();
            var resourceData = frameData.Get<UniversalResourceData>();
            if (cameraData.cameraType == CameraType.Preview || cameraData.cameraType == CameraType.Reflection) return;

            // AnyHaze is refreshed by CivilightFrame.Upload in beginCameraRendering, i.e. for this camera, before recording.
            var frame = CivilightFrame.For(cameraData.camera);
            if (frame == null || !frame.AnyHaze) return;

            TextureHandle color = resourceData.activeColorTexture;
            TextureHandle depth = resourceData.cameraDepthTexture;
            if (!color.IsValid() || !depth.IsValid()) return;

            using (var builder = renderGraph.AddRasterRenderPass<PassData>("Civilight Haze", out var passData, profilingSampler))
            {
                passData.Material = Material;
                builder.UseTexture(depth, AccessFlags.Read);          // bound as the _CameraDepthTexture global by URP
                builder.UseAllGlobalTextures(true);                    // the shader reads that global
                builder.SetRenderAttachment(color, 0, AccessFlags.ReadWrite);   // additive onto the frame
                builder.SetRenderFunc((PassData d, RasterGraphContext ctx) =>
                {
                    ctx.cmd.DrawProcedural(Matrix4x4.identity, d.Material, 0, MeshTopology.Triangles, 3, 1);
                });
            }
        }
    }
}
