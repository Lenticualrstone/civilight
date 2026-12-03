using System;
using System.Collections.Generic;
using UnityEngine;
using global::Civilight.Unity.Civilight.Core;
using global::Civilight.Unity.Civilight.Shared.Particles;
using global::Civilight.Unity.Civilight.Shared.Water;

namespace Civilight.Unity.Biomes.Basalt
{
    /// <summary>
    /// The basalt sea's own driving code (basalt-cliffs.js createBasaltCliffs, sim section + update + spray):
    ///   - sponge layer: face damping along the footprint rim, exp(-7 dtFixed sm(-0.22, -0.02, rrSdf));
    ///   - wave maker: the open-sea band (sidecar "basalt-maker": cell, u, v, w) relaxed toward a travelling swell in sets;
    ///   - shore list: wet cells next to a column standing out of the water, where breakers throw spray;
    ///   - spray bursts: 10 slots (origin + start time, outward dir + strength) uploaded to the BasaltSpray layer.
    /// The sim, its texture and the water draw are the shared CoastWaterSurface (Damping 0.25). Numerics follow the JS:
    /// state is float[] (Float32Array), arithmetic is double, rounded on store.
    /// </summary>
    internal sealed class BasaltSurf
    {
        public const int NB = 10;
        public const int PerBurst = 200;
        private const double K = 12.5, Wf = 10.4;           // swell wave number and angular speed (drive)
        private const string MakerEntry = "basalt-maker";

        private sealed class Shore
        {
            public int C;
            public double X, Z;
            public int OutX, OutZ;
            public float Prev;
            public double Cool;
        }

        private readonly CoastWaterSurface _water;
        private readonly CoastSim _sim;
        private readonly CoastDims _d;
        private readonly float[] _maker;
        private readonly List<Shore> _shore = new List<Shore>();
        private readonly Vector4[] _b0 = new Vector4[NB];
        private readonly Vector4[] _b1 = new Vector4[NB];
        private readonly CivParticleLayer _spray;
        private readonly Vector3 _sprayColor;
        private int _slot;
        private double _lastT;
        private bool _hasLast;

        /// <summary>Wave set strength (viewer param "surf", 0 = calm).</summary>
        public float Surf = 1f;
        /// <summary>Spray size scale (viewer param "spray", 0 = off).</summary>
        public float Spray = 1f;

        public int ShoreCount => _shore.Count;
        public int MakerCount => _maker != null ? _maker.Length / 4 : 0;

        public BasaltSurf(BiomeContext ctx, CoastWaterSurface water, CoastDims dims)
        {
            _water = water;
            _sim = water.Sim;
            _d = dims;

            ApplySponge();

            _maker = ctx.Data != null ? ctx.Data.Floats(MakerEntry) : null;
            if (_maker == null || _maker.Length < 4)
            {
                Debug.LogError($"[Civilight] basalt: sidecar '{MakerEntry}' missing (re-extract with tools/scene-extractor/adapters/basalt.mjs); " +
                               "the open-sea wave sets will not run (press and drag ripples still work).");
                _maker = new float[0];
            }

            BuildShore();

            var sc = ctx.Data != null ? ctx.Data.Floats("basalt-spray") : null;
            _sprayColor = sc != null && sc.Length >= 3
                ? new Vector3(sc[0], sc[1], sc[2])
                : new Vector3(0.8549926f, 0.8962694f, 0.9130986f);   // BASALT_PALETTE.spray, linear

            for (int i = 0; i < NB; i++) { _b0[i] = new Vector4(0f, 0f, 0f, -100f); _b1[i] = Vector4.zero; }

            var mat = CivParticleShaders.CreateMaterial("BasaltSpray");
            if (mat != null)
            {
                _spray = CivParticleLayer.Create(ctx, "basalt-spray", mat, NB * PerBurst, 1);   // queue 3101: after the water (3100)
                PushSpray();
            }
        }

        // ───────────────────────────── setup helpers ─────────────────────────────

        private static double Sm(double a, double b, double x)
        {
            double t = Math.Max(0.0, Math.Min(1.0, (x - a) / (b - a)));
            return t * t * (3.0 - 2.0 * t);
        }

        /// <summary>basalt-cliffs.js "sponge layer along the glass sides".</summary>
        private void ApplySponge()
        {
            var s = _sim;
            int nx = s.Nx, nz = s.Nz;
            double hw = _d.HalfWidth, hd = _d.HalfDepth, r = _d.slab.radius, dx = s.Dx, dz = s.Dz;
            double dt = s.DtFixed;
            for (int j = 0; j < nz; j++)
                for (int i = 1; i < nx; i++)
                {
                    int f = j * (nx + 1) + i;
                    if (s.FaceDepthX[f] == 0f) continue;
                    double x = -hw + i * dx, z = -hd + (j + 0.5) * dz;
                    double sp = Math.Exp(-7.0 * dt * Sm(-0.22, -0.02, CoastWaterMesh.RrSdf(x, z, hw, hd, r)));
                    s.FaceDampX[f] = (float)((double)s.FaceDampX[f] * sp);
                }
            for (int j = 1; j < nz; j++)
                for (int i = 0; i < nx; i++)
                {
                    int f = j * nx + i;
                    if (s.FaceDepthZ[f] == 0f) continue;
                    double x = -hw + (i + 0.5) * dx, z = -hd + j * dz;
                    double sp = Math.Exp(-7.0 * dt * Sm(-0.22, -0.02, CoastWaterMesh.RrSdf(x, z, hw, hd, r)));
                    s.FaceDampZ[f] = (float)((double)s.FaceDampZ[f] * sp);
                }
        }

