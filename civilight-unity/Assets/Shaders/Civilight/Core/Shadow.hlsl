#ifndef CIVILIGHT_SHADOW_INCLUDED
#define CIVILIGHT_SHADOW_INCLUDED

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Civilight shadow sampling (engine.js shadowAt / pcf, :577-602). Contract between R1 (this file, the shaders)
// and R2 (CivilightShadowFeature, which renders the maps and sets every global below, per camera).
//
// Globals (all set by the shadow feature; when it never ran they are 0 and CivShadow returns 1 = lit):
//
//   Texture2D _CivShadowMap      map A: depth of the OPAQUE casters (+ biome onShadow casters). A depth texture
//                                 sampled with a comparison sampler (RenderTexture depth format, shadowSamplingMode =
//                                 CompareDepths; 2048 x 2048 like the engine).
//   Texture2D _CivShadowMapT     map B: depth of the TRANSMISSIVE casters. Bind any cleared map (or the same 1x1
//                                 "lit" map) when the scene has none, and set _CivShadowParams2.z = 0.
//   float4x4  _CivShadowMatrix   Unity WORLD position -> shadow texture coordinates, URP _MainLightWorldToShadow
//                                 convention: xy = uv 0..1 (platform uv-starts-at-top already folded in), z = the
//                                 depth value as stored in the map (reversed on UNITY_REVERSED_Z platforms, i.e.
//                                 GL.GetGPUProjectionMatrix(proj, true) then the 0.5 scale/bias on xy, and on xyz
//                                 for OpenGL-style clip z). The light camera is the engine's: lookAt(ctr + sun*2R, ctr),
//                                 ortho(+-R, +-R, 0.01, 4R) (engine.js:1552-1566), built in ENGINE space and taken to
//                                 Unity world with CivilightFrame.EngineToWorld (the biome root may be offset).
//   float4x4  _CivShadowViewProj Unity WORLD position -> light CLIP space (GPU projection), used by the CivShadow
//                                 caster pass of every Civilight shader. Set it before DrawRenderers.
//   float4    _CivShadowParams   x softness (texels, scene.shadow.softness, default 2.2)
//                                 y depth bias (scene.shadow.bias, default 0.0006, in the map's 0..1 depth units)
//                                 z enabled (1 = scene.shadow.enabled AND the maps for this camera are valid, else 0)
//                                 w transmissive strength (scene.shadow.transmissiveStrength, default 0.35)
//   float4    _CivShadowParams2  x 1 / map size (1/2048)
//                                 y normal offset in world units = (2R / mapSize) * 1.5 (engine Frame.shadow.x)
//                                 z 1 when map B holds transmissive casters, 0 when it is empty
//                                 w unused (0)
//
// Per-biome values (softness, bias, enabled, transmissiveStrength, fit) come from CivilightFrame.For(camera)
// (C#, Scripts/Civilight/Core/CivilightFrame.cs), which reads scene.json "shadow".
//
// Casters: every Civilight shader has a pass Name "CivShadow" / Tags { "LightMode" = "CivShadow" } (depth only,
// Cull Off, Offset 2,2 = WebGPU depthBias 2 / slopeScale 2). Map A = DrawRenderers(CivShadow, RenderQueueRange.opaque),
// map B = DrawRenderers(CivShadow, RenderQueueRange.transparent). Materials that must not cast
// (castShadow=false, innerFaces back walls) have the pass disabled with Material.SetShaderPassEnabled("CivShadow", false).
//
// Sampling: 12 Poisson taps rotated by ign(fragCoord) * 2pi, radius softness/mapSize; map B radius x 1.6;
// result = a * lerp(1, b, transmissiveStrength). Outside the map (uv or depth) = 1 (lit).
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
#include "Noise.hlsl"

TEXTURE2D_SHADOW(_CivShadowMap);
TEXTURE2D_SHADOW(_CivShadowMapT);
SAMPLER_CMP(sampler_CivLinearClampCompare);   // inline sampler: linear filter, clamp, comparison (engine: compare 'less', linear)

float4x4 _CivShadowMatrix;
float4x4 _CivShadowViewProj;
float4 _CivShadowParams;
float4 _CivShadowParams2;

static const float2 kCivPoisson[12] =
{
    float2(-0.326, -0.406), float2(-0.840, -0.074), float2(-0.696, 0.457), float2(-0.203, 0.621),
    float2(0.962, -0.195), float2(0.473, -0.480), float2(0.519, 0.767), float2(0.185, -0.893),
    float2(0.507, 0.064), float2(0.896, 0.412), float2(-0.322, -0.933), float2(-0.792, -0.598)
};

float CivPcfA(float2 uv, float z, float rad, float2 cs)
{
    float s = 0.0;
    [unroll] for (int i = 0; i < 12; i++)
    {
        float2 o = kCivPoisson[i];
        float2 r = float2(o.x * cs.x - o.y * cs.y, o.x * cs.y + o.y * cs.x);
        s += SAMPLE_TEXTURE2D_SHADOW(_CivShadowMap, sampler_CivLinearClampCompare, float3(uv + r * rad, z));
    }
    return s / 12.0;
}

float CivPcfB(float2 uv, float z, float rad, float2 cs)
{
    float s = 0.0;
    [unroll] for (int i = 0; i < 12; i++)
    {
        float2 o = kCivPoisson[i];
        float2 r = float2(o.x * cs.x - o.y * cs.y, o.x * cs.y + o.y * cs.x);
        s += SAMPLE_TEXTURE2D_SHADOW(_CivShadowMapT, sampler_CivLinearClampCompare, float3(uv + r * rad, z));
    }
    return s / 12.0;
}

// positionWS / normalWS: Unity world space (the normal offset is mirror invariant). fragCoord: SV_Position.xy.
float CivShadow(float3 positionWS, float3 normalWS, float2 fragCoord)
{
    if (_CivShadowParams.z < 0.5) return 1.0;
    float4 sc = mul(_CivShadowMatrix, float4(positionWS + normalWS * _CivShadowParams2.y, 1.0));
    float3 p = sc.xyz / max(sc.w, 1e-6);
    if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) return 1.0;
#if UNITY_REVERSED_Z
    if (p.z < 0.0) return 1.0;               // beyond the far plane (engine: ndc.z > 1)
    float z = p.z + _CivShadowParams.y;      // toward the light (engine: ndc.z - bias)
#else
    if (p.z > 1.0) return 1.0;
    float z = p.z - _CivShadowParams.y;
#endif
    float rad = _CivShadowParams.x * _CivShadowParams2.x;
    float rot = CivIgn(fragCoord) * 6.2831853;
    float2 cs = float2(cos(rot), sin(rot));
    float a = CivPcfA(p.xy, z, rad, cs);
    float b = 1.0;
    if (_CivShadowParams2.z > 0.5) b = CivPcfB(p.xy, z, rad * 1.6, cs);
    return a * lerp(1.0, b, _CivShadowParams.w);
}

// Two-argument form (task contract): derives the pixel coordinate for the PCF rotation from the position.
float CivShadow(float3 positionWS, float3 normalWS)
{
    float4 cs = TransformWorldToHClip(positionWS);
    float2 ndc = cs.xy / max(abs(cs.w), 1e-6);
    float2 fc = (ndc * 0.5 + 0.5) * _ScaledScreenParams.xy;
    return CivShadow(positionWS, normalWS, fc);
}

// Clip position for a CivShadow caster pass.
float4 CivShadowCasterClip(float3 positionWS)
{
    return mul(_CivShadowViewProj, float4(positionWS, 1.0));
}

#endif
