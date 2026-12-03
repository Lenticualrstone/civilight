using System.Collections.Generic;
using System.Text;
using UnityEngine;

namespace Civilight.Unity.Civilight.Shared.Pick
{
    /// <summary>
    /// Runtime self-check of the C# picking maths against the web's: the same fixed rays (A..L) and synthetic world as
    /// tools/parity/pick-parity.mjs (which runs the verbatim JS and prints the expected values embedded below).
    /// Unity is not needed to read the numbers; to run the check call <see cref="Run"/> (e.g. once from a debug menu or a
    /// PlayMode test) and log the result: an empty string means every case matched within the tolerance
    /// (2e-3: float vs double, plus march-step quantisation).
    ///
    /// Regenerate the tables: node tools/parity/pick-parity.mjs --json  (then re-encode as the F(...) rows below:
    /// hitWater [x,z,cell], rainforest [1=water|0=gust,x,z], caveLake [x,y,z], mesa [x,y,z,water,k],
    /// trav [x,y,z,water,k,level], forest [x,y,z,kind], cave [x,y,z,kind,key], coral/alien [x,y,z], slab [t0,t1];
    /// kind = (int)PickKind).
    /// </summary>
    public static class CivPickParity
    {
        const float Base = 0.05f, Hw = 1.2f, Hd = 1.2f, Rr = 0.15f;
        const int Nx = 24, Nz = 24;
        const float Cell = 0.1f;

        static float[] F(params float[] v) => v;

        static CivRay RayTo(float ox, float oy, float oz, float tx, float ty, float tz) =>
            new CivRay(new Vector3(ox, oy, oz), new Vector3(tx - ox, ty - oy, tz - oz));

        /// <summary>Rays A..L (origin + target, or origin + direction), the same as pick-parity.mjs RAYS.</summary>
        static readonly CivRay[] Rays =
        {
            RayTo(0.3f, 1.6f, 1.9f, 0.2f, 0.18f, 0.1f),                          // A
            RayTo(-0.8f, 1.2f, 1.4f, -0.4f, 0.15f, -0.3f),                       // B
            RayTo(1.0f, 0.9f, -1.5f, 0.0f, 0.2f, 0.2f),                          // C
            new CivRay(new Vector3(0f, 3f, 0f), new Vector3(0.2f, -1f, 0.1f)),   // D
            new CivRay(new Vector3(0.2f, 0.5f, 0.9f), new Vector3(0f, 1f, 0f)),  // E (up: misses everything)
            RayTo(0.0f, 0.4f, 3.0f, 0.0f, 0.3f, -3.0f),                          // F (near horizontal)
            RayTo(-1.6f, 1.3f, 1.1f, -0.5f, 0.35f, 0.3f),                        // G
            RayTo(0.1f, 1.4f, 1.7f, 0.3f, 0.9f, 0.2f),                           // H
            RayTo(-1.1f, 1.5f, 0.3f, -1.15f, 0.35f, -1.15f),                     // I (dry cell 0,0)
            new CivRay(new Vector3(-1.2f, 0.5f, 0.2f), new Vector3(1f, -0.08f, 0f)), // J (axis parallel, alien obstacle)
            RayTo(1.0f, 0.9f, 1.7f, 0.9f, 0.5f, 0.6f),                           // K (cave sphere)
            RayTo(-1.0f, 1.2f, 0.4f, -0.5f, 0.8f, -0.4f),                        // L (accent sphere / crown1)
        };

        // synthetic fields (pick-parity.mjs header)
        static float H(float x, float z) => 0.12f + 0.08f * Mathf.Sin(3f * x) * Mathf.Cos(2f * z) + 0.06f * (x + 1.2f) / 2.4f;
        static float XOf(int k) => -Hw + (k % (Nx + 1)) * Cell;
        static float CoralGround(float x, float z) => 0.1f + 0.1f * Mathf.Sin(2f * x) * Mathf.Cos(z);
        static float AlienGround(float x, float z) => x > 0f ? 0.25f : 0f;
        static float LakeFloor(float x, float z) => 0.05f + 0.03f * Mathf.Sin(2f * x);
        static float LakeCeil(float x, float z) => 0.9f + 0.05f * Mathf.Cos(z);
        static float Rock(float x, float y, float z) => Mathf.Sqrt((x - 0.2f) * (x - 0.2f) + (y - 0.6f) * (y - 0.6f) + (z + 0.1f) * (z + 0.1f)) - 0.5f;
        static float PoolDn(int i, float x, float z) => Mathf.Sqrt(x * x + z * z) / 0.8f;
        static float PoolFloor(float x, float z) => 0.1f + 0.05f * x;

