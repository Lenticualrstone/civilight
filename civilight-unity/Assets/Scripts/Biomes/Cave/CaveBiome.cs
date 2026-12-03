using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Scripting;
using global::Civilight.Unity.Civilight.Core;
using global::Civilight.Unity.Civilight.Shared.Crystal;
using global::Civilight.Unity.Civilight.Shared.Particles;
using global::Civilight.Unity.Civilight.Shared.Pick;

namespace Civilight.Unity.Biomes.Cave
{
    /// <summary>
    /// 크리스탈 동굴 (scenes/crystal-cave.js createCrystalCave). The glb holds the floor plane and the custom draws captured
    /// from the hooks; this script re-creates every custom pass with its own shader, in the web hook order:
    ///   onOpaque       rock (Civilight/Cave/Rock, queue 2000, mesh built from the sidecar because the capture drops the
    ///                  rock's 'a' attribute) - also the onShadow caster through its CivShadow pass (map A, scene.shadow.fit);
    ///                  crystal depth prepass (CrystalSet, queue 2400)
    ///   onTransparent  crystals (CrystalSet shade, 3100), pool (Civilight/Cave/Pool, 3110), beam (Civilight/Cave/Beam, 3120),
    ///                  drops (Civilight/Cave/Drop, CivParticleLayer 3130), motes (Civilight/Cave/Mote, CivParticleLayer 3140)
    /// update (:2074-2092): the five glow lights breathe (pulse) and answer a passing chime ring; the chime flash light decays.
    /// Drops, ripples, motes, dust and the wet film run on _CivTime in the shaders.
    /// Tap (viewer tap-only, tapType pointerdown -> a synthesised Down): pick crystals / pools / rock like pick (:2118-2156),
    /// then chime (:2057-2069): a ring of light through the crystals, the rock crust and the motes; on a pool it also ripples.
    /// Viewer params (glow, light, beam, haze, motes, sparkle, pulse, chime, absorption, caustics, ripple, mirror,
    /// refraction) are read live; seed needs a re-extraction; drop and sound have no visual effect in the web either.
    /// </summary>
    [Preserve]
    [CivilightBiome("cave")]
    public sealed class CaveBiome : ICivilightBiome, ICivTunable
    {
        public string Id => "cave";

        public const string MaterialDir = "CivilightMaterials/Cave/";
        public const int QueueRock = 2000;
        public const int QueuePool = 3110;
        public const int QueueBeam = 3120;
        public const int OrderDrop = 30;   // CivParticleLayer.QueueBase + 30 = 3130
        public const int OrderMote = 40;   // 3140
        public const int Motes = 380;

        private const int FlashLight = 0, ShaftLight = 1, BounceLight = 2, FirstGlow = 3;

        private BiomeContext _ctx;
        private CaveData _data;
        private CaveUniforms _u;
        private CrystalSet _crystal;

        private GameObject _rockGo;
        private Mesh _rockMesh;
        private Material _rockMat, _poolMat, _beamMat;
        private CivParticleLayer _drops, _motes;
        private readonly List<Material> _owned = new List<Material>();

        private struct Glow { public CivLight L; public float Base; public float Haze; public bool Accent; }
        private readonly List<Glow> _glows = new List<Glow>();
        private CivLight _flash;
        private float _shaftBase, _bounceBase, _shaftHaze;
        private float _lightDefault = 1f, _hazeDefault = 0.2f;

        private float[] _p = new float[13];
        private bool _pInit;
        private readonly CivTuneRgb _poolBody = new CivTuneRgb();

        [Preserve]
        public CaveBiome() { }

        // ───────────────────────────── setup ─────────────────────────────

        public void Setup(BiomeContext ctx)
        {
            _ctx = ctx;
            _data = CaveData.Load(ctx.Data);
            if (_data.Block == null) Debug.LogError("[Civilight] cave: sidecar 'crystal-cave' missing (ship cave.data.bin in StreamingAssets); drips and pool mirror segments are off.");
            _u = new CaveUniforms(_data.Block);
            ReadParamDefaults(ctx);
            ReadParams();

            SetupRock(ctx);
            SetupCrystals(ctx);
            SetupCutaway();
            _u.SetKeyColors(_crystal != null ? _crystal.CrystalColor : (Vector3)_u.Cols[0], _crystal != null ? _crystal.AccentColor : (Vector3)_u.Cols[1]);
            _poolMat = BindNode(ctx, "pool", "Pool", QueuePool);
            _beamMat = BindNode(ctx, "beam", "Beam", QueueBeam);
            SetupParticles(ctx);
            SetupLights(ctx);
            ApplyUniforms();
            ApplyChime();
        }

