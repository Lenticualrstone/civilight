using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Civilight.Unity.Civilight.Core;
using Civilight.Unity.Civilight.Render;
using UnityEngine;
using UnityEngine.Rendering;

namespace Civilight.Unity.Civilight.Shared.Foliage
{
    /// <summary>Which web scene's foliage constants to use (windData of forest.js:1309, rainforest.js:1726, ruins.js:2106).</summary>
    public enum FoliagePreset
    {
        Forest,
        Rainforest,
        RuinsOvergrown,
        RuinsFlooded,
        RuinsSupernatural,
    }

    /// <summary>
    /// The CPU side of the foliage "Wind" uniform (WGSL struct Wind { a, b, c, d }) plus the press behaviour of the web
    /// scenes (decaying gust boost, gust front). All positions are ENGINE space.
    /// </summary>
    [Serializable]
    public struct FoliageWind
    {
        // a
        public Vector2 Dir;            // engine x, z (the shader normalises it)
        public float Strength;         // opts.wind
        public float TimeScale;
        // b
        public float GustBoost;        // "gust": press boost, decays in Tick
        public float Flutter;
        public float Translucency;
        public float Roughness;
        // c
        public Vector2 FrontOrigin;    // engine x, z
        public float FrontStart;       // engine.time of the press (-100 = never)
        public float FrontAmplitude;   // 0 = no gust front
        // d
        public float Specular;
        public Vector3 UndersideTint;
        // material extras (ruins differences)
        public float FlutterBoost;     // 1 forest / rainforest, 0 ruins
        public float BackScale;        // 0.35 forest / rainforest, 0.32 ruins
        // press behaviour (not uploaded)
        public float BoostDecay;       // gust *= exp(-BoostDecay * dt)
        public float BoostCap;         // gust = min(BoostCap, gust + BoostAdd)
        public float BoostAdd;
        public bool FrontOnPress;      // forest and rainforest only; the ruins press is a boost without a front

        /// <param name="windScale">opts.wind (default 1)</param>
        public static FoliageWind For(FoliagePreset preset, float windScale = 1f)
        {
            var w = new FoliageWind
            {
                GustBoost = 0f,
                FrontOrigin = Vector2.zero,
                FrontStart = -100f,
                FrontAmplitude = 0f,
                FlutterBoost = 1f,
                BackScale = 0.35f,
                FrontOnPress = true,
            };
            switch (preset)
            {
                case FoliagePreset.Forest:
                {
                    // WIND = norm([0.85, 0, 0.3]); [WIND[0], WIND[2], wind, 0.75, 0, 0.22, 1.7, 0.62, 0, 0, -100, 0, 0.5, 1.2, 1.25, 1.0]
                    var d = new Vector2(0.85f, 0.3f).normalized;
                    w.Dir = d; w.Strength = windScale; w.TimeScale = 0.75f;
                    w.Flutter = 0.22f; w.Translucency = 1.7f; w.Roughness = 0.62f;
                    w.Specular = 0.5f; w.UndersideTint = new Vector3(1.2f, 1.25f, 1.0f);
                    w.BoostDecay = 0.6f; w.BoostCap = 2.4f; w.BoostAdd = 1.4f;
                    break;
                }
                case FoliagePreset.Rainforest:
                {
                    // WIND = norm([0.8, 0, 0.35]); [.., 0.85, 0, 0.3, 1.0, 0.42, 0, 0, -100, 0, 0.75, 1.25, 1.3, 1.05]
                    var d = new Vector2(0.8f, 0.35f).normalized;
                    w.Dir = d; w.Strength = windScale; w.TimeScale = 0.85f;
                    w.Flutter = 0.3f; w.Translucency = 1.0f; w.Roughness = 0.42f;
                    w.Specular = 0.75f; w.UndersideTint = new Vector3(1.25f, 1.3f, 1.05f);
                    w.BoostDecay = 0.7f; w.BoostCap = 2.2f; w.BoostAdd = 1.3f;
                    break;
                }
                default:
                {
                    // ruins.js:2106 [0.75, 0.35, (flooded ? 0.6 : 1) * k, flooded ? 0.55 : 1, 0, flooded ? 0.1 : 0.35, 0.9, 0];
                    // fragment: rough 0.62, spec 0.45, no underside tint, back-light 0.32, flutter not scaled by the boost.
                    bool flooded = preset == FoliagePreset.RuinsFlooded;
                    w.Dir = new Vector2(0.75f, 0.35f);
                    w.Strength = (flooded ? 0.6f : 1f) * windScale;
                    w.TimeScale = flooded ? 0.55f : 1f;
                    w.Flutter = flooded ? 0.1f : 0.35f;
                    w.Translucency = 0.9f;
                    w.Roughness = 0.62f;
                    w.Specular = 0.45f;
                    w.UndersideTint = Vector3.one;
                    w.FlutterBoost = 0f;
                    w.BackScale = 0.32f;
                    w.BoostDecay = 0.9f; w.BoostCap = 2.5f; w.BoostAdd = 1.6f;
                    w.FrontOnPress = false;   // ruins has no gust front (FOLIAGE_COMMON there has no W.c / W.d)
                    break;
                }
            }
            return w;
        }
    }

