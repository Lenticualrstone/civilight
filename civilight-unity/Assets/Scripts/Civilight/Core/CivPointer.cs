using UnityEngine;

namespace Civilight.Unity.Civilight.Core
{
    public enum CivPointerKind
    {
        Down,
        Move,
        Up,
        Cancel,
        /// <summary>Synthesised on a quick, still release for tap-only biomes (viewer.html: cave, cforest, mesa).</summary>
        Tap,
    }

    /// <summary>
    /// What the Director looks up (GetComponentInChildren) on the hero's biome root to offer it pointer events.
    /// The biome host component (R1's BiomeRuntime) implements this and forwards to ICivilightBiome.OnPointer.
    /// </summary>
    public interface ICivPointerTarget
    {
        /// <summary>True = the biome took the pointer (a Down that returns true owns the pointer until Up/Cancel).</summary>
        bool OnPointer(in CivPointer e);
    }

    /// <summary>
    /// One pointer event as the biomes see it (the web handler's `(e, vp)` pair): kind, position and a ray in
    /// engine space (right-handed, Y up; the same space as the biome's own logic and the HLSL).
    /// </summary>
    public readonly struct CivPointer
    {
        public readonly CivPointerKind Kind;
        /// <summary>Android pointer id; stable from Down to Up/Cancel.</summary>
        public readonly int PointerId;
        /// <summary>Position in the hero camera's pixels, Unity convention (origin bottom-left): Camera.ScreenPointToRay-compatible.</summary>
        public readonly Vector2 ScreenPx;
        /// <summary>Position in dp (= the web's CSS px), origin top-left, y down: the web's clientX/clientY relative to the stage.</summary>
        public readonly Vector2 CssPx;
        /// <summary>World-space camera ray in ENGINE space (x negated from the Unity ray; see spec 1.1).</summary>
        public readonly Vector3 RayOrigin;
        public readonly Vector3 RayDir;
        /// <summary>Seconds, Android event uptime (differences are meaningful, the origin is not).</summary>
        public readonly double TimeSec;

        public CivPointer(CivPointerKind kind, int pointerId, Vector2 screenPx, Vector2 cssPx,
            Vector3 rayOrigin, Vector3 rayDir, double timeSec)
        {
            Kind = kind;
            PointerId = pointerId;
            ScreenPx = screenPx;
            CssPx = cssPx;
            RayOrigin = rayOrigin;
            RayDir = rayDir;
            TimeSec = timeSec;
        }

        /// <summary>The same event with another kind (Tap from an Up, for instance).</summary>
        public CivPointer WithKind(CivPointerKind kind) =>
            new CivPointer(kind, PointerId, ScreenPx, CssPx, RayOrigin, RayDir, TimeSec);
    }
}
