package io.github.lenticualrstone.civilight.scene3d.shader

/**
 * GLSL ES 3.00 sources of the engine, hand-ported from the WGSL in `engine.js`. Every program is assembled from
 * these chunks by [EngineShaders] / [ProgramSpec]; the runtime and `GlslCompileTest` use the very same strings.
 *
 * Conventions every shader (engine or scene) follows — see PORTING.md:
 * - **Depth:** matrices are the web's (clip z 0..1). Every vertex shader ends with `gl_Position = clipFix(p)`
 *   (`z' = 2z − w`), so window depth values equal the web's depth values. `linDepth`, the shadow compare and the
 *   sky/haze unprojection are unchanged.
 * - **Y is up** in GL (`gl_FragCoord`, texture v). `fragUv()` gives the viewport uv (bottom-up) and matches every
 *   engine render target. A screen-space *direction* taken from WGSL flips its y sign (see the refraction offset).
 *   `uvToNdc(uv)` replaces the web's `vec2(uv.x * 2 - 1, 1 - uv.y * 2)`.
 * - **Bindings:** no `layout(binding=)` in ES 3.00. Blocks `Frame` / `Obj` and samplers `shadowMap`, `shadowMapT`,
 *   `opaqueTex`, `sceneDepth` are bound by name after link (`UboBindings`). Scene samplers take units ≥ 4.
 * - **Output:** fragment shaders write `outColor`; lit colours pass through `finish(c)` (tone maps on the LDR
 *   path). Alpha = coverage (1 for anything drawn) — it becomes the library card's alpha.
 * - `pow` with a possibly negative base is undefined in GLSL: square with `x * x`, use `pow5()`.
 */
object Glsl {
    const val HEADER = """#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;
"""

    /** `Frame` uniform block (std140, `FrameLayout`), shared by vertex and fragment stages. */
    const val FRAME = """
const float PI = 3.14159265;
struct GlowLight {
  vec4 pr;   // position (line: end A), falloff radius
  vec4 en;   // line end B, kind (0 point, 1 line)
  vec4 col;  // rgb = linear colour * intensity, w = source size
  vec4 hz;   // haze strength, haze reach, 0, 0
};
layout(std140) uniform Frame {
  mat4 viewProj; mat4 view; mat4 proj; mat4 invViewProj; mat4 lightViewProj;
  vec4 camPos;      // xyz eye, w time (s)
  vec4 sunDir;      // xyz toward the sun
  vec4 sunColor;    // rgb colour*intensity, w intensity
  vec4 skyTop; vec4 skyHorizon; vec4 ground;
  vec4 ambient;     // rgb additive ambient, w env intensity
  vec4 softbox;     // xyz direction, w intensity
  vec4 fog;         // rgb fog colour, w density
  vec4 viewport;    // w, h, 1/w, 1/h of this view (px)
  vec4 scratch;     // w, h, 1/w, 1/h of the render target textures
  vec4 shadow;      // normal offset, 1/mapSize, softness (texels), enabled
  vec4 misc;        // near, far, depth bias, transmissive-shadow strength
  vec4 lightInfo;   // local light count, any haze
  GlowLight lights[8];
  vec4 mode;        // x transparent surface (library card), y LDR path
} F;
vec4 clipFix(vec4 p) { p.z = 2.0 * p.z - p.w; return p; }
"""

    /** `Obj` uniform block (std140, `ObjLayout`). */
    const val OBJ = """
layout(std140) uniform Obj {
  mat4 model; mat4 normalMat;
  vec4 base;      // rgb, opacity
  vec4 pbr;       // roughness, metal, clearcoat, clearcoat roughness
  vec4 emissive;  // rgb*strength, w scatter
  vec4 trans;     // transmission, ior, thickness, refraction
  vec4 absorb;    // attenuation colour, attenuation distance
  vec4 band0; vec4 band1; vec4 band2; vec4 band3;
  vec4 bandP;     // count, softness, yMin, yMax
  vec4 extra;     // vertexColor mix, dispersion, receiveShadow, specular
  vec4 extra2;    // shadowCatcher, catcher strength, 0, 0
} O;
"""

    const val VERTEX_INPUTS = """
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aCol;
"""

    /** Engine object vertex shader body (`vs_main`). */
    const val OBJ_VS = """
out vec3 vWp; out vec3 vWn; out vec2 vUv; out vec3 vCol; out vec3 vOp;
void main() {
  vec4 w = O.model * vec4(aPos, 1.0);
  vWp = w.xyz;
  vWn = (O.normalMat * vec4(aNrm, 0.0)).xyz;
  vUv = aUv; vCol = aCol; vOp = aPos;
  gl_Position = clipFix(F.viewProj * w);
}
"""

