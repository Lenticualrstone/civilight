using UnityEngine;
using Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Civilight.Shared.Pick
{
    /// <summary>
    /// A pick ray in ENGINE space (right-handed, Y up; relative to the biome root when built with a root), direction
    /// normalised: the web's <c>{ o, d: V.norm(b - a) }</c> from every scene's pickRay/rayOf (o = the near-plane point
    /// <c>invViewProj * (x, y, 0)</c>, b = the far point).
    ///
    /// All functions in <see cref="CivPick"/> and friends take this struct, so a biome never touches Unity space.
    /// Three ways in:
    ///   - <see cref="FromPointer(in CivPointer)"/>: the ray CivilightPointerRouter already converted (stage/world engine space);
    ///   - <see cref="FromPointer(in CivPointer, Transform)"/>: the same, folded into the biome root (use this when the root
    ///     is not at the world origin with identity rotation, e.g. a biome in a grid stage);
    ///   - <see cref="FromCamera"/>: straight from camera.ScreenPointToRay (screen px, origin bottom-left).
    /// </summary>
    public readonly struct CivRay
    {
        /// <summary>Origin (engine space).</summary>
        public readonly Vector3 O;
        /// <summary>Unit direction (engine space).</summary>
        public readonly Vector3 D;

        /// <summary>Normalises <paramref name="dir"/> like engine.js vec3.norm (a zero vector stays zero).</summary>
        public CivRay(Vector3 origin, Vector3 dir)
        {
            O = origin;
            float l = Mathf.Sqrt(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z);
            if (l == 0f) l = 1f;
            D = new Vector3(dir.x / l, dir.y / l, dir.z / l);
        }

        public Vector3 At(float t) => new Vector3(O.x + D.x * t, O.y + D.y * t, O.z + D.z * t);

        /// <summary>The router's ray as is (engine space of the stage / world; equals the biome's own space when the root sits at the origin).</summary>
        public static CivRay FromPointer(in CivPointer e) => new CivRay(e.RayOrigin, e.RayDir);

        /// <summary>
        /// The router's ray folded into the biome root's engine space: CivPointer's ray is "Unity world mirrored in X";
        /// positions in the biome script are relative to <paramref name="biomeRoot"/> (BiomeContext.Root).
        /// engine_local = WorldToEngine(root) * (Mirror * pointerEngine).  A null root returns the ray unchanged.
        /// </summary>
        public static CivRay FromPointer(in CivPointer e, Transform biomeRoot)
        {
            if (biomeRoot == null) return FromPointer(e);
            Matrix4x4 m = EngineSpace.WorldToEngine(biomeRoot) * EngineSpace.Mirror;
            return new CivRay(m.MultiplyPoint3x4(e.RayOrigin), m.MultiplyVector(e.RayDir));
        }

        /// <summary>
        /// camera.ScreenPointToRay(screenPx) converted to engine space (spec 1.1: x negated; positions relative to the root).
        /// screenPx uses the Unity convention (origin bottom-left, hero camera pixels), i.e. CivPointer.ScreenPx.
        /// </summary>
        public static CivRay FromCamera(Camera camera, Vector2 screenPx, Transform biomeRoot = null)
        {
            Ray r = camera.ScreenPointToRay(new Vector3(screenPx.x, screenPx.y, 0f));
            Matrix4x4 m = EngineSpace.WorldToEngine(biomeRoot);
            return new CivRay(m.MultiplyPoint3x4(r.origin), m.MultiplyVector(r.direction));
        }
    }
}
