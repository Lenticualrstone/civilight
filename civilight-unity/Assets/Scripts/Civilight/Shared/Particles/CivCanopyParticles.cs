using System;
using UnityEngine;
using Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Civilight.Shared.Particles
{
    /// <summary>
    /// The shared PARTICLE_WGSL of forest.js :1049-1259 and rainforest.js :1366-1576 (identical sources): falling leaves,
    /// the gust's leaf burst, motes / spores, humid haze, god-ray shafts, drips, waterfall spray and tap splash.
    /// Shader: Civilight/Particles/CanopyParticles. The fields mirror the web's PUd packing (forest.js :1330-1344,
    /// rainforest.js :1783-1799); everything is in ENGINE space and linear colour, exactly the web's numbers.
    ///
    /// Forest: <c>new CivCanopyParticles(ctx, p)</c> with counts {150, 650, 60, 24, 0, 0, 560} x opts.particles (shaft quads
    /// stay 8 * 3), spray strength 0 (plunge y -10). Rainforest: {240, 520, 80, 21, 90, 150, 260}. On a press call
    /// <see cref="Gust"/> (web: writePU(gustT, 1) after setting gustT = engine.time); a rainforest water tap calls
    /// <see cref="SetSplash"/> (web: splash = [x, waterY + 0.005, z, now]).
    /// </summary>
    public sealed class CivCanopyParticles : IDisposable
    {
        /// <summary>PUd as named fields (uniform order box, cnt, cnt2, wind, sun, spray, splash, leafA..C, mistY, shaftC, crowns, shafts).</summary>
        public sealed class Params
        {
            /// <summary>half width, half depth, ground y (world), canopy top y (world).</summary>
            public Vector4 Box = new Vector4(1.15f, 1.15f, 0f, 1f);
            /// <summary>Instance counts: falling leaves, motes, mist, shaft quads (3 per shaft), drips, spray, gust leaves.</summary>
            public int Leaves, Motes, Mist, ShaftQuads, Drips, Spray, GustLeaves;
            /// <summary>Wind direction x, z (WIND[0], WIND[2]).</summary>
            public Vector2 WindDir = new Vector2(1f, 0f);
            /// <summary>Sun direction (unit) and shaft intensity (forest 0.11, rainforest 0.04).</summary>
            public Vector3 SunDir = Vector3.up;
            public float ShaftIntensity = 0.1f;
            /// <summary>Waterfall plunge point (world) and strength; forest: (0, -10, 0), 0.</summary>
            public Vector3 SprayPos = new Vector3(0f, -10f, 0f);
            public float SprayStrength = 0f;
            /// <summary>Leaf colours A, B (linear), accent C and its share; mist strength (forest 0.07, rainforest 0.085); mote strength (1.2 / 1); accent share (0.3 / 0.2).</summary>
            public Vector3 LeafA, LeafB, LeafC;
            public float MistStrength = 0.07f, MoteStrength = 1f, AccentShare = 0.3f;
            /// <summary>Mist layer heights (world): low, mid, high.</summary>
            public Vector3 MistY;
            public Vector3 ShaftColor = Vector3.one;
            /// <summary>Crown spawns (xyz world, w radius), at most 16 (web: crowns.slice(0, 16), y + base).</summary>
            public Vector4[] Crowns = new Vector4[0];
            /// <summary>Shaft beams (xyz = beam top, world; w = width), at most 8 (web shaftTop(...) + width).</summary>
            public Vector4[] Shafts = new Vector4[0];

            public int Total => Leaves + Motes + Mist + ShaftQuads + Drips + Spray + GustLeaves;

            /// <summary>
            /// From the extractor sidecar entry "forest-particles" / "rainforest-particles" (<c>ctx.Data.Floats</c>, 144 floats = the
            /// web's PUd: box 0, cnt 4, cnt2 8, wind 12, sun 16, spray 20, splash 24, leafA 28, leafB 32, leafC 36, mistY 40,
            /// shaftC 44, crowns 48..111, shafts 112..143). The snapshot is the state at extraction (no gust, no splash).
            /// Returns null if shorter than 144.
            /// </summary>
            public static Params FromUniformBlock(float[] f)
            {
                if (f == null || f.Length < 144) return null;
                var p = new Params
                {
                    Box = new Vector4(f[0], f[1], f[2], f[3]),
                    Leaves = Mathf.RoundToInt(f[4]), Motes = Mathf.RoundToInt(f[5]), Mist = Mathf.RoundToInt(f[6]), ShaftQuads = Mathf.RoundToInt(f[7]),
                    Drips = Mathf.RoundToInt(f[8]), Spray = Mathf.RoundToInt(f[9]), GustLeaves = Mathf.RoundToInt(f[10]),
                    WindDir = new Vector2(f[12], f[13]),
                    SunDir = new Vector3(f[16], f[17], f[18]), ShaftIntensity = f[19],
                    SprayPos = new Vector3(f[20], f[21], f[22]), SprayStrength = f[23],
                    LeafA = new Vector3(f[28], f[29], f[30]), MistStrength = f[31],
                    LeafB = new Vector3(f[32], f[33], f[34]), MoteStrength = f[35],
                    LeafC = new Vector3(f[36], f[37], f[38]), AccentShare = f[39],
                    MistY = new Vector3(f[40], f[41], f[42]),
                    ShaftColor = new Vector3(f[44], f[45], f[46]),
                };
                int nc = Mathf.Clamp(Mathf.RoundToInt(f[11]), 0, 16);
                p.Crowns = new Vector4[nc];
                for (int i = 0; i < nc; i++) p.Crowns[i] = new Vector4(f[48 + i * 4], f[49 + i * 4], f[50 + i * 4], f[51 + i * 4]);
                int ns = Mathf.Clamp(p.ShaftQuads / 3, 0, 8);
                p.Shafts = new Vector4[ns];
                for (int i = 0; i < ns; i++) p.Shafts[i] = new Vector4(f[112 + i * 4], f[113 + i * 4], f[114 + i * 4], f[115 + i * 4]);
                return p;
            }
        }

        private readonly CivParticleLayer _layer;
        private readonly Params _p;
        private readonly Vector4[] _crowns = new Vector4[16];
        private readonly Vector4[] _shafts = new Vector4[8];
        private Vector4 _wind;
        private Vector4 _splash = new Vector4(0f, -10f, 0f, -100f);
        private bool _disposed;

        public CivParticleLayer Layer => _layer;
        public Params P => _p;

        public CivCanopyParticles(BiomeContext ctx, Params p, int order = 0) : this(ctx.Root, ctx.Layer, p, order) { }

        public CivCanopyParticles(Transform root, int layer, Params p, int order = 0)
        {
            _p = p;
            var mat = CivParticleShaders.CreateMaterial(CivParticleShaders.Canopy);
            _layer = CivParticleLayer.Create(root, layer, "canopy", mat, p.Total, order);
            _wind = new Vector4(p.WindDir.x, p.WindDir.y, -100f, 0f);
            Write();
        }

        /// <summary>The tap's gust: leaf burst + wind drift. Web: gustT = engine.time; writePU(gustT, 1). <paramref name="t"/> = CivilightClock.Time.</summary>
        public void Gust(float t, float strength = 1f)
        {
            _wind.z = t;
            _wind.w = strength;
            Write();
        }

        /// <summary>Rainforest water tap: a splash at the engine-space point (web: splash = [x, wl + 0.005, z, now]).</summary>
        public void SetSplash(Vector3 pos, float t)
        {
            _splash = new Vector4(pos.x, pos.y, pos.z, t);
            Write();
        }

        /// <summary>Re-pushes every uniform (after editing <see cref="P"/>).</summary>
        public void Write()
        {
            if (_disposed) return;
            var p = _p;
            var l = _layer;
            l.Count = p.Total;
            for (int i = 0; i < _crowns.Length; i++) _crowns[i] = i < p.Crowns.Length ? p.Crowns[i] : Vector4.zero;
            for (int i = 0; i < _shafts.Length; i++) _shafts[i] = i < p.Shafts.Length ? p.Shafts[i] : Vector4.zero;
            l.SetVector("_PuBox", p.Box);
            l.SetVector("_PuCnt", p.Leaves, p.Motes, p.Mist, p.ShaftQuads);
            l.SetVector("_PuCnt2", p.Drips, p.Spray, p.GustLeaves, Mathf.Min(p.Crowns.Length, 16));
            l.SetVector("_PuWind", _wind);
            l.SetVector("_PuSun", p.SunDir.x, p.SunDir.y, p.SunDir.z, p.ShaftIntensity);
            l.SetVector("_PuSpray", p.SprayPos.x, p.SprayPos.y, p.SprayPos.z, p.SprayStrength);
            l.SetVector("_PuSplash", _splash);
            l.SetVector("_PuLeafA", p.LeafA.x, p.LeafA.y, p.LeafA.z, p.MistStrength);
            l.SetVector("_PuLeafB", p.LeafB.x, p.LeafB.y, p.LeafB.z, p.MoteStrength);
            l.SetVector("_PuLeafC", p.LeafC.x, p.LeafC.y, p.LeafC.z, p.AccentShare);
            l.SetVector("_PuMistY", p.MistY.x, p.MistY.y, p.MistY.z, 0f);
            l.SetVector("_PuShaftC", p.ShaftColor.x, p.ShaftColor.y, p.ShaftColor.z, 0f);
            l.SetVectorArray("_PuCrowns", _crowns);
            l.SetVectorArray("_PuShafts", _shafts);
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            if (_layer != null) UnityEngine.Object.Destroy(_layer.gameObject);
        }
    }
}
