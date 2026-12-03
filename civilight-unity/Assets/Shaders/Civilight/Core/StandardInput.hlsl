#ifndef CIVILIGHT_STANDARD_INPUT_INCLUDED
#define CIVILIGHT_STANDARD_INPUT_INCLUDED

// Material block of Civilight/Standard (engine.js Obj :490-500, packMaterial :1702-1719). Identical in every pass
// (forward, DepthOnly, CivShadow) so the shader stays SRP-batcher compatible. All colours linear (set with
// Material.SetVector, never SetColor). Filled by CivilightMaterialBinder.cs.

#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

CBUFFER_START(UnityPerMaterial)
    float4 _BaseColor;          // rgb linear base, a unused (1)
    float  _Roughness;          // max(0.02, roughness)
    float  _Metal;
    float  _Clearcoat;
    float  _ClearcoatRoughness; // max(0.02, ·)
    float  _Specular;           // dielectric f0 scale (0.04 * specular)
    float4 _EmissiveHDR;        // rgb linear emissive * strength (HDR, unclamped)
    float  _Scatter;            // inner glow / inner-face brightness (O.emissive.w)
    float  _Transmission;
    float  _IOR;                // max(1.0001, ior)
    float  _Thickness;
    float  _Refraction;
    float4 _AttenColor;         // rgb linear attenuation colour
    float  _AttenDist;
    float  _Dispersion;
    float4 _Band0;              // rgb, start (0..1 along object Y)
    float4 _Band1;
    float4 _Band2;
    float4 _Band3;
    float4 _BandP;              // count, softness, yMin, yMax
    float  _VertexColorMix;     // 0/1
    float  _ReceiveShadow;      // 0/1
    float  _Cull;
    float  _ZWrite;
CBUFFER_END

struct CivAttributes
{
    float3 positionOS : POSITION;
    float3 normalOS   : NORMAL;
    float4 color      : COLOR;
};

struct CivVaryings
{
    float4 positionCS : SV_POSITION;
    float3 positionWS : TEXCOORD0;   // Unity world
    float3 normalWS   : TEXCOORD1;   // Unity world
    float3 color      : TEXCOORD2;   // raw COLOR_0 (float, not clamped)
    float  objY       : TEXCOORD3;   // object-space Y (bands); the glTF X flip leaves Y unchanged
};

CivVaryings CivVert(CivAttributes i)
{
    CivVaryings o;
    float3 wp = TransformObjectToWorld(i.positionOS);
    o.positionWS = wp;
    o.normalWS = TransformObjectToWorldNormal(i.normalOS);
    o.positionCS = TransformWorldToHClip(wp);
    o.color = i.color.rgb;
    o.objY = i.positionOS.y;
    return o;
}

#endif
