using UnityEngine;

namespace Civilight.Unity.Biomes.Cave
{
    /// <summary>
    /// crystal-cave.js CvU (COMMON_WGSL :1161-1176, fillStatic :1914-1931) as per-material uniforms of the cave shaders
    /// (Shaders/Biomes/Cave/CaveCommon.hlsl). Starts from the block the web scene uploaded (sidecar 'crystal-cave'); the live
    /// viewer params (glow, pulse, chime, sparkle, beam, motes, absorption, caustics, ripple, mirror, refraction) overwrite
    /// their slots exactly where fillStatic writes them. The tap rings are the crystal chime properties (CrystalSet.ApplyChimeTo).
    /// </summary>
    internal sealed class CaveUniforms
    {
        private static readonly int PrmId = Shader.PropertyToID("_CvPrm");
        private static readonly int Sh0Id = Shader.PropertyToID("_CvSh0");
        private static readonly int Sh1Id = Shader.PropertyToID("_CvSh1");
        private static readonly int Sh2Id = Shader.PropertyToID("_CvSh2");
        private static readonly int WaterId = Shader.PropertyToID("_CvWater");
        private static readonly int Wat2Id = Shader.PropertyToID("_CvWat2");
        private static readonly int MiscId = Shader.PropertyToID("_CvMisc");
        private static readonly int ColsId = Shader.PropertyToID("_CvCols");
        private static readonly int DripId = Shader.PropertyToID("_CvDrip");
        private static readonly int DripTId = Shader.PropertyToID("_CvDripT");
        private static readonly int SegAId = Shader.PropertyToID("_CvSegA");
        private static readonly int SegBId = Shader.PropertyToID("_CvSegB");
        private static readonly int E2WId = Shader.PropertyToID("_CvE2W");
        private static readonly int ChimePId = Shader.PropertyToID("_ChimeP");

        public Vector4 Prm, Sh0, Sh1, Sh2, Water, Wat2, Misc;
        public readonly Vector4[] Cols = new Vector4[4];
        public readonly Vector4[] Drip = new Vector4[8];
        public readonly Vector4[] DripT = new Vector4[8];
        public readonly Vector4[] SegA = new Vector4[16];
        public readonly Vector4[] SegB = new Vector4[16];

        /// <summary>Number of falling drops (CvU sh2.w).</summary>
        public int DripCount => Mathf.Clamp(Mathf.RoundToInt(Sh2.w), 0, 8);

        public CaveUniforms(float[] block)
        {
            if (block != null && block.Length >= CaveData.BlockFloats)
            {
                Prm = V(block, 0); Sh0 = V(block, 4); Sh1 = V(block, 8); Sh2 = V(block, 12);
                Water = V(block, 16); Wat2 = V(block, 20); Misc = V(block, 24);
                for (int i = 0; i < 4; i++) Cols[i] = V(block, CaveData.OffCols + i * 4);
                for (int i = 0; i < 8; i++) { Drip[i] = V(block, CaveData.OffDrip + i * 4); DripT[i] = V(block, CaveData.OffDripT + i * 4); }
                for (int i = 0; i < 16; i++) { SegA[i] = V(block, CaveData.OffSegA + i * 4); SegB[i] = V(block, CaveData.OffSegB + i * 4); }
            }
            else
            {
                // web defaults for the static fields (the scene-dependent ones need the sidecar: no drips, no mirror segments)
                Prm = new Vector4(1f, 0.06f, 1f, 1f);
                Sh0 = new Vector4(0.04f, 0.2371f, 0.1f, 0.1f);
                Sh1 = new Vector4(-0.29584f, 0.9245f, -0.24037f, 2.2f);
                Sh2 = new Vector4(0.2371f, 2.312f, 1f, 0f);
                Water = new Vector4(0.042311f, 0.341914f, 0.514918f, 1.6f);
                Wat2 = new Vector4(1f, 1f, 1f, 1f);
                Misc = new Vector4(0f, 0.012f, 1f, 0f);
                Cols[0] = new Vector4(0.391572f, 0.686685f, 0.854993f, 0f);
                Cols[1] = new Vector4(0.47932f, 0.313989f, 1f, 0f);
                Cols[2] = new Vector4(0.726208f, 0.859008f, 0.934747f, 0f);
                Cols[3] = new Vector4(1f, 1f, 1f, 0f);
                for (int i = 0; i < 8; i++) DripT[i] = new Vector4(1f, 0f, 0.5f, 0f);
            }
        }

        private static Vector4 V(float[] f, int o) => new Vector4(f[o], f[o + 1], f[o + 2], f[o + 3]);

        /// <summary>fillStatic's option slots (createCrystalCave opts with the viewer defaults).</summary>
        public void SetParams(float glow, float pulse, float chime, float sparkle, float beam, float motes,
            float absorption, float caustics, float ripple, float mirror, float refraction)
        {
            Prm = new Vector4(glow, pulse, chime, sparkle);
            Sh1.w = 2.2f * beam;
            Sh2.z = motes;
            Water.w = absorption;
            Wat2 = new Vector4(caustics, ripple, mirror, refraction);
        }

        /// <summary>keyCols(): main, accent, main towards white 0.55, white (linear).</summary>
        public void SetKeyColors(Vector3 main, Vector3 accent)
        {
            var q = Vector3.Lerp(main, Vector3.one, 0.55f);
            Cols[0] = new Vector4(main.x, main.y, main.z, 0f);
            Cols[1] = new Vector4(accent.x, accent.y, accent.z, 0f);
            Cols[2] = new Vector4(q.x, q.y, q.z, 0f);
            Cols[3] = new Vector4(1f, 1f, 1f, 0f);
        }

        public void ApplyTo(Material m)
        {
            if (m == null) return;
            m.SetVector(PrmId, Prm);
            m.SetVector(Sh0Id, Sh0);
            m.SetVector(Sh1Id, Sh1);
            m.SetVector(Sh2Id, Sh2);
            m.SetVector(WaterId, Water);
            m.SetVector(Wat2Id, Wat2);
            m.SetVector(MiscId, Misc);
            m.SetVectorArray(ColsId, Cols);
            m.SetVectorArray(DripId, Drip);
            m.SetVectorArray(DripTId, DripT);
            m.SetVectorArray(SegAId, SegA);
            m.SetVectorArray(SegBId, SegB);
        }

        public static void SetEngineToWorld(Material m, Matrix4x4 e2w)
        {
            if (m != null) m.SetMatrix(E2WId, e2w);
        }

        /// <summary>_ChimeP.x = CvU prm.z (the live chime strength), y = ring speed 0.9 (cave).</summary>
        public void ApplyChimeStrength(Material m)
        {
            if (m != null) m.SetVector(ChimePId, new Vector4(Prm.z, 0.9f, 0f, 0f));
        }
    }
}
