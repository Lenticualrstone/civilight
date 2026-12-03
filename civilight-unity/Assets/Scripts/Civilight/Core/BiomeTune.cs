using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using UnityEngine;

namespace Civilight.Unity.Civilight.Core
{
    /// <summary>
    /// A biome script that has something of its own to tune (docs/spec/biome-tune.md): today the water body colour.
    /// Called by <see cref="BiomeRuntime"/> after Setup (when the tune is not empty) and on every live change. An empty
    /// tune must put back exactly what Setup built. Params, light and sky are not the biome's job (see BiomeTune).
    /// </summary>
    public interface ICivTunable
    {
        void ApplyTune(BiomeTune tune);
    }

    /// <summary>
    /// The "고급" options of one picked image (docs/spec/biome-tune.md). Immutable once built.
    ///   params: viewer params the user changed (booleans 0/1). They go into <see cref="BiomeContext.Params"/>.
    ///   water:  the water body colour (linear), replacing the scene's own. Applied by the biome (ICivTunable).
    ///   light:  a colour filter (linear, white = unchanged) on the sun colour and the biome's local lights. Applied by
    ///           <see cref="CivilightFrame"/> at upload time.
    ///   sky:    replaces the scene's sky top, in the frame (env / ambient) and in the director's backdrop.
    /// An empty tune is the prototype look.
    /// </summary>
    public sealed class BiomeTune
    {
        public static readonly BiomeTune Empty = new BiomeTune();

        /// <summary>Params that are never tunable (spec: every numeric param except seed, sound and drop).</summary>
        private static readonly HashSet<string> Excluded = new HashSet<string>(StringComparer.Ordinal) { "seed", "sound", "drop" };

        private readonly Dictionary<string, float> _params = new Dictionary<string, float>(StringComparer.Ordinal);

        public IReadOnlyDictionary<string, float> Params => _params;
        /// <summary>Linear rgb, or null = the scene's own.</summary>
        public Vector3? Water { get; private set; }
        public Vector3? Light { get; private set; }
        public Vector3? Sky { get; private set; }
        /// <summary>"#RRGGBB" (sRGB) of <see cref="Sky"/>, or null. For the backdrop material, which takes sRGB colours.</summary>
        public string SkyHex { get; private set; }
        /// <summary>Canonical text of the value: two tunes are the same look exactly when their signatures are equal.</summary>
        public string Signature { get; private set; } = "";

        public bool IsEmpty => Signature.Length == 0;

        private BiomeTune() { }

        public static bool Same(BiomeTune a, BiomeTune b) =>
            string.Equals((a ?? Empty).Signature, (b ?? Empty).Signature, StringComparison.Ordinal);

        /// <summary>The tune object of a bridge command, as text. Anything unreadable gives <see cref="Empty"/>.</summary>
        public static BiomeTune Parse(string json) => From(CivJson.Parse(json));

        /// <summary>
        /// From a parsed JSON value (<see cref="CivJson"/>):
        /// <code>{ "params": { "key": number | true | false, ... }, "water": "#RRGGBB" | null, "light": ..., "sky": ... }</code>
        /// Every member is optional. Unknown members, non-numeric params, NaN / infinite numbers and unreadable colours
        /// are dropped. null (or a missing object) gives <see cref="Empty"/>.
        /// </summary>
        public static BiomeTune From(object node)
        {
            var obj = node as Dictionary<string, object>;
            if (obj == null || obj.Count == 0) return Empty;
            var t = new BiomeTune();
            if (obj.TryGetValue("params", out var pv) && pv is Dictionary<string, object> pm)
            {
                foreach (var kv in pm)
                {
                    if (string.IsNullOrEmpty(kv.Key) || Excluded.Contains(kv.Key)) continue;
                    float f;
                    if (kv.Value is double d) f = (float)d;
                    else if (kv.Value is bool b) f = b ? 1f : 0f;
                    else continue;
                    if (float.IsNaN(f) || float.IsInfinity(f)) continue;
                    t._params[kv.Key] = f;
                }
            }
            t.Water = Colour(obj, "water", out _);
            t.Light = Colour(obj, "light", out _);
            t.Sky = Colour(obj, "sky", out var skyHex);
            t.SkyHex = skyHex;
            // white light is "unchanged" by definition: keep it out of the signature so it counts as empty
            if (t.Light.HasValue && t.Light.Value == Vector3.one) t.Light = null;
            t.Signature = t.BuildSignature(obj);
            return t.Signature.Length == 0 ? Empty : t;
        }

