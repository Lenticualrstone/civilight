Shader "Civilight/Standard"
{
    // Every engine item (spec 1.4). One colour pass, three fragment modes selected by a local keyword:
    //   (none)      CivOpaque       engine.js fs_opaque :732-739   queue 2000, ZWrite On, Cull Back/Off
    //   _CIV_BACK   CivBack         engine.js fs_back   :741-752   queue 2000, ZWrite On, Cull Front (innerFaces walls)
    //   _CIV_TRANS  CivTransmissive engine.js fs_trans  :765-826   queue 3000+, ZWrite Off, Blend Off, samples
    //                                                              _CameraOpaqueTexture / _CameraDepthTexture
    // multi_compile (not shader_feature): materials are created at runtime, so every mode must ship (3 variants).
    // Plus DepthOnly (URP depth prepass) and CivShadow (custom Civilight shadow maps, see Core/Shadow.hlsl).
    // No UsePass and no Fallback to URP shaders (URP Lit variants must never enter the build).
    Properties
    {
        _BaseColor ("Base Color (linear)", Vector) = (0.6038, 0.6038, 0.6038, 1)
        _Roughness ("Roughness", Range(0.02, 1)) = 0.5
        _Metal ("Metal", Range(0, 1)) = 0
        _Clearcoat ("Clearcoat", Range(0, 1)) = 0
        _ClearcoatRoughness ("Clearcoat Roughness", Range(0.02, 1)) = 0.06
        _Specular ("Specular", Float) = 1
        _EmissiveHDR ("Emissive HDR (linear)", Vector) = (0, 0, 0, 0)
        _Scatter ("Scatter", Float) = 0.5
        _Transmission ("Transmission", Range(0, 1)) = 0
        _IOR ("IOR", Float) = 1.45
        _Thickness ("Thickness", Float) = 1
        _Refraction ("Refraction", Float) = 1
        _AttenColor ("Attenuation Color (linear)", Vector) = (1, 1, 1, 0)
        _AttenDist ("Attenuation Distance", Float) = 1
        _Dispersion ("Dispersion", Float) = 0
        _Band0 ("Band 0", Vector) = (0, 0, 0, 0)
        _Band1 ("Band 1", Vector) = (0, 0, 0, 0)
        _Band2 ("Band 2", Vector) = (0, 0, 0, 0)
        _Band3 ("Band 3", Vector) = (0, 0, 0, 0)
        _BandP ("Band Params (count, soft, yMin, yMax)", Vector) = (0, 0, 0, 1)
        _VertexColorMix ("Vertex Color Mix", Float) = 1
        _ReceiveShadow ("Receive Shadow", Float) = 1
        [Enum(UnityEngine.Rendering.CullMode)] _Cull ("Cull", Float) = 2
        _ZWrite ("ZWrite", Float) = 1
    }

    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        Pass
        {
            Name "CivForward"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull [_Cull]
            ZWrite [_ZWrite]
            ZTest LEqual
            Blend Off

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex CivVert
            #pragma fragment CivFrag
            #pragma multi_compile_local_fragment _ _CIV_BACK _CIV_TRANS

            #include "Core/StandardInput.hlsl"
            #include "Core/Lit.hlsl"
            #include "Core/Fog.hlsl"
            #include "Core/Shadow.hlsl"
            #if defined(_CIV_TRANS)
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareOpaqueTexture.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
            #endif

            // engine.js bandColor :699-708
            float3 CivBandColor(float oy)
            {
                float t = CivSat((oy - _BandP.z) / max(_BandP.w - _BandP.z, 1e-4));
                float s = max(_BandP.y, 1e-3);
                int n = (int)(_BandP.x + 0.5);
                float3 c = _Band0.rgb;
                if (n > 1) c = lerp(c, _Band1.rgb, smoothstep(_Band1.w - s, _Band1.w + s, t));
                if (n > 2) c = lerp(c, _Band2.rgb, smoothstep(_Band2.w - s, _Band2.w + s, t));
                if (n > 3) c = lerp(c, _Band3.rgb, smoothstep(_Band3.w - s, _Band3.w + s, t));
                return c;
            }

            // engine.js baseAt :709-713
            float3 CivBaseAt(CivVaryings v)
            {
                float3 c = _BaseColor.rgb;
                if (_BandP.x > 0.5) c = CivBandColor(v.objY);
                return c * lerp(float3(1.0, 1.0, 1.0), v.color, _VertexColorMix);
            }

            CivSurf CivSurfOf(CivVaryings v)
            {
                CivSurf s;
                s.base = CivBaseAt(v);
                s.rough = _Roughness;
                s.metal = _Metal;
                s.cc = _Clearcoat;
                s.ccr = _ClearcoatRoughness;
                s.spec = _Specular;
                return s;
            }

        #if defined(_CIV_TRANS)
            // engine.js sampleOpaque: viewport uv (Unity y-up normalized screen uv), clamped inside the viewport.
            float3 CivSampleOpaque(float2 uv)
            {
                return SampleSceneColor(clamp(uv, 0.001, 0.999)).rgb;
            }
        #endif

            float4 CivFrag(CivVaryings v, FRONT_FACE_TYPE ff : FRONT_FACE_SEMANTIC) : SV_Target
            {
                float2 fc = v.positionCS.xy;
                float3 wp = CivToEnginePos(v.positionWS);
                float3 Vd = normalize(CivCameraPosEngine() - wp);

            #if defined(_CIV_BACK)
                // Interior wall of a transmissive volume (outward normal, no face flip).
                float3 NuB = normalize(v.normalWS);
                float3 No = normalize(CivToEngineDir(NuB));
                float3 baseB = CivBaseAt(v);
                float shB = 1.0;
                if (_ReceiveShadow > 0.5) shB = CivShadow(v.positionWS, NuB, fc);
                float3 Lb = normalize(_CivSunDir.xyz);
                float3 outside = CivBackdrop(-Vd) * 0.55 + CivIrradiance(No) * 0.5;
                float3 sunB = _CivSunColor.rgb * CivSat(dot(No, Lb) * 0.5 + 0.5) * 0.22 * lerp(0.3, 1.0, shB);
                float3 cB = baseB * (outside + sunB) * max(_Scatter, 0.15) + _EmissiveHDR.rgb;
                return float4(CivFogMix(cB, wp), 1.0);
            #else
                float3 Nu = normalize(v.normalWS);
                if (!IS_FRONT_VFACE(ff, true, false)) Nu = -Nu;
                float3 N = normalize(CivToEngineDir(Nu));
                float sh = 1.0;
                if (_ReceiveShadow > 0.5) sh = CivShadow(v.positionWS, Nu, fc);

              #if defined(_CIV_TRANS)
                float nv = max(dot(N, Vd), 1e-3);
                CivSurf s = CivSurfOf(v);
                float2 uv = GetNormalizedScreenSpaceUV(v.positionCS);       // y-up (engine uv is y-down)
                float aspect = _ScaledScreenParams.x / _ScaledScreenParams.y;
                // thickness from the opaque depth behind, bounded by the material thickness
                float fragEye = -TransformWorldToView(v.positionWS).z;
                float behind = LinearEyeDepth(SampleSceneDepth(uv), _ZBufferParams) - fragEye;
                float maxT = max(_Thickness, 1e-3);
                float thick = clamp(behind, 0.0, maxT);
                // screen-space refraction (view-space normal from the UNITY normal: no double x flip)
                float3 Nv = mul((float3x3)UNITY_MATRIX_V, Nu);
                float k = _Refraction * 0.06 * CivSat(thick / maxT + 0.25) * (1.0 - 1.0 / _IOR) * 2.2;
                float2 off = float2(-Nv.x / aspect, Nv.y) * k;              // engine (y-down) offset
                float disp = _Dispersion;
                float br = s.rough * s.rough * 0.05;
                float j = CivIgn(fc) * 6.2831853;
                float3 tr = float3(0.0, 0.0, 0.0);
                [unroll] for (int i = 0; i < 7; i++)
                {
                    float a = i * 2.3999632 + j;
                    float rr = sqrt((i + 0.5) / 7.0) * br;
                    float2 o = off + float2(cos(a) / aspect, sin(a)) * rr;
                    o.y = -o.y;                                             // y-down -> y-up
                    tr.r += CivSampleOpaque(uv + o * (1.0 + disp)).r;
                    tr.g += CivSampleOpaque(uv + o).g;
                    tr.b += CivSampleOpaque(uv + o * (1.0 - disp)).b;
                }
                tr /= 7.0;
                // Beer-Lambert absorption
                float3 sigma = -log(max(_AttenColor.rgb * s.base, float3(0.002, 0.002, 0.002))) / max(_AttenDist, 1e-3);
                float3 T = exp(-sigma * thick);
                float3 L = normalize(_CivSunDir.xyz);
                float3 H = normalize(L + Vd);
                float nl = CivSat(dot(N, L));
                float nh = CivSat(dot(N, H));
                float vh = CivSat(dot(Vd, H));
                float ra = max(s.rough * s.rough, 0.002);
                float f0q = (_IOR - 1.0) / (_IOR + 1.0);
                float f0 = f0q * f0q;
                float Fr = f0 + (1.0 - f0) * CivPow5(1.0 - nv);
                float Fs = f0 + (1.0 - f0) * CivPow5(1.0 - vh);
                float3 R = reflect(-Vd, N);
                float3 refl = CivEnvColor(R, s.rough, 1.0) * _CivAmbient.w;
                float3 specSun = CivD_GGX(nh, ra) * CivV_Smith(nv, nl, ra) * Fs * _CivSunColor.rgb * nl * sh;
                // soft inner scatter: body colour glows where light is absorbed
                float3 glow = s.base * (CivIrradiance(N) * 0.6 + _CivSunColor.rgb * CivSat(dot(N, L) * 0.5 + 0.5) * lerp(0.35, 1.0, sh) * 0.22)
                              * (1.0 - dot(T, float3(0.3333, 0.3333, 0.3333))) * _Scatter;
                float3 through = (tr * T + glow) * (1.0 - Fr) + refl * Fr + specSun;
                CivSurf sd = s;
                sd.metal = 0.0;
                float3 solid = CivShadeLit(wp, N, Vd, sd, sh);
                float3 c = lerp(solid, through, _Transmission);
                if (s.cc > 0.0 && _Transmission > 0.0)
                {
                    float fc2 = (0.04 + 0.96 * CivPow5(1.0 - nv)) * s.cc * _Transmission;
                    float ac = max(s.ccr * s.ccr, 0.002);
                    c = c * (1.0 - fc2) + fc2 * CivEnvColor(R, s.ccr, 1.0) * _CivAmbient.w
                        + CivD_GGX(nh, ac) * CivV_Smith(nv, nl, ac) * 0.04 * s.cc * _CivSunColor.rgb * nl * sh;
                }
                if (_CivLightInfo.x > 0.5 && _Transmission > 0.0)
                {
                    CivSurf sg = s;
                    sg.base = float3(0.0, 0.0, 0.0);
                    sg.metal = 0.0;
                    c += CivLocalLights(wp, N, Vd, sg) * _Transmission;
                }
                c += _EmissiveHDR.rgb;
                return float4(CivFogMix(c, wp), 1.0);
              #else
                float3 c = CivShadeLit(wp, N, Vd, CivSurfOf(v), sh) + _EmissiveHDR.rgb;
                return float4(CivFogMix(c, wp), 1.0);
              #endif
            #endif
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            Cull [_Cull]
            ZWrite On
            ZTest LEqual
            ColorMask R

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex DepthVert
            #pragma fragment DepthFrag
            #include "Core/StandardInput.hlsl"

            float4 DepthVert(CivAttributes i) : SV_POSITION
            {
                return TransformObjectToHClip(i.positionOS);
            }

            float DepthFrag(float4 positionCS : SV_POSITION) : SV_Target
            {
                return positionCS.z;
            }
            ENDHLSL
        }

        Pass
        {
            // Custom Civilight shadow maps (drawn by the shadow feature with ShaderTagId "CivShadow").
            // engine.js pipeline 'shadow': cullMode none, depthBias 2, depthBiasSlopeScale 2.
            Name "CivShadow"
            Tags { "LightMode" = "CivShadow" }
            Cull Off
            ZWrite On
            ZTest LEqual
            ColorMask 0
            Offset 2, 2

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex ShadowVert
            #pragma fragment ShadowFrag
            #include "Core/StandardInput.hlsl"
            #include "Core/Shadow.hlsl"

            float4 ShadowVert(CivAttributes i) : SV_POSITION
            {
                return CivShadowCasterClip(TransformObjectToWorld(i.positionOS));
            }

            float4 ShadowFrag() : SV_Target
            {
                return 0;
            }
            ENDHLSL
        }
    }
}
