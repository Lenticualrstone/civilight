using System;
using System.Collections.Generic;
using Civilight.Unity.Civilight.Core;
using UnityEngine;
using UnityEngine.Rendering;

namespace Civilight.Unity.Civilight.Shared.Boids
{
    /// <summary>Which web fragment shader the Civilight/Fish material runs.</summary>
    public enum FishStyle
    {
        /// <summary>aquarium.js fs_fish: silver belly, neon stripe, warm lower rear.</summary>
        Aquarium = 0,
        /// <summary>coral-reef.js fs_fish: species 0 chromis / anthias, 1 blue tang, 2 angelfish, 3 parrotfish, 4 clownfish.</summary>
        Coral = 1,
        /// <summary>alien-ocean.js fs_fish: species 0 kite, 1 bulb, 2 dart, 3 veil drifter, 4 abyss drifter (+ glow / tap pulses).</summary>
        Alien = 2,
        /// <summary>ruins.js FISH_WGSL: counter-shaded, species 0 / 1 / 2 marks.</summary>
        Ruins = 3,
    }

    /// <summary>
    /// Draws a <see cref="FishSim"/>'s fish with Graphics.RenderMeshInstanced and Civilight/Fish (the tail-wiggle
    /// vertex shader of the web scenes, Civilight lighting / shadow-receive / fog includes). One instanced draw per mesh
    /// slot (alien: one per species range, each with its own arrays starting at instance 0).
    ///
    /// Per-fish data goes as instanced properties (MaterialPropertyBlock vector arrays _FishP/_FishD/_FishC/_FishE),
    /// the instance matrices are identity. Fish never cast shadows in the web scenes (no onShadow entry), so there is
    /// no CivShadow pass and shadowCastingMode is Off; they do receive the Civilight shadow maps.
    ///
    /// The material must come from a template with enableInstancing = true that references the Civilight/Fish shader
    /// (Resources/CivilightMaterials/Fish, see report), otherwise the instancing variant is not in the build.
    /// </summary>
    public sealed class FishRenderer : IDisposable
    {
        public const int Capacity = 128;
        public const string ResourceName = "CivilightMaterials/Fish";
        public const string ShaderName = "Civilight/Fish";

        private static readonly int StyleId = Shader.PropertyToID("_FishStyle");
        private static readonly int TailId = Shader.PropertyToID("_FishTail");
        private static readonly int AccentId = Shader.PropertyToID("_FishAccent");
        private static readonly int GlowId = Shader.PropertyToID("_FishGlow");
        private static readonly int PulseColId = Shader.PropertyToID("_FishPulseCol");
        private static readonly int PulseId = Shader.PropertyToID("_FishPulse");
        private static readonly int ToWorldId = Shader.PropertyToID("_FishToWorld");
        private static readonly int PId = Shader.PropertyToID("_FishP");
        private static readonly int DId = Shader.PropertyToID("_FishD");
        private static readonly int CId = Shader.PropertyToID("_FishC");
        private static readonly int EId = Shader.PropertyToID("_FishE");

        private static Matrix4x4[] _identity;

        private sealed class Slot
        {
            public Mesh Mesh;
            public readonly MaterialPropertyBlock Props = new MaterialPropertyBlock();
            public readonly Vector4[] P = new Vector4[Capacity], D = new Vector4[Capacity], C = new Vector4[Capacity], E = new Vector4[Capacity];
        }

        private readonly Material _material;
        private readonly bool _ownsMaterial;
        private readonly Transform _root;
        private readonly int _layer;
        private readonly Slot[] _slots;
        private readonly bool _ownsMeshes;
        private readonly int[] _speciesToMesh;
        private readonly Vector4[] _pulses = new Vector4[4];
        private bool _disposed;

        /// <summary>Engine-space box that contains every fish (for the world bounds; default: the 2.3 cube).</summary>
        public Vector3 BoundsCenterEngine = new Vector3(0f, 1.2f, 0f);
        public Vector3 BoundsHalfSizeEngine = new Vector3(1.7f, 1.7f, 1.7f);

        /// <summary>Tail wiggle amplitude (misc.y; 0.07 in every scene).</summary>
        public float TailWiggle = 0.07f;

