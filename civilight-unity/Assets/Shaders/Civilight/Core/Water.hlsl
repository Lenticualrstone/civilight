#ifndef CIVILIGHT_WATER_INCLUDED
#define CIVILIGHT_WATER_INCLUDED

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Shared water library (spec 2.1 C-WaterLib). Verbatim ports of the coast water WGSL (scenes/coast.js WATER_WGSL
// :346-406 and the fs_water building blocks :432-543), parameter-driven so every water shader can use them
// (coast family, river, resort, aquarium, coral, alien, deep, uwcave, cavelake, cave pool, trav, mesa, cforest pond).
//
//   noise      CivHash21, CivHash22, CivVNoise, CivFoamTex
//   caustics   CivCellEdge (moving Voronoi F2-F1), CivCaustic
//   swell      CivSwellAt(p, t, swell)      swell = (dir x, dir z, amplitude, speed), the WaterU.swell vec4
//   screen     CivWaterUV, CivWaterSampleOpaque, CivWaterRawDepth, CivWaterEyeDepth, CivWaterFragEyeDepth,
//              CivWaterWorldFromDepth, CivWaterScreenUV, CivWaterRefractOffset, CivWaterRefract (with the
//              "refracted sample lies in front of the water" fallback)
//   optics     CivWaterTransmittance (Beer-Lambert), CivWaterFresnel, CivWaterSkyReflection, CivWaterSunGlint
//
// Conventions (spec 1.1):
//   - world / normal arguments named *E are ENGINE space (the WGSL body runs there); *WS are Unity world space.
//   - Screen uv: the URP screen uv of the fragment (GetNormalizedScreenSpaceUV), the same uv _CameraOpaqueTexture /
//     _CameraDepthTexture are sampled with. Engine uv is y-down; offsets computed in engine terms go through
//     CivWaterRefractOffset, which maps "down on screen" to this uv by projecting the camera's up vector (no
//     platform #if needed).
//   - Depth: WGSL linDepth(d) = eye depth = LinearEyeDepth(raw, _ZBufferParams) (reversed-Z safe).
// Requires the URP asset's Opaque Texture and Depth Texture (spec 1.7). Always float (spec 4).
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

#include "Frame.hlsl"
#include "Noise.hlsl"
#include "Env.hlsl"
#include "Brdf.hlsl"
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareOpaqueTexture.hlsl"
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"

// ───────────────────────────── noise ─────────────────────────────

float CivHash21(float2 p) { return frac(sin(dot(p, float2(127.1, 311.7))) * 43758.5453); }

float2 CivHash22(float2 p)
{
    float2 q = float2(dot(p, float2(127.1, 311.7)), dot(p, float2(269.5, 183.3)));
    return frac(sin(q) * 43758.5453);
}

float CivVNoise(float2 p)
{
    float2 i = floor(p);
    float2 f = frac(p);
    float2 u = f * f * (float2(3.0, 3.0) - 2.0 * f);
    float a = lerp(CivHash21(i), CivHash21(i + float2(1.0, 0.0)), u.x);
    float b = lerp(CivHash21(i + float2(0.0, 1.0)), CivHash21(i + float2(1.0, 1.0)), u.x);
    return lerp(a, b, u.y);
}

float CivFoamTex(float2 p, float t)
{
    float a = CivVNoise(p * 34.0 + float2(t * 0.35, -t * 0.2));
    float b = CivVNoise(p * 71.0 - float2(t * 0.25, t * 0.4));
    return a * 0.65 + b * 0.35;
}

// ───────────────────────────── caustics ─────────────────────────────

// Moving Voronoi edges (F2 - F1): thin bright network like caustics.
float CivCellEdge(float2 p, float t)
{
    float2 ip = floor(p);
    float2 fp = frac(p);
    float d1 = 8.0;
    float d2 = 8.0;
    [unroll] for (int j = -1; j <= 1; j++)
    {
        [unroll] for (int i = -1; i <= 1; i++)
        {
            float2 g = float2((float)i, (float)j);
            float2 hh = CivHash22(ip + g);
            float2 o = float2(0.5, 0.5) + 0.42 * sin(float2(t, t) * (float2(0.6, 0.6) + 0.5 * hh.yx) + 6.2831853 * hh);
            float d = length(g + o - fp);
            if (d < d1) { d2 = d1; d1 = d; }
            else if (d < d2) { d2 = d; }
        }
    }
    return d2 - d1;
}

float CivCaustic(float2 p, float t)
{
    float a = CivCellEdge(p * 7.0, t * 0.9);
    float b = CivCellEdge(p * 9.5 + float2(3.1, 1.7), t * 1.2);
    return exp(-a * 9.0) * 0.6 + exp(-b * 11.0) * 0.4;
}

// ───────────────────────────── swell ─────────────────────────────

// Gentle swell: x = height, yz = d/dx, d/dz. swell = (travel dir x, dir z, amplitude, speed). Engine-space p.
// CPU mirror: CoastSim.SwellAt (C#).
float3 CivSwellAt(float2 p, float t, float4 swell)
{
    float2 dir = normalize(swell.xy);
    float2 side = float2(-dir.y, dir.x);
    float2 dirs[3] = { dir, normalize(dir + side * 0.35), normalize(dir - side * 0.5) };
    const float ks[3] = { 11.0, 19.0, 31.0 };
    const float am[3] = { 1.0, 0.45, 0.2 };
    float h = 0.0;
    float2 gr = float2(0.0, 0.0);
    [unroll] for (int i = 0; i < 3; i++)
    {
        float k = ks[i];
        float2 d = dirs[i];
        float a = am[i] * swell.z;
        float w = sqrt(k * 2.5) * swell.w;
        float ph = dot(p, d) * k - t * w + (float)i * 1.7;
        h += a * sin(ph);
        gr += a * k * cos(ph) * d;
    }
    return float3(h, gr);
}

// ───────────────────────────── screen space ─────────────────────────────

// Screen uv of a fragment (SV_Position), as used for _CameraOpaqueTexture / _CameraDepthTexture.
float2 CivWaterUV(float4 positionCS) { return GetNormalizedScreenSpaceUV(positionCS); }

// engine.js sampleOpaque: clamped inside the viewport.
float3 CivWaterSampleOpaque(float2 uv) { return SampleSceneColor(clamp(uv, 0.001, 0.999)).rgb; }

// engine.js opaqueDepthAt (raw device depth of the opaque pass; the engine reads MSAA sample 0).
float CivWaterRawDepth(float2 uv) { return SampleSceneDepth(clamp(uv, 0.0, 1.0)); }

// engine.js linDepth.
float CivWaterEyeDepth(float rawDepth) { return LinearEyeDepth(rawDepth, _ZBufferParams); }

// linDepth of the fragment itself (WGSL linDepth(v.pos.z)).
float CivWaterFragEyeDepth(float3 positionWS) { return -TransformWorldToView(positionWS).z; }

// Unity world position of the opaque surface at (uv, raw depth): WGSL invViewProj * (ndc, d).
float3 CivWaterWorldFromDepth(float2 uv, float rawDepth)
{
#if !UNITY_REVERSED_Z
    rawDepth = lerp(UNITY_NEAR_CLIP_VALUE, 1.0, rawDepth);
#endif
    return ComputeWorldSpacePosition(uv, rawDepth, UNITY_MATRIX_I_VP);
}

// Screen uv of a Unity world position (inverse of CivWaterWorldFromDepth): WGSL viewProj then (x*0.5+0.5, 0.5-y*0.5).
float2 CivWaterScreenUV(float3 positionWS) { return ComputeNormalizedDeviceCoordinates(positionWS, UNITY_MATRIX_VP); }

// The WGSL refraction offset vec2(-Nv.x / aspect, Nv.y) * k (engine uv, y-down) expressed in the screen uv above.
// normalVS = view-space normal computed from the UNITY world normal (mul((float3x3)UNITY_MATRIX_V, nWS)), so x is
// never flipped twice (spec 1.1). The y sign comes from projecting the camera's up vector at this fragment.
float2 CivWaterRefractOffset(float3 normalVS, float k, float3 positionWS)
{
    float aspect = _ScaledScreenParams.x / _ScaledScreenParams.y;
    float3 camUpWS = float3(UNITY_MATRIX_I_V._m01, UNITY_MATRIX_I_V._m11, UNITY_MATRIX_I_V._m21);
    float upY = CivWaterScreenUV(positionWS + camUpWS * 0.01).y - CivWaterScreenUV(positionWS).y;
    float downSign = upY >= 0.0 ? -1.0 : 1.0;          // uv delta of "down on screen"
    return float2(-normalVS.x / aspect, normalVS.y * downSign) * k;
}

struct CivWaterRefraction
{
    float2 uv;      // refracted screen uv (unclamped, like the WGSL ruv)
    float raw;      // raw opaque depth at uv
};

// Screen-space refraction with the fallback of fs_water: when the refracted sample lies in front of the water
// surface (linDepth(dr) < surfD), use the straight-through sample.
CivWaterRefraction CivWaterRefract(float2 uv, float2 offset, float surfEye, float rawStraight)
{
    CivWaterRefraction r;
    r.uv = uv + offset;
    r.raw = CivWaterRawDepth(r.uv);
    if (CivWaterEyeDepth(r.raw) < surfEye)
    {
        r.uv = uv;
        r.raw = rawStraight;
    }
    return r;
}

// ───────────────────────────── optics ─────────────────────────────

// Beer-Lambert: deep = colour kept after 1 unit of water (linear), absorb = absorption scale (WaterU.deep.w).
float3 CivWaterTransmittance(float3 deep, float absorb, float pathL)
{
    float3 sigma = -log(max(deep, float3(0.002, 0.002, 0.002))) * absorb;
    return exp(-sigma * pathL);
}

// Schlick Fresnel of the water surface (f0 0.02 in fs_water).
float CivWaterFresnel(float nv, float f0) { return f0 + (1.0 - f0) * CivPow5(CivSat(1.0 - nv)); }

// Fresnel sky reflection colour: envColor(R, 0.05, 1) * ambient.w.
float3 CivWaterSkyReflection(float3 rE) { return CivEnvColor(rE, 0.05, 1.0) * _CivAmbient.w; }

// Key-light glint (GGX, a = 0.12², clamped to 40). Engine-space vectors; sh = shadow factor.
float3 CivWaterSunGlint(float3 nE, float3 vE, float3 lE, float nv, float sh, float f0)
{
    float3 h = normalize(lE + vE);
    float nl = CivSat(dot(nE, lE));
    float nh = CivSat(dot(nE, h));
    float vh = CivSat(dot(vE, h));
    float a = 0.12 * 0.12;
    float3 s = CivD_GGX(nh, a) * CivV_Smith(nv, nl, a) * (f0 + (1.0 - f0) * CivPow5(1.0 - vh)) * _CivSunColor.rgb * nl * sh;
    return min(s, float3(40.0, 40.0, 40.0));
}

// WGSL bad3: any component inf or NaN.
bool CivBad3(float3 c)
{
    uint3 b = asuint(c) & 0x7f800000u;
    return any(b == uint3(0x7f800000u, 0x7f800000u, 0x7f800000u));
}

#endif