        private void ReadParamDefaults(BiomeContext ctx)
        {
            var ps = ctx.Meta?.@params;
            if (ps == null) return;
            foreach (var p in ps)
            {
                if (p == null) continue;
                if (p.key == "light") _lightDefault = p.defaultValue;
                else if (p.key == "haze") _hazeDefault = p.defaultValue;
            }
        }

        private static Material CreateMaterial(string shortName)
        {
            var tpl = Resources.Load<Material>(MaterialDir + shortName);
            if (tpl != null && tpl.shader != null && tpl.shader.isSupported) return new Material(tpl) { name = "cave-" + shortName.ToLowerInvariant() };
            var sh = Shader.Find("Civilight/Cave/" + shortName);
            if (sh != null && sh.isSupported) return new Material(sh) { name = "cave-" + shortName.ToLowerInvariant() };
            Debug.LogError("[Civilight] cave: shader 'Civilight/Cave/" + shortName + "' is not in the build (Resources/" + MaterialDir + shortName +
                           ".mat is created by CaveShaderSetup).");
            return null;
        }

        private void SetupRock(BiomeContext ctx)
        {
            // the captured glb rock lacks the 'a' channel (wet, druse, visibility, flow): never draw it, never cast with it
            var glbRock = ctx.Find("rock") ?? ctx.Find("custom:rock");
            if (glbRock != null) glbRock.gameObject.SetActive(false);

            _rockMesh = CaveData.BuildRockMesh(ctx.Data, out var err);
            if (_rockMesh == null)
            {
                Debug.LogError("[Civilight] cave: rock not built (" + err + "); re-run the extractor with adapters/cave.mjs.");
                return;
            }
            _rockMat = CreateMaterial("Rock");
            if (_rockMat == null) return;
            _rockMat.renderQueue = QueueRock;
            _owned.Add(_rockMat);

            _rockGo = new GameObject("cave-rock");
            _rockGo.layer = ctx.Layer;
            _rockGo.transform.SetParent(ctx.Root, false);
            _rockGo.AddComponent<MeshFilter>().sharedMesh = _rockMesh;
            var r = _rockGo.AddComponent<MeshRenderer>();
            r.sharedMaterial = _rockMat;
            CivilightMaterialBinder.ConfigureRenderer(r);
        }

        private void SetupCrystals(BiomeContext ctx)
        {
            _crystal = CrystalSet.Create(ctx, CrystalKind.Cave, new CrystalOptions
            {
                Glow = _p[0], Pulse = _p[1], Chime = _p[2], Sparkle = _p[3], Refraction = _p[10],
                DepthPrepass = true,
            });
            if (_crystal == null) Debug.LogError("[Civilight] cave: crystals unavailable (custom:crystal node or Civilight/Crystal missing).");
        }

        private Material BindNode(BiomeContext ctx, string key, string shader, int queue)
        {
            var node = ctx.Find(key) ?? ctx.Find("custom:" + key);
            if (node == null)
            {
                Debug.LogError("[Civilight] cave: glb node custom:" + key + " missing.");
                return null;
            }
            var r = node.GetComponent<Renderer>();
            if (r == null) r = node.GetComponentInChildren<Renderer>(true);
            var m = CreateMaterial(shader);
            if (r == null || m == null)
            {
                if (m != null) UnityEngine.Object.Destroy(m);
                return null;
            }
            m.renderQueue = queue;
            _owned.Add(m);
            r.sharedMaterial = m;
            CivilightMaterialBinder.ConfigureRenderer(r);
            r.enabled = true;
            node.gameObject.SetActive(true);   // the loader hides custom nodes with standIn = hide
            return m;
        }

        private void SetupParticles(BiomeContext ctx)
        {
            var dm = CreateMaterial("Drop");
            if (dm != null) _drops = CivParticleLayer.Create(ctx, "cave-drop", dm, _u.DripCount, OrderDrop);
            var mm = CreateMaterial("Mote");
            if (mm != null) _motes = CivParticleLayer.Create(ctx, "cave-mote", mm, Motes, OrderMote);
        }

