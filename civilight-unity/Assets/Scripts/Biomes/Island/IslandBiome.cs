using System;
using UnityEngine;
using UnityEngine.Scripting;
using global::Civilight.Unity.Civilight.Core;
using global::Civilight.Unity.Civilight.Shared.Water;

namespace Civilight.Unity.Biomes.Island
{
    /// <summary>
    /// 섬 (scenes/island.js createIsland). The static diorama (floor, terrain, skirt, 7 rocks, bushes) and the three palms
    /// (trunk / fronds / coconuts, glb nodes "palm:N:part") come from the glb as Civilight/Standard items; this script owns
    /// what the web scene does at run time:
    ///   - the live sea: the coast sim (CoastSim 112×112) advanced every Tick and uploaded as RGBA32F, drawn on the glb's
    ///     custom:water mesh with Civilight/CoastWater using the island patches RIM_TIR (side-glass total internal
    ///     reflection march, island.js:30-56) and NV_SLOPE (slope-only refraction offset, island.js:60). Sidecar names
    ///     "island-sim" / "island-water"; onTransparent draw 1 -> queue 3100;
    ///   - palm sway (island.js:408-420): per palm, a = sway·0.018·(0.6·sin(0.9t + ph) + 0.4·sin(1.7t + 1.3ph)),
    ///     ph = x·7 + z·3, rotation (a·sdir.z, 0, −a·sdir.x) about the trunk base on all three parts, sdir = normalize(-0.45, 0, -0.9);
    ///   - press on the water = poke(-0.022, sigma 0.045, splash 0.6); drag = wake (coast logic, island.js:437-475);
    ///   - viewer params: absorption, refraction, caustics, swell (live through the water uniform), sway, palms (hides the
    ///     palm nodes). seed changes the terrain/rocks/palms and needs a re-extraction.
    /// The shader ships through CoastWaterShaderSetup (the same Resources material), so this biome has no setup file.
    /// </summary>
    [Preserve]
    [CivilightBiome("island")]
    public sealed class IslandBiome : ICivilightBiome, ICivTunable
    {
        public string Id => "island";

        private static readonly string[] PalmParts = { "trunk", "fronds", "coconuts" };
        private const int PalmCount = 3;
        // island.js:341 V.norm([-0.45, 0, -0.9])
        private static readonly double SdirX = -0.45 / Math.Sqrt(0.45 * 0.45 + 0.9 * 0.9);
        private static readonly double SdirZ = -0.9 / Math.Sqrt(0.45 * 0.45 + 0.9 * 0.9);
        // island.js ISLAND_ROCKS: item order 3..9 (floor 0, terrain 1, skirt 2, then rocks)
        private const int FirstRockItem = 3;
        private const int RockCount = 7;

        private sealed class Palm
        {
            public readonly Transform[] Parts = new Transform[PalmParts.Length];
            public double Phase;
        }

        private BiomeContext _ctx;
        private CoastWaterSurface _water;
        private readonly Palm[] _palms = new Palm[PalmCount];
        private float _sway = 1f;
        private bool _palmsOn = true;
        private readonly CivTuneRgb _body = new CivTuneRgb();
        private float _absorption = float.NaN, _refraction = float.NaN, _caustics = float.NaN, _swell = float.NaN;

        [Preserve]
        public IslandBiome() { }

