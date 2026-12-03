Shader "Civilight/Particles/CoralBubbles"
{
    // The rising bubbles of the coral reef (scenes/coral-reef.js LIFE_WGSL vs_bub / fs_bub :1584-1614): camera-facing discs,
    // premultiplied alpha, up to 160 (xyz = position in engine space, w = radius; w <= 0 = off). Unlike the other particle
    // ladders this one is an onOpaque draw in the web (it follows the ray inside scene.onOpaque): it blends into the opaque
    // colour the water then refracts, never writes depth, and the WGSL has no fog and no depth fade. CoralBiome therefore
    // puts the layer's material at queue 2500 (opaque range) instead of the particle default 3100.
    // Drawn with CivParticleLayer / Graphics.RenderPrimitives(Triangles, 6, count); the 160-entry array is _Bub.
    // The name keeps the shared particle setup (Civilight/Particles/<Name>) shipping this shader.
    Properties
    {
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry+500" "IgnoreProjector" = "True" }

        Pass
        {
            Name "CoralBubbles"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Off
            ZWrite Off
            ZTest Less
            Blend One OneMinusSrcAlpha, Zero One

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex BubVert
            #pragma fragment BubFrag

            #include "Assets/Shaders/Civilight/Particles.hlsl"

            float4 _Bub[160];   // xyz position (engine space), w radius

            struct BubVaryings
            {
                float4 positionCS : SV_POSITION;
                float2 q          : TEXCOORD0;
            };

            BubVaryings BubVert(uint vi : SV_VertexID, uint ii : SV_InstanceID)
            {
                float4 b = _Bub[min(ii, 159u)];
                float2 q = kCivQuad[vi];
                float3 pw = CivParticleToWorld(b.xyz);
                float3 right = UNITY_MATRIX_V[0].xyz;   // camera right / up in Unity world (engine: view[0][0], view[1][0], view[2][0])
                float3 up = UNITY_MATRIX_V[1].xyz;
                float3 w = pw + (right * q.x + up * q.y) * b.w;
                BubVaryings o;
                o.q = q;
                o.positionCS = TransformWorldToHClip(w);
                if (b.w <= 0.0) { o.positionCS = float4(2.0, 2.0, 2.0, 1.0); }
                return o;
            }

            float4 BubFrag(BubVaryings v) : SV_Target
            {
                float r = length(v.q);
                if (r > 1.0) discard;
                float rim = pow(r, 5.0);
                float hl = 1.0 - smoothstep(0.0, 0.28, length(v.q - float2(-0.35, 0.4)));
                float3 light = CivIrradiance(float3(0.0, 1.0, 0.0)) * 1.3 + _CivSunColor.rgb * 0.18;
                float a = CivSat(rim * 0.85 + 0.06 + hl * 0.9) * (1.0 - smoothstep(0.92, 1.0, r) * 0.5);
                float3 c = light * (rim * 0.9 + 0.08) + _CivSunColor.rgb * hl * 0.6;
                return float4(c * a, a);
            }
            ENDHLSL
        }
    }
}