    /** Fragment-stage engine textures (shadow maps). */
    const val FRAME_TEX = """
uniform highp sampler2DShadow shadowMap;
uniform highp sampler2DShadow shadowMapT;
"""

    /** Lighting library (fragment): `envColor`, `backdrop`, `irradiance`, BRDF, `shadowAt`, `fogMix`, `shadeLit`, `localLights`. */
    const val LIGHTING = """
float sat(float x) { return clamp(x, 0.0, 1.0); }
float pow5(float x) { float y = max(x, 0.0); float y2 = y * y; return y2 * y2 * y; }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
vec3 sunTint() { return F.sunColor.rgb / max(F.sunColor.w, 1e-3); }
vec2 fragUv() { return gl_FragCoord.xy * F.viewport.zw; }
vec2 uvToNdc(vec2 uv) { return uv * 2.0 - 1.0; }

vec3 tmNeutral(vec3 cin) {
  float sc = 0.76; float des = 0.15;
  float x = min(cin.r, min(cin.g, cin.b));
  float off = x < 0.08 ? x - 6.25 * x * x : 0.04;
  vec3 c = cin - off;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < sc) { return c; }
  float d = 1.0 - sc;
  float np = 1.0 - d * d / (peak + d - sc);
  c *= np / peak;
  float g = 1.0 - 1.0 / (des * (peak - np) + 1.0);
  return mix(c, vec3(np), g);
}
// Every lit colour leaves through finish(): identity on the HDR path, tone mapped on the LDR (RGBA8) path.
vec3 finish(vec3 c) { return F.mode.y > 0.5 ? clamp(tmNeutral(max(c, vec3(0.0))), 0.0, 1.0) : c; }

vec3 envColor(vec3 d, float rough, float box) {
  float y = d.y;
  vec3 c = mix(F.skyHorizon.rgb, F.skyTop.rgb, pow(sat(y), 0.55));
  vec3 g = mix(F.skyHorizon.rgb, F.ground.rgb, smoothstep(0.0, 0.3 + rough * 0.5, -y));
  if (y < 0.0) { c = g; }
  c += F.skyHorizon.rgb * 0.3 * exp(-abs(y) * mix(30.0, 3.0, rough));
  if (box > 0.0 && F.softbox.w > 0.0) {
    vec3 bd = normalize(F.softbox.xyz);
    vec3 rt = normalize(cross(vec3(0.0001, 1.0, 0.0), bd));
    vec3 upv = cross(bd, rt);
    float w = dot(d, bd);
    float soft = 0.03 + rough * 0.9;
    float m = 0.0;
    if (w > 0.05) {
      vec2 uv = vec2(dot(d, rt), dot(d, upv)) / w;
      vec2 q = abs(uv) - vec2(0.6, 0.34);
      float sd = length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0);
      m = 1.0 - smoothstep(-soft, soft, sd);
    }
    float lobe = pow(sat(w), mix(24.0, 2.0, rough)) * 0.6;
    float inten = F.softbox.w * mix(1.0, 0.22, rough);
    c += inten * box * mix(m, lobe, sat(rough * 1.4));
    float sw = 0.07 + rough * 0.45;
    float sy = (y - 0.1) / sw;
    float strip = exp(-sy * sy) * 0.42 + sat(y) * sat(y) * 0.12;
    c += vec3(F.softbox.w * strip * box * mix(1.0, 0.45, rough));
    vec3 rd = normalize(vec3(-bd.x, 0.25, -bd.z));
    c += F.softbox.w * 0.2 * box * pow(sat(dot(d, rd)), mix(30.0, 2.0, rough)) * mix(1.0, 0.3, rough);
  }
  return c;
}
vec3 backdrop(vec3 d) {
  float y = d.y;
  vec3 lo = mix(F.ground.rgb, F.skyHorizon.rgb, smoothstep(-0.7, 0.02, y));
  vec3 c = mix(lo, F.skyTop.rgb, smoothstep(0.0, 0.9, y));
  if (F.fog.w > 0.0) { c = mix(c, F.fog.rgb, exp(-abs(y) * 7.0)); }
  return c;
}
vec3 irradiance(vec3 n) {
  vec3 sky = mix(F.skyHorizon.rgb, F.skyTop.rgb, sat(n.y));
  vec3 gnd = mix(F.skyHorizon.rgb, F.ground.rgb, sat(-n.y));
  vec3 c = mix(gnd, sky, smoothstep(-0.35, 0.35, n.y));
  c += vec3(F.softbox.w * 0.12) * sat(dot(n, normalize(F.softbox.xyz)) * 0.5 + 0.5);
  return c * F.ambient.w + F.ambient.rgb;
}
float D_GGX(float nh, float a) { float a2 = a * a; float d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (PI * d * d); }
float V_Smith(float nv, float nl, float a) {
  float a2 = a * a;
  float gv = nl * sqrt(nv * nv * (1.0 - a2) + a2);
  float gl = nv * sqrt(nl * nl * (1.0 - a2) + a2);
  return 0.5 / max(gv + gl, 1e-5);
}
vec3 F_Schlick3(vec3 f0, float c) { return f0 + (vec3(1.0) - f0) * pow5(1.0 - c); }
vec3 envBRDF(vec3 f0, float rough, float nv) {
  vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
  vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 r = rough * c0 + c1;
  float a004 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  vec2 ab = vec2(-1.04, 1.04) * a004 + r.zw;
  return f0 * ab.x + ab.y;
}
const vec2 PCF_TAPS[12] = vec2[12](
  vec2(-0.326, -0.406), vec2(-0.840, -0.074), vec2(-0.696, 0.457), vec2(-0.203, 0.621),
  vec2(0.962, -0.195), vec2(0.473, -0.480), vec2(0.519, 0.767), vec2(0.185, -0.893),
  vec2(0.507, 0.064), vec2(0.896, 0.412), vec2(-0.322, -0.933), vec2(-0.792, -0.598));
float pcf(highp sampler2DShadow tex, vec2 uv, float z, float rad, float rot) {
  vec2 cs = vec2(cos(rot), sin(rot));
  float s = 0.0;
  for (int i = 0; i < 12; i++) {
    vec2 o = PCF_TAPS[i];
    vec2 r = vec2(o.x * cs.x - o.y * cs.y, o.x * cs.y + o.y * cs.x);
    s += textureLod(tex, vec3(uv + r * rad, z), 0.0);
  }
  return s / 12.0;
}
// Shadow-map uv is bottom-up in GL (the web flips y here because WebGPU textures are top-down).
float shadowAt(vec3 wp, vec3 n, vec2 fc) {
  if (F.shadow.w < 0.5) { return 1.0; }
  vec4 lp = F.lightViewProj * vec4(wp + n * F.shadow.x, 1.0);
  vec3 ndc = lp.xyz / lp.w;
  vec2 uv = ndc.xy * 0.5 + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 || ndc.z > 1.0) { return 1.0; }
  float rad = F.shadow.z * F.shadow.y;
  float rot = ign(fc) * 6.2831853;
  float z = ndc.z - F.misc.z;
  float a = pcf(shadowMap, uv, z, rad, rot);
  float b = pcf(shadowMapT, uv, z, rad * 1.6, rot);
  return a * mix(1.0, b, F.misc.w);
}
vec3 fogMix(vec3 c, vec3 wp) {
  if (F.fog.w <= 0.0) { return c; }
  float d = length(wp - F.camPos.xyz) * F.fog.w;
  return mix(c, F.fog.rgb, 1.0 - exp(-d * d));
}
struct Surf { vec3 base; float rough; float metal; float cc; float ccr; float spec; };
float llWindow(float d, float r) { float x = d / max(r, 1e-3); float w = sat(1.0 - x * x * x * x); return w * w; }
vec3 localLights(vec3 P, vec3 N, vec3 V, Surf s) {
  int n = int(F.lightInfo.x);
  if (n <= 0) { return vec3(0.0); }
  float nv = max(dot(N, V), 1e-3);
  float a = max(s.rough * s.rough, 0.002);
  vec3 f0 = mix(vec3(0.04 * s.spec), s.base, s.metal);
  vec3 diffC = s.base * (1.0 - s.metal);
  vec3 R = reflect(-V, N);
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (i >= n) { break; }
    GlowLight Lt = F.lights[i];
    float size = max(Lt.col.w, 0.004);
    float dist = 0.0; float E = 0.0; float Es = 0.0; vec3 Ls = vec3(0.0); float norm = 1.0;
    if (Lt.en.w > 0.5) {
      vec3 L0 = Lt.pr.xyz - P; vec3 L1 = Lt.en.xyz - P; vec3 Lv = L1 - L0;
      float lv2 = max(dot(Lv, Lv), 1e-6);
      dist = length(L0 + Lv * sat(-dot(L0, Lv) / lv2));
      float l0 = max(length(L0), size); float l1 = max(length(L1), size);
      float geo = 2.0 / max(l0 * l1 + dot(L0, L1), 2.0 * size * size);
      E = sat(dot(N, L0) / (2.0 * l0) + dot(N, L1) / (2.0 * l1)) * geo;
      float RLv = dot(R, Lv);
      float ts = sat((dot(R, L0) * RLv - dot(L0, Lv)) / max(lv2 - RLv * RLv, 1e-6));
      Ls = L0 + Lv * ts;
      Es = geo;
      float ls = max(length(Ls), 1e-3);
      float a2 = sat(a + size / (2.0 * ls));
      norm = a / a2;
    } else {
      vec3 L = Lt.pr.xyz - P; dist = max(length(L), 1e-4);
      float d2 = max(dist * dist, size * size);
      E = sat(dot(N, L / dist)) / d2;
      vec3 cr = dot(L, R) * R - L;
      Ls = L + cr * sat(size / max(length(cr), 1e-4));
      Es = 1.0 / d2;
      float a2 = sat(a + size / (2.0 * dist));
      norm = (a / a2) * (a / a2);
    }
    float win = llWindow(dist, Lt.pr.w);
    if (win <= 0.0) { continue; }
    vec3 Ln = normalize(Ls);
    vec3 H = normalize(Ln + V);
    float nl = sat(dot(N, Ln)); float nh = sat(dot(N, H)); float vh = sat(dot(V, H));
    vec3 Fh = F_Schlick3(f0, vh);
    vec3 spec = D_GGX(nh, a) * norm * V_Smith(nv, nl, a) * Fh * nl * Es;
    acc += (diffC * (vec3(1.0) - Fh) / PI * E + spec) * Lt.col.rgb * win;
  }
  return acc;
}
vec3 shadeLit(vec3 P, vec3 N, vec3 V, Surf s, float sh) {
  vec3 L = normalize(F.sunDir.xyz);
  vec3 H = normalize(L + V);
  float nl = sat(dot(N, L)); float nv = max(dot(N, V), 1e-3); float nh = sat(dot(N, H)); float vh = sat(dot(V, H));
  float a = max(s.rough * s.rough, 0.002);
  vec3 f0 = mix(vec3(0.04 * s.spec), s.base, s.metal);
  vec3 Fh = F_Schlick3(f0, vh);
  vec3 diffC = s.base * (1.0 - s.metal);
  vec3 col = (diffC * (vec3(1.0) - Fh) / PI + D_GGX(nh, a) * V_Smith(nv, nl, a) * Fh) * F.sunColor.rgb * nl * sh;
  vec3 R = reflect(-V, N);
  float occ = mix(0.5, 1.0, sh);
  col += diffC * irradiance(N) * mix(0.72, 1.0, sh);
  col += envColor(R, s.rough, 1.0) * F.ambient.w * envBRDF(f0, s.rough, nv) * occ;
  col += localLights(P, N, V, s);
  if (s.cc > 0.0) {
    float fc = (0.04 + 0.96 * pow5(1.0 - nv)) * s.cc;
    float ac = max(s.ccr * s.ccr, 0.002);
    vec3 specC = D_GGX(nh, ac) * V_Smith(nv, nl, ac) * 0.04 * s.cc * F.sunColor.rgb * nl * sh;
    col = col * (1.0 - fc) + fc * envColor(R, s.ccr, 1.0) * F.ambient.w * occ + specC;
  }
  return col;
}
"""

