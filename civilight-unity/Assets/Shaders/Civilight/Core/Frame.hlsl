#ifndef CIVILIGHT_FRAME_INCLUDED
#define CIVILIGHT_FRAME_INCLUDED

// Per-camera frame globals (engine.js Frame struct :471-486, packing :1567-1592). Set by CivilightFrame.cs in
// RenderPipelineManager.beginCameraRendering. All colours linear, all directions/positions in ENGINE space.
// Not in a CBUFFER: plain globals, so they never break SRP-batcher compatibility of the material CBUFFER.

#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
#include "EngineSpace.hlsl"

float  _CivTime;          // engine.time (sum of min(0.1, dt))
float4 _CivSunDir;        // xyz normalize(env.sunDir)
float4 _CivSunColor;      // rgb linear(sunColor) * sunIntensity, w sunIntensity
float4 _CivSkyTop;        // rgb
float4 _CivSkyHorizon;    // rgb
float4 _CivGround;        // rgb
float4 _CivAmbient;       // rgb additive ambient, w env intensity
float4 _CivSoftbox;       // xyz softbox direction, w intensity
float4 _CivFog;           // rgb fog colour, w density
float4 _CivMisc;          // near, far, shadow bias, transmissive shadow strength
float4 _CivLightInfo;     // x light count (0..8), y any haze (0/1)
float4 _CivLightPR[8];    // position (line: end A), falloff radius
float4 _CivLightEN[8];    // line end B (or position), kind (0 point, 1 line)
float4 _CivLightCol[8];   // rgb linear colour * intensity, w source size
float4 _CivLightHZ[8];    // haze strength, haze reach, 0, 0

float3 CivCameraPosEngine() { return CivToEnginePos(_WorldSpaceCameraPos.xyz); }

#endif
