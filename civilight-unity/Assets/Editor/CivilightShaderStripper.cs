#if UNITY_EDITOR
using System.Collections.Generic;
using UnityEditor.Build;
using UnityEditor.Rendering;
using UnityEngine;

namespace Civilight.Unity.Editor
{
    /// <summary>
    /// Safety net: Civilight never renders with URP's big stock shaders (Lit, Simple Lit, Terrain, Particles…).
    /// If one gets pulled into the player with every variant (e.g. through UsePass or Always Included), the build
    /// fails with "too many Shader variants". Keep only their keyword-free base variant.
    /// </summary>
    public sealed class CivilightShaderStripper : IPreprocessShaders
    {
        public int callbackOrder => 0;

        public void OnProcessShader(Shader shader, ShaderSnippetData snippet, IList<ShaderCompilerData> data)
        {
            if (shader == null) return;
            var name = shader.name;
            if (!name.StartsWith("Universal Render Pipeline/")) return;

            for (int i = data.Count - 1; i >= 0; i--)
            {
                if (data[i].shaderKeywordSet.GetShaderKeywords().Length > 0)
                    data.RemoveAt(i);
            }
        }
    }
}
#endif
