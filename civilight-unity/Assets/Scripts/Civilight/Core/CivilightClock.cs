using UnityEngine;

namespace Civilight.Unity.Civilight.Core
{
    /// <summary>
    /// engine.time (engine.js:1495): the sum of min(0.1, frame dt), shared by every biome and every camera, like the
    /// web engine. Advances once per frame before any other script (scaled time, so the Director's pause stops it).
    /// Uploaded as _CivTime; BiomeRuntime passes (Time, DeltaTime) to ICivilightBiome.Tick.
    /// </summary>
    [DefaultExecutionOrder(-10000)]
    public sealed class CivilightClock : MonoBehaviour
    {
        public const float MaxDelta = 0.1f;
        private static readonly int CivTimeId = Shader.PropertyToID("_CivTime");

        public static float Time { get; private set; }
        public static float DeltaTime { get; private set; }

        private static CivilightClock _instance;
        private int _lastFrame = -1;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void Boot() => Ensure();

        /// <summary>Creates the hidden clock object once (also safe to call from anywhere).</summary>
        public static void Ensure()
        {
            if (_instance != null) return;
            var go = new GameObject("CivilightClock") { hideFlags = HideFlags.HideInHierarchy };
            DontDestroyOnLoad(go);
            _instance = go.AddComponent<CivilightClock>();
        }

        private void Update() => Advance();

        private void Advance()
        {
            if (_lastFrame == UnityEngine.Time.frameCount) return;
            _lastFrame = UnityEngine.Time.frameCount;
            DeltaTime = Mathf.Min(MaxDelta, Mathf.Max(0f, UnityEngine.Time.deltaTime));
            Time += DeltaTime;
            Shader.SetGlobalFloat(CivTimeId, Time);
        }

        private void OnDestroy()
        {
            if (_instance == this) _instance = null;
        }
    }
}
