using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Scripting;
using global::Civilight.Unity.Civilight.Core;
using global::Civilight.Unity.Civilight.Shared.Water;

namespace Civilight.Unity.Biomes.Glacier
{
    /// <summary>
    /// 빙하 (scenes/glacier.js createGlacier). The static diorama (floor, seabed terrain + skirt, the fast-ice keel / ice /
    /// snow, the pressure ridges) and the 96 drifting nodes (60 bodies of 1..3 parts + one static brash patch) come
    /// from the glb as Civilight/Standard items; the 23 transmissive ones (fast ice, ridges, floe and berg ice) are
    /// bound by the core with their innerFaces back walls. This script owns what the web scene does at run time:
    ///   - the live sea: the coast water (Civilight/CoastWater with NV_SLOPE, the slope-only refraction patch of
    ///     glacier.js:33) on the glb's custom:water, CoastSim advanced every Tick;
    ///   - slush: foam floor along the fast-ice edges / cracks (sidecar glacier-slush) and halos around every floe,
    ///     topped up after the sim decayed the foam, then uploaded (glacier.js:898-916);
    ///   - drift: fixed 1/60 s steps of the gyre + drag + wall / fast-ice / floe contacts + spin (:849-894, :917-919);
    ///   - ride: each body rides the sim height + swell (0.9, bergs 0.5), rocks on the slope, heaves (:920-934);
    ///   - press on open water = poke(-0.02, 0.045, 0.5) + push floes; drag = wake (-0.005 x speed factor, 0.03, 0.08)
    ///     + push(0.25 x speed factor); the fast ice is solid (no hit, the orbit takes it) (:973-999).
    /// Sidecar (tools/scene-extractor/adapters/glacier.mjs): glacier-water (WaterU), glacier-sim (bed), glacier-slush,
    /// glacier-ice (96x96 iceDist), glacier-floes (per body x, z, r, mass, fb, kind, w, spin, phase, parts).
    /// Viewer params: drift, slush, absorption, refraction, caustics, swell, iceDepth (scales every transmissive ice
    /// material's attenuation distance). seed changes the layout and needs a re-extraction.
    /// </summary>
    [Preserve]
    [CivilightBiome("glacier")]
    public sealed class GlacierBiome : ICivilightBiome
    {
        public string Id => "glacier";

        private const double Step = 1.0 / 60.0;

        private BiomeContext _ctx;
        private CoastWaterSurface _water;
        private GlacierDrift _drift;
        private float[] _slushBase;
        private double _slushK = 1.0;
        private double _acc;
        private double _lastT = double.NaN;
        private readonly Dictionary<int, DragState> _drags = new Dictionary<int, DragState>();

        private struct DragState
        {
            public bool HasP;
            public double X, Z, T;
        }

        [Preserve]
        public GlacierBiome() { }

        public void Setup(BiomeContext ctx)
        {
            _ctx = ctx;
            var dims = CoastDims.Load(ctx.BiomeId);
            var s = new CoastWaterSettings
            {
                MeshKey = "water",
                SimEntry = "glacier-sim",
                UniformEntry = "glacier-water",
                Dims = dims,
                NvSlope = true,
                Pointer = CoastPointerSettings.Glacier,
                Absorption = Changed(ctx, "absorption"),
                Refraction = Changed(ctx, "refraction"),
                Caustics = Changed(ctx, "caustics"),
                Swell = Changed(ctx, "swell"),
            };
            ApplyPalette(ctx, s);

            var data = ctx.Data;
            bool hasUniform = data != null && data.Floats(s.UniformEntry) != null;
            if (!hasUniform)
            {
                // the web defaults of createGlacier when the sidecar uniform is missing
                if (float.IsNaN(s.Absorption)) s.Absorption = 5.0f;
                if (float.IsNaN(s.Refraction)) s.Refraction = 0.8f;
                if (float.IsNaN(s.Caustics)) s.Caustics = 0.45f;
                if (float.IsNaN(s.Swell)) s.Swell = 0.0016f;
            }

            if (data != null && data.Floats(s.SimEntry) != null)
                _water = CoastWaterSurface.Create(ctx, s);
            else
            {
                Debug.LogWarning("[Civilight] glacier: no glacier-sim sidecar; flat sea bed (the real bed is seabed noise from the extractor adapter).");
                FlatField(dims, out var bed, out var wet, out var inside, out var bedS);
                _water = CoastWaterSurface.Create(ctx, s, bed, wet, inside, bedS);
            }
            if (_water == null) return;

            _slushBase = data != null ? data.Floats("glacier-slush") : null;
            _slushK = ctx.Param("slush", 1f);
            uint seed = (uint)Mathf.Max(0, Mathf.RoundToInt(ctx.Meta != null ? ctx.Meta.Param("seed", 23f) : 23f));
            double driftK = ctx.Param("drift", 1f);
            float[] table = data != null ? data.Floats("glacier-floes") : null;
            if (table == null) Debug.LogWarning("[Civilight] glacier: no glacier-floes sidecar; the floes stay where the glb put them.");
            _drift = new GlacierDrift(dims, data != null ? data.Floats("glacier-ice") : null, table, ctx, driftK, seed + 41u);

            ScaleIceDepth(ctx);
        }

        public void Tick(float t, float dt)
        {
            if (_water == null || _drift == null) return;
            if (t == _lastT) return;
            _lastT = t;
            double d = Math.Min((double)dt, 0.1);
            _water.Advance(d);
            _drift.TopUpSlush(_water.Sim, _slushBase, _slushK);
            _water.Upload();
            // drift at a fixed step
            _acc = Math.Min(_acc + d, 0.2);
            while (_acc >= Step) { _drift.Step(t, Step); _acc -= Step; }
            _drift.Ride(_water.Sim, t, d, _water.Uniform[6]);
        }

