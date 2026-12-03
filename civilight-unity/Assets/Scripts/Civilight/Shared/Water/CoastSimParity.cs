using System;
using System.Text;

namespace Civilight.Unity.Civilight.Shared.Water
{
    /// <summary>
    /// C# half of the node parity check (tools/parity/coastsim-parity.mjs). Runs the identical scripted scenarios on
    /// <see cref="CoastSim"/> and compares with the numbers the node script printed from the prototype's own CoastSim.
    /// Pure C# (call from an edit-mode test, an editor menu or a debug button):
    ///
    ///   var report = CoastSimParity.Run(coastSimRgba);   // coastSimRgba: BiomeData.Floats("coast-sim") or null
    ///   Debug.Log(report.Log); if (!report.Ok) ...
    ///
    /// Scenario B ("coast") needs the extractor sidecar's coast-sim texture (bed / inside of the real coast); it is
    /// skipped when <paramref name="coastSimRgba"/> is null. Tolerance 1e-4 of each quantity's scale (spec 3.3 C1).
    /// </summary>
    public static class CoastSimParity
    {
        public sealed class Report
        {
            public bool Ok;
            public int Checked;
            public int Failed;
            public string Log = "";
        }

        private readonly struct Checkpoint
        {
            public readonly int K;
            public readonly double SumH, SumAbsH, SumFoam, WSum, SumQx, SumQz, Energy, Volume, ProbeH, ProbeFoam, Acc;
            public Checkpoint(int k, double sumH, double sumAbsH, double sumFoam, double wsum, double sumQx, double sumQz,
                double energy, double volume, double probeH, double probeFoam, double acc)
            {
                K = k; SumH = sumH; SumAbsH = sumAbsH; SumFoam = sumFoam; WSum = wsum; SumQx = sumQx; SumQz = sumQz;
                Energy = energy; Volume = volume; ProbeH = probeH; ProbeFoam = probeFoam; Acc = acc;
            }
        }

        private sealed class Scenario
        {
            public readonly string Name;
            public readonly int NWet, NInside;
            public readonly double SumBedS, Cfl;
            public readonly Checkpoint[] Steps;
            public Scenario(string name, int nWet, int nInside, double sumBedS, double cfl, Checkpoint[] steps)
            {
                Name = name; NWet = nWet; NInside = nInside; SumBedS = sumBedS; Cfl = cfl; Steps = steps;
            }
        }

        // Printed by `node tools/parity/coastsim-parity.mjs --print` against the 2026-12-03 prototype.
        private static readonly Scenario[] Expected =
        {
            new Scenario("A_default", 8869, -1, 0.0, 0.4969979188255724, new[]
            {
                new Checkpoint(29, 3.3271818161084373e-09, 0.9778151835331893, 1.7366033956641331, 0.1912682188956924, -4.0839467320647816e-05, -3.661001348630821e-05, 0.0005213155253860572, 1.4031243468760869e-12, -5.987537406326737e-06, 0.18184614181518555, 1.0408340855860843e-17),
                new Checkpoint(119, 3.397093095713899e-08, 2.7760936878902065, 4.0014659560390555, -1.0774397265952445, -0.0013217085738039813, 0.004281473146990122, 0.0018097610987301903, 1.4326070213908264e-11, -0.00026675546541810036, 0.011002926155924797, 1.0408340855860843e-17),
                new Checkpoint(299, 5.70744331795936e-08, 0.5916593203855358, 0.16245697752759902, -0.003282814141090995, -0.0029153654404420193, -0.003456726567892976, 7.340956095490049e-05, 2.4069176619901953e-11, 2.4614771973574534e-05, 4.028247712994926e-05, 1.0408340855860843e-17),
            }),
            new Scenario("A_damping025", 8869, -1, 0.0, 0.4969979188255724, new[]
            {
                new Checkpoint(29, 8.440762420743148e-09, 1.1103623550436996, 1.7377624228829518, 0.20370372934194564, -4.58175490452876e-05, -4.031204389430887e-05, 0.0006735107033405075, 3.5596008614262796e-12, -7.108423687895993e-06, 0.18219660222530365, 1.0408340855860843e-17),
                new Checkpoint(119, 4.006363241160216e-09, 3.5844569709224423, 4.003350411366, -1.368419391683112, -0.0016515640657666086, 0.005162488904696061, 0.0029349115176099793, 1.6895457227150464e-12, -0.0003629728453233838, 0.011024130508303642, 1.0408340855860843e-17),
                new Checkpoint(299, -2.8747958680241936e-08, 1.5807358631526505, 0.17795412242134212, -0.19383447589921232, -0.005223732435695183, -0.008067326274693976, 0.0005219984230154059, -1.212346152889667e-11, 4.615289071807638e-05, 4.0360122511629015e-05, 1.0408340855860843e-17),
            }),
            new Scenario("B_coast", 8983, 12436, 1483.5720170263057, 0.49261333545026215, new[]
            {
                new Checkpoint(29, 2.2521521876820397e-09, 0.9374797498237927, 1.7569654301041737, 0.5778625074072105, -0.0009637461703138892, -0.0013204893195517904, 0.0005176153313943338, 9.49767623791294e-13, -2.9510365493479185e-05, 0.1873496174812317, 1.0408340855860843e-17),
                new Checkpoint(119, -9.992758620569475e-09, 2.9016353718900216, 4.026116211257204, 0.8222107708419273, -0.0031507906230294758, -0.003938881509054859, 0.001744625464953639, -4.214101809854314e-12, 0.0002588273782748729, 0.01133592240512371, 1.0408340855860843e-17),
                new Checkpoint(299, -1.0491430169068394e-08, 0.6542130902673586, 0.05730490240142849, -0.48490032269146655, 0.003096032458558523, 0.0018868140026579994, 8.64850622633631e-05, -4.424399361796222e-12, 2.6945061108563095e-05, 4.150163658778183e-05, 1.0408340855860843e-17),
            }),
        };