        public void Setup(BiomeContext ctx)
        {
            _ctx = ctx;
            var dims = CoastDims.Load(ctx.BiomeId);
            var s = new CoastWaterSettings
            {
                MeshKey = "water",
                SimEntry = "island-sim",
                UniformEntry = "island-water",
                Dims = dims,
                Absorption = ctx.Param("absorption", float.NaN),
                Refraction = ctx.Param("refraction", float.NaN),
                Caustics = ctx.Param("caustics", float.NaN),
                Swell = ctx.Param("swell", float.NaN),
                RimTir = true,
                NvSlope = true,
                Pointer = CoastPointerSettings.Coast,
            };
            ApplyPalette(ctx, s);

            if (ctx.Data != null && ctx.Data.Floats(s.SimEntry) != null)
                _water = CoastWaterSurface.Create(ctx, s);
            else if (FieldFromTerrain(ctx, dims, out var bed, out var wet, out var inside, out var bedS))
            {
                Debug.LogWarning("[Civilight] island: no island-sim sidecar; sea bed rebuilt from the terrain and rock meshes.");
                _water = CoastWaterSurface.Create(ctx, s, bed, wet, inside, bedS);
            }
            else
                Debug.LogError("[Civilight] island: neither the island-sim sidecar nor the terrain mesh is available; no sea.");

            _absorption = s.Absorption; _refraction = s.Refraction; _caustics = s.Caustics; _swell = s.Swell;
            _sway = ctx.Param("sway", 1f);
            _palmsOn = ctx.Param("palms", 1f) >= 0.5f;
            for (int i = 0; i < PalmCount; i++)
            {
                var pm = new Palm();
                bool any = false;
                for (int k = 0; k < PalmParts.Length; k++)
                {
                    var tr = ctx.Find("palm:" + i + ":" + PalmParts[k]);
                    pm.Parts[k] = tr;
                    if (tr == null) continue;
                    any = true;
                    if (!_palmsOn) tr.gameObject.SetActive(false);   // opts.palms === false: the web adds no palm items
                }
                if (!any) continue;
                // phase = x*7 + z*3 of the palm base (engine x = -Unity x); all three parts share the same origin
                Transform first = null;
                for (int k = 0; k < pm.Parts.Length && first == null; k++) first = pm.Parts[k];
                var e = EngineSpace.ToEnginePos(first.localPosition);
                pm.Phase = e.x * 7.0 + e.z * 3.0;
                _palms[i] = pm;
            }
        }

        public void ApplyTune(BiomeTune tune)
        {
            if (_water == null) return;
            if (_body.Apply(ref _water.Uniform[3], tune != null ? tune.Water : null)) _water.ApplyUniform();
        }

        /// <summary>The viewer params, re-read every Tick: the four water sliders, sway, palms.</summary>
        private void ReadLiveParams()
        {
            if (_water != null)
            {
                float a = _ctx.Param("absorption", _absorption), r = _ctx.Param("refraction", _refraction);
                float c = _ctx.Param("caustics", _caustics), s = _ctx.Param("swell", _swell);
                if (!(Same(a, _absorption) && Same(r, _refraction) && Same(c, _caustics) && Same(s, _swell)))
                {
                    _absorption = a; _refraction = r; _caustics = c; _swell = s;
                    if (!float.IsNaN(a)) _water.Uniform[3].w = a;
                    if (!float.IsNaN(r)) _water.Uniform[4].w = r;
                    if (!float.IsNaN(c)) _water.Uniform[5].w = c;
                    if (!float.IsNaN(s)) _water.Uniform[6].z = s;
                    _water.ApplyUniform();
                }
            }
            _sway = _ctx.Param("sway", 1f);
            bool palms = _ctx.Param("palms", 1f) >= 0.5f;
            if (palms == _palmsOn) return;
            _palmsOn = palms;
            // opts.palms === false: the web adds no palm items
            for (int i = 0; i < PalmCount; i++)
            {
                var pm = _palms[i];
                if (pm == null) continue;
                for (int k = 0; k < pm.Parts.Length; k++)
                    if (pm.Parts[k] != null) pm.Parts[k].gameObject.SetActive(palms);
            }
        }

        private static bool Same(float a, float b) => (float.IsNaN(a) && float.IsNaN(b)) || a == b;

        public void Tick(float t, float dt)
        {
            if (_ctx == null) return;
            ReadLiveParams();
            _water?.Tick(t, dt);
            if (!_palmsOn) return;
            for (int i = 0; i < PalmCount; i++)
            {
                var pm = _palms[i];
                if (pm == null) continue;
                double a = _sway * 0.018 * (0.6 * Math.Sin(t * 0.9 + pm.Phase) + 0.4 * Math.Sin(t * 1.7 + pm.Phase * 1.3));
                var euler = new Vector3((float)(a * SdirZ), 0f, (float)(-a * SdirX));
                var rot = EngineSpace.ToUnityRot(EngineSpace.EngineEulerToQuat(euler));
                for (int k = 0; k < pm.Parts.Length; k++)
                    if (pm.Parts[k] != null) pm.Parts[k].localRotation = rot;
            }
        }

        public bool OnPointer(in CivPointer e)
        {
            return _water != null && _water.HandlePointer(e);
        }

