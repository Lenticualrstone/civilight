Shader "Civilight/Foliage"
{
    // Wind-swept leaf meshes of forest, rainforest and ruins (scenes/forest.js FOLIAGE_WGSL / FOLIAGE_SHADOW_WGSL,
    // rainforest.js :1335-1366, ruins.js :1411-1441). One shader, no keywords: the ruins differences are material values
    //   _FlutterBoost 0, _BackScale 0.32, _WindC.w 0 (no gust front), roughness 0.62 / specular 0.45 in _WindB.w / _WindD.x.
    // Presets are in Scripts/Civilight/Shared/Foliage/FoliageRenderer.cs (FoliageWind).
    // Passes: CivForward (UniversalForwardOnly), DepthOnly (same sway, so the depth copy / prepass matches),
    // CivShadow (custom Civilight shadow map, drawn by CivilightShadowFeature and the FoliageRenderer shadow hook).
    // No UsePass, no Fallback. The only multi_compile is GPU instancing (leaf instances via Graphics.RenderMeshInstanced).
    Properties
    {
        _WindA ("Wind A (dir x, dir z, strength, time scale)", Vector) = (0.9431, 0.3329, 1, 0.75)
        _WindB ("Wind B (gust boost, flutter, translucency, roughness)", Vector) = (0, 0.22, 1.7, 0.62)
        _WindC ("Wind C (gust-front x, z, start time, amplitude)", Vector) = (0, 0, -100, 0)
        _WindD ("Wind D (specular, underside tint rgb)", Vector) = (0.5, 1.2, 1.25, 1)
        _FlutterBoost ("Flutter scaled by gust boost (0/1)", Float) = 1
        _BackScale ("Back-light translucency scale", Float) = 0.35
    }

    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        Pass
        {
            // engine: cullMode none, depth less + write, opaque pass.
            Name "CivForward"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Off
            ZWrite On
            ZTest LEqual
            Blend Off

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex FolVert
            #pragma fragment FolFrag
            #pragma multi_compile_instancing

            #include "Foliage.hlsl"
            #include "Core/Lit.hlsl"
            #include "Core/Fog.hlsl"
            #include "Core/Shadow.hlsl"

            struct FolVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;   // Unity world, after the sway
                float3 normalWS   : TEXCOORD1;   // Unity world (the engine passes the unswayed normal)
                float3 color      : TEXCOORD2;
            };

            FolVaryings FolVert(FolAttributes i)
            {
                UNITY_SETUP_INSTANCE_ID(i);
                FolVaryings o;
                float3 wp0 = TransformObjectToWorld(i.positionOS);
                float3 nWS = TransformObjectToWorldNormal(i.normalOS);
                float3 wp = CivFoliageSwayWS(wp0, nWS, i.uv.x, i.uv.y);
                o.positionWS = wp;
                o.normalWS = nWS;
                o.color = i.color.rgb;
                o.positionCS = TransformWorldToHClip(wp);
                return o;
            }

            // fs_fol (forest.js:1024-1041)
            float4 FolFrag(FolVaryings v, FRONT_FACE_TYPE ff : FRONT_FACE_SEMANTIC) : SV_Target
            {
                float3 Nu = normalize(v.normalWS);
                float3 leaf = v.color;
                if (!IS_FRONT_VFACE(ff, true, false))
                {
                    Nu = -Nu;
                    leaf = leaf * _WindD.yzw;
                }
                float3 wp = CivToEnginePos(v.positionWS);
                float3 N = normalize(CivToEngineDir(Nu));
                float3 Vd = normalize(CivCameraPosEngine() - wp);
                float sh = CivShadow(v.positionWS, Nu, v.positionCS.xy);
                CivSurf s;
                s.base = leaf;
                s.rough = _WindB.w;
                s.metal = 0.0;
                s.cc = 0.0;
                s.ccr = 0.3;
                s.spec = _WindD.x;
                float3 c = CivShadeLit(wp, N, Vd, s, sh);
                // light through the leaf (back-lit translucency)
                float3 L = normalize(_CivSunDir.xyz);
                float back = CivSat(dot(-N, L)) * _WindB.z;
                c += leaf * _CivSunColor.rgb * back * sh * _BackScale * (0.4 + 0.6 * pow(CivSat(dot(-Vd, L)), 2.0));
                return float4(CivFogMix(c, wp), 1.0);
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            Cull Off
            ZWrite On
            ZTest LEqual
            ColorMask R

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex FolDepthVert
            #pragma fragment FolDepthFrag
            #pragma multi_compile_instancing

            #include "Foliage.hlsl"

            float4 FolDepthVert(FolAttributes i) : SV_POSITION
            {
                UNITY_SETUP_INSTANCE_ID(i);
                float3 wp0 = TransformObjectToWorld(i.positionOS);
                float3 nWS = TransformObjectToWorldNormal(i.normalOS);
                return TransformWorldToHClip(CivFoliageSwayWS(wp0, nWS, i.uv.x, i.uv.y));
            }

            float FolDepthFrag(float4 positionCS : SV_POSITION) : SV_Target
            {
                return positionCS.z;
            }
            ENDHLSL
        }

        Pass
        {
            // vs_fols (forest.js:1043-1047): F.lightViewProj * (p + swayOff(...)); engine pipeline: cullMode none,
            // depthBias 2, slope scale 2. LightMode "CivShadow" is drawn by CivilightShadowFeature (renderers) and by
            // FoliageRenderer's ShadowCasters hook (instanced / Renderer-less meshes).
            Name "CivShadow"
            Tags { "LightMode" = "CivShadow" }
            Cull Off
            ZWrite On
            ZTest LEqual
            ColorMask 0
            Offset 2, 2

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex FolShadowVert
            #pragma fragment FolShadowFrag
            #pragma multi_compile_instancing

            #include "Foliage.hlsl"
            #include "Core/Shadow.hlsl"

            float4 FolShadowVert(FolAttributes i) : SV_POSITION
            {
                UNITY_SETUP_INSTANCE_ID(i);
                float3 wp0 = TransformObjectToWorld(i.positionOS);
                float3 nWS = TransformObjectToWorldNormal(i.normalOS);
                return CivShadowCasterClip(CivFoliageSwayWS(wp0, nWS, i.uv.x, i.uv.y));
            }

            float4 FolShadowFrag() : SV_Target
            {
                return 0;
            }
            ENDHLSL
        }
    }
}
