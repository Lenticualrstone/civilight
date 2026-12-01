// Generates the parity fixtures for :core:scene3d JVM tests from the web prototype engine.
// Usage (from the repo root of the Android project):
//   node core/scene3d/tools/parity-gen.mjs "<path to design/3d-prototype/engine.js>" core/scene3d/src/test/resources/parity
// Output: noise.txt and geometry.txt (plain "key value…" lines, read by NoiseParityTest / GeometryParityTest).
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const [enginePath, outDir] = process.argv.slice(2);
const E = await import(pathToFileURL(resolve(enginePath)).href);
const fmt = (x) => (Object.is(x, -0) ? 0 : x).toPrecision(17);

// ── noise ──
const lines = [];
for (const seed of [1, 1337, 7, 4242, 0xDEADBEEF]) {
  const n = E.makeNoise(seed);
  const r = []; for (let i = 0; i < 8; i++) r.push(n.rand());
  lines.push(`rand ${seed >>> 0} ${r.map(fmt).join(' ')}`);
  const pts = [[0.3, 1.7, -2.2], [-5.25, 3.5, 0.125], [12.9, -7.31, 4.4], [0.0, 0.0, 0.0], [100.5, 33.3, -0.7]];
  for (const [x, y, z] of pts) {
    lines.push(`s ${seed >>> 0} ${fmt(x)} ${fmt(y)} ${fmt(z)} ${[n.value2(x, y), n.value3(x, y, z), n.simplex2(x, y), n.simplex3(x, y, z), n.fbm2(x, y), n.fbm3(x, y, z, { octaves: 3, lacunarity: 2.1, gain: 0.45 })].map(fmt).join(' ')}`);
  }
}
writeFileSync(resolve(outDir, 'noise.txt'), lines.join('\n') + '\n');

// ── geometry ──
const stats = (name, m) => {
  const sum = (a) => { let s = 0; for (const v of a) s += v; return s; };
  const wsum = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * ((i % 7) + 1); return s; };
  let isum = 0; for (let i = 0; i < m.indices.length; i++) isum = (isum + m.indices[i] * ((i % 13) + 1)) % 1000000007;
  return `${name} ${m.positions.length / 3} ${m.indices.length} ${isum} ${[wsum(m.positions), wsum(m.normals), sum(m.uvs), sum(m.colors),
    ...m.bounds.min, ...m.bounds.max].map(fmt).join(' ')}`;
};
const g = [];
const rn = E.makeNoise(31);
g.push(stats('roundedBox', E.roundedBox({ width: 2.3, height: 0.5, depth: 2.3, radius: 0.24, segments: 10, inner: 4 })));
g.push(stats('roundedBoxSharp', E.roundedBox({ width: 1, height: 2, depth: 3, radius: 0 })));
g.push(stats('lathe', E.lathe([[0, 0], [0.4, 0], [0.4, 0], [0.35, 0.6], [0.2, 0.9], [0.2, 0.9], [0, 1]], { segments: 48 })));
g.push(stats('loft', E.loft([[0, 0, 0], [0.5, 0.5, 0.2], [1, 0.4, -0.3], [1.4, 1.1, 0]], { radius: (u) => 0.05 + 0.1 * u, radialSegments: 12, segments: 40 })));
g.push(stats('tubeClosed', E.tube([[1, 0, 0], [0, 0.3, 1], [-1, 0, 0], [0, -0.3, -1]], 0.07, { closed: true, segments: 32, radialSegments: 10 })));
g.push(stats('extrude', E.extrude([[0, 0], [1, 0], [1.2, 0.6], [0.5, 1.1], [-0.2, 0.7]], { depth: 0.3, bevel: 0.04, bevelSegments: 4 })));
g.push(stats('extrudeCW', E.extrude([[0, 0], [0, 1], [1, 1], [1, 0]], { depth: 0.2, bevel: 0.02, bevelSegments: 2 })));
g.push(stats('heightfield', E.heightfield({ width: 2.3, depth: 2.3, nx: 48, nz: 40, height: (x, z) => 0.2 * rn.fbm2(x * 1.3, z * 1.3) + 0.05 * Math.sin(x * 3) })));
g.push(stats('plane', E.plane({ width: 240, depth: 240 })));
g.push(stats('icosphere', E.icosphere({ radius: 0.8, detail: 3 })));
const rr = E.makeNoise(38);
g.push(stats('icosphereRock', E.icosphere({ radius: 0.11, detail: 2, flat: true, displace: (v) => 0.22 * rr.simplex3(v[0] * 2.1 + 3, v[1] * 2.1, v[2] * 2.1) })));
const rs = E.makeNoise(39);
g.push(stats('icosphereSmooth', E.icosphere({ radius: 0.5, detail: 2, displace: (v) => 0.15 * rs.simplex3(v[0] * 2, v[1] * 2, v[2] * 2) })));
g.push(stats('painted', E.roundedBox({ width: 1, height: 1, depth: 1, radius: 0.2, segments: 4, inner: 2, color: (p, n) => (p[1] > 0 ? '#D9C6A3' : [0.1, 0.2, 0.3]) })));
writeFileSync(resolve(outDir, 'geometry.txt'), g.join('\n') + '\n');
console.log('wrote', lines.length, 'noise lines and', g.length, 'geometry lines');