        public void Dispose()
        {
            _water?.Dispose();
            _water = null;
            _ctx = null;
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

        /// <summary>
        /// Fallback bed when the sidecar is not shipped (island.js:384-396): terrain heights at the grid corners (glb item 1 =
        /// geo.terrain, vertices on the (nx+1)×(nz+1) corner grid), cell centre = mean of its 4 corners (the JS samples
        /// shape.height at the centre), then every rock that crosses the water line blocks the sea within 0.75 × its
        /// waterline radius (b = min(b, -0.02)), as the JS does from the rock meshes.
        /// </summary>
        private static bool FieldFromTerrain(BiomeContext ctx, CoastDims d, out float[] bed, out byte[] wet, out byte[] inside, out float[] bedS)
        {
            bed = null; wet = null; inside = null; bedS = null;
            var node = ctx.Find("1");
            var mf = node != null ? node.GetComponent<MeshFilter>() : null;
            if (mf == null || mf.sharedMesh == null || !mf.sharedMesh.isReadable) return false;
            int nx = d.nx, nz = d.nz, n = nx * nz;
            double hw = d.HalfWidth, hd = d.HalfDepth, dx = d.CellX, dz = d.CellZ;
            var corner = new double[(nx + 1) * (nz + 1)];
            var has = new bool[corner.Length];
            var frameW2E = ctx.Frame != null ? ctx.Frame.WorldToEngine : EngineSpace.WorldToEngine(ctx.Root);
            var w2e = frameW2E * node.localToWorldMatrix;
            foreach (var v in mf.sharedMesh.vertices)
            {
                var p = w2e.MultiplyPoint3x4(v);
                int i = (int)Math.Round((p.x + hw) / dx), j = (int)Math.Round((p.z + hd) / dz);
                if (i < 0 || j < 0 || i > nx || j > nz) continue;
                corner[j * (nx + 1) + i] = p.y - d.@base;
                has[j * (nx + 1) + i] = true;
            }

            // rock blockers: x, z (item origin), radius
            var blockers = new System.Collections.Generic.List<Vector3>();
            double wl = d.WaterY;
            for (int r = 0; r < RockCount; r++)
            {
                var rn = ctx.Find((FirstRockItem + r).ToString());
                var rmf = rn != null ? rn.GetComponent<MeshFilter>() : null;
                if (rmf == null || rmf.sharedMesh == null || !rmf.sharedMesh.isReadable) continue;
                var rm = frameW2E * rn.localToWorldMatrix;
                var origin = rm.MultiplyPoint3x4(Vector3.zero);
                double rw = 0.0;
                foreach (var v in rmf.sharedMesh.vertices)
                {
                    var p = rm.MultiplyPoint3x4(v);
                    if (Math.Abs(p.y - wl) < 0.025) rw = Math.Max(rw, Math.Sqrt((double)(p.x - origin.x) * (p.x - origin.x) + (double)(p.z - origin.z) * (p.z - origin.z)));
                }
                if (rw > 0.0) blockers.Add(new Vector3(origin.x, origin.z, (float)(rw * 0.75)));
            }

            bed = new float[n]; wet = new byte[n]; inside = new byte[n]; bedS = new float[n];
            for (int j = 0; j < nz; j++)
                for (int i = 0; i < nx; i++)
                {
                    int c = j * nx + i;
                    double x = -hw + (i + 0.5) * dx, z = -hd + (j + 0.5) * dz;
                    inside[c] = CoastWaterMesh.RrSdf(x, z, hw, hd, d.slab.radius) <= 0 ? (byte)1 : (byte)0;
                    double sum = 0; int k = 0;
                    for (int b = 0; b <= 1; b++)
                        for (int a = 0; a <= 1; a++)
                        {
                            int q = (j + b) * (nx + 1) + i + a;
                            if (has[q]) { sum += corner[q]; k++; }
                        }
                    double bb = k > 0 ? d.level - sum / k : -0.05;
                    foreach (var bl in blockers)
                        if (Math.Sqrt((x - bl.x) * (x - bl.x) + (z - bl.y) * (z - bl.y)) < bl.z) bb = Math.Min(bb, -0.02);
                    bedS[c] = (float)Math.Max(-0.05, bb);
                    bed[c] = (float)Math.Max(0.0, bb);
                    wet[c] = inside[c] != 0 && bb > 0.004 ? (byte)1 : (byte)0;
                }
            return true;
        }
    }
}
