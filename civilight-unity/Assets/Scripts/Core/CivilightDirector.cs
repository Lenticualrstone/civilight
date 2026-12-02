using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using Civilight.Unity.Bridge;
using Civilight.Unity.Interaction;
using UnityEngine;

namespace Civilight.Unity.Core
{
    [Serializable]
    public sealed class BridgeCommand
    {
        public string type;          // "setHero" | "setGridSlots" | "requestSnapshot" | "pointer" | "setPaused" | "clear"
        public string biomeId;
        public string outputPath;
        public int size = 256;
        public bool paused;
        public string pointerKind;   // "drag" | "pinch" | "tap"
        public float x;
        public float y;
        public float value;
        public GridSlotDto[] slots;
    }

    [Serializable]
    public sealed class GridSlotDto
    {
        public string slotId;
        public string biomeId;
        public float x; // normalized 0..1 from left
        public float y; // normalized 0..1 from bottom (Unity viewport space)
        public float w;
        public float h;
        public float scale = 1f; // swipe scale transition (1.0 focused -> 0.78 side)
        public float alpha = 1f; // swipe fade transition
    }

    /// <summary>
    /// Orchestrates the 3 rendering modes on a single transparent UnityPlayer:
    ///   1. Hero: full-quality 60fps interactive block (Home focus / Story & Place detail)
    ///   2. Grid: multi-viewport 30fps live non-interactive blocks (Library / Place grid)
    ///   3. Snapshot: offscreen transparent PNG render for List view icons
    /// </summary>
    public sealed class CivilightDirector : MonoBehaviour
    {
        private const int MaxGridSlots = 6;

        [SerializeField] private BiomeLoader loader;
        [SerializeField] private Light mainSunLight;

        private Camera _heroCamera;
        private BlockOrbitController _heroOrbit;
        private GameObject _heroRoot;
        private string _activeHeroBiome;

        private sealed class GridSlotRuntime
        {
            public string SlotId;
            public string BiomeId;
            public GameObject StageRoot;
            public GameObject BiomeInstance;
            public Camera Camera;
            public BlockOrbitController Orbit;
        }

        private readonly Dictionary<string, GridSlotRuntime> _gridSlots = new();
        private bool _isPaused;

        private void Awake()
        {
            if (loader == null) loader = gameObject.AddComponent<BiomeLoader>();
            EnsureMainLight();
            EnsureHeroCamera();
        }

        private void OnEnable()
        {
            if (AndroidBridge.Instance != null)
                AndroidBridge.Instance.OnCommandReceived += HandleCommand;
        }

        private void OnDisable()
        {
            if (AndroidBridge.Instance != null)
                AndroidBridge.Instance.OnCommandReceived -= HandleCommand;
        }

        private void HandleCommand(string json)
        {
            var cmd = JsonUtility.FromJson<BridgeCommand>(json);
            if (cmd == null || string.IsNullOrEmpty(cmd.type)) return;

            switch (cmd.type)
            {
                case "setHero":
                    _ = ShowHeroAsync(cmd.biomeId);
                    break;
                case "setGridSlots":
                    _ = UpdateGridSlotsAsync(cmd.slots ?? Array.Empty<GridSlotDto>());
                    break;
                case "requestSnapshot":
                    _ = RenderSnapshotAsync(cmd.biomeId, cmd.outputPath, Mathf.Clamp(cmd.size, 64, 512));
                    break;
                case "pointer":
                    HandlePointer(cmd);
                    break;
                case "setPaused":
                    SetPaused(cmd.paused);
                    break;
                case "clear":
                    ClearAll();
                    break;
            }
        }

        private async Task ShowHeroAsync(string biomeId)
        {
            ClearGridSlots();
            Application.targetFrameRate = 60;
            _heroCamera.enabled = true;
            _heroCamera.rect = new Rect(0f, 0f, 1f, 1f);

            if (_activeHeroBiome == biomeId && _heroRoot != null) return;
            if (_heroRoot != null) Destroy(_heroRoot);

            _activeHeroBiome = biomeId;
            var meta = loader.LoadMetadata(biomeId);
            ApplyEnvironment(meta);

            var stage = new GameObject("HeroStage");
            _heroRoot = await loader.InstantiateBiomeAsync(biomeId, stage.transform, 0, lowDetail: false);
            _heroOrbit.Configure(meta.camera.lift, meta.camera.pitch, meta.camera.distance, enableInteraction: true);
            AndroidBridge.Instance?.SendToAndroid("OnHeroLoaded", $"{{\"biomeId\":\"{biomeId}\"}}");
        }