    /** Object fragment helpers (`bandColor`, `baseAt`, `surfOf`); needs [OBJ]. */
    const val OBJ_FS = """
in vec3 vWp; in vec3 vWn; in vec2 vUv; in vec3 vCol; in vec3 vOp;
vec3 bandColor(float oy) {
  float t = sat((oy - O.bandP.z) / max(O.bandP.w - O.bandP.z, 1e-4));
  float s = max(O.bandP.y, 1e-3);
  int n = int(O.bandP.x + 0.5);
  vec3 c = O.band0.rgb;
  if (n > 1) { c = mix(c, O.band1.rgb, smoothstep(O.band1.w - s, O.band1.w + s, t)); }
  if (n > 2) { c = mix(c, O.band2.rgb, smoothstep(O.band2.w - s, O.band2.w + s, t)); }
  if (n > 3) { c = mix(c, O.band3.rgb, smoothstep(O.band3.w - s, O.band3.w + s, t)); }
  return c;
}
vec3 baseAt() {
  vec3 c = O.base.rgb;
  if (O.bandP.x > 0.5) { c = bandColor(vOp.y); }
  return c * mix(vec3(1.0), vCol, O.extra.x);
}
Surf surfOf() {
  Surf s;
  s.base = baseAt(); s.rough = O.pbr.x; s.metal = O.pbr.y; s.cc = O.pbr.z; s.ccr = O.pbr.w; s.spec = O.extra.w;
  return s;
}
"""

