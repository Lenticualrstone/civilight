using System.Collections.Generic;
using UnityEngine;

namespace Civilight.Unity.Civilight.Core
{
    /// <summary>
    /// Camera preset in ENGINE terms (viewer.html:225-228): target = (0, base + lift, 0), vertical fov 30 for a landscape
    /// view, yaw 0.62, pitch 0.5, distance 7.2, limits dist*0.7 .. dist*2.2, pitch min(0.08, pitch-0.1) .. 1.35.
    /// </summary>
    public struct CivilightCameraConfig
    {
        public float Fov;
        public float Yaw;
        public float Pitch;
        public float Distance;
        public float MinDistance;
        public float MaxDistance;
        public float MinPitch;
        public float MaxPitch;
        /// <summary>Engine-space target height (D.base + lift).</summary>
        public float TargetY;
        public float Near;
        public float Far;

        /// <summary>The viewer's defaults for the given pitch/distance (the limits follow from them).</summary>
        public static CivilightCameraConfig Viewer(float targetY, float pitch = 0.5f, float distance = 7.2f, float yaw = 0.62f, float fov = 30f)
        {
            return new CivilightCameraConfig
            {
                Fov = fov,
                Yaw = yaw,
                Pitch = pitch,
                Distance = distance,
                MinDistance = distance * 0.7f,
                MaxDistance = distance * 2.2f,
                MinPitch = Mathf.Min(0.08f, pitch - 0.1f),
                MaxPitch = 1.35f,
                TargetY = targetY,
                Near = 0.05f,
                Far = 200f,
            };
        }
    }

    /// <summary>
    /// Port of the web OrbitCamera (engine.js:1070-1187). All state is in engine space (right-handed, Y up) and is
    /// converted to Unity space once, when the transform is written (spec 1.1: Unity eye = (-x, y, z) of the engine eye).
    ///
    /// Pointer input is in dp (= the web's CSS px). The class does not know about Android; the Director's pointer router
    /// feeds it the pointers the biome did not take.
    /// </summary>
    public sealed class CivilightOrbitCamera : MonoBehaviour
    {
        public enum CameraMode
        {
            /// <summary>Drag orbits, two fingers pinch (the viewer's hero).</summary>
            Orbit,
            /// <summary>Spring tilt of +-tiltDeg driven by SetTiltGoal / device tilt (library cards in the web app).</summary>
            Tilt,
            /// <summary>Fixed camera, ignores input (grid cards here).</summary>
            Static,
        }

        private sealed class Ptr
        {
            public int Id;
            public float X, Y;
        }

        public Camera targetCamera;
        /// <summary>When false the owner drives fov / projection (grid cards use an off-centre projection).</summary>
        public bool driveFov = true;
        public CameraMode mode = CameraMode.Orbit;
        public bool deviceTilt = true;
        public float tiltDeg = 5f;

        /// <summary>Unity-space position of the stage the block sits on (grid stages are 40 m apart).</summary>
        public Vector3 StageOrigin { get; private set; }
        /// <summary>Vertical fov for a landscape or square view; portrait views widen it (FovYFor).</summary>
        public float BaseFov { get; private set; } = 30f;
        public float Yaw => _yaw;
        public float Pitch => _pitch;
        public float Distance => _distance;
        /// <summary>The web's `moving`: true while anything still has to settle (render-on-demand).</summary>
        public bool IsMoving { get; private set; }

        // Targets (what input writes) and damped values (what the matrices use).
        private float _yaw = 0.62f, _pitch = 0.5f, _distance = 7.2f;
        private Vector3 _target = new Vector3(0f, 0.6f, 0f);
        private float _y, _p, _d;
        private Vector3 _tgt;
        private float _minDistance = 5.04f, _maxDistance = 15.84f, _minPitch = 0.08f, _maxPitch = 1.35f;

        private float _yawVel;
        private bool _drag;
        private readonly List<Ptr> _ptrs = new List<Ptr>(4);
        private bool _pinchActive;
        private float _pinchSpan, _pinchDistance;

        // Spring tilt: _t position, _tv velocity, _tg goal pointer position (-1..1), _dev device tilt (-1..1).
        private float _t0, _t1, _tv0, _tv1, _tg0, _tg1;
        private float _dev0, _dev1;
        private bool _hasTiltBase;
        private float _tiltBase0, _tiltBase1;

