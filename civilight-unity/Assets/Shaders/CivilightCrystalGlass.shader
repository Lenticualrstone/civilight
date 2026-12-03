Shader "Civilight/CrystalGlass"
{
    // Transmissive crystal / glass. Reads the camera opaque texture (enabled on CivilightURP) for a refracted
    // view of what is behind, tints it by the base colour x vertex colour, adds Fresnel (F0 from IOR), sun
    // specular and an inner glow. Like the web engine's trans pipelines it does NOT alpha-blend: the
    // see-through look comes from the refracted copy of the opaque scene, and the fragment overwrites with alpha 1.
    Properties
    {
        _BaseColor ("Tint Color", Color) = (0.45, 0.92, 0.96, 0.52)
        _UseVertexColor ("Use Vertex Color", Float) = 1
        _Transmission ("Transmission", Range(0.0, 1.0)) = 0.85
        _IOR ("Index Of Refraction", Range(1.0, 2.5)) = 1.5
        _Roughness ("Roughness", Range(0.0, 1.0)) = 0.08
        _EmissionColor ("Inner Glow Color", Color) = (0.25, 0.85, 0.95, 1)
        _EmissionStrength ("Glow Strength", Range(0.0, 4.0)) = 0.6
        _FresnelPower ("Fresnel Power", Range(1.0, 8.0)) = 3.2
        [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Cull", Float) = 2
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" }

        Pass
        {
            Name "CrystalForward"
            Tags { "LightMode" = "UniversalForward" }
            Blend Off
            ZWrite Off
            ZTest LEqual
            Cull [_Cull]

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile _ _MAIN_LIGHT_SHADOWS _MAIN_LIGHT_SHADOWS_CASCADE _MAIN_LIGHT_SHADOWS_SCREEN
            #pragma multi_compile_fog
            #pragma multi_compile_instancing

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareOpaqueTexture.hlsl"

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                float4 color      : COLOR;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS   : TEXCOORD1;
                float4 color      : COLOR;
                float  fogFactor  : TEXCOORD2;
                UNITY_VERTEX_INPUT_INSTANCE_ID
                UNITY_VERTEX_OUTPUT_STEREO
            };

            CBUFFER_START(UnityPerMaterial)
                half4 _BaseColor;
                half  _UseVertexColor;
                half  _Transmission;
                half  _IOR;
                half  _Roughness;
                half4 _EmissionColor;
                half  _EmissionStrength;
                half  _FresnelPower;
                half  _Cull;
            CBUFFER_END

            Varyings vert(Attributes IN)
            {
                Varyings OUT = (Varyings)0;
                UNITY_SETUP_INSTANCE_ID(IN);
                UNITY_TRANSFER_INSTANCE_ID(IN, OUT);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(OUT);
                VertexPositionInputs posInputs = GetVertexPositionInputs(IN.positionOS.xyz);
                OUT.positionCS = posInputs.positionCS;
                OUT.positionWS = posInputs.positionWS;
                OUT.normalWS = TransformObjectToWorldNormal(IN.normalOS);
                OUT.color = IN.color;
                OUT.fogFactor = ComputeFogFactor(posInputs.positionCS.z);
                return OUT;
            }

            half4 frag(Varyings IN, FRONT_FACE_TYPE isFrontFace : FRONT_FACE_SEMANTIC) : SV_Target
            {
                UNITY_SETUP_INSTANCE_ID(IN);
                half3 N = normalize(IN.normalWS);
                N = IS_FRONT_VFACE(isFrontFace, N, -N);
                half3 V = normalize(GetWorldSpaceViewDir(IN.positionWS));
                float4 shadowCoord = TransformWorldToShadowCoord(IN.positionWS);
                Light mainLight = GetMainLight(shadowCoord);
                half3 L = mainLight.direction;
                half3 H = SafeNormalize(L + V);

                half NdotV = saturate(dot(N, V));
                half f0 = (_IOR - 1.0h) / (_IOR + 1.0h);
                f0 *= f0;
                half fresnel = f0 + (1.0h - f0) * pow(1.0h - NdotV, _FresnelPower);
                half specPow = lerp(256.0h, 16.0h, _Roughness);
                half spec = pow(saturate(dot(N, H)), specPow) * 1.8h * mainLight.shadowAttenuation;

                half3 tint = lerp(half3(1, 1, 1), IN.color.rgb, _UseVertexColor) * _BaseColor.rgb;

                // Refraction: offset the screen UV along the view-space normal, scaled by how much the IOR bends.
                float2 screenUV = GetNormalizedScreenSpaceUV(IN.positionCS);
                half3 normalVS = TransformWorldToViewDir(N, true);
                float2 refractUV = saturate(screenUV - normalVS.xy * (0.06 * (_IOR - 1.0h)));
                half3 behind = SampleSceneColor(refractUV);

                half3 litCol = tint * (0.35h + 0.65h * saturate(dot(N, L))) * mainLight.color + SampleSH(N) * tint * 0.4h;
                half3 body = lerp(litCol, behind * tint, _Transmission);
                half3 col = body
                          + _EmissionColor.rgb * _EmissionStrength * (0.35h + 0.65h * fresnel)
                          + mainLight.color * spec
                          + fresnel * 0.5h * SampleSH(reflect(-V, N));
                col = MixFog(col, IN.fogFactor);

                return half4(col, 1.0h);
            }
            ENDHLSL
        }
    }
}