    /// <summary>
    /// Wind-swept foliage meshes of forest, rainforest and ruins (the web scene's `fol` list + onOpaque/onShadow hooks).
    /// One instance per biome: owns one clone of Civilight/Foliage (wind uniform = material values), draws every entry in
    /// the colour pass with Graphics.RenderMesh / Graphics.RenderMeshInstanced (RenderParams layer + camera of the slot)
    /// and, for entries that cast, in the Civilight shadow map A through <see cref="CivilightShadowFeature.ShadowCasters"/>
    /// (the engine's scene.onShadow).
    ///
    /// Mesh space: entries are Unity-space meshes under the biome root (the glTFast convention, X mirrored, winding
    /// reversed): either a glb custom node's mesh, or <see cref="BuildEngineMesh"/> of engine-space data. Instance matrices
    /// are Unity-local to the biome root. Vertex data: uv.x = sway amount, uv.y = phase, colour = leaf colour (float).
    ///
    /// Usage (biome Setup / Tick / Dispose):
    ///   fol = new FoliageRenderer(ctx.Frame, ctx.Layer, FoliagePreset.Forest, ctx.Param("wind", 1f));
    ///   fol.AddMesh(FoliageRenderer.BuildEngineMesh("fol", pos, nrm, uv, col, idx), castShadow: true, ownsMesh: true);
    ///   Tick: fol.Tick(t, dt);   press: fol.Press(engineHitPoint, t);   Dispose: fol.Dispose();
    /// </summary>
    public sealed class FoliageRenderer : IDisposable
    {
        public const string ShaderName = "Civilight/Foliage";
        public const string TemplateResource = "CivilightMaterials/Foliage";
        private const int MaxInstancesPerCall = 1023;
        private const float BoundsMargin = 1.5f;   // engine units: sway + gust front displacement

        private static readonly int WindAId = Shader.PropertyToID("_WindA");
        private static readonly int WindBId = Shader.PropertyToID("_WindB");
        private static readonly int WindCId = Shader.PropertyToID("_WindC");
        private static readonly int WindDId = Shader.PropertyToID("_WindD");
        private static readonly int FlutterBoostId = Shader.PropertyToID("_FlutterBoost");
        private static readonly int BackScaleId = Shader.PropertyToID("_BackScale");

        [StructLayout(LayoutKind.Sequential)]
        private struct FolVertex
        {
            public Vector3 Position;
            public Vector3 Normal;
            public Vector4 Color;
            public Vector2 Uv;
        }

        private sealed class Entry
        {
            public Mesh Mesh;
            public bool Cast;
            public bool OwnsMesh;
            public Matrix4x4[] Local;        // root-local instance matrices, null = a single draw with the root matrix
            public Matrix4x4[][] Chunks;     // world matrices, <= 1023 per chunk (instanced entries)
            public int[] ChunkCounts;
            public Bounds WorldBounds;
        }

        private readonly CivilightFrame _frame;
        private readonly int _layer;
        private readonly Material _mat;
        private readonly int _shadowPass;
        private readonly List<Entry> _entries = new List<Entry>();
        private Matrix4x4 _rootMatrix = Matrix4x4.identity;
        private bool _worldValid;
        private float _lastT = float.NaN;
        private bool _disposed;

        /// <summary>The wind state. Change fields, then <see cref="Tick"/> uploads them.</summary>
        public FoliageWind Wind;

