Shader "Civilight/CrystalGlass"
{
    Properties
    {
        _BaseColor ("Tint Color", Color) = (0.45, 0.92, 0.96, 0.52)
        _EmissionColor ("Inner Glow Color", Color) = (0.25, 0.85, 0.95, 1)
        _EmissionStrength ("Glow Strength", Range(0.0, 4.0)) = 0.6
        _FresnelPower ("Fresnel Power", Range(1.0, 8.0)) = 3.2
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" }
        Blend SrcAlpha OneMinusSrcAlpha
        ZWrite Off
        Cull Back

        Pass
        {
            Name "CrystalForward"
            Tags { "LightMode" = "UniversalForward" }

            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                float4 color      : COLOR;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS   : TEXCOORD1;
                float4 color      : COLOR;
            };

            CBUFFER_START(UnityPerMaterial)
                half4 _BaseColor;
                half4 _EmissionColor;
                half  _EmissionStrength;
                half  _FresnelPower;
            CBUFFER_END

            Varyings vert(Attributes IN)
            {
                Varyings OUT;
                VertexPositionInputs posInputs = GetVertexPositionInputs(IN.positionOS.xyz);
                OUT.positionCS = posInputs.positionCS;
                OUT.positionWS = posInputs.positionWS;
                OUT.normalWS = TransformObjectToWorldNormal(IN.normalOS);
                OUT.color = IN.color;
                return OUT;
            }

            half4 frag(Varyings IN) : SV_Target
            {
                half3 N = normalize(IN.normalWS);
                half3 V = normalize(GetWorldSpaceViewDir(IN.positionWS));
                Light mainLight = GetMainLight();
                half3 H = normalize(mainLight.direction + V);

                half fresnel = pow(1.0 - saturate(dot(N, V)), _FresnelPower);
                half spec = pow(saturate(dot(N, H)), 128.0) * 1.8;

                half3 tint = IN.color.rgb * _BaseColor.rgb;
                half3 col = tint * (0.45 + 0.55 * saturate(dot(N, mainLight.direction)))
                          + _EmissionColor.rgb * _EmissionStrength * (0.35 + 0.65 * fresnel)
                          + mainLight.color * (spec + fresnel * 0.5);

                half alpha = saturate(_BaseColor.a + fresnel * 0.42);
                return half4(col, alpha);
            }
            ENDHLSL
        }
    }
}
