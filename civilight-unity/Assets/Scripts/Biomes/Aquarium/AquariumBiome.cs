using UnityEngine;
using UnityEngine.Scripting;
using global::Civilight.Unity.Civilight.Core;
using global::Civilight.Unity.Civilight.Shared.Boids;

namespace Civilight.Unity.Biomes.Aquarium
{
    /// <summary>
    /// 아쿠아리움 (scenes/aquarium.js createAquarium). The static diorama (floor, sand top + cut skirt, 9 rocks, pebbles)
    /// comes from the glb as Civilight/Standard items. This script owns what the web scene draws through its hooks:
    ///   - the school: AquariumFishSim (CPU boids, aquarium.js stepBoids) + FishRenderer (instanced fish, tail wiggle in the
    ///     vertex shader, Civilight/Fish style Aquarium); the glb's custom:fish node (the rest-pose mesh) stays hidden
    ///   - the kelp / seagrass: the glb's custom:kelp mesh on Civilight/AquariumKelp (vertex-shader sway)
    ///   - the water body: the glb's custom:water mesh on Civilight/AquariumWater (queue 3100)
    ///
    /// Motion (all of scene.update): boids + tail phase (Tick), kelp sway and the surface waves / caustics / shafts are
    /// time-driven by _CivTime in the shaders. No pointer handling in the web scene (tap false, no onPointer): OnPointer
    /// returns false.
    /// Viewer params, live every Tick: caustics, shafts, absorption, waves (AquaW), sway (kelp), fish (rebuilds the school
    /// with the same seed). seed changes the layout (sand, rocks, plants) and needs a re-extraction, like coast.
    /// </summary>
    [Preserve]
    [CivilightBiome("aquarium")]
    public sealed class AquariumBiome : ICivilightBiome, ICivTunable
    {
        public string Id => "aquarium";

        private BiomeContext _ctx;
        private AquariumPalette _pal;
        private AquariumWorld _world;
        private AquariumWater _water;
        private AquariumKelp _kelp;
        private AquariumFishSim _sim;
        private FishRenderer _fish;
        private int _fishCount = -1;
        private readonly CivTuneRgb _body = new CivTuneRgb();
        private float _caustics = float.NaN, _shafts = float.NaN, _absorption = float.NaN, _refraction = float.NaN, _waves = float.NaN, _sway = float.NaN;

        [Preserve]
        public AquariumBiome() { }

        public void Setup(BiomeContext ctx)
        {
            _ctx = ctx;
            _pal = AquariumPalette.From(ctx.Meta);
            _world = AquariumWorld.Load(ctx);

            // custom:fish is the rest-pose fish mesh: the instanced draw replaces it
            var fishNode = ctx.Find("fish");
            if (fishNode != null) fishNode.gameObject.SetActive(false);

            _water = AquariumWater.Create(ctx, _pal,
                ctx.Param("caustics", 1.2f), ctx.Param("shafts", 1.0f), ctx.Param("absorption", 0.18f), ctx.Param("refraction", 0.4f), ctx.Param("waves", 0.0022f));
            _kelp = AquariumKelp.Create(ctx, ctx.Param("sway", 1f));
            ReadParams();

            _fish = FishRenderer.Create(FishStyle.Aquarium, ctx.Root, ctx.Layer);
            _fish.SetAccent(_pal.Accent);
            RebuildSchool(Mathf.RoundToInt(ctx.Param("fish", 22f)));
        }

        public void Tick(float t, float dt)
        {
            if (_ctx == null) return;
            int count = Mathf.RoundToInt(_ctx.Param("fish", 22f));
            if (count != _fishCount) RebuildSchool(count);

            if (_sim != null && _fish != null)
            {
                _sim.Update(t, dt);
                _fish.Draw(_sim.Fish);
            }

            if (ReadParams())
            {
                _water?.SetScalars(_caustics, _shafts, _absorption, _refraction, _waves);
                _kelp?.SetSway(_sway);
            }
            _water?.Tick();
            _kelp?.Tick();
        }

        public bool OnPointer(in CivPointer e) => false;

        /// <summary>Tune water = the deep colour (_AWDeep rgb: the colour kept after 1 unit of water).</summary>
        public void ApplyTune(BiomeTune tune)
        {
            if (_water == null) return;
            if (_body.Apply(ref _water.Uniform[2], tune != null ? tune.Water : null)) _water.ApplyUniform();
        }

        public void Dispose()
        {
            _fish?.Dispose();
            _water?.Dispose();
            _kelp?.Dispose();
            _fish = null;
            _water = null;
            _kelp = null;
            _sim = null;
            _ctx = null;
        }

        /// <summary>New school (opts.fish, clamped 0..32) with the scene seed; the web builds it once at creation.</summary>
        private void RebuildSchool(int count)
        {
            _fishCount = count;
            var p = new AquariumFishParams
            {
                Seed = Mathf.RoundToInt(_ctx.Param("seed", 11f)),
                Count = count,
                Base = AquariumDims.Base,
                WaterLevel = AquariumDims.WaterLevel,
                SlabHalfWidth = AquariumDims.HalfWidth,
                SlabHalfDepth = AquariumDims.HalfDepth,
                SlabRadius = AquariumDims.Radius,
                SandHeight = _world.SandHeight,
                Rocks = _world.Rocks,
                Stalks = _world.Stalks,
                StripeColor = _pal.Fish,
            };
            _sim = new AquariumFishSim(p);
        }

        /// <summary>Re-reads the live params; true when one changed.</summary>
        private bool ReadParams()
        {
            if (_ctx == null) return false;
            float c = _ctx.Param("caustics", 1.2f), s = _ctx.Param("shafts", 1.0f), a = _ctx.Param("absorption", 0.18f);
            float r = _ctx.Param("refraction", 0.4f), w = _ctx.Param("waves", 0.0022f), sw = _ctx.Param("sway", 1f);
            bool changed = c != _caustics || s != _shafts || a != _absorption || r != _refraction || w != _waves || sw != _sway;
            _caustics = c; _shafts = s; _absorption = a; _refraction = r; _waves = w; _sway = sw;
            return changed;
        }
    }
}
