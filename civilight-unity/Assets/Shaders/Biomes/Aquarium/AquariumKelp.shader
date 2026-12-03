Shader "Civilight/AquariumKelp"
{
    // Kelp and seagrass of the aquarium (scenes/aquarium.js LIFE_WGSL vs_kelp / fs_kelp :636-674): ribbons whose sway runs
    // in the vertex shader. Mesh attributes (the glb custom:kelp node): positions are engine space, TEXCOORD0.x =
    // floor(length * 1000) + phase (0..1), TEXCOORD0.y = 0 at the root .. 1 at the tip (glTFast flips v, _KFlipV = 1
    // reads it back as 1 - v), COLOR_0 = leaf colour. The sway is computed in ENGINE space (the WGSL body) and mapped
    // back to Unity world with _KEngineToWorld (set per frame by AquariumKelp.cs).
    // Passes: CivForward (UniversalForwardOnly, Cull Off, opaque queue, so the water reads it from the opaque / depth
    // copies) and DepthOnly with the same sway. No CivShadow pass: the web scene has no onShadow (kelp casts nothing).
    // No UsePass, no Fallback.
    Properties
    {
        _KPrm ("Prm (-, -, kelp sway = 0.24 * sway, kelp tempo)", Vector) = (0, 0, 0.24, 1)
        _KFlipV ("TEXCOORD0.y stored as 1 - v (glTFast flips v)", Float) = 1
    }

    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Assets/Shaders/Civilight/Core/Frame.hlsl"

        CBUFFER_START(UnityPerMaterial)
            float4 _KPrm;               // x, y unused, z kelp sway (0.24 * sway), w kelp tempo
            float  _KFlipV;             // 1 when the importer flipped TEXCOORD0.y
            float4x4 _KEngineToWorld;   // biome root engine space -> Unity world (includes the X mirror)
        CBUFFER_END

        struct KelpAttributes
        {
            float3 positionOS : POSITION;
            float3 normalOS   : NORMAL;
            float2 uv         : TEXCOORD0;
            float4 color      : COLOR;
        };

        // vs_kelp: returns the swayed position in Unity world; h = 0 root .. 1 tip.
        float3 KelpSway(KelpAttributes i, out float h)
        {
            float3 p = CivToEnginePos(TransformObjectToWorld(i.positionOS));
            float len = floor(i.uv.x) / 1000.0;
            float ph = frac(i.uv.x) * 6.2831853;
            h = max(lerp(i.uv.y, 1.0 - i.uv.y, _KFlipV), 0.0);
            float t = _CivTime * _KPrm.w;
            float bend = pow(h, 1.6) * min(len, 0.7) * _KPrm.z;   // long kelp sways like short kelp: tips stay inside
            float s1 = sin(t * 1.1 + ph + p.x * 2.0 - h * 2.2) + 0.35 * sin(t * 2.3 + ph * 1.7 - h * 4.0);
            float s2 = cos(t * 0.8 + ph * 1.3 + p.z * 1.7 - h * 1.8);
            float3 w = p + float3(s1 * 0.8, 0.0, s2 * 0.5) * bend;
            w.y -= (s1 * s1 * 0.64 + s2 * s2 * 0.25) * bend * bend / max(len, 0.02) * 0.5;
            return mul(_KEngineToWorld, float4(w, 1.0)).xyz;
        }
        ENDHLSL

        Pass
        {
            Name "CivForward"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Off
            ZWrite On
            ZTest LEqual
            Blend Off

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex KelpVert
            #pragma fragment KelpFrag

            #include "Assets/Shaders/Civilight/Core/Lit.hlsl"
            #include "Assets/Shaders/Civilight/Core/Fog.hlsl"
            #include "Assets/Shaders/Civilight/Core/Shadow.hlsl"

            struct KelpVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;   // Unity world (swayed)
                float3 normalWS   : TEXCOORD1;   // Unity world, undeformed (the WGSL passes n unchanged)
                float3 col        : TEXCOORD2;
                float  h          : TEXCOORD3;
            };

            KelpVaryings KelpVert(KelpAttributes i)
            {
                KelpVaryings o;
                float h;
                float3 ws = KelpSway(i, h);
                o.positionWS = ws;
                o.positionCS = TransformWorldToHClip(ws);
                o.normalWS = TransformObjectToWorldNormal(i.normalOS);
                o.col = i.color.rgb;
                o.h = h;
                return o;
            }

            float4 KelpFrag(KelpVaryings v, FRONT_FACE_TYPE ff : FRONT_FACE_SEMANTIC) : SV_Target
            {
                float2 fc = v.positionCS.xy;
                float3 wp = CivToEnginePos(v.positionWS);
                float3 Nu = normalize(v.normalWS);
                if (!IS_FRONT_VFACE(ff, true, false)) Nu = -Nu;
                float3 N = normalize(CivToEngineDir(Nu));
                float3 Vd = normalize(CivCameraPosEngine() - wp);
                float3 L = normalize(_CivSunDir.xyz);
                CivSurf s;
                s.base = v.col * (0.75 + 0.25 * v.h);
                s.rough = 0.55;
                s.metal = 0.0;
                s.cc = 0.25;
                s.ccr = 0.3;
                s.spec = 0.8;
                float sh = CivShadow(v.positionWS, Nu, fc);
                float3 c = CivShadeLit(wp, N, Vd, s, sh);
                // thin leaf: light coming through from behind
                c += s.base * _CivSunColor.rgb * CivSat(dot(-N, L)) * 0.22 * sh;
                return float4(CivFogMix(c, wp), 1.0);
            }
            ENDHLSL
        }

        Pass
        {
            // URP depth prepass / depth copy: the water reads the kelp from the depth texture (same sway as the colour pass).
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            Cull Off
            ZWrite On
            ZTest LEqual
            ColorMask R

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex DepthVert
            #pragma fragment DepthFrag

            float4 DepthVert(KelpAttributes i) : SV_POSITION
            {
                float h;
                return TransformWorldToHClip(KelpSway(i, h));
            }

            float DepthFrag(float4 positionCS : SV_POSITION) : SV_Target
            {
                return positionCS.z;
            }
            ENDHLSL
        }
    }
}
