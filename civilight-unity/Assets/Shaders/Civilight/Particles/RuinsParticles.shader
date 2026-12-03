Shader "Civilight/Particles/RuinsParticles"
{
    // ruins.js PARTICLE_WGSL :1441-1600 (ruinsO / ruinsF / ruinsS): falling leaves, pollen, the frozen storm's debris
    // streams, low mist over the water, and rain falling upward. Kinds by instance index through n0..n3, the rest is rain.
    Properties
    {
        _PuBox ("half width, half depth, ground y, top y", Vector) = (1.15, 1.15, 0, 1)
        _PuCnt ("leaves, pollen, storm fragments, mist", Vector) = (0, 0, 0, 0)
        _PuWind ("dir x, dir z, storm nudge (accumulated), water y", Vector) = (0.75, 0.35, 0, 0)
        _PuMisc ("rising-rain count, stream count, shudder, 0", Vector) = (0, 0, 0, 0)
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+100" }

        Pass
        {
            Name "CivRuinsParticles"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Off
            ZWrite Off
            ZTest Less
            Blend One OneMinusSrcAlpha, Zero One      // premultiplied

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vs_p
            #pragma fragment fs_p

            #include "../Particles.hlsl"

            float4 _PuBox;
            float4 _PuCnt;
            float4 _PuWind;
            float4 _PuMisc;
            float4 _PuStreams[8];     // storm debris stream origins (xyz world, w spread)

            CivPartV vs_p(uint vi : SV_VertexID, uint ii : SV_InstanceID)
            {
                float fi = (float)ii;
                float r1 = CivPh1(fi * 1.13 + 0.1); float r2 = CivPh1(fi * 2.71 + 3.3); float r3 = CivPh1(fi * 0.37 + 7.7);
                float r4 = CivPh1(fi * 5.19 + 1.9); float r5 = CivPh1(fi * 3.07 + 5.1); float r6 = CivPh1(fi * 0.91 + 9.4);
                float t = _CivTime;
                float n0 = _PuCnt.x; float n1 = n0 + _PuCnt.y; float n2 = n1 + _PuCnt.z; float n3 = n2 + _PuCnt.w;
                float hw = _PuBox.x * 0.92; float hd = _PuBox.y * 0.92;
                float gy = _PuBox.z; float top = _PuBox.w;
                float3 W = normalize(float3(_PuWind.x, 0.0, _PuWind.y) + float3(1e-5, 0.0, 0.0));
                float3 P = float3(0.0, 0.0, 0.0); float size = 0.01; float3 col = float3(1.0, 1.0, 1.0); float a = 1.0; float kind = 0.0;
                float2 stretch = float2(1.0, 1.0); float roll = 0.0;
                float3 axis = float3(0.0, 0.0, 0.0);   // non-zero: the quad's long side follows this world direction
                if (fi < n0)
                {
                    // falling leaf, tumbling
                    float T = 11.0 + 9.0 * r1;
                    float ph = frac(t / T + r2);
                    float y = top - ph * (top - gy - 0.02);
                    float wob = sin(t * 1.1 + r3 * 30.0);
                    P = float3((r4 * 2.0 - 1.0) * hw + _PuWind.x * ph * 0.35 + 0.04 * wob, y, (r5 * 2.0 - 1.0) * hd + _PuWind.y * ph * 0.35 + 0.04 * cos(t * 0.9 + r6 * 20.0));
                    size = 0.008 + 0.005 * r6;
                    float spin = t * (1.2 + 2.0 * r3) + r1 * 6.0;
                    stretch = float2(0.25 + 0.75 * abs(cos(spin)), 0.5);
                    roll = spin * 0.4 + r2 * 6.0;
                    col = lerp(lerp(float3(0.13, 0.22, 0.05), float3(0.3, 0.3, 0.08), r5), float3(0.34, 0.2, 0.06), step(0.88, r6));
                    a = smoothstep(0.0, 0.04, ph) * (1.0 - smoothstep(0.94, 1.0, ph));
                    kind = 0.0;
                }
                else if (fi < n1)
                {
                    // pollen / seeds drifting in the light
                    float y = gy + 0.03 + 0.55 * r3 + 0.03 * sin(t * 0.5 + r4 * 20.0);
                    P = float3((r1 * 2.0 - 1.0) * hw + 0.05 * sin(t * 0.21 + r5 * 30.0), y, (r2 * 2.0 - 1.0) * hd + 0.05 * cos(t * 0.17 + r6 * 30.0));
                    size = 0.0022 + 0.002 * r4;
                    col = float3(1.0, 0.95, 0.82) * (0.45 + 0.4 * r5);
                    a = 0.55 + 0.45 * sin(t * (0.8 + r6) + r1 * 20.0);
                    kind = 1.0;
                }
                else if (fi < n2)
                {
                    // storm fragments: grit, chips, paper and glass streaming down the wind from the torn buildings, almost frozen
                    float ns = max(1.0, _PuMisc.y);
                    int k = min((int)(r1 * ns), (int)ns - 1);
                    float4 o = _PuStreams[k];
                    float s = frac(r2 + t * 0.0012 + _PuWind.z * 0.6);
                    float dist = s * 1.15;
                    float3 side = float3(-W.z, 0.0, W.x);
                    float spread = o.w * (0.5 + 1.8 * dist) * (0.4 + 0.6 * r6);
                    P = o.xyz + W * dist + side * (r3 * 2.0 - 1.0) * spread + float3(0.0, (r4 - 0.4) * spread * 1.1 + dist * 0.05, 0.0);
                    P += (W * 0.004 + float3(0.0, 0.002, 0.0)) * sin(t * 0.3 + r5 * 30.0) + W * sin(t * 47.0 + r6 * 9.0) * 0.004 * _PuMisc.z;
                    float typ = r5;
                    if (typ < 0.55) { col = lerp(float3(0.05, 0.05, 0.05), float3(0.2, 0.19, 0.18), r6); size = 0.0016 + 0.0028 * r6 * r6; stretch = float2(3.0 + 7.0 * r4, 1.0); }
                    else if (typ < 0.85) { col = lerp(float3(0.16, 0.15, 0.14), float3(0.5, 0.49, 0.45), step(0.6, r6)) * (0.7 + 0.4 * r3); size = 0.003 + 0.005 * r6 * r6; stretch = float2(1.4, 1.0); roll = r4 * 6.0; }
                    else { col = float3(0.6, 0.68, 0.75) * (1.0 + 1.5 * step(0.9, r6)); size = 0.0025 + 0.003 * r6; stretch = float2(2.0, 0.7); }
                    if (typ < 0.55) { axis = W; }
                    a = smoothstep(0.0, 0.06, s) * (1.0 - smoothstep(0.85, 1.0, s)) * 0.95;
                    kind = 2.0 + step(0.55, typ) * 0.25;
                }
                else if (fi < n3)
                {
                    // low mist over the water
                    float s = frac(r1 + t * 0.006 * (0.5 + r2));
                    float2 d = normalize(float2(_PuWind.x, _PuWind.y) + float2(1e-4, 0.0));
                    float2 sd = float2(-d.y, d.x);
                    float2 xz = d * (s * 2.0 - 1.0) * _PuBox.x * 0.9 + sd * (r3 * 2.0 - 1.0) * _PuBox.x * 0.9;
                    P = float3(xz.x, _PuWind.w + 0.015 + 0.07 * r4 * r4, xz.y);
                    size = 0.16 + 0.22 * r5;
                    a = 0.07 * smoothstep(0.0, 0.15, s) * (1.0 - smoothstep(0.85, 1.0, s));
                    stretch = float2(1.6, 0.5);
                    kind = 3.0;
                }
                else
                {
                    // rain falling upward: thin streaks leaving the ground and the puddles for the sky
                    float H = top + 0.5 - gy;
                    float s = frac(r3 + t * (0.32 + 0.2 * r4) / H + _PuMisc.z * 0.02);
                    P = float3((r1 * 2.0 - 1.0) * hw, gy + 0.005 + s * H, (r2 * 2.0 - 1.0) * hd) + W * s * 0.12;
                    size = 0.0011;
                    stretch = float2(16.0 + 10.0 * r5, 1.0);
                    axis = normalize(float3(0.0, 1.0, 0.0) + W * 0.12);
                    col = float3(0.62, 0.7, 0.78) * (0.7 + 0.5 * r6);
                    a = 0.45 * smoothstep(0.0, 0.05, s) * (1.0 - smoothstep(0.75, 1.0, s));
                    kind = 4.0;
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
                if (k == 0)
                {
                    float w = 0.62 * (1.0 - uv.x * uv.x);
                    a *= 1.0 - smoothstep(w - 0.12, w, abs(uv.y));
                    c = v.col * (amb * 0.9 + _CivSunColor.rgb * 0.4);
                }
                else if (k == 1)
                {
                    a *= exp(-r2 * 3.5);
                    c = v.col * (amb * 0.6 + _CivSunColor.rgb * 0.5);
                    alphaK = 0.25;
                }
                else if (k == 2)
                {
                    // fragments: a bright head and a fading trail behind it (the trail points up-wind), flat chips / paper are solid
                    if (v.kind < 2.1) { a *= smoothstep(-1.0, 0.6, uv.x) * (1.0 - smoothstep(0.7, 1.0, uv.x)) * (1.0 - smoothstep(0.4, 1.0, abs(uv.y))); }
                    else { a *= 1.0 - smoothstep(0.75, 1.0, max(abs(uv.x), abs(uv.y))); }
                    c = v.col * (amb * 0.8 + _CivSunColor.rgb * 0.35);
                }
                else if (k == 3)
                {
                    a *= exp(-r2 * 2.4) * CivSat(1.0 - r2);
                    c = lerp(_CivFog.rgb, float3(0.85, 0.88, 0.9), 0.35) * (amb * 0.7 + _CivSunColor.rgb * 0.15) * 1.2;
                }
                else
                {
                    a *= (1.0 - smoothstep(0.3, 1.0, abs(uv.y))) * smoothstep(-1.0, 0.2, uv.x);
                    c = v.col * (amb * 0.9 + _CivSunColor.rgb * 0.2);
                    alphaK = 0.6;
                }
                return CivPartFinish(v, a, c, alphaK, (k == 3) ? 0.25 : 0.02, 0.003);
            }
            ENDHLSL
        }
    }
}
