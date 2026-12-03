using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Scripting;
using global::Civilight.Unity.Civilight.Core;
using global::Civilight.Unity.Civilight.Shared.Boids;
using global::Civilight.Unity.Civilight.Shared.Pick;

namespace Civilight.Unity.Biomes.Coral
{
    /// <summary>
    /// 산호초 지대 (scenes/coral-reef.js createCoralReef). The static diorama (floor top, skirt, 11 rock outcrops) comes from the
    /// glb as Civilight/Standard items; this script owns everything the web scene draws or moves itself:
    ///   - the reef (glb custom:reef + custom:reef:sway) with Civilight/CoralReef: material id in uv.y, vertex sway with the
    ///     shared surge, micro relief, translucency, fluorescence (onOpaque draws 1-2, queue 2000);
    ///   - 62 fish through the shared ReefFishSim + FishRenderer (chromis, anthias, angelfish, blue tang, parrotfish, clownfish)
    ///     (onOpaque draw 3), the eagle ray (glb custom:ray, Civilight/CoralRay, draw 4) and the bubbles (CoralBubbles, draw 5);
    ///   - the water cube (glb custom:water, Civilight/CoralWater): refraction, absorption, height in-scatter, caustics, shafts
    ///     (onTransparent, queue 3100);
    ///   - update: the web steps fish, ray and bubbles together in 1/60 substeps on one rng, so this class owns the substep loop
    ///     and calls the fish sim once per substep;
    ///   - press (pointerdown): the tap ray scatters the fish within 0.6 of it for 3 s (the ray also speeds up 1.6x) and 40 bubbles
    ///     rise from where the ray meets the reef. Returns false, so the same drag still orbits the camera.
    /// Viewer params live: sway, caustics, shafts, absorption, depthDarken. seed / density change the layout (re-extract);
    /// fish (school size) applies at Setup.
    /// </summary>
    [Preserve]
    [CivilightBiome("coral")]
    public sealed class CoralBiome : ICivilightBiome, ICivTunable
    {
        public string Id => "coral";

        public const string ReefResource = "CivilightMaterials/CoralReef";
        public const string RayResource = "CivilightMaterials/CoralRay";
        public const string WaterResource = "CivilightMaterials/CoralWater";
        public const string ReefShader = "Civilight/CoralReef";
        public const string RayShader = "Civilight/CoralRay";
        public const string WaterShader = "Civilight/CoralWater";
        private const string WaterEntry = "coral-reef-water";
        private const string ObstaclesEntry = "coral-obstacles";
        private const string HostsEntry = "coral-hosts";
        /// <summary>onTransparent draw: after the transmissive items (3000..3099) like the web hook.</summary>
        private const int WaterQueue = 3100;

        private static readonly int PrmId = Shader.PropertyToID("_RPrm");
        private static readonly int WaterE2WId = Shader.PropertyToID("_REngineToWorld");
        private static readonly int RayE2WId = Shader.PropertyToID("_RayE2W");
        private static readonly int Ray0Id = Shader.PropertyToID("_Ray0");
        private static readonly int Ray1Id = Shader.PropertyToID("_Ray1");
        private static readonly int[] WaterIds =
        {
            Shader.PropertyToID("_RDims"), Shader.PropertyToID("_ROrigin"), Shader.PropertyToID("_RDeep"), Shader.PropertyToID("_RScat"),
            Shader.PropertyToID("_RFx"), Shader.PropertyToID("_RLow"), Shader.PropertyToID("_RFlr"),
        };

        // web: SURGE = V.norm([0.62, 0, 0.78]) (direction of the back-and-forth swell over the reef)
        private static readonly Vector2 Surge = NormSurge();

        private BiomeContext _ctx;
        private float _base, _wl, _hw, _hd, _r;
        private CoralGround _ground;
        private ReefFishSim _sim;
        private FishRenderer _fish;
        private CoralBubbles _bubbles;
        private Material _reefMat, _rayMat, _waterMat;
        private readonly Vector4[] _water = new Vector4[7];
        private float _tick;
        private float _lastSway = float.NaN, _lastCaustics = float.NaN, _lastShafts = float.NaN, _lastAbsorb = float.NaN, _lastDarken = float.NaN;
        // tune: water colour (linear), null = the scene's own; and the fish counts the life was built with
        private Vector3? _tuneWater;
        private int _fishKey = -1;

        // eagle ray (coral-reef.js :1658, :1784-1790)
        private float _rayA;
        private Vector3 _rayP = new Vector3(0f, 1.512f, 0f), _rayH = Vector3.right;
        private float _rayPh;
        private const float RayScale = 0.5f;

