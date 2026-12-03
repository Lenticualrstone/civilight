using System;

namespace Civilight.Unity.Civilight.Shared.Water
{
    /// <summary>
    /// Exact port of the CPU shallow-water sim in scenes/coast.js (class CoastSim, coast.js:49-150). Pure C#, no
    /// UnityEngine, so it can be checked against node (tools/parity/coastsim-parity.mjs, CoastSimParity.cs).
    ///
    /// Linear shallow water on a staggered grid: h at cell centres, volume flux qx / qz on faces. Faces touching a dry
    /// or outside cell carry no flux (reflective walls). Volume is conserved exactly.
    ///
    /// Numerics follow the JS exactly: state lives in float[] (the JS Float32Arrays), every expression is evaluated in
    /// double (JS numbers) and rounded to float only when stored. Do not "simplify" the casts: they are the parity.
    ///
    /// Engine space: x, z are relative to the footprint centre (the biome's engine origin for coast-family dioramas).
    ///
    /// Reuse (coast, island, glacier, basalt, ruinsF):
    ///   - constructor options = the JS options object (basalt passes damping 0.25);
    ///   - every array is public and mutable: basalt multiplies FaceDampX/Z (sponge) and relaxes H (wave maker),
    ///     glacier reads Foam (slush) and H (floes ride it), ruinsF reads H for floating debris;
    ///   - Poke / Wake are the press / drag reactions; each biome passes its own amplitudes (see CoastPointerSettings);
    ///   - SwellAt is the CPU mirror of the shader swell (glacier floes ride it); HeightAt is glacier's bilinear hAt.
    /// </summary>
    public sealed class CoastSim
    {
        public readonly int Nx, Nz;
        /// <summary>Cell size (world units). JS dx / dz (double: slab.width / nx).</summary>
        public readonly double Dx, Dz;
        public readonly double G;
        /// <summary>Fixed substep (JS dtFixed, default 1/120 s).</summary>
        public readonly double DtFixed;

        /// <summary>Depth below still water per cell, max(0, b) (JS bed).</summary>
        public readonly float[] Bed;
        /// <summary>1 = wet cell (inside the footprint and b &gt; 0.004).</summary>
        public readonly byte[] Wet;

        /// <summary>Surface height above still water per cell, clamped to ±0.1 (JS h).</summary>
        public readonly float[] H;
        /// <summary>Foam 0..1 per cell (JS foam).</summary>
        public readonly float[] Foam;
        /// <summary>x-face fluxes, (nx+1)*nz, index j*(nx+1)+i (JS qx).</summary>
        public readonly float[] Qx;
        /// <summary>z-face fluxes, nx*(nz+1), index j*nx+i (JS qz).</summary>
        public readonly float[] Qz;
        /// <summary>Face depth that sets the wave speed (0 = closed face). JS Hx / Hz.</summary>
        public readonly float[] FaceDepthX, FaceDepthZ;
        /// <summary>Per-face damping factor per substep. JS Dx / Dz (renamed: Dx is the cell size here).</summary>
        public readonly float[] FaceDampX, FaceDampZ;

        /// <summary>CFL number (must stay &lt; 1; ~0.5 for the coast).</summary>
        public double Cfl;
        /// <summary>Unconsumed real time (JS acc).</summary>
        public double Acc;
        /// <summary>Σ h² over wet cells after the last step (JS energy). Settled when &lt; 1e-7.</summary>
        public double Energy;