        /// <summary>
        /// Applies a preset and snaps to it. <paramref name="stageOrigin"/> is where the block sits in Unity space.
        /// Input state is reset.
        /// </summary>
        public void Configure(in CivilightCameraConfig c, Vector3 stageOrigin, CameraMode newMode)
        {
            StageOrigin = stageOrigin;
            mode = newMode;
            BaseFov = c.Fov > 1f ? c.Fov : 30f;
            _minDistance = c.MinDistance > 0f ? c.MinDistance : 1.5f;
            _maxDistance = c.MaxDistance > _minDistance ? c.MaxDistance : _minDistance * 2f;
            _minPitch = c.MinPitch;
            _maxPitch = c.MaxPitch > _minPitch ? c.MaxPitch : 1.35f;
            _yaw = c.Yaw;
            _pitch = Mathf.Clamp(c.Pitch, _minPitch, _maxPitch);
            _distance = Mathf.Clamp(c.Distance, _minDistance, _maxDistance);
            _target = new Vector3(0f, c.TargetY, 0f);
            if (targetCamera != null && driveFov)
            {
                targetCamera.nearClipPlane = c.Near > 0f ? c.Near : 0.05f;
                targetCamera.farClipPlane = c.Far > 0f ? c.Far : 200f;
            }
            SnapToTargets();
            ResetInput();
            Apply();
            // A static camera never changes after this: no per-frame work.
            enabled = newMode != CameraMode.Static;
        }

        /// <summary>Web `set({yaw, pitch, distance, immediate:true})`; the viewer keeps yaw across biome switches.</summary>
        public void SetOrbit(float yaw, float pitch, float distance)
        {
            _yaw = yaw;
            _pitch = Mathf.Clamp(pitch, _minPitch, _maxPitch);
            _distance = Mathf.Clamp(distance, _minDistance, _maxDistance);
            SnapToTargets();
            Apply();
        }

        private void SnapToTargets()
        {
            _y = _yaw;
            _p = _pitch;
            _d = _distance;
            _tgt = _target;
            _yawVel = 0f;
            IsMoving = false;
        }

        private void ResetInput()
        {
            _ptrs.Clear();
            _drag = false;
            _pinchActive = false;
            _t0 = _t1 = _tv0 = _tv1 = _tg0 = _tg1 = 0f;
            _dev0 = _dev1 = 0f;
            _hasTiltBase = false;
        }

        /// <summary>
        /// Same as the web OrbitCamera: for aspect &lt; 1 the horizontal view keeps the base fov,
        /// fovY = 2*atan(tan(fov/2)/aspect). Both Fold 8 screens are portrait, so this always applies there.
        /// </summary>
        public static float FovYFor(float baseFovDeg, float aspect)
        {
            if (aspect >= 1f || aspect <= 0.01f) return baseFovDeg;
            float half = baseFovDeg * 0.5f * Mathf.Deg2Rad;
            return Mathf.Clamp(2f * Mathf.Atan(Mathf.Tan(half) / aspect) * Mathf.Rad2Deg, 1f, 150f);
        }

        // ───────────────────────────── input (dp) ─────────────────────────────

        public void PointerDown(int id, Vector2 dp)
        {
            if (mode == CameraMode.Static) return;
            RemovePtr(id);
            _ptrs.Add(new Ptr { Id = id, X = dp.x, Y = dp.y });
            _drag = true;
            _yawVel = 0f;
            if (_ptrs.Count == 2)
            {
                _pinchActive = true;
                _pinchSpan = Vector2.Distance(new Vector2(_ptrs[0].X, _ptrs[0].Y), new Vector2(_ptrs[1].X, _ptrs[1].Y));
                _pinchDistance = _distance;
            }
        }

        public void PointerMove(int id, Vector2 dp)
        {
            if (mode == CameraMode.Static) return;
            var p = FindPtr(id);
            if (p == null) return;
            float dx = dp.x - p.X, dy = dp.y - p.Y;
            p.X = dp.x;
            p.Y = dp.y;
            if (mode != CameraMode.Orbit) return;
            if (_ptrs.Count == 1)
            {
                _yaw -= dx * 0.008f;
                _pitch = Mathf.Clamp(_pitch + dy * 0.006f, _minPitch, _maxPitch);
                _yawVel = -dx * 0.008f * 60f;
            }
            else if (_ptrs.Count == 2 && _pinchActive)
            {
                float span = Vector2.Distance(new Vector2(_ptrs[0].X, _ptrs[0].Y), new Vector2(_ptrs[1].X, _ptrs[1].Y));
                _distance = Mathf.Clamp(_pinchDistance * (_pinchSpan / Mathf.Max(span, 1f)), _minDistance, _maxDistance);
            }
        }

        /// <summary>Up and Cancel (the web wires both to the same handler).</summary>
        public void PointerUp(int id)
        {
            if (mode == CameraMode.Static) return;
            RemovePtr(id);
            if (_ptrs.Count < 2) _pinchActive = false;
            if (_ptrs.Count == 0) _drag = false;
        }

        /// <summary>Editor / mouse wheel: distance *= exp(deltaY * 0.0012).</summary>
        public void Wheel(float deltaY)
        {
            if (mode != CameraMode.Orbit) return;
            _distance = Mathf.Clamp(_distance * Mathf.Exp(deltaY * 0.0012f), _minDistance, _maxDistance);
        }

        /// <summary>Tilt mode: pointer position relative to the view, each axis -1..1 (web `_tg`). (0,0) releases.</summary>
        public void SetTiltGoal(float x, float y)
        {
            _tg0 = Mathf.Clamp(x, -1f, 1f);
            _tg1 = Mathf.Clamp(y, -1f, 1f);
        }

