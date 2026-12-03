Shader "Hidden/Civilight/Haze"
{
    // engine.js WGSL_HAZE (:917-947): closed-form in-scattering of every hazy point / line light along the view ray,
    // up to the opaque depth (geometry in front cuts it). Drawn by CivilightHazeFeature after the transparents.
    // Blend: colour one/one (additive), alpha zero/one (kept), like the engine's 'haze' pipeline (:1373-1375).
    // Everything is computed in ENGINE space (CivToEnginePos: root-relative, X mirrored), lights come from the
    // CivilightFrame globals (Core/Frame.hlsl).
    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" }
        Pass
        {
            Name "CivHaze"
            ZTest Always
            ZWrite Off
            Cull Off
            Blend One One, Zero One

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex Vert
            #pragma fragment Frag

            #include "../Core/Frame.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"

            struct V2F { float4 positionCS : SV_POSITION; };

            V2F Vert(uint id : SV_VertexID)
            {
                V2F o;
                o.positionCS = GetFullScreenTriangleVertexPosition(id);
                return o;
            }

            float HazeOne(float3 eye, float3 dir, float t1, float3 lp, float size, float reach)
            {
                float tc = dot(lp - eye, dir);
                float h = max(length(eye + dir * tc - lp), size);
                float fade = saturate(1.0 - h / max(reach, 1e-3));
                float f2 = fade * fade;
                return (atan((t1 - tc) / h) - atan(-tc / h)) / h * f2 * f2;
            }

            float4 Frag(V2F i) : SV_Target
            {
                int n = (int)_CivLightInfo.x;
                float2 uv = i.positionCS.xy / _ScaledScreenParams.xy;
                float raw = LoadSceneDepth(uint2(i.positionCS.xy));
            #if UNITY_REVERSED_Z
                raw = max(raw, 1e-6);                                 // engine: min(depth, 0.999999)
            #else
                raw = min(raw, 0.999999);
                raw = lerp(UNITY_NEAR_CLIP_VALUE, 1.0, raw);          // OpenGL clip z
            #endif
                float3 wpU = ComputeWorldSpacePosition(uv, raw, UNITY_MATRIX_I_VP);
                float3 eye = CivToEnginePos(_WorldSpaceCameraPos.xyz);
                float3 ray = CivToEnginePos(wpU) - eye;
                float t1 = length(ray);
                float3 dir = ray / max(t1, 1e-5);
                float3 acc = float3(0.0, 0.0, 0.0);
                [loop] for (int k = 0; k < 8; k++)
                {
                    if (k >= n) break;
                    float4 hz = _CivLightHZ[k];
                    if (hz.x <= 0.0) continue;
                    float4 pr = _CivLightPR[k];
                    float4 en = _CivLightEN[k];
                    float4 col = _CivLightCol[k];
                    float size = max(col.w, 0.01);
                    float g = 0.0;
                    if (en.w > 0.5)
                    {
                        [unroll] for (int s = 0; s < 6; s++)
                            g += HazeOne(eye, dir, t1, lerp(pr.xyz, en.xyz, ((float)s + 0.5) / 6.0), size, hz.y);
                        g /= 6.0;
                    }
                    else
                    {
                        g = HazeOne(eye, dir, t1, pr.xyz, size, hz.y);
                    }
                    acc += col.rgb * hz.x * 0.006 * g;
                }
                return float4(acc, 0.0);
            }
            ENDHLSL
        }
    }
}