        public bool OnPointer(in CivPointer e)
        {
            if (_water == null || _drift == null) return false;
            switch (e.Kind)
            {
                case CivPointerKind.Down:
                {
                    if (!HitOpenWater(e, out double x, out double z)) return false;
                    var p = CoastPointerSettings.Glacier;
                    _water.Sim.Poke(x, z, p.PokeAmp, p.PokeSigma, p.PokeSplash);
                    _drift.Push(x, z, 1.0);
                    _drags[e.PointerId] = new DragState { HasP = true, X = x, Z = z, T = e.TimeSec };
                    return true;
                }
                case CivPointerKind.Up:
                case CivPointerKind.Cancel:
                    return _drags.Remove(e.PointerId);
                case CivPointerKind.Move:
                {
                    if (!_drags.TryGetValue(e.PointerId, out var d)) return false;
                    double now = e.TimeSec;
                    if (!HitOpenWater(e, out double x, out double z))
                    {
                        d.HasP = false; d.T = now;
                        _drags[e.PointerId] = d;
                        return true;
                    }
                    if (d.HasP)
                    {
                        var p = CoastPointerSettings.Glacier;
                        double dx = x - d.X, dz = z - d.Z;
                        double len = Math.Sqrt(dx * dx + dz * dz), speed = len / Math.Max(0.008, now - d.T);
                        _water.Sim.Wake(d.X, d.Z, x, z, now - d.T, p.WakeAmp, p.WakeSigma, p.WakeSplash);
                        _drift.Push(x, z, 0.25 * Math.Min(1.0, speed / 1.2));
                    }
                    d.HasP = true; d.X = x; d.Z = z; d.T = now;
                    _drags[e.PointerId] = d;
                    return true;
                }
                default:
                    return false;
            }
        }

        public void Dispose()
        {
            _drags.Clear();
            _water?.Dispose();
            _water = null;
            _drift = null;
            _slushBase = null;
            _ctx = null;
        }

        // ───────────────────────────── helpers ─────────────────────────────

        /// <summary>hitWater (glacier.js:943-960): still-water plane, wet cell, and not on the fast ice (solid: the drag orbits).</summary>
        private bool HitOpenWater(in CivPointer e, out double x, out double z)
        {
            if (!_water.HitWater(e, out x, out z)) return false;
            return _drift.IceDist(x, z) > 0.0;
        }

        /// <summary>
        /// The viewer value of a water param when the host changed it, else NaN (= keep the sidecar uniform, which has
        /// the script's own defaults: the viewer slider default 1 for refraction is not the scene's 0.8).
        /// </summary>
        private static float Changed(BiomeContext ctx, string key)
        {
            float v = ctx.Param(key, float.NaN);
            if (float.IsNaN(v)) return float.NaN;
            float def = ctx.Meta != null ? ctx.Meta.Param(key, float.NaN) : float.NaN;
            return float.IsNaN(def) || Math.Abs(v - def) > 1e-5f ? v : float.NaN;
        }

        /// <summary>iceDepth: createGlacier's ice attenuationDistance (default 0.13; ridges x0.7, bergs x1.4) scales with the param.</summary>
        private static void ScaleIceDepth(BiomeContext ctx)
        {
            if (ctx.Meta == null) return;
            float v = Changed(ctx, "iceDepth");
            if (float.IsNaN(v)) return;
            float def = ctx.Meta.Param("iceDepth", 0.13f);
            if (def <= 0f) return;
            float ratio = v / def;
            var seen = new HashSet<Material>();
            int attenId = Shader.PropertyToID("_AttenDist");
            foreach (var n in ctx.Root.GetComponentsInChildren<CivilightNode>(true))
            {
                if (n == null || !n.Transmissive) continue;
                if (n.MainMaterial != null && seen.Add(n.MainMaterial))
                    n.MainMaterial.SetFloat(attenId, n.MainMaterial.GetFloat(attenId) * ratio);
                if (n.BackMaterial != null && seen.Add(n.BackMaterial))
                    n.BackMaterial.SetFloat(attenId, n.BackMaterial.GetFloat(attenId) * ratio);
            }
        }

        /// <summary>Uniform colours when the sidecar uniform is missing: scene.json palette (water, shallow, foam).</summary>
        private static void ApplyPalette(BiomeContext ctx, CoastWaterSettings s)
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

        /// <summary>Fallback bed without the sidecar: every cell inside the footprint is sea of depth seaDepth.</summary>
        private static void FlatField(CoastDims d, out float[] bed, out byte[] wet, out byte[] inside, out float[] bedS)
        {
            int nx = d.nx, nz = d.nz, n = nx * nz;
            bed = new float[n]; wet = new byte[n]; inside = new byte[n]; bedS = new float[n];
            double hw = d.HalfWidth, hd = d.HalfDepth;
            for (int j = 0; j < nz; j++)
                for (int i = 0; i < nx; i++)
                {
                    int c = j * nx + i;
                    double x = -hw + (i + 0.5) * d.CellX, z = -hd + (j + 0.5) * d.CellZ;
                    inside[c] = CoastWaterMesh.RrSdf(x, z, hw, hd, d.slab.radius) <= 0 ? (byte)1 : (byte)0;
                    bedS[c] = (float)d.seaDepth;
                    bed[c] = (float)d.seaDepth;
                    wet[c] = inside[c];
                }
        }
    }
}
