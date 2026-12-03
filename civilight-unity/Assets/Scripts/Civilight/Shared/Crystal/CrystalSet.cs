using System;
using UnityEngine;
using UnityEngine.Rendering;
using Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Civilight.Shared.Crystal
{
    /// <summary>Which prototype scene the crystals come from (picks the fragment: crystal-cave.js or crystal-forest.js fs_cr).</summary>
    public enum CrystalKind
    {
        /// <summary>crystal-cave.js: selenite beams / blades, geode amethyst, quartz; key colours; chime reach 5 s, speed 0.9.</summary>
        Cave,
        /// <summary>crystal-forest.js: tree / shrub / outcrop shards tinted per vertex; chime reach 6 s, speed 0.85.</summary>
        Forest,
    }

    /// <summary>Tuning that the web scenes take from createCrystalCave / createCrystalForest opts. Null fields use the web defaults
    /// (or, when the sidecar holds the replayed uniform block, the values the web scene actually uploaded).</summary>
    public sealed class CrystalOptions
    {
        /// <summary>opts.glow (inner glow), default 1.</summary>
        public float? Glow;
        /// <summary>opts.pulse (glow breathing amplitude): cave 0.06, forest 0.12.</summary>
        public float? Pulse;
        /// <summary>opts.sparkle (facet glints), default 1.</summary>
        public float? Sparkle;
        /// <summary>opts.chime (ring strength), default 1.</summary>
        public float? Chime;
        /// <summary>opts.refraction (cave only: CV.wat2.w), default 1.</summary>
        public float? Refraction;
        /// <summary>Cave key colours, linear (palette.crystal / palette.accent). Null = sidecar, else the cave palette defaults.</summary>
        public Vector3? CrystalColor;
        public Vector3? AccentColor;
        /// <summary>Draw the depth prepass (cave opts.depthPrepass !== false; forest always). Default true.</summary>
        public bool DepthPrepass = true;
        /// <summary>true (default): the importer (glTFast) flipped TEXCOORD_0.y (v -> 1 - v), so the shader undoes it.
        /// Set false after confirming on device that uv.y arrives raw (see report: unverified).</summary>
        public bool UvYFlipped = true;
        /// <summary>Queue of the transparent shade draw. Default 3100: after the transmissive items (3000-3099) and in front of the
        /// pool / beam / drops / motes (cave order 10..13 -> 3110, 3120...), like engine.js onTransparent order.</summary>
        public int ShadeQueue = CrystalSet.DefaultShadeQueue;
        /// <summary>Queue of the depth prepass. Default 2400: after every opaque draw of the biome (rock, grass: queue 2000-2399), because
        /// the engine draws the prepass after the rock (crystal-cave.js :2016-2017) and the rock colour behind a crystal must exist
        /// before the crystal writes depth.</summary>
        public int DepthQueue = CrystalSet.DefaultDepthQueue;
        /// <summary>Template material of Civilight/Crystal. Null = Resources/CivilightMaterials/Crystal, else Shader.Find.</summary>
        public Material Template;
    }

    /// <summary>
    /// Binds the crystal mesh of crystal-cave / crystal-forest (glb node "custom:crystal", key "crystal") to Civilight/Crystal and
    /// owns the chime rings (spec 2.1 C-Crystal). Create it in the biome's Setup, call <see cref="Chime"/> on a tap, Dispose in Dispose.
    /// Everything is engine space; the shader converts at the fragment (Core/EngineSpace.hlsl).
    ///
    /// The renderer gets two materials of the shader: [depth prepass (opaque queue 2400), shade (transparent queue 3100)].
    /// The chime state lives in the shade material's properties (_Rip0.._Rip3, _RipC0.._RipC3, _ChimeP); other shaders of the same
    /// biome that draw the ring (cave rock crust / wet film, pool; forest ground, grass, pond) get the same data from
    /// <see cref="ApplyChimeTo"/> and Shaders/Civilight/Crystal/CrystalChime.hlsl.
    /// </summary>
    public sealed class CrystalSet : IDisposable
    {
        public const int DefaultShadeQueue = 3100;
        public const int DefaultDepthQueue = 2400;
        public const int RingCount = 4;
        public const string ResourceName = "CivilightMaterials/Crystal";
        public const string ShaderName = "Civilight/Crystal";

        private static readonly int Key0Id = Shader.PropertyToID("_Key0");
        private static readonly int Key1Id = Shader.PropertyToID("_Key1");
        private static readonly int Key2Id = Shader.PropertyToID("_Key2");
        private static readonly int CrPId = Shader.PropertyToID("_CrP");
        private static readonly int ChimePId = Shader.PropertyToID("_ChimeP");
        private static readonly int UvFlipId = Shader.PropertyToID("_UvFlipY");
        private static readonly int[] RipIds =
        {
            Shader.PropertyToID("_Rip0"), Shader.PropertyToID("_Rip1"), Shader.PropertyToID("_Rip2"), Shader.PropertyToID("_Rip3"),
        };
        private static readonly int[] RipCIds =
        {
            Shader.PropertyToID("_RipC0"), Shader.PropertyToID("_RipC1"), Shader.PropertyToID("_RipC2"), Shader.PropertyToID("_RipC3"),
        };

        public CrystalKind Kind { get; private set; }
        public Transform Node { get; private set; }
        public Renderer Renderer { get; private set; }
        public Material ShadeMaterial { get; private set; }
        /// <summary>Null when the prepass is off.</summary>
        public Material DepthMaterial { get; private set; }

        /// <summary>Key colour (cave palette.crystal, linear). Forest: unused by the shader.</summary>
        public Vector3 CrystalColor { get; private set; }
        public Vector3 AccentColor { get; private set; }
        public float ChimeStrength { get; private set; } = 1f;
        public float RippleSpeed => Kind == CrystalKind.Cave ? 0.9f : 0.85f;
        /// <summary>Seconds a ring lives (cave 5, forest 6).</summary>
        public float RingLife => Kind == CrystalKind.Cave ? 5f : 6f;

        private readonly Vector4[] _rip = new Vector4[RingCount];
        private readonly Vector4[] _ripC = new Vector4[RingCount];
        private int _slot;
        private Vector4 _crP;
        private bool _disposed;

        private CrystalSet() { }

        // ───────────────────────────── create ─────────────────────────────

        /// <summary>Finds the crystal node (key "crystal" / name "custom:crystal"), swaps its materials and shows it.
        /// Returns null (and logs) when the node or the shader is missing.</summary>
        public static CrystalSet Create(BiomeContext ctx, CrystalKind kind, CrystalOptions opts = null)
        {
            opts = opts ?? new CrystalOptions();
            if (ctx == null) return null;
            var node = ctx.Find("crystal") ?? ctx.Find("custom:crystal");
            if (node == null)
            {
                Debug.LogWarning($"[Civilight] CrystalSet({ctx.BiomeId}): node 'custom:crystal' not found.");
                return null;
            }
            var renderer = node.GetComponent<Renderer>();
            if (renderer == null) renderer = node.GetComponentInChildren<Renderer>(true);
            if (renderer == null)
            {
                Debug.LogWarning($"[Civilight] CrystalSet({ctx.BiomeId}): node '{node.name}' has no renderer.");
                return null;
            }
            var template = opts.Template != null ? opts.Template : Resources.Load<Material>(ResourceName);
            if (template == null)
            {
                var sh = Shader.Find(ShaderName);
                if (sh == null)
                {
                    Debug.LogError($"[Civilight] CrystalSet: shader '{ShaderName}' not found and Resources/{ResourceName} missing " +
                                   "(CrystalShaderSetup creates it in the editor and before builds).");
                    return null;
                }
                template = new Material(sh);
            }

            var set = new CrystalSet { Kind = kind, Node = node, Renderer = renderer };
            set.ReadUniforms(ctx.Data, kind, opts);

            var shade = new Material(template) { name = kind == CrystalKind.Cave ? "crystal-cave-shade" : "crystal-forest-shade" };
            shade.DisableKeyword("_CRYSTAL_FOREST");
            if (kind == CrystalKind.Forest) shade.EnableKeyword("_CRYSTAL_FOREST");
            shade.SetOverrideTag("RenderType", "Transparent");
            shade.renderQueue = opts.ShadeQueue;
            shade.SetShaderPassEnabled("UniversalForwardOnly", false);   // the depth prepass belongs to the other material
            shade.SetShaderPassEnabled("DepthOnly", false);              // the shade draw is transparent: never in the depth texture
            shade.SetFloat(UvFlipId, opts.UvYFlipped ? 1f : 0f);
            set.ShadeMaterial = shade;

            if (opts.DepthPrepass)
            {
                var depth = new Material(template) { name = shade.name.Replace("-shade", "-depth") };
                depth.SetOverrideTag("RenderType", "Opaque");
                depth.renderQueue = opts.DepthQueue;
                depth.SetShaderPassEnabled("SRPDefaultUnlit", false);    // the colour shade belongs to the other material
                set.DepthMaterial = depth;
                renderer.sharedMaterials = new[] { depth, shade };
            }
            else
            {
                renderer.sharedMaterials = new[] { shade };
            }
            CivilightMaterialBinder.ConfigureRenderer(renderer);
            renderer.enabled = true;
            node.gameObject.SetActive(true);          // the loader hides custom nodes (standIn = hide)

            for (int i = 0; i < RingCount; i++)
            {
                set._rip[i] = new Vector4(0f, -10f, 0f, -100f);
                set._ripC[i] = new Vector4(1f, 1f, 1f, 0f);
            }
            set.UploadStatic();
            set.UploadRings();
            return set;
        }

        // sidecar uniform block = the WGSL struct the web scene last wrote (replay at engine time 0):
        //   cave   'crystal-cave'   CvU  prm 0..3 (glow, pulse, chime, sparkle), wat2 20..23 (.w refraction), cols 28.. (main, accent, quartz)
        //   forest 'crystal-forest' CfU  prm 0..3 (glow, pulse, wind, ripple speed), misc 12..15 (count, sparkle, chime, 1)
        private void ReadUniforms(BiomeData data, CrystalKind kind, CrystalOptions o)
        {
            float glow = 1f, pulse = kind == CrystalKind.Cave ? 0.06f : 0.12f, sparkle = 1f, chime = 1f, refr = 1f;
            Vector3 main = CivColor.Linear("#A8D8EE"), accent = CivColor.Linear("#B898FF");
            float[] f = data != null ? data.Floats(kind == CrystalKind.Cave ? "crystal-cave" : "crystal-forest") : null;
            if (f != null && f.Length >= 40 && AllFinite(f, 40))
            {
                glow = f[0];
                pulse = f[1];
                if (kind == CrystalKind.Cave)
                {
                    chime = f[2]; sparkle = f[3]; refr = f[23];
                    main = new Vector3(f[28], f[29], f[30]);
                    accent = new Vector3(f[32], f[33], f[34]);
                }
                else
                {
                    sparkle = f[13]; chime = f[14];
                }
            }
            if (o.Glow.HasValue) glow = o.Glow.Value;
            if (o.Pulse.HasValue) pulse = o.Pulse.Value;
            if (o.Sparkle.HasValue) sparkle = o.Sparkle.Value;
            if (o.Chime.HasValue) chime = o.Chime.Value;
            if (o.Refraction.HasValue) refr = o.Refraction.Value;
            if (o.CrystalColor.HasValue) main = o.CrystalColor.Value;
            if (o.AccentColor.HasValue) accent = o.AccentColor.Value;
            CrystalColor = main;
            AccentColor = accent;
            ChimeStrength = chime;
            _crP = new Vector4(glow, pulse, sparkle, kind == CrystalKind.Cave ? refr : 1f);
        }

        private static bool AllFinite(float[] f, int n)
        {
            for (int i = 0; i < n; i++) if (float.IsNaN(f[i]) || float.IsInfinity(f[i])) return false;
            return true;
        }

        // ───────────────────────────── chime ─────────────────────────────

        /// <summary>
        /// crystal-cave.js / crystal-forest.js chime(pt, tintHex): sends a ring of light from <paramref name="originEngine"/>
        /// (ENGINE space, e.g. the picked crystal point). <paramref name="t"/> = CivilightClock.Time. Four rings live at once (oldest replaced).
        /// <paramref name="tintLinear"/> = the ring tint (linear colour) or null for the default (cave: key colour towards white,
        /// forest: (0.75, 0.9, 1.0)); stored lightened towards white (cave 0.3, forest 0.35) like the web.
        /// Light flash and glow-light boosts are the biome's job: see <see cref="FlashIntensity"/> / <see cref="LightBoost"/>.
        /// </summary>
        public void Chime(Vector3 originEngine, float t, Vector3? tintLinear = null)
        {
            if (_disposed) return;
            Vector3 tc;
            float mixW;
            if (Kind == CrystalKind.Cave)
            {
                tc = tintLinear ?? Vector3.Lerp(CrystalColor, Vector3.one, 0.3f);
                mixW = 0.3f;
            }
            else
            {
                tc = tintLinear ?? new Vector3(0.75f, 0.9f, 1.0f);
                mixW = 0.35f;
            }
            tc = Vector3.Lerp(tc, Vector3.one, mixW);
            _rip[_slot] = new Vector4(originEngine.x, originEngine.y, originEngine.z, t);
            _ripC[_slot] = new Vector4(tc.x, tc.y, tc.z, 0f);
            _lastSlot = _slot;
            _slot = (_slot + 1) % RingCount;
            UploadRings();
        }

        private int _lastSlot = -1;

        /// <summary>Ring origin (engine space) and start time (w) of slot i (w = -100: never used).</summary>
        public Vector4 Ring(int i) => _rip[Mathf.Clamp(i, 0, RingCount - 1)];
        /// <summary>Ring tint (linear) of slot i.</summary>
        public Vector3 RingTint(int i) { var c = _ripC[Mathf.Clamp(i, 0, RingCount - 1)]; return new Vector3(c.x, c.y, c.z); }
        /// <summary>Origin (engine space) and start time of the most recent chime; time -100 when none yet.</summary>
        public Vector4 LastRing => _lastSlot >= 0 ? _rip[_lastSlot] : new Vector4(0f, -10f, 0f, -100f);

        /// <summary>
        /// Brightness of the flash light for the chime (cave update :2074-2076 / forest :1371-1373): the web sets the flash light's
        /// intensity to this every frame (cave 1.6 * exp(-2.4 age), forest 2.2 * exp(-2.2 age), age in [0, 3), times opts.chime).
        /// The flash light's position/colour are set by the biome at <see cref="Chime"/> time.
        /// </summary>
        public float FlashIntensity(float t)
        {
            var last = LastRing;
            float age = t - last.w;
            if (age < 0f || age >= 3f) return 0f;
            return Kind == CrystalKind.Cave
                ? 1.6f * Mathf.Exp(-age * 2.4f) * ChimeStrength
                : 2.2f * Mathf.Exp(-age * 2.2f) * ChimeStrength;
        }

        /// <summary>
        /// The brightness boost the web adds to a glow / crown light at <paramref name="pointEngine"/> while a ring passes it
        /// (cave update :2058-2064, forest :1359-1366): intensity = base * (1 + pulse + boost).
        /// Cave: sum exp(-x^2) * exp(-age*0.6) * 2.0, x = (|p - origin| - age*0.9)/0.25, age in [0, 5].
        /// Forest: sum exp(-x^2) * exp(-age*0.5) * 2.2, x = (|p - origin| - age*0.85)/0.25, age in [0, 6].
        /// </summary>
        public float LightBoost(Vector3 pointEngine, float t)
        {
            float boost = 0f;
            for (int i = 0; i < RingCount; i++)
            {
                var r = _rip[i];
                float age = t - r.w;
                if (age < 0f || age > RingLife) continue;
                float d = Vector3.Distance(pointEngine, new Vector3(r.x, r.y, r.z));
                if (Kind == CrystalKind.Cave)
                {
                    float x = (d - age * 0.9f) / 0.25f;
                    boost += Mathf.Exp(-x * x) * Mathf.Exp(-age * 0.6f) * 2.0f;
                }
                else
                {
                    float x = (d - age * 0.85f) / 0.25f;
                    boost += Mathf.Exp(-x * x) * Mathf.Exp(-age * 0.5f) * 2.2f;
                }
            }
            return boost;
        }

        /// <summary>Recolours the cave key colours (cave setCrystalColor(main, accent)); linear colours. Quartz = main mixed 0.55 towards white.</summary>
        public void SetKeyColors(Vector3? mainLinear, Vector3? accentLinear = null)
        {
            if (mainLinear.HasValue) CrystalColor = mainLinear.Value;
            if (accentLinear.HasValue) AccentColor = accentLinear.Value;
            UploadStatic();
        }

        /// <summary>Copies the ring state (_Rip0.._Rip3, _RipC0.._RipC3, _ChimeP) into another material whose shader declares
        /// CIV_CRYSTAL_CHIME_PROPERTIES (Crystal/CrystalCommon.hlsl). Call after every <see cref="Chime"/> and once at setup.</summary>
        public void ApplyChimeTo(Material m)
        {
            if (m == null) return;
            for (int i = 0; i < RingCount; i++)
            {
                m.SetVector(RipIds[i], _rip[i]);
                m.SetVector(RipCIds[i], _ripC[i]);
            }
            m.SetVector(ChimePId, new Vector4(ChimeStrength, RippleSpeed, 0f, 0f));
        }

        // ───────────────────────────── upload ─────────────────────────────

        private void UploadStatic()
        {
            var m = ShadeMaterial;
            if (m == null) return;
            var quartz = Vector3.Lerp(CrystalColor, Vector3.one, 0.55f);
            m.SetVector(Key0Id, new Vector4(CrystalColor.x, CrystalColor.y, CrystalColor.z, 0f));
            m.SetVector(Key1Id, new Vector4(AccentColor.x, AccentColor.y, AccentColor.z, 0f));
            m.SetVector(Key2Id, new Vector4(quartz.x, quartz.y, quartz.z, 0f));
            m.SetVector(CrPId, _crP);
        }

        private void UploadRings()
        {
            ApplyChimeTo(ShadeMaterial);
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            if (ShadeMaterial != null) UnityEngine.Object.Destroy(ShadeMaterial);
            if (DepthMaterial != null) UnityEngine.Object.Destroy(DepthMaterial);
            ShadeMaterial = null;
            DepthMaterial = null;
        }
    }
}
