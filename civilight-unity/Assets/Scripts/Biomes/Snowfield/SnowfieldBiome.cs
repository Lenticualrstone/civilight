using UnityEngine;
using UnityEngine.Scripting;
using global::Civilight.Unity.Civilight.Core;
using global::Civilight.Unity.Civilight.Shared.Particles;

namespace Civilight.Unity.Biomes.Snowfield
{
    /// <summary>
    /// 빙원 (scenes/snowfield.js createSnowfield). The static diorama (floor, snow terrain, skirt, the two transmissive ice
    /// volumes with innerFaces = items 3 and 4) comes from the glb as Civilight/Standard items. This script owns what the
    /// web scene does at run time: nothing on the CPU (scene.update is empty, no press reaction, tap = false) but the two
    /// always-on stateless GPU draws in onTransparent order:
    ///   1. snowfield-drift   = the shared sand wind in snow mode (CivSandWind from the sidecar "snowfield-drift"), order 0;
    ///   2. snowfield-blizzard = flakes, gusts and whiteout haze (Civilight/Particles/Blizzard), order 1.
    /// Viewer params applied live: blizzard (airborne strength), drift (ground drift strength), speed (blizzard speed and
    /// drift speed 1.6x), haze (whiteout puffs), iceDepth (blue absorption distance: ridge = v, blocks = 1.5 v) and ice
    /// (hides the ridge and the blocks). seed changes the layout and needs a re-extraction.
    /// </summary>
    [Preserve]
    [CivilightBiome("snowfield")]
    public sealed class SnowfieldBiome : ICivilightBiome
    {
        public string Id => "snowfield";

        private const string DriftEntry = "snowfield-drift";
        private const int DriftOrder = 0;
        private static readonly int AttenDistId = Shader.PropertyToID("_AttenDist");

        private BiomeContext _ctx;
        private SnowBlizzard _blizzard;
        private CivSandWind _drift;

        // last applied params
        private float _pBlizzard = 1f, _pDrift = 1f, _pSpeed = 1f, _pHaze = 1f, _pIceDepth = 0.2f, _pIce = 1f;

        [Preserve]
        public SnowfieldBiome() { }

        public void Setup(BiomeContext ctx)
        {
            _ctx = ctx;
            _pBlizzard = ctx.Param("blizzard", 1f);
            _pDrift = ctx.Param("drift", 1f);
            _pSpeed = ctx.Param("speed", 1f);
            _pHaze = ctx.Param("haze", 1f);
            _pIceDepth = ctx.Param("iceDepth", 0.2f);
            _pIce = ctx.Param("ice", 1f);

            BuildDrift();
            _blizzard = new SnowBlizzard(ctx);
            _blizzard.SetStrength(_pBlizzard);
            _blizzard.SetSpeed(_pSpeed);
            _blizzard.SetHaze(_pHaze);
            ApplyIce();
        }

        public void Tick(float t, float dt)
        {
            // Nothing moves on the CPU (the web update is empty); only follow live param changes from the host.
            if (_ctx == null) return;
            float blizzard = _ctx.Param("blizzard", 1f), drift = _ctx.Param("drift", 1f), speed = _ctx.Param("speed", 1f);
            float haze = _ctx.Param("haze", 1f), iceDepth = _ctx.Param("iceDepth", 0.2f), ice = _ctx.Param("ice", 1f);
            if (blizzard != _pBlizzard) { _pBlizzard = blizzard; _blizzard?.SetStrength(blizzard); }
            if (haze != _pHaze) { _pHaze = haze; _blizzard?.SetHaze(haze); }
            if (speed != _pSpeed || drift != _pDrift)
            {
                bool speedChanged = speed != _pSpeed;
                _pSpeed = speed; _pDrift = drift;
                if (speedChanged) _blizzard?.SetSpeed(speed);
                if (speedChanged) BuildDrift();      // the web bakes the drift speed (1.6 * speed) into the draw
                else _drift?.SetStrength(drift);
            }
            if (iceDepth != _pIceDepth || ice != _pIce) { _pIceDepth = iceDepth; _pIce = ice; ApplyIce(); }
        }

        public bool OnPointer(in CivPointer e)
        {
            return false;   // tap = false, no press reaction in snowfield.js
        }

        public void Dispose()
        {
            _blizzard?.Dispose();
            _blizzard = null;
            _drift?.Dispose();
            _drift = null;
            _ctx = null;
        }

        /// <summary>(Re)creates the drift from the sidecar; wind.w = 1.6 * speed, wind.z = drift strength (createSandWind cfg).</summary>
        private void BuildDrift()
        {
            _drift?.Dispose();
            _drift = null;
            var data = _ctx.Data;
            var wu = data != null ? data.Floats(DriftEntry) : null;
            var hm = data != null ? data.Floats(DriftEntry + "-hm") : null;
            var pt = data != null ? data.Floats(DriftEntry + "-pt") : null;
            if (wu == null || wu.Length < 20 || hm == null || pt == null || pt.Length < 4)
            {
                Debug.LogWarning("[Civilight] snowfield: sidecar entries 'snowfield-drift(-hm,-pt)' missing; no ground drift.");
                return;
            }
            wu[7] = 1.6f * _pSpeed;
            _drift = new CivSandWind(_ctx.Root, _ctx.Layer, DriftEntry, wu, hm, pt, DriftOrder, Mathf.Max(0f, _pDrift));
        }

        /// <summary>opts.ice (items 3 ridge, 4 blocks) and opts.iceDepth (attenuationDistance: ridge v, blocks 1.5 v).</summary>
        private void ApplyIce()
        {
            bool on = _pIce >= 0.5f;
            Tune(_ctx.Find("3"), on, _pIceDepth);
            Tune(_ctx.Find("4"), on, _pIceDepth * 1.5f);
        }

        private static void Tune(Transform node, bool on, float atten)
        {
            if (node == null) return;
            if (node.gameObject.activeSelf != on) node.gameObject.SetActive(on);
            var n = node.GetComponent<CivilightNode>();
            if (n != null && n.MainMaterial != null) n.MainMaterial.SetFloat(AttenDistId, atten);
        }
    }
}
