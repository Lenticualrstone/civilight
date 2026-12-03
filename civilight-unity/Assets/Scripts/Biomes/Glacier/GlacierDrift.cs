using System;
using UnityEngine;
using global::Civilight.Unity.Civilight.Core;
using global::Civilight.Unity.Civilight.Shared.Water;

namespace Civilight.Unity.Biomes.Glacier
{
    /// <summary>One drifting piece (glacier.js addBody): 1..3 glb nodes that move together.</summary>
    internal sealed class FloeBody
    {
        public Transform[] Parts;
        public Vector3[] PartScale;
        public double X, Z, Vx, Vz, Ang, W, Spin, R, Mass, Fb;
        public int Kind;                 // GlacierDrift.KindFloe..KindBrash
        public double Tx, Tz, Tvx, Tvz;  // rock on the water slope (angle, rate)
        public double By, Bv;            // heave (offset, rate)
        public double Ax, Az;            // acceleration scratch
    }

    /// <summary>
    /// The drift of createGlacier (glacier.js:837-937, :961-972): every floe is a body in a slow gyre with drag, soft
    /// contacts against the block walls, the fast ice and each other, spin, and rides the live water surface (sim
    /// height + the shader's swell). Pure maths on doubles like the JS; <see cref="Ride"/> writes the node transforms.
    /// </summary>
    internal sealed class GlacierDrift
    {
        public const int KindFloe = 0, KindBerg = 1, KindPancake = 2, KindBrash = 3;
        public const int Stride = 10;    // glacier-floes: x, z, r, mass, fb, kind, w, spin, phase, parts
        public const int GN = 96;        // glacier-ice grid (iceDist)

        private readonly double _hw, _hd, _wl;
        private readonly double _slabHw, _slabHd, _slabR;
        private readonly double _gdx, _gdz;
        private readonly float[] _ice;
        private readonly GlacierNoise _noise;
        private readonly GlacierRng _rng;
        private double _driftK;

        /// <summary>Viewer param drift (live): scales the drift speed, the wobble and the spin.</summary>
        public void SetDrift(double k) { _driftK = k; }
        private readonly Transform _staticSlush;
        private readonly Vector3 _slushScale;

        public readonly FloeBody[] Bodies;

        public GlacierDrift(CoastDims d, float[] ice, float[] table, BiomeContext ctx, double driftK, uint noiseSeed)
        {
            _slabHw = d.slab.width / 2.0; _slabHd = d.slab.depth / 2.0; _slabR = d.slab.radius;
            _hw = _slabHw; _hd = _slabHd;
            _wl = d.WaterY;
            _gdx = (2.0 * _hw) / GN; _gdz = (2.0 * _hd) / GN;
            _driftK = driftK;
            _noise = new GlacierNoise(noiseSeed);
            _rng = new GlacierRng(noiseSeed + 2u);   // JS: rng = makeNoise(seed + 43)
            if (ice != null && ice.Length >= GN * GN) _ice = ice;
            else
            {
                _ice = new float[GN * GN];
                for (int i = 0; i < _ice.Length; i++) _ice[i] = (float)(7.0 * _gdx);   // no fast ice known: open water everywhere
            }

            int n = table != null ? table.Length / Stride : 0;
            Bodies = new FloeBody[n];
            for (int k = 0; k < n; k++)
            {
                int o = k * Stride;
                int parts = Mathf.RoundToInt(table[o + 9]);
                var b = new FloeBody
                {
                    X = table[o], Z = table[o + 1], R = table[o + 2], Mass = table[o + 3], Fb = table[o + 4],
                    Kind = Mathf.RoundToInt(table[o + 5]), W = table[o + 6], Spin = table[o + 7],
                    Parts = new Transform[parts], PartScale = new Vector3[parts],
                };
                for (int p = 0; p < parts; p++)
                {
                    var t = ctx.Find($"floe:{k}:{p}");
                    b.Parts[p] = t;
                    b.PartScale[p] = t != null ? t.localScale : Vector3.one;
                }
                Bodies[k] = b;
            }
            _staticSlush = ctx.Find("slush");
            _slushScale = _staticSlush != null ? _staticSlush.localScale : Vector3.one;
        }

