Shader "Civilight/CoralReef"
{
    // The coral reef (scenes/coral-reef.js LIFE_WGSL vs_reef / fs_reef :1312-1429), the web's onOpaque draw of the rigid
    // reef mesh and the swaying reef mesh (glb custom:reef, custom:reef:sway): material id in uv.y, vertex sway with the
    // shared surge, procedural micro relief (corallites, polyps, sponge pores), thin-tissue translucency, soft rim and
    // fluorescence on top of the Civilight BRDF. Cull Off (the web pipeline is cullMode none), both sides lit.
    // Passes: CivForward (UniversalForwardOnly, queue 2000: lands in the opaque / depth copies the water reads) and
    // DepthOnly with the same sway. No CivShadow pass: the scene has no onShadow, the reef casts nothing.
    // No keywords, no UsePass, no Fallback.
    Properties
    {
        _RPrm ("Sway (amount, tempo, surge x, surge z)", Vector) = (1, 1, 0.622, 0.783)
    }

    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        Pass
        {
            Name "CivForward"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Off
            ZWrite On
            ZTest LEqual
            Blend Off

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex ReefVert
            #pragma fragment ReefFrag

            #include "Assets/Shaders/Biomes/Coral/CoralReef.hlsl"
            #include "Assets/Shaders/Civilight/Core/Lit.hlsl"
            #include "Assets/Shaders/Civilight/Core/Fog.hlsl"
            #include "Assets/Shaders/Civilight/Core/Shadow.hlsl"

            struct ReefVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;   // Unity world (after the sway)
                float3 normalWS   : TEXCOORD1;   // Unity world
                float3 color      : TEXCOORD2;   // raw COLOR_0
                float2 info       : TEXCOORD3;   // material id, glow mask
            };

            // per material: x roughness, y bump amount, z bump frequency (1/world), w fluorescence
            static const float4 kCrMatA[13] =
            {
                float4(0.55, 0.45, 260.0, 0.10),  // 0 branching coral
                float4(0.6, 0.35, 300.0, 0.08),   // 1 plates
                float4(0.45, 0.25, 420.0, 0.10),  // 2 brain
                float4(0.75, 0.45, 380.0, 0.12),  // 3 pillar / fuzzy
                float4(0.85, 0.6, 160.0, 0.04),   // 4 sponge
                float4(0.6, 0.0, 1.0, 0.10),      // 5 sea fan
                float4(0.45, 0.0, 1.0, 0.16),     // 6 soft tree coral
                float4(0.35, 0.0, 1.0, 0.30),     // 7 anemone tentacles
                float4(0.55, 0.0, 1.0, 0.0),      // 8 seagrass
                float4(0.5, 0.2, 200.0, 0.0),     // 9 misc (urchin, clam shell, anemone column)
                float4(0.6, 0.5, 340.0, 0.05),    // 10 leather coral
                float4(0.3, 0.15, 300.0, 0.45),   // 11 clam mantle
                float4(0.4, 0.0, 1.0, 0.35)       // 12 zoanthid polyps
            };

            float CrH3(float3 p) { return frac(sin(dot(p, float3(127.1, 311.7, 74.7))) * 43758.5453); }

            float CrN3(float3 p)
            {
                float3 i = floor(p);
                float3 f = frac(p);
                float3 u = f * f * (float3(3.0, 3.0, 3.0) - 2.0 * f);
                float a = lerp(lerp(CrH3(i), CrH3(i + float3(1.0, 0.0, 0.0)), u.x), lerp(CrH3(i + float3(0.0, 1.0, 0.0)), CrH3(i + float3(1.0, 1.0, 0.0)), u.x), u.y);
                float b = lerp(lerp(CrH3(i + float3(0.0, 0.0, 1.0)), CrH3(i + float3(1.0, 0.0, 1.0)), u.x), lerp(CrH3(i + float3(0.0, 1.0, 1.0)), CrH3(i + float3(1.0, 1.0, 1.0)), u.x), u.y);
                return lerp(a, b, u.z);
            }

            ReefVaryings ReefVert(ReefAttributes i)
            {
                ReefVaryings o;
                float mi;
                float glow;
                float3 ws = CoralReefDeform(i.positionOS, i.uv, mi, glow);
                o.positionWS = ws;
                o.normalWS = TransformObjectToWorldNormal(i.normalOS);
                o.color = i.color.rgb;
                o.info = float2(mi, glow);
                o.positionCS = TransformWorldToHClip(ws);
                return o;
            }

            float4 ReefFrag(ReefVaryings v, FRONT_FACE_TYPE ff : FRONT_FACE_SEMANTIC) : SV_Target
            {
                float3 wp = CivToEnginePos(v.positionWS);
                float3 Nu = normalize(v.normalWS);
                if (!IS_FRONT_VFACE(ff, true, false)) Nu = -Nu;
                float3 N = normalize(CivToEngineDir(Nu));
                int mi = (int)(v.info.x + 0.5);
                float4 ma = kCrMatA[clamp(mi, 0, 12)];
                float4 mb = CrMatB(mi);
                float3 Vd = normalize(CivCameraPosEngine() - wp);
                // procedural micro relief (corallites, polyps, sponge pores) as a bump on the normal
                float cav = 1.0;
                if (ma.y > 0.0)
                {
                    float3 q = wp * ma.z;
                    float n0 = CrN3(q);
                    float3 g = float3(CrN3(q + float3(0.5, 0.0, 0.0)) - n0, CrN3(q + float3(0.0, 0.5, 0.0)) - n0, CrN3(q + float3(0.0, 0.0, 0.5)) - n0) * 2.0;
                    N = normalize(N - (g - N * dot(g, N)) * ma.y);
                    cav = 0.82 + 0.18 * smoothstep(0.2, 0.7, n0);
                }
                float3 L = normalize(_CivSunDir.xyz);
                CivSurf s;
                s.base = v.color * cav;
                s.rough = ma.x;
                s.metal = 0.0;
                s.cc = mb.y;
                s.ccr = 0.3;
                s.spec = mb.w;
                float3 NWS = normalize(CrEngineToWorldDir(N));
                float sh = CivShadow(v.positionWS, NWS, v.positionCS.xy);
                float3 c = CivShadeLit(wp, N, Vd, s, sh);
                c += s.base * _CivSunColor.rgb * CivSat(dot(-N, L)) * mb.x * 0.3 * sh;                       // thin tissue: light from behind
                float rim = 1.0 - CivSat(dot(N, Vd));
                c += s.base * CivIrradiance(float3(0.0, 1.0, 0.0)) * mb.x * 0.25 * (rim * rim);              // soft rim
                c += v.color * ma.w * (0.35 + 0.65 * v.info.y) * 0.9;                                        // fluorescence: self-lit, survives the blue
                return float4(CivFogMix(c, wp), 1.0);
            }
            ENDHLSL
        }

        Pass
        {
            // URP depth prepass / depth copy: the water reads the reef (with its sway) from the depth texture.
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            Cull Off
            ZWrite On
            ZTest LEqual
            ColorMask R

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex DepthVert
            #pragma fragment DepthFrag

            #include "Assets/Shaders/Biomes/Coral/CoralReef.hlsl"

            float4 DepthVert(ReefAttributes i) : SV_POSITION
            {
                float mi;
                float glow;
                float3 ws = CoralReefDeform(i.positionOS, i.uv, mi, glow);
                return TransformWorldToHClip(ws);
            }

            float DepthFrag(float4 positionCS : SV_POSITION) : SV_Target
            {
                return positionCS.z;
            }
            ENDHLSL
        }
    }
}
