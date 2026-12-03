Shader "Civilight/Particles/BasaltSpray"
{
    // basalt-cliffs.js SPRAY_WGSL (vs_spray / fs_spray), ported line by line in engine space. Stateless GPU spray: 10 burst
    // slots x 200 particles = 2000 instances of 6 vertices (Graphics.RenderPrimitives via CivParticleLayer, queue 3101 =
    // right after the basalt water). Everything a burst needs is in four uniforms (set by BasaltSurf every frame):
    //   _SpCol   rgb spray colour (linear), particles per burst
    //   _SpMisc  gravity (2.4), life (1.3 s), size (0.008 * spray), 0
    //   _SpB0[i] burst origin xyz, start time (engine time; -100 = slot unused)
    //   _SpB1[i] outward dir x, z, strength, 0
    // Differences from the shared Particles.hlsl tails (kept inline on purpose): size floor pix*1.5 and alpha min(1, size/s2)
    // (no x1.4), fade distance 0.01 / 0.06 (mist), final colour min(fog(col), 1.2).
    Properties { }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+101" }

        Pass
        {
            Name "CivBasaltSpray"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Off
            ZWrite Off
            ZTest Less
            Blend One OneMinusSrcAlpha, Zero One      // premultiplied (web `premul`)

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vs_spray
            #pragma fragment fs_spray

            #include "../../Civilight/Particles.hlsl"

            #define BS_NB 10

            float4 _SpCol;
            float4 _SpMisc;
            float4 _SpB0[BS_NB];
            float4 _SpB1[BS_NB];

            float spH(uint a)
            {
                uint h = a * 747796405u + 2891336453u;
                h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
                h = (h >> 22u) ^ h;
                return (float)h * (1.0 / 4294967296.0);
            }

            float spH2(uint a, uint b) { return spH(a * 9781u + b * 6271u + 17u); }

            CivPartV vs_spray(uint vi : SV_VertexID, uint ii : SV_InstanceID)
            {
                uint bi = ii % (uint)BS_NB;
                uint pi = ii / (uint)BS_NB;
                float4 B0 = _SpB0[bi];
                float4 B1 = _SpB1[bi];
                float t = _CivTime - B0.w;
                uint seed = (uint)max(B0.w * 61.0, 0.0) * 131u + pi;
                float r1 = spH2(seed, 1u);
                float r2 = spH2(seed, 2u);
                float r3 = spH2(seed, 3u);
                float r4 = spH2(seed, 4u);
                float r5 = spH2(seed, 5u);
                float mist = (r5 < 0.22) ? 1.0 : 0.0;
                float life = _SpMisc.y * (0.55 + 0.6 * r4) * ((mist > 0.5) ? 1.7 : 1.0);
                float al = 0.0;
                float3 P = B0.xyz;
                if (t > 0.0 && t < life && B1.z > 0.0)
                {
                    float k = t / life;
                    float2 outv = float2(B1.x, B1.y);
                    float2 side = float2(-outv.y, outv.x);
                    float st = B1.z;
                    float up = (0.55 + 0.9 * r1) * st * ((mist > 0.5) ? 0.45 : 1.0);
                    float2 h = (outv * (0.08 + 0.35 * r2) + side * (r3 - 0.5) * 0.6) * st;
                    float g = _SpMisc.x * ((mist > 0.5) ? 0.25 : 1.0);
                    P = B0.xyz + float3(h.x * t, up * t - 0.5 * g * t * t, h.y * t) + float3(side.x, 0.0, side.y) * (r4 - 0.5) * 0.12;
                    al = (1.0 - smoothstep(0.55, 1.0, k)) * smoothstep(0.0, 0.06, k) * ((mist > 0.5) ? 0.16 : 0.75);
                    al *= step(B0.y - 0.02, P.y);
                }
                float3 toCam = CivCameraPosEngine() - P;
                float dist = max(length(toCam), 1e-3);
                float3 Vd = toCam / dist;
                float3 R = cross(float3(0.0, 1.0, 0.0), Vd);
                if (length(R) < 1e-4) R = float3(1.0, 0.0, 0.0);
                R = normalize(R);
                float3 Up = cross(Vd, R);
                float pix = dist * 2.0 / (abs(UNITY_MATRIX_P._m11) * _ScaledScreenParams.y);
                float kk = saturate(t / life);
                float size = _SpMisc.z * (0.5 + 0.8 * r2) * (0.6 + 0.9 * kk);
                if (mist > 0.5) size = size * 5.0 * (0.6 + kk);
                float s2 = max(size, pix * 1.5);
                al *= min(1.0, size / s2);
                float2 cv = kCivQuad[vi];
                float3 wp = P + (R * cv.x + Up * cv.y) * s2;
                float3 wpW = CivParticleToWorld(wp);
                CivPartV o;
                o.positionWS = wpW;
                o.uvAK = float4(cv, al, 0.0);
                o.col = float3(0.0, 0.0, 0.0);
                o.kind = mist;
                o.positionCS = TransformWorldToHClip(wpW);
                // inactive particles (al = 0) only ever discard in the fragment: clip them here instead (no visual change)
                if (al <= 0.0) o.positionCS = float4(2.0, 2.0, 2.0, 1.0);
                return o;
            }

            float4 fs_spray(CivPartV v) : SV_Target
            {
                float2 uv = v.uvAK.xy;
                float r2 = dot(uv, uv);
                if (r2 > 1.0) discard;
                bool mist = v.kind > 0.5;
                float a = v.uvAK.z * (mist ? exp(-r2 * 3.0) * (1.0 - r2) : pow(1.0 - r2, 1.5));
                a *= CivPartDepthFade(v.positionCS, mist ? 0.06 : 0.01);
                if (a < 0.003) discard;
                float3 wpE = CivToEnginePos(v.positionWS);
                float3 Vd = normalize(CivCameraPosEngine() - wpE);
                float3 L = normalize(_CivSunDir.xyz);
                float fwd = pow(saturate(dot(-Vd, L)), 6.0);
                float3 col = _SpCol.rgb * (CivIrradiance(float3(0.0, 1.0, 0.0)) * 0.85 + _CivSunColor.rgb * (0.28 + 0.4 * fwd));
                float3 c = min(CivFogMix(col, wpE), float3(1.2, 1.2, 1.2));
                return float4(c * a, a);
            }
            ENDHLSL
        }
    }
}
