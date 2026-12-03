Shader "Civilight/CoastWater"
{
    // The coast-family sea (scenes/coast.js WATER_WGSL vs_water / fs_water :408-543): sea top + glass walls of one mesh
    // (COLOR_0.x = 1 top surface, COLOR_0.y = 1 wall), sim + swell displacement in the vertex stage from the CPU sim
    // texture, screen-space refraction with fallback, Voronoi caustics on the bed, Beer-Lambert absorption, Fresnel sky
    // reflection, sun glint, foam. Drawn in the transparent pass like the engine's onTransparent hook:
    // queue 3100 (set by CoastWaterSurface), Blend Off (the WGSL returns vec4(c, 1)), ZWrite Off, ZTest Less, Cull Back.
    //
    // Reused by island / glacier / basalt / ruinsF through three fragment keywords (the JS patches of WATER_WGSL):
    //   RIM_TIR   island.js:30-56 / ruins.js:1596  side mirror (total internal reflection march) instead of the rim fallback
    //   NV_SLOPE  island.js:60 / glacier.js:33     refraction offset from the wave slope only (N - up on the top surface)
    //   FOAM_SOFT ruins.js:1626                    foam * 0.22 instead of * 0.85 (still flood water)
    // multi_compile_local (not shader_feature): materials are created at runtime, so all 8 variants must ship.
    // No DepthOnly / CivShadow pass: the water is a hook draw, not an engine item (no depth write, no shadow).
    Properties
    {
        [NoScaleOffset] _CoastSim ("Sim (r height, g foam, b signed bed, a inside)", 2D) = "black" {}
        _WDims ("Dims (half width, half depth, corner radius, cell)", Vector) = (1.15, 1.15, 0.24, 0.0205357)
        _WGrid ("Grid (nx, nz, 1/dx, 1/dz)", Vector) = (112, 112, 48.695652, 48.695652)
        _WOrigin ("Origin (centre x, slab bottom y, centre z, water level y)", Vector) = (0, 0.012, 0, 0.412)
        _WDeep ("Deep (linear rgb, absorption)", Vector) = (0.025187, 0.254152, 0.527115, 0.95)
        _WShallow ("Shallow (linear rgb, refraction)", Vector) = (0.048172, 0.346704, 0.47932, 1)
        _WFoam ("Foam (linear rgb, caustics)", Vector) = (0.887923, 0.904661, 0.879622, 1.1)
        _WSwell ("Swell (dir x, dir z, amplitude, speed)", Vector) = (-0.447214, -0.894427, 0.0035, 1)
        _WDbg ("Debug (view, 0 off)", Vector) = (0, 0, 0, 0)
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+100" "IgnoreProjector" = "True" }

        Pass
        {
            Name "CoastWater"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Back
            ZWrite Off
            ZTest Less
            Blend Off

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex WaterVert
            #pragma fragment WaterFrag
            #pragma multi_compile_local_fragment _ RIM_TIR
            #pragma multi_compile_local_fragment _ NV_SLOPE
            #pragma multi_compile_local_fragment _ FOAM_SOFT

            #include "Assets/Shaders/Civilight/Core/Frame.hlsl"
            #include "Assets/Shaders/Civilight/Core/Noise.hlsl"
            #include "Assets/Shaders/Civilight/Core/Env.hlsl"
            #include "Assets/Shaders/Civilight/Core/Brdf.hlsl"
            #include "Assets/Shaders/Civilight/Core/Fog.hlsl"
            #include "Assets/Shaders/Civilight/Core/Shadow.hlsl"
            #include "Assets/Shaders/Civilight/Core/Water.hlsl"

            // WGSL struct WaterU (coast.js:325-334), plus the engine -> Unity world matrix of the biome root
            // (inverse of _CivWorldToEngine; set by CoastWaterSurface from CivilightFrame.EngineToWorld).
            CBUFFER_START(UnityPerMaterial)
                float4 _WDims;      // half width, half depth, corner radius, cell size
                float4 _WGrid;      // nx, nz, 1/dx, 1/dz
                float4 _WOrigin;    // centre x, slab bottom y, centre z, water level y
                float4 _WDeep;      // colour kept after 1 unit of water (linear), absorption scale
                float4 _WShallow;   // in-scatter tint, refraction strength
                float4 _WFoam;      // foam colour, caustic strength
                float4 _WSwell;     // travel dir x, dir z, amplitude, speed
                float4 _WDbg;       // x: debug view (0 off)
                float4x4 _WEngineToWorld;
            CBUFFER_END

            TEXTURE2D_FLOAT(_CoastSim);   // RGBA32F, nx x nz, read with Load only (WGSL textureLoad, unfilterable)

            float4 SimTexel(int2 i)
            {
                int2 mx = int2((int)_WGrid.x - 1, (int)_WGrid.y - 1);
                return LOAD_TEXTURE2D_LOD(_CoastSim, clamp(i, int2(0, 0), mx), 0);
            }

            // Bilinear sim value at engine-space xz.
            float4 SimAt(float2 p)
            {
                float2 g = (p - _WOrigin.xz + _WDims.xy) * _WGrid.zw - float2(0.5, 0.5);
                float2 fl = floor(g);
                float2 f = g - fl;
                int2 i0 = int2(fl);
                float4 a = SimTexel(i0);
                float4 b = SimTexel(i0 + int2(1, 0));
                float4 c = SimTexel(i0 + int2(0, 1));
                float4 d = SimTexel(i0 + int2(1, 1));
                return lerp(lerp(a, b, f.x), lerp(c, d, f.x), f.y);
            }

            float3 EngineToWorldPos(float3 pE) { return mul(_WEngineToWorld, float4(pE, 1.0)).xyz; }
            float3 EngineToWorldDir(float3 dE) { return mul((float3x3)_WEngineToWorld, dE); }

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
                    float4 s = SimAt(w.xz);
                    float3 sw = CivSwellAt(w.xz, _CivTime, _WSwell);
                    w.y = _WOrigin.w + s.x + sw.x * CivSat(s.z * 6.0);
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
                float4 s = SimAt(v.wp.xz);
                float swA = CivSat(s.z * 6.0);

                // normal: sim slope + swell + fine capillary detail (top), outward (walls)
                float3 N = normalize(v.nrm);
                if (!isWall)
                {
                    float e = _WDims.w;
                    float hx = SimAt(v.wp.xz + float2(e, 0.0)).x - SimAt(v.wp.xz - float2(e, 0.0)).x;
                    float hz = SimAt(v.wp.xz + float2(0.0, e)).x - SimAt(v.wp.xz - float2(0.0, e)).x;
                    float3 sw = CivSwellAt(v.wp.xz, t, _WSwell);
                    float2 g = float2(hx, hz) / (2.0 * e) + sw.yz * swA;
                    float2 rp = v.wp.xz * 55.0;
                    float2 cap = float2(CivVNoise(rp + float2(t * 0.9, t * 0.4)),
                                        CivVNoise(rp * 1.3 + float2(5.2 - t * 0.3, 1.7 - t * 1.0))) - float2(0.5, 0.5);
                    g += cap * 0.07 * swA;
                    N = normalize(float3(-g.x, 1.0, -g.y));
                }
                float3 camE = CivCameraPosEngine();
                float3 Vd = normalize(camE - v.wp);
                float nv = clamp(dot(N, Vd), 1e-3, 1.0);
                float3 NWS = EngineToWorldDir(N);

                // thickness behind the surface (scene depth includes terrain, rocks, pier)
                float surfD = CivWaterFragEyeDepth(v.positionWS);
                float d0 = CivWaterRawDepth(uv);
                float thick0 = max(CivWaterEyeDepth(d0) - surfD, 0.0);

                // screen-space refraction; fall back when the refracted sample lies in front of the water
            #if defined(NV_SLOPE)
                float3 NrefE = isWall ? N : N - float3(0.0, 1.0, 0.0);
            #else
                float3 NrefE = N;
            #endif
                float3 Nv = mul((float3x3)UNITY_MATRIX_V, EngineToWorldDir(NrefE));
                float kref = _WShallow.w * 0.05 * CivSat(thick0 * 3.0);
                CivWaterRefraction rf = CivWaterRefract(uv, CivWaterRefractOffset(Nv, kref, v.positionWS), surfD, d0);
                float2 ruv = rf.uv;
                float dr = rf.raw;
                // world position of the floor seen through the water; a refracted sample that left the block
                // (dark floor / background beyond the rim) falls back to the straight-through sample
                float3 fp = CivToEnginePos(CivWaterWorldFromDepth(ruv, dr));
                bool rimOut = any(abs(fp.xz - _WOrigin.xz) > _WDims.xy + float2(0.01, 0.01)) || fp.y < _WOrigin.y - 0.005;
                if (rimOut)
                {
                    ruv = uv; dr = d0;
                    fp = CivToEnginePos(CivWaterWorldFromDepth(uv, d0));
            #if defined(RIM_TIR)
                    // island.js RIM_TIR: follow the refracted ray, mirror it off the glass sides, sample the bed where it lands
                    bool out2 = any(abs(fp.xz - _WOrigin.xz) > _WDims.xy + float2(0.01, 0.01)) || fp.y < _WOrigin.y - 0.005;
                    if (out2 && !isWall)
                    {
                        float3 tirD = refract(-Vd, N, 0.752);
                        if (dot(tirD, tirD) < 0.25) { tirD = -Vd; }
                        float3 tirP = v.wp;
                        float2 hb = _WDims.xy - float2(0.006, 0.006);
                        float2 o2 = _WOrigin.xz;
                        [loop] for (int ti = 0; ti < 56; ti++)
                        {
                            tirP += tirD * 0.014;
                            float2 lp = tirP.xz - o2;
                            if (lp.x > hb.x) { tirP.x = o2.x + 2.0 * hb.x - lp.x; tirD.x = -abs(tirD.x); }
                            if (lp.x < -hb.x) { tirP.x = o2.x - 2.0 * hb.x - lp.x; tirD.x = abs(tirD.x); }
                            if (lp.y > hb.y) { tirP.z = o2.y + 2.0 * hb.y - lp.y; tirD.z = -abs(tirD.z); }
                            if (lp.y < -hb.y) { tirP.z = o2.y - 2.0 * hb.y - lp.y; tirD.z = abs(tirD.z); }
                            float bedY = _WOrigin.w - SimAt(tirP.xz).z;
                            if (tirP.y <= bedY) { tirP.y = bedY; break; }
                        }
                        ruv = saturate(CivWaterScreenUV(EngineToWorldPos(tirP)));
                        fp = tirP;
                    }
            #endif
                }
                float3 bg = CivWaterSampleOpaque(ruv);

                // caustics on the sea floor, bent by the live surface slope, only where the key light reaches
                float wlev = _WOrigin.w;
                float dv = wlev - fp.y;
                float2 lp0 = fp.xz - _WOrigin.xz;
                bool inFoot = all(abs(lp0) < _WDims.xy) && fp.y > _WOrigin.y - 0.01;
                float3 L = normalize(_CivSunDir.xyz);
                if (inFoot && dv > 0.0)
                {
                    float ce = _WDims.w * 2.0;
                    float2 bend = float2(SimAt(fp.xz + float2(ce, 0.0)).x - SimAt(fp.xz - float2(ce, 0.0)).x,
                                         SimAt(fp.xz + float2(0.0, ce)).x - SimAt(fp.xz - float2(0.0, ce)).x) / (2.0 * ce);
                    float2 cp = fp.xz + L.xz * dv * 0.6 + bend * dv * 2.0;
                    float ca = CivCaustic(cp, t) * exp(-dv * 3.0) * smoothstep(0.0, 0.03, dv);
                    float lit = CivShadow(EngineToWorldPos(fp), EngineToWorldDir(float3(0.0, 1.0, 0.0)), fc);
                    bg *= 1.0 + ca * _WFoam.w * lit * CivSat(L.y);
                }

                // Beer-Lambert absorption along the path, plus soft in-scatter in the water tint
                float pathL = min(distance(v.wp, fp), 2.5);
                float3 T = CivWaterTransmittance(_WDeep.rgb, _WDeep.w, pathL);
                float sh = CivShadow(v.positionWS, NWS, fc);
                // in-scatter: small and tinted (deep water reads cold blue, never grey or milky)
                float3 scat = _WShallow.rgb * _WDeep.rgb * (CivIrradiance(float3(0.0, 1.0, 0.0)) * 0.12 + _CivSunColor.rgb * 0.02 * lerp(0.4, 1.0, sh));
                float3 body = bg * T + scat * (float3(1.0, 1.0, 1.0) - T);

                // Fresnel sky reflection + key-light glint
                const float f0 = 0.02;
                float fr = CivWaterFresnel(nv, f0);
                float3 R = reflect(-Vd, N);
                float3 refl = CivWaterSkyReflection(R);
                float nl = CivSat(dot(N, L));
                float3 spec = CivWaterSunGlint(N, Vd, L, nv, sh, f0);
                float3 c = body * (1.0 - fr) + refl * fr + spec;

                if (!isWall)
                {
                    // foam: crests / breaking (sim) and a lapping band along the shallows
                    float gap = s.z + s.x;
                    float lap = 0.5 + 0.5 * sin(t * 1.4 - s.z * 60.0);
                    float shore = 1.0 - smoothstep(0.0, 0.018 + 0.02 * lap, gap);
                    float ft = CivFoamTex(v.wp.xz, t);
                    float crest = CivSat(s.y);
                    float foam = CivSat(max(shore * (0.5 + 0.6 * ft), crest * smoothstep(0.3, 0.75, ft + crest * 0.4)));
                    float3 foamCol = _WFoam.rgb * (CivIrradiance(N) * 0.9 + _CivSunColor.rgb * nl * sh * 0.3);
            #if defined(FOAM_SOFT)
                    c = lerp(c, foamCol, foam * 0.22);
            #else
                    c = lerp(c, foamCol, foam * 0.85);
            #endif
                    // soften the contact line with the sand
                    c = lerp(CivWaterSampleOpaque(uv), c, smoothstep(0.0, 0.006, gap));
                }
                int dk = (int)(_WDbg.x + 0.5);
                if (dk > 0)
                {
                    float3 probe = c;
                    if (dk == 2) { probe = bg; } else if (dk == 3) { probe = fp; } else if (dk == 4) { probe = T; }
                    else if (dk == 5) { probe = refl; } else if (dk == 6) { probe = spec; } else if (dk == 7) { probe = scat; }
                    else if (dk == 8) { probe = N; } else if (dk == 9) { probe = float3(sh, fr, nv); }
                    if (CivBad3(probe)) { return float4(4.0, 0.0, 4.0, 1.0); }
                    return float4(0.0, 0.02, 0.0, 1.0);
                }
                return float4(CivFogMix(c, v.wp), 1.0);
            }
            ENDHLSL
        }
    }
}
