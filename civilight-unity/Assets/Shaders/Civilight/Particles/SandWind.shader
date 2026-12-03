Shader "Civilight/Particles/SandWind"
{
    // createSandWind (desert-gold.js:638-760, SANDWIND_WGSL :456-636). Blown sand for gold / black / snowfield drift:
    // saltation streaks, spindrift off the crests, thin dust sheets, all in one wind direction with travelling gust bands.
    // The heightmap HM (RG32F 129x129: world y of the sand, crest mask) and the particle table PT (RGBA32F, 256 wide:
    // spawn x, spawn z, kind, random) were storage buffers read in the vertex stage; here they are float textures
    // read with Load (_SwHM, _SwPT). Drawn by CivSandWind / CivParticleLayer with Graphics.RenderPrimitives(6 x count).
    Properties
    {
        _SwDims ("half width, half depth, corner radius, slab bottom y", Vector) = (1, 1, 0.2, 0)
        _SwWind ("dir x, dir z, strength, speed", Vector) = (1, 0, 1, 1)
        _SwCol ("grain colour (linear), glint share", Vector) = (1, 1, 1, 0)
        _SwGrid ("heightmap origin x, z, cell size, n", Vector) = (0, 0, 1, 129)
        _SwMisc ("lift scale, shade floor, sheet strength, glint strength", Vector) = (1, 0.3, 1, 0)
        _SwHM ("Heightmap (RG32F)", 2D) = "black" {}
        _SwPT ("Particle table (RGBA32F)", 2D) = "black" {}
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+100" }

        Pass
        {
            Name "CivSandWind"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Off
            ZWrite Off
            ZTest Less
            Blend One OneMinusSrcAlpha, Zero One      // premultiplied alpha (not additive)

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vs_wind
            #pragma fragment fs_wind

            #include "../Particles.hlsl"

            float4 _SwDims;
            float4 _SwWind;
            float4 _SwCol;
            float4 _SwGrid;
            float4 _SwMisc;
            TEXTURE2D_FLOAT(_SwHM);
            TEXTURE2D_FLOAT(_SwPT);

            #define PT_W 256

            float swH(uint a)
            {
                uint h = a * 747796405u + 2891336453u;
                h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
                h = (h >> 22u) ^ h;
                return float(h) * (1.0 / 4294967296.0);
            }
            float swH2(uint a, uint b) { return swH(a * 9781u + b * 6271u + 17u); }

            float swRR(float2 p)
            {
                float2 qq = abs(p) - (_SwDims.xy - _SwDims.zz);
                return length(max(qq, float2(0.0, 0.0))) + min(max(qq.x, qq.y), 0.0) - _SwDims.z;
            }

            float2 swHM(int2 ij) { return LOAD_TEXTURE2D(_SwHM, ij).rg; }

            // (world y of the sand, crest mask), bilinear by hand (HM[k] with k = j * n + i is texel (i, j))
            float2 swGround(float2 p)
            {
                int n = (int)_SwGrid.w;
                float2 g = clamp((p - _SwGrid.xy) / _SwGrid.z, float2(0.0, 0.0), float2((float)(n - 1) - 0.001, (float)(n - 1) - 0.001));
                int2 i = (int2)floor(g);
                float2 f = g - floor(g);
                float2 a = lerp(swHM(i), swHM(i + int2(1, 0)), f.x);
                float2 b = lerp(swHM(i + int2(0, 1)), swHM(i + int2(1, 1)), f.x);
                return lerp(a, b, f.y);
            }

            // gust wave: bands of stronger wind sweeping downwind across the block
            float swGust(float2 p, float t)
            {
                float2 wd = _SwWind.xy;
                float2 sd = float2(-wd.y, wd.x);
                float ph = dot(p, wd) * 2.6 - t * 1.5 + 1.2 * sin(dot(p, sd) * 1.9 + t * 0.21) + 0.6 * sin(dot(p, sd) * 4.3 - t * 0.37);
                return smoothstep(0.25, 0.95, 0.5 + 0.5 * sin(ph));
            }

            struct PState { float3 p; float a; };

            // position of particle id at time t (kind: 0 saltation, 1 spindrift, 2 dust sheet)
            PState swState(uint id, float4 pt, float t)
            {
                int kind = (int)(pt.z + 0.5);
                float2 wd = _SwWind.xy;
                float2 sd = float2(-wd.y, wd.x);
                float h = pt.w;
                float life = 1.7 + 0.9 * h;
                float speed = 0.20 + 0.10 * h;
                if (kind == 1) { life = 1.25 + 0.7 * h; speed = 0.26 + 0.10 * h; }
                if (kind == 2) { life = 3.2 + 1.2 * h; speed = 0.16 + 0.05 * h; }
                speed *= _SwWind.w;
                float cyc = t / life + h * 7.31;
                uint c = (uint)floor(cyc);
                float a = frac(cyc);
                float r1 = swH2(id, c * 3u + 1u);
                float r2 = swH2(id, c * 3u + 2u);
                float r3 = swH2(id, c * 3u + 3u);
                PState s;
                s.a = a;
                if (kind == 1)
                {
                    // spindrift: shed from a crest point (jittered along the crest), lifts a little, trails over the lee
                    float2 sp = pt.xy + sd * (r1 - 0.5) * 0.09 + wd * (r2 - 0.5) * 0.015;
                    float g0 = swGround(sp).x;
                    float2 xz = sp + wd * speed * life * a + sd * (r3 - 0.5) * 0.06 * a;
                    float lift = (0.018 + 0.04 * r2) * _SwMisc.x * (0.6 + 0.8 * swGust(sp, t));
                    float yr = g0 + 0.004 + lift * a * (1.7 - a);
                    s.p = float3(xz.x, max(yr, swGround(xz).x + 0.003), xz.y);
                    return s;
                }
                // saltation / sheet: a fresh random start on the sand each cycle
                float2 sp2 = float2((r1 * 2.0 - 1.0) * _SwDims.x, (r2 * 2.0 - 1.0) * _SwDims.y);
                float2 xz2 = sp2 + wd * speed * life * a + sd * 0.01 * sin(a * 6.0 + h * 20.0);
                float gr = swGround(xz2).x;
                if (kind == 2)
                {
                    s.p = float3(xz2.x, gr + 0.004 + 0.01 * r3, xz2.y);
                    return s;
                }
                // a few skewed hops per life (steep launch, long low descent)
                float hp = frac(a * (2.0 + floor(r3 * 3.0)) + h);
                float hop = (0.003 + 0.010 * r3) * _SwMisc.x * pow(hp, 0.45) * (1.0 - hp) * 2.6;
                s.p = float3(xz2.x, gr + 0.0015 + hop, xz2.y);
                return s;
            }

            struct WOut
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;                 // Unity world
                float2 uv : TEXCOORD1;
                nointerpolation float2 aw : TEXCOORD2;         // alpha, glint
                nointerpolation float kind : TEXCOORD3;
            };

            WOut vs_wind(uint vi : SV_VertexID, uint ii : SV_InstanceID)
            {
                WOut o;
                float4 pt = LOAD_TEXTURE2D(_SwPT, int2((int)(ii % PT_W), (int)(ii / PT_W)));
                int kind = (int)(pt.z + 0.5);
                float t = _CivTime;
                PState s0 = swState(ii, pt, t);
                PState s1 = swState(ii, pt, t + 0.03);
                float3 T = s1.p - s0.p;
                if (dot(T, T) < 1e-10 || s1.a < s0.a) T = float3(_SwWind.x, 0.0, _SwWind.y);
                T = normalize(T);
                float3 P = s0.p;
                float3 toEye = CivCameraPosEngine() - P;
                float dist = max(length(toEye), 1e-5);
                float3 B = cross(T, toEye / dist);
                B = B / max(length(B), 1e-5);
                // sizes (world): long thin streaks; floor them at ~1.3 device px wide and keep coverage constant
                float pix = dist * 2.0 / (abs(UNITY_MATRIX_P._m11) * _ScaledScreenParams.y);
                float g = swGust(P.xz, t);
                float len = 0.024 + 0.03 * pt.w;
                float wid = 0.002;
                float al = 0.62 * (0.25 + 0.75 * g);
                if (kind == 1) { len = 0.026 + 0.03 * pt.w; wid = 0.003; al = 0.5 * (0.2 + 0.8 * g); }
                if (kind == 2) { len = 0.18 + 0.12 * pt.w; wid = 0.035; al = 0.09 * _SwMisc.z * (0.3 + 0.7 * g); }
                len *= 0.75 + 0.5 * g;
                float w2 = max(wid, pix * 1.3);
                al *= wid / w2;
                len = max(len, pix * 4.0);
                // life fade, footprint rim fade
                al *= smoothstep(0.0, 0.12, s0.a) * (1.0 - smoothstep(0.72, 1.0, s0.a));
                // fade on both ends of the streak, so tails never overhang the block edge
                al *= 1.0 - smoothstep(-0.07, -0.005, max(swRR(P.xz), swRR(P.xz - T.xz * len)));
                al *= _SwWind.z;
                float2 cv = kCivQuad[vi];
                float3 wp = P + T * (len * 0.5 * (cv.x - 1.0)) + B * (w2 * 0.5 * cv.y);
                float3 wpW = CivParticleToWorld(wp);
                o.positionWS = wpW;
                o.uv = cv;
                float gl = (swH(ii * 13u + 5u) < _SwCol.w && kind == 0) ? 1.0 : 0.0;
                o.aw = float2(al, gl);
                o.kind = (float)kind;
                o.positionCS = TransformWorldToHClip(wpW);
                return o;
            }

            float4 fs_wind(WOut v) : SV_Target
            {
                // streak profile: bright head, tapering motion tail
                float u = v.uv.x;
                float along = smoothstep(-1.0, 0.55, u) * (1.0 - smoothstep(0.78, 1.0, u)) * lerp(0.35, 1.0, u * 0.5 + 0.5);
                float across = pow(CivSat(1.0 - v.uv.y * v.uv.y), 1.5);
                float a = v.aw.x * along * across;
                // soft where it meets sand or rock
                float2 suv = GetNormalizedScreenSpaceUV(v.positionCS);
                float sceneD = LinearEyeDepth(SampleSceneDepth(suv), _ZBufferParams);
                float selfD = LinearEyeDepth(v.positionCS.z, _ZBufferParams);
                a *= CivSat((sceneD - selfD) / 0.008);
                a = clamp(a, 0.0, 0.85);
                if (a < 0.002) discard;
                // sun-lit grains, same hue as the sand: lit side warm, in the dune shadow much darker
                float3 wpE = CivToEnginePos(v.positionWS);
                float3 up = float3(0.0, 1.0, 0.0);
                float3 L = normalize(_CivSunDir.xyz);
                float3 Vd = normalize(CivCameraPosEngine() - wpE);
                float sh = CivShadow(v.positionWS, up, v.positionCS.xy);
                float fwd = pow(CivSat(dot(-Vd, L)), 6.0);
                float3 col = _SwCol.rgb * (_CivSunColor.rgb * (0.30 + 0.22 * fwd) * lerp(_SwMisc.y, 1.0, sh) + CivIrradiance(up) * 0.3);
                // occasional mineral glint on a tumbling grain (a specular flash, still under the bloom threshold)
                float tw = pow(CivSat(sin(_CivTime * 9.0 + wpE.x * 140.0 + wpE.z * 97.0)), 24.0);
                col += _CivSunColor.rgb * 0.12 * _SwMisc.w * v.aw.y * tw * sh;
                col = min(CivFogMix(col, wpE), float3(0.95, 0.95, 0.95));
                return float4(col * a, a);
            }
            ENDHLSL
        }
    }
    // No Fallback: a URP stock fallback would pull its variants into the build.
}
