#ifndef CIVILIGHT_BRDF_INCLUDED
#define CIVILIGHT_BRDF_INCLUDED

// BRDF primitives (engine.js :560-575) and the surface record.
#include "Noise.hlsl"

struct CivSurf
{
    float3 base;
    float rough;
    float metal;
    float cc;
    float ccr;
    float spec;
};

float CivD_GGX(float nh, float a)
{
    float a2 = a * a;
    float d = nh * nh * (a2 - 1.0) + 1.0;
    return a2 / (CIV_PI * d * d);
}

float CivV_Smith(float nv, float nl, float a)
{
    float a2 = a * a;
    float gv = nl * sqrt(nv * nv * (1.0 - a2) + a2);
    float gl = nv * sqrt(nl * nl * (1.0 - a2) + a2);
    return 0.5 / max(gv + gl, 1e-5);
}

float3 CivF_Schlick3(float3 f0, float c)
{
    float k = 1.0 - c;
    float k2 = k * k;
    return f0 + (1.0 - f0) * (k2 * k2 * k);
}

float CivPow5(float x) { float x2 = x * x; return x2 * x2 * x; }

// Karis analytic environment BRDF fit.
float3 CivEnvBRDF(float3 f0, float rough, float nv)
{
    const float4 c0 = float4(-1.0, -0.0275, -0.572, 0.022);
    const float4 c1 = float4(1.0, 0.0425, 1.04, -0.04);
    float4 r = rough * c0 + c1;
    float a004 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
    float2 ab = float2(-1.04, 1.04) * a004 + r.zw;
    return f0 * ab.x + ab.y;
}

#endif