        public CoastSim(int nx, int nz, double dx, double dz, float[] bed, byte[] wet,
            double g = 2.5, double damping = 0.55, double shallowDamping = 5.0, double dt = 1.0 / 120.0)
        {
            if (nx <= 0 || nz <= 0) throw new ArgumentException("CoastSim: nx and nz must be positive");
            int n = nx * nz;
            if (bed == null || bed.Length < n) throw new ArgumentException("CoastSim: bed must have nx*nz entries");
            if (wet == null || wet.Length < n) throw new ArgumentException("CoastSim: wet must have nx*nz entries");
            Nx = nx; Nz = nz; Dx = dx; Dz = dz; G = g; DtFixed = dt;
            Bed = bed; Wet = wet;
            H = new float[n];
            Foam = new float[n];
            Qx = new float[(nx + 1) * nz];
            Qz = new float[nx * (nz + 1)];
            FaceDepthX = new float[Qx.Length];
            FaceDepthZ = new float[Qz.Length];
            FaceDampX = new float[Qx.Length];
            FaceDampZ = new float[Qz.Length];

            const double Hcap = 0.3;   // deep water: cap the depth that sets wave speed (keeps CFL ~0.55 and waves readable)
            double hmax = 0.0;
            for (int j = 0; j < nz; j++)
                for (int i = 1; i < nx; i++)
                {
                    int a = j * nx + i - 1, b = a + 1, f = j * (nx + 1) + i;
                    if (wet[a] != 0 && wet[b] != 0)
                    {
                        double Hd = Math.Min(Math.Min((double)bed[a], (double)bed[b]), Hcap);
                        FaceDepthX[f] = (float)Hd;
                        FaceDampX[f] = (float)Damp(Hd, damping, shallowDamping, dt);   // damp() gets the unrounded min
                        hmax = Math.Max(hmax, Hd);
                    }
                }
            for (int j = 1; j < nz; j++)
                for (int i = 0; i < nx; i++)
                {
                    int a = (j - 1) * nx + i, b = j * nx + i, f = j * nx + i;
                    if (wet[a] != 0 && wet[b] != 0)
                    {
                        double Hd = Math.Min(Math.Min((double)bed[a], (double)bed[b]), Hcap);
                        FaceDepthZ[f] = (float)Hd;
                        FaceDampZ[f] = (float)Damp(Hd, damping, shallowDamping, dt);
                        hmax = Math.Max(hmax, Hd);
                    }
                }
            Cfl = Math.Sqrt(g * hmax) * dt * Hypot(1.0 / dx, 1.0 / dz);
            Acc = 0.0;
            Energy = 0.0;
        }

        private static double Damp(double Hd, double damping, double shallowDamping, double dt) =>
            Math.Exp(-(damping + shallowDamping * (1.0 - Math.Min(1.0, Hd / 0.04))) * dt);

        private static double Hypot(double a, double b) => Math.Sqrt(a * a + b * b);

        /// <summary>One fixed substep (JS step).</summary>
        public void Step()
        {
            int nx = Nx, nz = Nz;
            double dx = Dx, dz = Dz, dt = DtFixed;
            float[] h = H, qx = Qx, qz = Qz, Hx = FaceDepthX, Hz = FaceDepthZ, Dfx = FaceDampX, Dfz = FaceDampZ, bed = Bed, foam = Foam;
            byte[] wet = Wet;
            double kx = G * dt / dx, kz = G * dt / dz;
            for (int j = 0; j < nz; j++)
            {
                int r = j * (nx + 1), c = j * nx;
                for (int i = 1; i < nx; i++)
                {
                    double Hf = Hx[r + i];
                    if (Hf == 0.0) continue;
                    qx[r + i] = (float)((double)qx[r + i] * (double)Dfx[r + i] - kx * Hf * ((double)h[c + i] - (double)h[c + i - 1]));
                }
            }
            for (int j = 1; j < nz; j++)
            {
                int c = j * nx;
                for (int i = 0; i < nx; i++)
                {
                    double Hf = Hz[c + i];
                    if (Hf == 0.0) continue;
                    qz[c + i] = (float)((double)qz[c + i] * (double)Dfz[c + i] - kz * Hf * ((double)h[c + i] - (double)h[c - nx + i]));
                }
            }
            double fd = Math.Exp(-1.1 * dt);
            double e = 0.0;
            for (int j = 0; j < nz; j++)
            {
                int r = j * (nx + 1);
                for (int i = 0; i < nx; i++)
                {
                    int c = j * nx + i;
                    if (wet[c] == 0) continue;
                    double v = (double)h[c] - dt * (((double)qx[r + i + 1] - (double)qx[r + i]) / dx + ((double)qz[c + nx] - (double)qz[c]) / dz);
                    if (v > 0.1) v = 0.1; else if (v < -0.1) v = -0.1;
                    h[c] = (float)v;
                    double a = Math.Abs(v);
                    double brk = a / Math.Max((double)bed[c], 0.008);   // wave height vs. depth: breaking in shallows
                    double f = (double)foam[c] * fd + dt * (25.0 * Math.Max(0.0, brk - 0.25) + 220.0 * Math.Max(0.0, a - 0.006));
                    foam[c] = (float)(f > 1.0 ? 1.0 : f);
                    e += v * v;
                }
            }
            Energy = e;
        }