        private void SetupLights(BiomeContext ctx)
        {
            var L = ctx.Lights;
            if (L == null) return;
            // createCrystalCave order: flash, shaft (line), bounce, then the glow lights (beams with li, cluster, pockets with li)
            if (L.Count > FlashLight) { _flash = L[FlashLight]; _flash.Intensity = 0f; }
            if (L.Count > ShaftLight) { _shaftBase = L[ShaftLight].Intensity / Mathf.Max(_lightDefault, 1e-4f); _shaftHaze = L[ShaftLight].Haze / Mathf.Max(_hazeDefault, 1e-4f); }
            if (L.Count > BounceLight) _bounceBase = L[BounceLight].Intensity / Mathf.Max(_lightDefault, 1e-4f);
            var accent = _crystal != null ? _crystal.AccentColor : (Vector3)_u.Cols[1];
            var accentLight = Vector3.Lerp(SrgbOf(accent), Vector3.one, 0.45f);
            for (int i = FirstGlow; i < L.Count; i++)
            {
                var l = L[i];
                // pocket glows are mixHex(accent, white, 0.45) (sRGB mix), the others the crystal colour
                bool isAccent = Vector3.Distance(l.Color, LinearOf(accentLight)) < 0.02f;
                _glows.Add(new Glow
                {
                    L = l,
                    Base = l.Intensity / Mathf.Max(_lightDefault, 1e-4f),
                    Haze = l.Haze / Mathf.Max(_hazeDefault, 1e-4f),
                    Accent = isAccent,
                });
            }
        }

        // ───────────────────────────── params / uniforms ─────────────────────────────

        private bool ReadParams()
        {
            var c = _ctx;
            float[] p =
            {
                c.Param("glow", 1f), c.Param("pulse", 0.06f), c.Param("chime", 1f), c.Param("sparkle", 1f),
                c.Param("beam", 1f), c.Param("motes", 1f), c.Param("absorption", 1.6f), c.Param("caustics", 1f),
                c.Param("ripple", 1f), c.Param("mirror", 1f), c.Param("refraction", 1f), c.Param("light", 1f), c.Param("haze", 0.2f),
            };
            bool changed = !_pInit;
            for (int i = 0; i < p.Length; i++) if (p[i] != _p[i]) changed = true;
            _p = p;
            _pInit = true;
            if (changed) _u.SetParams(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8], p[9], p[10]);
            return changed;
        }

        private void ApplyUniforms()
        {
            _u.ApplyTo(_rockMat);
            _u.ApplyTo(_poolMat);
            _u.ApplyTo(_beamMat);
            if (_drops != null) _u.ApplyTo(_drops.Material);
            if (_motes != null) _u.ApplyTo(_motes.Material);
            if (_crystal != null && _crystal.ShadeMaterial != null)
                _crystal.ShadeMaterial.SetVector("_CrP", new Vector4(_p[0], _p[1], _p[3], _p[10]));
            ApplyEngineToWorld();
        }

        private void ApplyEngineToWorld()
        {
            var e2w = EngineSpace.EngineToWorld(_ctx.Root);
            CaveUniforms.SetEngineToWorld(_rockMat, e2w);
            CaveUniforms.SetEngineToWorld(_poolMat, e2w);
            CaveUniforms.SetEngineToWorld(_beamMat, e2w);
        }

        /// <summary>Ring state of the crystals into the rock, pool and motes (they ring together, like the shared CvU).</summary>
        private void ApplyChime()
        {
            if (_crystal == null) return;
            foreach (var m in new[] { _rockMat, _poolMat, _motes != null ? _motes.Material : null })
            {
                if (m == null) continue;
                _crystal.ApplyChimeTo(m);
                _u.ApplyChimeStrength(m);
            }
        }

        /// <summary>
        /// Tune water = the pool's colour kept after 1 unit of water (CvU water rgb; the absorption scale in w is the
        /// viewer param). The block is shared by the cave materials, as on the web.
        /// </summary>
        public void ApplyTune(BiomeTune tune)
        {
            if (_u == null) return;
            if (_poolBody.Apply(ref _u.Water, tune != null ? tune.Water : null)) ApplyUniforms();
        }