        [Preserve]
        public CoralBiome() { }

        private static Vector2 NormSurge()
        {
            float l = Mathf.Sqrt(0.62f * 0.62f + 0.78f * 0.78f);
            return new Vector2(0.62f / l, 0.78f / l);
        }

        public void Setup(BiomeContext ctx)
        {
            _ctx = ctx;
            // Layout from the sidecar water block (ReefW: dims = half width, half depth, corner radius; origin = centre x, block
            // bottom y, centre z, water level y), else CORAL_REEF_DIMS (slab 2.3 x 2.3 r 0.24, base 0.012, level 2.3).
            var wu = ctx.Data != null ? ctx.Data.Floats(WaterEntry) : null;
            if (wu != null && wu.Length >= 28)
            {
                _hw = wu[0]; _hd = wu[1]; _r = wu[2];
                _base = wu[5]; _wl = wu[7];
            }
            else
            {
                _hw = 1.15f; _hd = 1.15f; _r = 0.24f;
                _base = 0.012f; _wl = 0.012f + 2.3f;
            }

            _ground = CoralGround.FromSidecar(ctx.Data, _base);
            if (_ground == null) Debug.LogError("[Civilight] coral: sidecar 'coral-height' missing; fish and the tap pick have no reef floor.");

            SetupMaterials(ctx);
            SetupLife(ctx);
            ApplyParams(true);
        }

        // ───────────────────────────── nodes + materials ─────────────────────────────

        private static Material LoadMaterial(string resource, string shaderName)
        {
            var template = Resources.Load<Material>(resource);
            if (template != null && template.shader != null && template.shader.isSupported) return new Material(template);
            var sh = Shader.Find(shaderName);
            if (sh != null && sh.isSupported) return new Material(sh);
            return null;
        }

        private void SetupMaterials(BiomeContext ctx)
        {
            _reefMat = LoadMaterial(ReefResource, ReefShader);
            _rayMat = LoadMaterial(RayResource, RayShader);
            _waterMat = LoadMaterial(WaterResource, WaterShader);
            if (_reefMat == null || _rayMat == null || _waterMat == null)
                Debug.LogError("[Civilight] coral: shader missing from the build (Resources/CivilightMaterials/Coral{Reef,Ray,Water}.mat are created by " +
                               "CoralShaderSetup on editor load / pre-build); the reef, ray or water is not drawn.");
            if (_reefMat != null) { _reefMat.name = "coral-reef"; _reefMat.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Geometry; }
            if (_rayMat != null) { _rayMat.name = "coral-ray"; _rayMat.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Geometry; }
            if (_waterMat != null) { _waterMat.name = "coral-water"; _waterMat.renderQueue = WaterQueue; }

            Bind(ctx, "reef", _reefMat, 0.4f, false);
            Bind(ctx, "reef:sway", _reefMat, 0.4f, false);
            Bind(ctx, "ray", _rayMat, 0f, true);       // placed by its vertex shader anywhere in the cube: cull on the cube, not the mesh
            Bind(ctx, "water", _waterMat, 0.3f, false);
            var fish = ctx.Find("fish");   // the instanced fish base mesh: FishRenderer draws its own, un-mirrored meshes
            if (fish != null) fish.gameObject.SetActive(false);

            // water uniform (ReefW): the sidecar block of the extraction, viewer params applied by ApplyParams
            var u = ctx.Data != null ? ctx.Data.Floats(WaterEntry) : null;
            if (u != null && u.Length >= 28)
                for (int k = 0; k < 7; k++) _water[k] = new Vector4(u[k * 4], u[k * 4 + 1], u[k * 4 + 2], u[k * 4 + 3]);
            else
            {
                Debug.LogWarning("[Civilight] coral: sidecar 'coral-reef-water' missing; using the scene defaults (coral-reef.js:1771-1778).");
                float w = _hw, d = _hd;
                _water[0] = new Vector4(w, d, _r, 0f);
                _water[1] = new Vector4(0f, _base, 0f, _wl);
                _water[2] = new Vector4(0.0232f, 0.2384f, 0.5149f, 0.2f);
                _water[3] = new Vector4(0.0103f, 0.15f, 0.3712f, 0.4f);
                _water[4] = new Vector4(1.3f, 1.15f, 0.002f, 0.32f);
                _water[5] = new Vector4(0.0018f, 0.0185f, 0.0578f, 1.6f);
                _water[6] = new Vector4(0.11f, 0.72f, -0.04f, 0f);
            }
        }

