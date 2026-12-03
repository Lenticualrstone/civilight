Shader "Civilight/MountainMist"
{
    // Valley mist of the mountain range (scenes/mountains.js MIST_WGSL vs_mist / fs_mist): a height-falloff volume,
    // ray-marched (12 steps, ign jitter) through a rounded box from its front faces to the opaque depth behind or the
    // box exit, drawn in the transparent pass like the engine's onTransparent hook. Time-driven drift (_CivTime).
    // Blend One OneMinusSrcAlpha, alpha Zero One (premultiplied, the alpha channel of the target is kept), ZWrite Off,
    // ZTest Less, Cull Back, queue 3100 (set by MountainsBiome). Needs the URP Depth Texture (spec 1.7).
    // No DepthOnly / CivShadow pass: the mist is a hook draw, not an engine item (no depth write, no shadow).
    Properties
    {
        _MistDims ("Dims (half width, half depth, corner radius, strength)", Vector) = (1.15, 1.15, 0.24, 1)
        _MistHts ("Heights (valley floor y, scale height, mist top y, block bottom y)", Vector) = (0.462, 0.085, 0.754, 0.012)
        _MistCol ("Mist (linear rgb, density scale)", Vector) = (0.584, 0.672, 0.760, 7)
        _MistMisc ("Misc (drift speed, 0, 0, 0)", Vector) = (0.035, 0, 0, 0)
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+100" "IgnoreProjector" = "True" }

        Pass
        {
            Name "MountainMist"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Back
            ZWrite Off
            ZTest Less
            Blend One OneMinusSrcAlpha, Zero One

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex MistVert
            #pragma fragment MistFrag

            #include "Assets/Shaders/Civilight/Core/Frame.hlsl"
            #include "Assets/Shaders/Civilight/Core/Noise.hlsl"
            #include "Assets/Shaders/Civilight/Core/Env.hlsl"
            #include "Assets/Shaders/Civilight/Core/Fog.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"

            // WGSL struct MistU
            CBUFFER_START(UnityPerMaterial)
                float4 _MistDims;   // half width, half depth, corner radius, strength
                float4 _MistHts;    // valley floor y, scale height, mist top y, block bottom y (engine space)
                float4 _MistCol;    // mist colour (linear), density scale
                float4 _MistMisc;   // drift speed
            CBUFFER_END

            float MistHash(float2 p) { return frac(sin(dot(p, float2(127.1, 311.7))) * 43758.5453); }

            float MistNoise(float2 p)
            {
                float2 i = floor(p);
                float2 f = frac(p);
                float2 u = f * f * (float2(3.0, 3.0) - 2.0 * f);
                float a = lerp(MistHash(i), MistHash(i + float2(1.0, 0.0)), u.x);
                float b = lerp(MistHash(i + float2(0.0, 1.0)), MistHash(i + float2(1.0, 1.0)), u.x);
                return lerp(a, b, u.y);
            }

            float MistRR(float2 p)
            {
                float2 q = abs(p) - (_MistDims.xy - float2(_MistDims.z, _MistDims.z));
                return length(max(q, float2(0.0, 0.0))) + min(max(q.x, q.y), 0.0) - _MistDims.z;
            }

            float MistDensity(float3 p, float t)
            {
                float h = max(p.y - _MistHts.x, 0.0);
                float fall = exp(-h / _MistHts.y);
                float top = 1.0 - smoothstep(_MistHts.z - 0.1, _MistHts.z, p.y);
                float edge = 1.0 - smoothstep(-0.2, -0.02, MistRR(p.xz));
                float s = t * _MistMisc.x;
                float w = MistNoise(p.xz * 3.1 + float2(s * 0.6, s * 0.25)) * 0.65
                        + MistNoise(p.xz * 7.3 - float2(s, s * 0.4) + float2(p.y * 4.0, p.y * 4.0)) * 0.35;
                return fall * top * edge * smoothstep(0.3, 0.75, w + 0.12);
            }

            struct MistAttributes
            {
                float3 positionOS : POSITION;
            };

            struct MistVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;   // Unity world
            };

            MistVaryings MistVert(MistAttributes i)
            {
                MistVaryings o;
                float3 ws = TransformObjectToWorld(i.positionOS);
                o.positionWS = ws;
                o.positionCS = TransformWorldToHClip(ws);
                return o;
            }

            // WGSL select(rd, vec3f(1e-5), abs(rd) < vec3f(1e-5)), per component.
            float MistSafe(float v) { return abs(v) < 1e-5 ? 1e-5 : v; }

            float4 MistFrag(MistVaryings v) : SV_Target
            {
                float t = _CivTime;
                float2 fc = v.positionCS.xy;
                float2 uv = GetNormalizedScreenSpaceUV(v.positionCS);
                float3 wp = CivToEnginePos(v.positionWS);   // box surface point, engine space (WGSL v.wp)
                float3 ro = CivCameraPosEngine();
                float3 rd = normalize(wp - ro);
                float tIn = distance(wp, ro);

                // end of the segment: the opaque surface behind, or where the ray leaves the mist box
                float d0 = SampleSceneDepth(clamp(uv, 0.0, 1.0));
                float tEnd = 1e6;
#if UNITY_REVERSED_Z
                bool farPlane = d0 <= 0.0;
#else
                bool farPlane = d0 >= 1.0;
                d0 = lerp(UNITY_NEAR_CLIP_VALUE, 1.0, d0);
#endif
                if (!farPlane)
                {
                    float3 opWS = ComputeWorldSpacePosition(uv, d0, UNITY_MATRIX_I_VP);
                    tEnd = distance(CivToEnginePos(opWS), ro);
                }
                float3 rds = float3(MistSafe(rd.x), MistSafe(rd.y), MistSafe(rd.z));
                float3 inv = float3(1.0, 1.0, 1.0) / rds;
                float3 bmin = float3(-_MistDims.x, _MistHts.w, -_MistDims.y);
                float3 bmax = float3(_MistDims.x, _MistHts.z, _MistDims.y);
                float3 ta = (bmin - ro) * inv;
                float3 tb = (bmax - ro) * inv;
                float3 tf = max(ta, tb);
                float tExit = min(min(tf.x, tf.y), tf.z);
                tEnd = min(tEnd, tExit);
                float len = tEnd - tIn;
                if (len <= 0.0) discard;

                const int STEPS = 12;
                float ds = len / (float)STEPS;
                float jit = CivIgn(fc);
                float tau = 0.0;
                [loop] for (int i = 0; i < STEPS; i++)
                {
                    float3 p = ro + rd * (tIn + ((float)i + jit) * ds);
                    tau += MistDensity(p, t) * ds;
                }
                tau *= _MistCol.w * _MistDims.w;
                float a = 1.0 - exp(-tau);
                if (a < 0.002) discard;

                // soft sky light from above plus forward scatter of the key light
                float3 L = normalize(_CivSunDir.xyz);
                float mu = dot(rd, L);
                float phase = 0.55 + 1.2 * pow(CivSat(mu * 0.5 + 0.5), 8.0);
                float3 lit = CivIrradiance(float3(0.0, 1.0, 0.0)) * 0.8 + _CivSunColor.rgb * 0.1 * phase;
                float3 c = CivFogMix(_MistCol.rgb * lit, wp);
                return float4(c * a, a);
            }
            ENDHLSL
        }
    }
}