        /// <summary>Advance by real time dt (s) with fixed substeps (at most 6). Returns the substep count (JS advance).</summary>
        public int Advance(double dt)
        {
            Acc = Math.Min(Acc + Math.Max(0.0, dt), DtFixed * 6.0);
            int n = 0;
            while (Acc >= DtFixed && n < 6) { Step(); Acc -= DtFixed; n++; }
            return n;
        }

        /// <summary>Cell index at x, z (relative to the footprint centre), or -1 outside the grid (JS cellAt).</summary>
        public int CellAt(double x, double z)
        {
            int i = (int)Math.Floor((x + Nx * Dx / 2.0) / Dx), j = (int)Math.Floor((z + Nz * Dz / 2.0) / Dz);
            if (i < 0 || j < 0 || i >= Nx || j >= Nz) return -1;
            return j * Nx + i;
        }

        /// <summary>True when (x, z) is on a wet cell (the web's hitWater acceptance test).</summary>
        public bool IsWetAt(double x, double z)
        {
            int c = CellAt(x, z);
            return c >= 0 && Wet[c] != 0;
        }

        private double[] _pokeBuf = new double[256];

        /// <summary>
        /// Zero-net-volume poke: a dip with a compensating wide rim. amp &lt; 0 pushes the water down (JS poke).
        /// Returns false when no wet cell lies within 3.2 sigma.
        /// </summary>
        public bool Poke(double x, double z, double amp, double sigma, double splash = 0.0)
        {
            int nx = Nx, nz = Nz;
            double dx = Dx, dz = Dz;
            double R = sigma * 3.2;
            int i0 = Math.Max(0, (int)Math.Floor((x - R + nx * dx / 2.0) / dx));
            int i1 = Math.Min(nx - 1, (int)Math.Ceiling((x + R + nx * dx / 2.0) / dx));
            int j0 = Math.Max(0, (int)Math.Floor((z - R + nz * dz / 2.0) / dz));
            int j1 = Math.Min(nz - 1, (int)Math.Ceiling((z + R + nz * dz / 2.0) / dz));
            double s2 = sigma * sigma;
            int count = 0;
            double sum = 0.0;
            for (int j = j0; j <= j1; j++)
                for (int i = i0; i <= i1; i++)
                {
                    int c = j * nx + i;
                    if (Wet[c] == 0) continue;
                    double px = -nx * dx / 2.0 + (i + 0.5) * dx - x, pz = -nz * dz / 2.0 + (j + 0.5) * dz - z, r2 = px * px + pz * pz;
                    if (r2 > R * R) continue;
                    double d = amp * (Math.Exp(-r2 / s2) - 0.25 * Math.Exp(-r2 / (4.0 * s2)));
                    if ((count + 1) * 2 > _pokeBuf.Length) Array.Resize(ref _pokeBuf, _pokeBuf.Length * 2);
                    _pokeBuf[count * 2] = c;
                    _pokeBuf[count * 2 + 1] = d;
                    count++;
                    sum += d;
                }
            if (count == 0) return false;
            double corr = sum / count;
            for (int k = 0; k < count; k++)
            {
                int c = (int)_pokeBuf[k * 2];
                double d = _pokeBuf[k * 2 + 1];
                H[c] = (float)((double)H[c] + (d - corr));   // JS h[c] += d - corr
                if (splash != 0.0)
                {
                    double f = (double)Foam[c] + splash * Math.Max(0.0, d / amp);
                    Foam[c] = (float)(f > 1.0 ? 1.0 : f);
                }
            }
            return true;
        }