    /**
     * Transparent-pass bindings: `opaqueTex` (resolved opaque colour, background included) and `sceneDepth`
     * (resolved single-sample depth, NEAREST, read with `texelFetch`).
     */
    const val TRANS_BIND = """
uniform highp sampler2D opaqueTex;
uniform highp sampler2D sceneDepth;
float linDepth(float d) { float n = F.misc.x; float f = F.misc.y; return n * f / (f - d * (f - n)); }
// uv in viewport space 0..1 (bottom-up) -> opaque colour, clamped inside the viewport
vec3 sampleOpaque(vec2 uv) {
  vec2 u = clamp(uv, vec2(0.001), vec2(0.999)) * F.viewport.xy * F.scratch.zw;
  return textureLod(opaqueTex, u, 0.0).rgb;
}
float opaqueDepthAt(vec2 fc) { return texelFetch(sceneDepth, ivec2(fc), 0).r; }
"""

    const val OUT = """
layout(location = 0) out vec4 outColor;
"""

    const val OPAQUE_FS = """
void main() {
  vec3 N = normalize(vWn); if (!gl_FrontFacing) { N = -N; }
  vec3 Vd = normalize(F.camPos.xyz - vWp);
  float sh = 1.0;
  if (O.extra.z > 0.5) { sh = shadowAt(vWp, N, gl_FragCoord.xy); }
  if (O.extra2.x > 0.5 && F.mode.x > 0.5) {
    // shadow catcher on a transparent card: only the received shadow, as black with alpha
    outColor = vec4(0.0, 0.0, 0.0, (1.0 - sh) * O.extra2.y);
    return;
  }
  vec3 c = shadeLit(vWp, N, Vd, surfOf(), sh) + O.emissive.rgb;
  outColor = vec4(finish(fogMix(c, vWp)), 1.0);
}
"""