        /// <summary>
        /// Activates the custom node <paramref name="key"/>, gives it <paramref name="mat"/> and widens its culling bounds
        /// (by <paramref name="expand"/>, or to the whole water cube when <paramref name="cubeBounds"/>).
        /// </summary>
        private void Bind(BiomeContext ctx, string key, Material mat, float expand, bool cubeBounds)
        {
            var node = ctx.Find(key);
            if (node == null) { Debug.LogWarning($"[Civilight] coral: custom node '{key}' not found in the glb."); return; }
            var mr = node.GetComponent<MeshRenderer>();
            var mf = node.GetComponent<MeshFilter>();
            if (mat == null) { node.gameObject.SetActive(false); return; }
            node.gameObject.SetActive(true);   // BiomeLoader hides standIn=hide nodes
            if (mr != null)
            {
                CivilightMaterialBinder.ConfigureRenderer(mr);
                mr.sharedMaterials = new[] { mat };
            }
            if (mf != null && mf.sharedMesh != null)
            {
                // The vertex stages move vertices (sway, wave, flap, placement): keep Unity from culling on the raw bounds.
                if (cubeBounds)
                {
                    float full = Mathf.Max((_hw + 0.1f) * 2f, _wl - _base + 0.2f);
                    mf.sharedMesh.bounds = new Bounds(new Vector3(0f, (_base + _wl) * 0.5f, 0f), new Vector3(full, full, full));
                }
                else
                {
                    var b = mf.sharedMesh.bounds;
                    b.Expand(expand);
                    mf.sharedMesh.bounds = b;
                }
            }
        }

        // ───────────────────────────── life ─────────────────────────────

        private static int JsRound(float x) => Mathf.FloorToInt(x + 0.5f);

        private List<Vector4> ReadVec4(string entry)
        {
            var list = new List<Vector4>();
            var f = _ctx.Data != null ? _ctx.Data.Floats(entry) : null;
            if (f != null)
                for (int k = 0; k + 3 < f.Length; k += 4) list.Add(new Vector4(f[k], f[k + 1], f[k + 2], f[k + 3]));
            return list;
        }

        private void SetupLife(BiomeContext ctx)
        {
            var obstacles = ReadVec4(ObstaclesEntry);
            var hosts = ReadVec4(HostsEntry);
            var p = new ReefFishParams
            {
                Variant = ReefVariant.Coral,
                Seed = Mathf.RoundToInt(ctx.Param("seed", 7f)),
                Base = _base,
                WaterLevel = _wl,
                SlabHalfWidth = _hw,
                SlabHalfDepth = _hd,
                SlabRadius = _r,
                Ground = _ground != null ? (Func<float, float, float>)_ground.Ground : (x, z) => _base + 0.1f,
                Obstacles = obstacles,
            };
            _sim = new ReefFishSim(p);
            Func<float> rng = _sim.Rand;
            float b = _base;
            float fishScale = ctx.Param("fish", 1f);
            _fishKey = FishKey(fishScale);

            // coral-reef.js:1623-1634 (spawn order = rng stream order)
            _sim.SpawnCoral(JsRound(32f * fishScale), School(0, 0, "#58C8EA", "#E8F8FF", 1.15f, 0.1f, 0.12f, 0.3f), () => new Vector3(0.2f, b + 1.15f, 0.2f));
            _sim.SpawnCoral(JsRound(22f * fishScale), School(1, 0, "#FF7A3A", "#FFE04A", 1.1f, 0.095f, 0.1f, 0.26f), () => new Vector3(-0.35f, b + 0.95f, -0.1f));
            _sim.SpawnCoral(2, Solo(2, "#F2D23A", "#2A6AD8", 1.9f, 0.17f, 0.06f, 0.14f), () => new Vector3((rng() - 0.5f) * 1.2f, b + 0.85f, (rng() - 0.5f) * 1.2f));
            _sim.SpawnCoral(2, Solo(1, "#2A5ADC", "#F2D23A", 1.55f, 0.14f, 0.08f, 0.18f), () => new Vector3((rng() - 0.5f) * 1.2f, b + 1.0f, (rng() - 0.5f) * 1.2f));
            _sim.SpawnCoral(1, Solo(3, "#2EB8A0", "#F07AB0", 1.25f, 0.24f, 0.07f, 0.15f), () => new Vector3(0.3f, b + 0.8f, 0.5f));
            for (int i = 0; i < Mathf.Min(2, hosts.Count); i++)
            {
                Vector4 hst = hosts[i];
                var clown = new FishSpec
                {
                    Kind = FishKind.Clown, Species = 4, CA = CivColor.Linear("#FF6A1A"), CB = CivColor.Linear("#FFFFFF"),
                    Hgt = 1.3f, Size = 0.06f, Speed = new Vector2(0.03f, 0.12f), Host = hst,
                };
                _sim.SpawnCoral(i == 0 ? 2 : 1, clown, () => new Vector3(hst.x, hst.y + 0.04f, hst.z));
            }
            _rayA = rng() * 6.28f;   // const ray = { a: rng() * 6.28, ... } comes after the spawns

            _fish = FishRenderer.Create(FishStyle.Coral, ctx.Root, ctx.Layer);
            _fish.BoundsCenterEngine = new Vector3(0f, _base + 1.15f, 0f);
            _fish.BoundsHalfSizeEngine = new Vector3(1.7f, 1.7f, 1.7f);

            _bubbles = new CoralBubbles(ctx, rng, _wl, Surge);
        }

