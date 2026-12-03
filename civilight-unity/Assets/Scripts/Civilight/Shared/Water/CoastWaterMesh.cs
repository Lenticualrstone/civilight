using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace Civilight.Unity.Civilight.Shared.Water
{
    /// <summary>
    /// The sea mesh of coast.js buildGeometry (:282-303), for when the glb has no custom water node: the corner grid
    /// (nx+1)×(nz+1) pulled into the rounded footprint (rrProject), a top surface at the still-water level
    /// (COLOR_0 = (1,0,0)) and a glass wall around the ring down to the bed (COLOR_0 = (1 top /0 bottom, 1, 0)).
    /// Built in engine space and written in Unity local space of the biome root like glTFast does: x negated and every
    /// triangle's winding reversed (the change of handedness keeps the on-screen winding, so the engine's
    /// counter-clockwise fronts must be flipped into Unity's clockwise fronts).
    /// </summary>
    public static class CoastWaterMesh
    {
        /// <param name="bedAt">Depth of the bed below still water, max(0, b), at engine (x, z); sets each wall's bottom
        /// (base + min(H, level) = base + level - bed).</param>
        public static Mesh Build(CoastDims d, Func<double, double, double> bedAt)
        {
            int nx = d.nx, nz = d.nz;
            double hw = d.HalfWidth, hd = d.HalfDepth, r = d.slab.radius, dx = d.CellX, dz = d.CellZ;
            double wl = d.WaterY;

            var gx = new double[(nx + 1) * (nz + 1)];
            var gz = new double[gx.Length];
            for (int j = 0; j <= nz; j++)
                for (int i = 0; i <= nx; i++)
                {
                    RrProject(-hw + i * dx, -hd + j * dz, hw, hd, r, out var x, out var z);
                    gx[j * (nx + 1) + i] = x;
                    gz[j * (nx + 1) + i] = z;
                }
            var ring = new List<int>();
            for (int i = 0; i <= nx; i++) ring.Add(i);
            for (int j = 1; j <= nz; j++) ring.Add(j * (nx + 1) + nx);
            for (int i = nx - 1; i >= 0; i--) ring.Add(nz * (nx + 1) + i);
            for (int j = nz - 1; j >= 1; j--) ring.Add(j * (nx + 1));

            var P = new List<Vector3>();     // engine space
            var Nn = new List<Vector3>();
            var C = new List<Color>();
            var I = new List<int>();
            for (int k = 0; k < gx.Length; k++)
            {
                P.Add(new Vector3((float)gx[k], (float)wl, (float)gz[k]));
                Nn.Add(Vector3.up);
                C.Add(new Color(1f, 0f, 0f, 1f));
            }
            for (int j = 0; j < nz; j++)
                for (int i = 0; i < nx; i++)
                {
                    int q = j * (nx + 1) + i;
                    I.Add(q); I.Add(q + 1); I.Add(q + nx + 2);
                    I.Add(q); I.Add(q + nx + 2); I.Add(q + nx + 1);
                }
            Orient(P, I, 0, I.Count, (a, b, c) => Vector3.up);

            int wallStart = P.Count, wallI0 = I.Count, R = ring.Count;
            for (int k = 0; k < R; k++)
            {
                int q = ring[k];
                double x = gx[q], z = gz[q];
                var n = RrNormal(x, z, hw, hd, r);
                double bottom = d.@base + d.level - Math.Max(0.0, bedAt(x, z));
                P.Add(new Vector3((float)x, (float)wl, (float)z));
                P.Add(new Vector3((float)x, (float)bottom, (float)z));
                Nn.Add(n); Nn.Add(n);
                C.Add(new Color(1f, 1f, 0f, 1f));
                C.Add(new Color(0f, 1f, 0f, 1f));
            }
            for (int k = 0; k < R; k++)
            {
                int a = wallStart + k * 2, b = wallStart + ((k + 1) % R) * 2;
                I.Add(a); I.Add(a + 1); I.Add(b + 1);
                I.Add(a); I.Add(b + 1); I.Add(b);
            }
            Orient(P, I, wallI0, I.Count, (a, b, c) => new Vector3(Nn[a].x + Nn[b].x + Nn[c].x, 0f, Nn[a].z + Nn[b].z + Nn[c].z));

            // engine -> Unity local (x mirror)
            var vu = new Vector3[P.Count];
            var nu = new Vector3[P.Count];
            for (int k = 0; k < P.Count; k++)
            {
                vu[k] = new Vector3(-P[k].x, P[k].y, P[k].z);
                nu[k] = new Vector3(-Nn[k].x, Nn[k].y, Nn[k].z);
            }
            for (int t = 0; t < I.Count; t += 3) { int tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
            var mesh = new Mesh { indexFormat = IndexFormat.UInt32 };
            mesh.vertices = vu;
            mesh.normals = nu;
            mesh.SetColors(C);
            mesh.SetUVs(0, new Vector2[P.Count]);
            mesh.SetTriangles(I, 0, true);
            return mesh;
        }

        /// <summary>coast.js orient: flip triangles whose geometric normal disagrees with want(a, b, c).</summary>
        private static void Orient(List<Vector3> P, List<int> I, int start, int end, Func<int, int, int, Vector3> want)
        {
            for (int t = start; t < end; t += 3)
            {
                Vector3 a = P[I[t]], b = P[I[t + 1]], c = P[I[t + 2]];
                // engine space is right-handed: the cross product is the usual one on raw components
                Vector3 g = Vector3.Cross(b - a, c - a);
                if (Vector3.Dot(g, want(I[t], I[t + 1], I[t + 2])) < 0f)
                {
                    int tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp;
                }
            }
        }

        /// <summary>coast.js rrSdf.</summary>
        public static double RrSdf(double x, double z, double hw, double hd, double r)
        {
            double qx = Math.Abs(x) - (hw - r), qz = Math.Abs(z) - (hd - r);
            double mx = Math.Max(qx, 0.0), mz = Math.Max(qz, 0.0);
            return Math.Sqrt(mx * mx + mz * mz) + Math.Min(Math.Max(qx, qz), 0.0) - r;
        }

        /// <summary>coast.js rrProject: pull a rect-grid point into the rounded rect (corners only).</summary>
        public static void RrProject(double x, double z, double hw, double hd, double r, out double ox, out double oz)
        {
            double cx = hw - r, cz = hd - r;
            if (Math.Abs(x) > cx && Math.Abs(z) > cz)
            {
                double px = Math.Sign(x) * cx, pz = Math.Sign(z) * cz, ddx = x - px, ddz = z - pz, L = Math.Sqrt(ddx * ddx + ddz * ddz);
                if (L > r) { ox = px + ddx / L * r; oz = pz + ddz / L * r; return; }
            }
            ox = x; oz = z;
        }

        /// <summary>coast.js rrNormal (engine space, horizontal).</summary>
        public static Vector3 RrNormal(double x, double z, double hw, double hd, double r)
        {
            double cx = hw - r, cz = hd - r;
            if (Math.Abs(x) > cx - 1e-6 && Math.Abs(z) > cz - 1e-6)
                return new Vector3((float)(x - Math.Sign(x) * cx), 0f, (float)(z - Math.Sign(z) * cz)).normalized;
            double ex = hw - Math.Abs(x), ez = hd - Math.Abs(z);
            return ex < ez ? new Vector3(Math.Sign(x), 0f, 0f) : new Vector3(0f, 0f, Math.Sign(z));
        }
    }
}
