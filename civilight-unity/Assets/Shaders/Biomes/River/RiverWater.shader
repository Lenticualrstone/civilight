Shader "Civilight/RiverWater"
{
    // The river water (scenes/river.js WATER_WGSL vs_river / fs_river :405-579): flow-mapped two-phase ripples, foam
    // collars / wakes / lapping shore line, caustics on the bed, glass side walls, screen-space refraction with
    // fallback, Beer-Lambert absorption, Fresnel sky reflection and sun glint. Drawn in the transparent pass like the
    // engine's onTransparent hook: queue 3100 (set by RiverWaterSurface), Blend Off (the WGSL returns vec4(c, 1)),
    // ZWrite Off, ZTest Less, Cull Back. No DepthOnly / CivShadow pass: a hook draw, not an engine item.
    //
    // PARAMETERISED FOR REUSE (rainforest reuses this exact shader, rainforest.js:1730-1757 patches WATER_WGSL):
    //   - the flow / bed texture (_RiverData: rg flow xz, b signed depth, a foam source), its grid and the block
    //     footprint come from material vectors, nothing is hard-coded to the river block;
    //   - _RPad is the ripple ring the rainforest patch injects from the uniform's spare vec4:
    //     xy = engine xz of the ring centre, z = start time (engine time), w = amplitude. w = 0 (the river) disables it.
    //   - no keywords, so no extra variants.
    // Uniform names follow the WGSL struct RiverU (river.js:411-422); see RiverWaterSurface.cs for the C# side.
    Properties
    {
        [NoScaleOffset] _RiverData ("Flow data (rg flow xz, b signed depth, a foam source)", 2D) = "black" {}
        _RDims ("Dims (half width, half depth, corner radius, data cell size)", Vector) = (1.15, 1.15, 0.24, 0.011979)
        _RGrid ("Grid (data nx, nz, 1/cell x, 1/cell z)", Vector) = (192, 192, 83.47826, 83.47826)
        _ROrigin ("Origin (centre x, block bottom y, centre z, water level y)", Vector) = (0, 0.012, 0, 0.412)
        _RDeep ("Deep (linear rgb, absorption)", Vector) = (0.026241, 0.262251, 0.47932, 0.9)
        _RShallow ("Shallow (linear rgb, refraction)", Vector) = (0.056128, 0.366253, 0.467784, 1)
        _RFoam ("Foam (linear rgb, caustics)", Vector) = (0.887923, 0.904661, 0.879622, 1.1)
        _RFlow ("Flow (speed multiplier, ripples, foam amount, 0)", Vector) = (1, 1, 1, 0)
        _RPad ("Ripple ring (centre x, centre z, start time, amplitude)", Vector) = (0, 0, -100, 0)
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+100" "IgnoreProjector" = "True" }

        Pass
        {
            Name "RiverWater"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Back
            ZWrite Off
            ZTest Less
            Blend Off

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex RiverVert
            #pragma fragment RiverFrag

            #include "Assets/Shaders/Civilight/Core/Frame.hlsl"
            #include "Assets/Shaders/Civilight/Core/Noise.hlsl"
            #include "Assets/Shaders/Civilight/Core/Env.hlsl"
            #include "Assets/Shaders/Civilight/Core/Brdf.hlsl"
            #include "Assets/Shaders/Civilight/Core/Fog.hlsl"
            #include "Assets/Shaders/Civilight/Core/Shadow.hlsl"
            #include "Assets/Shaders/Civilight/Core/Water.hlsl"

            // WGSL struct RiverU, plus the engine -> Unity world matrix of the biome root (set by RiverWaterSurface).
            CBUFFER_START(UnityPerMaterial)
                float4 _RDims;      // half width, half depth, corner radius, data cell size
                float4 _RGrid;      // data nx, nz, 1/cell x, 1/cell z
                float4 _ROrigin;    // centre x, block bottom y, centre z, water level y
                float4 _RDeep;      // colour kept after 1 unit of water (linear), absorption scale
                float4 _RShallow;   // in-scatter tint, refraction strength
                float4 _RFoam;      // foam colour, caustic strength
                float4 _RFlow;      // flow speed multiplier, ripple strength, foam amount, 0
                float4 _RPad;       // ripple ring: centre xz, start time, amplitude (0 = off)
                float4x4 _REngineToWorld;
            CBUFFER_END

            TEXTURE2D_FLOAT(_RiverData);   // RGBA32F, read with Load only (WGSL textureLoad, unfilterable)

            float4 RiverTexel(int2 i)
            {
                int2 mx = int2((int)_RGrid.x - 1, (int)_RGrid.y - 1);
                return LOAD_TEXTURE2D_LOD(_RiverData, clamp(i, int2(0, 0), mx), 0);
            }

            // WGSL dataAt: bilinear data value at engine-space xz.
            float4 RiverDataAt(float2 p)
            {
                float2 g = (p - _ROrigin.xz + _RDims.xy) * _RGrid.zw - float2(0.5, 0.5);
                float2 fl = floor(g);
                float2 f = g - fl;
                int2 i0 = int2(fl);
                float4 a = RiverTexel(i0);
                float4 b = RiverTexel(i0 + int2(1, 0));
                float4 c = RiverTexel(i0 + int2(0, 1));
                float4 d = RiverTexel(i0 + int2(1, 1));
                return lerp(lerp(a, b, f.x), lerp(c, d, f.x), f.y);
            }

            float RivRippleH(float2 q) { return CivVNoise(q) * 0.65 + CivVNoise(q * 2.3 + float2(4.7, 1.3)) * 0.35; }

            float2 RivRippleGrad(float2 q)
            {
                float e = 0.07;
                float gx = RivRippleH(q + float2(e, 0.0)) - RivRippleH(q - float2(e, 0.0));
                float gz = RivRippleH(q + float2(0.0, e)) - RivRippleH(q - float2(0.0, e));
                return float2(gx, gz) / (2.0 * e);
            }

            // one flow layer: broad isotropic chop + fine ripples stretched along the current (world-space slope)
            float2 RivFlowLayer(float2 p, float2 dir, float k)
            {
                float2 side = float2(-dir.y, dir.x);
                float2 g1 = RivRippleGrad(p * 13.0 + float2(k * 3.1, k * 1.7)) * 13.0;
                float2 q2 = float2(dot(p, dir) * 15.0, dot(p, side) * 40.0) + float2(k * 5.3, k * 2.9);
                float2 gq = RivRippleGrad(q2);
                float2 g2 = dir * (gq.x * 15.0) + side * (gq.y * 40.0);
                return g1 * 0.0055 + g2 * 0.0021;
            }

            // river.js foamTex (not the coast CivFoamTex: static, other frequencies)
            float RivFoamTex(float2 p)
            {
                float a = CivVNoise(p * 38.0);
                float b = CivVNoise(p * 83.0 + float2(2.3, 7.1));
                return a * 0.65 + b * 0.35;
            }

            // river.js caustic (CivCellEdge is shared with the coast; the scales and speeds differ)
            float RivCaustic(float2 p, float t)
            {
                float a = CivCellEdge(p * 7.5, t * 1.1);
                float b = CivCellEdge(p * 10.0 + float2(3.1, 1.7), t * 1.4);
                return exp(-a * 9.0) * 0.6 + exp(-b * 11.0) * 0.4;
            }

            float3 RivToWorldPos(float3 pE) { return mul(_REngineToWorld, float4(pE, 1.0)).xyz; }
            float3 RivToWorldDir(float3 dE) { return mul((float3x3)_REngineToWorld, dE); }

            struct RiverAttributes
            {
                float3 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                float4 color      : COLOR;      // x = top surface, y = glass wall
            };

            struct RiverVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;  // Unity world
                float3 wp         : TEXCOORD1;  // engine space: WGSL v.wp
                float3 nrm        : TEXCOORD2;  // engine-space mesh normal: WGSL v.nrm
                float2 flags      : TEXCOORD3;  // WGSL v.flags = col.xy
            };

            RiverVaryings RiverVert(RiverAttributes i)
            {
                RiverVaryings o;
                float3 ws = TransformObjectToWorld(i.positionOS);
                o.positionWS = ws;
                o.wp = CivToEnginePos(ws);
                o.nrm = CivToEngineDir(TransformObjectToWorldNormal(i.normalOS));
                o.flags = i.color.xy;
                o.positionCS = TransformWorldToHClip(ws);
                return o;
            }

            float4 RiverFrag(RiverVaryings v) : SV_Target
            {
                float t = _CivTime;
                float2 fc = v.positionCS.xy;
                float2 uv = CivWaterUV(v.positionCS);
                bool isWall = v.flags.y > 0.5;
                float4 s = RiverDataAt(v.wp.xz);
                float2 vel = s.xy * _RFlow.x;
                float spd = length(vel);
                float2 dir = spd > 1e-4 ? vel / max(spd, 1e-5) : float2(0.0, 1.0);
                float gap = s.z;

                // two-phase flow map: ripples and foam are advected along the current and cross-faded before they stretch
                float period = 1.1;
                float tp = t / period;
                float ph0 = frac(tp);
                float ph1 = frac(tp + 0.5);
                float w0 = 1.0 - abs(2.0 * ph0 - 1.0);
                float w1 = 1.0 - w0;
                float2 p0 = v.wp.xz - vel * (ph0 * period);
                float2 p1 = v.wp.xz - vel * (ph1 * period);
                float k0 = floor(tp);
                float k1 = floor(tp + 0.5) + 0.37;

                float3 N = normalize(v.nrm);
                float2 grad = float2(0.0, 0.0);
                if (!isWall)
                {
                    float rs = _RFlow.y * (0.45 + 3.2 * min(spd, 0.4)) * smoothstep(0.0, 0.02, gap);
                    grad = (RivFlowLayer(p0, dir, k0) * w0 + RivFlowLayer(p1, dir, k1) * w1) * rs;
                    // standing ripples just downstream of the stones
                    grad += float2(CivVNoise(v.wp.xz * 60.0 + float2(t * 1.3, 0.0)) - 0.5,
                                   CivVNoise(v.wp.xz * 60.0 + float2(3.7, -t * 1.1)) - 0.5) * 0.12 * s.w;
                    // ripple ring from the spare uniform vec4 (rainforest.js:1752; _RPad.w = 0 in the river)
                    {
                        float2 rd = v.wp.xz - _RPad.xy;
                        float rr = length(rd);
                        float age = t - _RPad.z;
                        if (age > 0.0 && age < 4.0)
                        {
                            float x = (rr - age * 0.16) / 0.05;
                            grad += rd / max(rr, 1e-4) * cos(rr * 110.0 - age * 14.0) * exp(-x * x) * exp(-age * 1.1) * _RPad.w;
                        }
                    }
                    N = normalize(float3(-grad.x, 1.0, -grad.y));
                }
                float3 camE = CivCameraPosEngine();
                float3 Vd = normalize(camE - v.wp);
                float nv = clamp(dot(N, Vd), 1e-3, 1.0);
                float3 NWS = RivToWorldDir(N);

                // thickness behind the surface (scene depth includes terrain, stones, pebbles, bridge)
                float surfD = CivWaterFragEyeDepth(v.positionWS);
                float d0 = CivWaterRawDepth(uv);
                float thick0 = max(CivWaterEyeDepth(d0) - surfD, 0.0);

                // screen-space refraction; fall back when the refracted sample lies in front of the water
                float3 Nv = mul((float3x3)UNITY_MATRIX_V, NWS);
                float kref = _RShallow.w * 0.05 * CivSat(thick0 * 4.0);
                CivWaterRefraction rf = CivWaterRefract(uv, CivWaterRefractOffset(Nv, kref, v.positionWS), surfD, d0);
                float2 ruv = rf.uv;
                float dr = rf.raw;
                float3 fp = CivToEnginePos(CivWaterWorldFromDepth(ruv, dr));
                bool rimOut = any(abs(fp.xz - _ROrigin.xz) > _RDims.xy + float2(0.01, 0.01)) || fp.y < _ROrigin.y - 0.005;
                if (rimOut)
                {
                    ruv = uv; dr = d0;
                    fp = CivToEnginePos(CivWaterWorldFromDepth(uv, d0));
                }
                float3 bg = CivWaterSampleOpaque(ruv);

                // caustics on the bed, bent by the surface slope and drifting with the current, only where the key light reaches
                float wlev = _ROrigin.w;
                float dv = wlev - fp.y;
                float2 lp = fp.xz - _ROrigin.xz;
                bool inFoot = all(abs(lp) < _RDims.xy) && fp.y > _ROrigin.y - 0.01;
                float3 L = normalize(_CivSunDir.xyz);
                if (inFoot && dv > 0.0)
                {
                    float2 cp = fp.xz + L.xz * dv * 0.6 + grad * dv * 3.0 - vel * (ph0 * period) * 0.5;
                    float2 cq = fp.xz + L.xz * dv * 0.6 + grad * dv * 3.0 - vel * (ph1 * period) * 0.5 + float2(0.31, 0.17);
                    float ca = (RivCaustic(cp, t) * w0 + RivCaustic(cq, t) * w1) * exp(-dv * 4.0) * smoothstep(0.0, 0.025, dv);
                    float litK = CivShadow(RivToWorldPos(fp), RivToWorldDir(float3(0.0, 1.0, 0.0)), fc);
                    bg *= 1.0 + ca * _RFoam.w * litK * CivSat(L.y);
                }

                // Beer-Lambert absorption along the path, plus soft in-scatter in the water tint
                float pathL = min(distance(v.wp, fp), 2.5);
                float3 T = CivWaterTransmittance(_RDeep.rgb, _RDeep.w, pathL);
                float sh = CivShadow(v.positionWS, NWS, fc);
                float3 scat = _RShallow.rgb * _RDeep.rgb * (CivIrradiance(float3(0.0, 1.0, 0.0)) * 0.12 + _CivSunColor.rgb * 0.02 * lerp(0.4, 1.0, sh));
                float3 body = bg * T + scat * (float3(1.0, 1.0, 1.0) - T);

                // Fresnel sky reflection + key-light glint (GGX a = 0.1², not the coast 0.12²)
                const float f0 = 0.02;
                float fr = CivWaterFresnel(nv, f0);
                float3 R = reflect(-Vd, N);
                float3 refl = CivWaterSkyReflection(R);
                float3 H = normalize(L + Vd);
                float nl = CivSat(dot(N, L));
                float nh = CivSat(dot(N, H));
                float vh = CivSat(dot(Vd, H));
                float a = 0.1 * 0.1;
                float3 spec = min(CivD_GGX(nh, a) * CivV_Smith(nv, nl, a) * (f0 + (1.0 - f0) * CivPow5(1.0 - vh)) * _CivSunColor.rgb * nl * sh,
                                  float3(40.0, 40.0, 40.0));
                float3 c = body * (1.0 - fr) + refl * fr + spec;

                if (!isWall)
                {
                    // foam: collars and wakes at the stones, a thin lapping line at the banks; both advected with the current
                    float ft = RivFoamTex(p0) * w0 + RivFoamTex(p1 + float2(0.21, 0.43)) * w1;
                    float lap = 0.5 + 0.5 * sin(t * 1.6 + v.wp.x * 9.0 - v.wp.z * 7.0);
                    float shore = (1.0 - smoothstep(0.0, 0.006 + 0.006 * lap, gap)) * 0.6;
                    float rockF = s.w * _RFlow.z;
                    float foam = CivSat(max(shore * (0.4 + 0.6 * ft), smoothstep(0.35, 0.8, rockF * (0.55 + 0.75 * ft))));
                    float3 foamCol = _RFoam.rgb * (CivIrradiance(N) * 0.9 + _CivSunColor.rgb * nl * sh * 0.3);
                    c = lerp(c, foamCol, foam * 0.85);
                    // soften the contact line with the bank
                    c = lerp(CivWaterSampleOpaque(uv), c, smoothstep(0.0, 0.005, gap));
                }
                return float4(CivFogMix(c, v.wp), 1.0);
            }
            ENDHLSL
        }
    }
}
