using UnityEngine;

namespace Civilight.Unity.Civilight.Shared.Boids
{
    /// <summary>The 'kind' field of the web fish records.</summary>
    public enum FishKind
    {
        /// <summary>boids: align / cohere / separate inside a group, goal per group.</summary>
        School,
        /// <summary>wanders between random goals.</summary>
        Solo,
        /// <summary>coral clownfish: hovers inside its anemone host.</summary>
        Clown,
        /// <summary>alien drifters: slow wanderers with a lazy heading and flapping mantle.</summary>
        Drift,
    }

    /// <summary>
    /// One fish. Every vector is in ENGINE space (right-handed, Y up) relative to the biome root, exactly the numbers
    /// the web scene keeps (p, v, h, ph, s, tone, ...). <see cref="FishRenderer"/> turns these into instance data.
    /// </summary>
    public sealed class FishAgent
    {
        public FishKind Kind = FishKind.School;
        public int Group;
        /// <summary>Species index the fragment shader switches on (see Civilight/Fish.shader per style).</summary>
        public int Species;

        public Vector3 P;
        public Vector3 V;
        /// <summary>Smoothed heading (unit).</summary>
        public Vector3 H = Vector3.right;
        /// <summary>Acceleration of the current step.</summary>
        public Vector3 A;
        /// <summary>Tail phase.</summary>
        public float Ph;
        /// <summary>World scale (fish length).</summary>
        public float S = 0.1f;
        public float Tone = 1f;
        /// <summary>Body height factor (coral / alien hgt; 1 elsewhere).</summary>
        public float Hgt = 1f;
        /// <summary>Linear colour A (stripe colour for the aquarium, body colour for the others), before tone.</summary>
        public Vector3 CA = Vector3.one;
        /// <summary>Linear colour B (accent), coral / alien only.</summary>
        public Vector3 CB = Vector3.one;
        /// <summary>Speed limits (min, max).</summary>
        public Vector2 Speed = new Vector2(0.12f, 0.3f);
        /// <summary>Alien: the spec's home (block-local; y is relative to the block base).</summary>
        public Vector3 Home;
        public Vector3 Goal;
        public float GoalT;
        public bool HasGoal;
        /// <summary>Coral clownfish host: xyz anemone top, w radius.</summary>
        public Vector4 Host;
        /// <summary>0..1 fear from a scatter threat (raises the speed cap).</summary>
        public float Fear;
        /// <summary>Ruins dart: decaying flee acceleration (null in the web = HasFlee false).</summary>
        public Vector3 Flee;
        public bool HasFlee;
        /// <summary>Web <c>wander</c> field (coral spawn draws it; unused by the stepper).</summary>
        public float Wander;
    }

    /// <summary>A coral / alien spawn record (web: the cfg objects passed to spawn / B.fish).</summary>
    public struct FishSpec
    {
        public FishKind Kind;
        public int Group;
        public int Species;
        /// <summary>School size for alien (n); ignored by the coral spawn (the caller passes the count).</summary>
        public int N;
        /// <summary>Linear colours.</summary>
        public Vector3 CA;
        public Vector3 CB;
        public float Hgt;
        public float Size;
        public Vector2 Speed;
        /// <summary>coral: ignored (home delegate); alien: block-local home (y relative to the base).</summary>
        public Vector3 Home;
        /// <summary>coral clownfish host (xyz + radius), world engine y.</summary>
        public Vector4 Host;
    }
}
