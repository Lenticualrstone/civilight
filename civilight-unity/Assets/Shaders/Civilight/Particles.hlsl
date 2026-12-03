#ifndef CIVILIGHT_PARTICLES_INCLUDED
#define CIVILIGHT_PARTICLES_INCLUDED

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Civilight stateless procedural particles (spec 2.1 C-Particles). Shared by every particle shader:
//   Particles/SandWind.shader      createSandWind (desert-gold.js SANDWIND_WGSL) for gold / black / snow
//   Particles/CanopyParticles.shader  forest.js / rainforest.js PARTICLE_WGSL (identical in both files)
//   Particles/RuinsParticles.shader   ruins.js PARTICLE_WGSL
//   Particles/Generic.shader       table-light helper for snow / spray / dust / motes / bubbles / leaves
//
// Contract (what the web draw does, what the C# side CivParticleLayer does):
//   * Graphics.RenderPrimitives(Triangles, 6 vertices, N instances); the vertex shader derives the quad corner from
//     SV_VertexID and the particle from SV_InstanceID. No vertex buffers, nothing is simulated on the CPU.
//   * The whole vertex body runs in ENGINE space (spec 1.1). The finished world position is taken to Unity world with
//     _CivParticleE2W (engine -> Unity world of THIS biome root, set per draw by CivParticleLayer) and then to clip
//     space with the camera matrices. Engine time is _CivTime (web F.camPos.w).
//   * Blend One OneMinusSrcAlpha, Zero One (premultiplied, the web blend), ZWrite Off, ZTest Less, Cull Off.
//     The fragment returns (color * a, a * alphaK); alphaK = 0 makes a particle purely additive (light shafts).
//   * Soft particles: the opaque depth (_CameraDepthTexture, URP Depth Texture on) is compared with the particle depth
//     (web: sat((linDepth(sceneDepth) - linDepth(selfDepth)) / fadeD)). Both are eye distances.
//   * Data tables (sand wind heightmap + particle table) are float textures read with Load (no filtering): spec 2.1,
//     PORTING.md section 5 (GLES3 has no SSBO in the vertex stage).
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

#include "Core/Frame.hlsl"
#include "Core/Env.hlsl"
#include "Core/Fog.hlsl"
#include "Core/Shadow.hlsl"
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"

// Engine space -> Unity world for this draw (CivParticleLayer: CivilightFrame.EngineToWorld, i.e. root * Mirror).
float4x4 _CivParticleE2W;

float3 CivParticleToWorld(float3 pEngine)
{
    // Never set (no CivParticleLayer): plain X mirror around the Unity origin, like CivWorldToEngineMatrix().
    if (_CivParticleE2W._m33 == 0.0) return float3(-pEngine.x, pEngine.y, pEngine.z);
    return mul(_CivParticleE2W, float4(pEngine, 1.0)).xyz;
}

// engine.js-style per-instance hash used by the forest / rainforest / ruins ladders.
float CivPh1(float n) { return frac(sin(n * 12.9898 + 78.233) * 43758.5453); }

static const float2 kCivQuad[6] =
{
    float2(-1.0, -1.0), float2(1.0, -1.0), float2(1.0, 1.0),
    float2(-1.0, -1.0), float2(1.0, 1.0), float2(-1.0, 1.0)
};

struct CivPartV
{
    float4 positionCS : SV_POSITION;
    float4 uvAK       : TEXCOORD0;                  // xy = quad uv (-1..1), z = alpha, w unused
    float3 col        : TEXCOORD1;
    float3 positionWS : TEXCOORD2;                  // Unity world
    nointerpolation float kind : TEXCOORD3;
};

// The shared tail of every `vs_p` (forest / rainforest / ruins / generic), WGSL lines "let toCam ... o.pos".
//   P (engine), size (world units), stretch / roll (quad), axis (non-zero: the long side follows this world direction).
CivPartV CivPartBillboard(uint vid, float3 P, float size, float3 col, float a, float kind, float2 stretch, float roll, float3 axis)
{
    float2 cv = kCivQuad[vid];
    float3 toCam = CivCameraPosEngine() - P;
    float dist = max(length(toCam), 1e-5);
    float3 Vd = toCam / dist;
    float3 Rt = cross(float3(0.0, 1.0, 0.0), Vd);
    if (length(axis) > 0.5) Rt = axis - Vd * dot(axis, Vd);
    if (length(Rt) < 1e-4) Rt = float3(1.0, 0.0, 0.0);
    Rt = normalize(Rt);
    float3 Up = cross(Vd, Rt);
    float pix = dist * 2.0 / (abs(UNITY_MATRIX_P._m11) * _ScaledScreenParams.y);
    float s0 = size;
    size = max(size, pix * 1.2);
    a *= min(1.0, (s0 / size) * 1.4);
    float cr = cos(roll);
    float sr = sin(roll);
    float2 q = float2(cv.x * cr - cv.y * sr, cv.x * sr + cv.y * cr) * stretch;
    float3 wp = P + (Rt * q.x + Up * q.y) * size;
    float3 wpW = CivParticleToWorld(wp);
    CivPartV o;
    o.positionWS = wpW;
    o.uvAK = float4(cv, a, 0.0);
    o.col = col;
    o.kind = kind;
    o.positionCS = TransformWorldToHClip(wpW);
    return o;
}

// sat((linDepth(opaque) - linDepth(self)) / fadeD), eye distances (engine fs_p: sceneD / selfD).
float CivPartDepthFade(float4 positionCS, float fadeD)
{
    float2 uv = GetNormalizedScreenSpaceUV(positionCS);
    float sceneD = LinearEyeDepth(SampleSceneDepth(uv), _ZBufferParams);
    float selfD = LinearEyeDepth(positionCS.z, _ZBufferParams);
    return CivSat((sceneD - selfD) / fadeD);
}

// Shared fragment tail: soft depth fade, clamp, discard threshold, fog, premultiplied output.
float4 CivPartFinish(CivPartV v, float a, float3 c, float alphaK, float fadeD, float discardBelow)
{
    a *= CivPartDepthFade(v.positionCS, fadeD);
    a = clamp(a, 0.0, 1.0);
    if (a < discardBelow) discard;
    c = CivFogMix(c, CivToEnginePos(v.positionWS));
    return float4(c * a, a * alphaK);
}

// Shadow of a particle (engine: shadowAt(v.wp, vec3f(0,1,0), v.pos.xy)).
float CivPartShadow(CivPartV v)
{
    return CivShadow(v.positionWS, float3(0.0, 1.0, 0.0), v.positionCS.xy);
}

#endif
