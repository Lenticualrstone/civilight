using System;
using System.Collections.Generic;
using UnityEngine;

namespace Civilight.Unity.Civilight.Shared.Boids
{
    /// <summary>
    /// The fish meshes of the web scenes, rebuilt from the same builders (aquarium.js buildFishMesh :285, coral-reef.js
    /// :972, ruins.js :1747, alien-ocean.js buildKiteFish / BulbFish / DartFish / Drifter :601-680). Local space: length
    /// about 1, nose at +x, y up, z across, ENGINE handedness (right-handed). Channels: uv0.x = 0 nose .. 1+ tail tip
    /// (drives the tail wiggle), uv1 (a Vector3 on TEXCOORD1, no 8-bit colour clamp) = the web colour attribute:
    /// x = 1 on fins / ribbons, y = glow mask (alien; can exceed 1).
    ///
    /// The mesh data is NOT mirrored: Civilight/Fish mirrors in the vertex shader. The index order is reversed (what
    /// glTFast does when it flips X), so SV_IsFrontFace is true on the outside of the body like the web front_facing.
    /// </summary>
    public static class FishMeshes
    {
        /// <summary>aquarium.js buildFishMesh.</summary>
        public static Mesh Aquarium() => BuildSwimmer(new SwimmerSpec
        {
            Name = "CivFish_Aquarium", NS = 16, NR = 12, RyAmp = 0.12f, RyDecay = 0.75f, OrientFins = true,
            CaudalNt = -0.42f, Fins = AquariumFins,
        });

        /// <summary>coral-reef.js buildFishMesh.</summary>
        public static Mesh Coral() => BuildSwimmer(new SwimmerSpec
        {
            Name = "CivFish_Coral", NS = 16, NR = 12, RyAmp = 0.13f, RyDecay = 0.72f, OrientFins = true,
            CaudalNt = -0.43f, Fins = CoralFins,
        });

        /// <summary>ruins.js buildFishMesh (flooded).</summary>
        public static Mesh Ruins() => BuildSwimmer(new SwimmerSpec
        {
            Name = "CivFish_Ruins", NS = 14, NR = 10, RyAmp = 0.12f, RyDecay = 0.72f, OrientFins = false,
            CaudalNt = -0.43f, Fins = RuinsFins,
        });

        /// <summary>alien-ocean.js fishMeshes[0..4]: kite, bulb, dart, drifter, drifter (species index = mesh index).</summary>
        public static Mesh[] AlienSet()
        {
            var drifter = AlienDrifter();
            return new[] { AlienKite(), AlienBulb(), AlienDart(), drifter, drifter };
        }

        // ───────────────────────────── helpers ─────────────────────────────

        private static float Sm(float a, float b, float x)
        {
            float t = Mathf.Clamp01((x - a) / (b - a));
            return t * t * (3f - 2f * t);
        }
        private static double SmD(double a, double b, double x)
        {
            double t = Math.Max(0, Math.Min(1, (x - a) / (b - a)));
            return t * t * (3 - 2 * t);
        }
        private static float Cl(double x) => (float)Math.Max(0, Math.Min(1, x));
        private static Vector3 Norm(Vector3 a) => FishSim.Norm(a);

        // ───────────────────────────── swimmer (aquarium / coral / ruins) ─────────────────────────────

        private delegate void FinBuilder(Action<Vector2, Vector2, Vector2> tri, Func<float, float> ryx, float x1, Vector2 rt, Vector2 rb, Vector2 tt, Vector2 nt, Vector2 tb);

        private struct SwimmerSpec
        {
            public string Name;
            public int NS, NR;
            public float RyAmp, RyDecay;
            public bool OrientFins;
            public float CaudalNt;
            public FinBuilder Fins;
        }

