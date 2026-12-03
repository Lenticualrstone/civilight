using System;
using System.Collections.Generic;
using UnityEngine;
using global::Civilight.Unity.Civilight.Core;
using global::Civilight.Unity.Civilight.Shared.Particles;

namespace Civilight.Unity.Biomes.Coral
{
    /// <summary>
    /// The reef's rising bubbles (coral-reef.js :1800-1830 emit / stepBubbles, vs_bub / fs_bub): CPU state for up to 160
    /// bubbles (terminal rise speed 0.18 + r * 18, a small wobble, the shared surge's drift, gone just under the surface),
    /// three ambient vents at rock feet (sidecar "coral-vents": x, y, z, gap) and bursts on a tap. Drawn by a
    /// <see cref="CivParticleLayer"/> with Civilight/Particles/CoralBubbles, whose material is moved to queue 2500: the web
    /// draws the bubbles inside scene.onOpaque, so they blend into the opaque colour the water refracts afterwards.
    /// The random numbers come from the fish sim's stream (the web's one rng), passed in as a delegate.
    /// </summary>
    internal sealed class CoralBubbles : IDisposable
    {
        public const int Max = 160;
        public const string ShaderShortName = "CoralBubbles";
        /// <summary>End of the opaque queue range: after the reef, the fish and the ray (all 2000).</summary>
        public const int Queue = 2500;
        public const string VentsEntry = "coral-vents";

        private struct Bubble { public Vector3 P; public float R, Ph, Vy; }
        private struct Vent { public Vector3 P; public float Next, Gap; }

        private readonly List<Bubble> _b = new List<Bubble>(Max + 1);
        private readonly List<Vent> _vents = new List<Vent>();
        private readonly Func<float> _rand;
        private readonly float _waterLevel;
        private readonly Vector2 _surge;
        private readonly Vector4[] _arr = new Vector4[Max];
        private CivParticleLayer _layer;

        public int Count => _b.Count;

        public CoralBubbles(BiomeContext ctx, Func<float> rand, float waterLevel, Vector2 surge)
        {
            _rand = rand;
            _waterLevel = waterLevel;
            _surge = surge;
            var v = ctx.Data != null ? ctx.Data.Floats(VentsEntry) : null;
            if (v != null)
                for (int k = 0; k + 3 < v.Length; k += 4)
                    _vents.Add(new Vent { P = new Vector3(v[k], v[k + 1], v[k + 2]), Next = 0f, Gap = v[k + 3] });
            var mat = CivParticleShaders.CreateMaterial(ShaderShortName);
            if (mat == null)
            {
                Debug.LogError("[Civilight] coral: bubble shader missing; no bubbles are drawn.");
                return;
            }
            _layer = CivParticleLayer.Create(ctx, "coral-bubbles", mat, 0, 0);
            mat.renderQueue = Queue;   // the particle default is 3100; the web draws bubbles in the opaque hook
            _layer.BoundsSize = 8f;
        }

        /// <summary>emit(p, n, spread, rMin, rMax) (coral-reef.js:1809-1814); p in engine space.</summary>
        public void Emit(Vector3 p, int n, float spread, float rMin, float rMax)
        {
            for (int i = 0; i < n; i++)
            {
                if (_b.Count >= Max) _b.RemoveAt(0);
                float x = p.x + (_rand() - 0.5f) * spread;
                float y = p.y + _rand() * spread * 0.5f;
                float z = p.z + (_rand() - 0.5f) * spread;
                float rr = _rand();
                float r = rMin + (rMax - rMin) * (rr * rr);
                float ph = _rand() * 6.28f;
                _b.Add(new Bubble { P = new Vector3(x, y, z), R = r, Ph = ph, Vy = 0f });
            }
        }

        /// <summary>stepBubbles(t, dt) (coral-reef.js:1815-1828); t = the sim's accumulated time.</summary>
        public void Step(float t, float dt)
        {
            for (int i = 0; i < _vents.Count; i++)
            {
                var v = _vents[i];
                if (t > v.Next)
                {
                    Emit(v.P, 1, 0.01f, 0.006f, 0.014f);
                    v.Next = t + v.Gap * (0.6f + 0.8f * _rand());
                    _vents[i] = v;
                }
            }
            for (int i = _b.Count - 1; i >= 0; i--)
            {
                var b = _b[i];
                float term = 0.18f + b.R * 18f;
                b.Vy += (term - b.Vy) * Mathf.Min(1f, dt * 3f);
                b.P.y += b.Vy * dt;
                b.P.x += Mathf.Sin(t * 5f + b.Ph) * b.R * 1.2f * dt * 10f + _surge.x * 0.02f * dt;
                b.P.z += Mathf.Cos(t * 4.3f + b.Ph) * b.R * 1.2f * dt * 10f + _surge.y * 0.02f * dt;
                if (b.P.y > _waterLevel - 0.02f - b.R) _b.RemoveAt(i);
                else _b[i] = b;
            }
        }

        /// <summary>Writes the 160-entry array and the instance count (call once per frame after the steps).</summary>
        public void Upload()
        {
            if (_layer == null) return;
            int n = _b.Count;
            for (int i = 0; i < Max; i++)
                _arr[i] = i < n ? new Vector4(_b[i].P.x, _b[i].P.y, _b[i].P.z, _b[i].R) : Vector4.zero;
            _layer.SetVectorArray("_Bub", _arr);
            _layer.Count = n;
        }

        public void Dispose()
        {
            if (_layer != null) UnityEngine.Object.Destroy(_layer.gameObject);
            _layer = null;
            _b.Clear();
        }
    }
}