        /// <summary>
        /// Drag wake from the previous hit to the current one (coast.js:754-759): amplitude scales with the drag speed
        /// (len / max(0.008, elapsedSec), full at <paramref name="speedRef"/> world units per second, never below 25%),
        /// pokes every <paramref name="segment"/> along the segment, at most <paramref name="maxPokes"/>.
        /// Coast: ampMax -0.0055, sigma 0.03, splash 0.08. Returns the poke count.
        /// </summary>
        public int Wake(double fromX, double fromZ, double toX, double toZ, double elapsedSec,
            double ampMax, double sigma = 0.03, double splash = 0.08, double segment = 0.022, int maxPokes = 24, double speedRef = 1.2)
        {
            double len = Hypot(toX - fromX, toZ - fromZ), speed = len / Math.Max(0.008, elapsedSec);
            double amp = ampMax * Math.Max(0.25, Math.Min(1.0, speed / speedRef));
            int n = (int)Math.Min((double)maxPokes, Math.Ceiling(len / segment));
            for (int k = 1; k <= n; k++)
            {
                double u = (double)k / n;
                Poke(fromX + (toX - fromX) * u, fromZ + (toZ - fromZ) * u, amp, sigma, splash);
            }
            return n;
        }

        /// <summary>Σ h over wet cells × cell area (JS volume). Conserved by Step and Poke.</summary>
        public double Volume()
        {
            double s = 0.0;
            for (int c = 0; c < H.Length; c++) if (Wet[c] != 0) s += H[c];
            return s * Dx * Dz;
        }

        /// <summary>Bilinear sim height at (x, z) (glacier.js hAt: indices clamped to the grid, no wet test).</summary>
        public double HeightAt(double x, double z)
        {
            double gx = (x + Nx * Dx / 2.0) / Dx - 0.5, gz = (z + Nz * Dz / 2.0) / Dz - 0.5;
            int i = Math.Max(0, Math.Min(Nx - 2, (int)Math.Floor(gx))), j = Math.Max(0, Math.Min(Nz - 2, (int)Math.Floor(gz)));
            double fx = Clamp01(gx - i), fz = Clamp01(gz - j);
            int c = j * Nx + i;
            double a = H[c] + (H[c + 1] - (double)H[c]) * fx;
            double b = H[c + Nx] + (H[c + Nx + 1] - (double)H[c + Nx]) * fx;
            return a + (b - a) * fz;
        }

        private static double Clamp01(double v) => v < 0.0 ? 0.0 : v > 1.0 ? 1.0 : v;

        /// <summary>
        /// CPU mirror of the water shader's swell (coast.js swellAt, WGSL :347-368; glacier.js:765-772): three
        /// travelling sines. dirX/dirZ = WU.swell.xy (normalised here), amp = WU.swell.z, speed = WU.swell.w.
        /// Returns height and its x / z derivatives.
        /// </summary>
        public static void SwellAt(double x, double z, double t, double dirX, double dirZ, double amp, double speed,
            out double height, out double dhdx, out double dhdz)
        {
            double l = Hypot(dirX, dirZ);
            double ax = l > 0 ? dirX / l : 0.0, az = l > 0 ? dirZ / l : 0.0;
            double sx = -az, sz = ax;   // side = (-dir.y, dir.x)
            height = 0.0; dhdx = 0.0; dhdz = 0.0;
            for (int i = 0; i < 3; i++)
            {
                double dX, dZ, k, am;
                if (i == 0) { dX = ax; dZ = az; k = 11.0; am = 1.0; }
                else if (i == 1) { dX = ax + sx * 0.35; dZ = az + sz * 0.35; k = 19.0; am = 0.45; }
                else { dX = ax - sx * 0.5; dZ = az - sz * 0.5; k = 31.0; am = 0.2; }
                double dl = Hypot(dX, dZ);
                dX /= dl; dZ /= dl;
                double a = am * amp, w = Math.Sqrt(k * 2.5) * speed;
                double ph = (x * dX + z * dZ) * k - t * w + i * 1.7;
                height += a * Math.Sin(ph);
                double cs = a * k * Math.Cos(ph);
                dhdx += cs * dX;
                dhdz += cs * dZ;
            }
        }
    }

