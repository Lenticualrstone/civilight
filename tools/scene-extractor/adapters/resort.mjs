/**
 * Resort adapter: names the four palms' swaying parts so the Unity biome script can Find("palm:0:crown").
 * resort.js adds, per palm, trunk (static item), crown + hub (both swayed by update, resort.js:755-763), so the eight
 * moved items come in (crown, hub) pairs in palm order. The water is the single custom draw (key `water`, label
 * `resort-water`), which the default custom key already produces.
 */
const PARTS = ['crown', 'hub'];
export default {
  keyFor(s, ctx) {
    if (ctx.role !== 'anim') return null;
    const anim = ctx.snap.filter((x) => ctx.survey.moved.has(x.item));
    const k = anim.indexOf(s);
    if (k < 0) return null;
    return `palm:${Math.floor(k / PARTS.length)}:${PARTS[k % PARTS.length]}`;
  },
  meta() { return { palmParts: PARTS, palmCount: 4 }; },
};