        /// <summary>Restrict the draws to one camera (RenderParams.camera); null = every camera that sees the layer.</summary>
        public Camera Camera;

        /// <summary>Draws the colour pass (default true). The shadow hook still runs when false.</summary>
        public bool Visible = true;

        public Material Material => _mat;
        public int EntryCount => _entries.Count;

        /// <summary>Resources/CivilightMaterials/Foliage when present (CivilightProjectSetup), else a new material of the shader (needs it in the build).</summary>
        public static Material LoadTemplate()
        {
            var m = Resources.Load<Material>(TemplateResource);
            if (m != null) return m;
            var sh = Shader.Find(ShaderName);
            return sh != null ? new Material(sh) : null;
        }

        /// <param name="frame">The biome's frame (shadow hook filter, root matrix).</param>
        /// <param name="layer">Slot layer (BiomeContext.Layer).</param>
        /// <param name="template">Material to clone; null = <see cref="LoadTemplate"/>.</param>
        public FoliageRenderer(CivilightFrame frame, int layer, FoliagePreset preset, float windScale = 1f, Material template = null)
        {
            _frame = frame;
            _layer = layer;
            Wind = FoliageWind.For(preset, windScale);
            var src = template != null ? template : LoadTemplate();
            if (src == null)
            {
                Debug.LogError("[Civilight] Civilight/Foliage shader/material not found; foliage will not draw.");
                _shadowPass = -1;
                return;
            }
            _mat = new Material(src) { name = "CivilightFoliage", enableInstancing = true };
            _shadowPass = _mat.FindPass(CivilightMaterialBinder.ShadowPass);
            CivilightShadowFeature.ShadowCasters += OnShadowCasters;
            Upload();
        }

        // ───────────────────────────── meshes ─────────────────────────────

        /// <summary>
        /// Builds a foliage mesh from ENGINE-space arrays (as the extractor / the web Batch hold them): positions and
        /// normals (x,y,z), uv (u,v pairs: x = sway amount, y = phase), colours (r,g,b linear, may be null = white),
        /// indices (triangles, counter-clockwise in engine space). Output is Unity space: X negated, winding reversed,
        /// float32 vertex colours (values above 1 survive), 32-bit indices.
        /// </summary>
        public static Mesh BuildEngineMesh(string name, float[] positions, float[] normals, float[] uvs, float[] colors, uint[] indices)
        {
            int n = positions.Length / 3;
            var verts = new FolVertex[n];
            for (int i = 0; i < n; i++)
            {
                verts[i].Position = new Vector3(-positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
                verts[i].Normal = normals != null && normals.Length >= (i + 1) * 3
                    ? new Vector3(-normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2])
                    : Vector3.up;
                verts[i].Uv = uvs != null && uvs.Length >= (i + 1) * 2 ? new Vector2(uvs[i * 2], uvs[i * 2 + 1]) : Vector2.zero;
                verts[i].Color = colors != null && colors.Length >= (i + 1) * 3
                    ? new Vector4(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2], 1f)
                    : Vector4.one;
            }
            var idx = new uint[indices.Length - indices.Length % 3];
            for (int t = 0; t + 2 < indices.Length; t += 3)
            {
                idx[t] = indices[t];
                idx[t + 1] = indices[t + 2];   // mirrored X: reverse the winding
                idx[t + 2] = indices[t + 1];
            }

            var mesh = new Mesh { name = name };
            mesh.indexFormat = IndexFormat.UInt32;
            mesh.SetVertexBufferParams(n,
                new VertexAttributeDescriptor(VertexAttribute.Position, VertexAttributeFormat.Float32, 3),
                new VertexAttributeDescriptor(VertexAttribute.Normal, VertexAttributeFormat.Float32, 3),
                new VertexAttributeDescriptor(VertexAttribute.Color, VertexAttributeFormat.Float32, 4),
                new VertexAttributeDescriptor(VertexAttribute.TexCoord0, VertexAttributeFormat.Float32, 2));
            mesh.SetVertexBufferData(verts, 0, 0, n);
            mesh.SetIndexBufferParams(idx.Length, IndexFormat.UInt32);
            mesh.SetIndexBufferData(idx, 0, 0, idx.Length);
            mesh.subMeshCount = 1;
            mesh.SetSubMesh(0, new SubMeshDescriptor(0, idx.Length, MeshTopology.Triangles));
            mesh.RecalculateBounds();
            return mesh;
        }

