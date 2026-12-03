using System;
using System.Collections.Generic;
using Civilight.Unity.Civilight.Core;
using UnityEngine;

namespace Civilight.Unity.Core
{
    /// <summary>The Civilight template materials under Resources/CivilightMaterials (created by CivilightProjectSetup).</summary>
    public sealed class CivilightMaterialSet
    {
        /// <summary>Civilight/Standard: every engine item (BiomeLoader clones and fills it per glb material).</summary>
        public Material Standard;
        /// <summary>Civilight/Backdrop (CivilightDirector).</summary>
        public Material Backdrop;

        public static CivilightMaterialSet Load()
        {
            var set = new CivilightMaterialSet
            {
                Standard = Resources.Load<Material>("CivilightMaterials/Standard"),
                Backdrop = Resources.Load<Material>("CivilightMaterials/Backdrop"),
            };
            if (set.Standard == null) Debug.LogError("[Civilight] Resources/CivilightMaterials/Standard missing (run Civilight › Set Up Project).");
            if (set.Backdrop == null) Debug.LogWarning("[Civilight] Resources/CivilightMaterials/Backdrop missing.");
            return set;
        }
    }

    /// <summary>
    /// glTFast material generator that never touches glTFast's own shaders (they are not in the player build): each glTF
    /// material becomes an opaque Civilight/Standard material filled from the glb's own material extras (looked up by
    /// name, unique per glb: "&lt;name&gt;_&lt;index&gt;" / "mat_&lt;index&gt;"). BiomeLoader then re-binds every renderer
    /// with <see cref="CivilightMaterialBinder"/> (transmissive, innerFaces, vertex-colour presence) and destroys these.
    /// </summary>
    public sealed class CivilightMaterialGenerator : GLTFast.Materials.IMaterialGenerator
    {
        private readonly CivilightMaterialBinder _binder;
        private readonly Dictionary<string, int> _indexByName = new Dictionary<string, int>(StringComparer.Ordinal);
        private readonly GlbDoc _doc;
        private readonly Dictionary<Material, int> _generated = new Dictionary<Material, int>();

        public CivilightMaterialGenerator(CivilightMaterialBinder binder, GlbDoc doc)
        {
            _binder = binder;
            _doc = doc ?? new GlbDoc();
            for (int i = 0; i < _doc.materials.Length; i++)
            {
                var n = _doc.materials[i]?.name;
                if (!string.IsNullOrEmpty(n) && !_indexByName.ContainsKey(n)) _indexByName[n] = i;
            }
        }

        /// <summary>glTF material index a generated material came from (-1 = default / unknown).</summary>
        public int IndexOf(Material m)
        {
            if (m == null) return -1;
            return _generated.TryGetValue(m, out var i) ? i : -1;
        }

        public IEnumerable<Material> Generated => _generated.Keys;

        /// <summary>The resolved engine material for a glTF material index (defaults for -1).</summary>
        public CivMaterialDesc DescOf(int index)
        {
            if (index < 0 || index >= _doc.materials.Length) return new CivMaterialDesc { Name = "default" };
            return CivMaterialDesc.FromJson(_doc.materials[index]);
        }

        public Material GetDefaultMaterial(bool pointsSupport = false)
        {
            var m = _binder.Create(new CivMaterialDesc { Name = "default" }, CivilightMaterialBinder.Mode.Opaque);
            if (m != null) _generated[m] = -1;
            return m;
        }

        public Material GenerateMaterial(
            GLTFast.Schema.MaterialBase gltfMaterial,
            GLTFast.IGltfReadable gltf,
            bool pointsSupport = false)
        {
            var name = gltfMaterial != null ? gltfMaterial.name : null;
            int index = -1;
            if (!string.IsNullOrEmpty(name) && _indexByName.TryGetValue(name, out var found)) index = found;
            var m = _binder.Create(DescOf(index), CivilightMaterialBinder.Mode.Opaque);
            if (m != null) _generated[m] = index;
            return m;
        }

        public void SetLogger(GLTFast.Logging.ICodeLogger logger)
        {
            // Civilight logs through Debug.Log; nothing to keep.
        }
    }
}
