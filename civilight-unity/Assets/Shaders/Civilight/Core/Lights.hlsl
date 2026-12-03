#ifndef CIVILIGHT_LIGHTS_INCLUDED
#define CIVILIGHT_LIGHTS_INCLUDED

// Scene point / line lights (engine.js localLights :612-660, shadow-less) and the haze in-scatter term
// (engine.js hazeOne / fs_haze :917-947, used by the haze feature). Engine space.
#include "Frame.hlsl"
#include "Brdf.hlsl"

float CivLlWindow(float d, float r)
{
    float x = d / max(r, 1e-3);
    float w = CivSat(1.0 - x * x * x * x);
    return w * w;
}

// GGX specular with a representative point and widened lobe for the source size; Lambert diffuse
// (analytic line-segment irradiance for lines).
float3 CivLocalLights(float3 P, float3 N, float3 V, CivSurf s)
{
    int n = (int)_CivLightInfo.x;
    if (n <= 0) return float3(0.0, 0.0, 0.0);
    float nv = max(dot(N, V), 1e-3);
    float a = max(s.rough * s.rough, 0.002);
    float3 f0 = lerp((0.04 * s.spec).xxx, s.base, s.metal);
    float3 diffC = s.base * (1.0 - s.metal);
    float3 R = reflect(-V, N);
    float3 acc = float3(0.0, 0.0, 0.0);
    for (int i = 0; i < 8; i++)
    {
        if (i >= n) break;
        float4 pr = _CivLightPR[i];
        float4 en = _CivLightEN[i];
        float4 col = _CivLightCol[i];
        float size = max(col.w, 0.004);
        float dist = 0.0;
        float E = 0.0;
        float Es = 0.0;
        float3 Ls = float3(0.0, 0.0, 0.0);
        float norm = 1.0;
        if (en.w > 0.5)
        {
            float3 L0 = pr.xyz - P;
            float3 L1 = en.xyz - P;
            float3 Lv = L1 - L0;
            float lv2 = max(dot(Lv, Lv), 1e-6);
            dist = length(L0 + Lv * CivSat(-dot(L0, Lv) / lv2));
            float l0 = max(length(L0), size);
            float l1 = max(length(L1), size);
            float geo = 2.0 / max(l0 * l1 + dot(L0, L1), 2.0 * size * size);
            E = CivSat(dot(N, L0) / (2.0 * l0) + dot(N, L1) / (2.0 * l1)) * geo;
            float RLv = dot(R, Lv);
            float ts = CivSat((dot(R, L0) * RLv - dot(L0, Lv)) / max(lv2 - RLv * RLv, 1e-6));
            Ls = L0 + Lv * ts;
            Es = geo;
            float ls = max(length(Ls), 1e-3);
            float a2 = CivSat(a + size / (2.0 * ls));
            norm = a / a2;
        }
        else
        {
            float3 L = pr.xyz - P;
            dist = max(length(L), 1e-4);
            float d2 = max(dist * dist, size * size);
            E = CivSat(dot(N, L / dist)) / d2;
            float3 cr = dot(L, R) * R - L;
            Ls = L + cr * CivSat(size / max(length(cr), 1e-4));
            Es = 1.0 / d2;
            float a2 = CivSat(a + size / (2.0 * dist));
            norm = (a / a2) * (a / a2);
        }
        float win = CivLlWindow(dist, pr.w);
        if (win <= 0.0) continue;
        float3 Ln = normalize(Ls);
        float3 H = normalize(Ln + V);
        float nl = CivSat(dot(N, Ln));
        float nh = CivSat(dot(N, H));
        float vh = CivSat(dot(V, H));
        float3 Fh = CivF_Schlick3(f0, vh);
        float3 spec = CivD_GGX(nh, a) * norm * CivV_Smith(nv, nl, a) * Fh * nl * Es;
        acc += (diffC * (1.0 - Fh) / CIV_PI * E + spec) * col.rgb * win;
    }
    return acc;
}

// Closed-form in-scatter of one hazy light along a view ray (engine.js hazeOne).
float CivHazeOne(float3 eye, float3 dir, float t1, float3 lp, float size, float reach)
{
    float tc = dot(lp - eye, dir);
    float h = max(length(eye + dir * tc - lp), size);
    float fade = CivSat(1.0 - h / max(reach, 1e-3));
    float f2 = fade * fade;
    return (atan((t1 - tc) / h) - atan(-tc / h)) / h * f2 * f2;
}

// Haze colour along the engine-space ray eye -> eye + dir * t1 (t1 = distance to the opaque depth). Additive.
float3 CivHaze(float3 eye, float3 dir, float t1)
{
    int n = (int)_CivLightInfo.x;
    float3 acc = float3(0.0, 0.0, 0.0);
    for (int i = 0; i < 8; i++)
    {
        if (i >= n) break;
        float4 hz = _CivLightHZ[i];
        if (hz.x <= 0.0) continue;
        float size = max(_CivLightCol[i].w, 0.01);
        float g = 0.0;
        if (_CivLightEN[i].w > 0.5)
        {
            for (int k = 0; k < 6; k++)
                g += CivHazeOne(eye, dir, t1, lerp(_CivLightPR[i].xyz, _CivLightEN[i].xyz, (k + 0.5) / 6.0), size, hz.y);
            g /= 6.0;
        }
        else
        {
            g = CivHazeOne(eye, dir, t1, _CivLightPR[i].xyz, size, hz.y);
        }
        acc += _CivLightCol[i].rgb * hz.x * 0.006 * g;
    }
    return acc;
}

#endif
