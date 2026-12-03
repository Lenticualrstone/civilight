Shader "Civilight/Cave/Drop"
{
    // crystal-cave.js LIFE_WGSL vs_dr / fs_dr (:1660-1706): the drops that swell at the stalactite tips (CvU drip / dripT,
    // count sh2.w), let go, fall with GRAV 2.8 and stretch, then ring the pool (the ring is in Civilight/Cave/Pool).
    // A water bead: a magnified view of what is behind (opaque copy) + a hot specular dot + a bright rim.
    // Drawn by a CivParticleLayer: Graphics.RenderPrimitives(Triangles, 6, drip count); instance = drip index.
    // Pass state = the web pipeline 'cave-drop': premultiplied (one, one-minus-src-alpha), alpha (zero, one); Cull Off,
    // ZWrite Off, ZTest Less. Queue 3130 (CivParticleLayer order 30).
    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+130" "IgnoreProjector" = "True" }

        Pass
        {
            Name "CaveDrop"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Off
            ZWrite Off
            ZTest Less
            Blend One OneMinusSrcAlpha, Zero One

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex DropVert
            #pragma fragment DropFrag

            #include "CaveCommon.hlsl"
            #include "Assets/Shaders/Civilight/Particles.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareOpaqueTexture.hlsl"

            struct DropVaryings
            {
                float4 positionCS : SV_POSITION;
                float2 q          : TEXCOORD0;
                nointerpolation float vis : TEXCOORD1;
            };

            DropVaryings DropVert(uint vi : SV_VertexID, uint ii : SV_InstanceID)
            {
                float2 q = kCivQuad[vi];
                int i = min((int)ii, 7);
                float4 d = _CvDrip[i];
                float4 T = _CvDripT[i];
                float2 st = CvDrip(i, _CivTime);
                float3 P = d.xyz;
                float rad = 0.0045;
                float stretch = 1.0;
                if (st.y <= 0.0)
                {
                    // swelling at the tip before it lets go
                    float grow = st.x / max(T.x - T.z, 1e-3);
                    rad = lerp(0.002, 0.0052, grow);
                    stretch = 1.0 + 0.5 * grow;
                    P.y -= rad * stretch;
                }
                else
                {
                    float tf = st.y * T.z;
                    P.y = d.y - 0.5 * CV_GRAV * tf * tf - 0.005;
                    stretch = 1.0 + min(CV_GRAV * tf * 1.6, 3.0);
                }
                float3 toCam = normalize(CivCameraPosEngine() - P);
                float3 right = normalize(cross(float3(0.0, 1.0, 0.0), toCam));
                float3 wp = P + right * q.x * rad + float3(0.0, 1.0, 0.0) * q.y * rad * stretch;
                DropVaryings o;
                o.positionCS = TransformWorldToHClip(CivParticleToWorld(wp));
                o.q = q;
                o.vis = (int)ii >= (int)_CvSh2.w ? 0.0 : 1.0;
                return o;
            }

            float4 DropFrag(DropVaryings v) : SV_Target
            {
                float r2 = dot(v.q, v.q);
                if (r2 > 1.0 || v.vis < 0.5) discard;
                float2 uv = GetNormalizedScreenSpaceUV(v.positionCS);
                // a water bead: inverted, magnified view of what is behind + a hot specular dot + bright rim.
                // WGSL uv - q * 0.012 in the y-down engine uv; q.y is world up, so the y offset flips for the y-up uv.
                float3 lens = SampleSceneColor(clamp(uv - float2(v.q.x, -v.q.y) * 0.012, 0.001, 0.999)).rgb * 0.9;
                float2 sd = v.q - float2(-0.35, 0.45);
                float spec = exp(-dot(sd, sd) * 14.0) * 3.0;
                float rim = smoothstep(0.5, 1.0, r2) * 0.5;
                float3 c = lens * 0.8 + (spec + rim * 0.4).xxx * float3(0.9, 0.95, 1.0);
                return float4(c * 0.85, 0.85);
            }
            ENDHLSL
        }
    }
}