        // ───────────────────────────── helpers ─────────────────────────────

        private static double Cl(double x) => x < 0.0 ? 0.0 : x > 1.0 ? 1.0 : x;

        public static double Sm(double a, double b, double x)
        {
            double t = Cl((x - a) / (b - a));
            return t * t * (3.0 - 2.0 * t);
        }

        /// <summary>glacier.js iceDist: distance to the nearest fast-ice cell on the 96x96 grid (0 = on ice).</summary>
        public double IceDist(double x, double z)
        {
            int i = Math.Max(0, Math.Min(GN - 1, (int)Math.Floor((x + _hw) / _gdx)));
            int j = Math.Max(0, Math.Min(GN - 1, (int)Math.Floor((z + _hd) / _gdz)));
            return _ice[j * GN + i];
        }

        private void Current(double x, double z, double t, out double cx, out double cz)
        {
            const double gx0 = 0.04, gz0 = 0.42;
            double dxg = x - gx0, dzg = z - gz0, L = Math.Sqrt(dxg * dxg + dzg * dzg) + 1e-6;
            double sp = 0.03 * Sm(0.0, 0.35, L) * (1.0 - 0.6 * Sm(0.75, 1.15, L)) * _driftK;
            double wob = 0.006 * _driftK;
            // clockwise when viewed from above (+y), plus slow meanders
            cx = dzg / L * sp + wob * _noise.Value2(z * 2.0 + t * 0.05, 3.3);
            cz = -dxg / L * sp + wob * _noise.Value2(x * 2.0 - t * 0.05, 8.1);
        }

        private double Wall(double x, double z) => CoastWaterMesh.RrSdf(x, z, _slabHw, _slabHd, _slabR);

        // ───────────────────────────── fixed step (glacier.js:849-894) ─────────────────────────────