        /// <summary>
        /// Standard construction: the style's own meshes (<see cref="FishMeshes"/>), the Civilight/Fish material cloned
        /// from <paramref name="template"/> (Resources/CivilightMaterials/Fish; null = Shader.Find fallback).
        /// </summary>
        /// <param name="root">The biome root (BiomeContext.Root): engine space is relative to it.</param>
        /// <param name="layer">BiomeContext.Layer.</param>
        public static FishRenderer Create(FishStyle style, Transform root, int layer, Material template = null)
        {
            Mesh[] meshes;
            int[] map;
            switch (style)
            {
                case FishStyle.Alien: meshes = new[] { FishMeshes.AlienKite(), FishMeshes.AlienBulb(), FishMeshes.AlienDart(), FishMeshes.AlienDrifter() }; map = new[] { 0, 1, 2, 3, 3 }; break;
                case FishStyle.Coral: meshes = new[] { FishMeshes.Coral() }; map = new[] { 0 }; break;
                case FishStyle.Ruins: meshes = new[] { FishMeshes.Ruins() }; map = new[] { 0 }; break;
                default: meshes = new[] { FishMeshes.Aquarium() }; map = new[] { 0 }; break;
            }
            return new FishRenderer(style, root, layer, meshes, map, true, template);
        }

        /// <param name="meshes">Meshes built by <see cref="FishMeshes"/> (engine space, not mirrored).</param>
        /// <param name="speciesToMesh">species index -> index into <paramref name="meshes"/> (species beyond the array use the last entry).</param>
        public FishRenderer(FishStyle style, Transform root, int layer, Mesh[] meshes, int[] speciesToMesh, bool ownsMeshes, Material template = null)
        {
            _root = root;
            _layer = layer;
            _ownsMeshes = ownsMeshes;
            _speciesToMesh = speciesToMesh != null && speciesToMesh.Length > 0 ? speciesToMesh : new[] { 0 };
            if (template == null) template = Resources.Load<Material>(ResourceName);
            if (template != null) _material = new Material(template);
            else
            {
                var sh = Shader.Find(ShaderName);
                _material = sh != null ? new Material(sh) : null;
                if (_material == null) Debug.LogError("[Civilight] Civilight/Fish shader not found (add Resources/CivilightMaterials/Fish).");
            }
            _ownsMaterial = true;
            if (_material != null)
            {
                _material.name = "CivFish_" + style;
                _material.enableInstancing = true;
                _material.renderQueue = (int)RenderQueue.Geometry;   // opaque: lands in the opaque / depth copies the water reads
                _material.SetFloat(StyleId, (float)(int)style);
                _material.SetFloat(TailId, TailWiggle);
            }
            _slots = new Slot[meshes.Length];
            for (int i = 0; i < meshes.Length; i++) _slots[i] = new Slot { Mesh = meshes[i] };
            for (int i = 0; i < _pulses.Length; i++) _pulses[i] = new Vector4(0f, 0f, 0f, -1f);
        }

        public Material Material => _material;

        /// <summary>aquarium: palette.accent (linear), the lower-rear colour of the fish.</summary>
        public void SetAccent(Vector3 linear)
        {
            if (_material != null) _material.SetVector(AccentId, new Vector4(linear.x, linear.y, linear.z, 0f));
        }

        /// <summary>
        /// alien: AL.glw / AL.pcol. glow = K.glow * glowK, pulseStrength = K.pulse, pulseColor = linear(K.pulseCol),
        /// pulseSpeed = PULSE_SPEED (0.5).
        /// </summary>
        public void SetAlienGlow(float glow, float pulseStrength, Vector3 pulseColor, float pulseSpeed)
        {
            if (_material == null) return;
            _material.SetVector(GlowId, new Vector4(glow, 0f, 0f, pulseStrength));
            _material.SetVector(PulseColId, new Vector4(pulseColor.x, pulseColor.y, pulseColor.z, pulseSpeed));
        }

        /// <summary>
        /// alien: AL.pulse (up to 4; xyz centre in engine space, w = age in seconds, &lt; 0 = off). The array is
        /// copied; missing entries are switched off.
        /// </summary>
        public void SetAlienPulses(IReadOnlyList<Vector4> pulses)
        {
            for (int i = 0; i < 4; i++) _pulses[i] = pulses != null && i < pulses.Count ? pulses[i] : new Vector4(0f, 0f, 0f, -1f);
        }

