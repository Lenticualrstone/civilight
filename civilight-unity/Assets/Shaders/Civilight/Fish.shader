Shader "Civilight/Fish"
{
    // Instanced schools of fish (aquarium.js / coral-reef.js / alien-ocean.js / ruins.js vs_fish + fs_fish), drawn by
    // Graphics.RenderMeshInstanced from Scripts/Civilight/Shared/Boids/FishRenderer.cs.
    //   - vertex: the web tail-wiggle vertex shader (lp.z += sin(phase - uv.x * 4.5) * tail * uv.x^2), the instance's
    //     heading frame, the alien drifter flap / ribbons. Everything runs in ENGINE space; the result is mirrored to
    //     Unity world with _FishToWorld (= Civilight EngineToWorld of the biome root), so no mirrored mesh is needed.
    //   - fragment: one of four web fragment shaders (_FishStyle 0 aquarium, 1 coral, 2 alien, 3 ruins; a uniform
    //     branch, no keywords) lit with the Civilight BRDF, Civilight shadow maps (receive only) and Civilight fog.
    //   - per-fish data (FishI: p = pos + scale, d = heading + phase, c = colour A * tone + species, e = colour B + body
    //     height) comes as instanced properties (MaterialPropertyBlock vector arrays).
    // Passes: CivForward (UniversalForwardOnly) + DepthOnly. No CivShadow pass: the web fish never cast shadows (no
    // onShadow entry in any of the four scenes). No UsePass, no Fallback. Variants: multi_compile_instancing only.
    Properties
    {
        _FishStyle ("Style (0 aquarium, 1 coral, 2 alien, 3 ruins)", Float) = 0
        _FishTail ("Tail wiggle", Float) = 0.07
        _FishAccent ("Aquarium accent (linear)", Vector) = (0.686, 0.0578, 0.0423, 0)
        _FishGlow ("Alien glow (x glow, w pulse strength)", Vector) = (1, 0, 0, 1)
        _FishPulseCol ("Alien pulse (rgb linear, w speed)", Vector) = (0, 0, 0, 0.5)
    }

    SubShader
    {
        Tags { "RenderType" = "Opaque" "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }

        HLSLINCLUDE
        #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

        // Material scalars (set on the material) and the per-draw globals (set through the property block).
        float  _FishStyle;
        float  _FishTail;
        float4 _FishAccent;
        float4 _FishGlow;          // x glow, w pulse strength
        float4 _FishPulseCol;      // rgb pulse colour (linear), w pulse speed
        float4 _FishPulse[4];      // xyz centre (engine space), w age (< 0 = off)
        float4x4 _FishToWorld;     // engine space (biome root) -> Unity world, includes the X mirror

        UNITY_INSTANCING_BUFFER_START(FishProps)
            UNITY_DEFINE_INSTANCED_PROP(float4, _FishP)   // pos + scale
            UNITY_DEFINE_INSTANCED_PROP(float4, _FishD)   // heading + tail phase
            UNITY_DEFINE_INSTANCED_PROP(float4, _FishC)   // colour A * tone + species
            UNITY_DEFINE_INSTANCED_PROP(float4, _FishE)   // colour B + body height
        UNITY_INSTANCING_BUFFER_END(FishProps)

        struct FishAttr
        {
            float3 positionOS : POSITION;   // mesh local, engine handedness, length ~1, nose +x
            float3 normalOS   : NORMAL;
            float2 uv         : TEXCOORD0;  // x = 0 nose .. 1+ tail
            float3 col        : TEXCOORD1;  // web colour attribute: x fin flag, y glow mask
            UNITY_VERTEX_INPUT_INSTANCE_ID
        };

        struct FishDeformed
        {
            float3 wpE;     // engine-space world position
            float3 wnE;     // engine-space world normal
            float3 lp;      // mesh-local position (undeformed)
            float3 ln;      // mesh-local normal
            float4 ca;      // colour A * tone, species
            float4 cb;      // colour B, body height
            float2 fl;      // fin flag, glow mask
        };

        float FishSat(float x) { return clamp(x, 0.0, 1.0); }

        // engine.js vs_fish of the four scenes.
        FishDeformed FishDeform(FishAttr i)
        {
            float4 P = UNITY_ACCESS_INSTANCED_PROP(FishProps, _FishP);
            float4 D = UNITY_ACCESS_INSTANCED_PROP(FishProps, _FishD);
            float4 C = UNITY_ACCESS_INSTANCED_PROP(FishProps, _FishC);
            float4 Ev = UNITY_ACCESS_INSTANCED_PROP(FishProps, _FishE);
            int sp = (int)(C.w + 0.5);
            float u = i.uv.x;
            float3 pOS = i.positionOS;
            float3 lp = pOS;
            lp.y *= Ev.w;
            bool drifter = (_FishStyle > 1.5 && _FishStyle < 2.5 && sp >= 3);
            if (!drifter)
            {
                float tw = _FishTail * u * u;
                lp.z += sin(D.w - u * 4.5) * tw;
            }
            else
            {
                // drifters: the wide mantle flaps its edges, the ribbons undulate behind
                float flap = sin(D.w - abs(pOS.z) * 7.0) * abs(pOS.z) * 0.3;
                float wave = sin(D.w * 0.8 - u * 4.0) * 0.07 * FishSat(u - 0.5);
                lp.y += flap + wave;
                lp.z += sin(D.w * 0.6 - u * 2.5) * 0.04 * FishSat(u - 0.6) * sign(pOS.z);
            }
            float3 f = normalize(D.xyz);
            float3 sdv = cross(f, float3(0.0, 1.0, 0.0));
            sdv = dot(sdv, sdv) > 1e-6 ? normalize(sdv) : float3(1.0, 0.0, 0.0);
            float3 up = cross(sdv, f);
            FishDeformed o;
            o.wpE = P.xyz + (f * lp.x + up * lp.y + sdv * lp.z) * P.w;
            float3 ln = normalize(float3(i.normalOS.x * Ev.w, i.normalOS.y, i.normalOS.z * Ev.w));
            o.wnE = f * ln.x + up * ln.y + sdv * ln.z;
            o.lp = pOS;
            o.ln = i.normalOS;
            o.ca = C;
            o.cb = Ev;
            o.fl = i.col.xy;
            return o;
        }
        ENDHLSL

        Pass
        {
            Name "CivForward"
            Tags { "LightMode" = "UniversalForwardOnly" }
            Cull Off
            ZWrite On
            ZTest LEqual
            Blend Off

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex FishVert
            #pragma fragment FishFrag
            #pragma multi_compile_instancing
            #pragma instancing_options assumeuniformscaling nolightprobe nolightmap

            #include "Core/Lit.hlsl"
            #include "Core/Fog.hlsl"
            #include "Core/Shadow.hlsl"

            struct FishVary
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;   // Unity world
                float3 wnE        : TEXCOORD1;   // engine-space normal
                float3 lp         : TEXCOORD2;
                float3 ln         : TEXCOORD3;
                float4 ca         : TEXCOORD4;
                float4 cb         : TEXCOORD5;
                float2 fl         : TEXCOORD6;
            };

            FishVary FishVert(FishAttr i)
            {
                UNITY_SETUP_INSTANCE_ID(i);
                FishDeformed d = FishDeform(i);
                FishVary o;
                float3 wU = mul(_FishToWorld, float4(d.wpE, 1.0)).xyz;
                o.positionWS = wU;
                o.positionCS = TransformWorldToHClip(wU);
                o.wnE = d.wnE;
                o.lp = d.lp;
                o.ln = d.ln;
                o.ca = d.ca;
                o.cb = d.cb;
                o.fl = d.fl;
                return o;
            }

            // WGSL smoothstep also accepts edge0 > edge1 (the alien fish use reversed edges): explicit formula.
            float FishSs(float a, float b, float x)
            {
                float t = clamp((x - a) / (b - a), 0.0, 1.0);
                return t * t * (3.0 - 2.0 * t);
            }

            float FishH3(float3 p) { return frac(sin(dot(p, float3(127.1, 311.7, 74.7))) * 43758.5453); }

            // alien-ocean.js alPulse: light from the tap pulses at a point (bright ring at the expanding shell + a
            // fading afterglow inside it).
            float FishPulseAt(float3 wp)
            {
                float acc = 0.0;
                [unroll] for (int i = 0; i < 4; i++)
                {
                    float4 pp = _FishPulse[i];
                    if (pp.w < 0.0) continue;
                    float r = pp.w * _FishPulseCol.w;
                    float d = distance(wp, pp.xyz);
                    float q = (d - r) / 0.08;
                    float ring = exp(-(q * q));
                    float inner = (1.0 - FishSs(0.0, max(r, 0.01), d)) * 0.15;
                    acc += (ring + inner) * exp(-pp.w * 0.5) * FishSs(0.0, 0.08, pp.w);
                }
                return acc * _FishGlow.w;
            }

            float4 FishFrag(FishVary v, FRONT_FACE_TYPE ff : FRONT_FACE_SEMANTIC) : SV_Target
            {
                float2 fc = v.positionCS.xy;
                float3 wp = CivToEnginePos(v.positionWS);
                float3 N = normalize(v.wnE);
                if (!IS_FRONT_VFACE(ff, true, false)) N = -N;
                float3 Vd = normalize(CivCameraPosEngine() - wp);
                float x = v.lp.x;
                float y = v.lp.y;
                float u = 0.5 - x;
                int sp = (int)(v.ca.w + 0.5);
                float3 A = v.ca.rgb;
                float3 B = v.cb.rgb;
                float side = FishSs(0.3, 0.6, abs(v.ln.z));
                float fin = v.fl.x;
                int style = (int)(_FishStyle + 0.5);

                float3 base = A;
                float3 post = float3(0.0, 0.0, 0.0);   // added after the lighting (outside the BRDF)
                float3 em = float3(0.0, 0.0, 0.0);
                float rough = 0.32;
                float cc = 0.6;
                float ccr = 0.12;

                if (style == 0)
                {
                    // aquarium: silver belly, dark back, neon stripe, warm lower rear, dark eye
                    base = lerp(float3(0.62, 0.64, 0.66), float3(0.08, 0.10, 0.12), FishSs(-0.02, 0.08, y));
                    float stripe = (1.0 - FishSs(0.012, 0.026, abs(y - 0.035))) * FishSs(0.1, 0.2, u) * (1.0 - FishSs(0.62, 0.74, u)) * side;
                    float rear = FishSs(0.35, 0.5, u) * (1.0 - FishSs(0.72, 0.8, u)) * (1.0 - FishSs(-0.03, 0.015, y));
                    base = lerp(base, _FishAccent.rgb, rear * 0.9);
                    base = lerp(base, A, stripe);
                    float eye = (1.0 - FishSs(0.016, 0.024, length(float2(x - 0.37, y - 0.022)))) * FishSs(0.4, 0.7, abs(v.ln.z));
                    base = lerp(base, float3(0.01, 0.01, 0.01), eye);
                    if (fin > 0.5)
                    {
                        base = lerp(A * 0.35, float3(0.55, 0.58, 0.6), 0.6);
                        cc = 0.0; rough = 0.5;
                    }
                    post = A * (stripe * 0.35);   // iridescent stripe stays readable in the shade
                }
                else if (style == 1)
                {
                    // coral: chromis / anthias, blue tang, angelfish, parrotfish, clownfish
                    float3 finC = A * 0.8;
                    if (sp == 0)
                    {
                        base = lerp(lerp(A, float3(0.9, 0.9, 0.9), 0.3), A * 0.6, FishSs(-0.04, 0.07, y));
                        float st = (1.0 - FishSs(0.008, 0.016, abs(y + 0.4 * (x - 0.3) - 0.0))) * FishSs(0.08, 0.14, u) * (1.0 - FishSs(0.24, 0.3, u)) * side;
                        base = lerp(base, B, st);
                        finC = lerp(A, B, 0.5);
                    }
                    else if (sp == 1)
                    {
                        base = A;
                        float mark = FishSs(-0.005, 0.02, y - 0.05 * sin(u * 3.0) + 0.02) * (1.0 - FishSs(0.065, 0.09, y)) * FishSs(0.15, 0.25, u) * (1.0 - FishSs(0.7, 0.8, u));
                        base = lerp(base, float3(0.01, 0.012, 0.03), mark * side);
                        base = lerp(base, B, FishSs(0.72, 0.78, u));
                        finC = lerp(A * 0.7, float3(0.02, 0.02, 0.02), 0.4);
                    }
                    else if (sp == 2)
                    {
                        base = lerp(A, B, FishSs(-0.08, 0.1, y + 0.2 * (u - 0.5)));
                        float st = FishSs(0.82, 0.96, sin(u * 46.0 + y * 20.0));
                        base = lerp(base, float3(0.25, 0.65, 1.0), st * 0.6 * side);
                        finC = lerp(B, A, 0.4);
                    }
                    else if (sp == 3)
                    {
                        float sc = frac(u * 26.0 + abs(y) * 12.0);
                        base = lerp(A, B, FishSs(0.75, 0.95, sc) * 0.7);
                        base = lerp(base, B, FishSs(0.0, 0.12, u) * (1.0 - FishSs(0.12, 0.2, u)) * 0.6);
                        finC = lerp(A, B, 0.6);
                    }
                    else
                    {
                        float b1 = abs(u - 0.2);
                        float b2 = abs(u - 0.5);
                        float b3 = abs(u - 0.84);
                        float band = min(b1 - 0.03, min(b2 - 0.04 + 0.015 * y * 10.0, b3 - 0.02));
                        base = A;
                        base = lerp(base, float3(0.02, 0.02, 0.02), (1.0 - FishSs(0.0, 0.008, band)) * side);
                        base = lerp(base, float3(0.95, 0.95, 0.95), (1.0 - FishSs(-0.008, 0.0, band)) * side);
                        finC = A;
                    }
                    float eye = (1.0 - FishSs(0.014, 0.022, length(float2(x - 0.36, y - 0.022)))) * FishSs(0.4, 0.7, abs(v.ln.z));
                    base = lerp(base, float3(0.01, 0.01, 0.01), eye);
                    if (fin > 0.5)
                    {
                        base = finC;
                        cc = 0.0; rough = 0.5;
                    }
                    post = base * 0.12;   // vivid reef colours read through the blue
                }
                else if (style == 2)
                {
                    // alien: kite (0), bulb (1), dart (2), veil drifter (3), abyss drifter (4)
                    if (sp == 0)
                    {
                        base = lerp(A, B, FishSs(0.3, 0.75, u));
                        base = lerp(base, base * 0.35, FishSs(0.08, 0.16, y) * 0.6);
                        float cu = frac(u * 9.0) - 0.5;
                        float dots = (1.0 - FishSs(0.18, 0.3, length(float2(cu, (y + 0.03) * 7.0)))) * step(0.15, u) * step(u, 0.65) * side;
                        em = B * (dots * 1.4);
                        if (v.fl.x > 0.5) { base = lerp(A, float3(1.0, 1.0, 1.0), 0.35); em += B * (v.fl.y * 2.0); }
                    }
                    else if (sp == 1)
                    {
                        float3 q = v.lp * 26.0;
                        float3 cell = floor(q);
                        float3 fq = frac(q) - float3(0.5, 0.5, 0.5);
                        float spot = 1.0 - FishSs(0.22, 0.32, length(fq));
                        base = lerp(A, B * 0.6 + A * 0.4, spot * step(0.4, FishH3(cell)));
                        base = lerp(base, float3(1.0, 0.94, 0.86), FishSs(0.0, -0.18, y) * 0.6);
                        em = B * (v.fl.y * 3.0);
                        if (v.fl.x > 0.5) base = A * 0.8;
                    }
                    else if (sp == 2)
                    {
                        base = lerp(A * 0.45, lerp(A, float3(0.9, 0.9, 0.9), 0.5), FishSs(0.03, -0.05, y));
                        float stripe = (1.0 - FishSs(0.006, 0.014, abs(y - 0.004))) * FishSs(0.08, 0.15, u) * (1.0 - FishSs(0.65, 0.75, u));
                        em = B * (stripe * 1.6 + v.fl.y * 1.2);
                        if (v.fl.x > 0.5) { base = lerp(A, B, 0.4); em += B * v.fl.y; }
                    }
                    else if (sp == 3)
                    {
                        base = A * 0.8;
                        rough = 0.25; cc = 0.4;
                        em = B * (v.fl.y * 1.6 * (0.6 + 0.4 * sin(_CivTime * 1.6 + u * 8.0)));
                    }
                    else
                    {
                        base = A;
                        rough = 0.5; cc = 0.1;
                        em = B * (v.fl.y * 3.0 * (0.5 + 0.5 * sin(_CivTime * 1.2 - u * 10.0)));
                    }
                    float eye = (1.0 - FishSs(0.014, 0.024, length(float2(x - 0.36, y - 0.025)))) * FishSs(0.4, 0.7, abs(v.ln.z)) * (sp >= 3 ? 0.0 : 1.0);
                    base = lerp(base, float3(0.01, 0.01, 0.01), eye);
                    if (v.fl.x > 0.5 && sp < 3) { cc = 0.0; rough = 0.5; }
                    post = base * 0.1;
                    if (sp >= 3)
                    {
                        float rim = 1.0 - CivSat(abs(dot(N, Vd)));
                        post += base * CivIrradiance(float3(0.0, 1.0, 0.0)) * 0.4 * (rim * rim);
                    }
                    post += em * (_FishGlow.x * 0.5);
                    post += _FishPulseCol.rgb * (FishPulseAt(wp) * (0.3 + v.fl.y * 1.5));
                }
                else
                {
                    // ruins (flooded): counter-shading, species marks
                    base = A;
                    base = lerp(lerp(base, float3(0.85, 0.88, 0.86), 0.45), base * 0.45, FishSs(-0.05, 0.07, y));
                    if (sp == 1) base = lerp(base, base * 0.35, FishSs(0.75, 0.95, sin(u * 40.0)) * FishSs(0.0, 0.05, y + 0.02));
                    if (sp == 2) base = lerp(base, float3(0.75, 0.45, 0.15), FishSs(0.6, 0.9, sin(u * 13.0 + y * 30.0)) * 0.5);
                    if (fin > 0.5) base = A * 0.7;
                    float eye = 1.0 - FishSs(0.012, 0.02, length(float2(x - 0.37, y - 0.02)));
                    base = lerp(base, float3(0.02, 0.02, 0.02), eye);
                    ccr = 0.2;
                }

                CivSurf s;
                s.base = base;
                s.rough = rough;
                s.metal = 0.0;
                s.cc = cc;
                s.ccr = ccr;
                s.spec = 1.0;
                float3 Nu = normalize(mul((float3x3)_FishToWorld, N));
                float sh = CivShadow(v.positionWS, Nu, fc);
                float3 c = CivShadeLit(wp, N, Vd, s, sh) + post;
                return float4(CivFogMix(c, wp), 1.0);
            }
            ENDHLSL
        }

        Pass
        {
            // URP depth prepass / depth copy: the water and every transmissive item read the fish from the depth texture.
            Name "DepthOnly"
            Tags { "LightMode" = "DepthOnly" }
            Cull Off
            ZWrite On
            ZTest LEqual
            ColorMask R

            HLSLPROGRAM
            #pragma target 3.0
            #pragma vertex DepthVert
            #pragma fragment DepthFrag
            #pragma multi_compile_instancing
            #pragma instancing_options assumeuniformscaling nolightprobe nolightmap

            float4 DepthVert(FishAttr i) : SV_POSITION
            {
                UNITY_SETUP_INSTANCE_ID(i);
                FishDeformed d = FishDeform(i);
                float3 wU = mul(_FishToWorld, float4(d.wpE, 1.0)).xyz;
                return TransformWorldToHClip(wU);
            }

            float DepthFrag(float4 positionCS : SV_POSITION) : SV_Target
            {
                return positionCS.z;
            }
            ENDHLSL
        }
    }
}
