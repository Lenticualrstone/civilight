Shader "Civilight/Particles/Blizzard"
{
    // snowfield.js BLIZZARD_WGSL (:166 lines) + createBlizzard: the airborne blizzard of the snowfield.
    //   flakes (instances 0 .. nF-1): wind-driven snow wrapping through a box, motion-streaked along the velocity;
    //   haze   (instances nF ..):     big faint puffs low over the snow (whiteout).
    // Stateless: position from engine time (_CivTime) and the instance hash, read in engine space (spec 1.1) and taken to
    // Unity world with _CivParticleE2W like every Civilight particle shader. Premultiplied alpha, ZWrite Off, ZTest Less.
    // The WGSL uniform BzU is split in four vectors (same order as the web uniform buffer):
    //   _BzDims = (half width, half depth, corner radius, slab bottom y)
    //   _BzWind = (dir x, dir z, strength, speed)
    //   _BzCol  = (flake colour linear rgb, top y of the volume)
    //   _BzVol  = (bottom y of the volume, flake count, haze count, haze strength)
    Properties
    {
        _BzDims ("half width, half depth, corner radius, slab bottom y", Vector) = (1.15, 1.15, 0.24, 0.012)
        _BzWind ("dir x, dir z, strength, speed", Vector) = (0.877583, -0.479426, 1, 1)
        _BzCol ("flake colour (linear), top y", Vector) = (0.904661, 0.930111, 0.964686, 1.312)
        _BzVol ("bottom y, flake count, haze count, haze strength", Vector) = (0.042, 24000, 140, 0.15)
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+101" }

        Pass
        {
            Name "CivBlizzard"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Off
            ZWrite Off
            ZTest Less
            Blend One OneMinusSrcAlpha, Zero One      // premultiplied alpha (web: src one, dst one-minus-src-alpha)

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex vs_bz
            #pragma fragment fs_bz

            #include "Assets/Shaders/Civilight/Particles.hlsl"

            float4 _BzDims;
            float4 _BzWind;
            float4 _BzCol;
            float4 _BzVol;

            float bzH(uint a)
            {
                uint h = a * 747796405u + 2891336453u;
                h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
                h = (h >> 22u) ^ h;
                return float(h) * (1.0 / 4294967296.0);
            }
            float bzH2(uint a, uint b) { return bzH(a * 9781u + b * 6271u + 17u); }

            float bzRR(float2 p)
            {
                float2 qq = abs(p) - (_BzDims.xy - _BzDims.zz);
                return length(max(qq, float2(0.0, 0.0))) + min(max(qq.x, qq.y), 0.0) - _BzDims.z;
            }

            // global surge: speed factor and its integral (positions stay continuous while the wind speeds up and eases)
            float bzRate(float t) { return 1.0 + 0.32 * sin(t * 0.53) + 0.16 * sin(t * 1.31 + 1.0); }
            float bzClock(float t) { return t - 0.32 * cos(t * 0.53) / 0.53 - 0.16 * cos(t * 1.31 + 1.0) / 1.31; }

            // gust bands: denser snow sweeping downwind across the block
            float bzGust(float2 p, float t)
            {
                float2 wd = _BzWind.xy;
                float2 sd = float2(-wd.y, wd.x);
                float ph = dot(p, wd) * 2.1 - t * 2.4 + 1.1 * sin(dot(p, sd) * 1.7 + t * 0.23) + 0.5 * sin(dot(p, sd) * 3.9 - t * 0.41);
                return smoothstep(0.15, 0.9, 0.5 + 0.5 * sin(ph)) * (0.75 + 0.25 * sin(t * 0.37 + 0.6));
            }

            struct BzOut
            {
                float4 positionCS : SV_POSITION;
                float3 wpE : TEXCOORD0;                         // engine space (the WGSL o.wp)
                float2 uv : TEXCOORD1;
                nointerpolation float2 ak : TEXCOORD2;          // alpha, kind
            };

            BzOut vs_bz(uint vi : SV_VertexID, uint ii : SV_InstanceID)
            {
                BzOut o;
                float t = _CivTime;
                float2 wd = _BzWind.xy;
                float2 sd = float2(-wd.y, wd.x);
                uint nF = (uint)_BzVol.y;
                bool haze = ii >= nF;
                float r1 = bzH2(ii, 1u); float r2 = bzH2(ii, 2u); float r3 = bzH2(ii, 3u);
                float r4 = bzH2(ii, 4u); float r5 = bzH2(ii, 5u); float r6 = bzH2(ii, 6u);
                float L = 2.2;                       // half extent of the wrap box in wind coordinates
                float yb = _BzVol.x;
                float yt = _BzCol.w;
                float clk = bzClock(t) * _BzWind.w;
                float rate = bzRate(t) * _BzWind.w;
                float2 cv = kCivQuad[vi];
                float3 P;
                float3 vel;
                float al;
                if (!haze)
                {
                    // flake: wraps through a box; horizontal and vertical speeds differ per flake, so the stream reads diagonal
                    float vh = 1.0 + 0.75 * r4;
                    float vy = 0.2 + 0.24 * r5;
                    float H = yt - yb;
                    float s = -L + frac(r1 + vh * clk / (2.0 * L)) * 2.0 * L;
                    float fl = sin(t * (2.0 + 2.5 * r6) + r6 * 40.0);
                    float tt = (r2 * 2.0 - 1.0) * L + 0.025 * fl;
                    float y = yt - frac(r3 + vy * clk / H) * H + 0.02 * cos(t * 2.7 + r5 * 31.0);
                    float2 xz = wd * s + sd * tt;
                    P = float3(xz.x, y, xz.y);
                    vel = float3(wd.x * vh, -vy, wd.y * vh) * rate + float3(sd.x, 0.0, sd.y) * 0.06 * fl;
                    // density: gusts thicken the stream; strength above 1 adds opacity
                    float g = bzGust(xz, t);
                    float dens = (0.42 + 0.58 * g) * min(_BzWind.z, 1.0);
                    al = 1.0 * smoothstep(r6 - 0.08, r6 + 0.08, dens) * max(_BzWind.z, 1.0) * (0.7 + 0.6 * g);
                    // flakes nearer the top of the volume are smaller/fainter (the stream thins with height)
                    al *= lerp(1.0, 0.55, smoothstep(yb + 0.6, yt, y));
                }
                else
                {
                    // whiteout haze: big faint puffs low over the snow, moving with the wind
                    float vh = 0.55 + 0.35 * r4;
                    float s = -L + frac(r1 + vh * clk / (2.0 * L)) * 2.0 * L;
                    float tt = (r2 * 2.0 - 1.0) * L;
                    float y = yb + 0.38 + 0.32 * r3 * r3 + 0.03 * sin(t * 0.7 + r5 * 20.0);
                    float2 xz = wd * s + sd * tt;
                    P = float3(xz.x, y, xz.y);
                    vel = float3(wd.x, 0.0, wd.y) * vh * rate;
                    float g = bzGust(xz, t);
                    al = _BzVol.w * (0.3 + 0.7 * g) * min(_BzWind.z, 1.5);
                    // fade in / out along the wrap so no puff pops
                    float fsx = (s + L) / (2.0 * L);
                    al *= smoothstep(0.0, 0.12, fsx) * (1.0 - smoothstep(0.88, 1.0, fsx));
                }
                float3 toCam = CivCameraPosEngine() - P;
                float dist = max(length(toCam), 1e-5);
                float3 Vd = toCam / dist;
                float pix = dist * 2.0 / (abs(UNITY_MATRIX_P._m11) * _ScaledScreenParams.y);   // world size of one pixel at this depth
                float3 wp;
                if (!haze)
                {
                    float sp = length(vel);
                    float3 T = vel / max(sp, 1e-4);
                    float3 B = cross(T, Vd);
                    if (length(B) < 1e-4) B = float3(0.0, 1.0, 0.0);
                    B = normalize(B);
                    float wid = 0.005 + 0.0055 * r5;
                    float w2 = max(wid, pix * 1.25);
                    float len = sp * (0.028 + 0.02 * r4);            // motion streak (shutter)
                    len = max(len, pix * 3.0);
                    al *= (wid / w2) * clamp(0.05 / len, 0.45, 1.0);
                    wp = P + T * (len * 0.5 * (cv.x - 1.0)) + B * (w2 * 0.5 * cv.y);
                    o.ak.y = -0.99 * r2;         // flakes: 0..-1 carries a per-flake shade
                }
                else
                {
                    float size = 0.22 + 0.3 * r6;
                    float3 R = cross(float3(0.0, 1.0, 0.0), Vd);
                    if (length(R) < 1e-4) R = float3(1.0, 0.0, 0.0);
                    R = normalize(R);
                    float3 Up = cross(Vd, R);
                    // stretched along the wind a little
                    wp = P + R * (cv.x * size * 1.5) + Up * (cv.y * size * 0.55);
                    o.ak.y = 1.0 + r5;
                }
                o.wpE = wp;
                o.uv = cv;
                o.ak.x = al;
                o.positionCS = TransformWorldToHClip(CivParticleToWorld(wp));
                return o;
            }

            float4 fs_bz(BzOut v) : SV_Target
            {
                float a = v.ak.x;
                float kind = v.ak.y;
                bool isHaze = kind >= 1.0;
                if (!isHaze)
                {
                    // streak profile: bright head, tapering tail
                    float u = v.uv.x;
                    float along = smoothstep(-1.0, 0.5, u) * (1.0 - smoothstep(0.8, 1.0, u)) * lerp(0.3, 1.0, u * 0.5 + 0.5);
                    float across = pow(CivSat(1.0 - v.uv.y * v.uv.y), 1.5);
                    a *= along * across;
                }
                else
                {
                    float2 q = v.uv;
                    float r2 = dot(q, q);
                    float wob = 0.85 + 0.15 * sin(q.x * 5.0 + kind * 17.0 + _CivTime * 0.4) * sin(q.y * 4.0 - kind * 9.0);
                    a *= exp(-r2 * 2.6) * wob * CivSat(1.0 - r2);
                }
                // the storm envelopes the block: full over the footprint, thinning out over a short margin around it
                a *= 1.0 - smoothstep(isHaze ? -0.1 : 0.0, isHaze ? 0.15 : 0.55, bzRR(v.wpE.xz));
                a *= 1.0 - smoothstep(_BzVol.x + 0.6, _BzCol.w, v.wpE.y) * 0.6;
                a *= 1.0 - smoothstep(_BzCol.w - 0.15, _BzCol.w, v.wpE.y);
                a *= smoothstep(_BzVol.x, _BzVol.x + 0.12, v.wpE.y);   // no pop where flakes wrap near the floor
                // soft against the snow and the ice; fainter with distance (depth fade)
                float2 suv = GetNormalizedScreenSpaceUV(v.positionCS);
                float sceneD = LinearEyeDepth(SampleSceneDepth(suv), _ZBufferParams);
                float selfD = LinearEyeDepth(v.positionCS.z, _ZBufferParams);
                a *= CivSat((sceneD - selfD) / (isHaze ? 0.3 : 0.02));
                a *= lerp(1.0, 0.5, smoothstep(6.0, 9.5, selfD));
                a = clamp(a, 0.0, 0.85);
                if (a < 0.002) discard;
                // overcast: lit mostly by the sky dome, a little by the hidden sun, a soft forward glow toward it
                float3 Vd = normalize(CivCameraPosEngine() - v.wpE);
                float3 L = normalize(_CivSunDir.xyz);
                float fwd = pow(CivSat(dot(-Vd, L)), 4.0);
                float3 col = _BzCol.rgb * (CivIrradiance(float3(0.0, 1.0, 0.0)) * 0.75 + CivIrradiance(Vd) * 0.45 + _CivSunColor.rgb * (0.22 + 0.25 * fwd)) * 1.3;
                // flakes sit a little below the lit snow; per-flake shade adds depth
                if (!isHaze)
                {
                    col *= lerp(1.0, 0.7, -kind);
                    col = min(col, float3(0.5, 0.54, 0.6));
                }
                col = min(CivFogMix(col, v.wpE), float3(0.95, 0.95, 0.95));
                return float4(col * a, a);
            }
            ENDHLSL
        }
    }
    // No Fallback: a URP stock fallback would pull its variants into the build.
}
