using UnityEngine;

namespace Civilight.Unity.Civilight.Core
{
    /// <summary>
    /// The one place that converts between ENGINE space (the web prototype: right-handed, Y up; scene.json, biome
    /// logic, Civilight HLSL) and Unity space (spec 1.1). glTFast imports glTF by negating X:
    /// position (x,y,z) -> (-x,y,z), rotation (x,y,z,w) -> (x,-y,-z,w), winding reversed. The camera/pointer code
    /// (CivilightOrbitCamera, CivilightPointerRouter) uses the same convention inline.
    ///
    /// Positions are relative to the biome root: <see cref="WorldToEngine"/> folds the root's transform in, so a biome
    /// instantiated in a grid stage 40 m away still sees its own engine origin. The shaders get the same matrix as
    /// _CivWorldToEngine (CivilightFrame).
    /// </summary>
    public static class EngineSpace
    {
        /// <summary>The X mirror (its own inverse).</summary>
        public static readonly Matrix4x4 Mirror = Matrix4x4.Scale(new Vector3(-1f, 1f, 1f));

        public static Vector3 ToUnityPos(Vector3 p) => new Vector3(-p.x, p.y, p.z);
        public static Vector3 ToUnityDir(Vector3 d) => new Vector3(-d.x, d.y, d.z);
        public static Quaternion ToUnityRot(Quaternion q) => new Quaternion(q.x, -q.y, -q.z, q.w);

        public static Vector3 ToEnginePos(Vector3 p) => new Vector3(-p.x, p.y, p.z);
        public static Vector3 ToEngineDir(Vector3 d) => new Vector3(-d.x, d.y, d.z);
        public static Quaternion ToEngineRot(Quaternion q) => new Quaternion(q.x, -q.y, -q.z, q.w);

        public static Vector3 ToUnityPos(float[] p) => p != null && p.Length >= 3 ? new Vector3(-p[0], p[1], p[2]) : Vector3.zero;
        public static Vector3 Vec3(float[] p, Vector3 fallback = default) => p != null && p.Length >= 3 ? new Vector3(p[0], p[1], p[2]) : fallback;

        /// <summary>Unity world -> engine space of the biome under <paramref name="root"/> (null root = world origin).</summary>
        public static Matrix4x4 WorldToEngine(Transform root) => root != null ? Mirror * root.worldToLocalMatrix : Mirror;

        /// <summary>Engine space of the biome under <paramref name="root"/> -> Unity world.</summary>
        public static Matrix4x4 EngineToWorld(Transform root) => root != null ? root.localToWorldMatrix * Mirror : Mirror;

        /// <summary>Engine-space local transform (position, Euler XYZ as the engine's T·Rz·Ry·Rx·S) -> Unity localPosition/localRotation.</summary>
        public static void ApplyEngineTransform(Transform t, Vector3 position, Vector3 eulerXYZ, Vector3 scale)
        {
            t.localPosition = ToUnityPos(position);
            t.localRotation = ToUnityRot(EngineEulerToQuat(eulerXYZ));
            t.localScale = scale;
        }

        /// <summary>Engine Euler (radians) to an engine-space quaternion for T·Rz·Ry·Rx·S (spec 0.3).</summary>
        public static Quaternion EngineEulerToQuat(Vector3 r)
        {
            float cx = Mathf.Cos(r.x * 0.5f), sx = Mathf.Sin(r.x * 0.5f);
            float cy = Mathf.Cos(r.y * 0.5f), sy = Mathf.Sin(r.y * 0.5f);
            float cz = Mathf.Cos(r.z * 0.5f), sz = Mathf.Sin(r.z * 0.5f);
            return new Quaternion(
                sx * cy * cz - cx * sy * sz,
                cx * sy * cz + sx * cy * sz,
                cx * cy * sz - sx * sy * cz,
                cx * cy * cz + sx * sy * sz);
        }
    }
}
