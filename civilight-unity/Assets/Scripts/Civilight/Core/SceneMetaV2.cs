using System;
using UnityEngine;

namespace Civilight.Unity.Civilight.Core
{
    // JsonUtility views of scene.json schemaVersion 2 (tools/scene-extractor/SCHEMA.md). Free-form members
    // (dims, adapter.meta, stats.roles) are left out on purpose; JsonUtility ignores unknown keys and keeps the
    // field initialisers for missing ones. Engine space, linear colours.

    [Serializable]
    public sealed class SceneMetaV2
    {
        public int schemaVersion;
        public string extractor = "";
        public string id = "";
        public string label = "";
        public string category = "";
        public bool cube;
        public string hint = "";
        public bool tap;
        public string tapType = "";
        public SceneCameraV2 camera = new SceneCameraV2();
        public SceneEnvironmentV2 environment = new SceneEnvironmentV2();
        public SceneShadowV2 shadow = new SceneShadowV2();
        public SceneLightV2[] lights = new SceneLightV2[0];
        public SceneParamV2[] @params = new SceneParamV2[0];
        public ScenePaletteV2 palette = new ScenePaletteV2();
        public string[] animated = new string[0];
        public SceneAnimatedDetailV2 animatedDetail = new SceneAnimatedDetailV2();
        public SceneHooksV2 hooks = new SceneHooksV2();
        public SceneNodeIndexV2[] nodeIndex = new SceneNodeIndexV2[0];
        public SceneCustomDrawV2[] customDraws = new SceneCustomDrawV2[0];
        public SceneUncapturedV2[] uncaptured = new SceneUncapturedV2[0];
        public int hiddenItems;
        public SceneSidecarV2 sidecar = new SceneSidecarV2();
        public bool hasCustomOpaquePass;
        public bool hasCustomTransparentPass;

        public static SceneMetaV2 Parse(string json, string fallbackId)
        {
            SceneMetaV2 m = null;
            if (!string.IsNullOrEmpty(json))
            {
                try { m = JsonUtility.FromJson<SceneMetaV2>(json); }
                catch (Exception ex) { Debug.LogWarning($"[Civilight] scene.json for {fallbackId} unreadable: {ex.Message}"); }
            }
            m ??= new SceneMetaV2();
            if (string.IsNullOrEmpty(m.id)) m.id = fallbackId ?? "";
            m.camera ??= new SceneCameraV2();
            m.environment ??= new SceneEnvironmentV2();
            m.shadow ??= new SceneShadowV2();
            m.lights ??= new SceneLightV2[0];
            m.@params ??= new SceneParamV2[0];
            m.palette ??= new ScenePaletteV2();
            m.animated ??= new string[0];
            m.animatedDetail ??= new SceneAnimatedDetailV2();
            m.hooks ??= new SceneHooksV2();
            m.nodeIndex ??= new SceneNodeIndexV2[0];
            m.customDraws ??= new SceneCustomDrawV2[0];
            m.uncaptured ??= new SceneUncapturedV2[0];
            m.sidecar ??= new SceneSidecarV2();
            m.sidecar.entries ??= new SceneSidecarEntryV2[0];
            return m;
        }

        /// <summary>The viewer default of a parameter (scene.json params), or <paramref name="fallback"/>.</summary>
        public float Param(string key, float fallback = 0f)
        {
            if (@params != null)
                foreach (var p in @params)
                    if (p != null && p.key == key) return p.defaultValue;
            return fallback;
        }
    }

    [Serializable]
    public sealed class SceneCameraV2
    {
        public float fov = 30f;
        public float yaw = 0.62f;
        public float near = 0.05f;
        public float far = 200f;
        public float lift = 0.3f;
        public float @base;
        public float targetY = 0.3f;
        public float pitch = 0.5f;
        public float distance = 7.2f;
        public float minDistance = 5.04f;
        public float maxDistance = 15.84f;
        public float minPitch = 0.08f;
        public float maxPitch = 1.35f;
    }

