using System;
using UnityEngine;
using UnityEngine.Scripting;
using global::Civilight.Unity.Civilight.Core;
using global::Civilight.Unity.Civilight.Shared.Water;

namespace Civilight.Unity.Biomes.Coast
{
    /// <summary>
    /// 해안 (scenes/coast.js createCoast). The static diorama (floor, terrain, skirt, 7 rocks, pier planks + posts) comes
    /// from the glb as Civilight/Standard items; this script owns what the web scene does at run time:
    ///   - the live sea: CoastSim (112×112, nx/nz from scene.json dims) advanced every Tick and uploaded as RGBA32F,
    ///     drawn on the glb's custom:water mesh with Civilight/CoastWater (onTransparent draw 1 → queue 3100);
    ///   - press on the water = poke(-0.022, sigma 0.045, splash 0.6); drag = wake (amp -0.0055 × speed factor,
    ///     sigma 0.03, splash 0.08, one poke per 0.022, at most 24) — coast.js:739-763;
    ///   - viewer params: absorption, refraction, caustics, swell (live through the water uniform), pier (hides the
    ///     pier items). seed changes the terrain and needs a re-extraction. All of them are re-read every Tick.
    ///   - tune (ICivTunable): water = the deep colour (WaterU.deep rgb).
    /// </summary>
    [Preserve]
    [CivilightBiome("coast")]
    public sealed class CoastBiome : ICivilightBiome, ICivTunable
    {
        public string Id => "coast";

        private BiomeContext _ctx;
        private CoastWaterSurface _water;
        private readonly CivTuneRgb _body = new CivTuneRgb();
        private float _absorption = float.NaN, _refraction = float.NaN, _caustics = float.NaN, _swell = float.NaN;
        private bool _pierOn = true;

        [Preserve]
        public CoastBiome() { }

        public void Setup(BiomeContext ctx)
        {
            _ctx = ctx;
            var dims = CoastDims.Load(ctx.BiomeId);
            var s = new CoastWaterSettings
            {
                MeshKey = "water",
                SimEntry = "coast-sim",
                UniformEntry = "coast-water",
                Dims = dims,
                Absorption = ctx.Param("absorption", float.NaN),
                Refraction = ctx.Param("refraction", float.NaN),
                Caustics = ctx.Param("caustics", float.NaN),
                Swell = ctx.Param("swell", float.NaN),
                Pointer = CoastPointerSettings.Coast,
            };
            ApplyPalette(ctx, s);

            if (ctx.Data != null && ctx.Data.Floats(s.SimEntry) != null)
                _water = CoastWaterSurface.Create(ctx, s);
            else if (FieldFromTerrain(ctx, dims, out var bed, out var wet, out var inside, out var bedS))
            {
                Debug.LogWarning("[Civilight] coast: no coast-sim sidecar; sea bed rebuilt from the terrain mesh (no rock blockers).");
                _water = CoastWaterSurface.Create(ctx, s, bed, wet, inside, bedS);
            }
            else
                Debug.LogError("[Civilight] coast: neither the coast-sim sidecar nor the terrain mesh is available; no sea.");

            _absorption = s.Absorption; _refraction = s.Refraction; _caustics = s.Caustics; _swell = s.Swell;
            ApplyPier();
        }

        public void Tick(float t, float dt)
        {
            if (_ctx == null) return;
            ApplyLiveWaterParams();
            ApplyPier();
            _water?.Tick(t, dt);
        }

        public void ApplyTune(BiomeTune tune)
        {
            if (_water == null) return;
            if (_body.Apply(ref _water.Uniform[3], tune != null ? tune.Water : null)) _water.ApplyUniform();
        }

        /// <summary>The viewer's water sliders (absorption, refraction, caustics, swell) write into the water uniform.</summary>
        private void ApplyLiveWaterParams()
        {
            if (_water == null) return;
            float a = _ctx.Param("absorption", _absorption), r = _ctx.Param("refraction", _refraction);
            float c = _ctx.Param("caustics", _caustics), s = _ctx.Param("swell", _swell);
            if (Same(a, _absorption) && Same(r, _refraction) && Same(c, _caustics) && Same(s, _swell)) return;
            _absorption = a; _refraction = r; _caustics = c; _swell = s;
            if (!float.IsNaN(a)) _water.Uniform[3].w = a;
            if (!float.IsNaN(r)) _water.Uniform[4].w = r;
            if (!float.IsNaN(c)) _water.Uniform[5].w = c;
            if (!float.IsNaN(s)) _water.Uniform[6].z = s;
            _water.ApplyUniform();
        }

        private static bool Same(float a, float b) => (float.IsNaN(a) && float.IsNaN(b)) || a == b;

        /// <summary>pier: false removes the planks (item 10) and posts (item 11) (coast.js:597-601, add order).</summary>
        private void ApplyPier()
        {
            bool on = _ctx.Param("pier", 1f) >= 0.5f;
            if (on == _pierOn) return;
            _pierOn = on;
            foreach (var key in new[] { "10", "11" })
            {
                var t = _ctx.Find(key);
                if (t != null) t.gameObject.SetActive(on);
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
        /// Fallback bed when the sidecar is not shipped: terrain heights at the grid corners (glb item 1 = geo.terrain,
        /// vertices on the (nx+1)×(nz+1) corner grid), cell centre = mean of its 4 corners. The JS samples
        /// shape.height at the centre and adds the rock blockers, so this is close but not exact.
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
            var w2e = (ctx.Frame != null ? ctx.Frame.WorldToEngine : EngineSpace.WorldToEngine(ctx.Root)) * node.localToWorldMatrix;
            foreach (var v in mf.sharedMesh.vertices)
            {
                var p = w2e.MultiplyPoint3x4(v);
                int i = (int)Math.Round((p.x + hw) / dx), j = (int)Math.Round((p.z + hd) / dz);
                if (i < 0 || j < 0 || i > nx || j > nz) continue;
                corner[j * (nx + 1) + i] = p.y - d.@base;
                has[j * (nx + 1) + i] = true;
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
                    bedS[c] = (float)Math.Max(-0.05, bb);
                    bed[c] = (float)Math.Max(0.0, bb);
                    wet[c] = inside[c] != 0 && bb > 0.004 ? (byte)1 : (byte)0;
                }
            return true;
        }
    }
}