    /** Interior wall of a transmissive volume (`fs_back`), drawn in the opaque pass with front-face culling. */
    const val BACK_FS = """
void main() {
  vec3 No = normalize(vWn);
  vec3 Vd = normalize(F.camPos.xyz - vWp);
  vec3 base = baseAt();
  float sh = 1.0;
  if (O.extra.z > 0.5) { sh = shadowAt(vWp, No, gl_FragCoord.xy); }
  vec3 L = normalize(F.sunDir.xyz);
  vec3 outside = backdrop(-Vd) * 0.55 + irradiance(No) * 0.5;
  vec3 sun = F.sunColor.rgb * sat(dot(No, L) * 0.5 + 0.5) * 0.22 * mix(0.3, 1.0, sh);
  vec3 c = base * (outside + sun) * max(O.emissive.w, 0.15) + O.emissive.rgb;
  outColor = vec4(finish(fogMix(c, vWp)), 1.0);
}
"""

    /** Full-screen triangle from `gl_VertexID` (no attributes; bind an empty VAO). */
    const val FULLSCREEN_VS = """
out vec2 vNdc;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  vNdc = p;
  gl_Position = vec4(p, 1.0, 1.0);
}
"""

    /**
     * Background (`fs_sky`). On a transparent card it writes (0, 0, 0, 0) — nothing — unless `uFill` is 1: then it
     * is the "destination-over" fill of the opaque copy (so refraction sees the sky). Hero and backdrop surfaces
     * draw it normally.
     */
    const val SKY_FS = """
in vec2 vNdc;
uniform float uFill;
void main() {
  if (F.mode.x > 0.5 && uFill < 0.5) { outColor = vec4(0.0); return; }
  vec4 w = F.invViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 d = normalize(w.xyz / w.w - F.camPos.xyz);
  outColor = vec4(finish(backdrop(d)), 1.0);
}
"""

