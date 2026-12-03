using Civilight.Unity.Core;
using UnityEngine;

namespace Civilight.Unity.Interaction
{
    /// <summary>
    /// Orbit + inertial drag + pinch zoom + spring tilt + water ripple tap controller
    /// for Hero / Detail mode. Disabled in Grid mode to keep frame budget minimal.
    /// </summary>
    public sealed class BlockOrbitController : MonoBehaviour
    {
        public Camera targetCamera;
        public Vector3 focusTarget = new Vector3(0f, 0.3f, 0f);
        public float yaw = 0.62f;
        public float pitch = 0.5f;
        public float distance = 7.2f;
        public float minDistance = 5.04f;
        public float maxDistance = 15.84f;
        public float minPitch = 0.08f;
        public float maxPitch = 1.35f;
        /// <summary>Vertical fov for a landscape-or-square view (viewer.html: 30); portrait views widen it.</summary>
        public float baseFov = 30f;
        /// <summary>When false the controller leaves fieldOfView alone (the Director drives an off-centre projection).</summary>
        public bool driveFov = true;
        public bool interactive = true;

        private float _yawVel;
        private float _pitchVel;
        private float _idleBreath;
        private static readonly int RippleOriginId = Shader.PropertyToID("_RippleOrigin");
        private static readonly int RippleStrengthId = Shader.PropertyToID("_RippleStrength");
        private float _rippleStrength;

        /// <summary>
        /// Same as the web OrbitCamera: for aspect &lt; 1 the horizontal view keeps the base fov,
        /// fovY = 2·atan(tan(fov/2)/aspect). Both Fold 8 screens are portrait, so this applies there.
        /// </summary>
        public static float FovYFor(float baseFovDeg, float aspect)
        {
            if (aspect >= 1f || aspect <= 0.01f) return baseFovDeg;
            float half = baseFovDeg * 0.5f * Mathf.Deg2Rad;
            return Mathf.Clamp(2f * Mathf.Atan(Mathf.Tan(half) / aspect) * Mathf.Rad2Deg, 1f, 150f);
        }

        /// <summary>Applies the viewer.html camera preset: target (world) = focus, fov/yaw/pitch/distance and limits.</summary>
        public void Configure(Vector3 focus, CameraMeta meta, bool enableInteraction)
        {
            meta ??= new CameraMeta();
            focusTarget = focus;
            baseFov = meta.fov > 1f ? meta.fov : 30f;
            float dist = meta.distance > 0.1f ? meta.distance : 7.2f;
            float p = meta.pitch;
            minDistance = meta.minDistance > 0f ? meta.minDistance : dist * 0.7f;
            maxDistance = meta.maxDistance > 0f ? meta.maxDistance : dist * 2.2f;
            minPitch = meta.minPitch >= 0f ? meta.minPitch : Mathf.Min(0.08f, p - 0.1f);
            maxPitch = meta.maxPitch > 0f ? meta.maxPitch : 1.35f;
            yaw = meta.yaw;
            pitch = Mathf.Clamp(p, minPitch, maxPitch);
            distance = Mathf.Clamp(dist, minDistance, maxDistance);
            interactive = enableInteraction;
            _yawVel = 0f;
            _pitchVel = 0f;
            ApplyCameraTransform();
        }

        public void OnDrag(float dxNorm, float dyNorm)
        {
            if (!interactive) return;
            // Prototype OrbitCamera: yaw -= dx (engine terms; ApplyCameraTransform mirrors into Unity space).
            _yawVel = -dxNorm * 4.5f;
            _pitchVel = dyNorm * 3.2f;
        }

        public void OnPinch(float scaleFactor)
        {
            if (!interactive || scaleFactor <= 0.01f) return;
            distance = Mathf.Clamp(distance / scaleFactor, minDistance, maxDistance);
        }

        public void OnTap(float normX, float normY)
        {
            if (!interactive || targetCamera == null) return;
            var ray = targetCamera.ViewportPointToRay(new Vector3(normX, 1f - normY, 0f));
            if (Physics.Raycast(ray, out var hit, 30f))
            {
                Shader.SetGlobalVector(RippleOriginId, new Vector4(hit.point.x, hit.point.y, hit.point.z, Time.time));
                _rippleStrength = 1.4f;
                Shader.SetGlobalFloat(RippleStrengthId, _rippleStrength);
            }
        }

        private void Update()
        {
            float dt = Time.deltaTime;
            _idleBreath += dt;

            // Gentle inertial decay
            yaw += _yawVel * dt;
            pitch = Mathf.Clamp(pitch + _pitchVel * dt, minPitch, maxPitch);
            _yawVel = Mathf.Lerp(_yawVel, 0f, 1f - Mathf.Exp(-7f * dt));
            _pitchVel = Mathf.Lerp(_pitchVel, 0f, 1f - Mathf.Exp(-7f * dt));

            if (!interactive)
            {
                // Subtle alive sway in Grid mode
                yaw += dt * 0.08f;
            }

            if (_rippleStrength > 0.001f)
            {
                _rippleStrength = Mathf.MoveTowards(_rippleStrength, 0f, dt * 0.7f);
                Shader.SetGlobalFloat(RippleStrengthId, _rippleStrength);
            }

            ApplyCameraTransform();
        }

        private void ApplyCameraTransform()
        {
            if (targetCamera == null) return;
            if (driveFov) targetCamera.fieldOfView = FovYFor(baseFov, targetCamera.aspect);
            float cp = Mathf.Cos(pitch);
            float sp = Mathf.Sin(pitch);
            float cy = Mathf.Cos(yaw);
            // yaw is in the prototype's (right-handed) terms; glTFast mirrors X on import, so the Unity eye is
            // the engine eye with x negated, i.e. sin(-yaw).
            float sy = -Mathf.Sin(yaw);
            var offset = new Vector3(distance * cp * sy, distance * sp, distance * cp * cy);
            targetCamera.transform.position = focusTarget + offset;
            targetCamera.transform.LookAt(focusTarget);
        }
    }
}
