Shader "Civilight/Crystal"
{
    // Crystals of the crystal cave and the crystal forest (spec 2.1 C-Crystal). One merged world-space mesh drawn twice,
    // exactly like the web engine (crystal-cave.js :2017/:2031, crystal-forest.js onOpaque/onTransparent):
    //   1. depth prepass  (pass named like its LightMode, UniversalForwardOnly): front faces into depth, ColorMask 0,
    //                     opaque queue (CrystalSet puts it at 2400: after the rock / grass, so their colour is written first)
    //   2. transparent shade (pass named like its LightMode, SRPDefaultUnlit): ZTest LEqual, ZWrite Off, Blend Off,
    //                     screen-space refraction of _CameraOpaqueTexture with RGB dispersion, facet normals from ddx/ddy,
    //                     Beer-Lambert tint, facet glints, inner glow, local lights, chime ring (CRYSTAL_VS/FS_WGSL).
    // A material has one queue, so CrystalSet gives the renderer TWO materials of this shader (same trick as innerFaces):
    //   depthMat: queue 2400, shade pass disabled     shadeMat: queue 3100, depth pass disabled
    // Variants: _CRYSTAL_FOREST selects the forest's fragment (crystal-forest.js fs_cr) instead of the cave's.
    // DepthOnly (URP depth texture prepass, used on GLES3 + MSAA): enabled on depthMat only, so crystals reach _CameraDepthTexture
    // (haze, pools, transmissive thickness read it). It is harmless to the rock behind the crystal as long as URP depth priming
    // is OFF (default, and the project setup never enables it): the prepass depth then lives in its own texture. With priming
    // ON the rock behind a crystal would be depth-rejected and the refraction would show the clear colour.
    // Crystals do not cast shadows (neither do the web ones).
    // The pass Names equal their LightMode tags on purpose, so Material.SetShaderPassEnabled works whichever of the two it matches on.
    // No UsePass, no Fallback.
    Properties
    {
        _Key0 ("Key colour main (linear)", Vector) = (0.3916, 0.6867, 0.8550, 0)
        _Key1 ("Key colour accent (linear)", Vector) = (0.4793, 0.3140, 1.0, 0)
        _Key2 ("Key colour quartz (linear)", Vector) = (0.7262, 0.8590, 0.9348, 0)
        _CrP ("Params (glow, pulse amp, sparkle, refraction)", Vector) = (1, 0.06, 1, 1)
        _ChimeP ("Chime (strength, ripple speed)", Vector) = (1, 0.85, 0, 0)
        _Rip0 ("Ring 0", Vector) = (0, -10, 0, -100)
        _Rip1 ("Ring 1", Vector) = (0, -10, 0, -100)
        _Rip2 ("Ring 2", Vector) = (0, -10, 0, -100)
        _Rip3 ("Ring 3", Vector) = (0, -10, 0, -100)
        _RipC0 ("Ring tint 0", Vector) = (1, 1, 1, 0)
        _RipC1 ("Ring tint 1", Vector) = (1, 1, 1, 0)
        _RipC2 ("Ring tint 2", Vector) = (1, 1, 1, 0)
        _RipC3 ("Ring tint 3", Vector) = (1, 1, 1, 0)
        _UvFlipY ("TEXCOORD_0.y was flipped by the importer (1 = along = 1 - uv.y)", Float) = 1
        _CivCutOn ("Follow the wall cutaway (1) or never cut (0)", Float) = 0
    }

    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        // ───────────── 1. depth prepass (fs_cr_depth) ─────────────
        Pass
        {
            Name "UniversalForwardOnly"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Back
            ZWrite On
            ZTest LEqual
            ColorMask 0
            Blend Off

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex CrVert
            #pragma fragment CrDepthFrag
            #include "Assets/Shaders/Civilight/Crystal/CrystalInput.hlsl"

            float4 CrDepthFrag(CrVaryings v) : SV_Target
            {
                CrCutClip(v);
                return float4(0.0, 0.0, 0.0, 0.0);
            }
            ENDHLSL
        }

        // ───────────── URP depth texture prepass (crystal front faces, same vertex code) ─────────────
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
            #pragma vertex CrVert
            #pragma fragment CrDepthOnlyFrag
            #include "Assets/Shaders/Civilight/Crystal/CrystalInput.hlsl"

            float CrDepthOnlyFrag(CrVaryings v) : SV_Target
            {
                CrCutClip(v);
                return v.positionCS.z;
            }
            ENDHLSL
        }

        // ───────────── 2. transparent shade (fs_cr) ─────────────
        Pass
        {
            Name "SRPDefaultUnlit"
            Tags { "LightMode" = "SRPDefaultUnlit" }
            Cull Back
            ZWrite Off
            ZTest LEqual
            Blend Off

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex CrVert
            #pragma fragment CrShadeFrag
            #pragma multi_compile_local_fragment _ _CRYSTAL_FOREST

            #include "Assets/Shaders/Civilight/Crystal/CrystalInput.hlsl"
            #include "Assets/Shaders/Civilight/Core/Lit.hlsl"
            #include "Assets/Shaders/Civilight/Core/Fog.hlsl"
            #include "Assets/Shaders/Civilight/Core/Shadow.hlsl"
            #include "Assets/Shaders/Civilight/Crystal/CrystalChime.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareOpaqueTexture.hlsl"

            // engine sampleOpaque: viewport uv (Unity normalized screen uv), clamped inside the viewport
            float3 CrSampleOpaque(float2 uv)
            {
                return SampleSceneColor(clamp(uv, 0.001, 0.999)).rgb;
            }

            // facet normal from screen derivatives, Unity world space, turned toward the camera
            float3 CrFacetNormal(float3 wpU, float3 smoothU)
            {
                float3 c = cross(ddx(wpU), ddy(wpU));
                float3 n = dot(c, c) > 1e-24 ? normalize(c) : smoothU;
                float3 vd = _WorldSpaceCameraPos.xyz - wpU;
                if (dot(n, vd) < 0.0) n = -n;
                return n;
            }

        #if !defined(_CRYSTAL_FOREST)
            // crystal-cave.js cvInside :1223-1226 (how far inside the cavern: shuts out the sky). wp engine space.
            float CrInside(float3 wp)
            {
                float open = min(1.15 - wp.x, 1.15 - wp.z);
                return smoothstep(0.02, 0.5, open) * (1.0 - smoothstep(2.0, 2.34, wp.y));
            }

            // crystal-cave.js fs_cr :1368-1455
            float4 CrCave(CrVaryings v, float2 fcPx)
            {
                float3 wpU = v.positionWS;
                float3 wp = CivToEnginePos(wpU);
                float3 NsU = normalize(v.normalWS);
                float3 NU = CrFacetNormal(wpU, NsU);
                float3 N = normalize(CivToEngineDir(NU));
                float3 Ns = normalize(CivToEngineDir(NsU));
                float3 nsRaw = CivToEngineDir(v.normalWS);                 // interpolated vertex normal (striation phase)
                float3 Vd = normalize(CivCameraPosEngine() - wp);
                float nv = max(dot(N, Vd), 1e-3);
                float cls = floor(v.uv.x);
                float rad = frac(v.uv.x);
                float along = _UvFlipY > 0.5 ? 1.0 - v.uv.y : v.uv.y;
                float3 key = _Key0.rgb;
                if (cls > 1.5 && cls < 2.5) key = _Key1.rgb; else if (cls > 2.5) key = _Key2.rgb;
                float3 tint = key * v.col;
                if (cls < 1.5) tint = lerp(tint, float3(0.92, 0.94, 0.95), 0.4);   // selenite is nearly colourless
                float2 uv = GetNormalizedScreenSpaceUV(v.positionCS);
                float aspect = _ScaledScreenParams.x / _ScaledScreenParams.y;
                float inside = CrInside(wp);
                float envK = lerp(1.0, 0.14, inside);
                float selenite = cls < 1.5 ? 1.0 : 0.0;
                float glow = _CrP.x;

                // selenite: fibrous striations parallel to the beam
                float sc = dot(nsRaw, float3(0.57, 0.62, 0.53)) * 60.0 + CrH3(floor(N * 19.0 + 0.5)) * 9.0;
                float stri = (0.5 + 0.5 * sin(sc)) * (0.6 + 0.4 * sin(sc * 2.7 + 1.3));
                float fineLine = pow(abs(sin(sc * 1.9)), 40.0) * selenite;

                // screen-space refraction with RGB dispersion; per-facet jitter (view-space normal from the UNITY normal)
                float fh = CrH3(floor(N * 23.0 + 0.5));
                float3 Nv = mul((float3x3)UNITY_MATRIX_V, NU);
                float k = (0.02 + 0.45 * min(rad, 0.08)) * (0.8 + 0.5 * fh) * _CrP.w;
                float2 off = float2(-Nv.x / aspect, Nv.y) * k;
                off += float2(stri - 0.5, 0.0) * 0.006 * selenite;
                off.y = -off.y;                                              // engine uv is y-down
                float disp = 0.22;
                float3 tr = float3(CrSampleOpaque(uv + off * (1.0 + disp)).r, CrSampleOpaque(uv + off).g, CrSampleOpaque(uv + off * (1.0 - disp)).b);

                // Beer-Lambert absorption from the crystal radius and the view angle
                float thick = (rad * 1.6 + 0.004) / max(nv, 0.35);
                float3 T = pow(max(tint, 0.02), (thick / 0.18).xxx);
                float cloud = CrVnd(float3(along * 7.0 + rad * 40.0, cls * 3.1, dot(nsRaw, float3(1.3, 0.7, 2.1)) * 1.5)).x;
                float milky = selenite * (0.14 + 0.1 * stri + 0.4 * smoothstep(0.45, 0.85, cloud));
                float3 Ri = refract(-Vd, N, 0.66);
                float3 inner = CivEnvColor(reflect(Ri, -Ns), 0.25, 1.0) * _CivAmbient.w * tint * 0.22 * envK;
                float3 sheen = tint * CivIrradiance(N) * (fh * fh) * 0.35 * lerp(1.0, 0.35, inside)
                             + float3(0.6, 0.65, 0.7) * pow(fh, 8.0) * 0.08;

                float3 L = normalize(_CivSunDir.xyz);
                float sh = CivShadow(wpU, NU, fcPx);
                float3 H = normalize(L + Vd);
                float nl = CivSat(dot(N, L));
                float nh = CivSat(dot(N, H));
                float vh = CivSat(dot(Vd, H));
                float f0 = 0.05;
                float Fr = f0 + (1.0 - f0) * CrPow(1.0 - nv, 5.0);
                float Fs = f0 + (1.0 - f0) * CrPow(1.0 - vh, 5.0);
                float3 R = reflect(-Vd, N);
                float3 refl = CivEnvColor(R, 0.03, 1.0) * _CivAmbient.w * 1.2 * envK;
                float a = 0.0049;
                float3 specSun = min(CivD_GGX(nh, a) * CivV_Smith(nv, nl, a) * Fs * _CivSunColor.rgb * nl * sh, 30.0);
                // dispersion sparkles: tight rainbow glints on facets that mirror the sun shaft
                float g1 = pow(CivSat(dot(R, L)), 700.0) * sh;
                float3 spark = CrRainbow(fh + dot(R, float3(1.7, 2.3, 1.1))) * g1 * _CivSunColor.rgb * (22.0 * _CrP.z);

                // light inside the body: the sun shaft and the cave lights, scattered in the crystal colour
                CivSurf ls;
                ls.base = tint * 0.12; ls.rough = 0.1; ls.metal = 0.0; ls.cc = 0.0; ls.ccr = 0.0; ls.spec = 1.0;
                float3 local = min(CivLocalLights(wp, N, Vd, ls), 6.0);
                CivSurf lsc;
                lsc.base = tint; lsc.rough = 1.0; lsc.metal = 0.0; lsc.cc = 0.0; lsc.ccr = 0.0; lsc.spec = 0.0;
                float3 scatL = min(CivLocalLights(wp, Ns, Vd, lsc) * 0.12 + CivLocalLights(wp, -Ns, Vd, lsc) * 0.16, 1.5);
                float3 scatSun = tint * _CivSunColor.rgb * (CivSat(dot(Ns, L)) * 0.15 + pow(CivSat(dot(-Vd, L)), 3.0) * 0.35) * sh * (0.6 + milky * 2.0);
                float3 scat = tint * CivIrradiance(N) * 0.05 * (1.0 - inside * 0.7) + scatL * (0.6 + milky) + scatSun;
                // restrained inner glow along the core
                float core = pow(CivSat(dot(Ns, Vd)), 4.0);
                float gk = 0.5;
                if (cls > 1.5 && cls < 2.5) gk = 0.9; else if (cls > 2.5) gk = 0.35;
                float pulse = 1.0 + _CrP.y * sin(_CivTime * 0.6 + wp.x * 2.1 + wp.z * 1.4 + wp.y * 1.7);
                float3 emis = tint * glow * gk * (0.012 + core * 0.12) * pulse * lerp(0.7, 1.1, along);
                float3 ring = (tint * 2.4 + 0.5) * CivChimeCave(wp);

                float3 through = tr * T * (1.0 - milky);
                // cut edges catch the light: where the facet normal departs most from the smooth radial normal
                float edge = pow(CivSat((1.0 - dot(N, Ns)) * 7.0), 3.0);
                float3 edgeC = lerp(tint, 1.0, 0.6) * edge * (CivIrradiance(N) * 0.4 * envK + scatL * 2.0 + 0.02);
                float3 lines = lerp(tint, 1.0, 0.5) * fineLine * (scatL * 3.0 + scatSun * 2.0 + CivIrradiance(N) * 0.05);
                float3 rim = CrPow(1.0 - nv, 3.0) * 0.25 * (CivIrradiance(N) * envK + 0.03) * lerp(float3(1.0, 1.0, 1.0), tint, 0.5);
                float3 c = (through + scat + inner + sheen) * (1.0 - Fr) + refl * Fr + rim + edgeC + lines + specSun + spark + local + emis + ring;
                return float4(CivFogMix(c, wp), 1.0);
            }
        #else
            // crystal-forest.js fs_cr :762-856
            float4 CrForest(CrVaryings v, float2 fcPx)
            {
                float3 wpU = v.positionWS;
                float3 wp = CivToEnginePos(wpU);
                float3 NsU = normalize(v.normalWS);
                float3 NU = CrFacetNormal(wpU, NsU);
                float3 N = normalize(CivToEngineDir(NU));
                float3 Ns = normalize(CivToEngineDir(NsU));
                float3 Vd = normalize(CivCameraPosEngine() - wp);
                float nv = max(dot(N, Vd), 1e-3);
                float cls = floor(v.uv.x);
                float rad = frac(v.uv.x);
                float along = _UvFlipY > 0.5 ? 1.0 - v.uv.y : v.uv.y;
                float3 tint = v.col;
                float2 uv = GetNormalizedScreenSpaceUV(v.positionCS);
                float aspect = _ScaledScreenParams.x / _ScaledScreenParams.y;

                // screen-space refraction with RGB dispersion; per-facet jitter
                float fh = CrHashSin3(floor(N * 23.0 + 0.5));
                float3 Nv = mul((float3x3)UNITY_MATRIX_V, NU);
                float k = (0.018 + 0.5 * min(rad, 0.06)) * (0.8 + 0.5 * fh);
                float2 off = float2(-Nv.x / aspect, Nv.y) * k;
                off.y = -off.y;                                              // engine uv is y-down
                float disp = 0.16;
                float3 tr = float3(CrSampleOpaque(uv + off * (1.0 + disp)).r, CrSampleOpaque(uv + off).g, CrSampleOpaque(uv + off * (1.0 - disp)).b);

                // Beer-Lambert absorption from the shard radius and the view angle (tint reached after ~0.11 units)
                float thick = (rad * 1.7 + 0.004) / max(nv, 0.35);
                float3 T = pow(max(tint, 0.02), (thick / 0.16).xxx);
                float3 Ri = refract(-Vd, N, 0.66);
                float3 inner = CivEnvColor(reflect(Ri, -Ns), 0.25, 1.0) * _CivAmbient.w * tint * 0.3;
                float3 sheen = tint * CivIrradiance(N) * (fh * fh) * 0.5 + float3(0.6, 0.65, 0.7) * pow(fh, 8.0) * 0.12;

                float3 L = normalize(_CivSunDir.xyz);
                float sh = CivShadow(wpU, NU, fcPx);
                float3 H = normalize(L + Vd);
                float nl = CivSat(dot(N, L));
                float nh = CivSat(dot(N, H));
                float vh = CivSat(dot(Vd, H));
                float f0 = 0.05;
                float Fr = f0 + (1.0 - f0) * CrPow(1.0 - nv, 5.0);
                float Fs = f0 + (1.0 - f0) * CrPow(1.0 - vh, 5.0);
                float3 R = reflect(-Vd, N);
                float3 refl = CivEnvColor(R, 0.03, 1.0) * _CivAmbient.w * 1.4;
                float a = 0.0049;
                float3 specSun = min(CivD_GGX(nh, a) * CivV_Smith(nv, nl, a) * Fs * _CivSunColor.rgb * nl * sh, 30.0);

                // dispersion sparkles: tight rainbow glints on facets that mirror the sun or the soft sky box
                float g1 = pow(CivSat(dot(R, L)), 900.0) * sh;
                float g2 = pow(CivSat(dot(R, normalize(_CivSoftbox.xyz))), 500.0) * _CivSoftbox.w * 0.4;
                float3 spark = CrRainbow(fh + dot(R, float3(1.7, 2.3, 1.1))) * (g1 * _CivSunColor.rgb + g2.xxx) * (26.0 * _CrP.z);

                // inner scatter (body colour) and a faint glowing core along the prism centre line
                float core = pow(CivSat(dot(Ns, Vd)), 4.0);
                float3 scat = tint * (CivIrradiance(N) * 0.1 + _CivSunColor.rgb * CivSat(dot(N, L) * 0.5 + 0.5) * 0.05 * lerp(0.4, 1.0, sh));
                CivSurf ls;
                ls.base = tint * 0.15; ls.rough = 0.12; ls.metal = 0.0; ls.cc = 0.0; ls.ccr = 0.0; ls.spec = 1.0;
                float3 local = CivLocalLights(wp, N, Vd, ls);
                float gk = 0.9;
                if (cls < 0.5) gk = 0.5; else if (cls < 1.5) gk = 0.75; else if (cls > 2.5) gk = 0.6;
                float pulse = 1.0 + _CrP.y * sin(_CivTime * 0.55 + wp.x * 2.1 + wp.z * 1.4 + wp.y * 1.7);
                float3 emis = tint * _CrP.x * gk * (0.025 + core * 0.55) * pulse * lerp(0.7, 1.2, along);
                float3 chime = CivChimeForest(wp);
                float3 ring = (tint * 2.4 + 0.5) * chime;

                float3 through = tr * T;
                // cut edges: where the flat facet normal departs most from the smooth radial normal
                float edge = pow(CivSat((1.0 - dot(N, Ns)) * 8.0), 3.0);
                float3 edgeC = lerp(tint, 1.0, 0.55) * edge * (CivIrradiance(N) * 0.75 + (0.05 + 0.1 * _CrP.x));
                float3 rim = CrPow(1.0 - nv, 3.0) * 0.35 * (CivIrradiance(N) + 0.05) * lerp(float3(1.0, 1.0, 1.0), tint, 0.5);
                float3 c = (through + scat + inner + sheen) * (1.0 - Fr) + refl * Fr + rim + edgeC + specSun + spark + local + emis + ring;
                return float4(CivFogMix(c, wp), 1.0);
            }
        #endif

            float4 CrShadeFrag(CrVaryings v) : SV_Target
            {
                CrCutClip(v);
            #if defined(_CRYSTAL_FOREST)
                return CrForest(v, v.positionCS.xy);
            #else
                return CrCave(v, v.positionCS.xy);
            #endif
            }
            ENDHLSL
        }
    }
}
