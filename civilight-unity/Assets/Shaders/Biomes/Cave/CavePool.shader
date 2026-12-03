Shader "Civilight/Cave/Pool"
{
    // crystal-cave.js POOL_WGSL (vs_pl / fs_pl :1458-1606): the still pools (main pool + three gours) on the glb node
    // custom:pool. Transmission over the calcite bed (Beer-Lambert), in-scatter, caustics where the shaft sun reaches the bed,
    // a screen-space mirror of the cave (40-step march + 5-step refine on the opaque depth), an analytic mirror of the
    // selenite beams / blades (CvU segA / segB), sun and cave-light glints, drip rings and tap rings, soft shore line.
    //
    // Pass state = the web pipeline 'cave-pool': blend colour (one, src-alpha), alpha (zero, one) -> Blend One SrcAlpha, Zero One
    // (the fragment returns the added light in rgb and how much of the background survives in a); ZWrite Off, ZTest Less,
    // Cull Back. Queue 3110 (after the crystal shade 3100, web onTransparent order).
    Properties
    {
        _CvWater ("Water (linear rgb, absorption)", Vector) = (0.0423, 0.3419, 0.5149, 1.6)
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+110" "IgnoreProjector" = "True" }

        Pass
        {
            Name "CavePool"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Back
            ZWrite Off
            ZTest Less
            Blend One SrcAlpha, Zero One

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex PoolVert
            #pragma fragment PoolFrag

            #include "CaveCommon.hlsl"
            #include "Assets/Shaders/Civilight/Core/Env.hlsl"
            #include "Assets/Shaders/Civilight/Core/Brdf.hlsl"
            #include "Assets/Shaders/Civilight/Core/Lights.hlsl"
            #include "Assets/Shaders/Civilight/Core/Shadow.hlsl"
            #include "Assets/Shaders/Civilight/Core/Water.hlsl"

            struct PoolAttributes
            {
                float3 positionOS : POSITION;
            };

            struct PoolVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
            };

            PoolVaryings PoolVert(PoolAttributes i)
            {
                PoolVaryings o;
                float3 ws = TransformObjectToWorld(i.positionOS);
                o.positionWS = ws;
                o.positionCS = TransformWorldToHClip(ws);
                return o;
            }

            // LOD-0 reads: these are used inside the marching loops (no implicit derivatives there). Samplers are the URP global
            // ones (GlobalSamplers.hlsl, Unity 6): point for depth, linear for colour (engine opaque reads are linear).
            float CvRawDepth(float2 uv)
            {
                return SAMPLE_TEXTURE2D_X_LOD(_CameraDepthTexture, sampler_PointClamp, UnityStereoTransformScreenSpaceTex(clamp(uv, 0.0, 1.0)), 0).r;
            }

            float3 CvOpaque(float2 uv)
            {
                return SAMPLE_TEXTURE2D_X_LOD(_CameraOpaqueTexture, sampler_LinearClamp, UnityStereoTransformScreenSpaceTex(clamp(uv, 0.001, 0.999)), 0).rgb;
            }

            float PlNoise(float2 p)
            {
                float2 i = floor(p);
                float2 f = frac(p);
                float2 u = f * f * (3.0 - 2.0 * f);
                return lerp(lerp(CvH2(i).x, CvH2(i + float2(1.0, 0.0)).x, u.x), lerp(CvH2(i + float2(0.0, 1.0)).x, CvH2(i + float2(1.0, 1.0)).x, u.x), u.y);
            }

            // closest approach of the ray o + r s (s >= 0) to the segment a..b: (distance, s)
            float2 PlRaySeg(float3 o, float3 r, float3 a, float3 b)
            {
                float3 ab = b - a;
                float3 w = o - a;
                float bb = dot(r, ab);
                float cc = max(dot(ab, ab), 1e-8);
                float dd = dot(r, w);
                float ee = dot(ab, w);
                float den = max(cc - bb * bb, 1e-6);
                float u0 = clamp((ee - bb * dd) / den, 0.0, 1.0);
                float s = max(bb * u0 - dd, 0.0);
                float u = clamp((ee + bb * s) / cc, 0.0, 1.0);
                float3 q = o + r * s - (a + ab * u);
                return float2(length(q), s);
            }

            // ripple ring packet around a point: slope (xz) for age seconds
            float2 PlRing(float2 wp, float2 c, float age, float amp)
            {
                if (age < 0.0 || age > 3.2) return float2(0.0, 0.0);
                float2 dv = wp - c;
                float d = length(dv);
                float front = age * 0.17;
                float x = d - front;
                float w = 0.03 + age * 0.012;
                float env = exp(-x * x / (w * w)) * exp(-age * 1.1) / (1.0 + d * 10.0);
                float crown = exp(-d * d / 0.00015) * exp(-age * 9.0) * 3.0;
                return normalize(dv + float2(1e-5, 1e-5)) * (sin(x * 95.0) * env + crown * sin(age * 40.0)) * amp;
            }

            // Screen uv (the uv _CameraOpaqueTexture / _CameraDepthTexture are read with) and clip w of an ENGINE point.
            float3 PlProject(float3 qE, out bool ok)
            {
                float3 qW = CvToWorldPos(qE);
                float4 c = TransformWorldToHClip(qW);
                ok = c.w > 0.0;
                float2 ndc = c.xy / max(c.w, 1e-6);
                ok = ok && abs(ndc.x) <= 1.0 && abs(ndc.y) <= 1.0;
                float2 suv = CivWaterScreenUV(qW);
                return float3(suv, c.w);
            }

            // plSSR: march the reflected ray against the opaque depth; rgb = mirrored colour, a = confidence (edge fade)
            float4 PlSSR(float3 P, float3 R, float2 fc0)
            {
                float s = 0.015;
                float prev = 0.0;
                float jit = CivIgn(fc0) * 0.5;
                [loop] for (int i = 0; i < 40; i++)
                {
                    bool ok;
                    float3 pc = PlProject(P + R * (s * (1.0 + jit * 0.15)), ok);
                    if (!ok) break;
                    float sd = LinearEyeDepth(CvRawDepth(pc.xy), _ZBufferParams);
                    if (pc.z > sd + 0.003 && pc.z - sd < 0.3)
                    {
                        // refine between the last miss and this hit
                        float lo = prev;
                        float hi = s;
                        [unroll] for (int k = 0; k < 5; k++)
                        {
                            float m = 0.5 * (lo + hi);
                            bool okm;
                            float3 pm = PlProject(P + R * m, okm);
                            float dm = LinearEyeDepth(CvRawDepth(pm.xy), _ZBufferParams);
                            if (pm.z > dm) hi = m; else lo = m;
                        }
                        bool okh;
                        float3 ph = PlProject(P + R * hi, okh);
                        float2 uh = ph.xy;
                        float edge = smoothstep(0.0, 0.06, min(min(uh.x, 1.0 - uh.x), min(uh.y, 1.0 - uh.y)));
                        return float4(CvOpaque(uh), edge);
                    }
                    prev = s;
                    s += 0.012 + s * 0.1;
                }
                return float4(0.0, 0.0, 0.0, 0.0);
            }

            float4 PoolFrag(PoolVaryings v) : SV_Target
            {
                float t = _CivTime;
                float2 fc = v.positionCS.xy;
                float2 uv = GetNormalizedScreenSpaceUV(v.positionCS);
                float3 wp = CivToEnginePos(v.positionWS);
                float lvl = wp.y;
                float d0 = CvRawDepth(uv);
                float3 fp0WS = CivWaterWorldFromDepth(uv, d0);
                float3 fp0 = CivToEnginePos(fp0WS);
                float gap = lvl - fp0.y;
                if (gap <= 0.0) discard;

                // still water: the faintest capillary sheen, plus rings from falling drops and taps
                float2 rp = wp.xz * 40.0;
                float2 g = (float2(PlNoise(rp + float2(t * 0.12, t * 0.05)), PlNoise(rp * 1.37 + float2(4.1 - t * 0.04, 2.3 + t * 0.1))) - 0.5) * _CvWat2.y * 0.25;
                int nd = (int)_CvSh2.w;
                for (int i = 0; i < 8; i++)
                {
                    if (i >= nd) break;
                    float4 dsrc = _CvDrip[i];
                    if (abs(dsrc.w - lvl) > 0.003) continue;
                    float2 st = CvDrip(i, t);
                    g += PlRing(wp.xz, dsrc.xz, st.x, 0.5);
                    g += PlRing(wp.xz, dsrc.xz, st.x + _CvDripT[i].x, 0.5);   // the ring before, still spreading
                }
                for (int j = 0; j < 4; j++)
                {
                    float4 r = CvRip(j);
                    if (abs(r.y - lvl) > 0.004) continue;
                    float age = t - r.w;
                    g += PlRing(wp.xz, r.xz, age * 0.8, 1.6) + PlRing(wp.xz, r.xz, age * 0.8 - 0.35, 1.0);
                }
                float3 N = normalize(float3(-g.x, 1.0, -g.y));
                float3 NU = normalize(CvToWorldDir(N));
                float3 Vd = normalize(CivCameraPosEngine() - wp);
                float nv = clamp(dot(N, Vd), 1e-3, 1.0);

                // transmission through the water body over the calcite bed (Beer-Lambert), in-scatter, caustics
                float pathL = min(distance(wp, fp0), 1.5);
                float3 sigma = -log(max(_CvWater.rgb, float3(0.002, 0.002, 0.002))) * _CvWater.w;
                float3 T = exp(-sigma * pathL);
                float Ta = (T.r + T.g + T.b) / 3.0;
                float3 Nv = mul((float3x3)UNITY_MATRIX_V, NU);
                float2 ruv = uv + CivWaterRefractOffset(Nv, 0.04 * CivSat(gap * 15.0) * _CvWat2.w, v.positionWS);
                float3 bg = CvOpaque(ruv);
                float3 bg0 = CvOpaque(uv);
                // caustics on the bed where the shaft sun reaches it
                float2 cp = fp0.xz * 30.0 + float2(t * 0.1, -t * 0.07);
                float ca = CrPow(1.0 - abs(PlNoise(cp) * 2.0 - 1.0), 6.0) * 0.6 + CrPow(1.0 - abs(PlNoise(cp * 1.7 + float2(5.0, 2.0)) * 2.0 - 1.0), 8.0) * 0.4;
                float lit = CivShadow(fp0WS, float3(0.0, 1.0, 0.0), fc) * CivSat(normalize(_CivSunDir.xyz).y);
                float3 caust = bg * (ca - 0.35) * lit * 0.5 * _CvWat2.x * CivSat(gap * 20.0);
                float3 scat = _CvWater.rgb * (CivIrradiance(float3(0.0, 1.0, 0.0)) * 0.02 * (1.0 - CvInside(wp) * 0.7) + _CivSunColor.rgb * lit * 0.05);

                // reflection: screen-space mirror of the cave, an analytic mirror of the selenite beams, dark cave fallback
                float f0 = 0.02;
                float fr = f0 + (1.0 - f0) * CivPow5(1.0 - nv);
                float3 R = reflect(-Vd, N);
                float3 refl = CivEnvColor(R, 0.04, 0.0) * _CivAmbient.w * lerp(0.6, 0.04, CvInside(wp));
                float4 ss = PlSSR(wp + float3(0.0, 0.001, 0.0), R, fc);
                refl = lerp(refl, ss.rgb, ss.a);
                int cnt = (int)_CvMisc.x;
                for (int k = 0; k < 16; k++)
                {
                    if (k >= cnt) break;
                    float4 A = _CvSegA[k];
                    float4 B = _CvSegB[k];
                    float2 hit = PlRaySeg(wp, R, A.xyz, B.xyz);
                    if (hit.y <= 0.0) continue;
                    float rr = max(A.w, 1e-3);
                    float cm = 1.0 - smoothstep(rr * 0.5, rr * 1.05, hit.x);
                    float3 kc = _CvCols[clamp((int)B.w, 0, 3)].rgb;
                    refl = lerp(refl, kc * 0.12 + refl * 0.6, cm * _CvWat2.z * 0.8);
                }

                // glints of the sun shaft and the cave lights on the ripples
                float3 L = normalize(_CivSunDir.xyz);
                float3 H = normalize(L + Vd);
                float nl = CivSat(dot(N, L));
                float nh = CivSat(dot(N, H));
                float vh = CivSat(dot(Vd, H));
                float sh = CivShadow(v.positionWS, NU, fc);
                float a = 0.0064;
                float3 spec = min(CivD_GGX(nh, a) * CivV_Smith(nv, nl, a) * (f0 + (1.0 - f0) * CivPow5(1.0 - vh)) * _CivSunColor.rgb * nl * sh, float3(30.0, 30.0, 30.0));
                CivSurf ls;
                ls.base = float3(0.0, 0.0, 0.0); ls.rough = 0.06; ls.metal = 0.0; ls.cc = 0.0; ls.ccr = 0.0; ls.spec = 0.5;
                float3 lspec = min(CivLocalLights(wp, N, Vd, ls), float3(20.0, 20.0, 20.0)) * 0.6;
                float kk = 1.0 - fr;
                float3 add = (bg * T - bg0 * Ta + caust + scat * (1.0 - T)) * kk + refl * fr * _CvWat2.z + spec + lspec + CvChime(wp) * 0.3;
                float alpha = Ta * kk;
                // soften the contact line with the shore
                float edge = smoothstep(0.0, 0.01, gap);
                add *= edge;
                alpha = lerp(1.0, alpha, edge);
                return float4(max(add, float3(-10.0, -10.0, -10.0)), alpha);
            }
            ENDHLSL
        }
    }
}