        private async Task UpdateGridSlotsAsync(GridSlotDto[] slots)
        {
            if (_heroRoot != null) { Destroy(_heroRoot); _heroRoot = null; _activeHeroBiome = null; }
            _heroCamera.enabled = false;
            Application.targetFrameRate = 30; // Battery-friendly 30fps throttle for multi-slot grid

            var incoming = new HashSet<string>();
            int count = Mathf.Min(slots.Length, MaxGridSlots);
            for (int i = 0; i < count; i++)
            {
                var dto = slots[i];
                incoming.Add(dto.slotId);

                if (!_gridSlots.TryGetValue(dto.slotId, out var slot) || slot.BiomeId != dto.biomeId)
                {
                    if (slot != null) DestroySlot(slot);
                    slot = await CreateGridSlotAsync(dto, i);
                    _gridSlots[dto.slotId] = slot;
                }

                slot.Camera.rect = new Rect(
                    Mathf.Clamp01(dto.x),
                    Mathf.Clamp01(dto.y),
                    Mathf.Clamp01(dto.w),
                    Mathf.Clamp01(dto.h)
                );
                if (slot.BiomeInstance != null)
                {
                    float s = Mathf.Clamp(dto.scale <= 0f ? 1f : dto.scale, 0.25f, 1.2f);
                    slot.BiomeInstance.transform.localScale = Vector3.one * s;
                }
                slot.Camera.enabled = dto.w > 0.01f && dto.h > 0.01f && dto.alpha > 0.02f && !_isPaused;
            }

            // Cull slots no longer visible on screen
            var toRemove = new List<string>();
            foreach (var kv in _gridSlots)
                if (!incoming.Contains(kv.Key)) toRemove.Add(kv.Key);
            foreach (var key in toRemove)
            {
                DestroySlot(_gridSlots[key]);
                _gridSlots.Remove(key);
            }
        }

        private async Task<GridSlotRuntime> CreateGridSlotAsync(GridSlotDto dto, int index)
        {
            // Isolate each grid slot spatially by 40m so cameras never see neighboring blocks
            var stage = new GameObject($"GridSlot_{dto.slotId}");
            stage.transform.position = new Vector3((index + 1) * 40f, 0f, 0f);

            var camGo = new GameObject($"GridCam_{dto.slotId}");
            camGo.transform.SetParent(stage.transform, false);
            var cam = camGo.AddComponent<Camera>();
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0f, 0f, 0f, 0f); // transparent alpha for Compose overlay
            cam.fieldOfView = 32f;
            cam.nearClipPlane = 0.05f;
            cam.farClipPlane = 30f;

            var orbit = camGo.AddComponent<BlockOrbitController>();
            orbit.targetCamera = cam;

            var meta = loader.LoadMetadata(dto.biomeId);
            var instance = await loader.InstantiateBiomeAsync(dto.biomeId, stage.transform, 0, lowDetail: true);
            orbit.focusTarget = stage.transform.position + new Vector3(0f, meta.camera.lift, 0f);
            orbit.Configure(meta.camera.lift, meta.camera.pitch, meta.camera.distance, enableInteraction: false);

            return new GridSlotRuntime
            {
                SlotId = dto.slotId,
                BiomeId = dto.biomeId,
                StageRoot = stage,
                BiomeInstance = instance,
                Camera = cam,
                Orbit = orbit,
            };
        }

        private async Task RenderSnapshotAsync(string biomeId, string outputPath, int size)
        {
            if (string.IsNullOrEmpty(outputPath)) return;

            var stage = new GameObject($"SnapshotStage_{biomeId}");
            stage.transform.position = new Vector3(-120f, 0f, 0f);

            var camGo = new GameObject("SnapshotCamera");
            camGo.transform.SetParent(stage.transform, false);
            var cam = camGo.AddComponent<Camera>();
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0f, 0f, 0f, 0f);
            cam.fieldOfView = 32f;

            var meta = loader.LoadMetadata(biomeId);
            await loader.InstantiateBiomeAsync(biomeId, stage.transform, 0, lowDetail: false);

            var target = stage.transform.position + new Vector3(0f, meta.camera.lift, 0f);
            float cp = Mathf.Cos(meta.camera.pitch);
            float sp = Mathf.Sin(meta.camera.pitch);
            cam.transform.position = target + new Vector3(meta.camera.distance * cp * Mathf.Sin(0.7f), meta.camera.distance * sp, meta.camera.distance * cp * Mathf.Cos(0.7f));
            cam.transform.LookAt(target);

