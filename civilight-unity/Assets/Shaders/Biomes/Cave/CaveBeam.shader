Shader "Civilight/Cave/Beam"
{
    // crystal-cave.js BEAM_WGSL (vs_bm / fs_bm :1610-1657): the dusty skylight shaft. Analytic in-scattering of a gaussian
    // beam (radius CvU sh0.w) along the view ray, between the floor patch and the top of the shaft, cut by the opaque depth;
    // forward scattering toward the sun, slow dust drift. Drawn on the open cylinder custom:beam from the glb.
    // Pass state = the web pipeline 'cave-beam': additive (one, one), alpha (zero, one); ZWrite Off, ZTest Less, Cull Back.
    // Queue 3120 (web onTransparent order: crystal, pool, beam, drops, motes).
    Properties
    {
        _CvSh1 ("Shaft dir (toward the sun), intensity", Vector) = (-0.2958, 0.9245, -0.2404, 2.2)
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+120" "IgnoreProjector" = "True" }

        Pass
        {
            Name "CaveBeam"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Back
            ZWrite Off
            ZTest Less
            Blend One One, Zero One

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex BeamVert
            #pragma fragment BeamFrag

            #include "CaveCommon.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"

            struct BeamVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
            };

            BeamVaryings BeamVert(float3 positionOS : POSITION)
            {
                BeamVaryings o;
                float3 ws = TransformObjectToWorld(positionOS);
                o.positionWS = ws;
                o.positionCS = TransformWorldToHClip(ws);
                return o;
            }

            float BmErf(float x)
            {
                float a = 0.147;
                float x2 = x * x;
                return sign(x) * sqrt(1.0 - exp(-x2 * (1.2732395 + a * x2) / (1.0 + a * x2)));
            }

            float4 BeamFrag(BeamVaryings v) : SV_Target
            {
                float3 ro = CivCameraPosEngine();
                float3 wp = CivToEnginePos(v.positionWS);
                float3 rd = normalize(wp - ro);
                float3 A = _CvSh0.xyz;
                float3 Dd = normalize(_CvSh1.xyz);
                float r = _CvSh0.w;
                float3 fwd = normalize(CivToEngineDir(GetViewForwardDir()));
                float2 uv = GetNormalizedScreenSpaceUV(v.positionCS);
                float sceneS = LinearEyeDepth(SampleSceneDepth(clamp(uv, 0.0, 1.0)), _ZBufferParams) / max(dot(rd, fwd), 1e-3);
                // part of the ray between the floor patch and the top of the shaft
                float3 w = ro - A;
                float rdD = dot(rd, Dd);
                float wD = dot(w, Dd);
                float s0 = 0.0;
                float s1 = sceneS;
                float hTop = (_CvSh2.y - A.y) / Dd.y;
                if (abs(rdD) > 1e-4)
                {
                    float sa = (0.0 - wD) / rdD;
                    float sb = (hTop - wD) / rdD;
                    s0 = max(s0, min(sa, sb));
                    s1 = min(s1, max(sa, sb));
                }
                if (s1 <= s0) discard;
                float3 rdp = rd - Dd * rdD;
                float3 wpp = w - Dd * wD;
                float a = max(dot(rdp, rdp), 1e-5);
                float b = dot(rdp, wpp);
                float c = dot(wpp, wpp);
                float sc = -b / a;
                float dmin2 = max(c - b * b / a, 0.0);
                float kk = sqrt(2.0 * a) / r;
                float I = exp(-2.0 * dmin2 / (r * r)) * (r * 0.8862269 / sqrt(2.0 * a)) * (BmErf(kk * (s1 - sc)) - BmErf(kk * (s0 - sc)));
                // forward scattering toward the sun, slow dust drift in the light
                float ph = 0.35 + 2.2 * pow(CivSat(dot(rd, Dd)), 6.0);
                float3 mid = ro + rd * clamp(sc, s0, s1);
                float along = dot(mid - A, Dd);
                float dust = 0.75 + 0.25 * sin(along * 13.0 - _CivTime * 0.35 + 1.7 * sin(along * 5.0 + _CivTime * 0.2));
                // brighter toward the opening, fading out at the floor
                float hk = smoothstep(-0.02, 0.25, along) * (0.7 + 0.3 * smoothstep(0.4, 1.6, along));
                float3 col = _CivSunColor.rgb * _CvSh1.w * I * ph * dust * hk;
                return float4(col, 0.0);
            }
            ENDHLSL
        }
    }
}
