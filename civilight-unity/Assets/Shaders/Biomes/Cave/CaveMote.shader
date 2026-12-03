Shader "Civilight/Cave/Mote"
{
    // crystal-cave.js LIFE_WGSL vs_mo / fs_mo (:1708-1768): 380 motes generated from the instance index. The first 150 are
    // dust tumbling inside the light shaft (sparkling with forward scattering toward the sun), the rest vapour drifting up
    // through the cavern air, faintly lit by the cave lights; they flash with the chime ring. Strength CvU sh2.z (motes).
    // Drawn by a CivParticleLayer: Graphics.RenderPrimitives(Triangles, 6, 380).
    // Pass state = the web pipeline 'cave-mote': additive (one, one), alpha (zero, one); Cull Off, ZWrite Off, ZTest Less.
    // Queue 3140 (CivParticleLayer order 40).
    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+140" "IgnoreProjector" = "True" }

        Pass
        {
            Name "CaveMote"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Off
            ZWrite Off
            ZTest Less
            Blend One One, Zero One

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex MoteVert
            #pragma fragment MoteFrag

            #include "CaveCommon.hlsl"
            #include "Assets/Shaders/Civilight/Particles.hlsl"
            #include "Assets/Shaders/Civilight/Core/Lights.hlsl"

            #define CV_BEAM_MOTES 150

            struct MoteVaryings
            {
                float4 positionCS : SV_POSITION;
                float2 q          : TEXCOORD0;
                float3 col        : TEXCOORD1;
            };

            MoteVaryings MoteVert(uint vi : SV_VertexID, uint ii : SV_InstanceID)
            {
                float2 q = kCivQuad[vi];
                float fi = (float)ii;
                float2 h1 = CvH2(float2(fi, 1.7));
                float2 h2 = CvH2(float2(fi * 1.3, 9.1));
                float2 h3 = CvH2(float2(fi * 0.7, 4.3));
                float t = _CivTime;
                float3 A = _CvSh0.xyz;
                float3 Dd = normalize(_CvSh1.xyz);
                float3 P;
                if (ii < (uint)CV_BEAM_MOTES)
                {
                    // dust inside the light shaft: slow tumbling drift
                    float along = frac(h1.x + t * (0.006 + 0.01 * h3.x) * (h3.y > 0.5 ? 1.0 : -1.0)) * (_CvSh2.y - A.y) / Dd.y;
                    float ang = h1.y * 6.2831853 + t * (0.05 + 0.1 * h2.x);
                    float rr = sqrt(h2.y) * _CvSh0.w * 1.3;
                    float3 e1 = normalize(cross(Dd, float3(0.0, 0.0, 1.0)));
                    float3 e2 = cross(Dd, e1);
                    P = A + Dd * along + (e1 * cos(ang) + e2 * sin(ang)) * rr;
                }
                else
                {
                    // vapour motes through the cavern air
                    float cyc = frac(t * (0.004 + 0.006 * h2.x) + h2.y);
                    P = float3(-0.75 + 1.8 * h1.x, _CvSh2.x + 0.06 + cyc * 1.35, -0.75 + 1.8 * h1.y);
                    P += float3(sin(t * 0.21 + fi), 0.0, cos(t * 0.17 + fi * 1.3)) * 0.03;
                }
                float size = 0.0035 + 0.005 * h3.x;
                // camera right / up (WGSL F.view rows 0 / 1), taken to engine space
                float3 right = CivToEngineDir(UNITY_MATRIX_V[0].xyz);
                float3 upv = CivToEngineDir(UNITY_MATRIX_V[1].xyz);
                MoteVaryings o;
                o.positionCS = TransformWorldToHClip(CivParticleToWorld(P + (right * q.x + upv * q.y) * size));
                o.q = q;
                // lit by the shaft (forward scattering sparkle) and faintly by the cave lights
                float3 v = P - A;
                float al = dot(v, Dd);
                float dperp = length(v - Dd * al);
                float inBeam = exp(-2.0 * dperp * dperp / (_CvSh0.w * _CvSh0.w)) * smoothstep(-0.02, 0.1, al);
                float3 toCam = normalize(CivCameraPosEngine() - P);
                float fwdS = 0.4 + 2.5 * pow(CivSat(dot(-toCam, -Dd)), 4.0);
                float3 c = _CivSunColor.rgb * inBeam * fwdS * 0.9;
                int nlit = (int)_CivLightInfo.x;
                for (int i = 0; i < 8; i++)
                {
                    if (i >= nlit) break;
                    float dl = distance(_CivLightPR[i].xyz, P);
                    c += _CivLightCol[i].rgb * CivLlWindow(dl, _CivLightPR[i].w) / (0.06 + dl * dl) * 0.05;
                }
                float tw = 0.55 + 0.45 * sin(t * (1.1 + 2.0 * h1.y) + fi * 2.3);
                o.col = (c * tw + CvChime(P) * 0.8) * _CvSh2.z;
                return o;
            }

            float4 MoteFrag(MoteVaryings v) : SV_Target
            {
                float r2 = dot(v.q, v.q);
                if (r2 > 1.0) discard;
                float k = exp(-r2 * 4.0) * 0.9 + exp(-r2 * 25.0) * 1.6;
                return float4(v.col * k, 0.0);
            }
            ENDHLSL
        }
    }
}
