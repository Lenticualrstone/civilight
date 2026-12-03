#ifndef CIVILIGHT_FOG_INCLUDED
#define CIVILIGHT_FOG_INCLUDED

// engine.js fogMix :603-607 (exp2 distance fog). wp and camera in engine space (distance is space invariant).
#include "Frame.hlsl"

float3 CivFogMix(float3 c, float3 wpEngine)
{
    if (_CivFog.w <= 0.0) return c;
    float d = length(wpEngine - CivCameraPosEngine()) * _CivFog.w;
    return lerp(c, _CivFog.rgb, 1.0 - exp(-d * d));
}

#endif