        /// <summary>
        /// "shore cells: wet cells next to a column standing out of the water". Uses the same bedS (max(-0.05, b)), wet and
        /// inside as the JS (the sidecar texture holds them), neighbour order +x, -x, +z, -z.
        /// </summary>
        private void BuildShore()
        {
            var s = _sim;
            var field = _water.Field;
            int nx = s.Nx, nz = s.Nz;
            double hw = _d.HalfWidth, hd = _d.HalfDepth, dx = s.Dx, dz = s.Dz;
            byte[] wet = s.Wet, inside = field.Inside;
            float[] bedS = field.BedS;
            int[] da = { 1, -1, 0, 0 };
            int[] db = { 0, 0, 1, -1 };
            for (int j = 1; j < nz - 1; j++)
                for (int i = 1; i < nx - 1; i++)
                {
                    int c = j * nx + i;
                    if (wet[c] == 0) continue;
                    int hitX = 0, hitZ = 0;
                    bool hit = false;
                    for (int q = 0; q < 4; q++)
                    {
                        int k = (j + db[q]) * nx + i + da[q];
                        if (inside[k] != 0 && wet[k] == 0 && bedS[k] < -0.006f) { hitX = -da[q]; hitZ = -db[q]; hit = true; break; }
                    }
                    if (hit)
                        _shore.Add(new Shore { C = c, X = -hw + (i + 0.5) * dx, Z = -hd + (j + 0.5) * dz, OutX = hitX, OutZ = hitZ, Prev = 0f, Cool = 0.0 });
                }
        }

        // ───────────────────────────── per frame ─────────────────────────────

        /// <summary>swell set envelope: sets of 3-5 big waves with lulls between.</summary>
        private static double SetAmp(double t)
        {
            double s = Math.Max(0.0, Math.Sin(t * 0.42 + 0.6 * Math.Sin(t * 0.13)));
            return 0.004 + 0.016 * s * s;
        }

        /// <summary>basalt-cliffs.js drive(t, dt): relax the maker band toward the travelling swell.</summary>
        private void Drive(double t, double dt)
        {
            double A = SetAmp(t) * Surf;
            double kk = 1.0 - Math.Exp(-5.0 * dt);
            float[] h = _sim.H;
            float[] m = _maker;
            for (int i = 0; i + 3 < m.Length; i += 4)
            {
                int c = (int)m[i];
                double u = m[i + 1], v = m[i + 2], w = m[i + 3];
                // crests slightly oblique and bent, so the front is not a ruler line
                double ph = K * u + Wf * t + 0.6 * Math.Sin(v * 2.3 + t * 0.2);
                double tgt = A * (Math.Sin(ph) + 0.35 * Math.Sin(2.0 * ph - 0.6));   // peaked crests, flat troughs
                double hc = h[c];
                h[c] = (float)(hc + (tgt - hc) * kk * w);
            }
        }

        private void Burst(Shore s, double k, double t)
        {
            int i = _slot++ % NB;
            _b0[i] = new Vector4((float)s.X, (float)(_d.@base + _d.level + 0.01), (float)s.Z, (float)t);
            _b1[i] = new Vector4(s.OutX, s.OutZ, (float)k, 0f);
        }

        /// <summary>The web update(t, dt): drive, advance, upload, breakers. false when this t was already handled.</summary>
        public void Update(double t, double dt)
        {
            if (_hasLast && t == _lastT) return;
            _hasLast = true;
            _lastT = t;
            double surf = Math.Max(0.0, Surf);
            double dtc = Math.Min(dt, 0.1);
            if (surf > 0.0) Drive(t, dtc);
            _water.Advance(dtc);
            _water.Upload();

            // breakers: where the water piles up against a column, throw spray (one burst per spot per second)
            Shore best = null;
            double bh = 0.007;
            float[] h = _sim.H;
            for (int n = 0; n < _shore.Count; n++)
            {
                var s = _shore[n];
                float hv = h[s.C];
                double rise = hv - (double)s.Prev;
                s.Prev = hv;
                if (t < s.Cool || rise <= 0.0) continue;
                if (hv > bh) { bh = hv; best = s; }
            }
            if (best != null && Spray > 0f)
            {
                Burst(best, Math.Min(1.6, 0.6 + (bh - 0.007) * 60.0) * Math.Max(0.4, surf), t);
                for (int n = 0; n < _shore.Count; n++)
                {
                    var s = _shore[n];
                    double ddx = s.X - best.X, ddz = s.Z - best.Z;
                    if (Math.Sqrt(ddx * ddx + ddz * ddz) < 0.16) s.Cool = t + 0.9;
                }
            }
            PushSpray();
        }

        /// <summary>sprayU: col + perBurst, misc (gravity 2.4, life 1.3, size 0.008*spray), b0, b1.</summary>
        private void PushSpray()
        {
            if (_spray == null) return;
            float spray = Mathf.Max(0f, Spray);
            _spray.SetVector("_SpCol", _sprayColor.x, _sprayColor.y, _sprayColor.z, PerBurst);
            _spray.SetVector("_SpMisc", 2.4f, 1.3f, 0.008f * spray, 0f);
            _spray.SetVectorArray("_SpB0", _b0);
            _spray.SetVectorArray("_SpB1", _b1);
            _spray.Count = spray > 0f ? NB * PerBurst : 0;   // web: `if (pSpray && sprayU[6] > 0)`
        }

        public void Dispose()
        {
            if (_spray != null)
            {
                if (Application.isPlaying) UnityEngine.Object.Destroy(_spray.gameObject);
                else UnityEngine.Object.DestroyImmediate(_spray.gameObject);
            }
        }
    }
}
