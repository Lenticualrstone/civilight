using System;
using UnityEngine;
using Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Civilight.Shared.Particles
{
    /// <summary>Profile of a <see cref="CivGenericParticles"/> quad (fragment alpha shape).</summary>
    public enum CivParticleProfile
    {
        /// <summary>Soft round puff / mote: exp(-r^2 * 3) * sat(1 - r^2) (dust, mist, snow, spores).</summary>
        Soft = 0,
        /// <summary>Faint disc with a bright rim (bubbles).</summary>
        Bubble = 1,
        /// <summary>Streak along the velocity, bright head and fading tail (rain, spray, sand grit, blizzard flakes).</summary>
        Streak = 2,
        /// <summary>Tumbling leaf (the forest kind 0 profile; set a roll speed).</summary>
        Leaf = 3,
        /// <summary>Tight glint (sparks, specks, embers); combine with <see cref="CivGenericParticles.Params.Twinkle"/>.</summary>
        Spark = 4,
    }

    /// <summary>
    /// Generic stateless particle emitter for the simple biome particles (snow, spray, dust, motes, bubbles, leaves, sparks;
    /// spec 2.1 lists mine dust, lava FX, trav / lab steam, cave / cforest motes, alien / deep specks, uwcave bubbles...).
    /// It is the forest / ruins machinery (hash, life cycle from engine time, billboard with the 1.2 px floor, soft depth
    /// fade, premultiplied blend, fog) with the numbers as parameters. A biome whose web shader has several kinds or bespoke
    /// motion should instead write its own .shader on top of Shaders/Civilight/Particles.hlsl (see CanopyParticles.shader
    /// for the pattern) and draw it with <see cref="CivParticleLayer"/>.
    ///
    /// Per particle: life = lerp(LifeMin, LifeMax, r); phase = frac(t / life + r); position = box centre + random point in the
    /// box + Velocity * (phase - 0.5) * life + Wobble; alpha fades in over FadeIn and out over FadeOut of the life.
    /// All values in ENGINE space, colours linear. Call <see cref="Apply"/> after editing <see cref="P"/>.
    /// </summary>
    public sealed class CivGenericParticles : IDisposable
    {
        public sealed class Params
        {
            public Vector3 BoxCenter = new Vector3(0f, 0.5f, 0f);
            public Vector3 BoxHalf = new Vector3(1f, 0.5f, 1f);
            /// <summary>Drift velocity (engine units / s): snow (0, -0.06, 0), bubbles (0, +0.08, 0).</summary>
            public Vector3 Velocity = new Vector3(0f, -0.05f, 0f);
            /// <summary>Sway amplitude (world units) around the path.</summary>
            public float Wobble = 0.01f;
            public float LifeMin = 6f, LifeMax = 10f;
            public float FadeIn = 0.1f, FadeOut = 0.2f;
            public float SizeMin = 0.004f, SizeMax = 0.008f;
            /// <summary>Quad stretch (x along the long side, y across): streaks use e.g. (7, 1).</summary>
            public Vector2 Stretch = Vector2.one;
            public Vector3 ColorA = Vector3.one;
            public float Alpha = 0.8f;
            public Vector3 ColorB = Vector3.one;
            /// <summary>Share of particles that use ColorB (0 = all A).</summary>
            public float ColorBShare = 0f;
            public CivParticleProfile Profile = CivParticleProfile.Soft;
            /// <summary>true = lit like the forest leaves (ambient * 0.8 + sun * (0.12 + 0.4 * shadow)); false = flat colour.</summary>
            public bool Lit = true;
            public bool ReceiveShadow = false;
            /// <summary>Premultiplied alpha factor on the output alpha: 1 normal, 0 purely additive (light shafts), 0.2..0.6 in the web ladders.</summary>
            public float AlphaK = 1f;
            /// <summary>Roll speed (rad / s, leaves).</summary>
            public float RollSpeed = 0f;
            /// <summary>0..1 slow brightness flicker.</summary>
            public float Twinkle = 0f;
            /// <summary>Soft depth fade distance (web fadeD, 0.02 for most kinds, 0.25 for mist).</summary>
            public float SoftDepth = 0.02f;
            public int Count = 200;
        }

        private readonly CivParticleLayer _layer;
        private bool _disposed;

        public CivParticleLayer Layer => _layer;
        public Params P { get; }

        public CivGenericParticles(BiomeContext ctx, string name, Params p, int order = 0) : this(ctx.Root, ctx.Layer, name, p, order) { }

        public CivGenericParticles(Transform root, int layer, string name, Params p, int order = 0)
        {
            P = p;
            var mat = CivParticleShaders.CreateMaterial(CivParticleShaders.Generic);
            _layer = CivParticleLayer.Create(root, layer, name, mat, p.Count, order);
            Apply();
        }

        public void SetCount(int n) { P.Count = Mathf.Max(0, n); if (_layer != null) _layer.Count = P.Count; }
        public void SetVisible(bool on) { if (_layer != null) _layer.enabled = on; }

        public void Apply()
        {
            if (_disposed) return;
            var p = P;
            var l = _layer;
            l.Count = p.Count;
            l.SetVector("_GBoxC", p.BoxCenter.x, p.BoxCenter.y, p.BoxCenter.z, 0f);
            l.SetVector("_GBoxH", p.BoxHalf.x, p.BoxHalf.y, p.BoxHalf.z, 0f);
            l.SetVector("_GMove", p.Velocity.x, p.Velocity.y, p.Velocity.z, p.Wobble);
            l.SetVector("_GLife", p.LifeMin, p.LifeMax, p.FadeIn, p.FadeOut);
            l.SetVector("_GSize", p.SizeMin, p.SizeMax, p.Stretch.x, p.Stretch.y);
            l.SetVector("_GColA", p.ColorA.x, p.ColorA.y, p.ColorA.z, p.Alpha);
            l.SetVector("_GColB", p.ColorB.x, p.ColorB.y, p.ColorB.z, p.ColorBShare);
            l.SetVector("_GStyle", (float)(int)p.Profile, p.Lit ? 1f : 0f, p.ReceiveShadow ? 1f : 0f, p.AlphaK);
            l.SetVector("_GFx", p.RollSpeed, p.Twinkle, p.SoftDepth, 0f);
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            if (_layer != null) UnityEngine.Object.Destroy(_layer.gameObject);
        }
    }
}
