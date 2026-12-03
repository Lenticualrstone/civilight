#ifndef CIVILIGHT_CRYSTAL_COMMON_INCLUDED
#define CIVILIGHT_CRYSTAL_COMMON_INCLUDED

// Helpers shared by the crystal cave / crystal forest shaders (crystal-cave.js COMMON_WGSL :1180-1226 and
// crystal-forest.js COMMON_WGSL :712-744). Engine space, always float. No material properties here.

#include "Assets/Shaders/Civilight/Core/Noise.hlsl"

// Put this inside the material's CBUFFER (UnityPerMaterial) of every shader that draws the chime ring; fill it with
// CrystalSet.ApplyChimeTo(material). Rings: _Rip0.._Rip3 xyz origin (ENGINE space), w start time (-100 = unused);
// _RipC0.._RipC3 rgb tint (linear); _ChimeP x strength, y ripple speed (forest 0.85).
#define CIV_CRYSTAL_CHIME_PROPERTIES \
    float4 _Rip0; float4 _Rip1; float4 _Rip2; float4 _Rip3; \
    float4 _RipC0; float4 _RipC1; float4 _RipC2; float4 _RipC3; \
    float4 _ChimeP;

// Integer hash of a lattice point (crystal-cave.js cvH3). WGSL: vec3u(vec3i(p) + 8192), u32 wrap-around multiplies.
float CrH3(float3 p)
{
    uint3 q = uint3(int3(p) + int3(8192, 8192, 8192));
    uint h = (q.x * 1664525u) ^ (q.y * 1013904223u) ^ (q.z * 2654435761u);
    h = (h ^ (h >> 16u)) * 2246822519u;
    h = (h ^ (h >> 13u)) * 3266489917u;
    h = h ^ (h >> 16u);
    return float(h) * (1.0 / 4294967295.0);
}

// crystal-forest.js cfHash3 (sin hash)
float CrHashSin3(float3 p)
{
    return frac(sin(dot(p, float3(12.9898, 78.233, 37.719))) * 43758.5453);
}

// value noise 0..1 with analytic gradient: (value, d/dx, d/dy, d/dz) (crystal-cave.js cvVnd)
float4 CrVnd(float3 x)
{
    float3 i = floor(x);
    float3 f = frac(x);
    float3 u = f * f * (3.0 - 2.0 * f);
    float3 du = 6.0 * f * (1.0 - f);
    float a = CrH3(i);
    float b = CrH3(i + float3(1.0, 0.0, 0.0));
    float c = CrH3(i + float3(0.0, 1.0, 0.0));
    float d = CrH3(i + float3(1.0, 1.0, 0.0));
    float e = CrH3(i + float3(0.0, 0.0, 1.0));
    float g = CrH3(i + float3(1.0, 0.0, 1.0));
    float h = CrH3(i + float3(0.0, 1.0, 1.0));
    float k = CrH3(i + float3(1.0, 1.0, 1.0));
    float k1 = b - a;
    float k2 = c - a;
    float k3 = e - a;
    float k4 = a - b - c + d;
    float k5 = a - c - e + h;
    float k6 = a - b - e + g;
    float k7 = -a + b + c - d + e - g - h + k;
    float v = a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z;
    float3 gr = du * float3(k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z,
                            k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x,
                            k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y);
    return float4(v, gr);
}

// cvRainbow / cfRainbow (identical)
float3 CrRainbow(float h)
{
    return clamp(abs(frac(h.xxx + float3(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
}

// pow with a clamped base: WGSL pow(x, y) on a value that rounds slightly negative must not become NaN in HLSL.
float CrPow(float x, float y) { return pow(max(x, 0.0), y); }

#endif
