using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Civilight.Shared.Particles
{
    /// <summary>
    /// One stateless GPU particle draw (spec 2.1 C-Particles): <c>Graphics.RenderPrimitives(Triangles, 6, count)</c> of a
    /// Civilight particle material, every frame, for the biome it belongs to. This is the web's
    /// <c>pass.draw(6, count)</c> inside <c>scene.onTransparent</c>.
    ///
    /// Lives on a child GameObject of the biome root (so it dies with the biome and is inactive when the stage is):
    ///  * the GameObject layer is the biome's layer, so only the cameras that render that biome's slot draw it
    ///    (RenderParams.layer is matched against each camera's culling mask);
    ///  * world bounds are a box around the biome root (stages are ~40 m apart; the web's boxes are ~2.3 units), because
    ///    RenderPrimitives culls with the bounds you give it and a zero-size default would be culled away;
    ///  * <c>_CivParticleE2W</c> (engine space to Unity world of this root) is set on the property block every frame, so the
    ///    HLSL runs in engine space like the rest of the port (EngineSpace.cs, spec 1.1);
    ///  * the material render queue is 3100 + <see cref="Order"/>: after every transmissive item (3000..3099, sorted per
    ///    camera by BiomeRuntime), like the web where onTransparent runs after the transmissive items. Layers of one biome
    ///    are drawn in ascending <see cref="Order"/> (the web hook order); the Haze feature draws after all of them.
    ///
    /// Time comes from the global <c>_CivTime</c> (CivilightClock), the camera from the frame globals CivilightFrame sets in
    /// beginCameraRendering, so nothing here is per camera.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class CivParticleLayer : MonoBehaviour
    {
        /// <summary>First render queue of particle layers (transmissive items use 3000..3099).</summary>
        public const int QueueBase = 3100;

        private static readonly int E2WId = Shader.PropertyToID("_CivParticleE2W");

        /// <summary>The draw's material (owned: destroyed with the layer).</summary>
        public Material Material { get; private set; }
        /// <summary>Per-draw values (vectors, arrays, textures). Fill with the Set* helpers.</summary>
        public MaterialPropertyBlock Props { get; private set; }
        /// <summary>Instances drawn (6 vertices each). 0 draws nothing.</summary>
        public int Count;
        /// <summary>Edge length of the culling box around the biome root (Unity world units).</summary>
        public float BoundsSize = 16f;
        /// <summary>The biome root whose engine space the particles live in.</summary>
        public Transform Root { get; private set; }

        private int _order;
        private readonly List<UnityEngine.Object> _owned = new List<UnityEngine.Object>();
        private RenderParams _rp;
        private bool _ready;

        /// <summary>Draw order inside the biome (web onTransparent hook order); also sets the material queue.</summary>
        public int Order
        {
            get => _order;
            set
            {
                _order = Mathf.Clamp(value, 0, 800);
                if (Material != null) Material.renderQueue = QueueBase + _order;
            }
        }

        /// <summary>
        /// Creates a layer under the biome root of <paramref name="ctx"/>. The layer takes ownership of
        /// <paramref name="material"/> (create it with <see cref="CivParticleShaders.CreateMaterial"/>).
        /// </summary>
        public static CivParticleLayer Create(BiomeContext ctx, string name, Material material, int count, int order = 0)
        {
            return Create(ctx.Root, ctx.Layer, name, material, count, order);
        }

        /// <summary>Same, with an explicit root and GameObject layer.</summary>
        public static CivParticleLayer Create(Transform root, int layer, string name, Material material, int count, int order = 0)
        {
            var go = new GameObject("civ-particles:" + name);
            if (root != null) go.transform.SetParent(root, false);
            go.layer = layer;
            var l = go.AddComponent<CivParticleLayer>();
            l.Root = root;
            l.Material = material;
            l.Props = new MaterialPropertyBlock();
            l.Count = count;
            l.Order = order;
            return l;
        }

        /// <summary>Destroy <paramref name="o"/> (texture, material) when this layer is destroyed.</summary>
        public T Own<T>(T o) where T : UnityEngine.Object
        {
            if (o != null) _owned.Add(o);
            return o;
        }

        public void SetFloat(string name, float v) => Props.SetFloat(name, v);
        public void SetVector(string name, Vector4 v) => Props.SetVector(name, v);
        public void SetVector(string name, float x, float y, float z, float w) => Props.SetVector(name, new Vector4(x, y, z, w));
        public void SetVectorArray(string name, Vector4[] v) => Props.SetVectorArray(name, v);
        public void SetTexture(string name, Texture t) => Props.SetTexture(name, t);

        private void LateUpdate() => Draw();

        /// <summary>Submits the draw (called every frame by LateUpdate; safe to call manually after changing values).</summary>
        public void Draw()
        {
            if (Material == null || Count <= 0 || !isActiveAndEnabled) return;
            Transform root = Root != null ? Root : transform;
            Props.SetMatrix(E2WId, EngineSpace.EngineToWorld(Root));
            if (!_ready)
            {
                _rp = new RenderParams(Material)
                {
                    shadowCastingMode = ShadowCastingMode.Off,
                    receiveShadows = false,
                    lightProbeUsage = LightProbeUsage.Off,
                    reflectionProbeUsage = ReflectionProbeUsage.Off,
                    motionVectorMode = MotionVectorGenerationMode.ForceNoMotion,
                };
                _ready = true;
            }
            _rp.material = Material;
            _rp.matProps = Props;
            _rp.layer = gameObject.layer;
            _rp.worldBounds = new Bounds(root.position, new Vector3(BoundsSize, BoundsSize, BoundsSize));
            Graphics.RenderPrimitives(in _rp, MeshTopology.Triangles, 6, Count);
        }

        private void OnDestroy()
        {
            foreach (var o in _owned) if (o != null) Destroy(o);
            _owned.Clear();
            if (Material != null) Destroy(Material);
            Material = null;
        }
    }

    /// <summary>Loads the particle materials (Resources template first so the shaders ship in the player, Shader.Find as fallback).</summary>
    public static class CivParticleShaders
    {
        public const string SandWind = "SandWind";
        public const string Canopy = "CanopyParticles";
        public const string Ruins = "RuinsParticles";
        public const string Generic = "Generic";

        /// <summary>Resources folder of the templates (created by CivParticleShaderSetup in the editor).</summary>
        public const string ResourcesDir = "CivilightMaterials/Particles/";

        /// <summary>A fresh material instance of Civilight/Particles/&lt;shortName&gt;, or null (error logged).</summary>
        public static Material CreateMaterial(string shortName)
        {
            var tpl = Resources.Load<Material>(ResourcesDir + shortName);
            if (tpl != null) return new Material(tpl) { name = "civ-particles-" + shortName };
            var sh = Shader.Find("Civilight/Particles/" + shortName);
            if (sh == null)
            {
                Debug.LogError("[Civilight] Particle shader 'Civilight/Particles/" + shortName + "' not found (compile error, or not in the build: run Civilight > Particles > Create shader materials).");
                return null;
            }
            return new Material(sh) { name = "civ-particles-" + shortName };
        }

        /// <summary>Uploads a float array as an RGBAFloat / RGFloat / RFloat data texture (Point, Clamp, linear, no mips).</summary>
        public static Texture2D CreateFloatTexture(string name, int width, int height, int channels, float[] data)
        {
            TextureFormat fmt = channels == 4 ? TextureFormat.RGBAFloat : channels == 2 ? TextureFormat.RGFloat : TextureFormat.RFloat;
            var tex = new Texture2D(width, height, fmt, false, true)
            {
                name = name,
                filterMode = FilterMode.Point,
                wrapMode = TextureWrapMode.Clamp,
                anisoLevel = 0,
            };
            tex.SetPixelData(data, 0);
            tex.Apply(false, true);
            return tex;
        }
    }
}
