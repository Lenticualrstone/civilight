#ifndef CIVILIGHT_NOISE_INCLUDED
#define CIVILIGHT_NOISE_INCLUDED

// Small helpers shared by every Civilight shader (engine.js WGSL_LIGHTING: sat, ign).
// Always float, never half (spec section 4: mobile precision).

#define CIV_PI 3.14159265

float CivSat(float x) { return clamp(x, 0.0, 1.0); }
float3 CivSat3(float3 x) { return clamp(x, 0.0, 1.0); }

// Interleaved gradient noise on the fragment's pixel coordinate (engine.js:511).
float CivIgn(float2 p)
{
    return frac(52.9829189 * frac(dot(p, float2(0.06711056, 0.00583715))));
}

#endif
