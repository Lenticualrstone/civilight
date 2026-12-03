#ifndef CIVILIGHT_CRYSTAL_INPUT_INCLUDED
#define CIVILIGHT_CRYSTAL_INPUT_INCLUDED

// Material block and vertex stage of Civilight/Crystal. Identical in both passes (same CBUFFER, same vertex code, so the
// prepass depth and the shade pass depth agree bit for bit and ZTest LEqual never z-fights).
//
// Vertex data is raw engine data (extractor schema): POSITION / NORMAL are the world-space crystal mesh (the glb
// 'custom:crystal' node sits at the biome root), TEXCOORD_0 = (class + radius, along) and COLOR_0 = tint multiplier.
// crystal-cave.js :1006-1010: uv.x = class (0 selenite beam, 1 selenite blade, 2 geode amethyst, 3 quartz) + radius (< 1),
// uv.y = 0 root .. 1 tip, colour = per-crystal tint multiplier. crystal-forest.js: class 0..3 tree species, colour = tint.

#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
#include "Assets/Shaders/Civilight/Crystal/CrystalCommon.hlsl"
#include "Assets/Shaders/Civilight/Core/Frame.hlsl"
#include "Assets/Shaders/Civilight/Core/Cutaway.hlsl"

CBUFFER_START(UnityPerMaterial)
    float4 _Key0;       // cave key colours (linear): main, accent, quartz mix (forest ignores them)
    float4 _Key1;
    float4 _Key2;
    float4 _CrP;        // x glow, y pulse amplitude, z sparkle, w refraction (cave wat2.w; forest 1)
    CIV_CRYSTAL_CHIME_PROPERTIES
    float  _UvFlipY;    // 1: the importer flipped TEXCOORD_0.y (glTFast: v -> 1 - v), so along = 1 - uv.y
    float  _CivCutOn;   // 1: this set follows the wall cutaway (cave crystals on the walls); 0: never cut
CBUFFER_END

struct CrAttributes
{
    float3 positionOS : POSITION;
    float3 normalOS   : NORMAL;
    float2 uv         : TEXCOORD0;
    float4 color      : COLOR;
};

struct CrVaryings
{
    float4 positionCS : SV_POSITION;
    float3 positionWS : TEXCOORD0;   // Unity world
    float3 normalWS   : TEXCOORD1;   // Unity world, smooth radial normal
    float2 uv         : TEXCOORD2;
    float3 col        : TEXCOORD3;   // raw COLOR_0 (float, not clamped)
};

CrVaryings CrVert(CrAttributes i)
{
    CrVaryings o;
    float3 wp = TransformObjectToWorld(i.positionOS);
    o.positionWS = wp;
    o.normalWS = TransformObjectToWorldNormal(i.normalOS);
    o.positionCS = TransformWorldToHClip(wp);
    o.uv = i.uv;
    o.col = i.color.rgb;
    return o;
}

#endif

// Wall cutaway for crystals that sit in the cave walls (only when the set opted in with _CivCutOn).
void CrCutClip(CrVaryings v)
{
    if (_CivCutOn > 0.5) CivCutClip(CivToEnginePos(v.positionWS), v.positionCS.xy);
}
