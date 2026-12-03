using System;
using UnityEngine;
using Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Civilight.Shared.Particles
{
    /// <summary>
    /// createSandWind (desert-gold.js:638-760) as a reusable component: blown sand for a dune block, shared by desert-gold,
    /// desert-black and the snowfield drift. Saltation streaks, spindrift shed off the crests, thin dust sheets, one wind
    /// direction with gust bands travelling downwind; premultiplied, sun-lit, soft against the sand.
    ///
    /// The web kept the heightmap HM (129x129 RG32F: world y of the sand, crest mask) and the particle table PT (spawn x,
    /// spawn z, kind, random) in storage buffers read by the vertex stage (desert-gold.js:479-480). Here both are float
    /// data textures (RG32F / RGBA32F, point sampled, read with Load): the heightmap is raster-sampled exactly like the web
    /// (same grid, same 129 x 129 corners, bilinear in the shader) and the table is generated with the same mulberry32-style
    /// PRNG and the same rejection sampling, so a given seed yields the same particle table as the web.
    ///
    /// Usage inside a biome script (engine space values, exactly the web's cfg):
    /// <code>
    /// var cfg = CivSandWind.Config.Gold(hw, hd, r, baseY, dunes.Height, crestFn, windAngle, hazeColorLinear, haze, drift, seed);
    /// _wind = new CivSandWind(ctx, cfg);
    /// ... _wind.SetStrength(v);  ... _wind.Dispose();   // Dispose in ICivilightBiome.Dispose
    /// </code>
    /// Draw order: after the transmissive items; pass <paramref name="order"/> to order several layers of one biome
    /// (snowfield: drift = 0, blizzard = 1).
    /// </summary>
    public sealed class CivSandWind : IDisposable
    {
        /// <summary>desert-gold.js createSandWind cfg (all in engine space).</summary>
        public sealed class Config
        {
            /// <summary>Half width / half depth / corner radius of the rounded-rect slab, slab bottom y (cfg.hw, hd, r, base).</summary>
            public float Hw, Hd, R, Base;
            /// <summary>Height of the sand above <see cref="Base"/> at (x, z) (cfg.height).</summary>
            public Func<float, float, float> Height;
            /// <summary>Crest mask 0..1 at (x, z): where sand is shed (cfg.crest).</summary>
            public Func<float, float, float> Crest;
            /// <summary>Wind heading in radians from +x toward +z (cfg.wind).</summary>
            public float Wind;
            /// <summary>Grain colour, linear rgb (cfg.color).</summary>
            public Vector3 Color = Vector3.one;
            public float GlintShare = 0f;
            public float Glint = 0f;
            public float Lift = 1f;
            public float ShadeFloor = 0.3f;
            public float Sheets = 1f;
            public float Strength = 1f;
            public float Speed = 1f;
            public float Seed = 9f;
            public int Salt = 2600, Plume = 2400, Sheet = 110;
            public string Label = "sand-wind";

            /// <summary>
            /// desert-gold.js:780-786. <paramref name="haze"/> = opts.haze ?? 1 (strength), <paramref name="drift"/> = opts.drift ?? 1
            /// (speed), <paramref name="seed"/> = the biome seed (the preset adds 3), <paramref name="color"/> = linear(pal.haze).
            /// <paramref name="crest"/> = min(1, s.crest * 1.3) * min(1, (s.y - D.trough) / 0.09) from the dune sampler.
            /// </summary>
            public static Config Gold(float hw, float hd, float r, float baseY, Func<float, float, float> height, Func<float, float, float> crest,
                                      float windAngle, Vector3 color, float haze = 1f, float drift = 1f, float seed = 5f)
            {
                return new Config
                {
                    Label = "desert-gold-wind", Hw = hw, Hd = hd, R = r, Base = baseY, Height = height, Crest = crest,
                    Wind = windAngle, Color = color, Strength = haze, Speed = drift, Seed = seed + 3f,
                    ShadeFloor = 0.22f, GlintShare = 0.03f, Glint = 0.6f,
                };
            }

            /// <summary>
            /// desert-black.js:397-403 (black grit). <paramref name="windAngle"/> = WIND (0.34), <paramref name="color"/> = linear(pal.grit),
            /// crest = min(1, q.crest * 1.3) * min(1, q.prof * 1.2). The preset adds 5 to <paramref name="seed"/>.
            /// </summary>
            public static Config Black(float hw, float hd, float r, float baseY, Func<float, float, float> height, Func<float, float, float> crest,
                                       float windAngle, Vector3 color, float haze = 1f, float drift = 1f, float seed = 5f)
            {
                return new Config
                {
                    Label = "desert-black-wind", Hw = hw, Hd = hd, R = r, Base = baseY, Height = height, Crest = crest,
                    Wind = windAngle, Color = color, Strength = haze, Speed = drift, Seed = seed + 5f,
                    ShadeFloor = 0.3f, GlintShare = 0.12f, Glint = 1.4f,
                };
            }

            /// <summary>
            /// snowfield.js:584-592 (low drift). <paramref name="windAngle"/> = WIND (-0.5), <paramref name="flake"/> = linear(pal.flake)
            /// (the preset multiplies it by 1.7), crest = min(1, raw.crest * 1.2), <paramref name="drift"/> = opts.drift ?? 1 (strength),
            /// <paramref name="speed"/> = opts.speed ?? 1 (the preset applies 1.6 *). The preset adds 9 to <paramref name="seed"/>.
            /// </summary>
            public static Config Snow(float hw, float hd, float r, float baseY, Func<float, float, float> height, Func<float, float, float> crest,
                                      float windAngle, Vector3 flake, float drift = 1f, float speed = 1f, float seed = 5f)
            {
                return new Config
                {
                    Label = "snowfield-drift", Hw = hw, Hd = hd, R = r, Base = baseY, Height = height, Crest = crest,
                    Wind = windAngle, Color = flake * 1.7f, Strength = drift, Speed = 1.6f * speed, Seed = seed + 9f,
                    Lift = 1.6f, ShadeFloor = 0.75f, GlintShare = 0f, Glint = 0f, Sheets = 2.2f,
                    Salt = 3400, Plume = 2200, Sheet = 260,
                };
            }
        }

        private const int NH = 129;
        private const int PtWidth = 256;     // must match PT_W in SandWind.shader

        private readonly CivParticleLayer _layer;
        private readonly Vector4 _wind;      // dir x, dir z, strength, speed
        private bool _disposed;

        /// <summary>Particles per draw (web: <c>count</c>).</summary>
        public int Count => _layer != null ? _layer.Count : 0;
        public CivParticleLayer Layer => _layer;

        public CivSandWind(BiomeContext ctx, Config cfg, int order = 0)
            : this(ctx.Root, ctx.Layer, cfg, order) { }

        public CivSandWind(Transform root, int layer, Config cfg, int order = 0)
        {
            float hw = cfg.Hw, hd = cfg.Hd;
            float cell = (2f * Mathf.Max(hw, hd)) / (NH - 1);
            float ox = -Mathf.Max(hw, hd), oz = ox;

            // heightmap + crest mask (RG32F), row j = z, column i = x, exactly the web's hm[(j * NH + i) * 2]
            var hm = new float[NH * NH * 2];
            for (int j = 0; j < NH; j++)
                for (int i = 0; i < NH; i++)
                {
                    float x = ox + i * cell, z = oz + j * cell;
                    int k = (j * NH + i) * 2;
                    hm[k] = cfg.Base + cfg.Height(x, z);
                    hm[k + 1] = cfg.Crest(x, z);
                }

            // particle table: salt, sheets, then crest-weighted spindrift sources (rejection sampling)
            var rng = new Mulberry(cfg.Seed);
            var pts = new System.Collections.Generic.List<float>(4 * (cfg.Salt + cfg.Sheet + cfg.Plume));
            for (int i = 0; i < cfg.Salt; i++) { pts.Add(0f); pts.Add(0f); pts.Add(0f); pts.Add((float)rng.Next()); }
            for (int i = 0; i < cfg.Sheet; i++) { pts.Add(0f); pts.Add(0f); pts.Add(2f); pts.Add((float)rng.Next()); }
            int tries = 0, placed = 0;
            while (placed < cfg.Plume && tries < 400000)
            {
                tries++;
                double x = (rng.Next() * 2.0 - 1.0) * hw, z = (rng.Next() * 2.0 - 1.0) * hd;   // doubles like the JS
                if (RrSdf((float)x, (float)z, hw, hd, cfg.R) > -0.05f) continue;
                if (rng.Next() > cfg.Crest((float)x, (float)z)) continue;
                pts.Add((float)x); pts.Add((float)z); pts.Add(1f); pts.Add((float)rng.Next());
                placed++;
            }
            int count = pts.Count / 4;
            int ptH = Mathf.Max(1, (count + PtWidth - 1) / PtWidth);
            var table = new float[PtWidth * ptH * 4];
            pts.CopyTo(table, 0);

            var mat = CivParticleShaders.CreateMaterial(CivParticleShaders.SandWind);
            _layer = CivParticleLayer.Create(root, layer, cfg.Label, mat, count, order);
            _layer.BoundsSize = Mathf.Max(16f, 4f * Mathf.Max(hw, hd) + 4f);
            var hmTex = _layer.Own(CivParticleShaders.CreateFloatTexture(cfg.Label + "-hm", NH, NH, 2, hm));
            var ptTex = _layer.Own(CivParticleShaders.CreateFloatTexture(cfg.Label + "-pt", PtWidth, ptH, 4, table));

            _wind = new Vector4(Mathf.Cos(cfg.Wind), Mathf.Sin(cfg.Wind), cfg.Strength, cfg.Speed);
            _layer.SetVector("_SwDims", hw, hd, cfg.R, cfg.Base);
            _layer.SetVector("_SwWind", _wind);
            _layer.SetVector("_SwCol", cfg.Color.x, cfg.Color.y, cfg.Color.z, cfg.GlintShare);
            _layer.SetVector("_SwGrid", ox, oz, cell, NH);
            _layer.SetVector("_SwMisc", cfg.Lift, cfg.ShadeFloor, cfg.Sheets, cfg.Glint);
            _layer.SetTexture("_SwHM", hmTex);
            _layer.SetTexture("_SwPT", ptTex);
            _strength = Mathf.Max(0f, cfg.Strength);
            ApplyStrength();
        }

        private float _strength;

        /// <summary>
        /// The usual entry point: builds the wind from the extractor sidecar of the biome (the web's own GPU data, nothing to
        /// re-derive). <paramref name="label"/> = the createSandWind label: "desert-gold-wind", "desert-black-wind" or
        /// "snowfield-drift". It reads three entries of <c>ctx.Data</c>: &lt;label&gt; (uniform, the 20-float WindU: dims, wind,
        /// colour + glint share, heightmap grid, misc), &lt;label&gt;-hm (storage, 129 x 129 RG32F) and &lt;label&gt;-pt (storage, RGBA32F table).
        /// <paramref name="strength"/> &gt;= 0 overrides WindU.wind.z (opts.haze / opts.drift); the default keeps the snapshot value.
        /// Returns null (warning logged) when an entry is missing.
        /// </summary>
        public static CivSandWind FromSidecar(BiomeContext ctx, string label, int order = 0, float strength = -1f)
        {
            if (ctx == null || ctx.Data == null) { Debug.LogWarning("[Civilight] CivSandWind.FromSidecar: no sidecar data for " + label); return null; }
            var u = ctx.Data.Floats(label);
            var hm = ctx.Data.Floats(label + "-hm");
            var pt = ctx.Data.Floats(label + "-pt");
            if (u == null || u.Length < 20 || hm == null || hm.Length < NH * NH * 2 || pt == null || pt.Length < 4)
            {
                Debug.LogWarning("[Civilight] CivSandWind.FromSidecar: sidecar entries '" + label + "', '-hm', '-pt' missing or too short.");
                return null;
            }
            return new CivSandWind(ctx.Root, ctx.Layer, label, u, hm, pt, order, strength);
        }

        /// <summary>Raw form: <paramref name="wu"/> = WindU (20 floats), <paramref name="hm"/> = HM (129*129*2), <paramref name="pt"/> = PT (4 per particle).</summary>
        public CivSandWind(Transform root, int layer, string label, float[] wu, float[] hm, float[] pt, int order = 0, float strength = -1f)
        {
            int count = pt.Length / 4;
            int ptH = Mathf.Max(1, (count + PtWidth - 1) / PtWidth);
            var table = new float[PtWidth * ptH * 4];
            System.Array.Copy(pt, table, count * 4);
            var hmFull = new float[NH * NH * 2];
            System.Array.Copy(hm, hmFull, hmFull.Length);
            var mat = CivParticleShaders.CreateMaterial(CivParticleShaders.SandWind);
            _layer = CivParticleLayer.Create(root, layer, label, mat, count, order);
            _layer.BoundsSize = Mathf.Max(16f, 4f * Mathf.Max(wu[0], wu[1]) + 4f);
            var hmTex = _layer.Own(CivParticleShaders.CreateFloatTexture(label + "-hm", NH, NH, 2, hmFull));
            var ptTex = _layer.Own(CivParticleShaders.CreateFloatTexture(label + "-pt", PtWidth, ptH, 4, table));
            _wind = new Vector4(wu[4], wu[5], strength >= 0f ? strength : wu[6], wu[7]);
            _layer.SetVector("_SwDims", wu[0], wu[1], wu[2], wu[3]);
            _layer.SetVector("_SwCol", wu[8], wu[9], wu[10], wu[11]);
            _layer.SetVector("_SwGrid", wu[12], wu[13], wu[14], wu[15]);
            _layer.SetVector("_SwMisc", wu[16], wu[17], wu[18], wu[19]);
            _layer.SetTexture("_SwHM", hmTex);
            _layer.SetTexture("_SwPT", ptTex);
            _strength = Mathf.Max(0f, _wind.z);
            ApplyStrength();
        }

        /// <summary>setStrength (desert-gold.js:757): the haze amount; 0 stops drawing.</summary>
        public void SetStrength(float v)
        {
            if (_disposed) return;
            _strength = Mathf.Max(0f, float.IsNaN(v) ? 0f : v);
            ApplyStrength();
        }

        private float _speedScale = 1f;

        /// <summary>
        /// Live speed multiplier on top of the speed this wind was built with (black desert: opts.drift, whose default
        /// 1 is what the sidecar holds). 1 = as built.
        /// </summary>
        public void SetSpeedScale(float k)
        {
            if (_disposed) return;
            _speedScale = Mathf.Max(0f, float.IsNaN(k) ? 1f : k);
            ApplyStrength();
        }

        private void ApplyStrength()
        {
            _layer.SetVector("_SwWind", _wind.x, _wind.y, _strength, _wind.w * _speedScale);
            _layer.enabled = _strength > 0f;
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            if (_layer != null) UnityEngine.Object.Destroy(_layer.gameObject);
        }

        /// <summary>desert-gold.js rrSdf :95 (rounded-rect signed distance).</summary>
        public static float RrSdf(float x, float z, float hw, float hd, float r)
        {
            float qx = Mathf.Abs(x) - (hw - r), qz = Mathf.Abs(z) - (hd - r);
            return Mathf.Sqrt(Mathf.Max(qx, 0f) * Mathf.Max(qx, 0f) + Mathf.Max(qz, 0f) * Mathf.Max(qz, 0f)) + Mathf.Min(Mathf.Max(qx, qz), 0f) - r;
        }

        /// <summary>The web's seeded PRNG in createSandWind (mulberry32 variant), uint math identical to the JS Math.imul code.</summary>
        private sealed class Mulberry
        {
            private uint _s;

            public Mulberry(float seed)
            {
                // (cfg.seed ?? 9) * 2654435761 >>> 0
                double p = Math.Truncate((double)seed * 2654435761.0);
                _s = unchecked((uint)((long)p & 0xFFFFFFFFL));
            }

            public double Next()
            {
                unchecked
                {
                    _s += 0x6D2B79F5u;
                    uint t = _s;
                    t = (t ^ (t >> 15)) * (t | 1u);
                    t ^= t + (t ^ (t >> 7)) * (t | 61u);
                    return (t ^ (t >> 14)) / 4294967296.0;
                }
            }
        }
    }
}