        public void Step(double t, double h)
        {
            var bodies = Bodies;
            for (int k = 0; k < bodies.Length; k++)
            {
                var f = bodies[k];
                Current(f.X, f.Z, t, out double c0, out double c1);
                double drag = f.Kind == KindBerg ? 0.25 : f.Kind == KindBrash ? 0.9 : 0.55;
                double ax = (c0 - f.Vx) * drag, az = (c1 - f.Vz) * drag;
                // the block walls
                double s = CoastWaterMesh.RrSdf(f.X, f.Z, _slabHw - 0.035, _slabHd - 0.035, _slabR - 0.035) + f.R;
                if (s > 0.0)
                {
                    const double e = 0.004;
                    double gx = Wall(f.X + e, f.Z) - Wall(f.X - e, f.Z);
                    double gz = Wall(f.X, f.Z + e) - Wall(f.X, f.Z - e);
                    double L = Math.Sqrt(gx * gx + gz * gz);
                    if (L == 0.0) L = 1.0;
                    ax -= gx / L * s * 4.0; az -= gz / L * s * 4.0;
                    double vn = (f.Vx * gx + f.Vz * gz) / L;
                    if (vn > 0.0) { ax -= gx / L * vn * 3.0; az -= gz / L * vn * 3.0; }
                }
                // the fast-ice edge
                double di = IceDist(f.X, f.Z) - f.R - 0.012;
                if (di < 0.0)
                {
                    double e = _gdx;
                    double gx = IceDist(f.X + e, f.Z) - IceDist(f.X - e, f.Z);
                    double gz = IceDist(f.X, f.Z + e) - IceDist(f.X, f.Z - e);
                    double L = Math.Sqrt(gx * gx + gz * gz);
                    if (L > 1e-6)
                    {
                        ax += gx / L * -di * 4.0; az += gz / L * -di * 4.0;
                        f.W += (gx * f.Vz - gz * f.Vx) / L * 0.6 * h;
                    }
                }
                f.Ax = ax; f.Az = az;
            }
            // floe-floe contacts (soft, with a little spin from the tangential slip)
            for (int i = 0; i < bodies.Length; i++)
            {
                var a = bodies[i];
                for (int j = i + 1; j < bodies.Length; j++)
                {
                    var b = bodies[j];
                    double ddx = b.X - a.X, ddz = b.Z - a.Z, rr = a.R + b.R + 0.006;
                    if (Math.Abs(ddx) > rr || Math.Abs(ddz) > rr) continue;
                    double d = Math.Sqrt(ddx * ddx + ddz * ddz);
                    if (d >= rr || d < 1e-6) continue;
                    double ux = ddx / d, uz = ddz / d, o = rr - d;
                    double ma = a.Mass / (a.Mass + b.Mass), mb = 1.0 - ma;
                    double rvx = b.Vx - a.Vx, rvz = b.Vz - a.Vz, vn = rvx * ux + rvz * uz;
                    double kk = o * 5.0 - Math.Min(0.0, vn) * 2.0;
                    a.Ax -= ux * kk * mb; a.Az -= uz * kk * mb; b.Ax += ux * kk * ma; b.Az += uz * kk * ma;
                    double vt = rvx * -uz + rvz * ux;
                    a.W += vt * 2.0 * mb * h; b.W += vt * 2.0 * ma * h;
                }
            }
            for (int k = 0; k < bodies.Length; k++)
            {
                var f = bodies[k];
                f.Vx += f.Ax * h; f.Vz += f.Az * h;
                double sp = Math.Sqrt(f.Vx * f.Vx + f.Vz * f.Vz);
                if (sp > 0.25) { f.Vx *= 0.25 / sp; f.Vz *= 0.25 / sp; }
                f.X += f.Vx * h; f.Z += f.Vz * h;
                f.W += (f.Spin * _driftK - f.W) * 0.25 * h; f.Ang += f.W * h;
            }
        }

        // ───────────────────────────── slush halos (glacier.js:904-915) ─────────────────────────────

        /// <summary>Tops the foam up along the fast-ice edges and around every floe (after the sim decayed it).</summary>
        public void TopUpSlush(CoastSim sim, float[] slushBase, double slushK)
        {
            float[] f = sim.Foam;
            int nx = sim.Nx, nz = sim.Nz;
            double dx = sim.Dx, dz = sim.Dz;
            if (slushBase != null)
            {
                int n = Math.Min(f.Length, slushBase.Length);
                for (int c = 0; c < n; c++)
                {
                    float v = (float)(slushBase[c] * slushK);
                    if (v > f[c]) f[c] = v;
                }
            }
            var bodies = Bodies;
            for (int k = 0; k < bodies.Length; k++)
            {
                var b = bodies[k];
                double R = b.R * 1.35 + 0.02;
                int i0 = Math.Max(0, (int)Math.Floor((b.X - R + _hw) / dx)), i1 = Math.Min(nx - 1, (int)Math.Floor((b.X + R + _hw) / dx));
                int j0 = Math.Max(0, (int)Math.Floor((b.Z - R + _hd) / dz)), j1 = Math.Min(nz - 1, (int)Math.Floor((b.Z + R + _hd) / dz));
                double amt = (b.Kind == KindBrash ? 0.26 : b.Kind == KindPancake ? 0.18 : 0.12) * slushK;
                for (int j = j0; j <= j1; j++)
                    for (int i = i0; i <= i1; i++)
                    {
                        double x = -_hw + (i + 0.5) * dx, z = -_hd + (j + 0.5) * dz;
                        double ddx = x - b.X, ddz = z - b.Z;
                        double d = Math.Sqrt(ddx * ddx + ddz * ddz) - b.R;
                        if (d > -0.01 && d < R - b.R)
                        {
                            double v = amt * Sm(R - b.R, 0.0, d);
                            int c = j * nx + i;
                            if (v > f[c]) f[c] = (float)v;
                        }
                    }
            }
        }

