#ifndef CIVILIGHT_LIT_INCLUDED
#define CIVILIGHT_LIT_INCLUDED

// engine.js shadeLit :661-682. P, N, V in engine space; sh = shadow factor (1 = lit).
#include "Env.hlsl"
#include "Lights.hlsl"

float3 CivShadeLit(float3 P, float3 N, float3 V, CivSurf s, float sh)
{
    float3 L = normalize(_CivSunDir.xyz);
    float3 H = normalize(L + V);
    float nl = CivSat(dot(N, L));
    float nv = max(dot(N, V), 1e-3);
    float nh = CivSat(dot(N, H));
    float vh = CivSat(dot(V, H));
    float a = max(s.rough * s.rough, 0.002);
    float3 f0 = lerp((0.04 * s.spec).xxx, s.base, s.metal);
    float3 Fh = CivF_Schlick3(f0, vh);
    float3 diffC = s.base * (1.0 - s.metal);
    float3 col = (diffC * (1.0 - Fh) / CIV_PI + CivD_GGX(nh, a) * CivV_Smith(nv, nl, a) * Fh) * _CivSunColor.rgb * nl * sh;
    float3 R = reflect(-V, N);
    float occ = lerp(0.5, 1.0, sh);
    col += diffC * CivIrradiance(N) * lerp(0.72, 1.0, sh);
    col += CivEnvColor(R, s.rough, 1.0) * _CivAmbient.w * CivEnvBRDF(f0, s.rough, nv) * occ;
    col += CivLocalLights(P, N, V, s);
    if (s.cc > 0.0)
    {
        float fc = (0.04 + 0.96 * CivPow5(1.0 - nv)) * s.cc;
        float ac = max(s.ccr * s.ccr, 0.002);
        float3 specC = CivD_GGX(nh, ac) * CivV_Smith(nv, nl, ac) * 0.04 * s.cc * _CivSunColor.rgb * nl * sh;
        col = col * (1.0 - fc) + fc * CivEnvColor(R, s.ccr, 1.0) * _CivAmbient.w * occ + specC;
    }
    return col;
}

#endif