            var rt = new RenderTexture(size, size, 24, RenderTextureFormat.ARGB32);
            cam.targetTexture = rt;
            cam.Render();

            var prev = RenderTexture.active;
            RenderTexture.active = rt;
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
            tex.ReadPixels(new Rect(0, 0, size, size), 0, 0);
            tex.Apply();
            RenderTexture.active = prev;

            var dir = Path.GetDirectoryName(outputPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.WriteAllBytes(outputPath, tex.EncodeToPNG());

            Destroy(tex);
            cam.targetTexture = null;
            rt.Release();
            Destroy(rt);
            Destroy(stage);

            AndroidBridge.Instance?.SendToAndroid("OnSnapshotSaved", $"{{\"biomeId\":\"{biomeId}\",\"path\":\"{outputPath.Replace("\\", "\\\\")}\"}}");
        }

        private void HandlePointer(BridgeCommand cmd)
        {
            if (_heroOrbit == null || !_heroCamera.enabled) return;
            switch (cmd.pointerKind)
            {
                case "drag": _heroOrbit.OnDrag(cmd.x, cmd.y); break;
                case "pinch": _heroOrbit.OnPinch(cmd.value); break;
                case "tap": _heroOrbit.OnTap(cmd.x, cmd.y); break;
            }
        }

        private void SetPaused(bool paused)
        {
            _isPaused = paused;
            Time.timeScale = paused ? 0f : 1f;
            if (_heroCamera != null) _heroCamera.enabled = !paused && _heroRoot != null;
            foreach (var slot in _gridSlots.Values) slot.Camera.enabled = !paused;
        }

        private void ClearAll()
        {
            if (_heroRoot != null) { Destroy(_heroRoot); _heroRoot = null; _activeHeroBiome = null; }
            _heroCamera.enabled = false;
            ClearGridSlots();
        }

        private void ClearGridSlots()
        {
            foreach (var slot in _gridSlots.Values) DestroySlot(slot);
            _gridSlots.Clear();
        }

        private static void DestroySlot(GridSlotRuntime slot)
        {
            if (slot.StageRoot != null) Destroy(slot.StageRoot);
        }

        private void EnsureMainLight()
        {
            if (mainSunLight != null) return;
            var go = new GameObject("CivilightSun");
            mainSunLight = go.AddComponent<Light>();
            mainSunLight.type = LightType.Directional;
            mainSunLight.shadows = LightShadows.Soft;
            mainSunLight.intensity = 2.6f;
            go.transform.rotation = Quaternion.Euler(48f, -35f, 0f);
        }

        private void EnsureHeroCamera()
        {
            var go = new GameObject("HeroCamera");
            _heroCamera = go.AddComponent<Camera>();
            _heroCamera.clearFlags = CameraClearFlags.SolidColor;
            _heroCamera.backgroundColor = new Color(0f, 0f, 0f, 0f); // transparent background
            _heroCamera.fieldOfView = 32f;
            _heroCamera.nearClipPlane = 0.05f;
            _heroCamera.farClipPlane = 100f;
            _heroCamera.enabled = false;

            _heroOrbit = go.AddComponent<BlockOrbitController>();
            _heroOrbit.targetCamera = _heroCamera;
        }

        private void ApplyEnvironment(BiomeSceneMeta meta)
        {
            if (meta?.environment == null) return;
            var env = meta.environment;
            if (env.sunDir != null && env.sunDir.Length == 3 && mainSunLight != null)
            {
                var dir = new Vector3(env.sunDir[0], env.sunDir[1], env.sunDir[2]).normalized;
                mainSunLight.transform.rotation = Quaternion.LookRotation(-dir);
            }
            if (!string.IsNullOrEmpty(env.sunColor) && ColorUtility.TryParseHtmlString(env.sunColor, out var sunCol))
                mainSunLight.color = sunCol;
            mainSunLight.intensity = env.sunIntensity > 0 ? env.sunIntensity : 2.6f;
            RenderSettings.fog = env.fog > 0.001f;
            RenderSettings.fogDensity = env.fog;
            if (!string.IsNullOrEmpty(env.fogColor) && ColorUtility.TryParseHtmlString(env.fogColor, out var fogCol))
                RenderSettings.fogColor = fogCol;
        }
    }
}