        /// <summary>
        /// Adds a mesh (Unity space under the biome root, see the class summary). The web `fol` entry: F = castShadow false
        /// (litter, blades), Fs = castShadow true. <paramref name="rootLocalInstances"/> (optional) draws the mesh once per
        /// matrix (Unity-local to the biome root) with Graphics.RenderMeshInstanced.
        /// </summary>
        /// <returns>Entry index.</returns>
        public int AddMesh(Mesh mesh, bool castShadow, Matrix4x4[] rootLocalInstances = null, bool ownsMesh = false)
        {
            if (mesh == null) return -1;
            var e = new Entry { Mesh = mesh, Cast = castShadow, OwnsMesh = ownsMesh };
            if (rootLocalInstances != null && rootLocalInstances.Length > 0) e.Local = rootLocalInstances;
            _entries.Add(e);
            _worldValid = false;
            return _entries.Count - 1;
        }

        // ───────────────────────────── wind / press ─────────────────────────────

        /// <summary>
        /// A press (forest.js:1468-1472, rainforest.js:2073-2076, ruins.js:2393): the boost jumps by BoostAdd (capped), and
        /// where the preset has a gust front it starts from <paramref name="engineHit"/> (engine x, z; y unused) at <paramref name="now"/>.
        /// </summary>
        public void Press(Vector3 engineHit, float now)
        {
            Wind.GustBoost = Mathf.Min(Wind.BoostCap, Wind.GustBoost + Wind.BoostAdd);
            if (Wind.FrontOnPress)
            {
                Wind.FrontOrigin = new Vector2(engineHit.x, engineHit.z);
                Wind.FrontStart = now;
                Wind.FrontAmplitude = 1f;
            }
        }

        /// <summary>Starts only the gust front (e.g. a scripted gust) without touching the boost.</summary>
        public void StartFront(Vector2 engineXZ, float now, float amplitude = 1f)
        {
            Wind.FrontOrigin = engineXZ;
            Wind.FrontStart = now;
            Wind.FrontAmplitude = amplitude;
        }

        /// <summary>
        /// Per frame (engine update + onOpaque): decays the boost (gust *= exp(-k dt)), uploads the wind uniform and draws the
        /// colour pass. t = CivilightClock.Time, dt already clamped to 0.1 by the caller (clamped again here).
        /// </summary>
        public void Tick(float t, float dt)
        {
            if (_disposed || _mat == null) return;
            if (!(t == _lastT))
            {
                _lastT = t;
                dt = Mathf.Min(Mathf.Max(dt, 0f), 0.1f);
                Wind.GustBoost *= Mathf.Exp(-Wind.BoostDecay * dt);
            }
            Upload();
            Draw();
        }

        private void Upload()
        {
            var w = Wind;
            _mat.SetVector(WindAId, new Vector4(w.Dir.x, w.Dir.y, w.Strength, w.TimeScale));
            _mat.SetVector(WindBId, new Vector4(w.GustBoost, w.Flutter, w.Translucency, w.Roughness));
            _mat.SetVector(WindCId, new Vector4(w.FrontOrigin.x, w.FrontOrigin.y, w.FrontStart, w.FrontAmplitude));
            _mat.SetVector(WindDId, new Vector4(w.Specular, w.UndersideTint.x, w.UndersideTint.y, w.UndersideTint.z));
            _mat.SetFloat(FlutterBoostId, w.FlutterBoost);
            _mat.SetFloat(BackScaleId, w.BackScale);
        }

        // ───────────────────────────── drawing ─────────────────────────────

        private bool Alive => _frame != null && _frame.isActiveAndEnabled && _frame.gameObject.activeInHierarchy;

        private void Draw()
        {
            if (!Visible || _entries.Count == 0 || !Alive) return;
            EnsureWorld();
            var rp = new RenderParams(_mat)
            {
                layer = _layer,
                camera = Camera,
                shadowCastingMode = ShadowCastingMode.Off,
                receiveShadows = false,
                lightProbeUsage = LightProbeUsage.Off,
                reflectionProbeUsage = ReflectionProbeUsage.Off,
            };
            for (int i = 0; i < _entries.Count; i++)
            {
                var e = _entries[i];
                if (e.Mesh == null) continue;
                rp.worldBounds = e.WorldBounds;
                if (e.Chunks == null)
                {
                    Graphics.RenderMesh(rp, e.Mesh, 0, _rootMatrix);
                }
                else
                {
                    for (int c = 0; c < e.Chunks.Length; c++)
                        Graphics.RenderMeshInstanced(rp, e.Mesh, 0, e.Chunks[c], e.ChunkCounts[c]);
                }
            }
        }

