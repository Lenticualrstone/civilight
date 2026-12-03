Shader "Civilight/StylizedWater"
{
    Properties
    {
        _ShallowColor ("Shallow Color", Color) = (0.14, 0.72, 0.78, 0.55)
        _DeepColor ("Deep Color", Color) = (0.04, 0.22, 0.44, 0.88)
        _Absorption ("Depth Absorption", Range(0.1, 4.0)) = 1.1
        _CausticsStrength ("Caustics Strength", Range(0.0, 2.0)) = 0.8
        _WaveAmp ("Wave Amplitude", Range(0.0, 0.08)) = 0.012
        _WaveSpeed ("Wave Speed", Range(0.0, 4.0)) = 1.2
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" }
        // Like the web engine's water pipelines: no blending. What is under the surface comes from the camera
        // opaque texture (refracted a little by the swell), mixed with the water colour by depth absorption.
        Blend Off
        ZWrite Off
        Cull Off

        Pass
        {
            Name "WaterForward"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.0
            #pragma multi_compile_fog
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareOpaqueTexture.hlsl"

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS   : TEXCOORD1;
                float4 screenPos  : TEXCOORD2;
                float  fogFactor  : TEXCOORD3;
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };

            CBUFFER_START(UnityPerMaterial)
                half4  _ShallowColor;
                half4  _DeepColor;
                half   _Absorption;
                half   _CausticsStrength;
                half   _WaveAmp;
                half   _WaveSpeed;
            CBUFFER_END

            // Set globally by BlockOrbitController.OnTap (Shader.SetGlobalVector / SetGlobalFloat), so they are
            // deliberately not material properties.
            float4 _RippleOrigin;
            float  _RippleStrength;

            Varyings vert(Attributes IN)
            {
                Varyings OUT = (Varyings)0;
                UNITY_SETUP_INSTANCE_ID(IN);
                UNITY_TRANSFER_INSTANCE_ID(IN, OUT);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(OUT);
                float3 ws = TransformObjectToWorld(IN.positionOS.xyz);
                float t = _Time.y * _WaveSpeed;

                // Gentle surface swell + interactive tap ripple
                float swell = sin(ws.x * 4.5 + t) * cos(ws.z * 3.8 - t * 0.8) * _WaveAmp;
                float rDist = length(ws.xz - _RippleOrigin.xz);
                float rAge = max(0.0, _Time.y - _RippleOrigin.w);
                float ripple = sin(rDist * 18.0 - rAge * 9.0) * exp(-rDist * 2.5 - rAge * 1.8) * 0.03 * _RippleStrength;

                float3 displacedOS = IN.positionOS.xyz + float3(0, (swell + ripple) * step(0.5, IN.normalOS.y), 0);
                VertexPositionInputs posInputs = GetVertexPositionInputs(displacedOS);
                OUT.positionCS = posInputs.positionCS;
                OUT.positionWS = posInputs.positionWS;
                OUT.normalWS = TransformObjectToWorldNormal(IN.normalOS);
                OUT.screenPos = ComputeScreenPos(posInputs.positionCS);
                OUT.fogFactor = ComputeFogFactor(posInputs.positionCS.z);
                return OUT;
            }

            half4 frag(Varyings IN) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(IN);
                float2 screenUV = IN.screenPos.xy / IN.screenPos.w;
                float rawSceneDepth = SampleSceneDepth(screenUV);
                float sceneEyeDepth = LinearEyeDepth(rawSceneDepth, _ZBufferParams);
                float surfaceEyeDepth = LinearEyeDepth(IN.positionCS.z, _ZBufferParams);
                float waterDepth = max(0.0, sceneEyeDepth - surfaceEyeDepth);

                half absorb = saturate(1.0 - exp(-waterDepth * _Absorption));
                half3 waterCol = lerp(_ShallowColor.rgb, _DeepColor.rgb, absorb);
                half alpha = lerp(_ShallowColor.a, _DeepColor.a, absorb);

                // Analytic caustics in shallow areas
                float2 p = IN.positionWS.xz * 4.2 + _Time.y * 0.45;
                half c1 = sin(p.x * 2.3 + sin(p.y * 1.9));
                half c2 = cos(p.y * 2.7 - sin(p.x * 2.1));
                half caustics = pow(saturate(0.5 + 0.5 * (c1 * c2)), 4.0) * (1.0 - absorb) * _CausticsStrength;

                half3 N = normalize(IN.normalWS);
                half3 V = normalize(GetWorldSpaceViewDir(IN.positionWS));
                Light mainLight = GetMainLight();
                half fresnel = pow(1.0 - saturate(dot(N, V)), 4.0);
                half3 H = normalize(mainLight.direction + V);
                half spec = pow(saturate(dot(N, H)), 96.0) * 1.4;

                float2 refractUV = saturate(screenUV + N.xz * 0.012);
                half3 behind = SampleSceneColor(refractUV);
                half cover = saturate(alpha + fresnel * 0.25);
                half3 col = lerp(behind, waterCol, cover) + caustics * mainLight.color * 0.45 + mainLight.color * (spec + fresnel * 0.35);
                col = MixFog(col, IN.fogFactor);
                return half4(col, 1.0h);
            }
            ENDHLSL
        }
    }
}
