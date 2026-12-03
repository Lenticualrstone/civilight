#ifndef CIVILIGHT_DESERT_SAND_INPUT_INCLUDED
#define CIVILIGHT_DESERT_SAND_INPUT_INCLUDED

// Material block of Civilight/DesertSand (desert-gold.js COMMON_WGSL struct DesertU :279-287, 7 x vec4 = the 112-byte
// sidecar uniform "desert-gold" / "desert-black-sand"). Identical in every pass so the shader stays SRP-batcher compatible.

#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

CBUFFER_START(UnityPerMaterial)
    float4 _DDims;   // half width, half depth, corner radius, slab bottom y
    float4 _DWind;   // travel dir x, z, ripple cycles per unit, ripple slope
    float4 _DTint;   // glint tint (linear rgb), sparkle strength
    float4 _DSss;    // subsurface colour (linear), strength
    float4 _DHaze;   // grazing sheen colour (linear), unused
    float4 _DMisc;   // x drift speed, y crest facet blend, z grain strength, w sheen strength
    float4 _DSurf;   // x glint cell share, y dry specular, z roughness, w unused
    float  _DFlipV;  // 1 when the importer flipped TEXCOORD_0.y (glTFast does): the slip flag is read as 1 - v
CBUFFER_END

struct SandAttributes
{
    float3 positionOS : POSITION;
    float3 normalOS   : NORMAL;
    float2 uv         : TEXCOORD0;   // (crest mask, slip-face flag)
    float4 color      : COLOR;       // baked albedo (linear, float)
};

struct SandVaryings
{
    float4 positionCS : SV_POSITION;
    float3 positionWS : TEXCOORD0;   // Unity world
    float3 normalWS   : TEXCOORD1;   // Unity world
    float2 mk         : TEXCOORD2;   // crest mask, slip-face flag
    float3 alb        : TEXCOORD3;
};

SandVaryings SandVert(SandAttributes i)
{
    SandVaryings o;
    float3 ws = TransformObjectToWorld(i.positionOS);
    o.positionWS = ws;
    o.normalWS = TransformObjectToWorldNormal(i.normalOS);
    o.positionCS = TransformWorldToHClip(ws);
    o.mk = float2(i.uv.x, _DFlipV > 0.5 ? 1.0 - i.uv.y : i.uv.y);
    o.alb = i.color.rgb;
    return o;
}

#endif
