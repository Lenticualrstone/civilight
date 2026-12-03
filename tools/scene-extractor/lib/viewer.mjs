/** Reads the BIOMES camera table, tap flags, option defaults and NO_PALETTE straight out of viewer.html (the reference host). */
import fs from 'node:fs';
import path from 'node:path';

export function readViewer(protoDir) {
  const file = path.join(protoDir, 'viewer.html');
  if (!fs.existsSync(file)) return null;
  const src = fs.readFileSync(file, 'utf8');
  try {
    const b0 = src.indexOf('const BIOMES = [');
    const b1 = src.indexOf('\n];', b0);
    const biomes = new Function(`${src.slice(b0, b1 + 3)}; return BIOMES;`)();
    const o0 = src.indexOf('const N = (k, l, a, b, st, d)');
    const o1 = src.indexOf('const NO_PALETTE');
    const o2 = src.indexOf('\n', o1);
    const { OPTS, NO_PALETTE } = new Function(`${src.slice(o0, o2)}; return { OPTS, NO_PALETTE };`)();
    return { biomes: Object.fromEntries(biomes.map((b) => [b.id, b])), OPTS, NO_PALETTE };
  } catch (err) {
    console.warn(`[viewer] could not parse viewer.html: ${err.message}`);
    return null;
  }
}