        private static void AquariumFins(Action<Vector2, Vector2, Vector2> tri, Func<float, float> ryx, float x1, Vector2 rt, Vector2 rb, Vector2 tt, Vector2 nt, Vector2 tb)
        {
            tri(rt, tt, nt); tri(rt, nt, rb); tri(rb, nt, tb);
            tri(new Vector2(0.06f, ryx(0.06f) - 0.006f), new Vector2(-0.1f, ryx(-0.1f) - 0.006f), new Vector2(-0.13f, ryx(-0.1f) + 0.065f));
            tri(new Vector2(-0.02f, -ryx(-0.02f) + 0.006f), new Vector2(-0.16f, -ryx(-0.16f) + 0.006f), new Vector2(-0.18f, -ryx(-0.16f) - 0.05f));
        }

        private static void CoralFins(Action<Vector2, Vector2, Vector2> tri, Func<float, float> ryx, float x1, Vector2 rt, Vector2 rb, Vector2 tt, Vector2 nt, Vector2 tb)
        {
            tri(rt, tt, nt); tri(rt, nt, rb); tri(rb, nt, tb);
            tri(new Vector2(0.12f, ryx(0.12f) - 0.006f), new Vector2(-0.12f, ryx(-0.12f) - 0.006f), new Vector2(-0.15f, ryx(-0.12f) + 0.07f));
            tri(new Vector2(0.12f, ryx(0.12f) - 0.006f), new Vector2(-0.02f, ryx(-0.02f) + 0.05f), new Vector2(-0.12f, ryx(-0.12f) - 0.006f));
            tri(new Vector2(-0.02f, -ryx(-0.02f) + 0.006f), new Vector2(-0.16f, -ryx(-0.16f) + 0.006f), new Vector2(-0.19f, -ryx(-0.16f) - 0.055f));
        }

        private static void RuinsFins(Action<Vector2, Vector2, Vector2> tri, Func<float, float> ryx, float x1, Vector2 rt, Vector2 rb, Vector2 tt, Vector2 nt, Vector2 tb)
        {
            tri(rt, tt, nt); tri(rt, nt, rb); tri(rb, nt, tb);
            tri(new Vector2(0.12f, ryx(0.12f) - 0.006f), new Vector2(-0.12f, ryx(-0.12f) - 0.006f), new Vector2(-0.15f, ryx(-0.12f) + 0.07f));
            tri(new Vector2(0.05f, -ryx(0.05f) + 0.006f), new Vector2(-0.1f, -ryx(-0.1f) + 0.006f), new Vector2(-0.12f, -ryx(-0.1f) - 0.04f));
        }