        /// <summary>engine scene.onShadow: every casting entry into shadow map A with the CivShadow pass.</summary>
        private void OnShadowCasters(RasterCommandBuffer cmd, Camera camera, CivilightFrame frame)
        {
            if (_disposed || _mat == null || _shadowPass < 0 || frame != _frame || !Alive) return;
            EnsureWorld();
            for (int i = 0; i < _entries.Count; i++)
            {
                var e = _entries[i];
                if (!e.Cast || e.Mesh == null) continue;
                if (e.Chunks == null)
                {
                    cmd.DrawMesh(e.Mesh, _rootMatrix, _mat, 0, _shadowPass);
                }
                else
                {
                    for (int c = 0; c < e.Chunks.Length; c++)
                        cmd.DrawMeshInstanced(e.Mesh, 0, _mat, _shadowPass, e.Chunks[c], e.ChunkCounts[c], null);
                }
            }
        }

        /// <summary>(Re)builds the world matrices and bounds when the biome root moved or an entry was added.</summary>
        private void EnsureWorld()
        {
            var root = _frame != null ? _frame.transform.localToWorldMatrix : Matrix4x4.identity;
            if (_worldValid && root == _rootMatrix) return;
            _rootMatrix = root;
            _worldValid = true;
            for (int i = 0; i < _entries.Count; i++)
            {
                var e = _entries[i];
                if (e.Mesh == null) continue;
                var mb = e.Mesh.bounds;
                if (e.Local == null)
                {
                    e.WorldBounds = Transformed(mb, root);
                    continue;
                }
                int n = e.Local.Length;
                int chunkCount = (n + MaxInstancesPerCall - 1) / MaxInstancesPerCall;
                if (e.Chunks == null || e.Chunks.Length != chunkCount)
                {
                    e.Chunks = new Matrix4x4[chunkCount][];
                    e.ChunkCounts = new int[chunkCount];
                    for (int c = 0; c < chunkCount; c++)
                    {
                        int cnt = Mathf.Min(MaxInstancesPerCall, n - c * MaxInstancesPerCall);
                        e.Chunks[c] = new Matrix4x4[cnt];
                        e.ChunkCounts[c] = cnt;
                    }
                }
                bool first = true;
                var total = new Bounds();
                for (int j = 0; j < n; j++)
                {
                    var m = root * e.Local[j];
                    e.Chunks[j / MaxInstancesPerCall][j % MaxInstancesPerCall] = m;
                    var b = Transformed(mb, m);
                    if (first) { total = b; first = false; }
                    else total.Encapsulate(b);
                }
                e.WorldBounds = total;
            }
        }

        private static Bounds Transformed(Bounds b, Matrix4x4 m)
        {
            var c = b.center;
            var x = b.extents;
            var min = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
            var max = new Vector3(float.MinValue, float.MinValue, float.MinValue);
            for (int i = 0; i < 8; i++)
            {
                var p = m.MultiplyPoint3x4(c + new Vector3((i & 1) == 0 ? -x.x : x.x, (i & 2) == 0 ? -x.y : x.y, (i & 4) == 0 ? -x.z : x.z));
                min = Vector3.Min(min, p);
                max = Vector3.Max(max, p);
            }
            var r = new Bounds();
            r.SetMinMax(min, max);
            r.Expand(BoundsMargin * 2f);   // Expand adds to the size, so the margin is per side
            return r;
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            CivilightShadowFeature.ShadowCasters -= OnShadowCasters;
            for (int i = 0; i < _entries.Count; i++)
            {
                var e = _entries[i];
                if (e.OwnsMesh && e.Mesh != null) UnityEngine.Object.Destroy(e.Mesh);
                e.Mesh = null;
            }
            _entries.Clear();
            if (_mat != null) UnityEngine.Object.Destroy(_mat);
        }
    }
}