        // ───────────────────────────── per frame ─────────────────────────────

        public void Tick(float t, float dt)
        {
            if (_ctx == null) return;
            if (ReadParams())
            {
                ApplyUniforms();
                ApplyChime();
            }
            else
            {
                ApplyEngineToWorld();
            }
            if (_drops != null) _drops.Count = _u.DripCount;

            float lightK = _p[11], hazeK = _p[12], pulseAmp = _p[1];
            var L = _ctx.Lights;
            if (L != null)
            {
                if (L.Count > ShaftLight) { L[ShaftLight].Intensity = _shaftBase * lightK; L[ShaftLight].Haze = _shaftHaze * hazeK; }
                if (L.Count > BounceLight) L[BounceLight].Intensity = _bounceBase * lightK;
            }
            // breathing glows + the chime answer (update :2077-2085)
            for (int i = 0; i < _glows.Count; i++)
            {
                var g = _glows[i];
                float boost = _crystal != null ? _crystal.LightBoost(g.L.Position, t) : 0f;
                g.L.Intensity = g.Base * lightK * (1f + pulseAmp * Mathf.Sin(t * 0.6f + i * 1.9f) + boost);
                g.L.Haze = g.Haze * hazeK;
            }
            // flash (:2086-2089)
            if (_flash != null) _flash.Intensity = _crystal != null ? _crystal.FlashIntensity(t) : 0f;
        }

        // ───────────────────────────── tap ─────────────────────────────

        public bool OnPointer(in CivPointer e)
        {
            // tap-only biome: the router synthesises a single Down (tapType pointerdown) or Tap on a quick still release
            if (e.Kind != CivPointerKind.Down && e.Kind != CivPointerKind.Tap) return false;
            if (_ctx == null || _data == null) return false;
            var ray = CivRay.FromPointer(e, _ctx.Root);
            var d = _data;
            bool got = CivPickShapes.CrystalCave(ray, d.Picks, d.Base, 1.15f, 2.3f,
                d.HasField ? (Func<float, float, float, float>)((x, y, z) => CutAmount(x, y + d.Base, z) > 0.5f ? 1f : d.FieldAt(x, y, z)) : null,
                d.PoolLevels, d.PoolDn,
                d.HasFloor ? (Func<float, float, float>)d.FloorAt : (x, z) => float.NegativeInfinity,
                out var hit);
            if (!got) return false;

            Vector3? tint = null;
            if (_crystal != null)
            {
                if (hit.Kind == PickKind.Sphere) tint = hit.Key == 1 ? _crystal.AccentColor : _crystal.CrystalColor;
                else if (hit.Kind == PickKind.Segment) tint = _crystal.CrystalColor;
            }
            Chime(hit.P, tint);
            return true;
        }

        /// <summary>crystal-cave.js chime(pt, tintHex): ring + flash light at the point (engine space).</summary>
        public void Chime(Vector3 pointEngine, Vector3? tintLinear = null)
        {
            if (_crystal == null) return;
            float t = CivilightClock.Time;
            _crystal.Chime(pointEngine, t, tintLinear);
            if (_flash != null)
            {
                _flash.Position = pointEngine + new Vector3(0f, 0.06f, 0f);
                _flash.Color = tintLinear ?? _crystal.CrystalColor;
            }
            ApplyChime();
        }

        /// <summary>setCrystalColor(main, accent?) with linear colours.</summary>
        public void SetCrystalColor(Vector3? mainLinear, Vector3? accentLinear = null)
        {
            if (_crystal == null) return;
            _crystal.SetKeyColors(mainLinear, accentLinear);
            _crystal.ShadeMaterial?.SetVector("_CrP", new Vector4(_p[0], _p[1], _p[3], _p[10]));
            _u.SetKeyColors(_crystal.CrystalColor, _crystal.AccentColor);
            var accentLight = LinearOf(Vector3.Lerp(SrgbOf(_crystal.AccentColor), Vector3.one, 0.45f));
            foreach (var g in _glows) g.L.Color = g.Accent ? accentLight : _crystal.CrystalColor;
            ApplyUniforms();
        }