        private const int Nx = 112, Nz = 112;      // COAST_DIMS nx / nz
        private const double SlabW = 2.3, SlabD = 2.3, SlabR = 0.24;
        private static readonly double[] Dts = { 1.0 / 60.0, 1.0 / 45.0, 1.0 / 120.0, 0.05, 0.1 };
        private static readonly int[] CheckpointsK = { 29, 119, 299 };
        private const double Tol = 1e-4;

        public static Report Run(float[] coastSimRgba = null)
        {
            var rep = new Report();
            var log = new StringBuilder();
            foreach (var e in Expected)
            {
                CoastSim sim;
                int nWet, nInside = -1;
                double sumBedS = 0.0;
                double dx = SlabW / Nx, dz = SlabD / Nz;
                if (e.Name == "B_coast")
                {
                    if (coastSimRgba == null || coastSimRgba.Length < Nx * Nz * 4)
                    {
                        log.AppendLine("B_coast: skipped (no coast-sim sidecar texture)");
                        continue;
                    }
                    var field = CoastSimField.FromPackedTexture(coastSimRgba, Nx, Nz, out var bed, out var wet);
                    nWet = 0; nInside = 0;
                    for (int c = 0; c < Nx * Nz; c++)
                    {
                        nWet += wet[c];
                        if (field.Inside[c] != 0) { nInside++; sumBedS += field.BedS[c]; }
                    }
                    sim = new CoastSim(Nx, Nz, dx, dz, bed, wet);
                }
                else
                {
                    Synthetic(out var bed, out var wet, out nWet);
                    sim = e.Name == "A_damping025" ? new CoastSim(Nx, Nz, dx, dz, bed, wet, damping: 0.25) : new CoastSim(Nx, Nz, dx, dz, bed, wet);
                }
                Cmp(rep, log, e.Name + ".nWet", nWet, e.NWet, 0);
                if (e.NInside >= 0) { Cmp(rep, log, e.Name + ".nInside", nInside, e.NInside, 0); Cmp(rep, log, e.Name + ".sumBedS", sumBedS, e.SumBedS, 0); }
                Cmp(rep, log, e.Name + ".cfl", sim.Cfl, e.Cfl, 0);
                var got = RunScript(sim);
                double area = dx * dz;
                for (int i = 0; i < e.Steps.Length && i < got.Length; i++)
                {
                    var x = e.Steps[i];
                    var g = got[i];
                    string p = $"{e.Name}.k{x.K}.";
                    Cmp(rep, log, p + "sumH", g.SumH, x.SumH, x.SumAbsH);
                    Cmp(rep, log, p + "sumAbsH", g.SumAbsH, x.SumAbsH, 0);
                    Cmp(rep, log, p + "sumFoam", g.SumFoam, x.SumFoam, 0);
                    Cmp(rep, log, p + "wsum", g.WSum, x.WSum, x.SumAbsH);
                    Cmp(rep, log, p + "sumQx", g.SumQx, x.SumQx, 0);
                    Cmp(rep, log, p + "sumQz", g.SumQz, x.SumQz, 0);
                    Cmp(rep, log, p + "energy", g.Energy, x.Energy, 0);
                    Cmp(rep, log, p + "volume", g.Volume, x.Volume, x.SumAbsH * area);
                    Cmp(rep, log, p + "probeH", g.ProbeH, x.ProbeH, 0);
                    Cmp(rep, log, p + "probeFoam", g.ProbeFoam, x.ProbeFoam, 0);
                    Cmp(rep, log, p + "acc", g.Acc, x.Acc, 1e-9);
                }
            }
            rep.Ok = rep.Failed == 0;
            log.AppendLine(rep.Ok ? $"coastsim-parity (C#): OK ({rep.Checked} values within {Tol})"
                                  : $"coastsim-parity (C#): {rep.Failed} of {rep.Checked} values differ (tolerance {Tol})");
            rep.Log = log.ToString();
            return rep;
        }