    /// <summary>engine.js DEFAULT_ENV (:1190-1194), resolved by the extractor.</summary>
    [Serializable]
    public sealed class SceneEnvironmentV2
    {
        public string skyTop = "#0A2038";
        public float[] skyTopLinear;
        public string skyHorizon = "#3B5671";
        public float[] skyHorizonLinear;
        public string ground = "#071322";
        public float[] groundLinear;
        public string sunColor = "#FFF4E6";
        public float[] sunColorLinear;
        public string fogColor = "";
        public float[] fogColorLinear;
        public float[] sunDir;
        public float[] sunDirNormalized;
        public float sunIntensity = 3.2f;
        public float[] ambientColor;
        public float envIntensity = 1f;
        public bool ambientIsColor;
        public float softbox = 1.1f;
        public float[] softboxDir;
        public bool softboxDirIsDefault = true;
        public float fog;
        public bool fogColorIsDefault = true;
    }

    [Serializable]
    public sealed class SceneShadowV2
    {
        public bool enabled = true;
        public float softness = 2.2f;
        public float bias = 0.0006f;
        public float transmissiveStrength = 0.35f;
        public bool hasFit;
        public float[] fitCenter;
        public float fitRadius;
    }

    [Serializable]
    public sealed class SceneLightV2
    {
        public int index;
        public string type = "point";
        public bool isLine;
        public float[] position;
        public float[] end;
        public string color = "#FFFFFF";
        public float[] colorLinear;
        public float intensity = 1f;
        public float radius = 3f;
        public float size = 0.02f;
        public float haze;
        public float hazeRadius = 1.5f;
        public bool hazeRadiusIsDefault = true;
        public bool visible = true;
    }

    [Serializable]
    public sealed class SceneParamV2
    {
        public string key = "";
        public string label = "";
        public bool isBool;
        public float min;
        public float max = 1f;
        public float step = 0.01f;
        public float defaultValue;
    }

    [Serializable]
    public sealed class ScenePaletteV2
    {
        public string name = "";
        public bool hidden;
        public bool hasDerive;
        public ScenePaletteEntryV2[] entries = new ScenePaletteEntryV2[0];
    }

    [Serializable]
    public sealed class ScenePaletteEntryV2
    {
        public string key = "";
        public string color = "";
        public float[] linear;
    }

    [Serializable]
    public sealed class SceneAnimatedDetailV2
    {
        public string[] moved = new string[0];
        public string[] materials = new string[0];
        public int[] lights = new int[0];
        public bool environment;
        public bool shadow;
        public int spawnedItems;
        public int removedItems;
        public int frames;
        public float dt;
        public string updateError = "";
    }

    [Serializable]
    public sealed class SceneHooksV2
    {
        public bool update;
        public bool onOpaque;
        public bool onTransparent;
        public bool onShadow;
    }

    [Serializable]
    public sealed class SceneNodeIndexV2
    {
        public string name = "";
        public string role = "";
        public int itemIndex;
    }

    [Serializable]
    public sealed class SceneCustomDrawV2
    {
        public string hook = "";
        public string pass = "";
        public int order;
        public string label = "";
        public string blend = "";
        public bool depthWrite;
        public string depthCompare = "";
        public string cull = "";
        public bool doubleSided;
        public int instances;
        public int indexCount;
        public string exported = "";
        public string skip = "";
        public int vertexCount;
    }

    [Serializable]
    public sealed class SceneUncapturedV2
    {
        public int vertices;
        public int triangles;
    }

    [Serializable]
    public sealed class SceneSidecarV2
    {
        public string file = "";
        public long bytes;
        public SceneSidecarEntryV2[] entries = new SceneSidecarEntryV2[0];
    }

    [Serializable]
    public sealed class SceneSidecarEntryV2
    {
        public string name = "";
        public string kind = "";
        public string elementType = "";
        public string format = "";
        public int width;
        public int height;
        public int depth;
        public int bytesPerPixel;
        public int stride;
        public string label = "";
        public long offset;
        public long byteLength;
    }
}