        private static Vector3 SrgbOf(Vector3 lin) => new Vector3(LinToSrgb(lin.x), LinToSrgb(lin.y), LinToSrgb(lin.z));
        private static Vector3 LinearOf(Vector3 srgb) => new Vector3(CivColor.SrgbToLinear(srgb.x), CivColor.SrgbToLinear(srgb.y), CivColor.SrgbToLinear(srgb.z));
        private static float LinToSrgb(float c)
        {
            c = Mathf.Clamp01(c);
            return c <= 0.0031308f ? c * 12.92f : 1.055f * Mathf.Pow(c, 1f / 2.4f) - 0.055f;
        }

        // ───────────────────────────── wall cutaway (Unity only) ─────────────────────────────
        // The −x and −z walls (≈0.31 thick inside the 1.15 half cube) hide the room when the camera orbits behind them.
        // Per camera, the wall rock and wall crystals on the camera's side dissolve (Core/Cutaway.hlsl); the floor below
        // CutY0 and every far wall stay, shadows keep the full wall. Off while the camera looks in through the open sides.

        private static readonly int CutAId = Shader.PropertyToID("_CivCutA");
        private static readonly int CutBId = Shader.PropertyToID("_CivCutB");
        private const float CutD0 = 0.70f, CutD1 = 0.85f;      // along the camera direction from the room centre
        private const float CutY0 = 0.40f, CutY1 = 0.55f;      // above the cube bottom: keep the floor and a low lip
        private bool _cutHooked;
        private Vector2 _cutDir;
        private float _cutK;

        private void SetupCutaway()
        {
            if (_crystal != null)
            {
                _crystal.ShadeMaterial?.SetFloat("_CivCutOn", 1f);
                _crystal.DepthMaterial?.SetFloat("_CivCutOn", 1f);
            }
            RenderPipelineManager.beginCameraRendering += OnBeginCameraCut;
            _cutHooked = true;
        }

        private void OnBeginCameraCut(ScriptableRenderContext rc, Camera cam)
        {
            if (cam == null || _ctx == null || _data == null) return;
            var frame = _ctx.Frame;
            if (frame != null && CivilightFrame.For(cam) != frame) return;   // another biome's camera: leave its globals alone
            Vector3 eye = EngineSpace.WorldToEngine(_ctx.Root).MultiplyPoint3x4(cam.transform.position);
            var dir = new Vector2(eye.x, eye.z);
            float len = dir.magnitude;
            dir = len > 1e-4f ? dir / len : Vector2.zero;
            // 0 while the camera is on the open +x / +z sides (the web view), 1 once it is well behind a wall
            float k = Mathf.Clamp01((Mathf.Max(-dir.x, -dir.y) - 0.15f) * 4f);
            _cutDir = dir;
            _cutK = k;
            Shader.SetGlobalVector(CutAId, new Vector4(dir.x, dir.y, k, 0f));
            Shader.SetGlobalVector(CutBId, new Vector4(CutD0, CutD1, _data.Base + CutY0, _data.Base + CutY1));
        }

        /// <summary>C# twin of CivCutAmount (engine space): taps pass through wall rock that is cut away.</summary>
        private float CutAmount(float x, float y, float z)
        {
            if (_cutK <= 0f) return 0f;
            float d = x * _cutDir.x + z * _cutDir.y;
            return _cutK * Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(CutD0, CutD1, d))
                         * Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(_data.Base + CutY0, _data.Base + CutY1, y));
        }

        // ───────────────────────────── dispose ─────────────────────────────

        public void Dispose()
        {
            if (_cutHooked) RenderPipelineManager.beginCameraRendering -= OnBeginCameraCut;
            _cutHooked = false;
            Shader.SetGlobalVector(CutAId, Vector4.zero);
            _crystal?.Dispose();
            _crystal = null;
            if (_drops != null) UnityEngine.Object.Destroy(_drops.gameObject);
            if (_motes != null) UnityEngine.Object.Destroy(_motes.gameObject);
            _drops = null;
            _motes = null;
            if (_rockGo != null) UnityEngine.Object.Destroy(_rockGo);
            if (_rockMesh != null) UnityEngine.Object.Destroy(_rockMesh);
            _rockGo = null;
            _rockMesh = null;
            foreach (var m in _owned) if (m != null) UnityEngine.Object.Destroy(m);
            _owned.Clear();
            _rockMat = _poolMat = _beamMat = null;
            _glows.Clear();
            _flash = null;
            _ctx = null;
        }
    }
}
