using Civilight.Unity.Bridge;
using UnityEngine;

namespace Civilight.Unity.Core
{
    /// <summary>
    /// Code-only entry point: ensures CivilightHost (AndroidBridge + CivilightDirector)
    /// exists immediately on startup without requiring manual scene wiring in the Unity Editor.
    /// </summary>
    public static class CivilightBootstrap
    {
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void EnsureHost()
        {
            if (AndroidBridge.Instance != null) return;
            var host = new GameObject("CivilightHost");
            host.AddComponent<AndroidBridge>();
            host.AddComponent<CivilightDirector>();
            Object.DontDestroyOnLoad(host);
        }
    }
}
