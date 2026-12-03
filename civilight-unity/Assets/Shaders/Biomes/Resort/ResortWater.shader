Shader "Civilight/ResortWater"
{
    // The resort sea + infinity pool (scenes/resort.js WATER_WGSL vs_rwater / fs_rwater :383-518) in ONE shader and ONE
    // mesh (glb custom:water): sea top, glass sides and the pool surface, told apart by COLOR_0.x
    // (0 sea top, 1 sea glass side, 2 pool top; COLOR_0.y = still-water depth above the bed for the sea).
    // Sea: swell displacement (sealed to the glass by rwEdgeFade), screen-space refraction with fallback, floor caustics,
    // Beer-Lambert, Fresnel sky, key-light glint, calm lapping shoreline. Pool: fine wind ripples, mosaic tile grout and
    // per-tile shade on the floor and walls seen through the water, stronger caustics, pool colour.
    // Drawn like the engine's onTransparent hook: queue 3100 (set by ResortBiome), Blend Off (the WGSL returns
    // vec4(c, 1)), ZWrite Off, ZTest Less, Cull Back. No DepthOnly / CivShadow pass (hook draw: no depth, no shadow).
    Properties
    {
        _RDims ("Dims (half width, half depth, corner radius, pool tile)", Vector) = (1.15, 1.15, 0.24, 0.034)
        _ROrigin ("Origin (centre x, block bottom y, centre z, sea level y)", Vector) = (0, 0.012, 0, 0.352)
        _RPool ("Pool rect (x0, z0, x1, z1)", Vector) = (-0.618125, -0.474375, 0.20125, -0.215625)
        _RPoolY ("Pool (water y, floor y, 0, 0)", Vector) = (0.51, 0.442, 0, 0)
        _RDeep ("Sea deep (linear rgb, absorption)", Vector) = (0.025187, 0.254152, 0.527115, 1.9)
        _RShallow ("Shallow (linear rgb, refraction)", Vector) = (0.056128, 0.386429, 0.502886, 1)
        _RPoolC ("Pool colour (linear rgb, absorption)", Vector) = (0.046665, 0.450786, 0.584078, 0.9)
        _RSwell ("Swell (dir x, dir z, amplitude, speed)", Vector) = (-0.447214, -0.894427, 0.0025, 0.8)
        _RFoam ("Foam (linear rgb, caustics)", Vector) = (0.904661, 0.887923, 0.838799, 1.1)
        _RDbg ("Debug (view, 0 off)", Vector) = (0, 0, 0, 0)
    }

    SubShader
    {
        Tags { "RenderType" = "Transparent" "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+100" "IgnoreProjector" = "True" }

        Pass
        {
            Name "ResortWater"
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

            // WGSL struct ResortW (resort.js:384-394), plus the engine -> Unity world matrix of the biome root
            // (inverse of _CivWorldToEngine; set every frame by ResortBiome from CivilightFrame.EngineToWorld).
            CBUFFER_START(UnityPerMaterial)
                float4 _RDims;      // half width, half depth, corner radius, pool tile size
                float4 _ROrigin;    // centre x, block bottom y, centre z, sea level y
                float4 _RPool;      // pool rect x0, z0, x1, z1 (engine space)
                float4 _RPoolY;     // pool water y, pool floor y
                float4 _RDeep;      // sea colour kept after 1 unit (linear), absorption scale
                float4 _RShallow;   // in-scatter tint, refraction strength
                float4 _RPoolC;     // pool colour kept after 1 unit (linear), absorption scale
                float4 _RSwell;     // travel dir x, dir z, amplitude, speed
                float4 _RFoam;      // foam colour, caustic strength
                float4 _RDbg;       // x: debug view (0 off)
                float4x4 _REngineToWorld;
            CBUFFER_END

            float3 EngineToWorldPos(float3 pE) { return mul(_REngineToWorld, float4(pE, 1.0)).xyz; }
            float3 EngineToWorldDir(float3 dE) { return mul((float3x3)_REngineToWorld, dE); }

            // rwFoamTex (resort.js:437-441): the resort scrolls its foam at 0.3 / 0.22, not the coast's 0.35 / 0.25.
            float RwFoamTex(float2 p, float t)
            {
                float a = CivVNoise(p * 34.0 + float2(t * 0.3, -t * 0.18));
                float b = CivVNoise(p * 71.0 - float2(t * 0.22, t * 0.35));
                return a * 0.65 + b * 0.35;
            }

            // rwCaustic (resort.js:461-465): same Voronoi edges as the coast, slower clocks (0.8 / 1.1).
            float RwCaustic(float2 p, float t)
            {
                float a = CivCellEdge(p * 7.0, t * 0.8);
                float b = CivCellEdge(p * 9.5 + float2(3.1, 1.7), t * 1.1);
                return exp(-a * 9.0) * 0.6 + exp(-b * 11.0) * 0.4;
            }

            // rwEdgeFade (resort.js:468-473): 0 at the block's rounded-square rim, 1 a little inside.
            float RwEdgeFade(float2 pw)
            {
                float r = _RDims.z;
                float2 q = abs(pw - _ROrigin.xz) - (_RDims.xy - float2(r, r));
                float sd = length(max(q, float2(0.0, 0.0))) + min(max(q.x, q.y), 0.0) - r;
                return smoothstep(0.0, 0.06, -sd);
            }

            struct WaterAttributes
            {
                float3 positionOS : POSITION;
                float3 normalOS   : NORMAL;
                float4 color      : COLOR;      // x = kind (0 sea top, 1 glass side, 2 pool top), y = still-water depth
            };

            struct WaterVaryings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;  // Unity world (displaced)
                float3 wp         : TEXCOORD1;  // engine space (displaced): WGSL v.wp
                float3 nrm        : TEXCOORD2;  // engine-space mesh normal: WGSL v.nrm
                float2 flags      : TEXCOORD3;  // WGSL v.flags = col.xy (x already resolved to the kind)
            };

            WaterVaryings WaterVert(WaterAttributes i)
            {
                WaterVaryings o;
                float3 ws = TransformObjectToWorld(i.positionOS);
                float3 w = CivToEnginePos(ws);
                float kind = i.color.x;
                // The pool surface is the only geometry at the pool water level. Resolving it from the height keeps
                // the pool a pool even if the importer clamps the vertex colour (kind 2) to 1.
                if (abs(w.y - _RPoolY.x) < 0.0015) kind = 2.0;
                if (kind < 0.5)
                {
                    float3 sw = CivSwellAt(w.xz, _CivTime, _RSwell);
                    w.y = _ROrigin.w + sw.x * CivSat(i.color.y * 8.0) * RwEdgeFade(w.xz);
                    ws = EngineToWorldPos(w);
                }
                o.positionWS = ws;
                o.wp = w;
                o.nrm = CivToEngineDir(TransformObjectToWorldNormal(i.normalOS));
                o.flags = float2(kind, i.color.y);
                o.positionCS = TransformWorldToHClip(ws);
                return o;
            }

            float4 WaterFrag(WaterVaryings v) : SV_Target
            {
                float t = _CivTime;
                float2 fc = v.positionCS.xy;
                float2 uv = CivWaterUV(v.positionCS);
                int kind = (int)(v.flags.x + 0.5);
                bool isWall = kind == 1;
                bool isPool = kind == 2;
                float gap = v.flags.y;              // still-water depth above the bed at this point (sea)
                float swA = CivSat(gap * 8.0);

                // normal: swell + capillary ripples (sea), fine wind ripples (pool), outward (glass sides)
                float3 N = normalize(v.nrm);
                if (!isWall)
                {
                    float2 g = float2(0.0, 0.0);
                    if (isPool)
                    {
                        float2 rp = v.wp.xz * 70.0;
                        g = (float2(CivVNoise(rp + float2(t * 0.6, t * 0.25)),
                                    CivVNoise(rp * 1.4 + float2(3.1 - t * 0.3, 7.7 + t * 0.5))) - float2(0.5, 0.5)) * 0.05;
                    }
                    else
                    {
                        float3 sw = CivSwellAt(v.wp.xz, t, _RSwell);
                        g = sw.yz * swA * RwEdgeFade(v.wp.xz);
                        float2 rp = v.wp.xz * 55.0;
                        g += (float2(CivVNoise(rp + float2(t * 0.9, t * 0.4)),
                                     CivVNoise(rp * 1.3 + float2(5.2 - t * 0.3, 1.7 - t * 1.0))) - float2(0.5, 0.5)) * 0.06 * swA;
                    }
                    N = normalize(float3(-g.x, 1.0, -g.y));
                }
                float3 camE = CivCameraPosEngine();
                float3 Vd = normalize(camE - v.wp);
                float nv = clamp(dot(N, Vd), 1e-3, 1.0);
                float3 NWS = EngineToWorldDir(N);

                // thickness behind the surface (scene depth holds terrain, basin, props)
                float surfD = CivWaterFragEyeDepth(v.positionWS);
                float d0 = CivWaterRawDepth(uv);
                float thick0 = max(CivWaterEyeDepth(d0) - surfD, 0.0);

                // screen-space refraction; fall back when the refracted sample is in front of the water or left the water body
                float3 Nv = mul((float3x3)UNITY_MATRIX_V, NWS);
                float kref = _RShallow.w * 0.05 * CivSat(thick0 * 3.0);
                CivWaterRefraction rf = CivWaterRefract(uv, CivWaterRefractOffset(Nv, kref, v.positionWS), surfD, d0);
                float2 ruv = rf.uv;
                float dr = rf.raw;
                float3 fp = CivToEnginePos(CivWaterWorldFromDepth(ruv, dr));
                float wlev = isPool ? _RPoolY.x : _ROrigin.w;
                bool escaped = any(abs(fp.xz - _ROrigin.xz) > _RDims.xy + float2(0.01, 0.01)) || fp.y < _ROrigin.y - 0.005;
                if (isPool)
                {
                    escaped = escaped || any(fp.xz < _RPool.xy - float2(0.004, 0.004)) || any(fp.xz > _RPool.zw + float2(0.004, 0.004)) || fp.y > wlev;
                }
                if (escaped)
                {
                    ruv = uv; dr = d0;
                    fp = CivToEnginePos(CivWaterWorldFromDepth(uv, d0));
                }
                float3 bg = CivWaterSampleOpaque(ruv);

                // pool: mosaic tile grout and per-tile shade on the floor and walls seen through the water
                bool inPool = all(fp.xz > _RPool.xy - float2(0.004, 0.004)) && all(fp.xz < _RPool.zw + float2(0.004, 0.004));
                if (isPool && inPool)
                {
                    float tile = _RDims.w;
                    float3 q = fp - float3(_RPool.x, _RPoolY.y, _RPool.y);
                    bool onFloor = fp.y < _RPoolY.y + 0.003;
                    bool onWX = min(abs(fp.x - _RPool.x), abs(fp.x - _RPool.z)) < 0.003;
                    bool onWZ = min(abs(fp.z - _RPool.y), abs(fp.z - _RPool.w)) < 0.003;
                    float3 tq = abs(frac(q / tile + float3(0.5, 0.5, 0.5)) - float3(0.5, 0.5, 0.5)) * tile;
                    float dl = 1.0;
                    if (!onWX) { dl = min(dl, tq.x); }
                    if (!onFloor) { dl = min(dl, tq.y); }
                    if (!onWZ) { dl = min(dl, tq.z); }
                    float grout = 1.0 - smoothstep(0.0009, 0.0024, dl);
                    float3 cid = floor(q / tile);
                    float tv = CivHash21(cid.xz + float2(cid.y * 7.31, cid.y * 3.17));
                    bg *= (1.0 - 0.3 * grout) * (0.965 + 0.07 * tv);
                }

                // caustics on the floor, only where the key light reaches
                float3 L = normalize(_CivSunDir.xyz);
                float dv = wlev - fp.y;
                bool lit = all(abs(fp.xz - _ROrigin.xz) < _RDims.xy) && fp.y > _ROrigin.y - 0.01;
                if (isPool) { lit = inPool; }
                if (lit && dv > 0.0)
                {
                    float2 cp = fp.xz + L.xz * dv * 0.6;
                    float ca = RwCaustic(cp * (isPool ? 1.6 : 1.0), t) * smoothstep(0.0, 0.02, dv);
                    if (!isPool) { ca *= exp(-dv * 3.0); }
                    float shF = CivShadow(EngineToWorldPos(fp), EngineToWorldDir(float3(0.0, 1.0, 0.0)), fc);
                    bg *= 1.0 + ca * _RFoam.w * shF * CivSat(L.y) * (isPool ? 1.5 : 1.0);
                }

                // Beer-Lambert absorption along the path, plus a small tinted in-scatter (clear, never milky)
                float pathL = min(distance(v.wp, fp), 2.5);
                float4 dc = isPool ? _RPoolC : _RDeep;
                float3 T = CivWaterTransmittance(dc.rgb, dc.w, pathL);
                float sh = CivShadow(v.positionWS, NWS, fc);
                float3 scat = _RShallow.rgb * dc.rgb * (CivIrradiance(float3(0.0, 1.0, 0.0)) * 0.12 + _CivSunColor.rgb * 0.02 * lerp(0.4, 1.0, sh));
                float3 body = bg * T + scat * (float3(1.0, 1.0, 1.0) - T);

                // Fresnel sky reflection + key-light glint (warm, low sun)
                const float f0 = 0.02;
                float fr = CivWaterFresnel(nv, f0);
                float3 R = reflect(-Vd, N);
                float3 refl = CivWaterSkyReflection(R);
                float nl = CivSat(dot(N, L));
                float3 spec = CivWaterSunGlint(N, Vd, L, nv, sh, f0);
                float3 c = body * (1.0 - fr) + refl * fr + spec;

                if (kind == 0)
                {
                    // calm lapping line along the beach
                    float lap = 0.5 + 0.5 * sin(t * 1.1 - gap * 70.0);
                    float shore = 1.0 - smoothstep(0.0, 0.010 + 0.012 * lap, gap);
                    float ft = RwFoamTex(v.wp.xz, t);
                    float foam = CivSat(shore * (0.45 + 0.55 * ft)) * 0.8;
                    float3 foamCol = _RFoam.rgb * (CivIrradiance(N) * 0.9 + _CivSunColor.rgb * nl * sh * 0.3);
                    c = lerp(c, foamCol, foam);
                    c = lerp(CivWaterSampleOpaque(uv), c, smoothstep(0.0, 0.004, gap));
                }
                if (isWall)
                {
                    // crisp waterline on the glass side
                    float rim = 1.0 - smoothstep(0.0, 0.004, _ROrigin.w - v.wp.y);
                    c += rim * (CivEnvColor(float3(0.0, 1.0, 0.0), 0.3, 1.0) * 0.22 * _CivAmbient.w + _CivSunColor.rgb * 0.04);
                }
                int dk = (int)(_RDbg.x + 0.5);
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
