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
