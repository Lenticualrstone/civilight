Shader "Civilight/BasaltGlassDepth"
{
    // basalt-cliffs.js DEPTH_WGSL / pipeline 'basalt-depth' (onOpaque): the back faces of the glass columns, depth only
    // (ColorMask 0), cull front, depthBias 2 / slope 1.5, compare less. "The water never paints over glass in front of it."
    // Used as one extra material on every glass renderer (BasaltBiome). Opaque queue (< 2500) so the depth copy sees it.
    // No keywords, no UsePass, no Fallback. Plus a DepthOnly pass with the same state for URP depth prepass setups.
    Properties { }

    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry+450" }

        Pass
        {
            Name "CivBasaltGlassDepth"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Front
            ZWrite On
            ZTest Less
            ColorMask 0
            Offset 1.5, 2

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex bcd_vs
            #pragma fragment bcd_fs
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            struct BcdAttributes
            {
                float3 positionOS : POSITION;
            };

            float4 bcd_vs(BcdAttributes i) : SV_POSITION
            {
                return TransformObjectToHClip(i.positionOS);
            }

            float4 bcd_fs() : SV_Target
            {
                return float4(0.0, 0.0, 0.0, 0.0);
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            Cull Front
            ZWrite On
            ZTest Less
            ColorMask R
            Offset 1.5, 2

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex bcd_vs
            #pragma fragment bcd_depth_fs
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            struct BcdAttributes
            {
                float3 positionOS : POSITION;
            };

            float4 bcd_vs(BcdAttributes i) : SV_POSITION
            {
                return TransformObjectToHClip(i.positionOS);
            }

            float bcd_depth_fs(float4 positionCS : SV_POSITION) : SV_Target
            {
                return positionCS.z;
            }
            ENDHLSL
        }
    }
}
