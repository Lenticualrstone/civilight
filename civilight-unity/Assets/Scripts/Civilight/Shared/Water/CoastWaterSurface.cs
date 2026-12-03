using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using global::Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Civilight.Shared.Water
{
    /// <summary>
    /// COAST_DIMS-style layout (scene.json "dims"; coast, island, glacier, basalt and ruins share the shape).
    /// Doubles on purpose: the JS computes dx = slab.width / nx in double, and the sim parity depends on it.
    /// </summary>
    [Serializable]
    public sealed class CoastDims
    {
        [Serializable]
        public sealed class Slab
        {
            public double width = 2.3;
            public double depth = 2.3;
            public double radius = 0.24;
        }

        public Slab slab = new Slab();
        public double @base = 0.012;
        public double level = 0.40;
        public double seaDepth = 0.30;
        public int nx = 112;
        public int nz = 112;

        public double HalfWidth => slab.width / 2.0;
        public double HalfDepth => slab.depth / 2.0;
        public double CellX => slab.width / nx;
        public double CellZ => slab.depth / nz;
        /// <summary>Still-water level (engine y) = base + level.</summary>
        public double WaterY => @base + level;

        [Serializable]
        private sealed class Wrapper { public CoastDims dims; }

        /// <summary>The "dims" object of Resources/Biomes/&lt;id&gt;/scene.json (SceneMetaV2 leaves it out), or COAST_DIMS.</summary>
        public static CoastDims Load(string biomeId)
        {
            try
            {
                var ta = Resources.Load<TextAsset>($"Biomes/{biomeId}/scene");
                if (ta != null)
                {
                    var w = JsonUtility.FromJson<Wrapper>(ta.text);
                    if (w != null && w.dims != null && w.dims.nx > 0 && w.dims.nz > 0 && w.dims.slab != null && w.dims.slab.width > 0)
                        return w.dims;
                }
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[Civilight] {biomeId}: scene.json dims unreadable ({ex.Message}); using COAST_DIMS.");
            }
            return new CoastDims();
        }
    }

    /// <summary>Press / drag constants of a coast-family biome (the per-scene numbers in each onPointer).</summary>
    [Serializable]
    public struct CoastPointerSettings
    {
        public double PokeAmp, PokeSigma, PokeSplash;
        public double WakeAmp, WakeSigma, WakeSplash;

        public CoastPointerSettings(double pokeAmp, double pokeSigma, double pokeSplash, double wakeAmp, double wakeSigma, double wakeSplash)
        {
            PokeAmp = pokeAmp; PokeSigma = pokeSigma; PokeSplash = pokeSplash;
            WakeAmp = wakeAmp; WakeSigma = wakeSigma; WakeSplash = wakeSplash;
        }

        /// <summary>coast.js:743, :755-758 (island.js identical).</summary>
        public static CoastPointerSettings Coast => new CoastPointerSettings(-0.022, 0.045, 0.6, -0.0055, 0.03, 0.08);
        /// <summary>glacier.js:978, :991-993 (the floe push is glacier's own code).</summary>
        public static CoastPointerSettings Glacier => new CoastPointerSettings(-0.02, 0.045, 0.5, -0.005, 0.03, 0.08);
        /// <summary>basalt-cliffs.js:602, :614-616.</summary>
        public static CoastPointerSettings Basalt => new CoastPointerSettings(-0.03, 0.05, 0.7, -0.0065, 0.03, 0.1);
        /// <summary>ruins.js:2364, :2377-2379 (flooded).</summary>
        public static CoastPointerSettings RuinsFlooded => new CoastPointerSettings(-0.02, 0.045, 0.4, -0.005, 0.03, 0.05);
    }

    /// <summary>
    /// Everything that differs between the coast-family water instances. Defaults = coast.js.
    /// <code>
    ///   biome    keywords             absorption refraction caustics swell(amp, speed)  sim options     pointer
    ///   coast    -                    0.95       1.0        1.1      0.0035, 1.0        -               Coast
    ///   island   RimTir + NvSlope     island.js:351-355 (opts)       0.003,  1.0        -               Coast
    ///   glacier  NvSlope              5.0        0.8        0.45     0.0016, 1.0        -               Glacier
    ///   basalt   -                    1.1        1.0        0.7      0.0055, 1.35       Damping 0.25    Basalt
    ///   ruinsF   RimTir+NvSlope+Foam  ruins.js:1950-1956            0.002,  0.8        -               RuinsFlooded
    /// </code>
    /// A biome reads the scene's own sidecar names (&lt;label&gt;-sim / &lt;label&gt;-water: "island-sim", "glacier-sim",
    /// "basalt-sim"...; check scene.json sidecar.entries) and its custom water node key (scene.json customDraws
    /// "exported").
    /// </summary>
    public sealed class CoastWaterSettings
    {
        /// <summary>Key of the custom water mesh node (glb "custom:water"). Null/empty or missing = build the mesh.</summary>
        public string MeshKey = "water";
        /// <summary>Sidecar RGBA32F sim texture (b = bedS, a = inside) and the WaterU uniform block (32 floats).</summary>
        public string SimEntry = "coast-sim";
        public string UniformEntry = "coast-water";
        public CoastDims Dims = new CoastDims();

        /// <summary>WaterU colour inputs (linear), used when the sidecar uniform block is missing.</summary>
        public Vector3 Deep = new Vector3(0.025187f, 0.254152f, 0.527115f);      // COAST_PALETTE.water
        public Vector3 Shallow = new Vector3(0.048172f, 0.346704f, 0.47932f);    // .shallow
        public Vector3 Foam = new Vector3(0.887923f, 0.904661f, 0.879622f);      // .foam
        /// <summary>Travel direction (engine x, z), normalised. coast.js: normalize(-0.45, 0, -0.9).</summary>
        public Vector2 SwellDir = new Vector2(-0.4472136f, -0.8944272f);

        /// <summary>Overrides of the uniform scalars (NaN = keep the sidecar value / coast default).</summary>
        public float Absorption = float.NaN, Refraction = float.NaN, Caustics = float.NaN, Swell = float.NaN, SwellSpeed = float.NaN;

        public bool RimTir, NvSlope, FoamSoft;

        /// <summary>CoastSim options (JS constructor options).</summary>
        public double G = 2.5, Damping = 0.55, ShallowDamping = 5.0, SimDt = 1.0 / 120.0;

        /// <summary>Transparent queue (spec 1.7: onTransparent draws at 3100+ in hook order).</summary>
        public int Queue = 3100;

        public CoastPointerSettings Pointer = CoastPointerSettings.Coast;
    }

    /// <summary>
    /// One coast-family sea: CoastSim + its RGBA32F texture + the Civilight/CoastWater material on the water mesh +
    /// press/drag handling. The port of the shared part of createCoast (coast.js:592-763), which island, glacier,
    /// basalt and ruins copy verbatim.
    ///
    /// Typical use (CoastBiome): <c>Create(ctx, settings)</c> in Setup, <c>Tick(t, dt)</c>, <c>HandlePointer(e)</c>,
    /// <c>Dispose()</c>. Biomes that drive the sim themselves (basalt wave maker, glacier slush) call
    /// <c>Advance(dt)</c>, touch <c>Sim.H</c> / <c>Sim.Foam</c>, then <c>Upload()</c>, instead of Tick.
    /// </summary>
    public sealed class CoastWaterSurface : IDisposable
    {
        public const string ShaderName = "Civilight/CoastWater";
        public const string MaterialResource = "CivilightMaterials/CoastWater";
        public const string KeywordRimTir = "RIM_TIR";
        public const string KeywordNvSlope = "NV_SLOPE";
        public const string KeywordFoamSoft = "FOAM_SOFT";

        private static readonly int SimTexId = Shader.PropertyToID("_CoastSim");
        private static readonly int DimsId = Shader.PropertyToID("_WDims");
        private static readonly int GridId = Shader.PropertyToID("_WGrid");
        private static readonly int OriginId = Shader.PropertyToID("_WOrigin");
        private static readonly int DeepId = Shader.PropertyToID("_WDeep");
        private static readonly int ShallowId = Shader.PropertyToID("_WShallow");
        private static readonly int FoamId = Shader.PropertyToID("_WFoam");
        private static readonly int SwellId = Shader.PropertyToID("_WSwell");
        private static readonly int DbgId = Shader.PropertyToID("_WDbg");
        private static readonly int EngineToWorldId = Shader.PropertyToID("_WEngineToWorld");

        public CoastSim Sim { get; private set; }
        public CoastSimField Field { get; private set; }
        public CoastDims Dims { get; private set; }
        public CoastWaterSettings Settings { get; private set; }
        public Texture2D SimTexture { get; private set; }
        public Material Material { get; private set; }
        public Renderer Renderer { get; private set; }
        public Mesh Mesh { get; private set; }
        /// <summary>WaterU as uploaded: dims, grid, origin, deep, shallow, foamC, swell, dbg.</summary>
        public readonly Vector4[] Uniform = new Vector4[8];

        private BiomeContext _ctx;
        private GameObject _ownedObject;
        private Mesh _ownedMesh;
        private bool _disposed;
        private readonly Dictionary<int, Drag> _drags = new Dictionary<int, Drag>();

        private struct Drag
        {
            public bool HasP;
            public double X, Z;
            public double T;
        }

        // ───────────────────────────── setup ─────────────────────────────

        /// <summary>
        /// Builds the sea for <paramref name="ctx"/>: sim field from the sidecar (or <paramref name="bed"/> /
        /// <paramref name="wet"/> / <paramref name="inside"/> / <paramref name="bedS"/> when the biome computes them),
        /// the sim, the texture, the material and the water mesh renderer. Never throws for missing data: logs and
        /// returns null.
        /// </summary>
        public static CoastWaterSurface Create(BiomeContext ctx, CoastWaterSettings s,
            float[] bed = null, byte[] wet = null, byte[] inside = null, float[] bedS = null)
        {
            if (ctx == null || s == null) return null;
            var w = new CoastWaterSurface { _ctx = ctx, Settings = s, Dims = s.Dims ?? new CoastDims() };
            var d = w.Dims;
            int nx = d.nx, nz = d.nz, n = nx * nz;

            // ── sim field ──
            if (bed == null || wet == null || inside == null || bedS == null)
            {
                var rgba = ctx.Data != null ? ctx.Data.Floats(s.SimEntry) : null;
                if (rgba == null || rgba.Length < n * 4)
                {
                    Debug.LogError($"[Civilight] {ctx.BiomeId}: sidecar '{s.SimEntry}' missing or too small; the sea needs the bed. " +
                                   "Pass bed/wet/inside/bedS to CoastWaterSurface.Create or ship <id>.data.bin in StreamingAssets.");
                    return null;
                }
                w.Field = CoastSimField.FromPackedTexture(rgba, nx, nz, out bed, out wet);
            }
            else
            {
                w.Field = new CoastSimField(nx, nz, inside, bedS);
            }
            w.Sim = new CoastSim(nx, nz, d.CellX, d.CellZ, bed, wet, s.G, s.Damping, s.ShallowDamping, s.SimDt);

            // ── uniform (WaterU) ──
            w.BuildUniform(ctx.Data != null ? ctx.Data.Floats(s.UniformEntry) : null);

            // ── texture ──
            w.SimTexture = new Texture2D(nx, nz, TextureFormat.RGBAFloat, false, true)
            {
                name = $"{ctx.BiomeId}-sim",
                filterMode = FilterMode.Point,
                wrapMode = TextureWrapMode.Clamp,
                anisoLevel = 0,
            };

            // ── material ──
            w.Material = CreateMaterial();
            if (w.Material == null)
            {
                Debug.LogError($"[Civilight] {ctx.BiomeId}: shader '{ShaderName}' is not in the build (Resources/{MaterialResource}.mat is created by " +
                               "CoastWaterShaderSetup on editor load / pre-build). The sea is not drawn.");
            }
            else
            {
                w.Material.name = $"{ctx.BiomeId}-water";
                w.Material.renderQueue = s.Queue;
                SetKeyword(w.Material, KeywordRimTir, s.RimTir);
                SetKeyword(w.Material, KeywordNvSlope, s.NvSlope);
                SetKeyword(w.Material, KeywordFoamSoft, s.FoamSoft);
                w.Material.SetTexture(SimTexId, w.SimTexture);
                w.ApplyUniform();
            }

            // ── mesh + renderer ──
            w.AttachRenderer();
            w.Upload();
            return w;
        }

        private static Material CreateMaterial()
        {
            var template = Resources.Load<Material>(MaterialResource);
            if (template != null && template.shader != null && template.shader.isSupported) return new Material(template);
            var sh = Shader.Find(ShaderName);
            if (sh != null && sh.isSupported) return new Material(sh);
            return null;
        }

        private static void SetKeyword(Material m, string kw, bool on)
        {
            if (on) m.EnableKeyword(kw);
            else m.DisableKeyword(kw);
        }

        private void BuildUniform(float[] sidecar)
        {
            var d = Dims;
            var s = Settings;
            if (sidecar != null && sidecar.Length >= 32)
            {
                for (int k = 0; k < 8; k++)
                    Uniform[k] = new Vector4(sidecar[k * 4], sidecar[k * 4 + 1], sidecar[k * 4 + 2], sidecar[k * 4 + 3]);
            }
            else
            {
                // coast.js:648-657
                float dx = (float)d.CellX, dz = (float)d.CellZ;
                Uniform[0] = new Vector4((float)d.HalfWidth, (float)d.HalfDepth, (float)d.slab.radius, dx);
                Uniform[1] = new Vector4(d.nx, d.nz, (float)(1.0 / d.CellX), (float)(1.0 / d.CellZ));
                Uniform[2] = new Vector4(0f, (float)d.@base, 0f, (float)d.WaterY);
                Uniform[3] = new Vector4(s.Deep.x, s.Deep.y, s.Deep.z, 0.95f);
                Uniform[4] = new Vector4(s.Shallow.x, s.Shallow.y, s.Shallow.z, 1.0f);
                Uniform[5] = new Vector4(s.Foam.x, s.Foam.y, s.Foam.z, 1.1f);
                Uniform[6] = new Vector4(s.SwellDir.x, s.SwellDir.y, 0.0035f, 1.0f);
                Uniform[7] = Vector4.zero;
            }
            if (!float.IsNaN(s.Absorption)) Uniform[3].w = s.Absorption;
            if (!float.IsNaN(s.Refraction)) Uniform[4].w = s.Refraction;
            if (!float.IsNaN(s.Caustics)) Uniform[5].w = s.Caustics;
            if (!float.IsNaN(s.Swell)) Uniform[6].z = s.Swell;
            if (!float.IsNaN(s.SwellSpeed)) Uniform[6].w = s.SwellSpeed;
        }

        /// <summary>Pushes <see cref="Uniform"/> to the material (call after changing it, e.g. a live parameter).</summary>
        public void ApplyUniform()
        {
            if (Material == null) return;
            Material.SetVector(DimsId, Uniform[0]);
            Material.SetVector(GridId, Uniform[1]);
            Material.SetVector(OriginId, Uniform[2]);
            Material.SetVector(DeepId, Uniform[3]);
            Material.SetVector(ShallowId, Uniform[4]);
            Material.SetVector(FoamId, Uniform[5]);
            Material.SetVector(SwellId, Uniform[6]);
            Material.SetVector(DbgId, Uniform[7]);
        }

        /// <summary>coast _debugView(k): 0 off, 2 bg, 3 floor pos, 4 T, 5 refl, 6 spec, 7 scat, 8 N, 9 (sh, fr, nv) NaN probes.</summary>
        public void SetDebugView(int k)
        {
            Uniform[7] = new Vector4(k, 0f, 0f, 0f);
            ApplyUniform();
        }

        private void AttachRenderer()
        {
            var ctx = _ctx;
            Transform node = string.IsNullOrEmpty(Settings.MeshKey) ? null : ctx.Find(Settings.MeshKey);
            MeshFilter mf = node != null ? node.GetComponent<MeshFilter>() : null;
            if (mf != null && mf.sharedMesh != null)
            {
                Renderer = node.GetComponent<MeshRenderer>();
                Mesh = mf.sharedMesh;
                node.gameObject.SetActive(true);   // BiomeLoader hides custom standIn=hide nodes
            }
            else
            {
                if (!string.IsNullOrEmpty(Settings.MeshKey))
                    Debug.LogWarning($"[Civilight] {ctx.BiomeId}: custom node '{Settings.MeshKey}' not found; building the sea mesh from dims + sim field.");
                var d = Dims;
                var field = Field;
                double hw = d.HalfWidth, hd = d.HalfDepth;
                field.Pack(Sim);                 // ghost-smoothed bedS in the b channel
                float[] t = field.Rgba;
                // wall bottom: base + min(H, level) = base + level - max(0, b); b from the (ghost-smoothed) bedS
                _ownedMesh = CoastWaterMesh.Build(d, (x, z) =>
                {
                    double gx = (x + hw) / d.CellX - 0.5, gz = (z + hd) / d.CellZ - 0.5;
                    int i = Math.Max(0, Math.Min(d.nx - 2, (int)Math.Floor(gx))), j = Math.Max(0, Math.Min(d.nz - 2, (int)Math.Floor(gz)));
                    double fx = Math.Max(0.0, Math.Min(1.0, gx - i)), fz = Math.Max(0.0, Math.Min(1.0, gz - j));
                    int c = j * d.nx + i;
                    double a = t[c * 4 + 2] + (t[(c + 1) * 4 + 2] - (double)t[c * 4 + 2]) * fx;
                    double b = t[(c + d.nx) * 4 + 2] + (t[(c + d.nx + 1) * 4 + 2] - (double)t[(c + d.nx) * 4 + 2]) * fx;
                    return Math.Max(0.0, a + (b - a) * fz);
                });
                _ownedMesh.name = $"{ctx.BiomeId}-sea";
                _ownedObject = new GameObject("custom:water (built)");
                _ownedObject.layer = ctx.Root != null ? ctx.Root.gameObject.layer : ctx.Layer;
                _ownedObject.transform.SetParent(ctx.Root, false);
                _ownedObject.AddComponent<MeshFilter>().sharedMesh = _ownedMesh;
                Renderer = _ownedObject.AddComponent<MeshRenderer>();
                Mesh = _ownedMesh;
            }
            if (Renderer == null) return;
            CivilightMaterialBinder.ConfigureRenderer(Renderer);
            Renderer.shadowCastingMode = ShadowCastingMode.Off;
            if (Material != null) Renderer.sharedMaterials = new[] { Material };
            // The vertex stage displaces the top by up to 0.1 (sim) + swell: widen the culling bounds.
            var bnd = Mesh.bounds;
            bnd.Expand(new Vector3(0f, 0.3f, 0f));
            Mesh.bounds = bnd;
        }

        // ───────────────────────────── per frame ─────────────────────────────

        /// <summary>The whole coast update (coast.js:707-715): advance (dt clamped 0.1), pack, upload.</summary>
        public void Tick(float t, float dt)
        {
            if (_disposed || Sim == null) return;
            Advance(dt);
            Upload();
        }

        /// <summary>sim.advance(min(dt, 0.1)). Returns the substep count.</summary>
        public int Advance(double dt) => _disposed || Sim == null ? 0 : Sim.Advance(Math.Min(dt, 0.1));

        /// <summary>pack() + writeTexture + the biome root matrix (the root may move in a grid stage).</summary>
        public void Upload()
        {
            if (_disposed || Sim == null || SimTexture == null) return;
            Field.Pack(Sim);
            SimTexture.SetPixelData(Field.Rgba, 0);
            SimTexture.Apply(false, false);
            if (Material != null) Material.SetMatrix(EngineToWorldId, EngineToWorld());
        }

        private Matrix4x4 EngineToWorld() =>
            _ctx.Frame != null ? _ctx.Frame.EngineToWorld : EngineSpace.EngineToWorld(_ctx.Root);

        private Matrix4x4 WorldToEngine() =>
            _ctx.Frame != null ? _ctx.Frame.WorldToEngine : EngineSpace.WorldToEngine(_ctx.Root);

        // ───────────────────────────── pointer ─────────────────────────────

        /// <summary>
        /// The web's hitWater: the pointer ray against the still-water plane (engine y = base + level), accepted on a
        /// wet cell. x, z are engine space (footprint-centred).
        /// </summary>
        public bool HitWater(in CivPointer e, out double x, out double z) => HitPlane(e, Dims.WaterY, true, out x, out z);

        /// <summary>Ray vs. the horizontal plane engine y = <paramref name="planeY"/>; optionally only on wet cells.</summary>
        public bool HitPlane(in CivPointer e, double planeY, bool wetOnly, out double x, out double z)
        {
            x = z = 0;
            if (Sim == null) return false;
            // CivPointer carries the Unity world ray with x negated (CivilightPointerRouter); go back to Unity world and
            // into this biome's engine space (root-relative, so an offset grid slot still hits its own sea).
            var w2e = WorldToEngine();
            Vector3 o = w2e.MultiplyPoint3x4(EngineSpace.ToUnityPos(e.RayOrigin));
            Vector3 dir = w2e.MultiplyVector(EngineSpace.ToUnityDir(e.RayDir));
            double dy = dir.y;
            if (Math.Abs(dy) < 1e-6) return false;
            double k = (planeY - o.y) / dy;
            if (k < 0) return false;
            x = o.x + dir.x * k;
            z = o.z + dir.z * k;
            int c = Sim.CellAt(x, z);
            if (c < 0) return false;
            return !wetOnly || Sim.Wet[c] != 0;
        }

        /// <summary>
        /// coast.js onPointer (:739-763): press on the water = poke, drag = wake along the path, up/cancel releases.
        /// Returns true when consumed (a Down that hits the water owns the pointer). Tap events are ignored.
        /// </summary>
        public bool HandlePointer(in CivPointer e) => HandlePointer(e, Settings.Pointer);

        public bool HandlePointer(in CivPointer e, CoastPointerSettings p)
        {
            if (_disposed || Sim == null) return false;
            switch (e.Kind)
            {
                case CivPointerKind.Down:
                {
                    if (!HitWater(e, out var x, out var z)) return false;
                    Sim.Poke(x, z, p.PokeAmp, p.PokeSigma, p.PokeSplash);
                    _drags[e.PointerId] = new Drag { HasP = true, X = x, Z = z, T = e.TimeSec };
                    return true;
                }
                case CivPointerKind.Up:
                case CivPointerKind.Cancel:
                    return _drags.Remove(e.PointerId);
                case CivPointerKind.Move:
                {
                    if (!_drags.TryGetValue(e.PointerId, out var d)) return false;
                    double now = e.TimeSec;
                    if (!HitWater(e, out var x, out var z))
                    {
                        d.HasP = false; d.T = now;
                        _drags[e.PointerId] = d;
                        return true;
                    }
                    if (d.HasP) Sim.Wake(d.X, d.Z, x, z, now - d.T, p.WakeAmp, p.WakeSigma, p.WakeSplash);
                    d.HasP = true; d.X = x; d.Z = z; d.T = now;
                    _drags[e.PointerId] = d;
                    return true;
                }
                default:
                    return false;
            }
        }

        /// <summary>True while a pointer drags on this sea.</summary>
        public bool IsDragging(int pointerId) => _drags.ContainsKey(pointerId);

        // ───────────────────────────── teardown ─────────────────────────────

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            _drags.Clear();
            if (Renderer != null && _ownedObject == null) Renderer.gameObject.SetActive(false);
            DestroyObj(_ownedObject);
            DestroyObj(_ownedMesh);
            DestroyObj(Material);
            DestroyObj(SimTexture);
            _ownedObject = null; _ownedMesh = null; Material = null; SimTexture = null;
        }

        private static void DestroyObj(UnityEngine.Object o)
        {
            if (o == null) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(o);
            else UnityEngine.Object.DestroyImmediate(o);
        }
    }
}