        private static void Cmp(Report rep, StringBuilder log, string label, double got, double want, double reference)
        {
            rep.Checked++;
            double d = Math.Abs(got - want), s = Math.Max(Math.Abs(want), reference);
            if (d <= Tol * s + 1e-12) return;
            rep.Failed++;
            log.AppendLine($"MISMATCH {label}: got {got:R} expected {want:R}");
        }

        // coast.js rrSdf (rounded-rectangle signed distance, centre at the origin).
        private static double RrSdf(double x, double z, double hw, double hd, double r)
        {
            double qx = Math.Abs(x) - (hw - r), qz = Math.Abs(z) - (hd - r);
            double mx = Math.Max(qx, 0.0), mz = Math.Max(qz, 0.0);
            return Math.Sqrt(mx * mx + mz * mz) + Math.Min(Math.Max(qx, qz), 0.0) - r;
        }

        private static void Synthetic(out float[] bed, out byte[] wet, out int nWet)
        {
            double dx = SlabW / Nx, dz = SlabD / Nz, hw = SlabW / 2.0, hd = SlabD / 2.0;
            bed = new float[Nx * Nz];
            wet = new byte[Nx * Nz];
            nWet = 0;
            for (int j = 0; j < Nz; j++)
                for (int i = 0; i < Nx; i++)
                {
                    int c = j * Nx + i;
                    double x = -hw + (i + 0.5) * dx, z = -hd + (j + 0.5) * dz;
                    bool inside = RrSdf(x, z, hw, hd, SlabR) <= 0.0;
                    double b = 0.26 + 0.2 * z - 0.35 * x * x + 0.1 * x * z;
                    bed[c] = (float)Math.Max(0.0, b);
                    wet[c] = inside && b > 0.004 ? (byte)1 : (byte)0;
                    nWet += wet[c];
                }
        }

        private static Checkpoint[] RunScript(CoastSim sim)
        {
            var outp = new Checkpoint[CheckpointsK.Length];
            int n = 0;
            bool hasPrev = false;
            double px = 0, pz = 0;
            for (int k = 0; k < 300; k++)
            {
                if (k == 0) sim.Poke(0.1, 0.2, -0.022, 0.045, 0.6);
                if (k == 40) sim.Poke(-0.3, 0.5, -0.03, 0.05, 0.7);
                if (k >= 60 && k <= 90 && (k - 60) % 3 == 0)
                {
                    double x = -0.5 + 0.03 * (k - 60), z = 0.3 + 0.01 * (k - 60);
                    if (hasPrev) sim.Wake(px, pz, x, z, 3.0 / 60.0, -0.0055, 0.03, 0.08);
                    px = x; pz = z; hasPrev = true;
                }
                if (k == 95) sim.Wake(0.2, -0.1, 0.2, -0.1, 0.004, -0.0055, 0.03, 0.08);
                if (k == 150) sim.Poke(0.6, -0.4, -0.022, 0.045, 0.6);
                if (k == 200) sim.Poke(5, 5, -0.022, 0.045, 0.6);
                sim.Advance(Math.Min(Dts[k % 5], 0.1));
                if (n < CheckpointsK.Length && CheckpointsK[n] == k) outp[n++] = Sum(sim, k);
            }
            return outp;
        }

        private static Checkpoint Sum(CoastSim sim, int k)
        {
            double sumH = 0, sumAbsH = 0, sumFoam = 0, wsum = 0, sumQx = 0, sumQz = 0;
            for (int c = 0; c < sim.H.Length; c++)
            {
                sumH += sim.H[c];
                sumAbsH += Math.Abs((double)sim.H[c]);
                sumFoam += sim.Foam[c];
                wsum += sim.H[c] * (double)((c % 97) + 1);
            }
            for (int f = 0; f < sim.Qx.Length; f++) sumQx += sim.Qx[f];
            for (int f = 0; f < sim.Qz.Length; f++) sumQz += sim.Qz[f];
            int p = sim.CellAt(0.1, 0.2);
            return new Checkpoint(k, sumH, sumAbsH, sumFoam, wsum, sumQx, sumQz, sim.Energy, sim.Volume(),
                p >= 0 ? sim.H[p] : 0.0, p >= 0 ? sim.Foam[p] : 0.0, sim.Acc);
        }
    }
}
