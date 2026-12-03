Shader "Hidden/Civilight/Post"
{
    // engine.js WGSL_BLOOM (:844-908) and WGSL_COMPOSITE (:960-1033), driven by CivilightPostFeature.
    //   pass 0  fs_down, first level (soft-knee prefilter + Karis weights)
    //   pass 1  fs_down
    //   pass 2  fs_up (9-tap tent), additive: colour one/one, alpha zero/one (engine 'bloomUp' blend)
    //   pass 3  fs_comp: exposure, + bloom, Khronos PBR Neutral, clamp, sRGB + dither, back to linear; alpha = source
    // The engine clamps every tap to the card's rect; here each camera owns its own target, so the rect is the whole
    // source texture (uv clamped to half a texel inside it, which is what the engine's lo/hi do).
    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" }
        ZTest Always
        ZWrite Off
        Cull Off

        HLSLINCLUDE
        #pragma target 3.0
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

        TEXTURE2D(_CivSrc);
        TEXTURE2D(_CivBloom);
        // sampler_LinearClamp comes from URP Core.hlsl (GlobalSamplers.hlsl) in Unity 6; redeclaring it fails.

        float4 _CivTexel;      // xy texel size of _CivSrc, w upsample radius
        float4 _CivBloomPrm;   // threshold, knee
        float4 _CivPostPrm;    // exposure, bloom scale (strength / levelCount * viewport bloom)

        struct V2F
        {
            float4 positionCS : SV_POSITION;
            float2 uv : TEXCOORD0;
        };

        V2F Vert(uint id : SV_VertexID)
        {
            V2F o;
            o.positionCS = GetFullScreenTriangleVertexPosition(id);
            o.uv = GetFullScreenTriangleTexCoord(id);
            return o;
        }

        float CivPostIgn(float2 p) { return frac(52.9829189 * frac(dot(p, float2(0.06711056, 0.00583715)))); }

        float3 TapC(float2 uv, float2 lo, float2 hi)
        {
            return min(SAMPLE_TEXTURE2D_LOD(_CivSrc, sampler_LinearClamp, clamp(uv, lo, hi), 0).rgb, float3(256.0, 256.0, 256.0));
        }

        float LumaC(float3 c) { return dot(c, float3(0.2126, 0.7152, 0.0722)); }

        float3 Prefilter(float3 c, float th, float kneeIn)
        {
            float br = max(c.r, max(c.g, c.b));
            float knee = max(kneeIn, 1e-4);
            float soft = clamp(br - th + knee, 0.0, 2.0 * knee);
            float w = max(soft * soft / (4.0 * knee), br - th) / max(br, 1e-4);
            return c * w;
        }

        float4 Down(float2 u, bool first)
        {
            float2 t = _CivTexel.xy;
            float2 lo = t * 0.5;
            float2 hi = max(1.0 - t * 0.5, lo);
            float3 a = TapC(u + t * float2(-2.0, -2.0), lo, hi);
            float3 b = TapC(u + t * float2(0.0, -2.0), lo, hi);
            float3 c = TapC(u + t * float2(2.0, -2.0), lo, hi);
            float3 d = TapC(u + t * float2(-1.0, -1.0), lo, hi);
            float3 e = TapC(u + t * float2(1.0, -1.0), lo, hi);
            float3 f = TapC(u + t * float2(-2.0, 0.0), lo, hi);
            float3 g = TapC(u, lo, hi);
            float3 h = TapC(u + t * float2(2.0, 0.0), lo, hi);
            float3 j = TapC(u + t * float2(-1.0, 1.0), lo, hi);
            float3 k = TapC(u + t * float2(1.0, 1.0), lo, hi);
            float3 l = TapC(u + t * float2(-2.0, 2.0), lo, hi);
            float3 m = TapC(u + t * float2(0.0, 2.0), lo, hi);
            float3 n = TapC(u + t * float2(2.0, 2.0), lo, hi);
            float3 gs[5];
            gs[0] = (d + e + j + k) * 0.25;
            gs[1] = (a + b + f + g) * 0.25;
            gs[2] = (b + c + g + h) * 0.25;
            gs[3] = (f + g + l + m) * 0.25;
            gs[4] = (g + h + m + n) * 0.25;
            float ws[5] = { 0.5, 0.125, 0.125, 0.125, 0.125 };
            float3 o = float3(0.0, 0.0, 0.0);
            if (first)
            {
                float wsum = 0.0;
                [unroll] for (int q = 0; q < 5; q++)
                {
                    float3 pc = Prefilter(gs[q], _CivBloomPrm.x, _CivBloomPrm.y);
                    float kw = ws[q] / (1.0 + LumaC(pc));
                    o += pc * kw;
                    wsum += kw;
                }
                o /= max(wsum, 1e-5);
            }
            else
            {
                [unroll] for (int q = 0; q < 5; q++) o += gs[q] * ws[q];
            }
            return float4(o, 1.0);
        }

        float3 Neutral(float3 cin)   // Khronos PBR Neutral (engine.js :970-982)
        {
            const float sc = 0.76;
            const float des = 0.15;
            float x = min(cin.r, min(cin.g, cin.b));
            float off = x < 0.08 ? x - 6.25 * x * x : 0.04;
            float3 c = cin - off;
            float peak = max(c.r, max(c.g, c.b));
            if (peak < sc) return c;
            float d = 1.0 - sc;
            float np = 1.0 - d * d / (peak + d - sc);
            c *= np / peak;
            float g = 1.0 - 1.0 / (des * (peak - np) + 1.0);
            return lerp(c, float3(np, np, np), g);
        }

        float3 ToSrgbC(float3 c)
        {
            float3 lo = c * 12.92;
            float3 hi = 1.055 * pow(max(c, 0.0), 1.0 / 2.4) - 0.055;
            return float3(c.r <= 0.0031308 ? lo.r : hi.r, c.g <= 0.0031308 ? lo.g : hi.g, c.b <= 0.0031308 ? lo.b : hi.b);
        }

        // Exact inverse of ToSrgbC, so the sRGB back buffer's encode gives back the engine's dithered sRGB value.
        float3 FromSrgbC(float3 s)
        {
            float3 lo = s / 12.92;
            float3 hi = pow(max((s + 0.055) / 1.055, 0.0), 2.4);
            return float3(s.r <= 0.04045 ? lo.r : hi.r, s.g <= 0.04045 ? lo.g : hi.g, s.b <= 0.04045 ? lo.b : hi.b);
        }
        ENDHLSL

        Pass
        {
            Name "CivBloomDownPrefilter"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            float4 Frag(V2F i) : SV_Target { return Down(i.uv, true); }
            ENDHLSL
        }

        Pass
        {
            Name "CivBloomDown"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            float4 Frag(V2F i) : SV_Target { return Down(i.uv, false); }
            ENDHLSL
        }

        Pass
        {
            Name "CivBloomUp"
            Blend One One, Zero One
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            float4 Frag(V2F i) : SV_Target
            {
                float2 tx = _CivTexel.xy;
                float2 t = tx * _CivTexel.w;
                float2 lo = tx * 0.5;
                float2 hi = max(1.0 - tx * 0.5, lo);
                float2 u = i.uv;
                float3 o = TapC(u, lo, hi) * 4.0;
                o += (TapC(u + float2(t.x, 0.0), lo, hi) + TapC(u - float2(t.x, 0.0), lo, hi)
                    + TapC(u + float2(0.0, t.y), lo, hi) + TapC(u - float2(0.0, t.y), lo, hi)) * 2.0;
                o += TapC(u + t, lo, hi) + TapC(u - t, lo, hi) + TapC(u + float2(t.x, -t.y), lo, hi) + TapC(u + float2(-t.x, t.y), lo, hi);
                return float4(o / 16.0, 0.0);
            }
            ENDHLSL
        }

        Pass
        {
            Name "CivComposite"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            float4 Frag(V2F i) : SV_Target
            {
                float2 p = i.positionCS.xy;
                float4 src = LOAD_TEXTURE2D(_CivSrc, uint2(p));
                float3 h = src.rgb * _CivPostPrm.x;
                if (_CivPostPrm.y > 0.0)
                    h += SAMPLE_TEXTURE2D_LOD(_CivBloom, sampler_LinearClamp, i.uv, 0).rgb * _CivPostPrm.y;
                float3 m = saturate(Neutral(h));
                float3 s = ToSrgbC(m) + (CivPostIgn(p) - 0.5) / 255.0;
                return float4(FromSrgbC(s), saturate(src.a));
            }
            ENDHLSL
        }
    }
}