    /// <summary>
    /// The sim's static per-cell field and its RGBA32F packing (coast.js:618-640, identical in island, glacier, basalt,
    /// ruins): r = height (inside only), g = foam (inside only), b = signed bed depth bedS, a = inside; cells outside
    /// the footprint with an inside neighbour (3×3) get the neighbours' mean height and bedS ("ghosts") so bilinear
    /// reads at the rim stay smooth.
    /// </summary>
    public sealed class CoastSimField
    {
        public readonly int Nx, Nz;
        /// <summary>1 inside the rounded footprint.</summary>
        public readonly byte[] Inside;
        /// <summary>Signed bed depth, max(-0.05, b) (glacier: raw b).</summary>
        public readonly float[] BedS;
        /// <summary>Packed RGBA32F texels, row j = z index (uploaded as is).</summary>
        public readonly float[] Rgba;
        private readonly int[] _ghostCell;
        private readonly int[][] _ghostNb;

        public CoastSimField(int nx, int nz, byte[] inside, float[] bedS)
        {
            Nx = nx; Nz = nz; Inside = inside; BedS = bedS;
            int n = nx * nz;
            Rgba = new float[n * 4];
            var cells = new System.Collections.Generic.List<int>();
            var nbs = new System.Collections.Generic.List<int[]>();
            var nb = new System.Collections.Generic.List<int>(8);
            for (int j = 0; j < nz; j++)
                for (int i = 0; i < nx; i++)
                {
                    int c = j * nx + i;
                    if (inside[c] != 0) continue;
                    nb.Clear();
                    for (int b = -1; b <= 1; b++)
                        for (int a = -1; a <= 1; a++)
                        {
                            int ii = i + a, jj = j + b;
                            if ((a != 0 || b != 0) && ii >= 0 && jj >= 0 && ii < nx && jj < nz && inside[jj * nx + ii] != 0) nb.Add(jj * nx + ii);
                        }
                    if (nb.Count > 0) { cells.Add(c); nbs.Add(nb.ToArray()); }
                }
            _ghostCell = cells.ToArray();
            _ghostNb = nbs.ToArray();
        }

        public int GhostCount => _ghostCell.Length;

        /// <summary>
        /// The usual field derivation (coast/island/basalt/ruins): bed = max(0, b), wet = inside &amp;&amp; b &gt; 0.004,
        /// from a packed sim texture (the extractor sidecar "&lt;id&gt;-sim": b channel = bedS, a = inside). The sidecar
        /// keeps max(-0.05, b), which gives the same bed and wet as the JS raw b.
        /// </summary>
        public static CoastSimField FromPackedTexture(float[] rgba, int nx, int nz, out float[] bed, out byte[] wet)
        {
            int n = nx * nz;
            var inside = new byte[n];
            var bedS = new float[n];
            bed = new float[n];
            wet = new byte[n];
            for (int c = 0; c < n; c++)
            {
                inside[c] = rgba[c * 4 + 3] > 0.5f ? (byte)1 : (byte)0;
                bedS[c] = rgba[c * 4 + 2];
                double b = bedS[c];
                bed[c] = (float)Math.Max(0.0, b);
                wet[c] = inside[c] != 0 && b > 0.004 ? (byte)1 : (byte)0;
            }
            // Ghost cells of the sidecar already hold the neighbour mean of bedS; Pack() rewrites that same mean from
            // the (exact) inside neighbours every frame, so the b channel matches the JS upload.
            return new CoastSimField(nx, nz, inside, bedS);
        }

        /// <summary>JS pack(): writes Rgba from the sim state.</summary>
        public void Pack(CoastSim sim)
        {
            float[] h = sim.H, f = sim.Foam, t = Rgba;
            int n = Nx * Nz;
            for (int c = 0; c < n; c++)
            {
                int o = c * 4;
                bool ins = Inside[c] != 0;
                t[o] = ins ? h[c] : 0f;
                t[o + 1] = ins ? f[c] : 0f;
                t[o + 2] = BedS[c];
                t[o + 3] = ins ? 1f : 0f;
            }
            for (int k = 0; k < _ghostCell.Length; k++)
            {
                int c = _ghostCell[k];
                int[] nb = _ghostNb[k];
                double sh = 0.0, sb = 0.0;
                for (int q = 0; q < nb.Length; q++) { sh += h[nb[q]]; sb += BedS[nb[q]]; }
                t[c * 4] = (float)(sh / nb.Length);
                t[c * 4 + 2] = (float)(sb / nb.Length);
            }
        }
    }
}