    const val TRANS_FS = """
void main() {
  vec3 N = normalize(vWn); if (!gl_FrontFacing) { N = -N; }
  vec3 Vd = normalize(F.camPos.xyz - vWp);
  float nv = max(dot(N, Vd), 1e-3);
  Surf s = surfOf();
  vec2 fc = gl_FragCoord.xy;
  vec2 uv = fc * F.viewport.zw;
  float aspect = F.viewport.x * F.viewport.w;
  float behind = linDepth(opaqueDepthAt(fc)) - linDepth(gl_FragCoord.z);
  float maxT = max(O.trans.z, 1e-3);
  float thick = clamp(behind, 0.0, maxT);
  vec3 Nv = (F.view * vec4(N, 0.0)).xyz;
  float k = O.trans.w * 0.06 * sat(thick / maxT + 0.25) * (1.0 - 1.0 / O.trans.y) * 2.2;
  // web: vec2(-Nv.x / aspect, Nv.y) in a top-down uv; GL uv is bottom-up, so y flips
  vec2 off = vec2(-Nv.x / aspect, -Nv.y) * k;
  float disp = O.extra.y;
  float br = s.rough * s.rough * 0.05;
  float j = ign(fc) * 6.2831853;
  vec3 tr = vec3(0.0);
  for (int i = 0; i < 7; i++) {
    float a = float(i) * 2.3999632 + j;
    float rr = sqrt((float(i) + 0.5) / 7.0) * br;
    vec2 o = off + vec2(cos(a) / aspect, sin(a)) * rr;
    tr.r += sampleOpaque(uv + o * (1.0 + disp)).r;
    tr.g += sampleOpaque(uv + o).g;
    tr.b += sampleOpaque(uv + o * (1.0 - disp)).b;
  }
  tr /= 7.0;
  vec3 sigma = -log(max(O.absorb.rgb * s.base, vec3(0.002))) / max(O.absorb.w, 1e-3);
  vec3 T = exp(-sigma * thick);
  float sh = 1.0;
  if (O.extra.z > 0.5) { sh = shadowAt(vWp, N, fc); }
  vec3 L = normalize(F.sunDir.xyz);
  vec3 H = normalize(L + Vd);
  float nl = sat(dot(N, L)); float nh = sat(dot(N, H)); float vh = sat(dot(Vd, H));
  float a = max(s.rough * s.rough, 0.002);
  float q = (O.trans.y - 1.0) / (O.trans.y + 1.0);
  float f0 = q * q;
  float Fr = f0 + (1.0 - f0) * pow5(1.0 - nv);
  float Fs = f0 + (1.0 - f0) * pow5(1.0 - vh);
  vec3 R = reflect(-Vd, N);
  vec3 refl = envColor(R, s.rough, 1.0) * F.ambient.w;
  vec3 specSun = D_GGX(nh, a) * V_Smith(nv, nl, a) * Fs * F.sunColor.rgb * nl * sh;
  vec3 glow = s.base * (irradiance(N) * 0.6 + F.sunColor.rgb * sat(dot(N, L) * 0.5 + 0.5) * mix(0.35, 1.0, sh) * 0.22)
    * (1.0 - dot(T, vec3(0.3333))) * O.emissive.w;
  vec3 through = (tr * T + glow) * (1.0 - Fr) + refl * Fr + specSun;
  Surf sd = s; sd.metal = 0.0;
  vec3 solid = shadeLit(vWp, N, Vd, sd, sh);
  vec3 c = mix(solid, through, O.trans.x);
  if (s.cc > 0.0 && O.trans.x > 0.0) {
    float fc2 = (0.04 + 0.96 * pow5(1.0 - nv)) * s.cc * O.trans.x;
    float ac = max(s.ccr * s.ccr, 0.002);
    c = c * (1.0 - fc2) + fc2 * envColor(R, s.ccr, 1.0) * F.ambient.w + D_GGX(nh, ac) * V_Smith(nv, nl, ac) * 0.04 * s.cc * F.sunColor.rgb * nl * sh;
  }
  if (F.lightInfo.x > 0.5 && O.trans.x > 0.0) {
    Surf sg = s; sg.base = vec3(0.0); sg.metal = 0.0;
    c += localLights(vWp, N, Vd, sg) * O.trans.x;
  }
  c += O.emissive.rgb;
  outColor = vec4(finish(fogMix(c, vWp)), 1.0);
}
"""

    const val SHADOW_VS = """
void main() {
  gl_Position = clipFix(F.lightViewProj * (O.model * vec4(aPos, 1.0)));
}
"""

    const val EMPTY_FS = """
void main() {}
"""

