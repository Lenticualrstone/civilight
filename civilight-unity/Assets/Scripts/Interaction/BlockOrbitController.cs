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
        public float yaw = 0.7f;
        public float pitch = 0.42f;
        public float distance = 7.0f;
        public float minDistance = 2.6f;
        public float maxDistance = 14.0f;
        public float minPitch = 0.05f;
        public float maxPitch = 1.38f;
        public bool interactive = true;

        private float _yawVel;
        private float _pitchVel;
        private float _idleBreath;
        private static readonly int RippleOriginId = Shader.PropertyToID("_RippleOrigin");
        private static readonly int RippleStrengthId = Shader.PropertyToID("_RippleStrength");
        private float _rippleStrength;

        public void Configure(float lift, float initPitch, float initDistance, bool enableInteraction)
        {
            focusTarget = new Vector3(0f, lift, 0f);
            pitch = Mathf.Clamp(initPitch, minPitch, maxPitch);
            distance = Mathf.Clamp(initDistance, minDistance, maxDistance);
            interactive = enableInteraction;
            _yawVel = 0f;
            _pitchVel = 0f;
            ApplyCameraTransform();
        }

        public void OnDrag(float dxNorm, float dyNorm)
        {
            if (!interactive) return;
            _yawVel = dxNorm * 4.5f;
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
            float cp = Mathf.Cos(pitch);
            float sp = Mathf.Sin(pitch);
            float cy = Mathf.Cos(yaw);
            float sy = Mathf.Sin(yaw);
            var offset = new Vector3(distance * cp * sy, distance * sp, distance * cp * cy);
            targetCamera.transform.position = focusTarget + offset;
            targetCamera.transform.LookAt(focusTarget);
        }
    }
}