        /// <summary>The two school sizes that the viewer param fish scales (the only thing it changes).</summary>
        private static int FishKey(float fishScale) => JsRound(32f * fishScale) * 1000 + JsRound(22f * fishScale);

        /// <summary>
        /// Live change of the viewer param fish: the web builds the life once at creation, so a new value rebuilds it (sim,
        /// fish draw, bubbles) with the scene seed, like a re-created scene. The ray keeps its place on its loop.
        /// </summary>
        private void RebuildLifeIfFishChanged()
        {
            if (_sim == null || FishKey(_ctx.Param("fish", 1f)) == _fishKey) return;
            float rayA = _rayA;
            _fish?.Dispose();
            _fish = null;
            _bubbles?.Dispose();
            _bubbles = null;
            _sim = null;
            SetupLife(_ctx);
            _rayA = rayA;
        }

        /// <summary>
        /// Tune water. The reef water has three colours: deep (kept after 1 unit, the absorption tint) and the in-scatter
        /// pair (under the surface, at the floor), which is what the cube mostly shows. The tune replaces deep, and gives
        /// the scatter pair its hue at their own brightness (luminance kept), so the picked colour is what the water reads as.
        /// </summary>
        public void ApplyTune(BiomeTune tune)
        {
            _tuneWater = tune != null ? tune.Water : null;
            ApplyParams(true);
        }

        private static float Luma(Vector4 c) => 0.2126f * c.x + 0.7152f * c.y + 0.0722f * c.z;

        /// <summary><paramref name="slot"/>'s rgb with the hue of <paramref name="tint"/> and its own luminance (w kept).</summary>
        private static Vector4 Retint(Vector4 slot, Vector3 tint)
        {
            float k = Mathf.Min(8f, Luma(slot) / Mathf.Max(1e-3f, Luma(tint)));
            return new Vector4(tint.x * k, tint.y * k, tint.z * k, slot.w);
        }

        private static FishSpec School(int group, int species, string a, string b, float hgt, float size, float vMin, float vMax) => new FishSpec
        {
            Kind = FishKind.School, Group = group, Species = species, CA = CivColor.Linear(a), CB = CivColor.Linear(b),
            Hgt = hgt, Size = size, Speed = new Vector2(vMin, vMax),
        };

        private static FishSpec Solo(int species, string a, string b, float hgt, float size, float vMin, float vMax) => new FishSpec
        {
            Kind = FishKind.Solo, Species = species, CA = CivColor.Linear(a), CB = CivColor.Linear(b),
            Hgt = hgt, Size = size, Speed = new Vector2(vMin, vMax),
        };

        // ───────────────────────────── per frame ─────────────────────────────

        public void Tick(float t, float dt)
        {
            if (_ctx == null) return;
            var e2w = _ctx.Frame != null ? _ctx.Frame.EngineToWorld : EngineSpace.EngineToWorld(_ctx.Root);
            if (_waterMat != null) _waterMat.SetMatrix(WaterE2WId, e2w);
            if (_rayMat != null) _rayMat.SetMatrix(RayE2WId, e2w);
            ApplyParams(false);
            RebuildLifeIfFishChanged();

            if (_sim != null)
            {
                // update(t, dt) (coral-reef.js:1832-1840): clamp 0.1, 1/60 substeps; each one steps fish, ray, bubbles.
                // ReefFishSim.Update is called once per substep (h <= 1/60 is exactly one of its steps; it skips repeated t,
                // so every call gets a different one).
                float rem = Mathf.Min(Mathf.Max(dt, 0f), 0.1f);
                while (rem > 1e-6f)
                {
                    float h = Mathf.Min(rem, 1f / 60f);
                    _tick = _tick >= 1000000f ? 1f : _tick + 1f;
                    _sim.Update(_tick, h);
                    float simT = _sim.SimTime;
                    StepRay(h);
                    if (_bubbles != null) _bubbles.Step(simT, h);
                    rem -= h;
                }
                _fish?.Draw(_sim.Fish);
            }
            _bubbles?.Upload();

            if (_rayMat != null)
            {
                _rayMat.SetVector(Ray0Id, new Vector4(_rayP.x, _rayP.y, _rayP.z, RayScale));
                _rayMat.SetVector(Ray1Id, new Vector4(_rayH.x, _rayH.y, _rayH.z, _rayPh));
            }
        }