        // ── expected (from `node tools/parity/pick-parity.mjs --json`) ──
        static readonly float[] ExpRrSdf = F(-1.2f, -0.1f, 0.04799f, 0.1f, -0.038197f, -0.2f);
        static readonly float[][] ExpHitWater =
            { F(0.211972f, 0.315493f, 374.0f),
            F(-0.47619f, 0.02381f, 295.0f),
            F(0.214286f, -0.164286f, 254.0f),
            F(0.53f, 0.265f, 353.0f),
            null,
            F(0.0f, 0.0f, 276.0f),
            F(-0.5f, 0.3f, 367.0f),
            null,
            null,
            null,
            F(0.8625f, 0.1875f, 332.0f),
            null };
        static readonly float[][] ExpRain =
            { F(1.0f, 0.211972f, 0.315493f),
            F(1.0f, -0.47619f, 0.02381f),
            F(1.0f, 0.214286f, -0.164286f),
            F(1.0f, 0.53f, 0.265f),
            F(0.0f, 0.2f, 0.9f),
            F(1.0f, 0.0f, 0.0f),
            F(1.0f, -0.5f, 0.3f),
            F(0.0f, 0.42f, -0.7f),
            F(0.0f, -1.13913f, -0.834783f),
            F(1.0f, 0.675f, 0.2f),
            F(1.0f, 0.8625f, 0.1875f),
            F(0.0f, -0.25f, -0.8f) };
        static readonly float[][] ExpLake =
            { null,
            null,
            F(0.142857f, 0.3f, -0.042857f),
            null,
            null,
            null,
            F(-0.442105f, 0.3f, 0.257895f),
            null,
            null,
            null,
            F(0.85f, 0.3f, 0.05f),
            null };
        static readonly float[][] ExpMesa =
            { F(0.20478f, 0.247874f, 0.186038f, 0.0f, 364.0f),
            F(-0.415998f, 0.191996f, -0.232007f, 1.0f, 258.0f),
            F(0.009578f, 0.206705f, 0.183717f, 1.0f, 362.0f),
            F(0.543821f, 0.280896f, 0.27191f, 0.0f, 392.0f),
            null,
            null,
            F(-0.333923f, 0.20657f, 0.179217f, 1.0f, 359.0f),
            null,
            null,
            null,
            F(0.841608f, 0.266433f, -0.042308f, 0.0f, 320.0f),
            null };
        static readonly float[][] ExpTrav =
            { F(0.20478f, 0.247874f, 0.186038f, 0.0f, 364.0f, 0.2f),
            F(-0.438095f, 0.25f, -0.138095f, 1.0f, 283.0f, 0.2f),
            F(0.071429f, 0.25f, 0.078571f, 1.0f, 338.0f, 0.2f),
            F(0.543821f, 0.280896f, 0.27191f, 0.0f, 392.0f, 0.2f),
            null,
            null,
            F(-0.384211f, 0.25f, 0.215789f, 1.0f, 358.0f, 0.2f),
            null,
            null,
            null,
            F(0.841608f, 0.266433f, -0.042308f, 0.0f, 320.0f, 0.2f),
            null };
        static readonly float[][] ExpForest =
            { F(0.204686f, 0.246544f, 0.184352f, 1.0f),
            F(-0.430069f, 0.228931f, -0.172208f, 1.0f),
            F(0.041071f, 0.22875f, 0.130179f, 1.0f),
            F(0.371991f, 1.140044f, 0.185996f, 2.0f),
            null,
            null,
            F(-0.358988f, 0.228217f, 0.197446f, 1.0f),
            F(0.268502f, 0.978745f, 0.436235f, 2.0f),
            null,
            F(0.3f, 0.38f, 0.2f, 3.0f),
            F(0.841631f, 0.266523f, -0.042062f, 1.0f),
            F(-0.602062f, 0.88165f, -0.236701f, 2.0f) };
        static readonly float[][] ExpCave =
            { F(0.208451f, 0.3f, 0.252113f, 6.0f, -1.0f),
            F(-0.457143f, 0.3f, -0.057143f, 6.0f, -1.0f),
            F(0.422162f, 0.495513f, -0.517675f, 7.0f, -1.0f),
            F(0.401691f, 0.991547f, 0.200845f, 7.0f, -1.0f),
            null,
            F(0.0f, 0.354136f, 0.248132f, 7.0f, -1.0f),
            F(-0.442105f, 0.3f, 0.257895f, 6.0f, -1.0f),
            F(0.287138f, 0.932155f, 0.296464f, 7.0f, -1.0f),
            null,
            F(-0.115465f, 0.413237f, 0.2f, 7.0f, -1.0f),
            F(0.917025f, 0.568101f, 0.787276f, 4.0f, 0.0f),
            F(-0.621988f, 0.89759f, -0.20482f, 4.0f, 1.0f) };
        static readonly float[][] ExpCoral =
            { F(0.197472f, 0.144101f, 0.054494f),
            F(-0.504762f, 0.425f, 0.145238f),
            F(-0.184668f, 0.070733f, 0.513935f),
            F(0.561012f, 0.194942f, 0.280506f),
            F(0.2f, 0.65f, 0.9f),
            F(0.0f, 0.35f, 0.0f),
            F(-0.172382f, 0.067057f, 0.061733f),
            F(0.413333f, 0.616667f, -0.65f),
            F(-1.141079f, 0.555172f, -0.891304f),
            F(0.0f, 0.404f, 0.2f),
            F(0.824303f, 0.197213f, -0.232665f),
            F(-0.25f, 0.6f, -0.8f) };
        static readonly float[][] ExpAlienShallow =
            { F(0.205533f, 0.258574f, 0.1996f),
            F(-0.519048f, 0.4625f, 0.205952f),
            F(0.075743f, 0.25302f, 0.071236f),
            F(0.548325f, 0.258375f, 0.274162f),
            F(0.2f, 0.635f, 0.9f),
            F(0.0f, 0.352f, 0.12f),
            F(-0.630263f, 0.4625f, 0.394737f),
            F(0.406f, 0.635f, -0.595f),
            F(-1.140015f, 0.579655f, -0.860435f),
            F(-0.12f, 0.4136f, 0.2f),
            F(0.838349f, 0.253396f, -0.078162f),
            F(-0.275f, 0.62f, -0.76f) };
        static readonly float[][] ExpAlienMid =
            { F(0.205533f, 0.258574f, 0.1996f),
            F(-0.519048f, 0.4625f, 0.205952f),
            F(0.075743f, 0.25302f, 0.071236f),
            F(0.548325f, 0.258375f, 0.274162f),
            F(0.2f, 0.635f, 0.9f),
            F(0.0f, 0.352f, 0.12f),
            F(-0.630263f, 0.4625f, 0.394737f),
            F(0.406f, 0.635f, -0.595f),
            F(-1.140015f, 0.579655f, -0.860435f),
            F(-0.472325f, 0.441786f, 0.2f),
            F(0.838349f, 0.253396f, -0.078162f),
            F(-0.275f, 0.62f, -0.76f) };
        static readonly float[][] ExpSlab =
            { F(1.292881f, 2.504957f),
            F(0.776293f, 2.231842f),
            F(0.369326f, 2.541312f),
            F(2.254329f, 3.02285f),
            F(0.0f, 0.3f),
            F(1.80025f, 4.200583f),
            F(0.873193f, 2.182982f),
            F(1.912485f, 3.081226f),
            F(1.126909f, 1.915191f),
            F(0.0f, 2.407668f),
            F(0.53397f, 2.49631f),
            F(1.024695f, 2.04939f) };

