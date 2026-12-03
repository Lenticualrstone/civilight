using UnityEngine;
using UnityEngine.Scripting;
using global::Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Biomes.River
{
    /// <summary>
    /// 강 (scenes/river.js createRiver). The static diorama (floor, terrain, skirt, 4 boulders, pebbles, bridge wood /
    /// frame / stones, grass) comes from the glb as Civilight/Standard items; this script owns what the web scene
    /// draws through its onTransparent hook: the water, a Civilight/RiverWater draw on the glb's custom:water mesh
    /// (queue 3100) fed by the sidecar flow / bed bake ("river-data", RGBA32F 192x192) and the RiverU block ("river-water").
    ///
    /// Motion: none on the CPU. river.js update() is a no-op (the water is time-driven by _CivTime in the shader), the
    /// scene has no tap or press handling (viewer.html: tap false), so OnPointer returns false.
    /// Viewer params, live every Tick: flow, ripples, foam, absorption, caustics (RiverU scalars); bridge hides the
    /// bridge items (glb 8, 9, 10), grass hides the grass item (11). seed changes the whole layout and needs a
    /// re-extraction (a scene.json change, like coast).
    ///
    /// REUSE BY RAINFOREST (rainforest.js:1730-1757 runs river.js WATER_WGSL with one patch, a ripple ring read from
    /// the uniform's spare vec4): do not fork the shader. In the rainforest biome:
    /// <code>
    ///   var s = new RiverWaterSettings
    ///   {
    ///       MeshKey = "water", DataEntry = "rainforest-water", UniformEntry = "rainforest-wateru",   // scene.json sidecar names
    ///       Dims = RiverDims.Load(ctx.BiomeId),   // slab, base, level, tex (all present in RAINFOREST_DIMS), only used without the sidecar uniform
    ///       Absorption = ctx.Param("absorption", float.NaN) ...,
    ///   };
    ///   _water = RiverWaterSurface.Create(ctx, s);
    ///   // Tick:   _water.Tick();
    ///   // press:  _water.SetRipple(new Vector2(x, z), t, amplitude);   // = RU.pad = (x, z, t, amp); amplitude 0 = off
    /// </code>
    /// What is parameterised (all material vectors, no keywords, one shader variant): the flow / bed texture and its
    /// grid (_RiverData, _RGrid, separate cell x / z), the block footprint and corner radius (_RDims), the origin and
    /// water level (_ROrigin), colours and absorption / refraction / caustics (_RDeep, _RShallow, _RFoam),
    /// flow / ripple / foam strength (_RFlow) and the ripple ring (_RPad). The mesh must follow the river convention:
    /// COLOR_0.x = 1 on the flat top, COLOR_0.y = 1 on glass walls, engine-space positions and normals.
    /// The sidecar names, the scalar defaults (rainforest: absorption 0.95, caustics 1.0, ripples 0.9) and the
    /// wl = base + level origin come from that biome's own RiverU block, which RiverWaterSurface reads as is.
    /// </summary>
    [Preserve]
    [CivilightBiome("river")]
    public sealed class RiverBiome : ICivilightBiome, ICivTunable
    {
        public string Id => "river";

        private BiomeContext _ctx;
        private RiverWaterSurface _water;
        private float _absorption = float.NaN, _caustics = float.NaN, _flow = float.NaN, _ripples = float.NaN, _foam = float.NaN, _refraction = float.NaN;
        private readonly CivTuneRgb _body = new CivTuneRgb();
        private bool _bridgeOn = true, _grassOn = true;

        [Preserve]
        public RiverBiome() { }

        public void Setup(BiomeContext ctx)
        {
            _ctx = ctx;
            var s = new RiverWaterSettings
            {
                MeshKey = "water",
                DataEntry = "river-data",
                UniformEntry = "river-water",
                Dims = RiverDims.Load(ctx.BiomeId),
                Absorption = ctx.Param("absorption", float.NaN),
                Refraction = ctx.Param("refraction", float.NaN),
                Caustics = ctx.Param("caustics", float.NaN),
                Flow = ctx.Param("flow", float.NaN),
                Ripples = ctx.Param("ripples", float.NaN),
                FoamAmount = ctx.Param("foam", float.NaN),
            };
            ApplyPalette(ctx, s);
            _water = RiverWaterSurface.Create(ctx, s);
            ReadParams();

            ApplyToggles();
        }

        public void Tick(float t, float dt)
        {
            if (_ctx != null) ApplyToggles();
            if (_water == null) return;
            if (ReadParams())
                _water.SetScalars(_absorption, _refraction, _caustics, _flow, _ripples, _foam);
            _water.Flush();
        }

        /// <summary>Tune water = the deep colour (RiverU.deep rgb).</summary>
        public void ApplyTune(BiomeTune tune)
        {
            if (_water == null) return;
            if (_body.Apply(ref _water.Uniform[3], tune != null ? tune.Water : null)) _water.ApplyUniform();
        }


        public bool OnPointer(in CivPointer e) => false;

        public void Dispose()
        {
            _water?.Dispose();
            _water = null;
            _ctx = null;
        }

        /// <summary>Re-reads the live params; true when one changed.</summary>
        private bool ReadParams()
        {
            if (_ctx == null) return false;
            float a = _ctx.Param("absorption", float.NaN), c = _ctx.Param("caustics", float.NaN), f = _ctx.Param("flow", float.NaN);
            float r = _ctx.Param("ripples", float.NaN), fo = _ctx.Param("foam", float.NaN), rf = _ctx.Param("refraction", float.NaN);
            bool changed = !Same(a, _absorption) || !Same(c, _caustics) || !Same(f, _flow) || !Same(r, _ripples) || !Same(fo, _foam) || !Same(rf, _refraction);
            _absorption = a; _caustics = c; _flow = f; _ripples = r; _foam = fo; _refraction = rf;
            return changed;
        }

        private static bool Same(float a, float b) => (float.IsNaN(a) && float.IsNaN(b)) || a == b;

        /// <summary>bridge: false drops wood / frame / stones (items 8, 9, 10); grass: false drops item 11 (river.js:593-596 add order).</summary>
        private void ApplyToggles()
        {
            bool bridge = _ctx.Param("bridge", 1f) >= 0.5f, grass = _ctx.Param("grass", 1f) >= 0.5f;
            if (bridge != _bridgeOn)
            {
                _bridgeOn = bridge;
                foreach (var key in new[] { "8", "9", "10" }) SetActive(key, bridge);
            }
            if (grass != _grassOn)
            {
                _grassOn = grass;
                SetActive("11", grass);
            }
        }

        private void SetActive(string key, bool on)
        {
            var t = _ctx.Find(key);
            if (t != null) t.gameObject.SetActive(on);
        }

        /// <summary>Uniform colours when the sidecar uniform is missing: scene.json palette (water, shallow, foam).</summary>
        private static void ApplyPalette(BiomeContext ctx, RiverWaterSettings s)
        {
            var entries = ctx.Meta?.palette?.entries;
            if (entries == null) return;
            foreach (var e in entries)
            {
                if (e == null || e.linear == null || e.linear.Length < 3) continue;
                var c = new Vector3(e.linear[0], e.linear[1], e.linear[2]);
                if (e.key == "water") s.Deep = c;
                else if (e.key == "shallow") s.Shallow = c;
                else if (e.key == "foam") s.Foam = c;
            }
        }
    }
}