        private static Vector3? Colour(Dictionary<string, object> obj, string key, out string hex)
        {
            hex = null;
            if (!obj.TryGetValue(key, out var v) || !(v is string s)) return null;
            if (!TryHex(s, out var linear, out hex)) { hex = null; return null; }
            return linear;
        }

        /// <summary>"#RGB" / "#RRGGBB" (the '#' is optional) to linear rgb and the normalised "#RRGGBB".</summary>
        public static bool TryHex(string text, out Vector3 linear, out string normalised)
        {
            linear = Vector3.one;
            normalised = null;
            if (string.IsNullOrEmpty(text)) return false;
            var h = text.Trim().TrimStart('#');
            if (h.Length == 3) h = new string(new[] { h[0], h[0], h[1], h[1], h[2], h[2] });
            if (h.Length != 6) return false;
            if (!int.TryParse(h, NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out int n)) return false;
            linear = new Vector3(
                CivColor.SrgbToLinear(((n >> 16) & 255) / 255f),
                CivColor.SrgbToLinear(((n >> 8) & 255) / 255f),
                CivColor.SrgbToLinear((n & 255) / 255f));
            normalised = "#" + n.ToString("X6", CultureInfo.InvariantCulture);
            return true;
        }

        private string BuildSignature(Dictionary<string, object> obj)
        {
            var sb = new StringBuilder();
            if (_params.Count > 0)
            {
                var keys = new List<string>(_params.Keys);
                keys.Sort(StringComparer.Ordinal);
                foreach (var k in keys)
                    sb.Append(k).Append('=').Append(_params[k].ToString("R", CultureInfo.InvariantCulture)).Append(';');
            }
            AppendColour(sb, 'w', Water.HasValue, obj, "water");
            AppendColour(sb, 'l', Light.HasValue, obj, "light");
            AppendColour(sb, 's', Sky.HasValue, obj, "sky");
            return sb.ToString();
        }

        private static void AppendColour(StringBuilder sb, char tag, bool has, Dictionary<string, object> obj, string key)
        {
            if (!has) return;
            TryHex(obj[key] as string, out _, out var hex);
            sb.Append(tag).Append(hex).Append(';');
        }
    }

    /// <summary>
    /// Remembers the scene's own rgb of one uniform slot (xyz of a Vector4; w is left alone) and swaps a tune colour in
    /// and out of it. The first <see cref="Apply"/> captures the base, so call it only after the uniform is built.
    /// </summary>
    public sealed class CivTuneRgb
    {
        private bool _has;
        private Vector3 _base;

        /// <summary>The scene's own colour (valid after the first Apply).</summary>
        public Vector3 Base => _base;

        /// <summary>Writes <paramref name="tune"/> (null = the scene's own colour) into the slot. True when it changed.</summary>
        public bool Apply(ref Vector4 slot, Vector3? tune)
        {
            if (!_has)
            {
                _base = new Vector3(slot.x, slot.y, slot.z);
                _has = true;
            }
            Vector3 c = tune ?? _base;
            if (slot.x == c.x && slot.y == c.y && slot.z == c.z) return false;
            slot.x = c.x;
            slot.y = c.y;
            slot.z = c.z;
            return true;
        }
    }

    /// <summary>
    /// A small JSON reader for the parts of a bridge command JsonUtility cannot read (an object with free keys, null
    /// against a missing value). Objects are Dictionary&lt;string, object&gt;, arrays List&lt;object&gt;, numbers double,
    /// strings string, true / false bool, null null. No UnityEngine types.
    /// </summary>
    public static class CivJson
    {
        private const int MaxDepth = 32;

