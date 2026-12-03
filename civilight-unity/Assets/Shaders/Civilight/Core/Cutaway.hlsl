#ifndef CIVILIGHT_CUTAWAY_INCLUDED
#define CIVILIGHT_CUTAWAY_INCLUDED

// Camera-facing wall cutaway (Unity only; the web prototype has no such thing). A biome with walls (cave) sets these
// globals per camera in beginCameraRendering: the wall rock between the camera and the room dissolves (dithered clip),
// the far walls stay. Shadows are NOT cut (CivShadow passes never call this), so light still falls as if the wall were there.
// Not in a CBUFFER: plain globals.
//   _CivCutA = (camera horizontal dir x, z (engine space, unit, from the room centre), strength 0..1, 0)
//   _CivCutB = (fade start, fade end along that dir from the centre, y fade start, y fade end (engine y))
float4 _CivCutA;
float4 _CivCutB;

float CivCutAmount(float3 wpEngine)
{
    if (_CivCutA.z <= 0.0) return 0.0;
    float d = dot(wpEngine.xz, _CivCutA.xy);
    return _CivCutA.z * smoothstep(_CivCutB.x, _CivCutB.y, d) * smoothstep(_CivCutB.z, _CivCutB.w, wpEngine.y);
}

// Interleaved gradient noise on the pixel, so the cut edge dissolves instead of popping.
void CivCutClip(float3 wpEngine, float2 pixel)
{
    float c = CivCutAmount(wpEngine);
    if (c <= 0.0) return;
    float n = frac(52.9829189 * frac(dot(pixel, float2(0.06711056, 0.00583715))));
    clip(n - c);
}

#endif
