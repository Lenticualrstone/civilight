using System;
using System.Collections.Generic;
using UnityEngine;

namespace Civilight.Unity.Civilight.Core
{
    /// <summary>engine.js color(): '#rgb' / '#rrggbb' sRGB -> linear (exact sRGB curve), as Vector3.</summary>
    public static class CivColor
    {
        public static float SrgbToLinear(float c) => c <= 0.04045f ? c / 12.92f : Mathf.Pow((c + 0.055f) / 1.055f, 2.4f);

        public static Vector3 Linear(string hex, Vector3 fallback)
        {
            if (string.IsNullOrEmpty(hex)) return fallback;
            var h = hex.Trim().TrimStart('#');
            if (h.Length == 3) h = new string(new[] { h[0], h[0], h[1], h[1], h[2], h[2] });
            if (h.Length != 6) return fallback;
            try
            {
                int n = Convert.ToInt32(h, 16);
                return new Vector3(SrgbToLinear(((n >> 16) & 255) / 255f), SrgbToLinear(((n >> 8) & 255) / 255f), SrgbToLinear((n & 255) / 255f));
            }
            catch (FormatException) { return fallback; }
        }

        public static Vector3 Linear(string hex) => Linear(hex, Vector3.one);

        /// <summary>A linear float[3] from scene.json, or the hex converted, or the fallback.</summary>
        public static Vector3 From(float[] linear, string hex, Vector3 fallback)
        {
            if (linear != null && linear.Length >= 3) return new Vector3(linear[0], linear[1], linear[2]);
            return Linear(hex, fallback);
        }
    }

    /// <summary>One scene point / line light (engine.js Light :1210-1222), engine space, mutable by biome scripts.</summary>
    [Serializable]
    public sealed class CivLight
    {
        public bool IsLine;
        public Vector3 Position = new Vector3(0f, 1f, 0f);
        /// <summary>Line end B (ignored for points).</summary>
        public Vector3 End;
        /// <summary>Linear colour (engine color(l.color)).</summary>
        public Vector3 Color = Vector3.one;
        public float Intensity = 1f;
        public float Radius = 3f;
        public float Size = 0.02f;
        public float Haze;
        /// <summary>Haze reach; NaN = engine default (radius * 0.5).</summary>
        public float HazeRadius = float.NaN;
        public bool Visible = true;

        public void SetColorHex(string hex) => Color = CivColor.Linear(hex, Color);

        public float HazeReach => float.IsNaN(HazeRadius) ? Radius * 0.5f : HazeRadius;
    }

    /// <summary>
    /// The biome's scene lights (at most 8 are uploaded, in list order, skipping invisible ones: engine.js :1583-1592).
    /// Built from scene.json lights[] (state at engine time 0); biome scripts change them in Tick (flicker, chime…).
    /// CivilightFrame packs them into _CivLightInfo / _CivLightPR / EN / Col / HZ for the camera that renders the biome.
    /// Never creates Unity Light components.
    /// </summary>
    public sealed class CivilightLights
    {
        public const int MaxLights = 8;
        public readonly List<CivLight> List = new List<CivLight>();

        public int Count => List.Count;
        public CivLight this[int i] => List[i];

        public CivLight Add(CivLight l)
        {
            List.Add(l);
            return l;
        }

        public void Remove(CivLight l) => List.Remove(l);

        public static CivilightLights FromMeta(SceneMetaV2 meta)
        {
            var lights = new CivilightLights();
            if (meta?.lights == null) return lights;
            foreach (var s in meta.lights)
            {
                if (s == null) continue;
                var pos = EngineSpace.Vec3(s.position, new Vector3(0f, 1f, 0f));
                bool line = s.isLine || s.type == "line";
                lights.Add(new CivLight
                {
                    IsLine = line,
                    Position = pos,
                    End = EngineSpace.Vec3(s.end, pos),
                    Color = CivColor.From(s.colorLinear, s.color, Vector3.one),
                    Intensity = s.intensity,
                    Radius = s.radius,
                    Size = s.size,
                    Haze = s.haze,
                    HazeRadius = s.hazeRadiusIsDefault ? float.NaN : s.hazeRadius,
                    Visible = s.visible,
                });
            }
            return lights;
        }

        /// <summary>
        /// Packs the visible lights (engine order) into the four 8-element arrays. Returns (count, anyHaze).
        /// <paramref name="filter"/>: a linear colour multiplied into every light colour (the tune's light; null = none).
        /// </summary>
        public Vector2 Pack(Vector4[] pr, Vector4[] en, Vector4[] col, Vector4[] hz, Vector3? filter = null)
        {
            Vector3 k = filter ?? Vector3.one;
            for (int i = 0; i < MaxLights; i++) { pr[i] = Vector4.zero; en[i] = Vector4.zero; col[i] = Vector4.zero; hz[i] = Vector4.zero; }
            int n = 0;
            bool anyHaze = false;
            foreach (var l in List)
            {
                if (l == null || !l.Visible || n >= MaxLights) continue;
                var e = l.IsLine ? l.End : l.Position;
                pr[n] = new Vector4(l.Position.x, l.Position.y, l.Position.z, l.Radius);
                en[n] = new Vector4(e.x, e.y, e.z, l.IsLine ? 1f : 0f);
                col[n] = new Vector4(l.Color.x * k.x * l.Intensity, l.Color.y * k.y * l.Intensity, l.Color.z * k.z * l.Intensity, l.Size);
                hz[n] = new Vector4(l.Haze, l.HazeReach, 0f, 0f);
                if (l.Haze > 0f) anyHaze = true;
                n++;
            }
            return new Vector2(n, anyHaze ? 1f : 0f);
        }
    }
}
