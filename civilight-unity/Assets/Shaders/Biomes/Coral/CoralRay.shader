Shader "Civilight/CoralRay"
{
    // The spotted eagle ray (scenes/coral-reef.js LIFE_WGSL vs_ray / fs_ray :1525-1582), the web's onOpaque draw of the ray
    // mesh (glb custom:ray). The mesh is in ray-local engine coordinates (nose +x, half span 0.5 along z; COLOR_0.x = 1 on
    // the tail); the wing flap, the tail whip and the placement (position, heading, scale, flap phase) are all done here.
    // Local coordinates are rebuilt as CivToEnginePos(TransformObjectToWorld(position)), so it does not matter how glTFast
    // mirrored the mesh. The placement is written by CoralBiome every frame (_Ray0 / _Ray1) and the result is taken to
    // Unity world with _RayE2W. Passes: CivForward (queue 2000) + DepthOnly with the same deform. No CivShadow pass.
    Properties
    {
        _Ray0 ("Ray (position xyz, scale)", Vector) = (0, 1.56, 0, 0.5)
        _Ray1 ("Ray (heading xyz, flap phase)", Vector) = (1, 0, 0, 0)
    }

    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Assets/Shaders/Civilight/Core/Frame.hlsl"

        CBUFFER_START(UnityPerMaterial)
            float4 _Ray0;           // ray position, scale
            float4 _Ray1;           // ray heading, flap phase
            float4x4 _RayE2W;       // engine space (biome root) -> Unity world
        CBUFFER_END

        struct RayAttributes
        {
            float3 positionOS : POSITION;
            float3 normalOS   : NORMAL;
            float4 color      : COLOR;      // x = 1 on the tail
        };

        struct RayDeformed
        {
            float3 wpE;     // engine-space world position
            float3 wnE;     // engine-space world normal
            float3 lp;      // mesh-local position (undeformed)
            float3 ln;      // mesh-local normal (undeformed)
            float  tail;
        };

        // vs_ray
        RayDeformed RayDeform(RayAttributes i)
        {
            float3 p = CivToEnginePos(TransformObjectToWorld(i.positionOS));
            float3 n = normalize(CivToEngineDir(TransformObjectToWorldNormal(i.normalOS)));
            float tailF = i.color.x;
            float az = abs(p.z) / 0.5;
            float ph = _Ray1.w;
            float3 lp = p;
            float flap = sin(ph - az * 1.6);
            lp.y += 0.13 * pow(az, 1.5) * flap;
            lp.x -= 0.03 * pow(az, 2.0) * (1.0 - cos(ph - az * 1.6));
            float3 ln = normalize(float3(n.x, n.y, n.z - sign(p.z) * 0.33 * 1.5 * pow(az, 0.5) * flap * sign(n.y)));
            if (tailF > 0.5)
            {
                float k = -(p.x + 0.22);
                lp.z += sin(ph * 0.5 - k * 6.0) * 0.04 * k;
                lp.y += sin(ph * 0.5 - k * 5.0 + 1.0) * 0.02 * k;
            }
            float3 f = normalize(_Ray1.xyz);
            float3 sd = normalize(cross(f, float3(0.0, 1.0, 0.0)));
            float3 upv = cross(sd, f);
            RayDeformed o;
            o.wpE = _Ray0.xyz + (f * lp.x + upv * lp.y - sd * lp.z) * _Ray0.w;
            o.wnE = f * ln.x + upv * ln.y - sd * ln.z;
            o.lp = p;
            o.ln = n;
            o.tail = tailF;
            return o;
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
            #pragma target 3.5
            #pragma vertex RayVert
            #pragma fragment RayFrag

            #include "Assets/Shaders/Civilight/Core/Lit.hlsl"
            #include "Assets/Shaders/Civilight/Core/Fog.hlsl"
            #include "Assets/Shaders/Civilight/Core/Shadow.hlsl"

            struct RayVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;   // Unity world
                float3 wnE        : TEXCOORD1;   // engine-space normal
                float3 lp         : TEXCOORD2;
                float3 ln         : TEXCOORD3;
                float  tail       : TEXCOORD4;
            };

            float RayH3(float3 p) { return frac(sin(dot(p, float3(127.1, 311.7, 74.7))) * 43758.5453); }

            RayVaryings RayVert(RayAttributes i)
            {
                RayDeformed d = RayDeform(i);
                RayVaryings o;
                float3 wU = mul(_RayE2W, float4(d.wpE, 1.0)).xyz;
                o.positionWS = wU;
                o.positionCS = TransformWorldToHClip(wU);
                o.wnE = d.wnE;
                o.lp = d.lp;
                o.ln = d.ln;
                o.tail = d.tail;
                return o;
            }

            float4 RayFrag(RayVaryings v, FRONT_FACE_TYPE ff : FRONT_FACE_SEMANTIC) : SV_Target
            {
                float3 wp = CivToEnginePos(v.positionWS);
                float3 N = normalize(v.wnE);
                if (!IS_FRONT_VFACE(ff, true, false)) N = -N;
                float3 Vd = normalize(CivCameraPosEngine() - wp);
                bool topSide = v.ln.y > 0.0;
                float3 base = float3(0.92, 0.93, 0.95);
                if (topSide || v.tail > 0.5)
                {
                    base = float3(0.035, 0.045, 0.06);
                    // white spots (spotted eagle ray)
                    float2 q = v.lp.xz * 34.0;
                    float2 cell = floor(q);
                    float2 f = frac(q) - float2(0.5, 0.5) - (float2(RayH3(float3(cell, 1.0)), RayH3(float3(cell, 2.0))) - float2(0.5, 0.5)) * 0.5;
                    float spot = 1.0 - smoothstep(0.12, 0.2, length(f));
                    if (v.tail < 0.5) { base = lerp(base, float3(0.85, 0.88, 0.9), spot * step(0.25, RayH3(float3(cell, 3.0)))); }
                }
                CivSurf s;
                s.base = base;
                s.rough = 0.4;
                s.metal = 0.0;
                s.cc = 0.4;
                s.ccr = 0.2;
                s.spec = 0.8;
                float3 Nu = normalize(mul((float3x3)_RayE2W, N));
                float sh = CivShadow(v.positionWS, Nu, v.positionCS.xy);
                float3 c = CivShadeLit(wp, N, Vd, s, sh);
                return float4(CivFogMix(c, wp), 1.0);
            }
            ENDHLSL
        }

        Pass
        {
            // URP depth prepass / depth copy: the water reads the ray from the depth texture.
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

            float4 DepthVert(RayAttributes i) : SV_POSITION
            {
                RayDeformed d = RayDeform(i);
                float3 wU = mul(_RayE2W, float4(d.wpE, 1.0)).xyz;
                return TransformWorldToHClip(wU);
            }

            float DepthFrag(float4 positionCS : SV_POSITION) : SV_Target
            {
                return positionCS.z;
            }
            ENDHLSL
        }
    }
}