        /// <summary>Returns "" when every case matches, else one line per mismatch.</summary>
        public static string Run(float tol = 2e-3f)
        {
            var sb = new StringBuilder();
            int total = 0, bad = 0;

            void Chk(string name, int ray, float[] exp, bool hit, params float[] got)
            {
                total++;
                string label = name + " " + (char)('A' + ray);
                if (exp == null)
                {
                    if (hit) { bad++; sb.AppendLine(label + ": expected miss, got hit"); }
                    return;
                }
                if (!hit) { bad++; sb.AppendLine(label + ": expected hit, got miss"); return; }
                for (int i = 0; i < exp.Length; i++)
                    if (!(Mathf.Abs(exp[i] - got[i]) <= tol))
                    {
                        bad++;
                        sb.AppendLine(label + ": component " + i + " expected " + exp[i] + " got " + got[i]);
                        return;
                    }
            }

            // rrSdf
            float[,] pts = { { 0f, 0f }, { 1.1f, 0.2f }, { 1.19f, 1.19f }, { 1.3f, -0.4f }, { -1.15f, 1.1f }, { 0.9f, -1f } };
            for (int i = 0; i < ExpRrSdf.Length; i++)
            {
                total++;
                float v = CivPick.RoundedRectSdf(pts[i, 0], pts[i, 1], Hw, Hd, Rr);
                if (!(Mathf.Abs(v - ExpRrSdf[i]) <= 1e-4f)) { bad++; sb.AppendLine("rrSdf #" + i + ": expected " + ExpRrSdf[i] + " got " + v); }
            }

            // synthetic tables
            var y = new float[(Nx + 1) * (Nz + 1)];
            for (int j = 0; j <= Nz; j++)
                for (int i = 0; i <= Nx; i++) y[j * (Nx + 1) + i] = H(-Hw + i * Cell, -Hw + j * Cell);
            var grid = new PickGrid(Nx, Nz, Hw, Hd, Cell, Cell, y);
            var wet = new byte[Nx * Nz];
            for (int j = 0; j < Nz; j++)
                for (int i = 0; i < Nx; i++) wet[j * Nx + i] = (byte)(((i * 7 + j * 3) % 6) != 0 ? 1 : 0);
            int nv = (Nx + 1) * (Nz + 1);
            var inc = new byte[nv]; var cd = new float[nv]; var fh = new float[nv];
            var tWet = new byte[nv]; var tLv = new float[nv];
            for (int k = 0; k < nv; k++)
            {
                float x = XOf(k);
                inc[k] = (byte)(x > 0.9f ? 0 : 1); cd[k] = 0.01f; fh[k] = x < 0.2f ? 0.02f : 0f;
                tWet[k] = (byte)(x < 0.2f ? 1 : 0); tLv[k] = 0.20f;
            }
            var mesa = new MesaSurface { Grid = grid, Inc = inc, Cd = cd, Fh = fh, Bed = 0.10f, Water = 0.05f, DipAt = (x, z) => 0.01f * Mathf.Sin(4f * z) };
            var trav = new TravertineSurface { Grid = grid, Wet = tWet, Lv = tLv };
            var crowns = new List<PickShape> { PickShape.Sphere(new Vector3(0.3f, 0.9f, 0.2f), 0.3f, 0), PickShape.Sphere(new Vector3(-0.5f, 0.8f, -0.4f), 0.25f, 1) };
            var trunks = new List<PickShape>
            {
                PickShape.Segment(new Vector3(0.3f, 0.1f, 0.2f), new Vector3(0.3f, 0.7f, 0.2f), 0.03f, 0),
                PickShape.Segment(new Vector3(-0.5f, 0.1f, -0.4f), new Vector3(-0.45f, 0.6f, -0.35f), 0.02f, 1),
            };
            var shapes = new List<PickShape>
            {
                PickShape.Segment(new Vector3(0.3f, 0.1f, 0.2f), new Vector3(0.3f, 0.7f, 0.2f), 0.04f, 0),
                PickShape.Sphere(new Vector3(-0.5f, 0.8f, -0.4f), 0.25f, 1),
                PickShape.Sphere(new Vector3(0.9f, 0.5f, 0.6f), 0.2f, 0),
            };
            var pools = new List<float> { 0.25f };
            var obstacles = new List<Vector4> { new Vector4(-0.3f, 0.4f, 0.2f, 0.2f) };

            for (int r = 0; r < Rays.Length; r++)
            {
                CivRay ray = Rays[r];

                bool h = CivPickWater.HitWetGrid(ray, Base + 0.30f, Nx, Nz, Cell, Cell, wet, out Vector2 xz, out int cell);
                Chk("hitWater", r, ExpHitWater[r], h, xz.x, xz.y, cell);

                Vector2 q;
                if (CivPickWater.RainforestWater(ray, Base + 0.30f, 1.15f, Rr, 0.30f, H, out q)) Chk("rainforest", r, ExpRain[r], true, 1f, q.x, q.y);
                else
                {
                    if (!CivPick.PlaneXZ(ray, Base + 0.25f + 0.3f, out q)) q = Vector2.zero;
                    Chk("rainforest", r, ExpRain[r], true, 0f, q.x, q.y);
                }

                h = CivPickWater.CaveLake(ray, Base, 0.25f, 1.0f, Hw, Hd, Rr, LakeFloor, LakeCeil, out Vector3 lk);
                Chk("caveLake", r, ExpLake[r], h, lk.x, lk.y, lk.z);

                h = CivPickHeightfield.March(ray, mesa, Base, 0.9f, Hw, Hd, Rr, CivPickHeightfield.MesaStep, out PickHit mh);
                Chk("mesa", r, ExpMesa[r], h, mh.P.x, mh.P.y, mh.P.z, mh.Water ? 1f : 0f, mh.K);

                h = CivPickHeightfield.March(ray, trav, Base, 0.8f, Hw, Hd, Rr, CivPickHeightfield.TravertineStep, out PickHit th);
                Chk("trav", r, ExpTrav[r], h, th.P.x, th.P.y, th.P.z, th.Water ? 1f : 0f, th.K, th.Level);

                h = CivPickShapes.CrystalForest(ray, crowns, trunks, Base, 0.2f, 0.18f, Hw, Hd, Rr, H, out ShapeHit fh2);
                Chk("forest", r, ExpForest[r], h, fh2.P.x, fh2.P.y, fh2.P.z, (int)fh2.Kind);

                h = CivPickShapes.CrystalCave(ray, shapes, Base, Hw, 2.3f, Rock, pools, PoolDn, PoolFloor, out ShapeHit ch);
                Chk("cave", r, ExpCave[r], h, ch.P.x, ch.P.y, ch.P.z, (int)ch.Kind, ch.Key);

                h = CivPickShapes.ReefBurstPoint(ray, Base, 0.8f, 2.4f, 2.4f, Rr, CoralGround, out Vector3 at);
                Chk("coral", r, ExpCoral[r], h, at.x, at.y, at.z);

                h = CivPickShapes.AlienBurstPoint(ray, Base, 0.8f, 2.4f, 2.4f, Rr, AlienGround, obstacles, true, out at);
                Chk("alienShallow", r, ExpAlienShallow[r], h, at.x, at.y, at.z);
                h = CivPickShapes.AlienBurstPoint(ray, Base, 0.8f, 2.4f, 2.4f, Rr, AlienGround, obstacles, false, out at);
                Chk("alienMid", r, ExpAlienMid[r], h, at.x, at.y, at.z);

                h = CivPick.SlabClipClamped(ray, new Vector3(-1.2f, Base, -1.2f), new Vector3(1.2f, 0.8f, 1.2f), out double t0, out double t1);
                Chk("slab", r, ExpSlab[r], h, (float)t0, (float)t1);
            }

            if (bad == 0) return "";
            sb.Insert(0, "CivPickParity: " + bad + " of " + total + " checks failed\n");
            return sb.ToString();
        }
    }
}
