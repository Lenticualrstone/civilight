Shader "Civilight/CoralWater"
{
    // The reef water cube (scenes/coral-reef.js WATER_WGSL vs_water / fs_water :1057-1309): a top grid (COLOR_0.x = 1,
    // displaced by three small waves) plus glass walls (COLOR_0.y = 1) of one mesh (glb custom:water). Screen-space
    // refraction, floor approximation for rays bent out through the glass, Beer-Lambert absorption, height-dependent
    // in-scatter (bright teal under the surface, deep navy at the floor), downwelling darkening, caustics and marched
    // light shafts. Drawn like the engine's onTransparent hook: queue 3100 (set by CoralBiome), Blend Off (the WGSL
    // returns vec4(c, 1)), ZWrite Off, ZTest Less, Cull Back. No DepthOnly / CivShadow pass (hook draw).
    // Coral has its own caustic scales, wave set, wall glint and reflection tint, so the shared water library supplies
    // only the noise, the Voronoi edge and the screen-space helpers.
    Properties
    {
        _RDims ("Dims (half width, half depth, corner radius, 0)", Vector) = (1.15, 1.15, 0.24, 0)
        _ROrigin ("Origin (centre x, block bottom y, centre z, water level y)", Vector) = (0, 0.012, 0, 2.312)
        _RDeep ("Deep (linear rgb kept after 1 unit, absorption)", Vector) = (0.0232, 0.2384, 0.5149, 0.2)
        _RScat ("Scatter top (linear rgb, refraction)", Vector) = (0.0103, 0.15, 0.3712, 0.4)
        _RFx ("Fx (caustics, shafts, wave amplitude, downwelling darkening)", Vector) = (1.3, 1.15, 0.002, 0.32)
        _RLow ("Scatter floor (linear rgb, extra path)", Vector) = (0.0018, 0.0185, 0.0578, 1.6)
        _RFlr ("Floor approx (front y, ridge y, ridge edge, 0)", Vector) = (0.11, 0.72, -0.04, 0)
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+100" "IgnoreProjector" = "True" }

        Pass
        {
            Name "CoralWater"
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

            // WGSL struct ReefW (:1058-1066), plus the engine -> Unity world matrix of the biome root (set by CoralBiome).
            CBUFFER_START(UnityPerMaterial)
                float4 _RDims;      // half width, half depth, corner radius, 0
                float4 _ROrigin;    // centre x, block bottom y, centre z, water level y
                float4 _RDeep;      // colour kept after 1 unit of water (linear), absorption scale
                float4 _RScat;      // in-scatter colour under the surface (linear), refraction strength
                float4 _RFx;        // caustics, light shafts, wave amplitude, downwelling darkening
                float4 _RLow;       // in-scatter colour at the floor (linear), extra path for rays lost through the far glass
                float4 _RFlr;       // floor approximation: front y, ridge y (above the block bottom), ridge edge, 0
                float4x4 _REngineToWorld;
            CBUFFER_END

            float3 EngineToWorldPos(float3 pE) { return mul(_REngineToWorld, float4(pE, 1.0)).xyz; }
            float3 EngineToWorldDir(float3 dE) { return mul((float3x3)_REngineToWorld, dE); }

            // crCaustic (:1105-1108): coral's own scales (shared CivCellEdge is the same Voronoi edge as crEdge).
            float CrCaustic(float2 p, float t)
            {
                float a = CivCellEdge(p * 5.0, t * 0.8);
                float b = CivCellEdge(p * 7.5 + float2(3.1, 1.7), t * 1.1);
                return exp(-a * 7.0) * 0.6 + exp(-b * 9.0) * 0.4;
            }

            float CrShaft(float2 p, float t)
            {
                float a = CivVNoise(p * 2.6 + float2(t * 0.06, t * 0.025));
                float b = CivVNoise(p * 6.5 - float2(t * 0.1, -t * 0.045));
                float s = CivSat(a * 0.7 + b * 0.3 - 0.2) * 1.45;
                return s * s * s * 2.4;
            }

            // signed distance to the rounded-square footprint
            float CrFoot(float2 p)
            {
                float2 q = abs(p - _ROrigin.xz) - (_RDims.xy - _RDims.zz);
                return length(max(q, float2(0.0, 0.0))) + min(max(q.x, q.y), 0.0) - _RDims.z;
            }

            // three small waves, x = height, yz = slope; faded to nothing at the glass
            float3 CrWave(float2 p, float t)
            {
                float fade = CivSat(-CrFoot(p) / 0.12);
                float2 dirs[3] = { float2(0.8, 0.6), float2(-0.5, 0.866), float2(0.954, -0.3) };
                float ks[3] = { 11.0, 19.0, 33.0 };
                float am[3] = { 1.0, 0.5, 0.25 };
                float h = 0.0;
                float2 g = float2(0.0, 0.0);
                [unroll] for (int i = 0; i < 3; i++)
                {
                    float k = ks[i];
                    float2 d = dirs[i];
                    float a = am[i] * _RFx.z;
                    float w = sqrt(k * 0.98);
                    float ph = dot(p, d) * k - t * w + (float)i * 2.1;
                    h += a * sin(ph);
                    g += a * k * cos(ph) * d;
                }
                return float3(h, g) * fade;
            }

            // floor approximation for bent rays (front sand flats rising to the ridge at the back)
            float CrFloorY(float2 p)
            {
                float b = -(0.58 * (p.x - _ROrigin.x) + 0.81 * (p.y - _ROrigin.z));
                return _ROrigin.y + _RFlr.x + (_RFlr.y - _RFlr.x) * smoothstep(-0.16, 0.14, b - _RFlr.z);
            }

            float CrHitFloor(float3 o, float3 d)
            {
                float t = max((CrFloorY(o.xz) - o.y) / d.y, 0.0);
                [unroll] for (int i = 0; i < 4; i++) { t = max((CrFloorY((o + d * t).xz) - o.y) / d.y, 0.0); }
                return t;
            }

            float CrExit(float3 o, float3 d)
            {
                float3 lo = float3(_ROrigin.x - _RDims.x, _ROrigin.y, _ROrigin.z - _RDims.y);
                float3 hi = float3(_ROrigin.x + _RDims.x, _ROrigin.w + 0.01, _ROrigin.z + _RDims.y);
                float3 dd = float3(abs(d.x) < 1e-6 ? 1e-6 : d.x, abs(d.y) < 1e-6 ? 1e-6 : d.y, abs(d.z) < 1e-6 ? 1e-6 : d.z);
                float3 inv = float3(1.0, 1.0, 1.0) / dd;
                float3 t0 = (lo - o) * inv;
                float3 t1 = (hi - o) * inv;
                float3 tf = max(t0, t1);
                return max(min(tf.x, min(tf.y, tf.z)), 0.0);
            }

            // in-scatter colour at height y: bright teal under the surface, deep navy at the floor
            float3 CrScatAt(float y)
            {
                float u = CivSat((y - _ROrigin.y) / max(_ROrigin.w - _ROrigin.y, 0.1));
                return lerp(_RLow.rgb, _RScat.rgb, pow(u, 1.3));
            }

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
                    w.y = _ROrigin.w + CrWave(w.xz, _CivTime).x;
                    ws = EngineToWorldPos(w);
                }
                o.positionWS = ws;
                o.wp = w;
                o.nrm = CivToEngineDir(TransformObjectToWorldNormal(i.normalOS));
                o.flags = i.color.xy;
                o.positionCS = TransformWorldToHClip(ws);
                return o;
            }

            float4 WaterFrag(WaterVaryings v) : SV_Target
            {
                float t = _CivTime;
                float2 fc = v.positionCS.xy;
                float2 uv = CivWaterUV(v.positionCS);
                bool isWall = v.flags.y > 0.5;
                float wl = _ROrigin.w;

                float3 N = normalize(v.nrm);
                if (!isWall)
                {
                    float3 wv = CrWave(v.wp.xz, t);
                    float2 rp = v.wp.xz * 40.0;
                    float2 cap = float2(CivVNoise(rp + float2(t * 0.7, t * 0.3)), CivVNoise(rp * 1.3 + float2(5.2 - t * 0.4, 1.7 - t * 0.8))) - float2(0.5, 0.5);
                    float2 g = wv.yz + cap * 0.05 * CivSat(-CrFoot(v.wp.xz) / 0.08);
                    N = normalize(float3(-g.x, 1.0, -g.y));
                }
                float3 Vd = normalize(CivCameraPosEngine() - v.wp);
                float3 rd = -Vd;
                float nv = clamp(dot(N, Vd), 1e-3, 1.0);
                float3 NWS = EngineToWorldDir(N);

                float surfD = CivWaterFragEyeDepth(v.positionWS);
                float d0 = CivWaterRawDepth(uv);
                float thick0 = max(CivWaterEyeDepth(d0) - surfD, 0.0);
                float3 Nv = mul((float3x3)UNITY_MATRIX_V, NWS);
                float kref = _RScat.w * 0.05 * CivSat(thick0 * 3.0) * (isWall ? 0.35 : 1.0);
                CivWaterRefraction rf = CivWaterRefract(uv, CivWaterRefractOffset(Nv, kref, v.positionWS), surfD, d0);
                float2 ruv = rf.uv;
                float dr = rf.raw;
                float3 fp = CivToEnginePos(CivWaterWorldFromDepth(ruv, dr));
                bool outside = CrFoot(fp.xz) > 0.01 || fp.y < _ROrigin.y - 0.005;
                if (outside)
                {
                    ruv = uv;
                    dr = d0;
                    fp = CivToEnginePos(CivWaterWorldFromDepth(uv, d0));
                    outside = CrFoot(fp.xz) > 0.01 || fp.y < _ROrigin.y - 0.005;
                }
                float3 bg = CivWaterSampleOpaque(ruv);
                // rays that would leave through the far glass: the cube reads as solid open water (no window onto the
                // room); a bent ray that meets the reef floor first shows the floor instead
                float lostL = -1.0;
                if (outside)
                {
                    float3 rt = rd;
                    if (!isWall)
                    {
                        float3 rfr = refract(rd, N, 0.75);
                        if (dot(rfr, rfr) > 1e-4) { rt = normalize(rfr); }
                    }
                    float te = CrExit(v.wp, rt);
                    float tf = rt.y < -0.02 ? CrHitFloor(v.wp, rt) : 1e9;
                    bool got = false;
                    if (tf < te)
                    {
                        float3 pm = v.wp + rt * tf;
                        float2 suv = CivWaterScreenUV(EngineToWorldPos(pm));
                        if (all(suv > float2(0.002, 0.002)) && all(suv < float2(0.998, 0.998)) && CrFoot(pm.xz) < -0.01)
                        {
                            float fadeF = smoothstep(0.0, 0.3, te - tf);
                            bg = CivWaterSampleOpaque(suv) * fadeF;
                            fp = pm;
                            got = true;
                            lostL = tf + (1.0 - fadeF) * _RLow.w;
                        }
                    }
                    if (!got)
                    {
                        bg = float3(0.0, 0.0, 0.0);
                        fp = v.wp + rt * te;
                        lostL = te + _RLow.w;
                    }
                }

                float3 L = normalize(_CivSunDir.xyz);
                float Ly = max(L.y, 0.3);
                float dv = wl - fp.y;
                float3 sigma = -log(max(_RDeep.rgb, float3(0.002, 0.002, 0.002))) * _RDeep.w;
                bool insideFoot = CrFoot(fp.xz) < 0.0 && fp.y > _ROrigin.y - 0.01 && lostL < 0.0;
                if (insideFoot && dv > 0.0)
                {
                    // caustics on everything under the surface, only where the key light reaches
                    float2 sp = fp.xz + L.xz * dv / Ly;
                    float2 bend = CrWave(sp, t).yz;
                    float2 cpos = sp + bend * min(dv, 0.45) * 3.0;
                    float ca = CrCaustic(cpos, t) * lerp(1.0, 0.45, CivSat(dv * 0.4)) * smoothstep(0.0, 0.02, dv);
                    float lit = CivShadow(EngineToWorldPos(fp), EngineToWorldDir(float3(0.0, 1.0, 0.0)), fc);
                    bg *= 1.0 + ca * _RFx.x * lit * CivSat(L.y);
                    // downwelling light fades (red first) with depth below the surface
                    bg *= exp(-sigma * dv * _RFx.w);
                }

                // Beer-Lambert along the path inside the cube, plus height-dependent in-scatter
                float segL = min(min(distance(v.wp, fp), CrExit(v.wp, rd)), 4.6);
                float pathL = lostL > 0.0 ? min(lostL, 5.5) : segL;
                float3 T = exp(-sigma * pathL);
                float shS = CivShadow(v.positionWS, NWS, fc);
                float ym = lerp(v.wp.y, fp.y, 0.55);
                float3 scat = lerp(CrScatAt(v.wp.y), CrScatAt(ym), 0.65) * (0.8 + 0.2 * shS);
                float3 body = bg * T + scat * (float3(1.0, 1.0, 1.0) - T);

                // light shafts: march the view ray in the water, look up along the sun to the surface pattern
                if (_RFx.y > 0.0)
                {
                    float shaftL = min(pathL, 4.6);
                    float jit = CivIgn(fc);
                    float3 acc = float3(0.0, 0.0, 0.0);
                    [loop] for (int si = 0; si < 20; si++)
                    {
                        float s = ((float)si + jit) / 20.0 * shaftL;
                        float3 q = v.wp + rd * s;
                        float k = max(wl - q.y, 0.0) / Ly;
                        float2 sp = q.xz + L.xz * k;
                        float pat = CrShaft(sp, t) * CivSat(-CrFoot(sp) / 0.15) * smoothstep(-0.05, 0.4, q.y - _ROrigin.y);
                        acc += exp(-sigma * (k * 0.6 + s)) * pat;
                    }
                    float endOn = 1.0 - 0.85 * smoothstep(0.55, 0.95, abs(dot(rd, L)));
                    body += acc * (shaftL / 20.0) * _CivSunColor.rgb * _RScat.rgb * _RFx.y * 0.55 * endOn;
                }

                // Fresnel reflection + key-light glint
                float f0 = isWall ? 0.04 : 0.02;
                float fr = f0 + (1.0 - f0) * CivPow5(CivSat(1.0 - nv));
                float3 R = reflect(-Vd, N);
                float3 refl = CivEnvColor(R, isWall ? 0.02 : 0.05, 1.0) * _CivAmbient.w * float3(0.7, 0.85, 1.0);
                float3 H = normalize(L + Vd);
                float nl = CivSat(dot(N, L));
                float nh = CivSat(dot(N, H));
                float vh = CivSat(dot(Vd, H));
                float a = isWall ? 0.04 * 0.04 : 0.12 * 0.12;
                float3 spec = min(CivD_GGX(nh, a) * CivV_Smith(nv, nl, a) * (f0 + (1.0 - f0) * CivPow5(1.0 - vh)) * _CivSunColor.rgb * nl * shS, float3(40.0, 40.0, 40.0));
                float3 c = body * (1.0 - fr) + refl * fr + spec;
                if (!isWall)
                {
                    float ed = -CrFoot(v.wp.xz);
                    float ml = 1.0 - smoothstep(0.0, 0.014, ed);
                    c = lerp(c, (CivIrradiance(float3(0.0, 1.0, 0.0)) * 0.55 + _CivSunColor.rgb * 0.06) * float3(0.8, 0.92, 0.9), ml * 0.7);
                }
                else
                {
                    c *= lerp(float3(1.0, 1.0, 1.0), float3(0.85, 0.95, 0.93), 0.25);
                    float ml = 1.0 - smoothstep(0.004, 0.011, wl - v.wp.y);
                    c += (CivIrradiance(N) * 0.5 + _CivSunColor.rgb * 0.05) * float3(0.8, 0.92, 0.9) * ml;
                }
                return float4(CivFogMix(c, v.wp), 1.0);
            }
            ENDHLSL
        }
    }
}