    /** Screen-space light haze (`fs_haze`), additive (colour ONE/ONE, alpha ZERO/ONE). */
    const val HAZE_FS = """
in vec2 vNdc;
float hazeOne(vec3 eye, vec3 dir, float t1, vec3 lp, float size, float reach) {
  float tc = dot(lp - eye, dir);
  float h = max(length(eye + dir * tc - lp), size);
  float fade = sat(1.0 - h / max(reach, 1e-3));
  float f2 = fade * fade;
  return (atan((t1 - tc) / h) - atan(-tc / h)) / h * f2 * f2;
}
void main() {
  int n = int(F.lightInfo.x);
  vec2 uv = fragUv();
  vec2 ndc = uvToNdc(uv);
  float dz = min(texelFetch(sceneDepth, ivec2(gl_FragCoord.xy), 0).r, 0.999999);
  vec4 w = F.invViewProj * vec4(ndc, dz, 1.0);
  vec3 eye = F.camPos.xyz;
  vec3 ray = w.xyz / w.w - eye;
  float t1 = length(ray);
  vec3 dir = ray / max(t1, 1e-5);
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (i >= n) { break; }
    GlowLight Lt = F.lights[i];
    if (Lt.hz.x <= 0.0) { continue; }
    float size = max(Lt.col.w, 0.01);
    float g = 0.0;
    if (Lt.en.w > 0.5) {
      for (int k = 0; k < 6; k++) { g += hazeOne(eye, dir, t1, mix(Lt.pr.xyz, Lt.en.xyz, (float(k) + 0.5) / 6.0), size, Lt.hz.y); }
      g /= 6.0;
    } else { g = hazeOne(eye, dir, t1, Lt.pr.xyz, size, Lt.hz.y); }
    acc += Lt.col.rgb * Lt.hz.x * 0.006 * g;
  }
  outColor = vec4(F.mode.y > 0.5 ? min(acc, vec3(1.0)) : acc, 0.0);
}
"""

    /** Post (bloom, composite) header pieces; these programs do not use `Frame`. */
    const val POST_COMMON = """
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
"""

    /**
     * Bloom chain (`fs_down` with Karis prefilter on the first level, `fs_up` 9-tap tent, additive).
     * Uniforms: `uMap = (1/dstW, 1/dstH, srcW/srcTexW, srcH/srcTexH)` maps a destination pixel to source uv,
     * `uA = (1/srcTexW, 1/srcTexH, prefilter, radius)`, `uThr = (threshold, knee)`.
     */
    const val BLOOM_COMMON = """
in vec2 vNdc;
uniform sampler2D src;
uniform vec4 uMap;
uniform vec4 uA;
uniform vec2 uThr;
vec2 srcUv() { return gl_FragCoord.xy * uMap.xy * uMap.zw; }
vec2 lo() { return uA.xy * 0.5; }
vec2 hi() { return max(uMap.zw - uA.xy * 0.5, lo()); }
vec3 tapC(vec2 uv) { return min(textureLod(src, clamp(uv, lo(), hi()), 0.0).rgb, vec3(256.0)); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 prefilter(vec3 c, float th, float kneeIn) {
  float br = max(c.r, max(c.g, c.b));
  float knee = max(kneeIn, 1e-4);
  float soft = clamp(br - th + knee, 0.0, 2.0 * knee);
  float w = max(soft * soft / (4.0 * knee), br - th) / max(br, 1e-4);
  return c * w;
}
"""

    const val BLOOM_DOWN_FS = """
void main() {
  vec2 t = uA.xy; vec2 u = srcUv();
  vec3 a = tapC(u + t * vec2(-2.0, -2.0)); vec3 b = tapC(u + t * vec2(0.0, -2.0)); vec3 c = tapC(u + t * vec2(2.0, -2.0));
  vec3 d = tapC(u + t * vec2(-1.0, -1.0)); vec3 e = tapC(u + t * vec2(1.0, -1.0));
  vec3 f = tapC(u + t * vec2(-2.0, 0.0)); vec3 g = tapC(u); vec3 h = tapC(u + t * vec2(2.0, 0.0));
  vec3 j = tapC(u + t * vec2(-1.0, 1.0)); vec3 k = tapC(u + t * vec2(1.0, 1.0));
  vec3 l = tapC(u + t * vec2(-2.0, 2.0)); vec3 m = tapC(u + t * vec2(0.0, 2.0)); vec3 n = tapC(u + t * vec2(2.0, 2.0));
  vec3 gs[5];
  gs[0] = (d + e + j + k) * 0.25; gs[1] = (a + b + f + g) * 0.25; gs[2] = (b + c + g + h) * 0.25;
  gs[3] = (f + g + l + m) * 0.25; gs[4] = (g + h + m + n) * 0.25;
  float ws[5]; ws[0] = 0.5; ws[1] = 0.125; ws[2] = 0.125; ws[3] = 0.125; ws[4] = 0.125;
  vec3 o = vec3(0.0);
  if (uA.z > 0.5) {
    float wsum = 0.0;
    for (int q = 0; q < 5; q++) {
      vec3 pc = prefilter(gs[q], uThr.x, uThr.y);
      float kw = ws[q] / (1.0 + luma(pc));
      o += pc * kw; wsum += kw;
    }
    o /= max(wsum, 1e-5);
  } else {
    for (int q = 0; q < 5; q++) { o += gs[q] * ws[q]; }
  }
  outColor = vec4(o, 1.0);
}
"""

