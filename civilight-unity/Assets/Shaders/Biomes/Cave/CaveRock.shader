Shader "Civilight/Cave/Rock"
{
    // crystal-cave.js ROCK_WGSL (vs_rk / fs_rk :1243-1345, vs_rk_shadow :1346-1348): the cave rock, one surface-nets mesh of
    // the signed distance field plus every speleothem (built by CaveRockMesh.cs from the sidecar 'cave-rock-v' / 'cave-rock-i').
    // Procedural detail normals (lumps, grain, bedding grooves, micro-gours on calcite), seep streaks and wet film with
    // fine ripples sliding down, back-lit translucent curtains / straws, druse facets twinkling at the sun and the lights,
    // the section fill on the cut sides, and the chime ring riding the crust.
    //
    // Engine order (crystal-cave.js onOpaque): rock first, then the crystal depth prepass. Queue 2000 here (the crystal
    // prepass is 2400, CrystalSet), so the rock colour is in _CameraOpaqueTexture behind every crystal.
    // Passes: colour (UniversalForwardOnly, Cull Back, ZWrite On), DepthOnly (URP depth prepass), CivShadow (map A: the
    // engine's scene.onShadow rock draw, cullMode none, depthBias 2 / slope 2).
    //
    // Vertex data (CaveRockMesh): POSITION / NORMAL (Unity local of the biome root = mirrored engine data),
    // TEXCOORD0 = a (wet, druse, sky visibility, flow), TEXCOORD1 = (albedo rgb, translucency), TEXCOORD2.x = glass.
    Properties
    {
        _CvMisc ("Misc (segments, base y, section fill, 0)", Vector) = (16, 0.012, 1, 0)
        _CvPrm ("Prm (glow, pulse, chime, sparkle)", Vector) = (1, 0.06, 1, 1)
    }

    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        Pass
        {
            Name "CaveRock"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Back
            ZWrite On
            ZTest LEqual
            Blend Off

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex RockVert
            #pragma fragment RockFrag

            #include "CaveCommon.hlsl"
            #include "Assets/Shaders/Civilight/Core/Env.hlsl"
            #include "Assets/Shaders/Civilight/Core/Brdf.hlsl"
            #include "Assets/Shaders/Civilight/Core/Lights.hlsl"
            #include "Assets/Shaders/Civilight/Core/Fog.hlsl"
            #include "Assets/Shaders/Civilight/Core/Shadow.hlsl"
            #include "Assets/Shaders/Civilight/Core/Cutaway.hlsl"

            struct RockAttributes
            {
                float3 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                float4 a          : TEXCOORD0;   // wet, druse, ambient visibility, flow
                float4 cb         : TEXCOORD1;   // albedo rgb (linear), translucency
                float2 g          : TEXCOORD2;   // glass, 0
            };

            struct RockVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                float3 normalWS   : TEXCOORD1;
                float3 c          : TEXCOORD2;
                float4 a          : TEXCOORD3;
                float2 b          : TEXCOORD4;
            };

            RockVaryings RockVert(RockAttributes i)
            {
                RockVaryings o;
                float3 ws = TransformObjectToWorld(i.positionOS);
                o.positionWS = ws;
                o.normalWS = TransformObjectToWorldNormal(i.normalOS);
                o.positionCS = TransformWorldToHClip(ws);
                o.c = i.cb.rgb;
                o.a = i.a;
                o.b = float2(i.cb.w, i.g.x);
                return o;
            }

            // WGSL RM = mat3x3f(c0, c1, c2) (columns). RM * v = c0 v.x + c1 v.y + c2 v.z; transpose(RM) * g = (c0.g, c1.g, c2.g).
            static const float3 kRm0 = float3(0.788, -0.348, 0.507);
            static const float3 kRm1 = float3(0.462, 0.879, -0.117);
            static const float3 kRm2 = float3(-0.405, 0.326, 0.854);
            float3 RmMul(float3 v) { return kRm0 * v.x + kRm1 * v.y + kRm2 * v.z; }
            float3 RmTMul(float3 g) { return float3(dot(kRm0, g), dot(kRm1, g), dot(kRm2, g)); }

            float4 RockFrag(RockVaryings v) : SV_Target
            {
                float t = _CivTime;
                float2 fc = v.positionCS.xy;
                float3 wp = CivToEnginePos(v.positionWS);
                CivCutClip(wp, fc);   // Unity-only wall cutaway (CaveBiome sets it per camera)
                float3 NsU = normalize(v.normalWS);
                float3 Ns = normalize(CivToEngineDir(NsU));
                float3 Vd = normalize(CivCameraPosEngine() - wp);
                float flow = v.a.w;
                float trans = v.b.x;
                float glass = v.b.y;
                float amb = v.a.z;

                // detail normal: lumps, grain, and bedding grooves on dry limestone (calcite flowstone is smoother)
                float3 wr = RmMul(wp);
                float ext0 = smoothstep(-0.05, -0.005, CvBox(wp));
                float4 n1 = CrVnd(wr * 6.0);
                float4 n2 = CrVnd(wr * 17.0 + float3(3.1, 1.7, 5.3));
                float4 n3 = CrVnd(wr * 46.0 + float3(7.7, 2.2, 9.1));
                float rough = (1.0 - flow) * (1.0 - 0.6 * ext0);
                float3 g = RmTMul(n1.yzw * 6.0 * 0.018 + n2.yzw * 17.0 * (0.004 + 0.005 * rough) + n3.yzw * 46.0 * 0.0022 * rough);
                float sy = wp.y * 15.0 + n1.x * 1.3;
                g.y += cos(sy * 6.2831853) * 6.2831853 * 15.0 * 0.0032 * rough;
                // calcite: tiny rimstone ripples (micro-gours) instead of grain
                float4 mg = CrVnd(float3(wr.x * 60.0, wp.y * 22.0, wr.z * 60.0));
                g += mg.yzw * float3(60.0, 22.0, 60.0) * 0.0009 * flow;
                g *= (1.0 - glass);
                float3 N = normalize(Ns - (g - Ns * dot(g, Ns)));

                // wetness: vertex wetness, patchy, with seep streaks running down the walls
                float streak = CrVnd(float3(wr.x * 13.0, wp.y * 2.2, wr.z * 13.0)).x;
                float wet = clamp(v.a.x + 0.3 * (n1.x - 0.5) * (1.0 - ext0) + 0.35 * (1.0 - abs(Ns.y)) * smoothstep(0.55, 0.8, streak) * (1.0 - ext0), 0.0, 1.0);
                wet = max(wet, glass);

                // albedo: mottling, bedding colour, darker and richer when wet
                float3 alb = v.c * (0.84 + 0.32 * n2.x) * (1.0 + 0.1 * sin(sy * 6.2831853 * 0.5) * rough);
                alb *= lerp(1.0, 0.6, wet * (1.0 - glass));
                float sh = CivShadow(v.positionWS, NsU, fc);
                float3 L = normalize(_CivSunDir.xyz);
                float nl = CivSat(dot(N, L));
                float3 col = alb / CIV_PI * nl * _CivSunColor.rgb * sh;
                CivSurf s;
                s.base = alb; s.rough = lerp(0.9, 0.5, wet); s.metal = 0.0; s.cc = 0.0; s.ccr = 0.0; s.spec = 0.5;
                col += CivLocalLights(wp, N, Vd, s);
                col += alb * CivIrradiance(N) * amb * 1.15;
                // section fill: a soft studio light on the cut sides and the ground above
                float ext = ext0;
                col += alb * float3(0.16, 0.165, 0.18) * (0.55 + 0.45 * dot(N, normalize(float3(0.45, 0.55, 0.7)))) * ext * _CvMisc.z;

                // wet glaze: a thin water film over the big lumps, with fine ripples sliding down (glistening)
                if (wet > 0.03)
                {
                    float4 film = CrVnd(float3(wr.x * 70.0, wp.y * 26.0 + t * 0.35, wr.z * 70.0));
                    float3 gw = RmTMul(n1.yzw * 6.0 * 0.018) + film.yzw * float3(70.0, 26.0, 70.0) * 0.0007;
                    float3 Nw = normalize(Ns - (gw - Ns * dot(gw, Ns)));
                    CivSurf gz;
                    gz.base = float3(0.0, 0.0, 0.0); gz.rough = lerp(0.12, 0.05, glass); gz.metal = 0.0; gz.cc = 0.0; gz.ccr = 0.0; gz.spec = 1.0 + glass;
                    float nvw = max(dot(Nw, Vd), 1e-3);
                    float3 Rw = reflect(-Vd, Nw);
                    float3 Hs = normalize(L + Vd);
                    float aw = gz.rough * gz.rough;
                    float3 sunSpec = CivD_GGX(CivSat(dot(Nw, Hs)), aw) * CivV_Smith(nvw, CivSat(dot(Nw, L)), aw)
                                   * (0.04 + 0.96 * CivPow5(1.0 - CivSat(dot(Vd, Hs)))) * _CivSunColor.rgb * CivSat(dot(Nw, L)) * sh;
                    float fres = 0.03 + 0.97 * CivPow5(1.0 - nvw);
                    float envK = lerp(1.0, 0.1, CvInside(wp)) * amb;
                    col += wet * (CivLocalLights(wp, Nw, Vd, gz) * (1.0 + 2.0 * glass) + min(sunSpec, float3(30.0, 30.0, 30.0))
                                  + CivEnvColor(Rw, 0.08, 0.0) * _CivAmbient.w * envK * fres * 0.8);
                }

                // light through thin calcite (curtains, straws): back-lit glow in the body colour
                if (trans > 0.01)
                {
                    CivSurf tb;
                    tb.base = v.c * 1.5; tb.rough = 1.0; tb.metal = 0.0; tb.cc = 0.0; tb.ccr = 0.0; tb.spec = 0.0;
                    col += trans * (CivLocalLights(wp, -Ns, Vd, tb) * 0.9 + v.c * _CivSunColor.rgb * CivSat(dot(-Ns, L)) * sh * 0.25);
                }

                // druse: tiny crystal facets in the crust twinkle at the lights and the sun
                float druse = v.a.y;
                float3 q = wp * 160.0;
                float3 cell = floor(q);
                float3 hh = CvH33(cell);
                float3 fp = cell + 0.5 + (hh - 0.5) * 0.6;
                float dotm = (1.0 - smoothstep(0.12, 0.34, length(q - fp))) * step(0.42, hh.x);
                if (druse > 0.02 && dotm > 0.0)
                {
                    float3 nf = normalize(Ns + (CvH33(cell + float3(7.1, 3.3, 1.9)) - 0.5) * 1.5);
                    float3 R = reflect(-Vd, nf);
                    float3 gl = _CivSunColor.rgb * pow(CivSat(dot(R, L)), 80.0) * sh;
                    int nlit = (int)_CivLightInfo.x;
                    for (int i = 0; i < 8; i++)
                    {
                        if (i >= nlit) break;
                        float3 Lv = _CivLightPR[i].xyz - wp;
                        float dl = max(length(Lv), 1e-5);
                        gl += _CivLightCol[i].rgb * pow(CivSat(dot(R, Lv / dl)), 70.0) * CivLlWindow(dl, _CivLightPR[i].w) / (0.05 + dl * dl);
                    }
                    gl += CivIrradiance(nf) * amb * 0.4 * pow(CivSat(dot(R, float3(0.0, 1.0, 0.0))), 8.0);
                    col += gl * dotm * druse * (CrRainbow(hh.y * 3.0 + hh.z) * 0.35 + 0.65) * 1.6 * _CvPrm.w;
                }

                // chime ring rides along the crust and the wet film
                col += CvChime(wp) * (0.12 + 0.5 * druse + 0.2 * wet) * (alb * 2.0 + 0.15);
                return float4(CivFogMix(col, wp), 1.0);
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            Cull Back
            ZWrite On
            ZTest LEqual
            ColorMask R

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex DepthVert
            #pragma fragment DepthFrag
            #include "Assets/Shaders/Civilight/Core/Frame.hlsl"
            #include "Assets/Shaders/Civilight/Core/Cutaway.hlsl"

            struct DepthVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
            };

            DepthVaryings DepthVert(float3 positionOS : POSITION)
            {
                DepthVaryings o;
                o.positionWS = TransformObjectToWorld(positionOS);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                return o;
            }

            float DepthFrag(DepthVaryings v) : SV_Target
            {
                CivCutClip(CivToEnginePos(v.positionWS), v.positionCS.xy);   // same cut as the colour pass
                return v.positionCS.z;
            }
            ENDHLSL
        }

        Pass
        {
            // engine scene.onShadow: the rock into shadow map A (crystal-cave.js cave-rock-shadow: cullMode none,
            // depthBias 2, depthBiasSlopeScale 2). Drawn by CivilightShadowFeature (queue <= 2500 -> map A).
            Name "CivShadow"
            Tags { "LightMode" = "CivShadow" }
            Cull Off
            ZWrite On
            ZTest LEqual
            ColorMask 0
            Offset 2, 2

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex ShadowVert
            #pragma fragment ShadowFrag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Assets/Shaders/Civilight/Core/Shadow.hlsl"

            float4 ShadowVert(float3 positionOS : POSITION) : SV_POSITION
            {
                return CivShadowCasterClip(TransformObjectToWorld(positionOS));
            }

            float4 ShadowFrag() : SV_Target
            {
                return 0;
            }
            ENDHLSL
        }
    }
}
