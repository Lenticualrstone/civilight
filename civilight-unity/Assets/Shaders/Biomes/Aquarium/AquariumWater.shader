Shader "Civilight/AquariumWater"
{
    // The aquarium water body (scenes/aquarium.js WATER_WGSL vs_water / fs_water :332-593): one mesh of a flat top
    // (COLOR_0.x = 1, vertex-displaced by three small waves) and the glass-side walls (COLOR_0.y = 1), filled to the very
    // top of a full-height glass cube. Screen-space refraction with the "sample lies in front" fallback and a rim fallback
    // (rays that leave the tank), the far-glass sand hit, caustics on everything under the surface, Beer-Lambert
    // absorption with a faint tinted in-scatter, 18 marched light shafts, Fresnel + key-light glint and the meniscus line.
    // The glass rim (fs_glass) is not drawn: AQUARIUM_DIMS.rim == level, so the web scene builds no rim mesh at all.
    // Drawn in the transparent pass like the engine's onTransparent hook: queue 3100 (set by AquariumWater.cs),
    // Blend Off (the WGSL returns vec4(c, 1)), ZWrite Off, ZTest Less, Cull Back. No DepthOnly / CivShadow pass.
    Properties
    {
        _AWDims ("Dims (half width, half depth, corner radius, glass rim top y)", Vector) = (1.15, 1.15, 0.24, 2.312)
        _AWOrigin ("Origin (centre x, block bottom y, centre z, water level y)", Vector) = (0, 0.012, 0, 2.312)
        _AWDeep ("Deep (linear rgb kept after 1 unit, absorption scale)", Vector) = (0.025187, 0.254152, 0.527115, 0.18)
        _AWTint ("Tint (in-scatter linear rgb, refraction strength)", Vector) = (0.048172, 0.346704, 0.47932, 0.4)
        _AWFx ("Fx (caustics, light shafts, wave amplitude, wave speed)", Vector) = (1.2, 1, 0.0022, 1)
        _AWGlass ("Glass (tint linear rgb, body opacity)", Vector) = (0.62396, 0.814847, 0.760525, 0.06)
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+100" "IgnoreProjector" = "True" }

        Pass
        {
            Name "AquariumWater"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Back
            ZWrite Off
            ZTest Less
            Blend Off

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex WaterVert
            #pragma fragment WaterFrag

            #include "Assets/Shaders/Civilight/Core/Frame.hlsl"
            #include "Assets/Shaders/Civilight/Core/Noise.hlsl"
            #include "Assets/Shaders/Civilight/Core/Env.hlsl"
            #include "Assets/Shaders/Civilight/Core/Brdf.hlsl"
            #include "Assets/Shaders/Civilight/Core/Fog.hlsl"
            #include "Assets/Shaders/Civilight/Core/Shadow.hlsl"
            #include "Assets/Shaders/Civilight/Core/Water.hlsl"

            // WGSL struct AquaW (aquarium.js:333-340), plus the engine -> Unity world matrix of the biome root
            // (set by AquariumWater.cs from CivilightFrame.EngineToWorld, like the coast water).
            CBUFFER_START(UnityPerMaterial)
                float4 _AWDims;     // half width, half depth, corner radius, glass rim top y
                float4 _AWOrigin;   // centre x, block bottom y, centre z, water level y
                float4 _AWDeep;     // colour kept after 1 unit of water (linear), absorption scale
                float4 _AWTint;     // in-scatter tint, refraction strength
                float4 _AWFx;       // caustics, light shafts, wave amplitude, wave speed
                float4 _AWGlass;    // glass tint (linear), glass body opacity
                float4x4 _AWEngineToWorld;
            CBUFFER_END

            float3 AqEngineToWorldPos(float3 pE) { return mul(_AWEngineToWorld, float4(pE, 1.0)).xyz; }
            float3 AqEngineToWorldDir(float3 dE) { return mul((float3x3)_AWEngineToWorld, dE); }

            // ───────────────────────────── helpers (aquarium.js:343-427) ─────────────────────────────

            // aqCaustic: two moving Voronoi edge layers (the shared CivCellEdge is aqEdge), the aquarium's own constants.
            float AqCaustic(float2 p, float t)
            {
                float a = CivCellEdge(p * 6.0, t * 0.8);
                float b = CivCellEdge(p * 8.5 + float2(3.1, 1.7), t * 1.1);
                return exp(-a * 8.0) * 0.6 + exp(-b * 10.0) * 0.4;
            }

            // aqShaft: soft columns of light, a slow pattern on the surface projected down along the sun.
            float AqShaft(float2 p, float t)
            {
                float a = CivVNoise(p * 3.2 + float2(t * 0.07, t * 0.03));
                float b = CivVNoise(p * 7.5 - float2(t * 0.11, -t * 0.05));
                return pow(CivSat(a * 0.7 + b * 0.3 - 0.18) * 1.4, 3.0) * 2.2;
            }

            // aqFoot: signed distance to the rounded footprint (negative inside).
            float AqFoot(float2 p)
            {
                float2 q = abs(p - _AWOrigin.xz) - (_AWDims.xy - _AWDims.zz);
                return length(max(q, float2(0.0, 0.0))) + min(max(q.x, q.y), 0.0) - _AWDims.z;
            }

            // One wave term of aqWave: height += a sin(ph), gradient += a k cos(ph) d.
            void AqWaveTerm(float2 p, float t, float2 d, float k, float am, float idx, inout float h, inout float2 g)
            {
                float a = am * _AWFx.z;
                float w = sqrt(k * 0.98) * _AWFx.w;
                float ph = dot(p, d) * k - t * w + idx * 2.1;
                h += a * sin(ph);
                g += a * k * cos(ph) * d;
            }

            // aqWave: small surface waves, (height, d/dx, d/dz), flat at the glass so the walls meet the surface exactly.
            float3 AqWave(float2 p, float t)
            {
                float fade = CivSat(-AqFoot(p) / 0.12);
                float h = 0.0;
                float2 g = float2(0.0, 0.0);
                AqWaveTerm(p, t, float2(0.8, 0.6), 14.0, 1.0, 0.0, h, g);
                AqWaveTerm(p, t, float2(-0.5, 0.866), 23.0, 0.5, 1.0, h, g);
                AqWaveTerm(p, t, float2(0.954, -0.3), 37.0, 0.25, 2.0, h, g);
                return float3(h, g) * fade;
            }

            // aqSandY: approximate sand height (makeShape's base + back mound).
            float AqSandY(float2 p)
            {
                return _AWOrigin.y + 0.16 + 0.13 * smoothstep(-0.6, 1.1, -(0.55 * (p.x - _AWOrigin.x) + 0.83 * (p.y - _AWOrigin.z)));
            }

            // aqHitSand: ray hit on the sand (d.y < 0; the caller guards it).
            float AqHitSand(float3 o, float3 d)
            {
                float t = max((AqSandY(o.xz) - o.y) / d.y, 0.0);
                [unroll] for (int i = 0; i < 3; i++) { t = max((AqSandY((o + d * t).xz) - o.y) / d.y, 0.0); }
                return t;
            }

            // aqExit: distance from o along d to where the ray leaves the tank box (corners treated as square).
            float AqExit(float3 o, float3 d)
            {
                float3 lo = float3(_AWOrigin.x - _AWDims.x, _AWOrigin.y, _AWOrigin.z - _AWDims.y);
                float3 hi = float3(_AWOrigin.x + _AWDims.x, _AWOrigin.w + 0.01, _AWOrigin.z + _AWDims.y);
                float3 tiny = 1.0 - step(float3(1e-6, 1e-6, 1e-6), abs(d));         // 1 where |d| < 1e-6
                float3 dd = d * (1.0 - tiny) + float3(1e-6, 1e-6, 1e-6) * tiny;     // select(d, 1e-6, |d| < 1e-6)
                float3 inv = 1.0 / dd;
                float3 t0 = (lo - o) * inv;
                float3 t1 = (hi - o) * inv;
                float3 tf = max(t0, t1);
                return max(min(tf.x, min(tf.y, tf.z)), 0.0);
            }

            // ───────────────────────────── vertex ─────────────────────────────

            struct WaterAttributes
            {
                float3 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                float4 color      : COLOR;      // x = top surface, y = glass wall
            };

            struct WaterVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;  // Unity world (displaced)
                float3 wp         : TEXCOORD1;  // engine space (displaced): WGSL v.wp
                float3 nrm        : TEXCOORD2;  // engine-space mesh normal: WGSL v.nrm
                float2 flags      : TEXCOORD3;  // WGSL v.flags = col.xy
            };

            WaterVaryings WaterVert(WaterAttributes i)
            {
                WaterVaryings o;
                float3 ws = TransformObjectToWorld(i.positionOS);
                float3 w = CivToEnginePos(ws);
                if (i.color.x > 0.5)
                {
                    w.y = _AWOrigin.w + AqWave(w.xz, _CivTime).x;
                    ws = AqEngineToWorldPos(w);
                }
                o.positionWS = ws;
                o.wp = w;
                o.nrm = CivToEngineDir(TransformObjectToWorldNormal(i.normalOS));
                o.flags = i.color.xy;
                o.positionCS = TransformWorldToHClip(ws);
                return o;
            }

            // ───────────────────────────── fragment ─────────────────────────────

            float4 WaterFrag(WaterVaryings v) : SV_Target
            {
                float t = _CivTime;
                float2 fc = v.positionCS.xy;
                float2 uv = CivWaterUV(v.positionCS);
                bool isWall = v.flags.y > 0.5;
                float wl = _AWOrigin.w;
                const float3 up = float3(0.0, 1.0, 0.0);

                // normal: swell slope + fine capillary detail on the top, outward on the walls
                float3 N = normalize(v.nrm);
                if (!isWall)
                {
                    float3 wv = AqWave(v.wp.xz, t);
                    float2 rp = v.wp.xz * 48.0;
                    float2 cap = float2(CivVNoise(rp + float2(t * 0.7, t * 0.3)),
                                        CivVNoise(rp * 1.3 + float2(5.2 - t * 0.4, 1.7 - t * 0.8))) - float2(0.5, 0.5);
                    float2 g = wv.yz + cap * 0.05 * CivSat(-AqFoot(v.wp.xz) / 0.08);
                    N = normalize(float3(-g.x, 1.0, -g.y));
                }
                float3 Vd = normalize(CivCameraPosEngine() - v.wp);
                float3 rd = -Vd;
                float nv = clamp(dot(N, Vd), 1e-3, 1.0);
                float3 NWS = AqEngineToWorldDir(N);

                // thickness behind the surface (scene depth holds sand, rocks, kelp, fish)
                float surfD = CivWaterFragEyeDepth(v.positionWS);
                float d0 = CivWaterRawDepth(uv);
                float thick0 = max(CivWaterEyeDepth(d0) - surfD, 0.0);

                // screen-space refraction (weaker through the flat glass sides); fall back when the sample is in front
                float3 Nv = mul((float3x3)UNITY_MATRIX_V, NWS);
                float kref = _AWTint.w * 0.05 * CivSat(thick0 * 3.0) * (isWall ? 0.35 : 1.0);
                CivWaterRefraction rf = CivWaterRefract(uv, CivWaterRefractOffset(Nv, kref, v.positionWS), surfD, d0);
                float2 ruv = rf.uv;
                float dr = rf.raw;
                float3 fp = CivToEnginePos(CivWaterWorldFromDepth(ruv, dr));
                bool rimOut = AqFoot(fp.xz) > 0.01 || fp.y < _AWOrigin.y - 0.005;
                if (rimOut)
                {
                    ruv = uv;
                    dr = d0;
                    fp = CivToEnginePos(CivWaterWorldFromDepth(uv, d0));
                    rimOut = AqFoot(fp.xz) > 0.01 || fp.y < _AWOrigin.y - 0.005;
                }
                float3 bg = CivWaterSampleOpaque(ruv);

                // rays that leave through the far glass: water -> glass -> air at a grazing angle totally reflects, so the
                // far wall mirrors the sand and plants inside instead of showing the room
                float mirL = -1.0;
                if (rimOut)
                {
                    float3 rt = rd;
                    if (!isWall)
                    {
                        float3 rfr = refract(rd, N, 0.75);
                        if (dot(rfr, rfr) > 1e-4) { rt = normalize(rfr); }
                    }
                    float te = AqExit(v.wp, rt);
                    float3 pm = float3(0.0, 0.0, 0.0);
                    float pl = -1.0;
                    float tf = 1e9;
                    if (rt.y < -0.02) { tf = AqHitSand(v.wp, rt); }
                    if (tf < te)
                    {
                        // the bent ray reaches the sand before the glass
                        pm = v.wp + rt * tf;
                        pl = tf;
                    }
                    else
                    {
                        float3 xe = v.wp + rt * te;
                        float ee = 0.01;
                        float2 gn = float2(AqFoot(xe.xz + float2(ee, 0.0)) - AqFoot(xe.xz - float2(ee, 0.0)),
                                           AqFoot(xe.xz + float2(0.0, ee)) - AqFoot(xe.xz - float2(0.0, ee)));
                        float3 nw = normalize(float3(gn.x, 0.0, gn.y) + float3(1e-5, 0.0, 0.0));
                        float3 rr = reflect(rt, nw);
                        // in a full-height cube the one-bounce mirror lifts a ghost sand floor up the far walls (hard seam), so it
                        // only runs for the old shallow layout; a full cube shows the room through clear water instead
                        if (_AWOrigin.w - _AWOrigin.y < 1.0 && rr.y < -0.02 && xe.y > AqSandY(xe.xz) && xe.y < _AWOrigin.w - 0.005)
                        {
                            float tp = AqHitSand(xe, rr);
                            pm = xe + rr * tp;
                            pl = te + tp;
                        }
                    }
                    if (pl > 0.0)
                    {
                        float2 suv = CivWaterScreenUV(AqEngineToWorldPos(pm));
                        if (all(suv > float2(0.002, 0.002)) && all(suv < float2(0.998, 0.998)) && AqFoot(pm.xz) < -0.01)
                        {
                            bg = CivWaterSampleOpaque(suv) * (tf < te ? 1.0 : 0.82);
                            fp = pm;
                            mirL = pl;
                        }
                    }
                }

                // caustics on everything under the surface (sand, rocks, kelp, fish), only where the key light reaches
                float3 L = normalize(_CivSunDir.xyz);
                float Ly = max(L.y, 0.3);
                float dv = wl - fp.y;
                bool isInside = AqFoot(fp.xz) < 0.0 && fp.y > _AWOrigin.y - 0.01;
                if (isInside && dv > 0.0)
                {
                    float2 sp = fp.xz + L.xz * dv / Ly;
                    float2 bend = AqWave(sp, t).yz;
                    float2 cp = sp + bend * min(dv, 0.45) * 3.0;
                    float ca = AqCaustic(cp, t) * lerp(1.0, 0.4, CivSat(dv * 0.55)) * smoothstep(0.0, 0.02, dv);
                    float lit = CivShadow(AqEngineToWorldPos(fp), AqEngineToWorldDir(up), fc);
                    bg *= 1.0 + ca * _AWFx.x * lit * CivSat(L.y);
                }

                // Beer-Lambert absorption along the path inside the tank, plus a faint tinted in-scatter
                float shaftL = min(min(distance(v.wp, fp), AqExit(v.wp, rd)), 4.6);
                float pathL = mirL > 0.0 ? min(mirL, 4.6) : shaftL;
                float3 sigma = -log(max(_AWDeep.rgb, float3(0.002, 0.002, 0.002))) * _AWDeep.w;
                float3 T = exp(-sigma * pathL);
                float shS = CivShadow(v.positionWS, NWS, fc);
                float3 scat = _AWTint.rgb * _AWDeep.rgb * (CivIrradiance(up) * 0.12 + _CivSunColor.rgb * 0.02 * lerp(0.4, 1.0, shS));
                float3 body = bg * T + scat * (float3(1.0, 1.0, 1.0) - T);

                // light shafts: march the view ray in the water, look up along the sun to the surface pattern
                if (_AWFx.y > 0.0)
                {
                    float jit = CivIgn(fc);
                    float3 acc = float3(0.0, 0.0, 0.0);
                    [loop] for (int i = 0; i < 18; i++)
                    {
                        float s = ((float)i + jit) / 18.0 * shaftL;
                        float3 q = v.wp + rd * s;
                        float k = max(wl - q.y, 0.0) / Ly;
                        float2 sp = q.xz + L.xz * k;
                        float pat = AqShaft(sp, t) * CivSat(-AqFoot(sp) / 0.15);
                        acc += exp(-sigma * (k + s)) * pat;
                    }
                    // seen end-on (looking down the light) a column's pattern adds up along the whole ray into pale blobs: fade it
                    float endOn = 1.0 - 0.85 * smoothstep(0.55, 0.95, abs(dot(rd, L)));
                    body += acc * (shaftL / 18.0) * _CivSunColor.rgb * _AWTint.rgb * _AWFx.y * 0.4 * endOn;
                }

                // Fresnel reflection + key-light glint (water surface; water behind glass on the sides)
                float f0 = isWall ? 0.04 : 0.02;
                float fr = f0 + (1.0 - f0) * CivPow5(CivSat(1.0 - nv));
                float3 R = reflect(-Vd, N);
                float3 refl = CivEnvColor(R, isWall ? 0.02 : 0.05, 1.0) * _CivAmbient.w;
                float3 H = normalize(L + Vd);
                float nl = CivSat(dot(N, L));
                float nh = CivSat(dot(N, H));
                float vh = CivSat(dot(Vd, H));
                float a = isWall ? 0.04 * 0.04 : 0.12 * 0.12;
                float3 spec = min(CivD_GGX(nh, a) * CivV_Smith(nv, nl, a) * (f0 + (1.0 - f0) * CivPow5(1.0 - vh)) * _CivSunColor.rgb * nl * shS,
                                  float3(40.0, 40.0, 40.0));
                float3 c = body * (1.0 - fr) + refl * fr + spec;
                if (!isWall)
                {
                    // meniscus: a crisp bright line where the surface meets the glass, all the way round
                    float ed = -AqFoot(v.wp.xz);
                    float ml = 1.0 - smoothstep(0.0, 0.014, ed);
                    c = lerp(c, (CivIrradiance(up) * 0.55 + _CivSunColor.rgb * 0.06) * _AWGlass.rgb, ml * 0.7);
                }
                else
                {
                    // faint glass tint and a crisp bright meniscus line at the waterline
                    c *= lerp(float3(1.0, 1.0, 1.0), _AWGlass.rgb, 0.25);
                    float ml = 1.0 - smoothstep(0.004, 0.011, wl - v.wp.y);
                    c += (CivIrradiance(N) * 0.5 + _CivSunColor.rgb * 0.05) * _AWGlass.rgb * ml;
                }
                return float4(CivFogMix(c, v.wp), 1.0);
            }
            ENDHLSL
        }
    }
}
