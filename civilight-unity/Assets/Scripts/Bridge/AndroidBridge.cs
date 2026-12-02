using System;
using UnityEngine;

namespace Civilight.Unity.Bridge
{
    /// <summary>
    /// Thin JSON bridge between Android (Kotlin :core:unity) and Unity URP runtime.
    /// Attached to a persistent GameObject named "CivilightHost".
    /// </summary>
    public sealed class AndroidBridge : MonoBehaviour
    {
        public static AndroidBridge Instance { get; private set; }

        public event Action<string> OnCommandReceived;

        private void Awake()
        {
            if (Instance != null && Instance != this)
            {
                Destroy(gameObject);
                return;
            }
            Instance = this;
            DontDestroyOnLoad(gameObject);
            gameObject.name = "CivilightHost";
        }

        private void Start()
        {
            SendToAndroid("OnReady", "{\"engine\":\"unity-urp\",\"version\":\"0.10.0\"}");
        }

        /// <summary>Invoked from Kotlin via UnityPlayer.UnitySendMessage("CivilightHost", "DispatchCommand", json).</summary>
        public void DispatchCommand(string json)
        {
            if (string.IsNullOrEmpty(json)) return;
            try
            {
                OnCommandReceived?.Invoke(json);
            }
            catch (Exception ex)
            {
                Debug.LogError($"[Civilight] Command dispatch failed: {ex.Message}");
                SendToAndroid("OnError", $"{{\"message\":\"{Escape(ex.Message)}\"}}");
            }
        }

        public void SendToAndroid(string eventName, string payloadJson)
        {
#if UNITY_ANDROID && !UNITY_EDITOR
            try
            {
                using var cls = new AndroidJavaClass("io.github.lenticualrstone.civilight.unity.UnityBridgeCallback");
                cls.CallStatic("onUnityEvent", eventName, payloadJson ?? "{}");
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[Civilight] Android callback skipped: {ex.Message}");
            }
#else
            Debug.Log($"[Civilight -> Android] {eventName}: {payloadJson}");
#endif
        }

        private static string Escape(string s) => s.Replace("\\", "\\\\").Replace("\"", "\\\"");
    }
}