        private static Mesh BuildSwimmer(SwimmerSpec s)
        {
            var P = new List<Vector3>(); var N = new List<Vector3>(); var U = new List<Vector2>(); var C = new List<Vector3>(); var I = new List<int>();
            int NS = s.NS, NR = s.NR;
            const float x0 = 0.5f, x1 = -0.24f;
            Func<float, float> ry = u => Mathf.Max(0.004f, s.RyAmp * Mathf.Sqrt(Sm(0f, 0.3f, u)) * (1f - s.RyDecay * Sm(0.3f, 1f, u)));
            P.Add(new Vector3(x0, 0, 0)); N.Add(new Vector3(1, 0, 0)); U.Add(new Vector2(0, 0)); C.Add(Vector3.zero);   // nose tip
            for (int i = 1; i <= NS; i++)
            {
                float u = (float)i / NS, x = x0 + (x1 - x0) * u, a = ry(u), b = a * 0.42f + 0.004f;
                for (int k = 0; k < NR; k++)
                {
                    float t = (float)k / NR * Mathf.PI * 2f;
                    P.Add(new Vector3(x, Mathf.Cos(t) * a, Mathf.Sin(t) * b)); N.Add(new Vector3(0, Mathf.Cos(t), Mathf.Sin(t)));
                    U.Add(new Vector2(0.5f - x, 0)); C.Add(Vector3.zero);
                }
            }
            int tail = P.Count; P.Add(new Vector3(x1 - 0.004f, 0, 0)); N.Add(new Vector3(-1, 0, 0)); U.Add(new Vector2(0.5f - x1, 0)); C.Add(Vector3.zero);
            Func<int, int, int> ringAt = (i, k) => 1 + (i - 1) * NR + (k % NR);
            for (int k = 0; k < NR; k++) { I.Add(0); I.Add(ringAt(1, k)); I.Add(ringAt(1, k + 1)); }
            for (int i = 1; i < NS; i++)
                for (int k = 0; k < NR; k++)
                {
                    int a = ringAt(i, k), b = ringAt(i, k + 1), c = ringAt(i + 1, k + 1), d = ringAt(i + 1, k);
                    I.Add(a); I.Add(d); I.Add(c); I.Add(a); I.Add(c); I.Add(b);
                }
            for (int k = 0; k < NR; k++) { I.Add(tail); I.Add(ringAt(NS, k + 1)); I.Add(ringAt(NS, k)); }
            // orient(P, I, want): winding agrees with the outward direction (y, z of the centroid; the tips along x)
            for (int t = 0; t < I.Count; t += 3)
            {
                Vector3 pa = P[I[t]], pb = P[I[t + 1]], pc = P[I[t + 2]];
                Vector3 g = Vector3.Cross(pb - pa, pc - pa);
                float my = pa.y + pb.y + pc.y, mz = pa.z + pb.z + pc.z, mx = pa.x + pb.x + pc.x;
                Vector3 want = Mathf.Abs(my) + Mathf.Abs(mz) < 1e-6f ? new Vector3(mx > 0f ? 1f : -1f, 0, 0) : new Vector3(0, my, mz);
                if (Vector3.Dot(g, want) < 0f) { int tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
            }
            // E.computeNormals(body): area weighted smooth normals
            ComputeNormals(P, I, N);
            // fins: flat in the x-y plane, double sided
            Action<Vector2, Vector2, Vector2> tri = (a, b, c) =>
            {
                int st = P.Count;
                foreach (var pnt in new[] { a, b, c })
                {
                    P.Add(new Vector3(pnt.x, pnt.y, 0)); N.Add(new Vector3(0, 0, 1)); U.Add(new Vector2(0.5f - pnt.x, 0)); C.Add(new Vector3(1, 0, 0));
                }
                int i0 = st, i1 = st + 1, i2 = st + 2;
                if (s.OrientFins)
                {
                    Vector3 g = Vector3.Cross(P[i1] - P[i0], P[i2] - P[i0]);
                    if (g.z < 0f) { int tmp = i1; i1 = i2; i2 = tmp; }   // winding agrees with the +z normal
                }
                I.Add(i0); I.Add(i1); I.Add(i2);
            };
            Func<float, float> ryx = x => ry((x0 - x) / (x0 - x1));
            s.Fins(tri, ryx, x1, new Vector2(x1 + 0.02f, 0.026f), new Vector2(x1 + 0.02f, -0.026f), new Vector2(-0.5f, 0.13f), new Vector2(s.CaudalNt, 0f), new Vector2(-0.5f, -0.13f));
            return ToMesh(s.Name, P, N, U, C, I);
        }

        private static void ComputeNormals(List<Vector3> P, List<int> I, List<Vector3> N)
        {
            var acc = new Vector3[P.Count];
            for (int t = 0; t < I.Count; t += 3)
            {
                int a = I[t], b = I[t + 1], c = I[t + 2];
                Vector3 g = Vector3.Cross(P[b] - P[a], P[c] - P[a]);
                acc[a] += g; acc[b] += g; acc[c] += g;
            }
            for (int i = 0; i < acc.Length; i++)
            {
                float l = acc[i].magnitude; if (l == 0f) l = 1f;
                N[i] = acc[i] / l;
            }
        }

        /// <summary>Unity mesh: positions / normals as authored (engine space), uv0, uv1 = colour (xyz), reversed winding.</summary>
        private static Mesh ToMesh(string name, List<Vector3> P, List<Vector3> N, List<Vector2> U, List<Vector3> C, List<int> I)
        {
            var tris = new int[I.Count];
            for (int t = 0; t < I.Count; t += 3) { tris[t] = I[t]; tris[t + 1] = I[t + 2]; tris[t + 2] = I[t + 1]; }
            var m = new Mesh { name = name };
            if (P.Count > 65000) m.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            m.SetVertices(P);
            m.SetNormals(N);
            m.SetUVs(0, U);
            m.SetUVs(1, C);
            m.SetTriangles(tris, 0, true);
            // The vertex shader moves vertices by the instance data: keep Unity from culling on the raw bounds.
            m.bounds = new Bounds(Vector3.zero, new Vector3(4f, 4f, 4f));
            return m;
        }

        // ───────────────────────────── alien (Geo, tube, surface, flatTri) ─────────────────────────────

        private sealed class Geo
        {
            public readonly List<Vector3> P = new List<Vector3>(), N = new List<Vector3>(), C = new List<Vector3>();
            public readonly List<Vector2> U = new List<Vector2>();
            public readonly List<int> I = new List<int>();
            public int Count => P.Count;

            public int V(Vector3 p, Vector3 n, float u0, float u1, Vector3 c)
            { P.Add(p); N.Add(n); U.Add(new Vector2(u0, u1)); C.Add(c); return P.Count - 1; }
            public void Tri(int a, int b, int c) { I.Add(a); I.Add(b); I.Add(c); }

            /// <summary>G.mesh(icosphere, M = T(c) * S(scale), col(p), uv).</summary>
            public void AddMesh(List<Vector3> verts, List<int> faces, Vector3 c, Vector3 scale, Func<Vector3, Vector3> col, Vector2 uv)
            {
                int b = Count;
                foreach (var v in verts)
                {
                    Vector3 p = new Vector3(c.x + v.x * scale.x, c.y + v.y * scale.y, c.z + v.z * scale.z);
                    Vector3 n = Norm(new Vector3(v.x / scale.x, v.y / scale.y, v.z / scale.z));
                    V(p, n, uv.x, uv.y, col(p));
                }
                foreach (var f in faces) I.Add(f + b);
            }

            /// <summary>build(): orientByNormals, then the Unity mesh.</summary>
            public Mesh Build(string name)
            {
                var P2 = new List<Vector3>(P); var I2 = new List<int>(I);
                for (int t = 0; t < I2.Count; t += 3)
                {
                    int a = I2[t], b = I2[t + 1], c = I2[t + 2];
                    Vector3 g = Vector3.Cross(P2[b] - P2[a], P2[c] - P2[a]);
                    Vector3 nn = N[a] + N[b] + N[c];
                    if (Vector3.Dot(g, nn) < 0f) { I2[t + 1] = c; I2[t + 2] = b; }
                }
                return ToMesh(name, P2, N, U, C, I2);
            }
        }

        private static List<Vector3[]> Frames(IList<Vector3> pts)
        {
            int n = pts.Count;
            var T = new Vector3[n]; var U = new Vector3[n]; var W = new Vector3[n];
            for (int i = 0; i < n; i++) T[i] = Norm(pts[Mathf.Min(n - 1, i + 1)] - pts[Mathf.Max(0, i - 1)]);
            Vector3 u = Mathf.Abs(T[0].y) < 0.9f ? Norm(Vector3.Cross(T[0], new Vector3(0, 1, 0))) : Norm(Vector3.Cross(T[0], new Vector3(1, 0, 0)));
            for (int i = 0; i < n; i++)
            {
                Vector3 t = T[i];
                u = Norm(u - t * Vector3.Dot(u, t));
                U[i] = u; W[i] = Vector3.Cross(t, u);
            }
            return new List<Vector3[]> { T, U, W };
        }

        /// <summary>alien-ocean.js tube: rad(s), col(s), uv(s) -> (u0, u1); optional rounded tip cap.</summary>
        private static void Tube(Geo G, IList<Vector3> pts, Func<float, float> rad, int radial, Func<float, Vector3> col, Func<float, Vector2> uv, bool tip)
        {
            var fr = Frames(pts); var T = fr[0]; var U = fr[1]; var W = fr[2];
            int n = pts.Count, start = G.Count;
            for (int i = 0; i < n; i++)
            {
                float s = (float)i / (n - 1), r = rad(s);
                Vector3 c = col(s), p = pts[i]; Vector2 uu = uv(s);
                for (int k = 0; k < radial; k++)
                {
                    float a = (float)k / radial * Mathf.PI * 2f, ca = Mathf.Cos(a), sa = Mathf.Sin(a);
                    Vector3 d = new Vector3(U[i].x * ca + W[i].x * sa, U[i].y * ca + W[i].y * sa, U[i].z * ca + W[i].z * sa);
                    G.V(p + d * r, d, uu.x, uu.y, c);
                }
            }
            for (int i = 0; i < n - 1; i++)
                for (int k = 0; k < radial; k++)
                {
                    int a = start + i * radial + k, b = start + i * radial + ((k + 1) % radial), c = a + radial, d = b + radial;
                    G.Tri(a, c, b); G.Tri(b, c, d);
                }
            if (tip)
            {
                Vector3 p = pts[n - 1], t = T[n - 1]; float r = rad(1f); Vector2 uu = uv(1f);
                int e = G.V(p + t * r, t, uu.x, uu.y, col(1f));
                int last = start + (n - 1) * radial;
                for (int k = 0; k < radial; k++) G.Tri(last + k, e, last + ((k + 1) % radial));
            }
        }

        /// <summary>alien-ocean.js surface: fn(u, v) on an (nu x nv) grid, central-difference normals (double maths).</summary>
        private static void Surface(Geo G, Func<double, double, Vector3> fn, int nu, int nv, Func<double, double, Vector3, Vector3> col, Func<double, double, Vector3, Vector2> uv)
        {
            int start = G.Count; const double e = 1e-3;
            for (int j = 0; j <= nv; j++)
                for (int i = 0; i <= nu; i++)
                {
                    double u = (double)i / nu, v = (double)j / nv;
                    Vector3 p = fn(u, v);
                    Vector3 du = fn(Math.Min(1, u + e), v) - fn(Math.Max(0, u - e), v);
                    Vector3 dv = fn(u, Math.Min(1, v + e)) - fn(u, Math.Max(0, v - e));
                    Vector3 n = Vector3.Cross(du, dv);
                    float L = n.magnitude;
                    n = L > 1e-12f ? n / L : new Vector3(0, 1, 0);
                    Vector2 uuv = uv(u, v, p);
                    G.V(p, n, uuv.x, uuv.y, col(u, v, p));
                }
            for (int j = 0; j < nv; j++)
                for (int i = 0; i < nu; i++)
                {
                    int a = start + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
                    G.Tri(a, b, d); G.Tri(a, d, c);
                }
        }

        private static void FlatTri(Geo G, Vector3 a, Vector3 b, Vector3 c, Vector2 uvA, Vector2 uvB, Vector2 uvC, Vector3 col)
        {
            Vector3 n = Norm(Vector3.Cross(b - a, c - a));
            int i0 = G.V(a, n, uvA.x, uvA.y, col), i1 = G.V(b, n, uvB.x, uvB.y, col), i2 = G.V(c, n, uvC.x, uvC.y, col);
            G.Tri(i0, i1, i2);
        }

        private static void BodyOfRevolution(Geo G, float x0, float x1, Func<double, double> ry, Func<double, double> rz, int nu, int nv, Func<double, double, Vector3, double> glow)
        {
            Surface(G, (u, v) =>
            {
                double a = u * Math.PI * 2, x = x0 + (x1 - x0) * v;
                return new Vector3((float)x, (float)(Math.Cos(a) * ry(v)), (float)(Math.Sin(a) * rz(v)));
            }, nu, nv, (u, v, p) => new Vector3(0f, (float)glow(u, v, p), 0f), (u, v, p) => new Vector2(Cl((0.5 - p.x) / 0.8), 0f));
        }

        /// <summary>E.icosphere({ radius: 1, detail }) vertices (unit) and faces.</summary>
        private static void Icosphere(int detail, out List<Vector3> verts, out List<int> faces)
        {
            float t = (1f + Mathf.Sqrt(5f)) / 2f;
            var vs = new List<Vector3>
            {
                Norm(new Vector3(-1, t, 0)), Norm(new Vector3(1, t, 0)), Norm(new Vector3(-1, -t, 0)), Norm(new Vector3(1, -t, 0)),
                Norm(new Vector3(0, -1, t)), Norm(new Vector3(0, 1, t)), Norm(new Vector3(0, -1, -t)), Norm(new Vector3(0, 1, -t)),
                Norm(new Vector3(t, 0, -1)), Norm(new Vector3(t, 0, 1)), Norm(new Vector3(-t, 0, -1)), Norm(new Vector3(-t, 0, 1)),
            };
            int[][] f0 =
            {
                new[] {0,11,5}, new[] {0,5,1}, new[] {0,1,7}, new[] {0,7,10}, new[] {0,10,11}, new[] {1,5,9}, new[] {5,11,4}, new[] {11,10,2}, new[] {10,7,6}, new[] {7,1,8},
                new[] {3,9,4}, new[] {3,4,2}, new[] {3,2,6}, new[] {3,6,8}, new[] {3,8,9}, new[] {4,9,5}, new[] {2,4,11}, new[] {6,2,10}, new[] {8,6,7}, new[] {9,8,1},
            };
            var fs = new List<int[]>(f0);
            for (int d = 0; d < detail; d++)
            {
                var cache = new Dictionary<long, int>(); var nf = new List<int[]>();
                Func<int, int, int> mid = (a, b) =>
                {
                    long key = a < b ? ((long)a << 32) | (uint)b : ((long)b << 32) | (uint)a;
                    if (!cache.TryGetValue(key, out int v)) { v = vs.Count; vs.Add(Norm((vs[a] + vs[b]) * 0.5f)); cache[key] = v; }
                    return v;
                };
                foreach (var f in fs)
                {
                    int a = f[0], b = f[1], c = f[2];
                    int ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
                    nf.Add(new[] { a, ab, ca }); nf.Add(new[] { b, bc, ab }); nf.Add(new[] { c, ca, bc }); nf.Add(new[] { ab, bc, ca });
                }
                fs = nf;
            }
            verts = vs; faces = new List<int>();
            foreach (var f in fs) { faces.Add(f[0]); faces.Add(f[1]); faces.Add(f[2]); }
        }

        /// <summary>alien-ocean.js buildKiteFish.</summary>
        public static Mesh AlienKite()
        {
            var G = new Geo();
            Func<double, double> ry = v => 0.2 * (v < 0.42 ? Math.Pow(SmD(0, 0.42, v), 0.55) : 1 - 0.9 * (v - 0.42) / 0.58) + 0.004;
            BodyOfRevolution(G, 0.5f, -0.3f, ry, v => ry(v) * 0.3 + 0.004, 14, 20, (u, v, p) => 0.0);
            Vector3 F = new Vector3(1, 0, 0);
            foreach (float s in new[] { 1f, -1f })
                FlatTri(G, new Vector3(0.16f, -0.02f, 0.05f * s), new Vector3(-0.16f, -0.08f, 0.34f * s), new Vector3(-0.04f, -0.03f, 0.05f * s), new Vector2(0.4f, 0), new Vector2(0.75f, 0), new Vector2(0.6f, 0), F);
            FlatTri(G, new Vector3(0.12f, 0.17f, 0), new Vector3(-0.2f, 0.3f, 0), new Vector3(-0.06f, 0.12f, 0), new Vector2(0.4f, 0), new Vector2(0.8f, 0), new Vector2(0.6f, 0), F);
            FlatTri(G, new Vector3(-0.28f, 0.02f, 0), new Vector3(-0.42f, 0.12f, 0), new Vector3(-0.4f, -0.1f, 0), new Vector2(0.98f, 0), new Vector2(1.1f, 0), new Vector2(1.1f, 0), F);
            var st = new List<Vector3>();
            for (int i = 0; i <= 10; i++) st.Add(new Vector3(-0.4f - i * 0.07f, 0.01f * Mathf.Sin(i), 0f));
            Tube(G, st, s => 0.012f * (1f - 0.7f * s), 4, s => new Vector3(1f, s > 0.8f ? 1f : 0f, 0f), s => new Vector2(1.05f + s * 0.6f, 0f), true);
            return G.Build("CivFish_Kite");
        }

        /// <summary>alien-ocean.js buildBulbFish.</summary>
        public static Mesh AlienBulb()
        {
            var G = new Geo();
            const double R = 0.27;
            Surface(G, (u, v) =>
            {
                double a = u * Math.PI * 2, t = v * Math.PI, x = 0.08 + Math.Cos(t) * R;
                return new Vector3((float)x, (float)(Math.Sin(t) * Math.Cos(a) * R * 0.95), (float)(Math.Sin(t) * Math.Sin(a) * R * 0.8));
            }, 16, 14, (u, v, p) => Vector3.zero, (u, v, p) => new Vector2(Cl((0.5 - p.x) / 0.8), 0f));
            Vector3 F = new Vector3(1, 0, 0);
            for (int k = -2; k <= 2; k++)
                FlatTri(G, new Vector3(-0.17f, 0, 0), new Vector3(-0.46f, 0.06f * k + 0.05f, 0.05f * k), new Vector3(-0.46f, 0.06f * k - 0.05f, 0.05f * k), new Vector2(0.82f, 0), new Vector2(1.2f, 0), new Vector2(1.2f, 0), F);
            foreach (float s in new[] { 1f, -1f })
                FlatTri(G, new Vector3(0.12f, -0.08f, 0.2f * s), new Vector3(-0.02f, -0.16f, 0.36f * s), new Vector3(0f, -0.05f, 0.22f * s), new Vector2(0.5f, 0), new Vector2(0.7f, 0), new Vector2(0.6f, 0), F);
            Icosphere(1, out var iv, out var ifc);
            foreach (float s in new[] { 1f, -1f })
            {
                Vector3 a = new Vector3(0.18f, 0.2f, 0.08f * s), b = new Vector3(0.26f, 0.36f, 0.13f * s), c = new Vector3(0.34f, 0.45f, 0.17f * s);
                Tube(G, new[] { a, b, c }, x => 0.016f, 5, x => Vector3.zero, x => new Vector2(0.3f, 0f), false);
                G.AddMesh(iv, ifc, c, new Vector3(0.04f, 0.04f, 0.04f), p => new Vector3(0, 1, 0), new Vector2(0.2f, 0f));
            }
            return G.Build("CivFish_Bulb");
        }

        /// <summary>alien-ocean.js buildDartFish (tri-fin dart).</summary>
        public static Mesh AlienDart()
        {
            var G = new Geo();
            Func<double, double> ry = v => 0.075 * Math.Sqrt(SmD(0, 0.25, v)) * (1 - 0.75 * SmD(0.3, 1, v)) + 0.004;
            BodyOfRevolution(G, 0.5f, -0.3f, ry, v => ry(v) * 0.8, 12, 18,
                (u, v, p) => (Math.Abs(Math.Sin(u * Math.PI * 2)) > 0.9 ? 1.0 : 0.0) * SmD(0.1, 0.3, v) * (1 - SmD(0.7, 0.9, v)));
            Vector3 F = new Vector3(1, 0, 0);
            for (int k = 0; k < 3; k++)
            {
                float a = Mathf.PI / 2f + k * Mathf.PI * 2f / 3f;
                float d1 = Mathf.Sin(a), d2 = Mathf.Cos(a);
                FlatTri(G, new Vector3(0.12f, d1 * 0.05f, d2 * 0.05f), new Vector3(-0.18f, d1 * 0.2f, d2 * 0.2f), new Vector3(-0.12f, d1 * 0.04f, d2 * 0.04f), new Vector2(0.4f, 0), new Vector2(0.8f, 0), new Vector2(0.75f, 0), F);
            }
            foreach (float s in new[] { 1f, -1f })
                FlatTri(G, new Vector3(-0.27f, 0, 0), new Vector3(-0.52f, 0.15f * s, 0.05f * s), new Vector3(-0.44f, 0.04f * s, 0.01f * s), new Vector2(0.95f, 0), new Vector2(1.25f, 0), new Vector2(1.15f, 0), new Vector3(1, 1, 0));
            return G.Build("CivFish_Dart");
        }

        /// <summary>alien-ocean.js buildDrifter (veil drifter / abyss drifter).</summary>
        public static Mesh AlienDrifter()
        {
            var G = new Geo();
            Func<double, double> hw = v => 0.3 * Math.Pow(Math.Sin(Math.PI * Math.Min(1, 0.08 + v * 0.95)), 0.7);
            Surface(G, (u, v) =>
            {
                double x = 0.5 - 0.6 * v, hwid = hw(v);
                double z = (u * 2 - 1) * hwid, th = 0.05 * (1 - (u * 2 - 1) * (u * 2 - 1)) * Math.Pow(Math.Sin(Math.PI * v), 0.5) + 0.003;
                return new Vector3((float)x, (float)th, (float)z);
            }, 16, 14, (u, v, p) => new Vector3(Mathf.Abs(p.z) > 0.12f ? 1f : 0f,
                (Math.Abs(Math.Abs(u * 2 - 1) - 0.8) < 0.06 ? 1f : 0f) + (Math.Abs(u - 0.5) < 0.04 && v > 0.2 && v < 0.8 ? 0.6f : 0f), 0f),
                (u, v, p) => new Vector2((float)(v * 0.6), 0f));
            Surface(G, (u, v) =>
            {
                double x = 0.5 - 0.6 * v, hwid = hw(v);
                double z = (u * 2 - 1) * hwid, th = -0.035 * (1 - (u * 2 - 1) * (u * 2 - 1)) * Math.Pow(Math.Sin(Math.PI * v), 0.5) - 0.003;
                return new Vector3((float)x, (float)th, (float)z);
            }, 16, 14, (u, v, p) => new Vector3(Mathf.Abs(p.z) > 0.12f ? 1f : 0f, 0f, 0f), (u, v, p) => new Vector2((float)(v * 0.6), 0f));
            // head lobe
            Icosphere(2, out var iv, out var ifc);
            G.AddMesh(iv, ifc, new Vector3(0.42f, 0.02f, 0f), new Vector3(0.1f, 0.06f, 0.08f), p => new Vector3(0f, p.x > 0.48f ? 1f : 0f, 0f), new Vector2(0.05f, 0f));
            // two trailing ribbons
            foreach (double s in new[] { 1.0, -1.0 })
            {
                double ss = s;
                Surface(G, (u, v) => new Vector3((float)(-0.05 - 1.1 * v), (float)(0.004 * Math.Sin(v * 9)), (float)(ss * (0.07 + 0.05 * v) + (u - 0.5) * 0.05 * (1 - 0.6 * v))),
                    2, 30, (u, v, p) => new Vector3(1f, Math.Abs(Math.Sin(v * 22)) > 0.92 ? 1f : 0f, 0f), (u, v, p) => new Vector2((float)(0.6 + v * 1.4), 0f));
            }
            return G.Build("CivFish_Drifter");
        }
    }
}
