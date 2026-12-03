Shader "Civilight/DesertSand"
{
    // The granular sand of desert-gold.js (SAND_WGSL vs_sand / fs_sand :315-460, COMMON_WGSL :278-313), also used by
    // desert-black.js with its own uniform (black volcanic grains: dims/wind/tint/sss/haze/misc/surf come from the
    // sidecar block, so one shader serves both): world-anchored screen-sized grains crossfaded between power-of-two cells,
    // drifting wind ripples with defects, slip-face streaks, dry sheen + opposition surge, subsurface at the terminator
    // and through crests, mirror-facet grain glints, optional coloured grazing sheen. Drawn in the opaque pass (the web's
    // onOpaque draw) on the glb's custom:sand mesh: queue Geometry, ZWrite On, Cull Back.
    // Plus DepthOnly (URP depth copy / prepass). No CivShadow pass: the dune shadows come from the sunk proxy item.
    // No keywords, no UsePass, no Fallback.
    Properties
    {
        _DDims ("Dims (half width, half depth, corner radius, slab bottom y)", Vector) = (1.15, 1.15, 0.24, 0.012)
        _DWind ("Wind (dir x, dir z, ripple cycles per unit, ripple slope)", Vector) = (0.939373, -0.342898, 46, 0.085)
        _DTint ("Glint tint (linear rgb, sparkle)", Vector) = (1, 0.96, 0.9, 1)
        _DSss ("Subsurface (linear rgb, strength)", Vector) = (1, 0.254152, 0.042311, 1)
        _DHaze ("Sheen (linear rgb, unused)", Vector) = (0.791298, 0.467784, 0.201556, 0)
        _DMisc ("Misc (drift, facet blend, grain, sheen strength)", Vector) = (1, 0, 1, 0)
        _DSurf ("Surf (glint share, dry specular, roughness, unused)", Vector) = (0.16, 0.06, 1, 0)
        _DFlipV ("Slip flag stored as 1 - v (glTFast flips v)", Float) = 1
    }

    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        Pass
        {
            Name "CivSand"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Back
            ZWrite On
            ZTest LEqual
            Blend Off

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex SandVert
            #pragma fragment SandFrag

            #include "Assets/Shaders/Biomes/Gold/DesertSandInput.hlsl"
            #include "Assets/Shaders/Civilight/Core/Frame.hlsl"
            #include "Assets/Shaders/Civilight/Core/Noise.hlsl"
            #include "Assets/Shaders/Civilight/Core/Env.hlsl"
            #include "Assets/Shaders/Civilight/Core/Brdf.hlsl"
            #include "Assets/Shaders/Civilight/Core/Lit.hlsl"
            #include "Assets/Shaders/Civilight/Core/Fog.hlsl"
            #include "Assets/Shaders/Civilight/Core/Shadow.hlsl"

            // dgHashI: PCG-style integer hash of a cell (u32 wraparound, the WGSL bitcast<u32>(i32) is asuint).
            float DgHashI(int2 c)
            {
                uint h = asuint(c.x) * 1664525u + asuint(c.y) * 1013904223u + 12345u;
                h = h ^ (h >> 16u);
                h = h * 2246822519u;
                h = h ^ (h >> 13u);
                h = h * 3266489917u;
                h = h ^ (h >> 16u);
                return float(h) * (1.0 / 4294967296.0);
            }

            float DgNoise(float2 p)
            {
                int2 i = int2(floor(p));
                float2 fr = frac(p);
                float2 u = fr * fr * (float2(3.0, 3.0) - 2.0 * fr);
                float a = DgHashI(i);
                float b = DgHashI(i + int2(1, 0));
                float c = DgHashI(i + int2(0, 1));
                float d = DgHashI(i + int2(1, 1));
                return lerp(lerp(a, b, u.x), lerp(c, d, u.x), u.y);
            }

            // one octave of screen-sized grains: world-anchored hash cells whose size stays near px device pixels.
            // returns (speckle -0.5..0.5, slope x, slope z, rare-grain flag -1 dark .. +1 bright)
            float4 DgGrainCell(float2 q, float cs, int seed)
            {
                int2 c = int2(floor(q / cs)) + int2(seed * 7919, seed * 104729);
                float h0 = DgHashI(c);
                float h1 = DgHashI(c + int2(37, 11));
                float h2 = DgHashI(c + int2(5, 83));
                float h3 = DgHashI(c + int2(61, 29));
                float rare = (h3 < 0.07 ? -1.0 : 0.0) + (h3 > 0.955 ? 1.0 : 0.0);
                return float4(h0 - 0.5, h1 - 0.5, h2 - 0.5, rare);
            }

            // Two neighbouring power-of-two cell sizes are crossfaded so nothing pops while the camera zooms.
            float4 DgGrain(float2 q, float fwp, float px, int seed)
            {
                float lf = log2(max(fwp * px, 1e-7));
                float l0 = ceil(lf);
                float t = frac(lf);
                float4 a = DgGrainCell(q, exp2(l0), seed);
                float4 b = DgGrainCell(q, exp2(l0 + 1.0), seed + 3);
                return lerp(a, b, t);
            }

            float DgSoft(float2 q, float fwp, float px, float seed)
            {
                float lf = log2(max(fwp * px, 1e-7));
                float l0 = ceil(lf);
                float t = frac(lf);
                float a = DgNoise(q / exp2(l0) + float2(seed * 17.3, seed * 5.1));
                float b = DgNoise(q / exp2(l0 + 1.0) + float2(seed * 3.7, seed * 11.9));
                return lerp(a, b, t) - 0.5;
            }

            float4 SandFrag(SandVaryings v) : SV_Target
            {
                float2 fc = v.positionCS.xy;
                float3 wp = CivToEnginePos(v.positionWS);
                float2 wd = normalize(_DWind.xy);
                float2 sd = float2(-wd.y, wd.x);
                float2 q = wp.xz;

                // wind ripples: wavelength drifts, lines bend, fork and break off in patches (never a ruled grid)
                float warp = DgNoise(q * 4.0 + float2(3.7, 1.1)) * 1.6 + DgNoise(q * 11.0) * 0.55 + DgNoise(q * 27.0 + float2(1.3, 8.2)) * 0.18;
                float lamv = 1.0 + 0.22 * (DgNoise(q * 1.7 + float2(5.0, 2.0)) - 0.5);
                float ph = dot(q, wd) * _DWind.z * lamv + warp + 0.55 * sin(dot(q, sd) * 6.0 + warp * 1.3);
                // all derivatives first (uniform control flow)
                float fw = fwidth(ph);
                float3 dpx = ddx(wp);
                float3 dpy = ddy(wp);
                // world units per device pixel: geometric mean of the two screen axes (oblique views stay fine-grained)
                float fwp = max(sqrt(length(dpx) * length(dpy)), 1e-6);

                float3 Vd = normalize(CivCameraPosEngine() - wp);
                float3 ngW = normalize(v.normalWS);
                float3 ng = normalize(CivToEngineDir(ngW));
                float crest = CivSat(v.mk.x);
                float slip = CivSat(v.mk.y);
                float3 cx = cross(dpx, dpy);
                float3 nf = cx / max(length(cx), 1e-12);
                nf = dot(nf, ng) < 0.0 ? -nf : nf;
                float3 N = normalize(lerp(ng, nf, crest * _DMisc.y));

                // ripple slope: gentle stoss, steep lee, wrapped smoothly
                float f = frac(ph);
                float dprof = 1.43 - 4.76 * (smoothstep(0.62, 0.72, f) - smoothstep(0.93, 1.0, f));
                float aa = CivSat(1.0 - fw * 3.2);
                float gentle = CivSat((ng.y - 0.62) / 0.26);
                // ripple defects: lines end and restart along the crest direction, whole patches go flat
                float defect = smoothstep(0.18, 0.5, DgNoise(float2(dot(q, sd) * 16.0, floor(ph) * 0.73)));
                float rpatch = smoothstep(0.22, 0.62, DgNoise(q * 2.3 + float2(9.1, 2.3)));
                float rmask = (1.0 - slip) * (1.0 - crest * 0.9) * gentle * (0.25 + 0.75 * rpatch) * (0.35 + 0.65 * defect) * aa;
                float2 rg = wd * (dprof * _DWind.w * rmask);
                N = normalize(N - float3(rg.x, 0.0, rg.y));

                // grains at three screen sizes (~2.5, 6 and 14 device px), world-anchored
                float4 g1 = DgGrain(q, fwp, 1.0, 1);
                float g2 = DgSoft(q, fwp, 2.6, 2.0);
                float g3 = DgSoft(q, fwp, 7.0, 3.0);
                float gs = _DMisc.z;
                // micro relief: every grain tilts the normal a little, so lit sand breaks into speckle
                N = normalize(N + float3(g1.y, 0.0, g1.z) * (0.26 * gs) + float3(g2, 0.0, -g2) * (0.1 * gs));

                // albedo: baked dune colour, then grain speckle, odd dark (lithic) and bright (quartz) grains,
                // windward faces a touch paler, troughs and ripple crests coarser/darker, grain-flow streaks down slip faces
                float windward = CivSat(dot(normalize(ng.xz + float2(1e-5, 1e-5)), -wd)) * CivSat((1.0 - ng.y) * 6.0);
                float ripAlb = (smoothstep(0.55, 0.7, f) - smoothstep(0.85, 1.0, f)) * rmask;
                float streak = (DgNoise(float2(dot(q, sd) * 70.0, dot(q, wd) * 6.0)) - 0.5) * 0.05 * slip;
                float alb = 1.0 + gs * (g1.x * 0.08 + g2 * 0.06 + g3 * 0.05) + streak + windward * 0.035 - ripAlb * 0.045;
                alb += gs * ((g1.w < -0.5 ? -0.16 : 0.0) + (g1.w > 0.5 ? 0.12 : 0.0));
                float3 albedo = v.alb * max(alb, 0.2);

                float sh = CivShadow(v.positionWS, ngW, fc);
                CivSurf s;
                // dry matte grains: almost no smooth specular lobe (that is what made it read as clay/plastic)
                s.base = albedo; s.rough = _DSurf.z; s.metal = 0.0; s.cc = 0.0; s.ccr = 0.1; s.spec = _DSurf.y;
                float3 c = CivShadeLit(wp, N, Vd, s, sh);

                float3 L = normalize(_CivSunDir.xyz);
                float nl = dot(N, L);
                float nv = CivSat(dot(N, Vd));
                // dry sheen: a soft, broad brightening toward grazing view (fuzzy, like a velvet lobe), not a highlight
                float graze = pow(1.0 - nv, 3.0) * CivSat(nl + 0.25) * lerp(0.25, 1.0, sh);
                // backscatter: rough grains brighten when the view lines up with the sun (opposition surge)
                float backS = pow(CivSat(dot(Vd, L)), 5.0) * CivSat(nl) * sh;
                c += lerp(albedo, dot(albedo, float3(0.33, 0.33, 0.33)).xxx * 1.4, 0.35) * _CivSunColor.rgb * (graze * 0.11 + backS * 0.12);

                // subsurface: warm light carried through the grains around the terminator and through thin crests
                float wrapT = CivSat((nl + 0.45) / 1.45) - CivSat(nl);
                float backL = pow(CivSat(dot(-Vd, L)), 4.0);
                c += _DSss.rgb * albedo * _CivSunColor.rgb * _DSss.w * (wrapT * 0.16 * lerp(0.35, 1.0, sh) + backL * crest * 0.35 * lerp(0.45, 1.0, sh));

                // grain glints: one mirror-facet grain in a share of screen-sized cells flashes when its facet
                // reflects the sun into the eye; cells are world-anchored so glints crawl and flicker as the camera moves
                float3 Hh = normalize(L + Vd);
                float gl = 0.0;
                [unroll] for (int k = 0; k < 2; k++)
                {
                    float px = k == 1 ? 3.6 : 2.2;
                    float lf = log2(max(fwp * px, 1e-7));
                    float cs = exp2(ceil(lf));
                    float2 gq = q / cs + float2(k * 0.37, k * 0.71);
                    int2 cell = int2(floor(gq)) + int2(k * 4099, 0);
                    float onCell = step(DgHashI(cell + int2(3, 7)), _DSurf.x);
                    float3 jit = float3(DgHashI(cell + int2(17, 59)), DgHashI(cell + int2(91, 23)), DgHashI(cell + int2(41, 5))) - float3(0.5, 0.5, 0.5);
                    float3 mn = normalize(ng + jit * float3(1.3, 0.6, 1.3));
                    float am = CivSat(dot(mn, Hh));
                    float spk = smoothstep(0.975, 0.999, am);
                    float2 o = float2(0.25, 0.25) + 0.5 * float2(DgHashI(cell + int2(7, 3)), DgHashI(cell + int2(29, 13)));
                    float2 d = frac(gq) - o;
                    float rad = 0.2;
                    gl += onCell * spk * exp(-dot(d, d) / (rad * rad)) * (k == 1 ? 0.6 : 1.0);
                }
                c += _CivSunColor.rgb * _DTint.rgb * gl * CivSat(nl * 3.0) * sh * _DTint.w * 1.4;
                // optional coloured grazing sheen (glassy volcanic grains): a broad lobe toward grazing view, lit side only
                c += _DHaze.rgb * _CivSunColor.rgb * pow(1.0 - nv, 4.0) * CivSat(nl + 0.35) * lerp(0.3, 1.0, sh) * _DMisc.w;

                return float4(CivFogMix(c, wp), 1.0);
            }
            ENDHLSL
        }

        Pass
        {
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            Cull Back
            ZWrite On
            ZTest LEqual
            ColorMask R

            HLSLPROGRAM
            #pragma target 3.5
            #pragma vertex DepthVert
            #pragma fragment DepthFrag
            #include "Assets/Shaders/Biomes/Gold/DesertSandInput.hlsl"

            float4 DepthVert(SandAttributes i) : SV_POSITION
            {
                return TransformObjectToHClip(i.positionOS);
            }

            float DepthFrag(float4 positionCS : SV_POSITION) : SV_Target
            {
                return positionCS.z;
            }
            ENDHLSL
        }
    }
}