    const val BLOOM_UP_FS = """
void main() {
  vec2 t = uA.xy * uA.w; vec2 u = srcUv();
  vec3 o = tapC(u) * 4.0;
  o += (tapC(u + vec2(t.x, 0.0)) + tapC(u - vec2(t.x, 0.0)) + tapC(u + vec2(0.0, t.y)) + tapC(u - vec2(0.0, t.y))) * 2.0;
  o += tapC(u + t) + tapC(u - t) + tapC(u + vec2(t.x, -t.y)) + tapC(u + vec2(-t.x, t.y));
  outColor = vec4(o / 16.0, 0.0);
}
"""

    /**
     * Composite to the window surface: bloom add, PBR Neutral (or ACES), sRGB encode, dither.
     * Opaque surfaces write alpha 1. Transparent library cards write premultiplied alpha — the same maths as
     * `CardAlpha.compose` (keep in sync).
     * Uniforms: `uInfo = (bloomStrength, aces, transparent, ldr)`, `uBloomMap = uv scale of bloom level 0`,
     * `uExposure`.
     */
    const val COMPOSITE_FS = """
in vec2 vNdc;
uniform sampler2D hdr;
uniform sampler2D blm;
uniform vec4 uInfo;
uniform vec2 uBloomMap;
uniform vec2 uSize;
uniform float uExposure;
vec3 neutral(vec3 cin) {
  float sc = 0.76; float des = 0.15;
  float x = min(cin.r, min(cin.g, cin.b));
  float off = x < 0.08 ? x - 6.25 * x * x : 0.04;
  vec3 c = cin - off;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < sc) { return c; }
  float d = 1.0 - sc;
  float np = 1.0 - d * d / (peak + d - sc);
  c *= np / peak;
  float g = 1.0 - 1.0 / (des * (peak - np) + 1.0);
  return mix(c, vec3(np), g);
}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3(0.0), vec3(1.0)); }
vec3 toSrgb(vec3 cin) {
  vec3 c = clamp(cin, vec3(0.0), vec3(1.0));
  vec3 lo = c * 12.92; vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(hi, lo, vec3(lessThanEqual(c, vec3(0.0031308))));
}
vec3 tm(vec3 c) {
  if (uInfo.w > 0.5) { return c; }          // LDR path: already tone mapped in each shader
  return uInfo.y > 0.5 ? aces(c) : neutral(c);
}
void main() {
  vec2 p = gl_FragCoord.xy;
  vec4 h = texelFetch(hdr, ivec2(p), 0);
  h.rgb *= uExposure;
  vec3 b = vec3(0.0);
  if (uInfo.x > 0.0) { b = textureLod(blm, p / uSize * uBloomMap, 0.0).rgb * uInfo.x; }
  float dith = (ign(p) - 0.5) / 255.0;
  if (uInfo.z < 0.5) {
    outColor = vec4(toSrgb(tm(h.rgb + b)) + dith, 1.0);
    return;
  }
  // transparent card: premultiplied (CardAlpha.compose)
  float a = clamp(h.a, 0.0, 1.0);
  vec3 lit = vec3(0.0);
  vec3 glowLin = b;
  if (a > 1.0 / 255.0) { lit = h.rgb / a + b; } else { glowLin += h.rgb; }
  vec3 covered = toSrgb(tm(lit));
  vec3 glow = toSrgb(tm(glowLin));
  float ga = min(1.0, dot(glow, vec3(0.2126, 0.7152, 0.0722)));
  float outA = min(1.0, a + ga * (1.0 - a));
  vec3 rgb = covered * a + glow * (1.0 - a);
  outColor = vec4(max(rgb + dith * outA, vec3(0.0)), outA);
}
"""
}
