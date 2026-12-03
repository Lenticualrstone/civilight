#ifndef CIVILIGHT_CAVE_COMMON_INCLUDED
#define CIVILIGHT_CAVE_COMMON_INCLUDED

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// crystal-cave.js COMMON_WGSL (:1160-1240), shared by Civilight/Cave/Rock, Pool, Beam, Drop and Mote.
//
// The WGSL uniform block CvU (one buffer for every cave pipeline) becomes plain per-material uniforms, filled by
// CaveUniforms.cs from the sidecar block "crystal-cave" (the values the web scene uploaded) plus the live viewer params:
//   _CvPrm   glow, pulse amp, chime strength, sparkle
//   _CvSh0   shaft: sun patch on the floor (engine xyz), beam radius
//   _CvSh1   shaft: unit direction toward the sun, beam intensity
//   _CvSh2   beam y bottom, beam y top, mote strength, drip count
//   _CvWater colour kept after 1 unit of water (linear), absorption scale
//   _CvWat2  caustics, ripple slope, mirror strength, refraction
//   _CvMisc  mirror segment count, cube base y, section fill, 0
//   _CvCols[4]  key colours (linear): main, accent, quartz, spare
//   _CvDrip[8]  drip: x, tip y, z, water level (engine)      _CvDripT[8]  period, phase, fall time, 0
//   _CvSegA[16] mirror: base xyz, radius                    _CvSegB[16]  mirror: tip xyz, key
// The tap rings (CvU rip / ripC) are the shared crystal chime properties (_Rip0.._Rip3, _RipC0.._RipC3, _ChimeP), filled by
// CrystalSet.ApplyChimeTo, so the rock, the pool and the motes ring with the crystals (Crystal/CrystalChime.hlsl).
// _CvE2W is the engine -> Unity world matrix of the biome root (EngineSpace.EngineToWorld), for the screen-space marches.
//
// The uniforms are outside UnityPerMaterial on purpose (arrays): these shaders are not SRP-Batcher compatible, like the
// particle shaders. Everything runs in ENGINE space (spec 1.1); always float (spec 4).
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

#include "Assets/Shaders/Civilight/Core/Frame.hlsl"
#include "Assets/Shaders/Civilight/Core/Noise.hlsl"
#include "Assets/Shaders/Civilight/Crystal/CrystalCommon.hlsl"

float4 _CvPrm;
float4 _CvSh0;
float4 _CvSh1;
float4 _CvSh2;
float4 _CvWater;
float4 _CvWat2;
float4 _CvMisc;
float4 _CvCols[4];
float4 _CvDrip[8];
float4 _CvDripT[8];
float4 _CvSegA[16];
float4 _CvSegB[16];
float4x4 _CvE2W;

CIV_CRYSTAL_CHIME_PROPERTIES

#include "Assets/Shaders/Civilight/Crystal/CrystalChime.hlsl"

#define CV_GRAV 2.8

// Engine space -> Unity world (the biome root's EngineToWorld; plain X mirror when never set).
float3 CvToWorldPos(float3 pE)
{
    if (_CvE2W._m33 == 0.0) return float3(-pE.x, pE.y, pE.z);
    return mul(_CvE2W, float4(pE, 1.0)).xyz;
}

float3 CvToWorldDir(float3 dE)
{
    if (_CvE2W._m33 == 0.0) return float3(-dE.x, dE.y, dE.z);
    return mul((float3x3)_CvE2W, dE);
}

// cvH33 (cvH3 = CrH3, the integer lattice hash)
float3 CvH33(float3 p)
{
    return float3(CrH3(p), CrH3(p + float3(17.0, 31.0, 7.0)), CrH3(p + float3(41.0, 3.0, 59.0)));
}

// cvH2: sin hash, two values
float2 CvH2(float2 p)
{
    float2 q = float2(dot(p, float2(127.1, 311.7)), dot(p, float2(269.5, 183.3)));
    return frac(sin(q) * 43758.5453);
}

// cvChime: the shared ring shell (identical formula, strength _ChimeP.x = CvU prm.z).
float3 CvChime(float3 wp) { return CivChimeCave(wp); }

// cvInside: how far inside the cavern a point is (0 at the open sides / outside .. 1 deep inside)
float CvInside(float3 wp)
{
    float open = min(1.15 - wp.x, 1.15 - wp.z);
    return smoothstep(0.02, 0.5, open) * (1.0 - smoothstep(2.0, 2.34, wp.y));   // smoothstep(2.34, 2.0, y)
}

// cvBox: signed distance to the cube (negative inside)
float CvBox(float3 wp)
{
    float2 q = abs(wp.xz) - (1.15 - 0.24).xx;
    float rr = length(max(q, float2(0.0, 0.0))) + min(max(q.x, q.y), 0.0) - 0.24;
    return max(rr, max(_CvMisc.y - wp.y, wp.y - _CvMisc.y - 2.29));
}

// cvDrip: (time since the last impact, 0 while hanging .. 1 when it lands)
float2 CvDrip(int i, float t)
{
    float4 T = _CvDripT[i];
    float c = frac((t + T.y) / T.x) * T.x;
    float hang = T.x - T.z;
    return float2(c, c > hang ? (c - hang) / T.z : 0.0);
}

float4 CvRip(int i)
{
    if (i == 0) return _Rip0;
    if (i == 1) return _Rip1;
    if (i == 2) return _Rip2;
    return _Rip3;
}

#endif
