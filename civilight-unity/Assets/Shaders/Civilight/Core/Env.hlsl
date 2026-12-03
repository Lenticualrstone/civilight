#ifndef CIVILIGHT_ENV_INCLUDED
#define CIVILIGHT_ENV_INCLUDED

// Analytic studio environment (engine.js envColor :515-544, backdrop :546-552, irradiance :553-559). Engine space.

#include "Frame.hlsl"
#include "Noise.hlsl"

// Specular environment: sky gradient + horizon band + rectangular softbox + low rim box.
float3 CivEnvColor(float3 d, float rough, float box)
{
    float y = d.y;
    float3 c = lerp(_CivSkyHorizon.rgb, _CivSkyTop.rgb, pow(CivSat(y), 0.55));
    float3 g = lerp(_CivSkyHorizon.rgb, _CivGround.rgb, smoothstep(0.0, 0.3 + rough * 0.5, -y));
    if (y < 0.0) c = g;
    c += _CivSkyHorizon.rgb * 0.3 * exp(-abs(y) * lerp(30.0, 3.0, rough));
    if (box > 0.0 && _CivSoftbox.w > 0.0)
    {
        float3 bd = normalize(_CivSoftbox.xyz);
        float3 rt = normalize(cross(float3(0.0001, 1.0, 0.0), bd));
        float3 upv = cross(bd, rt);
        float w = dot(d, bd);
        float soft = 0.03 + rough * 0.9;
        float m = 0.0;
        if (w > 0.05)
        {
            float2 uv = float2(dot(d, rt), dot(d, upv)) / w;
            float2 q = abs(uv) - float2(0.6, 0.34);
            float sd = length(max(q, float2(0.0, 0.0))) + min(max(q.x, q.y), 0.0);
            m = 1.0 - smoothstep(-soft, soft, sd);
        }
        float lobe = pow(CivSat(w), lerp(24.0, 2.0, rough)) * 0.6;
        float inten = _CivSoftbox.w * lerp(1.0, 0.22, rough);
        c += inten * box * lerp(m, lobe, CivSat(rough * 1.4));
        float sw = 0.07 + rough * 0.45;
        float sy = (y - 0.1) / sw;                       // WGSL pow(x, 2.0): written as x*x (HLSL pow of a negative base is NaN)
        float sy2 = CivSat(y);
        float strip = exp(-(sy * sy)) * 0.42 + sy2 * sy2 * 0.12;
        c += (_CivSoftbox.w * strip * box * lerp(1.0, 0.45, rough)).xxx;
        float3 rd = normalize(float3(-bd.x, 0.25, -bd.z));
        c += _CivSoftbox.w * 0.2 * box * pow(CivSat(dot(d, rd)), lerp(30.0, 2.0, rough)) * lerp(1.0, 0.3, rough);
    }
    return c;
}

// Smooth seamless backdrop (background draw, also seen through innerFaces walls).
float3 CivBackdrop(float3 d)
{
    float y = d.y;
    float3 lo = lerp(_CivGround.rgb, _CivSkyHorizon.rgb, smoothstep(-0.7, 0.02, y));
    float3 c = lerp(lo, _CivSkyTop.rgb, smoothstep(0.0, 0.9, y));
    if (_CivFog.w > 0.0) c = lerp(c, _CivFog.rgb, exp(-abs(y) * 7.0));
    return c;
}

// Diffuse environment.
float3 CivIrradiance(float3 n)
{
    float3 sky = lerp(_CivSkyHorizon.rgb, _CivSkyTop.rgb, CivSat(n.y));
    float3 gnd = lerp(_CivSkyHorizon.rgb, _CivGround.rgb, CivSat(-n.y));
    float3 c = lerp(gnd, sky, smoothstep(-0.35, 0.35, n.y));
    c += (_CivSoftbox.w * 0.12).xxx * CivSat(dot(n, normalize(_CivSoftbox.xyz)) * 0.5 + 0.5);
    return c * _CivAmbient.w + _CivAmbient.rgb;
}

#endif