        private static Matrix4x4[] Identity()
        {
            if (_identity == null)
            {
                _identity = new Matrix4x4[Capacity];
                for (int i = 0; i < Capacity; i++) _identity[i] = Matrix4x4.identity;
            }
            return _identity;
        }

        /// <summary>
        /// Writes the instance data of <paramref name="fish"/> and issues the instanced draws. Call every frame after
        /// the sim's Update. <paramref name="yOffsetEngine"/> is added to every fish y (ruins: sim is block-local, pass
        /// the block base = RUINS_DIMS.base; the other scenes pass 0).
        /// </summary>
        public void Draw(IReadOnlyList<FishAgent> fish, float yOffsetEngine = 0f)
        {
            if (_disposed || _material == null || fish == null || _root == null) return;
            var e2w = EngineSpace.EngineToWorld(_root);
            // world bounds of the engine-space box (the default zero box would cull every fish)
            Vector3 c = BoundsCenterEngine, h = BoundsHalfSizeEngine;
            Vector3 mn = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue), mx = new Vector3(float.MinValue, float.MinValue, float.MinValue);
            for (int i = 0; i < 8; i++)
            {
                Vector3 corner = new Vector3(c.x + ((i & 1) != 0 ? h.x : -h.x), c.y + ((i & 2) != 0 ? h.y : -h.y), c.z + ((i & 4) != 0 ? h.z : -h.z));
                Vector3 w = e2w.MultiplyPoint3x4(corner);
                mn = Vector3.Min(mn, w); mx = Vector3.Max(mx, w);
            }
            var bounds = new Bounds((mn + mx) * 0.5f, mx - mn);

            _material.SetFloat(TailId, TailWiggle);

            for (int s = 0; s < _slots.Length; s++)
            {
                var slot = _slots[s];
                int n = 0;
                for (int i = 0; i < fish.Count && n < Capacity; i++)
                {
                    var f = fish[i];
                    int sp = f.Species < 0 ? 0 : (f.Species >= _speciesToMesh.Length ? _speciesToMesh.Length - 1 : f.Species);
                    if (_speciesToMesh[sp] != s) continue;
                    // FishI: p = pos + scale | d = heading + tail phase | c = colour A * tone + species | e = colour B + body height
                    slot.P[n] = new Vector4(f.P.x, f.P.y + yOffsetEngine, f.P.z, f.S);
                    slot.D[n] = new Vector4(f.H.x, f.H.y, f.H.z, f.Ph);
                    slot.C[n] = new Vector4(f.CA.x * f.Tone, f.CA.y * f.Tone, f.CA.z * f.Tone, f.Species);
                    slot.E[n] = new Vector4(f.CB.x, f.CB.y, f.CB.z, f.Hgt);
                    n++;
                }
                if (n == 0 || slot.Mesh == null) continue;
                slot.Props.Clear();
                slot.Props.SetMatrix(ToWorldId, e2w);
                slot.Props.SetVectorArray(PId, slot.P);
                slot.Props.SetVectorArray(DId, slot.D);
                slot.Props.SetVectorArray(CId, slot.C);
                slot.Props.SetVectorArray(EId, slot.E);
                slot.Props.SetVectorArray(PulseId, _pulses);
                var rp = new RenderParams(_material)
                {
                    layer = _layer,
                    worldBounds = bounds,
                    shadowCastingMode = ShadowCastingMode.Off,
                    receiveShadows = false,
                    lightProbeUsage = LightProbeUsage.Off,
                    reflectionProbeUsage = ReflectionProbeUsage.Off,
                    motionVectorMode = MotionVectorGenerationMode.ForceNoMotion,
                    matProps = slot.Props,
                };
                Graphics.RenderMeshInstanced(rp, slot.Mesh, 0, Identity(), n, 0);
            }
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            if (_ownsMaterial && _material != null) UnityEngine.Object.Destroy(_material);
            if (_ownsMeshes)
            {
                var seen = new HashSet<Mesh>();
                foreach (var s in _slots)
                    if (s.Mesh != null && seen.Add(s.Mesh)) UnityEngine.Object.Destroy(s.Mesh);
            }
        }
    }
}
