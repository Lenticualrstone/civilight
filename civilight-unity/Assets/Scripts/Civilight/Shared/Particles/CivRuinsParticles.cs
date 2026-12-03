using System;
using UnityEngine;
using Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Civilight.Shared.Particles
{
    /// <summary>
    /// ruins.js PARTICLE_WGSL :1441-1600 (ruinsO / ruinsF / ruinsS): falling leaves, pollen, the frozen storm's debris
    /// streams, low mist over the water, rain falling upward. Shader: Civilight/Particles/RuinsParticles.
    /// Mirrors ruins.js writePU (:2128-2135): box = (1.15, 1.15, base + D.ground, base + D.ground + 0.75); counts =
    /// pCounts x opts.particles; wind = storm ? (WIND[0], WIND[2], nudge, wl) : (0.75, 0.35, 0, wl); misc = (rain, streams, shudder).
    /// Call <see cref="Set"/> every frame with the accumulated storm nudge and the shudder (web update :2326, writePU(nudge, lurch)).
    /// </summary>
    public sealed class CivRuinsParticles : IDisposable
    {
        public sealed class Params
        {
            public Vector4 Box = new Vector4(1.15f, 1.15f, 0f, 0.75f);
            /// <summary>Instance counts: leaves, pollen, storm fragments, mist, rising rain (pc[0..4]).</summary>
            public int Leaves, Pollen, Fragments, Mist, Rain;
            /// <summary>Wind direction x, z.</summary>
            public Vector2 WindDir = new Vector2(0.75f, 0.35f);
            /// <summary>Water surface y (world), wind.w (wl).</summary>
            public float WaterY;
            /// <summary>Storm debris stream origins (xyz world incl. base, w spread), at most 8 (web STREAMS).</summary>
            public Vector4[] Streams = new Vector4[0];

            public int Total => Leaves + Pollen + Fragments + Mist + Rain;

            /// <summary>
            /// From the extractor sidecar entry "ruins-particles" (48 floats = the web's PUd: box 0, cnt 4, wind 8, misc 12,
            /// streams 16..47). One block per variant (ruinsO / ruinsF / ruinsS have their own sidecar). Null if shorter than 48.
            /// </summary>
            public static Params FromUniformBlock(float[] f)
            {
                if (f == null || f.Length < 48) return null;
                var p = new Params
                {
                    Box = new Vector4(f[0], f[1], f[2], f[3]),
                    Leaves = Mathf.RoundToInt(f[4]), Pollen = Mathf.RoundToInt(f[5]), Fragments = Mathf.RoundToInt(f[6]), Mist = Mathf.RoundToInt(f[7]),
                    WindDir = new Vector2(f[8], f[9]), WaterY = f[11],
                    Rain = Mathf.RoundToInt(f[12]),
                };
                int ns = Mathf.Clamp(Mathf.RoundToInt(f[13]), 0, 8);
                p.Streams = new Vector4[ns];
                for (int i = 0; i < ns; i++) p.Streams[i] = new Vector4(f[16 + i * 4], f[17 + i * 4], f[18 + i * 4], f[19 + i * 4]);
                return p;
            }
        }

        private readonly CivParticleLayer _layer;
        private readonly Params _p;
        private readonly Vector4[] _streams = new Vector4[8];
        private bool _disposed;

        public CivParticleLayer Layer => _layer;
        public Params P => _p;

        public CivRuinsParticles(BiomeContext ctx, Params p, int order = 0) : this(ctx.Root, ctx.Layer, p, order) { }

        public CivRuinsParticles(Transform root, int layer, Params p, int order = 0)
        {
            _p = p;
            var mat = CivParticleShaders.CreateMaterial(CivParticleShaders.Ruins);
            _layer = CivParticleLayer.Create(root, layer, "ruins", mat, p.Total, order);
            Set(0f, 0f);
        }

        /// <summary>writePU(nudge, shudder). <paramref name="nudge"/> = accumulated storm nudge, <paramref name="shudder"/> = lurch.</summary>
        public void Set(float nudge, float shudder)
        {
            if (_disposed) return;
            var p = _p;
            var l = _layer;
            l.Count = p.Total;
            for (int i = 0; i < _streams.Length; i++) _streams[i] = i < p.Streams.Length ? p.Streams[i] : Vector4.zero;
            l.SetVector("_PuBox", p.Box);
            l.SetVector("_PuCnt", p.Leaves, p.Pollen, p.Fragments, p.Mist);
            l.SetVector("_PuWind", p.WindDir.x, p.WindDir.y, nudge, p.WaterY);
            l.SetVector("_PuMisc", p.Rain, Mathf.Min(p.Streams.Length, 8), shudder, 0f);
            l.SetVectorArray("_PuStreams", _streams);
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            if (_layer != null) UnityEngine.Object.Destroy(_layer.gameObject);
        }
    }
}