        /// <summary>
        /// Device orientation in degrees, as DeviceOrientationEvent gamma / beta (engine.js:1383-1390): a slow re-centre
        /// (0.01 per event) and tilt = clamp((g - base) / 18, +-1). Only used in Tilt mode.
        /// </summary>
        public void OnDeviceOrientation(float gammaDeg, float betaDeg)
        {
            if (!_hasTiltBase)
            {
                _tiltBase0 = gammaDeg;
                _tiltBase1 = betaDeg;
                _hasTiltBase = true;
            }
            _tiltBase0 += (gammaDeg - _tiltBase0) * 0.01f;
            _tiltBase1 += (betaDeg - _tiltBase1) * 0.01f;
            _dev0 = Mathf.Clamp((gammaDeg - _tiltBase0) / 18f, -1f, 1f);
            _dev1 = Mathf.Clamp((betaDeg - _tiltBase1) / 18f, -1f, 1f);
        }

        private Ptr FindPtr(int id)
        {
            for (int i = 0; i < _ptrs.Count; i++)
                if (_ptrs[i].Id == id) return _ptrs[i];
            return null;
        }

        private void RemovePtr(int id)
        {
            for (int i = 0; i < _ptrs.Count; i++)
            {
                if (_ptrs[i].Id != id) continue;
                _ptrs.RemoveAt(i);
                return;
            }
        }

        // ───────────────────────────── update ─────────────────────────────

        private void Update()
        {
            Tick(Mathf.Min(Time.unscaledDeltaTime, 0.05f));
            Apply();
        }

        /// <summary>engine.js:1159-1176. Returns (and stores in IsMoving) whether anything is still moving.</summary>
        public bool Tick(float dt)
        {
            dt = Mathf.Min(dt, 0.05f);
            if (!_drag && Mathf.Abs(_yawVel) > 1e-4f)
            {
                _yaw += _yawVel * dt;
                _yawVel *= Mathf.Exp(-dt * 5f);
            }
            else if (!_drag)
            {
                _yawVel = 0f;
            }

            float k = 1f - Mathf.Exp(-dt * 16f);
            _y += (_yaw - _y) * k;
            _p += (_pitch - _p) * k;
            _d += (_distance - _d) * k;
            _tgt += (_target - _tgt) * k;

            bool useDev = mode == CameraMode.Tilt && deviceTilt;
            float g0 = _tg0 + (useDev ? _dev0 : 0f);
            float g1 = _tg1 + (useDev ? _dev1 : 0f);
            const float K = 110f;
            float c = 2f * Mathf.Sqrt(K) * 0.72f;
            float h = dt / 2f;
            for (int s = 0; s < 2; s++)
            {
                float a0 = -K * (_t0 - g0) - c * _tv0;
                _tv0 += a0 * h;
                _t0 += _tv0 * h;
                float a1 = -K * (_t1 - g1) - c * _tv1;
                _tv1 += a1 * h;
                _t1 += _tv1 * h;
            }

            float e = Mathf.Abs(_yaw - _y) + Mathf.Abs(_pitch - _p) + Mathf.Abs(_distance - _d) * 0.1f
                + Mathf.Abs(_t0 - g0) + Mathf.Abs(_t1 - g1) + Mathf.Abs(_tv0) + Mathf.Abs(_tv1) + Mathf.Abs(_yawVel)
                + Mathf.Abs(_target.x - _tgt.x) + Mathf.Abs(_target.y - _tgt.y) + Mathf.Abs(_target.z - _tgt.z);
            bool moving = e > 2e-4f;
            if (!moving)
            {
                _y = _yaw;
                _p = _pitch;
                _d = _distance;
                _tgt = _target;
            }
            IsMoving = moving;
            return moving;
        }

        /// <summary>engine.js:1176-1186 (matrices), written to the camera Transform in Unity space.</summary>
        private void Apply()
        {
            if (targetCamera == null) return;
            if (driveFov) targetCamera.fieldOfView = FovYFor(BaseFov, targetCamera.aspect);

            float td = tiltDeg * Mathf.Deg2Rad;
            float y = _y + _t0 * td;
            float p = Mathf.Clamp(_p + _t1 * td, -1.5f, 1.55f);
            float cp = Mathf.Cos(p);
            // Engine-space eye, then x negated (EngineSpace.ToUnityPos, spec 1.1) and moved to the stage.
            var eyeEngine = _tgt + new Vector3(_d * cp * Mathf.Sin(y), _d * Mathf.Sin(p), _d * cp * Mathf.Cos(y));
            Vector3 eye = StageOrigin + new Vector3(-eyeEngine.x, eyeEngine.y, eyeEngine.z);
            Vector3 look = StageOrigin + new Vector3(-_tgt.x, _tgt.y, _tgt.z);
            var tr = targetCamera.transform;
            tr.position = eye;
            tr.LookAt(look, Vector3.up);
        }
    }
}