        // ───────────────────────────── ride the water (glacier.js:920-934) ─────────────────────────────

        /// <summary>
        /// sim height + swell under each floe, rock on the slope, spring back; writes the node transforms (engine space).
        /// swell = the water uniform (dir x, dir z, amplitude, speed), the same numbers the shader uses.
        /// </summary>
        public void Ride(CoastSim sim, double t, double dt, Vector4 swell)
        {
            double sdx = swell.x, sdz = swell.y, amp = swell.z, spd = swell.w;
            const double e = 0.03;
            CoastSim.SwellAt(-0.2, -0.6, t, sdx, sdz, amp, spd, out double slushH, out _, out _);
            if (_staticSlush != null)
                EngineSpace.ApplyEngineTransform(_staticSlush, new Vector3(0f, (float)(_wl + slushH * 0.6), 0f), Vector3.zero, _slushScale);

            var bodies = Bodies;
            for (int k = 0; k < bodies.Length; k++)
            {
                var b = bodies[k];
                CoastSim.SwellAt(b.X, b.Z, t, sdx, sdz, amp, spd, out double swH, out double swGx, out double swGz);
                double h0 = sim.HeightAt(b.X, b.Z) + swH;
                double gx = (sim.HeightAt(b.X + e, b.Z) - sim.HeightAt(b.X - e, b.Z)) / (2.0 * e) + swGx;
                double gz = (sim.HeightAt(b.X, b.Z + e) - sim.HeightAt(b.X, b.Z - e)) / (2.0 * e) + swGz;
                double follow = b.Kind == KindBerg ? 0.35 : 1.0 / (1.0 + b.R * 6.0);
                // rotation x tilts +z down: the floe leans with the water surface
                double tgtX = Math.Atan(gz) * follow, tgtZ = -Math.Atan(gx) * follow;
                b.Tvx += ((tgtX - b.Tx) * 30.0 - b.Tvx * 4.0) * dt; b.Tvz += ((tgtZ - b.Tz) * 30.0 - b.Tvz * 4.0) * dt;
                b.Tx += b.Tvx * dt; b.Tz += b.Tvz * dt;
                b.Bv += (-b.By * 40.0 - b.Bv * 5.0) * dt; b.By += b.Bv * dt;
                double y = _wl + h0 * (b.Kind == KindBerg ? 0.5 : 0.9) + b.By;
                var pos = new Vector3((float)b.X, (float)y, (float)b.Z);
                var rot = new Vector3((float)b.Tx, (float)b.Ang, (float)b.Tz);
                for (int p = 0; p < b.Parts.Length; p++)
                {
                    var part = b.Parts[p];
                    if (part != null) EngineSpace.ApplyEngineTransform(part, pos, rot, b.PartScale[p]);
                }
            }
        }

        // ───────────────────────────── press push (glacier.js:961-972) ─────────────────────────────

        public void Push(double px, double pz, double strength)
        {
            var bodies = Bodies;
            for (int k = 0; k < bodies.Length; k++)
            {
                var b = bodies[k];
                double ddx = b.X - px, ddz = b.Z - pz, d = Math.Sqrt(ddx * ddx + ddz * ddz), R = 0.32 + b.R;
                if (d > R) continue;
                double kk = strength * Math.Pow(1.0 - d / R, 1.5) / Math.Max(0.3, Math.Sqrt(b.Mass / 0.01));
                double ux = d > 1e-4 ? ddx / d : 1.0, uz = d > 1e-4 ? ddz / d : 0.0;
                b.Vx += ux * kk * 0.12; b.Vz += uz * kk * 0.12;
                b.Tvx += uz * kk * 1.6; b.Tvz -= ux * kk * 1.6;      // lean away from the press
                b.Bv -= kk * 0.05 * (d < b.R ? 1.5 : 0.6);            // dip
                b.W += (_rng.Next() - 0.5) * kk * 0.8;
            }
        }
    }
}