        /// <summary>The eagle ray's slow banked loop over the reef (coral-reef.js:1783-1790), speeds up 1.6x while a tap threat is active.</summary>
        private void StepRay(float dt)
        {
            _rayA += dt * 0.16f * (_sim.HasThreat ? 1.6f : 1f);
            float a = _rayA;
            var np = new Vector3(Mathf.Cos(a) * 0.52f, _base + 1.55f + 0.12f * Mathf.Sin(a * 2.0f + 0.7f), Mathf.Sin(a) * 0.4f);
            Vector3 dv = np - _rayP;
            if (dv.magnitude > 1e-6f)
            {
                Vector3 hv = FishSim.Norm(dv);
                float k = 1f - Mathf.Exp(-dt * 4f);
                _rayH = FishSim.Norm(_rayH + (hv - _rayH) * k);
            }
            _rayP = np;
            _rayPh += dt * 2.1f;
        }

        /// <summary>Viewer params and the material blocks. Cheap: only changed values are written.</summary>
        private void ApplyParams(bool force)
        {
            if (_ctx == null) return;
            float sway = _ctx.Param("sway", 1f);
            if (force || sway != _lastSway)
            {
                _lastSway = sway;
                if (_reefMat != null) _reefMat.SetVector(PrmId, new Vector4(sway, 1f, Surge.x, Surge.y));
            }
            float absorb = _ctx.Param("absorption", _water[2].w);
            float caustics = _ctx.Param("caustics", _water[4].x);
            float shafts = _ctx.Param("shafts", _water[4].y);
            float darken = _ctx.Param("depthDarken", _water[4].w);
            if (force || absorb != _lastAbsorb || caustics != _lastCaustics || shafts != _lastShafts || darken != _lastDarken)
            {
                _lastAbsorb = absorb; _lastCaustics = caustics; _lastShafts = shafts; _lastDarken = darken;
                var w = (Vector4[])_water.Clone();
                w[2].w = absorb;
                w[4].x = caustics;
                w[4].y = shafts;
                w[4].w = darken;
                if (_tuneWater.HasValue)
                {
                    Vector3 c = _tuneWater.Value;
                    w[2] = new Vector4(c.x, c.y, c.z, w[2].w);
                    w[3] = Retint(w[3], c);
                    w[5] = Retint(w[5], c);
                }
                if (_waterMat != null)
                    for (int k = 0; k < 7; k++) _waterMat.SetVector(WaterIds[k], w[k]);
            }
        }

        // ───────────────────────────── pointer ─────────────────────────────

        /// <summary>
        /// coral-reef.js onPointer (:1957-1983): pointerdown inside the cube scatters the fish away from the tap ray and releases
        /// 40 bubbles where the ray meets the reef (or mid-water). Always false, so the drag still orbits the camera.
        /// </summary>
        public bool OnPointer(in CivPointer e)
        {
            if (e.Kind != CivPointerKind.Down || _sim == null || _ctx == null) return false;
            var ray = CivRay.FromPointer(e, _ctx.Root);
            Func<float, float, float> ground = _ground != null ? (Func<float, float, float>)_ground.Ground : (x, z) => _base + 0.1f;
            if (!CivPickShapes.ReefBurstPoint(ray, _base, _wl, _hw * 2f, _hd * 2f, _r, ground, out Vector3 at)) return false;
            _sim.Scatter(ray.O, ray.D);
            _bubbles?.Emit(new Vector3(at.x, at.y + 0.01f, at.z), 40, 0.08f, 0.008f, 0.032f);
            return false;
        }

        public void Dispose()
        {
            _fish?.Dispose();
            _fish = null;
            _bubbles?.Dispose();
            _bubbles = null;
            if (_reefMat != null) UnityEngine.Object.Destroy(_reefMat);
            if (_rayMat != null) UnityEngine.Object.Destroy(_rayMat);
            if (_waterMat != null) UnityEngine.Object.Destroy(_waterMat);
            _reefMat = _rayMat = _waterMat = null;
            _sim = null;
            _ctx = null;
        }
    }
}
