Shader "Civilight/Backdrop"
{
    // Full-screen sky behind every Civilight camera (the Unity SurfaceView sits behind the app window, so Unity
    // owns the background while 3D is on screen). Same look as the web prototype's backdrop(): ground below the
    // horizon, skyHorizon at it, skyTop above, crossfaded between two biomes by _Blend.
    //
    // The mesh is a quad whose object-space xy is already clip space (-1..1); the vertex shader ignores the
    // transform. Each camera only renders its own viewport, so _CivilightViewRect (set per camera from
    // RenderPipelineManager.beginCameraRendering) maps the camera-local uv back to whole-screen uv, and the
    // gradient stays continuous across the grid slots.
    Properties
    {
        _TopA ("Sky Top A", Color) = (0.04, 0.09, 0.17, 1)
        _HorizonA ("Sky Horizon A", Color) = (0.17, 0.28, 0.38, 1)
        _GroundA ("Ground A", Color) = (0.03, 0.07, 0.12, 1)
        _TopB ("Sky Top B", Color) = (0.04, 0.09, 0.17, 1)
        _HorizonB ("Sky Horizon B", Color) = (0.17, 0.28, 0.38, 1)
        _GroundB ("Ground B", Color) = (0.03, 0.07, 0.12, 1)
        _Blend ("A to B", Range(0.0, 1.0)) = 0
        _HorizonV ("Horizon Height", Range(0.0, 1.0)) = 0.42
    }

    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Background" "IgnoreProjector" = "True" "PreviewType" = "Plane" }

        Pass
        {
            Name "Backdrop"
            Tags { "LightMode" = "UniversalForward" }
            Cull Off
            ZWrite Off
            ZTest Always
            Blend One Zero

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex vert
            #pragma fragment frag

            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            struct Attributes
            {
                float4 positionOS : POSITION;
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv         : TEXCOORD0;
            };

            CBUFFER_START(UnityPerMaterial)
                half4 _TopA;
                half4 _HorizonA;
                half4 _GroundA;
                half4 _TopB;
                half4 _HorizonB;
                half4 _GroundB;
                half  _Blend;
                half  _HorizonV;
            CBUFFER_END

            // x, y, width, height of the camera rect being rendered (normalised, bottom-left origin).
            float4 _CivilightViewRect;

            Varyings vert(Attributes IN)
            {
                Varyings OUT;
                float2 p = IN.positionOS.xy;
                #if UNITY_REVERSED_Z
                    float farZ = 0.0001;
                #else
                    float farZ = 0.9999;
                #endif
                // _ProjectionParams.x is -1 while rendering with a flipped projection (into a render texture on
                // top-left-origin APIs); a raw clip-space position has to follow the same flip.
                OUT.positionCS = float4(p.x, p.y * _ProjectionParams.x, farZ, 1.0);
                OUT.uv = p * 0.5 + 0.5;
                return OUT;
            }

            half3 backdrop(half3 top, half3 horizon, half3 ground, half y)
            {
                half3 lo = lerp(ground, horizon, smoothstep(-0.7h, 0.02h, y));
                return lerp(lo, top, smoothstep(0.0h, 0.9h, y));
            }

            half4 frag(Varyings IN) : SV_Target
            {
                float4 rect = _CivilightViewRect;
                if (rect.z <= 0.0 || rect.w <= 0.0) rect = float4(0.0, 0.0, 1.0, 1.0);
                float v = rect.y + IN.uv.y * rect.w;
                half y = (half)((v - _HorizonV) * 1.6);
                half3 a = backdrop(_TopA.rgb, _HorizonA.rgb, _GroundA.rgb, y);
                half3 b = backdrop(_TopB.rgb, _HorizonB.rgb, _GroundB.rgb, y);
                return half4(lerp(a, b, saturate(_Blend)), 1.0h);
            }
            ENDHLSL
        }
    }
}
