using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using Civilight.Unity.Bridge;
using Civilight.Unity.Civilight.Core;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace Civilight.Unity.Core
{
    [Serializable]
    public sealed class BridgeCommand
    {
        // "setHero" | "clearHero" | "setGridSlots" | "setBackground" | "clearBackground"
        // | "requestSnapshot" | "pointer" | "deviceTilt" | "setPaused" | "clear" | "setTune"
        public string type;
        public string biomeId;
        public string outputPath;
        public int size = 256;
        public bool paused;
        // "pointer": pointerKind "down" | "move" | "up" | "cancel", one message per raw Android pointer event.
        //   x, y = pixels relative to the hero box (top-left origin, y down); boxW, boxH = hero box size in px;
        //   density = px per dp (the web's CSS px); tMs = Android event uptime in ms; pointerId = Android pointer id.
        // "deviceTilt": x = gamma, y = beta in degrees (DeviceOrientationEvent semantics).
        public string pointerKind;
        public int pointerId;
        public float x;
        public float y;
        public float boxW;
        public float boxH;
        public float density = 1f;
        public long tMs;
        public GridSlotDto[] slots;
        // setBackground: sky of the focused card (top/horizon/ground) crossfading to the next card's by t (0..1).
        public string topHex;
        public string horizonHex;
        public string groundHex;
        public string toTopHex;
        public string toHorizonHex;
        public string toGroundHex;
        public float t;
        // setTune: "hero" or a grid slot id.
        public string target;
        // The optional "tune" object of setHero / setTune / requestSnapshot (docs/spec/biome-tune.md). JsonUtility cannot
        // read it (free param keys, null colours), so CivilightDirector fills this from the raw text. Never null.
        [NonSerialized] public BiomeTune Tune = BiomeTune.Empty;
    }

    [Serializable]
    public sealed class GridSlotDto
    {
        public string slotId;
        public string biomeId;
        // On-screen rect in Unity viewport space (0..1, origin bottom-left), already including the card's
        // Compose scale. May extend past 0..1 for a card peeking at the screen edge; the Director crops it with
        // an off-centre projection so the block is cut, not squeezed.
        public float x;
        public float y;
        public float w;
        public float h;
        public float alpha = 1f;     // < 0.02 disables the slot camera (no per-slot fading)
        // The slot's optional "tune" object, filled by CivilightDirector from the raw text. null = no tune.
        [NonSerialized] public BiomeTune Tune;
    }

    /// <summary>
    /// Orchestrates the rendering modes on the single Unity player that sits behind the app window:
    ///   1. Hero: full-quality interactive block (60 fps)
    ///   2. Grid: one camera per on-screen card rect, non-interactive (30 fps)
    ///   3. Snapshot: offscreen PNG for list thumbnails
    /// plus the full-screen backdrop (Civilight/Backdrop), which Unity owns because nothing in the app window
    /// can draw underneath the SurfaceView. With nothing on screen it stops rendering.
    /// </summary>
    public sealed class CivilightDirector : MonoBehaviour
    {
        private const int MaxGridSlots = 6;
        private const float StageSpacing = 40f;
        private const float GridNear = 0.05f;
        private const float GridFar = 30f;

        private static readonly int ViewRectId = Shader.PropertyToID("_CivilightViewRect");
        private static readonly int TopAId = Shader.PropertyToID("_TopA");
        private static readonly int HorizonAId = Shader.PropertyToID("_HorizonA");
        private static readonly int GroundAId = Shader.PropertyToID("_GroundA");
        private static readonly int TopBId = Shader.PropertyToID("_TopB");
        private static readonly int HorizonBId = Shader.PropertyToID("_HorizonB");
        private static readonly int GroundBId = Shader.PropertyToID("_GroundB");
        private static readonly int BlendId = Shader.PropertyToID("_Blend");

        [SerializeField] private BiomeLoader loader;
        [SerializeField] private Light mainSunLight;

        // Hero
        private Camera _heroCamera;
        private CivilightOrbitCamera _heroOrbit;
        private CivilightPointerRouter _heroRouter;
        private ICivPointerTarget _heroBiome;
        private GameObject _heroStage;
        // The viewer keeps the yaw across biome switches (viewer.html: `yaw`), so the hero does too.
        private bool _hasHeroYaw;
        private float _heroYaw;
        private string _activeHeroBiome;
        private BiomeTune _heroTune = BiomeTune.Empty;
        private int _heroGen;

        // Grid
        private sealed class GridSlotRuntime
        {
            public string SlotId;
            public string BiomeId;
            public BiomeTune Tune = BiomeTune.Empty;
            public int StageIndex;
            public GameObject StageRoot;
            public Camera Camera;
            public CivilightOrbitCamera Orbit;
            public GridSlotDto Last;
        }

        private readonly Dictionary<string, GridSlotRuntime> _gridSlots = new Dictionary<string, GridSlotRuntime>();
        private readonly HashSet<int> _usedStageIndices = new HashSet<int>();
        private GridSlotDto[] _pendingSlots;
        private Dictionary<string, GridSlotDto> _latestWanted = new Dictionary<string, GridSlotDto>();
        private bool _gridBusy;
        private int _gridGen;
        // What drives sun, fog, ambient and the env backdrop: biome id + tune signature, its environment and its tune.
        private string _envKey;
        private EnvMeta _envMeta;
        private BiomeTune _envTune = BiomeTune.Empty;

        // Backdrop
        private Camera _backdropCamera;
        private MeshRenderer _backdropRenderer;
        private Material _backdropMaterial;
        private bool _backdropExplicit;
        private Color _bgTop, _bgHorizon, _bgGround;

        private bool _isPaused;

        private void Awake()
        {
            if (loader == null) loader = gameObject.AddComponent<BiomeLoader>();
            EnsureMainLight();
            EnsureHeroCamera();
            EnsureBackdrop();
            RefreshRendering();
        }

        private void OnEnable()
        {
            if (AndroidBridge.Instance != null)
                AndroidBridge.Instance.OnCommandReceived += HandleCommand;
            RenderPipelineManager.beginCameraRendering += OnBeginCameraRendering;
        }

        private void OnDisable()
        {
            if (AndroidBridge.Instance != null)
                AndroidBridge.Instance.OnCommandReceived -= HandleCommand;
            RenderPipelineManager.beginCameraRendering -= OnBeginCameraRendering;
        }

        private static void OnBeginCameraRendering(ScriptableRenderContext context, Camera cam)
        {
            // The backdrop maps each camera's local uv to whole-screen uv with this, so the sky is continuous.
            var r = cam.rect;
            Shader.SetGlobalVector(ViewRectId, cam.targetTexture != null ? new Vector4(0f, 0f, 1f, 1f) : new Vector4(r.x, r.y, r.width, r.height));
        }

        private void HandleCommand(string json)
        {
            var cmd = JsonUtility.FromJson<BridgeCommand>(json);
            if (cmd == null || string.IsNullOrEmpty(cmd.type)) return;
            AttachTunes(cmd, json);

            switch (cmd.type)
            {
                case "setHero":
                    if (!string.IsNullOrEmpty(cmd.biomeId)) _ = ShowHeroAsync(cmd.biomeId, cmd.Tune);
                    break;
                case "setTune":
                    SetTune(cmd.target, cmd.Tune);
                    break;
                case "clearHero":
                    DestroyHero();
                    RefreshRendering();
                    break;
                case "setGridSlots":
                    RequestGridSlots(cmd.slots ?? Array.Empty<GridSlotDto>());
                    break;
                case "setBackground":
                    SetBackground(cmd);
                    break;
                case "clearBackground":
                    _backdropExplicit = false;
                    RefreshRendering();
                    break;
                case "requestSnapshot":
                    _ = RenderSnapshotAsync(cmd.biomeId, cmd.outputPath, Mathf.Clamp(cmd.size, 64, 512), cmd.Tune);
                    break;
                case "pointer":
                    HandlePointer(cmd);
                    break;
                case "deviceTilt":
                    if (_heroOrbit != null && HeroActive) _heroOrbit.OnDeviceOrientation(cmd.x, cmd.y);
                    break;
                case "setPaused":
                    SetPaused(cmd.paused);
                    break;
                case "clear":
                    ClearAll();
                    break;
            }
        }

        // ───────────────────────────── Tune ─────────────────────────────

        /// <summary>
        /// Reads the "tune" objects (docs/spec/biome-tune.md) that JsonUtility skipped: the command's own (setHero,
        /// setTune, requestSnapshot) and one per grid slot, matched by array position. A command or slot without "tune"
        /// (or with "tune": null) has no tune, i.e. the prototype look.
        /// </summary>
        private static void AttachTunes(BridgeCommand cmd, string json)
        {
            cmd.Tune = BiomeTune.Empty;
            if (string.IsNullOrEmpty(json) || json.IndexOf("\"tune\"", StringComparison.Ordinal) < 0) return;
            var root = CivJson.Parse(json) as Dictionary<string, object>;
            if (root == null) return;
            if (root.TryGetValue("tune", out var own)) cmd.Tune = BiomeTune.From(own);
            if (cmd.slots == null || !root.TryGetValue("slots", out var sv) || !(sv is List<object> list)) return;
            for (int i = 0; i < cmd.slots.Length && i < list.Count; i++)
            {
                if (cmd.slots[i] == null) continue;
                if (list[i] is Dictionary<string, object> so && so.TryGetValue("tune", out var st))
                    cmd.slots[i].Tune = BiomeTune.From(st);
            }
        }

        /// <summary>setTune: live, no reload. target "hero", or a grid slot id (also one that is still loading).</summary>
        private void SetTune(string target, BiomeTune tune)
        {
            tune ??= BiomeTune.Empty;
            if (string.IsNullOrEmpty(target)) return;
            if (target == "hero")
            {
                if (HeroActive) ApplyHeroTune(tune);
                return;
            }
            // A slot that is wanted but not created yet takes the tune when its load ends (ApplyGridSlotsAsync).
            if (_latestWanted.TryGetValue(target, out var wanted) && wanted != null) wanted.Tune = tune;
            if (_gridSlots.TryGetValue(target, out var slot)) ApplySlotTune(slot, tune);
        }

        private void ApplyHeroTune(BiomeTune tune)
        {
            tune ??= BiomeTune.Empty;
            if (BiomeTune.Same(tune, _heroTune)) return;
            _heroTune = tune;
            // null while the hero is still loading: ShowHeroAsync applies _heroTune when the load ends
            var runtime = _heroStage != null ? _heroStage.GetComponentInChildren<BiomeRuntime>(true) : null;
            if (runtime != null) runtime.SetTune(tune);
            _envKey = EnvKey(_activeHeroBiome, tune);
            _envTune = tune;
            if (!_backdropExplicit) SetBackdropFromEnv(_envMeta, _envTune);
        }

        private void ApplySlotTune(GridSlotRuntime slot, BiomeTune tune)
        {
            tune ??= BiomeTune.Empty;
            if (slot == null || BiomeTune.Same(tune, slot.Tune)) return;
            slot.Tune = tune;
            var runtime = slot.StageRoot != null ? slot.StageRoot.GetComponentInChildren<BiomeRuntime>(true) : null;
            if (runtime != null) runtime.SetTune(tune);
            UpdateFocusedEnvironment();
        }

        private static string EnvKey(string biomeId, BiomeTune tune) => biomeId + "|" + (tune ?? BiomeTune.Empty).Signature;

        // ───────────────────────────── Hero ─────────────────────────────

        private async Task ShowHeroAsync(string biomeId, BiomeTune tune)
        {
            tune ??= BiomeTune.Empty;
            ClearGridSlots();
            if (_activeHeroBiome == biomeId && _heroStage != null)
            {
                ApplyHeroTune(tune);
                RefreshRendering();
                return;
            }
            DestroyHero();
            int gen = ++_heroGen;
            _heroTune = tune;

            var meta = loader.LoadMetadata(biomeId);
            ApplyEnvironment(meta);
            _envKey = EnvKey(biomeId, tune);
            _envMeta = meta.environment;
            _envTune = tune;
            if (!_backdropExplicit) SetBackdropFromEnv(_envMeta, _envTune);

            var stage = new GameObject("HeroStage");
            _heroStage = stage;
            _activeHeroBiome = biomeId;
            var camCfg = CameraConfigOf(meta.camera);
            if (_hasHeroYaw) camCfg.Yaw = _heroYaw;
            _heroOrbit.Configure(camCfg, Vector3.zero, CivilightOrbitCamera.CameraMode.Orbit);
            _heroBiome = null;
            TapFlagsOf(meta, out bool tapOnly, out string tapType);
            _heroRouter.Reset(tapOnly, tapType);
            RefreshRendering();

            var instance = await loader.InstantiateBiomeAsync(biomeId, stage.transform, 0, lowDetail: false, tune: tune);
            if (gen != _heroGen || stage == null)
            {
                if (stage != null) Destroy(stage);
                else if (instance != null) Destroy(instance);
                return;
            }
            // a setTune / setHero that came while the block was loading
            if (instance != null && !BiomeTune.Same(_heroTune, tune))
            {
                var runtime = instance.GetComponent<BiomeRuntime>();
                if (runtime != null) runtime.SetTune(_heroTune);
            }
            AndroidBridge.Instance?.SendToAndroid("OnHeroLoaded", $"{{\"biomeId\":\"{biomeId}\"}}");
        }

        private void DestroyHero()
        {
            if (_heroStage != null && _heroOrbit != null)
            {
                _hasHeroYaw = true;
                _heroYaw = _heroOrbit.Yaw;
            }
            _heroGen++;
            _heroBiome = null;
            _heroRouter?.Reset(false, null);
            if (_heroStage != null) Destroy(_heroStage);
            _heroStage = null;
            _activeHeroBiome = null;
            _heroTune = BiomeTune.Empty;
        }

        // ───────────────────────────── Grid ─────────────────────────────

        /// <summary>Latest request wins: rects of existing slots move at once; loads run one at a time.</summary>
        private void RequestGridSlots(GridSlotDto[] slots)
        {
            _latestWanted = WantedOf(slots);
            UpdateExistingRects(slots);
            _pendingSlots = slots;
            if (!_gridBusy) _ = PumpGridAsync();
        }

        private async Task PumpGridAsync()
        {
            _gridBusy = true;
            try
            {
                while (_pendingSlots != null)
                {
                    var next = _pendingSlots;
                    _pendingSlots = null;
                    await ApplyGridSlotsAsync(next);
                }
            }
            catch (Exception ex)
            {
                Debug.LogError($"[Civilight] grid update failed: {ex}");
            }
            finally
            {
                _gridBusy = false;
            }
        }

        private static Dictionary<string, GridSlotDto> WantedOf(GridSlotDto[] slots)
        {
            var wanted = new Dictionary<string, GridSlotDto>();
            foreach (var dto in slots)
            {
                if (dto == null || string.IsNullOrEmpty(dto.slotId) || string.IsNullOrEmpty(dto.biomeId)) continue;
                if (!wanted.ContainsKey(dto.slotId) && wanted.Count >= MaxGridSlots) continue;
                wanted[dto.slotId] = dto;
            }
            return wanted;
        }

        private void UpdateExistingRects(GridSlotDto[] slots)
        {
            foreach (var kv in WantedOf(slots))
            {
                if (_gridSlots.TryGetValue(kv.Key, out var slot) && slot.BiomeId == kv.Value.biomeId)
                {
                    ApplySlotViewport(slot, kv.Value);
                    ApplySlotTune(slot, kv.Value.Tune);
                }
            }
            RefreshRendering();
        }

        private async Task ApplyGridSlotsAsync(GridSlotDto[] slots)
        {
            int gen = _gridGen;
            var wanted = WantedOf(slots);
            if (wanted.Count > 0) DestroyHero();

            // Drop slots that left the screen or changed biome.
            var toRemove = new List<string>();
            foreach (var kv in _gridSlots)
                if (!wanted.TryGetValue(kv.Key, out var dto) || dto.biomeId != kv.Value.BiomeId) toRemove.Add(kv.Key);
            foreach (var key in toRemove)
            {
                DestroySlot(_gridSlots[key]);
                _gridSlots.Remove(key);
            }

            foreach (var kv in wanted)
            {
                if (!_gridSlots.TryGetValue(kv.Key, out var slot)) continue;
                ApplySlotViewport(slot, kv.Value);
                ApplySlotTune(slot, kv.Value.Tune);
            }
            UpdateFocusedEnvironment();
            RefreshRendering();

            // Create the missing ones one at a time; a newer request stops this pass (the pump applies it next).
            foreach (var kv in wanted)
            {
                if (_gridSlots.ContainsKey(kv.Key)) continue;
                if (_pendingSlots != null || gen != _gridGen) return;

                var created = await CreateGridSlotAsync(kv.Value);
                if (created == null) continue;
                if (gen != _gridGen || _gridSlots.ContainsKey(kv.Key))
                {
                    DestroySlot(created); // cleared meanwhile, or never two stages for one slotId
                    if (gen != _gridGen) return;
                    continue;
                }
                // Rects keep moving while a block loads: place it where the latest request says, or drop it.
                if (!_latestWanted.TryGetValue(kv.Key, out var latest) || latest.biomeId != created.BiomeId)
                {
                    DestroySlot(created);
                    continue;
                }
                _gridSlots[kv.Key] = created;
                ApplySlotViewport(created, latest);
                ApplySlotTune(created, latest.Tune);   // the tune may have changed while the block was loading
                UpdateFocusedEnvironment();
                RefreshRendering();
            }
        }

        private int AllocStageIndex()
        {
            int i = 0;
            while (_usedStageIndices.Contains(i)) i++;
            _usedStageIndices.Add(i);
            return i;
        }

        private async Task<GridSlotRuntime> CreateGridSlotAsync(GridSlotDto dto)
        {
            // Each stage gets its own index (lowest free), 40 m apart, so a camera never sees a neighbour's block.
            int index = AllocStageIndex();
            var stage = new GameObject($"GridSlot_{dto.slotId}");
            stage.transform.position = new Vector3((index + 1) * StageSpacing, 0f, 0f);

            var camGo = new GameObject($"GridCam_{dto.slotId}");
            camGo.transform.SetParent(stage.transform, false);
            var cam = camGo.AddComponent<Camera>();
            DisableUrpPost(cam);
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(_bgHorizon.r, _bgHorizon.g, _bgHorizon.b, 1f);
            cam.nearClipPlane = GridNear;
            cam.farClipPlane = GridFar;
            cam.depth = 0;
            cam.enabled = false;

            var orbit = camGo.AddComponent<CivilightOrbitCamera>();
            orbit.targetCamera = cam;
            orbit.driveFov = false;

            var slot = new GridSlotRuntime
            {
                SlotId = dto.slotId,
                BiomeId = dto.biomeId,
                Tune = dto.Tune ?? BiomeTune.Empty,
                StageIndex = index,
                StageRoot = stage,
                Camera = cam,
                Orbit = orbit,
                Last = dto,
            };

            var meta = loader.LoadMetadata(dto.biomeId);
            // Grid cards are non-interactive and static (the web's library cards only tilt with the pointer).
            orbit.Configure(CameraConfigOf(meta.camera), stage.transform.position, CivilightOrbitCamera.CameraMode.Static);

            await loader.InstantiateBiomeAsync(dto.biomeId, stage.transform, 0, lowDetail: true, tune: slot.Tune);
            if (stage == null)
            {
                _usedStageIndices.Remove(index);
                return null;
            }
            return slot;
        }

        /// <summary>
        /// Visible part of the card → camera.rect; the projection is the one of the whole (uncropped) card,
        /// shifted and scaled so the cropped part shows exactly what the full card would show there.
        /// </summary>
        private void ApplySlotViewport(GridSlotRuntime slot, GridSlotDto dto)
        {
            slot.Last = dto;
            var cam = slot.Camera;
            if (cam == null || slot.StageRoot == null) return;
            var full = new Rect(dto.x, dto.y, dto.w, dto.h);
            var vis = Rect.MinMaxRect(
                Mathf.Max(0f, full.xMin), Mathf.Max(0f, full.yMin),
                Mathf.Min(1f, full.xMax), Mathf.Min(1f, full.yMax));
            bool show = full.width > 0.005f && full.height > 0.005f && vis.width > 0.002f && vis.height > 0.002f && dto.alpha > 0.02f;
            if (!show)
            {
                cam.enabled = false;
                return;
            }

            cam.rect = vis;
            float sw = Mathf.Max(1, Screen.width), sh = Mathf.Max(1, Screen.height);
            float fullAspect = Mathf.Max(0.05f, (full.width * sw) / Mathf.Max(1e-4f, full.height * sh));
            float fov = CivilightOrbitCamera.FovYFor(slot.Orbit.BaseFov, fullAspect);
            cam.fieldOfView = fov;
            var p = Matrix4x4.Perspective(fov, fullAspect, cam.nearClipPlane, cam.farClipPlane);
            float fx0 = (vis.xMin - full.xMin) / full.width, fx1 = (vis.xMax - full.xMin) / full.width;
            float fy0 = (vis.yMin - full.yMin) / full.height, fy1 = (vis.yMax - full.yMin) / full.height;
            float sx = 1f / Mathf.Max(1e-4f, fx1 - fx0), sy = 1f / Mathf.Max(1e-4f, fy1 - fy0);
            float ox = fx0 + fx1 - 1f, oy = fy0 + fy1 - 1f;
            var crop = Matrix4x4.identity;
            crop.m00 = sx;
            crop.m03 = -sx * ox;
            crop.m11 = sy;
            crop.m13 = -sy * oy;
            cam.projectionMatrix = crop * p;
            cam.enabled = !_isPaused;
        }

        /// <summary>The card with the largest visible area drives sun, fog and ambient.</summary>
        private void UpdateFocusedEnvironment()
        {
            GridSlotRuntime best = null;
            float bestArea = 0f;
            foreach (var slot in _gridSlots.Values)
            {
                var d = slot.Last;
                if (d == null) continue;
                float a = Mathf.Max(0f, Mathf.Min(1f, d.x + d.w) - Mathf.Max(0f, d.x)) * Mathf.Max(0f, Mathf.Min(1f, d.y + d.h) - Mathf.Max(0f, d.y));
                if (a > bestArea) { bestArea = a; best = slot; }
            }
            if (best == null) return;
            string key = EnvKey(best.BiomeId, best.Tune);
            if (key == _envKey) return;
            _envKey = key;
            var meta = loader.LoadMetadata(best.BiomeId);
            ApplyEnvironment(meta);
            _envMeta = meta.environment;
            _envTune = best.Tune ?? BiomeTune.Empty;
            if (!_backdropExplicit) SetBackdropFromEnv(_envMeta, _envTune);
        }

        private void ClearGridSlots()
        {
            _gridGen++;
            _pendingSlots = null;
            _latestWanted = new Dictionary<string, GridSlotDto>();
            foreach (var slot in _gridSlots.Values) DestroySlot(slot);
            _gridSlots.Clear();
        }

        private void DestroySlot(GridSlotRuntime slot)
        {
            if (slot == null) return;
            _usedStageIndices.Remove(slot.StageIndex);
            if (slot.StageRoot != null) Destroy(slot.StageRoot);
        }

        // ───────────────────────────── Backdrop ─────────────────────────────

        private void EnsureBackdrop()
        {
            var templates = loader.Materials;
            var go = new GameObject("CivilightBackdrop");
            go.transform.SetParent(transform, false);
            var mesh = new Mesh { name = "CivilightBackdropQuad" };
            mesh.vertices = new[]
            {
                new Vector3(-1f, -1f, 0f), new Vector3(1f, -1f, 0f),
                new Vector3(1f, 1f, 0f), new Vector3(-1f, 1f, 0f),
            };
            mesh.triangles = new[] { 0, 2, 1, 0, 3, 2 };
            // The vertex shader ignores the transform; huge bounds keep every camera from culling it.
            mesh.bounds = new Bounds(Vector3.zero, Vector3.one * 100000f);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            _backdropRenderer = go.AddComponent<MeshRenderer>();
            _backdropRenderer.shadowCastingMode = ShadowCastingMode.Off;
            _backdropRenderer.receiveShadows = false;
            _backdropRenderer.lightProbeUsage = LightProbeUsage.Off;
            _backdropRenderer.reflectionProbeUsage = ReflectionProbeUsage.Off;
            if (templates.Backdrop != null)
            {
                _backdropMaterial = new Material(templates.Backdrop);
                _backdropRenderer.sharedMaterial = _backdropMaterial;
            }
            _backdropRenderer.enabled = false;

            // A full-screen camera that only ever sees the backdrop (it looks at empty space far below the stages),
            // so the screen outside the card rects has the sky too.
            var camGo = new GameObject("BackdropCamera");
            camGo.transform.SetParent(transform, false);
            camGo.transform.position = new Vector3(0f, -5000f, 0f);
            camGo.transform.rotation = Quaternion.LookRotation(Vector3.down);
            _backdropCamera = camGo.AddComponent<Camera>();
            DisableUrpPost(_backdropCamera);
            _backdropCamera.clearFlags = CameraClearFlags.SolidColor;
            _backdropCamera.backgroundColor = Color.black;
            _backdropCamera.nearClipPlane = 0.1f;
            _backdropCamera.farClipPlane = 1f;
            _backdropCamera.depth = -100;
            _backdropCamera.rect = new Rect(0f, 0f, 1f, 1f);
            _backdropCamera.enabled = false;

            SetBackdropColors(Hex("#0A2038"), Hex("#3B5671"), Hex("#071322"), Hex("#0A2038"), Hex("#3B5671"), Hex("#071322"), 0f);
        }

        private void SetBackground(BridgeCommand cmd)
        {
            var top = Hex(cmd.topHex, _bgTop);
            var hor = Hex(cmd.horizonHex, _bgHorizon);
            var gnd = Hex(cmd.groundHex, _bgGround);
            var top2 = Hex(cmd.toTopHex, top);
            var hor2 = Hex(cmd.toHorizonHex, hor);
            var gnd2 = Hex(cmd.toGroundHex, gnd);
            _backdropExplicit = true;
            SetBackdropColors(top, hor, gnd, top2, hor2, gnd2, Mathf.Clamp01(cmd.t));
            RefreshRendering();
        }

        /// <summary>The scene's own sky; the tune's sky colour (if any) replaces the top.</summary>
        private void SetBackdropFromEnv(EnvMeta env, BiomeTune tune)
        {
            if (env == null) return;
            var top = Hex(env.skyTop, _bgTop);
            if (tune != null && tune.SkyHex != null) top = Hex(tune.SkyHex, top);
            var hor = Hex(env.skyHorizon, _bgHorizon);
            var gnd = Hex(env.ground, _bgGround);
            SetBackdropColors(top, hor, gnd, top, hor, gnd, 0f);
        }

        /// <summary>Colours are sRGB hex values; Material.SetColor linearises them in a Linear project.</summary>
        private void SetBackdropColors(Color top, Color hor, Color gnd, Color top2, Color hor2, Color gnd2, float t)
        {
            _bgTop = Color.Lerp(top, top2, t);
            _bgHorizon = Color.Lerp(hor, hor2, t);
            _bgGround = Color.Lerp(gnd, gnd2, t);
            if (_backdropMaterial != null)
            {
                _backdropMaterial.SetColor(TopAId, top);
                _backdropMaterial.SetColor(HorizonAId, hor);
                _backdropMaterial.SetColor(GroundAId, gnd);
                _backdropMaterial.SetColor(TopBId, top2);
                _backdropMaterial.SetColor(HorizonBId, hor2);
                _backdropMaterial.SetColor(GroundBId, gnd2);
                _backdropMaterial.SetFloat(BlendId, t);
            }
            var clear = new Color(_bgHorizon.r, _bgHorizon.g, _bgHorizon.b, 1f);
            if (_heroCamera != null) _heroCamera.backgroundColor = clear;
            if (_backdropCamera != null) _backdropCamera.backgroundColor = clear;
            foreach (var slot in _gridSlots.Values)
                if (slot.Camera != null) slot.Camera.backgroundColor = clear;
            ApplyAmbient(_bgTop, _bgHorizon, _bgGround);
        }

        /// <summary>The code-created scene has no lighting data; give SampleSH a sky/horizon/ground ambient.</summary>
        private static void ApplyAmbient(Color top, Color horizon, Color ground)
        {
            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = top;
            RenderSettings.ambientEquatorColor = horizon;
            RenderSettings.ambientGroundColor = ground;
            var sh = new SphericalHarmonicsL2();
            sh.AddAmbientLight(horizon.linear * 0.9f);
            sh.AddDirectionalLight(Vector3.up, top.linear * 0.9f, 1f);
            sh.AddDirectionalLight(Vector3.down, ground.linear * 0.6f, 1f);
            RenderSettings.ambientProbe = sh;
        }

        // ───────────────────────────── Rendering state ─────────────────────────────

        private bool HeroActive => _heroStage != null;

        /// <summary>Cameras, backdrop, frame rate. Nothing on screen → no camera renders and frames are skipped.</summary>
        private void RefreshRendering()
        {
            bool hero = HeroActive;
            bool grid = _gridSlots.Count > 0;
            bool backdrop = _backdropExplicit || hero || grid;
            bool active = hero || grid || backdrop;

            if (_heroCamera != null) _heroCamera.enabled = hero && !_isPaused;
            if (_backdropRenderer != null) _backdropRenderer.enabled = backdrop;
            if (_backdropCamera != null) _backdropCamera.enabled = backdrop && !hero && !_isPaused;
            foreach (var slot in _gridSlots.Values)
            {
                if (slot.Camera == null) continue;
                if (_isPaused || hero) slot.Camera.enabled = false;
                else if (slot.Last != null) ApplySlotViewport(slot, slot.Last);
            }

            Application.targetFrameRate = hero ? 60 : 30;
            OnDemandRendering.renderFrameInterval = active && !_isPaused ? 1 : 30;
        }

        private void SetPaused(bool paused)
        {
            _isPaused = paused;
            Time.timeScale = paused ? 0f : 1f;
            RefreshRendering();
        }

        private void ClearAll()
        {
            DestroyHero();
            ClearGridSlots();
            _backdropExplicit = false;
            _envKey = null;
            RefreshRendering();
        }

        // ───────────────────────────── Snapshot ─────────────────────────────

        /// <summary>
        /// The app names the file (docs/spec/biome-tune.md: &lt;biomeId&gt;-&lt;tune hash&gt;.png); Unity only writes to
        /// <paramref name="outputPath"/>. <paramref name="tune"/> is the optional "tune" of the request, so a tuned
        /// thumbnail shows the tuned block.
        /// </summary>
        private async Task RenderSnapshotAsync(string biomeId, string outputPath, int size, BiomeTune tune)
        {
            if (string.IsNullOrEmpty(outputPath) || string.IsNullOrEmpty(biomeId)) return;

            var stage = new GameObject($"SnapshotStage_{biomeId}");
            stage.transform.position = new Vector3(-120f, 0f, 0f);

            var camGo = new GameObject("SnapshotCamera");
            camGo.transform.SetParent(stage.transform, false);
            var cam = camGo.AddComponent<Camera>();
            DisableUrpPost(cam);
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0f, 0f, 0f, 0f);
            cam.fieldOfView = 30f;
            cam.enabled = false;

            var meta = loader.LoadMetadata(biomeId);
            await loader.InstantiateBiomeAsync(biomeId, stage.transform, 0, lowDetail: false, tune: tune);
            if (stage == null) return;

            var c = meta.camera;
            var target = stage.transform.position + new Vector3(0f, c.FocusY, 0f);
            float cp = Mathf.Cos(c.pitch);
            float sp = Mathf.Sin(c.pitch);
            cam.transform.position = target + new Vector3(c.distance * cp * -Mathf.Sin(c.yaw), c.distance * sp, c.distance * cp * Mathf.Cos(c.yaw));
            cam.transform.LookAt(target);
            cam.fieldOfView = c.fov > 1f ? c.fov : 30f;

            var rt = new RenderTexture(size, size, 24, RenderTextureFormat.ARGB32);
            cam.targetTexture = rt;
            // Transparent thumbnail: keep the sky out of it.
            bool backdropWas = _backdropRenderer != null && _backdropRenderer.enabled;
            if (_backdropRenderer != null) _backdropRenderer.enabled = false;
            cam.Render();
            if (_backdropRenderer != null) _backdropRenderer.enabled = backdropWas;

            var prev = RenderTexture.active;
            RenderTexture.active = rt;
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
            tex.ReadPixels(new Rect(0, 0, size, size), 0, 0);
            tex.Apply();
            RenderTexture.active = prev;

            try
            {
                var dir = Path.GetDirectoryName(outputPath);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                File.WriteAllBytes(outputPath, tex.EncodeToPNG());
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[Civilight] snapshot write failed: {ex.Message}");
            }

            Destroy(tex);
            cam.targetTexture = null;
            rt.Release();
            Destroy(rt);
            Destroy(stage);

            string escapedPath = outputPath.Replace("\\", "\\\\").Replace("\"", "\\\"");
            AndroidBridge.Instance?.SendToAndroid("OnSnapshotSaved", "{\"biomeId\":\"" + biomeId + "\",\"path\":\"" + escapedPath + "\"}");
        }

        // ───────────────────────────── Input ─────────────────────────────

        /// <summary>
        /// Raw pointer stream from Android. The router offers each press to the biome first and orbits only with what the
        /// biome did not take (viewer.html). A Down is answered with OnPointerResult {pointerId, consumed}.
        /// Down/Move need a live hero; Up/Cancel are always processed so a paused or replaced hero never keeps a stale finger.
        /// </summary>
        private void HandlePointer(BridgeCommand cmd)
        {
            if (_heroRouter == null || !HeroActive) return;
            var px = new Vector2(cmd.x, cmd.y);
            var box = new Vector2(cmd.boxW, cmd.boxH);
            float density = cmd.density > 0f ? cmd.density : 1f;
            double t = cmd.tMs * 0.001;
            switch (cmd.pointerKind)
            {
                case "down":
                    if (!_heroCamera.enabled) return;
                    bool consumed = _heroRouter.Down(cmd.pointerId, px, box, density, t);
                    AndroidBridge.Instance?.SendToAndroid("OnPointerResult",
                        "{\"pointerId\":" + cmd.pointerId + ",\"consumed\":" + (consumed ? "true" : "false") + "}");
                    break;
                case "move":
                    if (_heroCamera.enabled) _heroRouter.Move(cmd.pointerId, px, box, density, t);
                    break;
                case "up":
                    _heroRouter.Up(cmd.pointerId, px, box, density, t);
                    break;
                case "cancel":
                    _heroRouter.Cancel(cmd.pointerId, px, box, density, t);
                    break;
            }
        }

        /// <summary>
        /// Offers a pointer event to the active hero biome.
        /// WIRING (R1): the biome host component (BiomeRuntime) on the biome root, a child of HeroStage, must implement
        /// ICivPointerTarget (CivPointer.cs) and forward to ICivilightBiome.OnPointer. This is the only place that looks it up.
        /// </summary>
        private bool OfferToHeroBiome(CivPointer e)
        {
            if (_heroStage == null) return false;
            if (_heroBiome == null) _heroBiome = _heroStage.GetComponentInChildren<ICivPointerTarget>();
            return _heroBiome != null && _heroBiome.OnPointer(e);
        }

        /// <summary>Tap-only biomes (viewer.html `tap: true`: cave, cforest, mesa) and their synthesised event type (scene.json tap / tapType).</summary>
        private static void TapFlagsOf(BiomeSceneMeta meta, out bool tapOnly, out string tapType)
        {
            tapOnly = meta != null && meta.tap;
            tapType = tapOnly ? (string.IsNullOrEmpty(meta.tapType) ? "pointerdown" : meta.tapType) : "";
        }

        /// <summary>scene.json camera block → engine-space preset (viewer defaults fill what the file leaves out).</summary>
        private static CivilightCameraConfig CameraConfigOf(CameraMeta m)
        {
            m ??= new CameraMeta();
            float dist = m.distance > 0.1f ? m.distance : 7.2f;
            var c = CivilightCameraConfig.Viewer(m.FocusY, m.pitch, dist, m.yaw, m.fov > 1f ? m.fov : 30f);
            if (m.minDistance > 0f) c.MinDistance = m.minDistance;
            if (m.maxDistance > 0f) c.MaxDistance = m.maxDistance;
            if (m.minPitch >= 0f) c.MinPitch = m.minPitch;
            if (m.maxPitch > 0f) c.MaxPitch = m.maxPitch;
            return c;
        }

        // ───────────────────────────── Setup ─────────────────────────────

        private void EnsureMainLight()
        {
            if (mainSunLight != null) return;
            var go = new GameObject("CivilightSun");
            go.transform.SetParent(transform, false);
            mainSunLight = go.AddComponent<Light>();
            mainSunLight.type = LightType.Directional;
            mainSunLight.shadows = LightShadows.None; // Civilight shadow feature replaces URP shadows
            mainSunLight.intensity = 2.6f;
            go.transform.rotation = Quaternion.Euler(48f, -35f, 0f);
        }

        private void EnsureHeroCamera()
        {
            var go = new GameObject("HeroCamera");
            go.transform.SetParent(transform, false);
            _heroCamera = go.AddComponent<Camera>();
            DisableUrpPost(_heroCamera);
            _heroCamera.clearFlags = CameraClearFlags.SolidColor;
            _heroCamera.backgroundColor = Color.black;
            _heroCamera.fieldOfView = 30f;
            _heroCamera.nearClipPlane = 0.05f;
            _heroCamera.farClipPlane = 200f;
            _heroCamera.depth = 10;
            _heroCamera.rect = new Rect(0f, 0f, 1f, 1f);
            _heroCamera.enabled = false;

            _heroOrbit = go.AddComponent<CivilightOrbitCamera>();
            _heroOrbit.targetCamera = _heroCamera;
            _heroRouter = new CivilightPointerRouter(_heroCamera, _heroOrbit, OfferToHeroBiome);
        }

        private void ApplyEnvironment(BiomeSceneMeta meta)
        {
            if (meta?.environment == null || mainSunLight == null) return;
            var env = meta.environment;
            if (env.sunDir != null && env.sunDir.Length == 3)
            {
                // Engine space → Unity space: glTFast mirrors X, so the sun direction is mirrored the same way.
                var dir = new Vector3(-env.sunDir[0], env.sunDir[1], env.sunDir[2]);
                if (dir.sqrMagnitude > 1e-6f) mainSunLight.transform.rotation = Quaternion.LookRotation(-dir.normalized);
            }
            if (!string.IsNullOrEmpty(env.sunColor) && ColorUtility.TryParseHtmlString(env.sunColor, out var sunCol))
                mainSunLight.color = sunCol;
            mainSunLight.intensity = env.sunIntensity > 0 ? env.sunIntensity : 2.6f;
            RenderSettings.fog = false; // fog is computed in Civilight shaders (Core/Fog.hlsl)
            RenderSettings.fogMode = FogMode.ExponentialSquared;
            RenderSettings.fogDensity = env.fog;
            if (!string.IsNullOrEmpty(env.fogColor) && ColorUtility.TryParseHtmlString(env.fogColor, out var fogCol))
                RenderSettings.fogColor = fogCol;
        }

        /// <summary>Civilight's own post feature does bloom + neutral tone mapping; URP camera post must stay off.</summary>
        private static void DisableUrpPost(Camera cam)
        {
            var data = cam.GetUniversalAdditionalCameraData();
            if (data != null) data.renderPostProcessing = false;
        }

        private static Color Hex(string hex) => Hex(hex, Color.black);

        private static Color Hex(string hex, Color fallback)
        {
            if (string.IsNullOrEmpty(hex)) return fallback;
            return ColorUtility.TryParseHtmlString(hex, out var c) ? new Color(c.r, c.g, c.b, 1f) : fallback;
        }
    }
}
