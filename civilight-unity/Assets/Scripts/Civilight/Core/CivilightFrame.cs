using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Civilight.Unity.Civilight.Core
{
    /// <summary>Scene environment (engine.js scene.env, DEFAULT_ENV :1190-1194). Engine space, linear colours. Mutable.</summary>
    public sealed class CivEnvironment
    {
        public Vector3 SkyTop = CivColor.Linear("#0A2038");
        public Vector3 SkyHorizon = CivColor.Linear("#3B5671");
        public Vector3 Ground = CivColor.Linear("#071322");
        /// <summary>Raw sun direction (normalised on upload).</summary>
        public Vector3 SunDir = new Vector3(0.55f, 0.85f, 0.45f);
        public Vector3 SunColor = CivColor.Linear("#FFF4E6");
        public float SunIntensity = 3.2f;
        /// <summary>Additive ambient (0 when the scene's ambient is a number).</summary>
        public Vector3 AmbientColor = Vector3.zero;
        /// <summary>Environment intensity (the number when ambient is a number, else env.envIntensity ?? 1).</summary>
        public float EnvIntensity = 1f;
        public float Softbox = 1.1f;
        /// <summary>Explicit softbox direction; null = engine default normalize(sun.x*0.8, sun.y+0.5, sun.z*0.8).</summary>
        public Vector3? SoftboxDir;
        public float Fog;
        /// <summary>Explicit fog colour; null = sky horizon (engine fogColor || skyHorizon).</summary>
        public Vector3? FogColor;

        public static CivEnvironment FromMeta(SceneEnvironmentV2 e)
        {
            var env = new CivEnvironment();
            if (e == null) return env;
            env.SkyTop = CivColor.From(e.skyTopLinear, e.skyTop, env.SkyTop);
            env.SkyHorizon = CivColor.From(e.skyHorizonLinear, e.skyHorizon, env.SkyHorizon);
            env.Ground = CivColor.From(e.groundLinear, e.ground, env.Ground);
            env.SunDir = EngineSpace.Vec3(e.sunDir, env.SunDir);
            env.SunColor = CivColor.From(e.sunColorLinear, e.sunColor, env.SunColor);
            env.SunIntensity = e.sunIntensity;
            env.AmbientColor = EngineSpace.Vec3(e.ambientColor, Vector3.zero);
            env.EnvIntensity = e.envIntensity;
            env.Softbox = e.softbox;
            if (!e.softboxDirIsDefault && e.softboxDir != null && e.softboxDir.Length >= 3) env.SoftboxDir = EngineSpace.Vec3(e.softboxDir);
            env.Fog = e.fog;
            if (!e.fogColorIsDefault) env.FogColor = CivColor.From(e.fogColorLinear, e.fogColor, env.SkyHorizon);
            return env;
        }

        public Vector3 SunDirNormalized => SunDir.sqrMagnitude > 1e-12f ? SunDir.normalized : Vector3.up;

        public Vector3 SoftboxDirResolved
        {
            get
            {
                if (SoftboxDir.HasValue && SoftboxDir.Value.sqrMagnitude > 1e-12f) return SoftboxDir.Value.normalized;
                var s = SunDirNormalized;
                var d = new Vector3(s.x * 0.8f, s.y + 0.5f, s.z * 0.8f);
                return d.sqrMagnitude > 1e-12f ? d.normalized : Vector3.up;
            }
        }
    }

    /// <summary>scene.shadow (engine.js :1552-1581). Fit centre in engine space.</summary>
    public sealed class CivShadowSettings
    {
        public bool Enabled = true;
        public float Softness = 2.2f;
        public float Bias = 0.0006f;
        public float TransmissiveStrength = 0.35f;
        public bool HasFit;
        public Vector3 FitCenter;
        public float FitRadius;

        public static CivShadowSettings FromMeta(SceneShadowV2 s)
        {
            var r = new CivShadowSettings();
            if (s == null) return r;
            r.Enabled = s.enabled;
            r.Softness = s.softness;
            r.Bias = s.bias;
            r.TransmissiveStrength = s.transmissiveStrength;
            r.HasFit = s.hasFit;
            r.FitCenter = EngineSpace.Vec3(s.fitCenter);
            r.FitRadius = s.fitRadius;
            return r;
        }
    }

    /// <summary>
    /// Per-biome frame state (engine.js Frame, packing :1567-1592) uploaded as Civilight shader globals for the camera
    /// that renders this biome, in RenderPipelineManager.beginCameraRendering (so the hero and every grid slot get their
    /// own sky, sun, fog, lights and engine origin). Lives on the biome root (added by BiomeLoader).
    ///
    /// Camera -> frame: an explicit <see cref="Bind"/>, else the active frame whose root is nearest to the camera (stages
    /// are 40 m apart, cameras orbit within ~16 m of their own stage).
    ///
    /// For the shadow feature (R2): <see cref="For"/>(camera) gives the frame; read <see cref="Shadow"/>,
    /// <see cref="SunDirEngine"/>, <see cref="ComputeShadowFit"/>, <see cref="EngineToWorld"/>; set the shadow globals
    /// documented in Shaders/Civilight/Core/Shadow.hlsl. This class sets none of them.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class CivilightFrame : MonoBehaviour
    {
        private static readonly List<CivilightFrame> Active = new List<CivilightFrame>();
        private static readonly Dictionary<Camera, CivilightFrame> Bound = new Dictionary<Camera, CivilightFrame>();
        private static bool _hooked;

        private static readonly int WorldToEngineId = Shader.PropertyToID("_CivWorldToEngine");
        private static readonly int SunDirId = Shader.PropertyToID("_CivSunDir");
        private static readonly int SunColorId = Shader.PropertyToID("_CivSunColor");
        private static readonly int SkyTopId = Shader.PropertyToID("_CivSkyTop");
        private static readonly int SkyHorizonId = Shader.PropertyToID("_CivSkyHorizon");
        private static readonly int GroundId = Shader.PropertyToID("_CivGround");
        private static readonly int AmbientId = Shader.PropertyToID("_CivAmbient");
        private static readonly int SoftboxId = Shader.PropertyToID("_CivSoftbox");
        private static readonly int FogId = Shader.PropertyToID("_CivFog");
        private static readonly int MiscId = Shader.PropertyToID("_CivMisc");
        private static readonly int LightInfoId = Shader.PropertyToID("_CivLightInfo");
        private static readonly int LightPRId = Shader.PropertyToID("_CivLightPR");
        private static readonly int LightENId = Shader.PropertyToID("_CivLightEN");
        private static readonly int LightColId = Shader.PropertyToID("_CivLightCol");
        private static readonly int LightHZId = Shader.PropertyToID("_CivLightHZ");

        private static readonly Vector4[] Pr = new Vector4[CivilightLights.MaxLights];
        private static readonly Vector4[] En = new Vector4[CivilightLights.MaxLights];
        private static readonly Vector4[] Col = new Vector4[CivilightLights.MaxLights];
        private static readonly Vector4[] Hz = new Vector4[CivilightLights.MaxLights];

        public CivEnvironment Environment = new CivEnvironment();
        public CivShadowSettings Shadow = new CivShadowSettings();
        public CivilightLights Lights = new CivilightLights();
        public SceneMetaV2 Meta;

        /// <summary>
        /// Tune (docs/spec/biome-tune.md), applied at upload so <see cref="Environment"/> and <see cref="Lights"/> keep
        /// the scene's own values (clearing restores them exactly, and biome scripts that change lights in Tick are not
        /// fought). Light: a linear colour filter on the sun colour (intensity kept in w) and on every local light;
        /// null = unchanged. Sky: replaces the sky top (linear); null = the scene's own.
        /// </summary>
        public Vector3? TuneLight;
        public Vector3? TuneSky;

        public void SetTune(BiomeTune tune)
        {
            TuneLight = tune != null ? tune.Light : null;
            TuneSky = tune != null ? tune.Sky : null;
        }

        public Transform Root => transform;
        public Matrix4x4 WorldToEngine => EngineSpace.WorldToEngine(transform);
        public Matrix4x4 EngineToWorld => EngineSpace.EngineToWorld(transform);
        public Vector3 SunDirEngine => Environment.SunDirNormalized;

        /// <summary>True after any light has haze &gt; 0 at the last upload (the haze feature can skip otherwise).</summary>
        public bool AnyHaze { get; private set; }

        public void Init(SceneMetaV2 meta, CivilightLights lights)
        {
            Meta = meta;
            Environment = CivEnvironment.FromMeta(meta?.environment);
            Shadow = CivShadowSettings.FromMeta(meta?.shadow);
            Lights = lights ?? CivilightLights.FromMeta(meta);
        }

        /// <summary>Makes <paramref name="cam"/> always render with <paramref name="frame"/> (null unbinds).</summary>
        public static void Bind(Camera cam, CivilightFrame frame)
        {
            if (cam == null) return;
            if (frame == null) Bound.Remove(cam);
            else Bound[cam] = frame;
        }

        /// <summary>The frame a camera renders with (bound, else nearest active root), or null.</summary>
        public static CivilightFrame For(Camera cam)
        {
            if (cam == null) return null;
            if (Bound.TryGetValue(cam, out var b))
            {
                if (b != null && b.isActiveAndEnabled) return b;
                Bound.Remove(cam);
            }
            CivilightFrame best = null;
            float bestD = float.MaxValue;
            var p = cam.transform.position;
            for (int i = 0; i < Active.Count; i++)
            {
                var f = Active[i];
                if (f == null || !f.isActiveAndEnabled) continue;
                if ((cam.cullingMask & (1 << f.gameObject.layer)) == 0) continue;
                float d = (f.transform.position - p).sqrMagnitude;
                if (d < bestD) { bestD = d; best = f; }
            }
            return best;
        }

        private void OnEnable()
        {
            if (!Active.Contains(this)) Active.Add(this);
            if (!_hooked)
            {
                RenderPipelineManager.beginCameraRendering += OnBeginCamera;
                _hooked = true;
            }
            CivilightClock.Ensure();
        }

        private void OnDisable()
        {
            Active.Remove(this);
        }

        private void OnDestroy()
        {
            Active.Remove(this);
            var stale = new List<Camera>();
            foreach (var kv in Bound) if (kv.Value == this) stale.Add(kv.Key);
            foreach (var c in stale) Bound.Remove(c);
        }

        private static void OnBeginCamera(ScriptableRenderContext ctx, Camera cam)
        {
            var f = For(cam);
            if (f != null) f.Upload(cam);
        }

        /// <summary>Sets every frame global (Shaders/Civilight/Core/Frame.hlsl) for <paramref name="cam"/>.</summary>
        public void Upload(Camera cam)
        {
            var env = Environment;
            Shader.SetGlobalMatrix(WorldToEngineId, WorldToEngine);
            var sun = env.SunDirNormalized;
            Shader.SetGlobalVector(SunDirId, new Vector4(sun.x, sun.y, sun.z, 0f));
            var si = env.SunIntensity;
            var sunCol = TuneLight.HasValue ? Vector3.Scale(env.SunColor, TuneLight.Value) : env.SunColor;
            Shader.SetGlobalVector(SunColorId, new Vector4(sunCol.x * si, sunCol.y * si, sunCol.z * si, si));
            Shader.SetGlobalVector(SkyTopId, V4(TuneSky ?? env.SkyTop));
            Shader.SetGlobalVector(SkyHorizonId, V4(env.SkyHorizon));
            Shader.SetGlobalVector(GroundId, V4(env.Ground));
            Shader.SetGlobalVector(AmbientId, new Vector4(env.AmbientColor.x, env.AmbientColor.y, env.AmbientColor.z, env.EnvIntensity));
            var sb = env.SoftboxDirResolved;
            Shader.SetGlobalVector(SoftboxId, new Vector4(sb.x, sb.y, sb.z, env.Softbox));
            var fc = env.FogColor ?? env.SkyHorizon;
            Shader.SetGlobalVector(FogId, new Vector4(fc.x, fc.y, fc.z, env.Fog));
            float near = cam != null ? cam.nearClipPlane : 0.05f, far = cam != null ? cam.farClipPlane : 200f;
            Shader.SetGlobalVector(MiscId, new Vector4(near, far, Shadow.Bias, Shadow.TransmissiveStrength));
            var info = (Lights ?? new CivilightLights()).Pack(Pr, En, Col, Hz, TuneLight);
            AnyHaze = info.y > 0.5f;
            Shader.SetGlobalVector(LightInfoId, new Vector4(info.x, info.y, 0f, 0f));
            Shader.SetGlobalVectorArray(LightPRId, Pr);
            Shader.SetGlobalVectorArray(LightENId, En);
            Shader.SetGlobalVectorArray(LightColId, Col);
            Shader.SetGlobalVectorArray(LightHZId, Hz);
        }

        /// <summary>
        /// Engine shadow fit (engine.js :1552-1566) in ENGINE space: scene.shadow.fit when set, else the AABB of every
        /// active item/anim node that casts (custom and floor nodes excluded, like the engine's item loop), R = max(0.5, |max-min|/2).
        /// </summary>
        public void ComputeShadowFit(out Vector3 centerEngine, out float radius)
        {
            if (Shadow.HasFit && Shadow.FitRadius > 0f)
            {
                centerEngine = Shadow.FitCenter;
                radius = Shadow.FitRadius;
                return;
            }
            var w2e = WorldToEngine;
            var min = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
            var max = new Vector3(float.MinValue, float.MinValue, float.MinValue);
            bool any = false;
            foreach (var node in GetComponentsInChildren<CivilightNode>(false))
            {
                if (node == null || !node.CastShadow) continue;
                if (node.Role != "item" && node.Role != "anim") continue;
                var r = node.Renderer;
                if (r == null || !r.enabled || !r.gameObject.activeInHierarchy) continue;
                var b = r.bounds;
                for (int c = 0; c < 8; c++)
                {
                    var p = new Vector3((c & 1) != 0 ? b.max.x : b.min.x, (c & 2) != 0 ? b.max.y : b.min.y, (c & 4) != 0 ? b.max.z : b.min.z);
                    var e = w2e.MultiplyPoint3x4(p);
                    min = Vector3.Min(min, e);
                    max = Vector3.Max(max, e);
                }
                any = true;
            }
            if (!any) { min = -Vector3.one; max = Vector3.one; }
            centerEngine = (min + max) * 0.5f;
            radius = Mathf.Max(0.5f, (max - min).magnitude * 0.5f);
        }

        private static Vector4 V4(Vector3 v) => new Vector4(v.x, v.y, v.z, 0f);
    }
}
