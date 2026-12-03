#ifndef CIVILIGHT_ENGINESPACE_INCLUDED
#define CIVILIGHT_ENGINESPACE_INCLUDED

// Engine space (spec 1.1): right-handed, Y up, origin at the biome root. Unity world -> engine space is
//   engine = Mirror(-x) * biomeRoot.worldToLocalMatrix * world
// which CivilightFrame (C#) uploads per camera as _CivWorldToEngine (see EngineSpace.cs / CivilightFrame.cs).
// Every Civilight fragment converts positionWS, normalWS and the camera position once and then runs the WGSL
// body verbatim. Screen-space work (view-space normals, refraction offsets) stays in Unity space.

float4x4 _CivWorldToEngine;

float4x4 CivWorldToEngineMatrix()
{
    // Never set (no CivilightFrame yet): plain X mirror around the Unity origin.
    if (_CivWorldToEngine._m33 == 0.0)
        return float4x4(-1, 0, 0, 0,  0, 1, 0, 0,  0, 0, 1, 0,  0, 0, 0, 1);
    return _CivWorldToEngine;
}

float3 CivToEnginePos(float3 positionWS) { return mul(CivWorldToEngineMatrix(), float4(positionWS, 1.0)).xyz; }
float3 CivToEngineDir(float3 dirWS) { return mul((float3x3)CivWorldToEngineMatrix(), dirWS); }

#endif
