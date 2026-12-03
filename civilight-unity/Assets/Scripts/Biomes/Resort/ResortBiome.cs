using System;
using UnityEngine;
using UnityEngine.Scripting;
using global::Civilight.Unity.Civilight.Core;

namespace Civilight.Unity.Biomes.Resort
{
    /// <summary>
    /// 휴양지 (scenes/resort.js createResort). The static diorama (floor, terrain, skirt, basin, villa, loungers, parasols,
    /// palm trunks) comes from the glb as Civilight/Standard items; this script owns what the web scene does at run time:
    ///   - the water: sea + infinity pool, one mesh and one shader (Civilight/ResortWater, onTransparent draw → queue 3100),
    ///     animated purely from frame time (no sim);
    ///   - palm crown sway (resort.js:755-763): each of the 4 palms swings its crown AND hub (the 8 anim items) by the
    ///     same Euler angles around the trunk top, rx = sway·(0.035·sin(0.8t + ph) + 0.012·sin(2.1t + 2ph)),
    ///     rz = sway·0.03·sin(0.63t + 1.7ph), ry = yaw0 + sway·0.02·sin(0.5t + ph); yaw0 = 0.9·seed, ph = 1.3·seed (seed 1..4);
    ///   - viewer params: absorption, refraction, caustics, swell (through the water uniform), sway. seed changes the layout
    ///     and needs a re-extraction.
    /// There is no tap or press in the web scene.
    /// </summary>
    [Preserve]
    [CivilightBiome("resort")]
    public sealed class ResortBiome : ICivilightBiome
    {
        public string Id => "resort";

        private const int PalmCount = 4;
        // glb item indices of (crown, hub) per palm, used only when the adapter keys (palm:N:crown / palm:N:hub) are missing.
        private static readonly string[] FallbackCrown = { "16", "19", "22", "25" };
        private static readonly string[] FallbackHub = { "17", "20", "23", "26" };

        private sealed class Palm
        {
            public Transform Crown, Hub;
            public double Yaw0, Phase;
        }

        private BiomeContext _ctx;
        private ResortWater _water;
        private readonly Palm[] _palms = new Palm[PalmCount];
        private float _sway = 1f;
        private float _lastT = float.NaN;

        [Preserve]
        public ResortBiome() { }

        public void Setup(BiomeContext ctx)
        {
            _ctx = ctx;
            _sway = ctx.Param("sway", 1f);
            _lastT = float.NaN;
            for (int i = 0; i < PalmCount; i++)
            {
                int seed = i + 1;   // PALMS rows carry seeds 1..4 (resort.js:49-52)
                var p = new Palm
                {
                    Crown = ctx.Find("palm:" + i + ":crown") ?? ctx.Find(FallbackCrown[i]),
                    Hub = ctx.Find("palm:" + i + ":hub") ?? ctx.Find(FallbackHub[i]),
                    Yaw0 = seed * 0.9,
                    Phase = seed * 1.3,
                };
                if (p.Crown == null || p.Hub == null)
                    Debug.LogWarning($"[Civilight] resort: palm {i} crown/hub node not found; it will not sway.");
                _palms[i] = p;
            }

            _water = ResortWater.Create(ctx,
                ctx.Param("absorption", float.NaN),
                ctx.Param("refraction", float.NaN),
                ctx.Param("caustics", float.NaN),
                ctx.Param("swell", float.NaN));
        }

        public void Tick(float t, float dt)
        {
            _water?.UpdateRootMatrix();
            if (t == _lastT) return;   // update(t) guard, resort.js:753
            _lastT = t;
            double tt = t;
            double sway = _sway;
            for (int i = 0; i < PalmCount; i++)
            {
                var c = _palms[i];
                if (c == null) continue;
                double rx = sway * 0.035 * Math.Sin(tt * 0.8 + c.Phase) + sway * 0.012 * Math.Sin(tt * 2.1 + c.Phase * 2.0);
                double rz = sway * 0.03 * Math.Sin(tt * 0.63 + c.Phase * 1.7);
                double ry = c.Yaw0 + sway * 0.02 * Math.Sin(tt * 0.5 + c.Phase);
                var rot = EngineSpace.ToUnityRot(EngineSpace.EngineEulerToQuat(new Vector3((float)rx, (float)ry, (float)rz)));
                if (c.Crown != null) c.Crown.localRotation = rot;
                if (c.Hub != null) c.Hub.localRotation = rot;
            }
        }

        public bool OnPointer(in CivPointer e) => false;

        public void Dispose()
        {
            _water?.Dispose();
            _water = null;
            _ctx = null;
        }
    }
}
