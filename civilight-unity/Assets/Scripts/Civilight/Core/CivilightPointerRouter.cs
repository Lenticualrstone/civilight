using System;
using System.Collections.Generic;
using UnityEngine;

namespace Civilight.Unity.Civilight.Core
{
    /// <summary>
    /// The hero's pointer routing, 1:1 with viewer.html:235-257 and the OrbitCamera handlers:
    ///  - A press is first OFFERED to the biome (CivPointer Down). If it returns true the pointer is owned: its moves, up
    ///    and cancel go to the biome only and the camera never sees it. The offer is made only while no pointer is owned
    ///    (`own.size === 0`), so a second finger that arrives during a water press goes to the camera.
    ///  - Tap-only biomes (scene.json `tap`: cave, cforest, mesa) never get Down/Move/Up. They get one synthesised event
    ///    (Down or Tap, from `tapType`) on a release within 8 px and 450 ms of the press (a single slot, like the web's
    ///    `tapStart`); the camera orbits as usual.
    ///  - Everything not owned drives the orbit camera.
    /// </summary>
    public sealed class CivilightPointerRouter
    {
        public const float TapMaxDp = 8f;
        public const double TapMaxSec = 0.45;

        private readonly Camera _camera;
        private readonly CivilightOrbitCamera _orbit;
        private readonly Func<CivPointer, bool> _offerToBiome;
        private readonly HashSet<int> _own = new HashSet<int>();

        private bool _tapOnly;
        private CivPointerKind _tapKind = CivPointerKind.Down;
        private bool _tapArmed;
        private Vector2 _tapStartDp;
        private double _tapStartSec;

        public CivilightPointerRouter(Camera camera, CivilightOrbitCamera orbit, Func<CivPointer, bool> offerToBiome)
        {
            _camera = camera;
            _orbit = orbit;
            _offerToBiome = offerToBiome;
        }

        /// <summary>New hero: forget owned pointers and the tap slot. tapType is scene.json's ("" | "pointerdown" | "tap").</summary>
        public void Reset(bool tapOnly, string tapType)
        {
            _own.Clear();
            _tapArmed = false;
            _tapOnly = tapOnly;
            _tapKind = tapType == "tap" ? CivPointerKind.Tap : CivPointerKind.Down;
        }

        /// <summary>Returns true when the biome took the pointer (the camera will not orbit with it).</summary>
        public bool Down(int id, Vector2 px, Vector2 boxPx, float density, double tSec)
        {
            Vector2 dp = ToDp(px, density);
            if (_tapOnly)
            {
                _tapArmed = true;
                _tapStartDp = dp;
                _tapStartSec = tSec;
            }
            else
            {
                _tapArmed = false;
            }

            if (!_tapOnly && _own.Count == 0)
            {
                var e = Make(CivPointerKind.Down, id, px, boxPx, density, tSec);
                if (_offerToBiome(e))
                {
                    _own.Add(id);
                    return true;
                }
            }
            _orbit.PointerDown(id, dp);
            return false;
        }

        public void Move(int id, Vector2 px, Vector2 boxPx, float density, double tSec)
        {
            if (_own.Contains(id))
                _offerToBiome(Make(CivPointerKind.Move, id, px, boxPx, density, tSec));
            else
                _orbit.PointerMove(id, ToDp(px, density));
        }

        public void Up(int id, Vector2 px, Vector2 boxPx, float density, double tSec)
        {
            if (_tapOnly && _tapArmed)
            {
                _tapArmed = false;
                bool still = Vector2.Distance(ToDp(px, density), _tapStartDp) < TapMaxDp;
                bool quick = tSec - _tapStartSec < TapMaxSec;
                if (still && quick) _offerToBiome(Make(_tapKind, id, px, boxPx, density, tSec));
            }
            End(CivPointerKind.Up, id, px, boxPx, density, tSec);
        }

        public void Cancel(int id, Vector2 px, Vector2 boxPx, float density, double tSec)
        {
            _tapArmed = false;
            End(CivPointerKind.Cancel, id, px, boxPx, density, tSec);
        }

        private void End(CivPointerKind kind, int id, Vector2 px, Vector2 boxPx, float density, double tSec)
        {
            if (_own.Remove(id))
                _offerToBiome(Make(kind, id, px, boxPx, density, tSec));
            _orbit.PointerUp(id);
        }

        private static Vector2 ToDp(Vector2 px, float density) => px / Mathf.Max(density, 0.1f);

        private CivPointer Make(CivPointerKind kind, int id, Vector2 px, Vector2 boxPx, float density, double tSec)
        {
            float nx = px.x / Mathf.Max(boxPx.x, 1f);
            float ny = px.y / Mathf.Max(boxPx.y, 1f);          // y down, like the web's clientY
            float vy = 1f - ny;                                 // Unity viewport: origin bottom-left
            Ray ray = _camera.ViewportPointToRay(new Vector3(nx, vy, 0f));
            // Unity space -> engine space: x negated (EngineSpace.ToUnityDir is its own inverse, spec 1.1).
            var origin = new Vector3(-ray.origin.x, ray.origin.y, ray.origin.z);
            var dir = new Vector3(-ray.direction.x, ray.direction.y, ray.direction.z);
            var screen = new Vector2(nx * _camera.pixelWidth, vy * _camera.pixelHeight);
            return new CivPointer(kind, id, screen, px / Mathf.Max(density, 0.1f), origin, dir, tSec);
        }
    }
}
