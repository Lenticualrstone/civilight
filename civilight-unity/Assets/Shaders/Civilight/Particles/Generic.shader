Shader "Civilight/Particles/Generic"
{
    // Generic stateless emitter for the simple biome particles (snow, spray, dust, motes, bubbles, falling leaves,
    // sparks). It is the same machinery as the forest / ruins ladders (CivPh1 hash, life cycle from engine time,
    // billboard with the 1.2 px floor, soft depth fade, premultiplied output) with the numbers as uniforms, so a biome
    // agent only fills a CivGenericParticles.Params instead of writing a shader. Anything that needs its own ladder
    // (kinds, bespoke motion) writes its own .shader on top of Particles.hlsl, as Canopy / Ruins do.
    //
    // Per particle (instance i): hash r1..r6; life = lerp(lifeMin, lifeMax, r2); phase = frac(t / life + r3);
    // start = box centre + (r1, r4, r5 * 2 - 1) * half extents; position = start + vel * (phase - 0.5) * life + wobble.
    Properties
    {
        _GBoxC ("box centre (engine space)", Vector) = (0, 0.5, 0, 0)
        _GBoxH ("box half extents", Vector) = (1, 0.5, 1, 0)
        _GMove ("velocity xyz (units/s), wobble amplitude", Vector) = (0, -0.05, 0, 0.01)
        _GLife ("life min, life max (s), fade in, fade out (fractions)", Vector) = (6, 10, 0.1, 0.2)
        _GSize ("size min, size max, stretch x, stretch y", Vector) = (0.004, 0.008, 1, 1)
        _GColA ("colour A (linear), alpha", Vector) = (1, 1, 1, 0.8)
        _GColB ("colour B (linear), share of B", Vector) = (1, 1, 1, 0)
        _GStyle ("profile 0 soft 1 bubble 2 streak 3 leaf 4 spark, lit, receive shadow, alphaK", Vector) = (0, 1, 0, 1)
        _GFx ("roll speed, twinkle, soft depth distance, 0", Vector) = (0, 0, 0.02, 0)
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+100" }

        Pass
        {
            Name "CivGenericParticles"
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

            float4 _GBoxC;
            float4 _GBoxH;
            float4 _GMove;
            float4 _GLife;
            float4 _GSize;
            float4 _GColA;
            float4 _GColB;
            float4 _GStyle;
            float4 _GFx;

            CivPartV vs_p(uint vi : SV_VertexID, uint ii : SV_InstanceID)
            {
                float fi = (float)ii;
                float r1 = CivPh1(fi * 1.13 + 0.1); float r2 = CivPh1(fi * 2.71 + 3.3); float r3 = CivPh1(fi * 0.37 + 7.7);
                float r4 = CivPh1(fi * 5.19 + 1.9); float r5 = CivPh1(fi * 3.07 + 5.1); float r6 = CivPh1(fi * 0.91 + 9.4);
                float t = _CivTime;
                float life = max(lerp(_GLife.x, _GLife.y, r2), 1e-3);
                float ph = frac(t / life + r3);
                float3 start = _GBoxC.xyz + float3(r1 * 2.0 - 1.0, r4 * 2.0 - 1.0, r5 * 2.0 - 1.0) * _GBoxH.xyz;
                float3 wob = float3(sin(t * (0.6 + r6) + r3 * 30.0), 0.5 * sin(t * (0.4 + r5) + r1 * 20.0), cos(t * (0.5 + r4) + r6 * 20.0)) * _GMove.w;
                float3 P = start + _GMove.xyz * (ph - 0.5) * life + wob;
                float size = lerp(_GSize.x, _GSize.y, r4);
                float a = _GColA.w * smoothstep(0.0, max(_GLife.z, 1e-3), ph) * (1.0 - smoothstep(1.0 - max(_GLife.w, 1e-3), 1.0, ph));
                float3 col = (r6 < _GColB.w) ? _GColB.rgb : _GColA.rgb;
                float spin = t * _GFx.x * (0.5 + r3) + r1 * 6.0;
                float roll = spin;
                float2 stretch = _GSize.zw;
                float3 axis = float3(0.0, 0.0, 0.0);
                int prof = (int)(_GStyle.x + 0.5);
                if (prof == 2 && dot(_GMove.xyz, _GMove.xyz) > 1e-8) { axis = normalize(_GMove.xyz); roll = 0.0; }
                if (prof == 3) { stretch = float2(_GSize.z * (0.25 + 0.75 * abs(cos(spin))), _GSize.w); }
                if (_GFx.y > 0.0) a *= 1.0 - _GFx.y * (0.5 - 0.5 * sin(t * (0.8 + r6) + r1 * 20.0));
                return CivPartBillboard(vi, P, size, col, a, _GStyle.x, stretch, roll, axis);
            }

            float4 fs_p(CivPartV v) : SV_Target
            {
                float a = v.uvAK.z;
                int prof = (int)floor(v.kind + 0.01);
                float2 uv = v.uvAK.xy;
                float r2 = dot(uv, uv);
                float3 c = v.col;
                if (prof == 0)
                {
                    a *= exp(-r2 * 3.0) * CivSat(1.0 - r2);
                }
                else if (prof == 1)
                {
                    float rr = sqrt(r2);
                    float rim = smoothstep(0.55, 0.9, rr) * (1.0 - smoothstep(0.92, 1.0, rr));
                    a *= (0.2 * (1.0 - r2) + rim) * step(r2, 1.0);
                }
                else if (prof == 2)
                {
                    a *= (1.0 - smoothstep(0.3, 1.0, abs(uv.y))) * smoothstep(-1.0, 0.4, uv.x);
                }
                else if (prof == 3)
                {
                    float w = 0.62 * (1.0 - uv.x * uv.x);
                    a *= 1.0 - smoothstep(w - 0.12, w, abs(uv.y));
                }
                else
                {
                    a *= exp(-r2 * 6.0);
                }
                if (_GStyle.y > 0.5)
                {
                    float sh = (_GStyle.z > 0.5) ? CivPartShadow(v) : 1.0;
                    float3 amb = CivIrradiance(float3(0.0, 1.0, 0.0));
                    c = v.col * (amb * 0.8 + _CivSunColor.rgb * (0.12 + 0.4 * sh));
                }
                return CivPartFinish(v, a, c, _GStyle.w, max(_GFx.z, 1e-4), 0.002);
            }
            ENDHLSL
        }
    }
}
