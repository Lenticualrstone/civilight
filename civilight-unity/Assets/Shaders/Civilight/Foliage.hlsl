#ifndef CIVILIGHT_FOLIAGE_INCLUDED
#define CIVILIGHT_FOLIAGE_INCLUDED

// Foliage vertex sway shared by the forward, DepthOnly and CivShadow passes (Foliage.shader).
// Port of FOLIAGE_COMMON swayOff (scenes/forest.js:986-1016, scenes/rainforest.js:1303-1333; the ruins variant
// scenes/ruins.js:1395-1410 is the same function with the gust front switched off and without the (1 + gustBoost)
// factor on the flutter term, see _WindC.w = 0 and _FlutterBoost = 0).
//
// Everything runs in ENGINE space: the sway position p is the vertex position in the biome's engine space (the web mesh
// vertices are world positions), the offset is computed there and taken back to Unity world with the inverse of
// _CivWorldToEngine. This is independent of how the mesh got into Unity (glTFast X-mirrored mesh under the biome root,
// or a FoliageRenderer instance matrix).
//
// Wind uniform, WGSL struct Wind { a, b, c, d } (forest.js:987-989):
//   _WindA  dir x, dir z (engine xz, normalised in the shader), strength, time scale
//   _WindB  gust boost (decaying press boost), flutter, translucency, roughness
//   _WindC  gust-front origin x, z (engine), start time (engine.time), amplitude (0 = off)
//   _WindD  specular, underside tint rgb (multiplies the colour of back faces)
// Vertex data: uv.x = sway amount, uv.y = phase; COLOR = leaf colour (linear, float); normal as authored.

#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
#include "Core/Frame.hlsl"

CBUFFER_START(UnityPerMaterial)
    float4 _WindA;
    float4 _WindB;
    float4 _WindC;
    float4 _WindD;
    float  _FlutterBoost;   // 1 = flutter scaled by (1 + gust boost) (forest, rainforest); 0 = not scaled (ruins)
    float  _BackScale;      // translucency scale: 0.35 forest / rainforest, 0.32 ruins
CBUFFER_END

struct FolAttributes
{
    float3 positionOS : POSITION;
    float3 normalOS   : NORMAL;
    float2 uv         : TEXCOORD0;   // x = sway amount, y = phase (raw data, never flipped)
    float4 color      : COLOR;
    UNITY_VERTEX_INPUT_INSTANCE_ID
};

// 3x3 inverse of the engine matrix applied to a direction (rows r0..r2: inverse columns = cross products / det).
// _CivWorldToEngine is a mirror * rigid transform (maybe uniformly scaled), so the det is never 0 when it is set.
float3 CivFolEngineToWorldDir(float3 dirE)
{
    float3x3 m = (float3x3)CivWorldToEngineMatrix();
    float3 r0 = m[0];
    float3 r1 = m[1];
    float3 r2 = m[2];
    float3 c0 = cross(r1, r2);
    float det = dot(r0, c0);
    det = abs(det) < 1e-12 ? 1.0 : det;
    return (c0 * dirE.x + cross(r2, r0) * dirE.y + cross(r0, r1) * dirE.z) / det;
}

// swayOff(p, n, amt, ph): engine-space displacement.
float3 CivFoliageSway(float3 p, float3 n, float amt, float ph)
{
    float T = _CivTime;
    float t = T * _WindA.w;
    float2 d = normalize(_WindA.xy + float2(1e-5, 0.0));
    float tr = dot(p.xz, d) * 3.0;
    float gust = 0.55 + 0.45 * sin(t * 0.7 - tr) * sin(t * 0.31 + 1.3 - tr * 0.5);
    float s1 = sin(t * 2.1 + ph - tr * 2.0);
    float s2 = sin(t * 3.3 + ph * 1.7);
    float k = amt * _WindA.z * (1.0 + _WindB.x);
    float2 h = d * k * (gust * 0.8 + 0.35 * s1) + float2(-d.y, d.x) * k * 0.3 * s2;
    float dy = -0.25 * k * gust;
    // a gust front running outward from the press point: the canopy shakes as it passes
    float age = T - _WindC.z;
    [branch]
    if (age > 0.0 && age < 9.0 && _WindC.w > 0.0)
    {
        float2 rv = p.xz - _WindC.xy;
        float r = length(rv);
        float x = (r - age * 1.25) / 0.38;
        float front = exp(-x * x) * exp(-age * 0.3) * _WindC.w;
        float2 rd = rv / max(r, 1e-3);
        float shake = sin(T * 12.0 + ph * 4.0 + r * 9.0);
        h += (rd * 1.4 + d * 0.8) * amt * front * (1.2 + 0.9 * shake) * 2.4;
        dy -= amt * front * 0.5;
    }
    float fl = amt * _WindB.y * sin(t * 7.0 + ph * 3.0) * lerp(1.0, 1.0 + _WindB.x, _FlutterBoost);
    return float3(h.x, dy, h.y) + n * fl;
}

// Unity world position of a vertex after the sway (positionWS / normalWS: Unity world, pre-sway).
float3 CivFoliageSwayWS(float3 positionWS, float3 normalWS, float amt, float ph)
{
    float3 pe = CivToEnginePos(positionWS);
    float3 ne = normalize(CivToEngineDir(normalWS));
    return positionWS + CivFolEngineToWorldDir(CivFoliageSway(pe, ne, amt, ph));
}

#endif