        /// <summary>The parsed value, or null when the text is not JSON (never throws).</summary>
        public static object Parse(string text)
        {
            if (string.IsNullOrEmpty(text)) return null;
            try
            {
                int i = 0;
                object v = Value(text, ref i, 0);
                Ws(text, ref i);
                return i == text.Length ? v : null;
            }
            catch (FormatException) { return null; }
            catch (OverflowException) { return null; }
        }

        private static void Ws(string s, ref int i)
        {
            while (i < s.Length && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r')) i++;
        }

        private static object Value(string s, ref int i, int depth)
        {
            if (depth > MaxDepth) throw new FormatException("json: too deep");
            Ws(s, ref i);
            if (i >= s.Length) throw new FormatException("json: unexpected end");
            char c = s[i];
            if (c == '{')
            {
                i++;
                var obj = new Dictionary<string, object>(StringComparer.Ordinal);
                Ws(s, ref i);
                if (i < s.Length && s[i] == '}') { i++; return obj; }
                while (true)
                {
                    Ws(s, ref i);
                    string key = Str(s, ref i);
                    Ws(s, ref i);
                    Expect(s, ref i, ':');
                    obj[key] = Value(s, ref i, depth + 1);
                    Ws(s, ref i);
                    if (i < s.Length && s[i] == ',') { i++; continue; }
                    Expect(s, ref i, '}');
                    return obj;
                }
            }
            if (c == '[')
            {
                i++;
                var list = new List<object>();
                Ws(s, ref i);
                if (i < s.Length && s[i] == ']') { i++; return list; }
                while (true)
                {
                    list.Add(Value(s, ref i, depth + 1));
                    Ws(s, ref i);
                    if (i < s.Length && s[i] == ',') { i++; continue; }
                    Expect(s, ref i, ']');
                    return list;
                }
            }
            if (c == '"') return Str(s, ref i);
            if (Word(s, ref i, "true")) return true;
            if (Word(s, ref i, "false")) return false;
            if (Word(s, ref i, "null")) return null;

            int start = i;
            while (i < s.Length && (char.IsDigit(s[i]) || s[i] == '-' || s[i] == '+' || s[i] == '.' || s[i] == 'e' || s[i] == 'E')) i++;
            if (i == start) throw new FormatException("json: unexpected '" + c + "'");
            return double.Parse(s.Substring(start, i - start), NumberStyles.Float, CultureInfo.InvariantCulture);
        }

        private static void Expect(string s, ref int i, char c)
        {
            if (i >= s.Length || s[i] != c) throw new FormatException("json: expected '" + c + "'");
            i++;
        }

        private static bool Word(string s, ref int i, string word)
        {
            if (string.CompareOrdinal(s, i, word, 0, word.Length) != 0) return false;
            i += word.Length;
            return true;
        }

        private static string Str(string s, ref int i)
        {
            Expect(s, ref i, '"');
            var sb = new StringBuilder();
            while (true)
            {
                if (i >= s.Length) throw new FormatException("json: open string");
                char c = s[i++];
                if (c == '"') return sb.ToString();
                if (c != '\\') { sb.Append(c); continue; }
                if (i >= s.Length) throw new FormatException("json: open escape");
                char e = s[i++];
                switch (e)
                {
                    case '"': sb.Append('"'); break;
                    case '\\': sb.Append('\\'); break;
                    case '/': sb.Append('/'); break;
                    case 'b': sb.Append('\b'); break;
                    case 'f': sb.Append('\f'); break;
                    case 'n': sb.Append('\n'); break;
                    case 'r': sb.Append('\r'); break;
                    case 't': sb.Append('\t'); break;
                    case 'u':
                        if (i + 4 > s.Length) throw new FormatException("json: short \\u");
                        sb.Append((char)int.Parse(s.Substring(i, 4), NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture));
                        i += 4;
                        break;
                    default: throw new FormatException("json: bad escape");
                }
            }
        }
    }
}
