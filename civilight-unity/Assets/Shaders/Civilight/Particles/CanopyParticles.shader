Shader "Civilight/Particles/CanopyParticles"
{
    // The shared PARTICLE_WGSL of forest.js :1049-1259 and rainforest.js :1366-1576 (the two sources are identical):
    // falling leaves (also the gust's leaf burst), motes / spores, humid haze puffs, god-ray shafts, drips, waterfall
    // spray + tap splash. Kinds are laid out by instance index through the cumulative counts n0..n6.
    // PUni (vec4s) -> _Pu* vectors; crowns[16] / shafts[8] -> vector arrays (CivCanopyParticles fills them).
    Properties
    {
        _PuBox ("half width, half depth, ground y, canopy top y", Vector) = (1.15, 1.15, 0, 1)
        _PuCnt ("falling leaves, motes, mist, shaft quads", Vector) = (0, 0, 0, 0)
        _PuCnt2 ("drips, spray, gust leaves, crown count", Vector) = (0, 0, 0, 0)
        _PuWind ("dir x, dir z, gust start time, gust strength", Vector) = (1, 0, -100, 0)
        _PuSun ("sun dir (unit), shaft intensity", Vector) = (0, 1, 0, 0)
        _PuSpray ("waterfall plunge xyz, strength", Vector) = (0, -10, 0, 0)
        _PuSplash ("last water tap xyz, start time", Vector) = (0, -10, 0, -100)
        _PuLeafA ("leaf colour A (linear), mist strength", Vector) = (0.3, 0.3, 0.1, 0.07)
        _PuLeafB ("leaf colour B, mote strength", Vector) = (0.2, 0.15, 0.05, 1)
        _PuLeafC ("accent colour, accent share", Vector) = (0.4, 0.2, 0.05, 0.3)
        _PuMistY ("low mist y, mid mist y, high mist y", Vector) = (0, 0.5, 1, 0)
        _PuShaftC ("shaft colour (linear)", Vector) = (1, 0.7, 0.4, 0)
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+100" }

        Pass
        {
            Name "CivCanopyParticles"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Off
            ZWrite Off
            ZTest Less
            Blend One OneMinusSrcAlpha, Zero One      // premultiplied (blendPM)

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vs_p
            #pragma fragment fs_p

            #include "../Particles.hlsl"

            float4 _PuBox;
            float4 _PuCnt;
            float4 _PuCnt2;
            float4 _PuWind;
            float4 _PuSun;
            float4 _PuSpray;
            float4 _PuSplash;
            float4 _PuLeafA;
            float4 _PuLeafB;
            float4 _PuLeafC;
            float4 _PuMistY;
            float4 _PuShaftC;
            float4 _PuCrowns[16];     // xyz crown centre (world), w radius
            float4 _PuShafts[8];      // beam top xyz (world; the beam runs down along -sun to the floor), width

            CivPartV vs_p(uint vi : SV_VertexID, uint ii : SV_InstanceID)
            {
                float fi = (float)ii;
                float r1 = CivPh1(fi * 1.13 + 0.1); float r2 = CivPh1(fi * 2.71 + 3.3); float r3 = CivPh1(fi * 0.37 + 7.7);
                float r4 = CivPh1(fi * 5.19 + 1.9); float r5 = CivPh1(fi * 3.07 + 5.1); float r6 = CivPh1(fi * 0.91 + 9.4);
                float t = _CivTime;
                float n0 = _PuCnt.x; float n1 = n0 + _PuCnt.y; float n2 = n1 + _PuCnt.z; float n3 = n2 + _PuCnt.w;
                float n4 = n3 + _PuCnt2.x; float n5 = n4 + _PuCnt2.y; float n6 = n5 + _PuCnt2.z;
                float hw = _PuBox.x * 0.9; float hd = _PuBox.y * 0.9;
                float gy = _PuBox.z; float top = _PuBox.w;
                float3 Wd = normalize(float3(_PuWind.x, 0.0, _PuWind.y) + float3(1e-5, 0.0, 0.0));
                float3 P = float3(0.0, 0.0, 0.0); float size = 0.01; float3 col = float3(1.0, 1.0, 1.0); float a = 1.0; float kind = 0.0;
                float2 stretch = float2(1.0, 1.0); float roll = 0.0;
                float3 axis = float3(0.0, 0.0, 0.0);
                float gAge = t - _PuWind.z;
                if (fi < n0 || (fi >= n5 && fi < n6))
                {
                    // a leaf falling from one of the crowns, tumbling and drifting with the wind (gust leaves: a burst after a tap)
                    float nc = max(1.0, _PuCnt2.w);
                    int k = min((int)(r1 * nc), (int)nc - 1);
                    float4 cr = _PuCrowns[k];
                    float3 st = cr.xyz + (float3(r4, r5 * 0.5, r6) * 2.0 - float3(1.0, 0.5, 1.0)) * cr.w * float3(0.75, 0.5, 0.75);
                    float ph = 0.0; float drift = 0.0;
                    if (fi < n0)
                    {
                        float T = 10.0 + 8.0 * r2;
                        ph = frac(t / T + r3);
                        drift = ph * 0.22;
                        a = smoothstep(0.0, 0.04, ph) * (1.0 - smoothstep(0.93, 1.0, ph));
                    }
                    else
                    {
                        ph = gAge / (4.5 + 4.0 * r2) - r3 * 0.2;
                        drift = (0.25 + 0.5 * sqrt(max(ph, 0.0))) * _PuWind.w;
                        a = step(0.0, ph) * (1.0 - step(1.0, ph)) * smoothstep(0.0, 0.05, ph) * (1.0 - smoothstep(0.9, 1.0, ph));
                        ph = clamp(ph, 0.0, 1.0);
                    }
                    float y = lerp(st.y, gy + 0.004, ph);
                    float wob = sin(t * 1.3 + r3 * 30.0);
                    P = float3(st.x + Wd.x * drift + 0.035 * wob, y, st.z + Wd.z * drift + 0.035 * cos(t * 0.9 + r6 * 20.0));
                    P.x = clamp(P.x, -hw, hw); P.z = clamp(P.z, -hd, hd);
                    size = 0.009 + 0.006 * r6;
                    float spin = t * (1.4 + 2.4 * r3) + r1 * 6.0;
                    stretch = float2(0.25 + 0.75 * abs(cos(spin)), 0.5);
                    roll = spin * 0.4 + r2 * 6.0;
                    col = lerp(_PuLeafA.rgb, _PuLeafB.rgb, r5);
                    if (r4 > 1.0 - _PuLeafC.w) { col = _PuLeafC.rgb; }
                    col *= 0.8 + 0.4 * r2;
                    kind = 0.0;
                }
                else if (fi < n1)
                {
                    // motes / spores drifting in the humid air; they glint where the sun reaches (fragment shader)
                    float y = gy + 0.02 + (top - gy) * 0.5 * r3 * r3 + 0.03 * sin(t * 0.4 + r4 * 20.0);
                    P = float3((r1 * 2.0 - 1.0) * hw + 0.05 * sin(t * 0.17 + r5 * 30.0), y, (r2 * 2.0 - 1.0) * hd + 0.05 * cos(t * 0.13 + r6 * 30.0));
                    size = 0.0022 + 0.0018 * r4;
                    col = float3(1.0, 0.96, 0.84);
                    a = (0.55 + 0.45 * sin(t * (0.8 + r6) + r1 * 20.0)) * _PuLeafB.w;
                    kind = 1.0;
                }
                else if (fi < n2)
                {
                    // humid haze: soft wide puffs at the low and mid layers
                    float lay = (r1 < 0.5) ? _PuMistY.x : ((r1 < 0.8) ? _PuMistY.y : _PuMistY.z);
                    float s = frac(r2 + t * 0.004 * (0.5 + r3));
                    float2 xz = float2((r4 * 2.0 - 1.0) * hw * 0.95, (r5 * 2.0 - 1.0) * hd * 0.95) + float2(_PuWind.x, _PuWind.y) * (s - 0.5) * 0.4;
                    P = float3(xz.x, lay + 0.07 * r6 * ((r1 >= 0.5) ? 2.5 : 1.0), xz.y);
                    size = 0.16 + 0.2 * r3;
                    a = _PuLeafA.w * smoothstep(0.0, 0.2, s) * (1.0 - smoothstep(0.8, 1.0, s));
                    stretch = float2(1.8, 0.55);
                    kind = 2.0;
                }
                else if (fi < n3)
                {
                    // light shafts through the canopy gap: long soft beams along the sun direction
                    float s = fi - n2;
                    int k = (int)floor(s / 3.0);
                    float sub = s - (float)k * 3.0;
                    float4 sh = _PuShafts[k];
                    float3 L = normalize(_PuSun.xyz);
                    float len = (sh.y - gy) / max(L.y, 0.2);
                    float3 side = normalize(cross(L, float3(0.0, 1.0, 0.0)) + float3(1e-4, 0.0, 0.0));
                    float off = (r2 - 0.5) * sh.w * 1.4 * ((sub < 0.5) ? 0.0 : 1.0);
                    P = float3(sh.x, sh.y, sh.z) - L * len * 0.5 + side * off;
                    float w = sh.w * ((sub < 0.5) ? 1.6 : (0.6 + 0.5 * r3));
                    size = w;
                    stretch = float2(len * 0.5 / w, 1.0);
                    axis = L;
                    col = _PuShaftC.rgb;
                    a = _PuSun.w * (0.55 + 0.45 * sin(t * (0.25 + 0.2 * r4) + r5 * 20.0)) * ((sub < 0.5) ? 1.0 : 0.7);
                    kind = 3.0;
                }
                else if (fi < n4)
                {
                    // drips falling from the leaves
                    float T = 2.2 + 2.5 * r4;
                    float s = frac(t / T + r5);
                    float y0 = gy + 0.25 + (top - gy - 0.3) * r3;
                    float fall = min(1.0, s * 3.0);
                    P = float3((r1 * 2.0 - 1.0) * hw * 0.85, lerp(y0, gy, fall * fall), (r2 * 2.0 - 1.0) * hd * 0.85);
                    size = 0.0011;
                    stretch = float2(7.0, 1.0);
                    axis = float3(0.0, 1.0, 0.0);
                    col = float3(0.8, 0.9, 0.95);
                    a = 0.3 * step(s, 0.33) * smoothstep(0.0, 0.02, s);
                    kind = 4.0;
                }
                else if (fi < n5)
                {
                    // waterfall spray: droplets thrown out of the plunge, mist puffs; a tap on the water throws a splash
                    float3 c0 = _PuSpray.xyz; float T = 1.2 + 0.8 * r4; float amp = _PuSpray.w; float s = frac(t / T + r5);
                    float sa = t - _PuSplash.w;
                    if (r6 < 0.4 && sa >= 0.0 && sa < 1.4) { c0 = _PuSplash.xyz; s = sa / (0.9 + 0.5 * r4); amp = 1.4 * step(s, 1.0); }
                    float ang = r1 * 6.2831853;
                    float v = 0.08 + 0.16 * r2;
                    if (r3 < 0.7)
                    {
                        P = c0 + float3(cos(ang) * v * s, (0.22 + 0.25 * r2) * s - 0.6 * s * s, sin(ang) * v * s);
                        size = 0.0016 + 0.0016 * r4;
                        col = float3(0.9, 0.96, 1.0);
                        a = 0.8 * amp * (1.0 - smoothstep(0.6, 1.0, s)) * step(_PuBox.z - 0.08, P.y);
                        kind = 5.0;
                    }
                    else
                    {
                        P = c0 + float3(cos(ang) * 0.06 * s, 0.03 + 0.12 * s, sin(ang) * 0.06 * s);
                        size = 0.03 + 0.04 * s;
                        col = float3(0.92, 0.96, 0.98);
                        a = 0.07 * amp * sin(3.14159 * s);
                        kind = 6.0;
                    }
                }
                return CivPartBillboard(vi, P, size, col, a, kind, stretch, roll, axis);
            }

            float4 fs_p(CivPartV v) : SV_Target
            {
                float a = v.uvAK.z;
                int k = (int)floor(v.kind + 0.01);
                float2 uv = v.uvAK.xy;
                float r2 = dot(uv, uv);
                float3 c = v.col;
                float alphaK = 1.0;
                float3 amb = CivIrradiance(float3(0.0, 1.0, 0.0));
                float fadeD = 0.02;
                if (k == 0)
                {
                    float w = 0.62 * (1.0 - uv.x * uv.x);
                    a *= 1.0 - smoothstep(w - 0.12, w, abs(uv.y));
                    float sh = CivPartShadow(v);
                    c = v.col * (amb * 0.8 + _CivSunColor.rgb * (0.12 + 0.4 * sh));
                }
                else if (k == 1)
                {
                    float sh = CivPartShadow(v);
                    a *= exp(-r2 * 3.5) * (0.04 + 0.96 * sh * sh);
                    c = v.col * (amb * 0.4 + _CivSunColor.rgb * (0.15 + 0.6 * sh));
                    alphaK = 0.2;
                }
                else if (k == 2)
                {
                    a *= exp(-r2 * 2.4) * CivSat(1.0 - r2);
                    c = lerp(_CivFog.rgb, float3(0.86, 0.9, 0.86), 0.4) * (amb * 0.75 + _CivSunColor.rgb * 0.18) * 1.1;
                    fadeD = 0.25;
                }
                else if (k == 3)
                {
                    float across = 1.0 - smoothstep(0.0, 1.0, abs(uv.y));
                    float along = smoothstep(-1.0, -0.55, uv.x) * (1.0 - smoothstep(0.35, 1.0, uv.x));
                    a *= across * across * along;
                    c = v.col;
                    alphaK = 0.0;
                    fadeD = 0.15;
                }
                else if (k == 4)
                {
                    a *= (1.0 - smoothstep(0.3, 1.0, abs(uv.y))) * smoothstep(-1.0, 0.4, uv.x);
                    c = v.col * (amb * 0.9 + _CivSunColor.rgb * 0.3);
                    alphaK = 0.5;
                }
                else if (k == 5)
                {
                    a *= exp(-r2 * 3.0);
                    c = v.col * (amb * 0.9 + _CivSunColor.rgb * 0.35);
                    alphaK = 0.6;
                }
                else
                {
                    a *= exp(-r2 * 2.6) * CivSat(1.0 - r2);
                    c = v.col * (amb * 0.85 + _CivSunColor.rgb * 0.25);
                    fadeD = 0.08;
                }
                return CivPartFinish(v, a, c, alphaK, fadeD, 0.002);
            }
            ENDHLSL
        }
    }
}
