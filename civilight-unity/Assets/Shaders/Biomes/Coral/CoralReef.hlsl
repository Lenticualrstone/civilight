#ifndef CIVILIGHT_CORAL_REEF_INCLUDED
#define CIVILIGHT_CORAL_REEF_INCLUDED

// Reef vertex deform shared by the forward and DepthOnly passes of Civilight/CoralReef (scenes/coral-reef.js LIFE_WGSL
// crMatA / crMatB / vs_reef :1312-1385). Everything runs in ENGINE space; the displacement is taken back to Unity world
// with the inverse of _CivWorldToEngine, so it does not depend on how glTFast mirrored the mesh or where the biome root is.
//
// Vertex data (extractor adapter coral.mjs): uv.x = sway weight (glow mask on rigid corals), uv.y = 0.5 + (material id +
// phase) / 32 (decoded with abs(v - 0.5) * 32: identical for v and glTFast's 1 - v), COLOR_0 = linear colour (float).
//
// ReefU.prm = (sway amount, tempo, surge x, surge z). Same material block in every pass (SRP batcher).

#include "Assets/Shaders/Civilight/Core/Frame.hlsl"

CBUFFER_START(UnityPerMaterial)
    float4 _RPrm;   // sway amount, tempo, surge x, surge z
CBUFFER_END

struct ReefAttributes
{
    float3 positionOS : POSITION;
    float3 normalOS   : NORMAL;
    float2 uv         : TEXCOORD0;
    float4 color      : COLOR;
};

// per material: x translucency, y clearcoat, z sway kind (0 none, 1 lean, 2 writhe, 3 flutter), w spec
static const float4 kCrMatB[13] =
{
    float4(0.05, 0.15, 0.0, 0.6), float4(0.08, 0.15, 0.0, 0.6), float4(0.05, 0.3, 0.0, 0.7), float4(0.1, 0.0, 0.0, 0.4),
    float4(0.05, 0.0, 0.0, 0.3), float4(0.3, 0.1, 1.0, 0.5), float4(0.55, 0.2, 1.0, 0.6), float4(0.45, 0.35, 2.0, 0.8),
    float4(0.4, 0.15, 3.0, 0.5), float4(0.05, 0.25, 0.0, 0.6), float4(0.15, 0.1, 1.0, 0.5), float4(0.2, 0.5, 0.0, 0.8),
    float4(0.3, 0.4, 0.0, 0.7)
};

float4 CrMatB(int i) { return kCrMatB[clamp(i, 0, 12)]; }

// 3x3 inverse of the engine matrix applied to a direction (engine -> Unity world).
float3 CrEngineToWorldDir(float3 dirE)
{
    float3x3 m = (float3x3)CivWorldToEngineMatrix();
    float3 r0 = m[0];
    float3 r1 = m[1];
    float3 r2 = m[2];
    float3 c0 = cross(r1, r2);
    float det = dot(r0, c0);
    det = abs(det) < 1e-12 ? 1.0 : det;
    return (c0 * dirE.x + cross(r2, r0) * dirE.y + cross(r0, r1) * dirE.z) / det;
}

// Decoded (id + phase) of the vertex.
float CrIdPhase(float2 uv) { return abs(uv.y - 0.5) * 32.0; }

// vs_reef: Unity world position after the sway; mi = material id, glow = glow mask.
float3 CoralReefDeform(float3 positionOS, float2 uv, out float mi, out float glow)
{
    float3 ws = TransformObjectToWorld(positionOS);
    float v = CrIdPhase(uv);
    float idf = floor(v + 0.0004);
    mi = idf;
    float ph = (v - idf) * 6.2831853;
    float kind = CrMatB((int)idf).z;
    glow = uv.x;
    [branch]
    if (kind > 0.5)
    {
        float3 p = CivToEnginePos(ws);
        float wt = uv.x;
        glow = saturate(wt / 0.012);
        float t = _CivTime * _RPrm.y;
        float3 sd = float3(_RPrm.z, 0.0, _RPrm.w);
        float3 side = float3(-_RPrm.w, 0.0, _RPrm.z);
        // one slow surge travels across the reef; every swaying thing leans with it
        float wave = sin(t * 0.85 - dot(p.xz, sd.xz) * 2.4 + ph * 0.3);
        float3 d = float3(0.0, 0.0, 0.0);
        if (kind < 1.5)
        {
            d = sd * wave * wt + side * 0.25 * sin(t * 1.3 + ph) * wt;
        }
        else if (kind < 2.5)
        {
            d = sd * wave * wt * 0.5 + float3(sin(t * 1.7 + ph + wt * 420.0), 0.35 * sin(t * 1.3 + ph * 1.3 + wt * 300.0), cos(t * 1.5 + ph * 1.7 + wt * 380.0)) * wt * 0.9;
        }
        else
        {
            d = sd * (wave * 0.8 + 0.3) * wt + side * 0.35 * sin(t * 2.1 + ph + wt * 60.0) * wt;
        }
        d *= _RPrm.x;
        float3 off = d;
        off.y -= dot(d.xz, d.xz) * 2.5;   // keep lengths roughly constant: a leaning tip drops a little
        ws += CrEngineToWorldDir(off);
    }
    return ws;
}

#endif
