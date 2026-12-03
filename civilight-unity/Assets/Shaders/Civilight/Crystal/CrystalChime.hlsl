#ifndef CIVILIGHT_CRYSTAL_CHIME_INCLUDED
#define CIVILIGHT_CRYSTAL_CHIME_INCLUDED

// Chime ring: a shell of light spreading from each tap (crystal-cave.js cvChime :1207-1221, crystal-forest.js cfChime
// :722-738). Up to 4 live rings. Reusable by every shader of the same biome (cave rock crust, wet film, pool, forest
// ground, grass, pond): declare CIV_CRYSTAL_CHIME_PROPERTIES inside the material CBUFFER, include this file after it,
// and let CrystalSet.ApplyChimeTo(material) fill the properties.
//
//   _Rip0.._Rip3    xyz ring origin (ENGINE space), w start time (CivilightClock.Time); w = -100 = unused
//   _RipC0.._RipC3  rgb ring tint (linear)
//   _ChimeP         x chime strength (opts.chime, default 1), y ripple speed (forest 0.85; cave uses 0.9 inside the function)
//
// Time is the global _CivTime (engine.time).

#include "Assets/Shaders/Civilight/Core/Frame.hlsl"
#include "Assets/Shaders/Civilight/Crystal/CrystalCommon.hlsl"   // CIV_CRYSTAL_CHIME_PROPERTIES

float3 CivChimeCaveOne(float3 wp, float4 r, float4 c)
{
    float age = _CivTime - r.w;
    if (age < 0.0 || age > 5.0) return float3(0.0, 0.0, 0.0);
    float d = distance(wp, r.xyz);
    float front = age * 0.9;
    float x = (d - front) / 0.07;
    float after = d < front ? exp(-(front - d) * 5.0) * 0.15 : 0.0;
    return c.rgb * ((exp(-x * x) + after) * exp(-age * 0.7) * smoothstep(0.0, 0.05, age) / (1.0 + d));
}

float3 CivChimeForestOne(float3 wp, float4 r, float4 c)
{
    float age = _CivTime - r.w;
    if (age < 0.0 || age > 6.0) return float3(0.0, 0.0, 0.0);
    float d = distance(wp, r.xyz);
    float front = age * _ChimeP.y;
    float x = (d - front) / 0.075;
    float band = exp(-x * x);
    float after = d < front ? exp(-(front - d) * 5.0) * 0.18 : 0.0;
    float k = (band + after) * exp(-age * 0.6) * smoothstep(0.0, 0.05, age) * (1.0 / (1.0 + d * 0.8));
    return c.rgb * k;
}

// wp in ENGINE space.
float3 CivChimeCave(float3 wp)
{
    float3 acc = CivChimeCaveOne(wp, _Rip0, _RipC0) + CivChimeCaveOne(wp, _Rip1, _RipC1)
               + CivChimeCaveOne(wp, _Rip2, _RipC2) + CivChimeCaveOne(wp, _Rip3, _RipC3);
    return acc * _ChimeP.x;
}

float3 CivChimeForest(float3 wp)
{
    float3 acc = CivChimeForestOne(wp, _Rip0, _RipC0) + CivChimeForestOne(wp, _Rip1, _RipC1)
               + CivChimeForestOne(wp, _Rip2, _RipC2) + CivChimeForestOne(wp, _Rip3, _RipC3);
    return acc * _ChimeP.x;
}

#endif
