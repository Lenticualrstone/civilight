/** Colour, transform and mesh helpers shared by the extractor, check and survey. */

/** Linear [r,g,b] of an engine colour value ('#hex' sRGB -> linear, array = already linear, number = grey). */
export function linearRGB(E, v, fallback = [1, 1, 1]) {
  if (v == null) return [...fallback];
  if (typeof v === 'number') return [v, v, v];
  if (typeof v === 'string') return Array.from(E.color(v)).slice(0, 3);
  if (Array.isArray(v) || ArrayBuffer.isView(v)) return [Number(v[0] ?? 1), Number(v[1] ?? 1), Number(v[2] ?? 1)];
  return [...fallback];
}

/** '#rrggbb' of an engine colour value (linear arrays are re-encoded to sRGB). */
export function toHex(E, v) {
  if (typeof v === 'string') return v.length === 4 ? '#' + [...v.slice(1)].map((h) => h + h).join('') : v.slice(0, 7).toUpperCase();
  const lin = linearRGB(E, v);
  const enc = (c) => { c = Math.max(0, Math.min(1, c)); return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; };
  return '#' + lin.map((c) => Math.round(enc(c) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** Quaternion [x,y,z,w] of the engine's R = Rz·Ry·Rx (engine.js mat4.trs: X applied first, then Y, then Z). */
export function eulerToQuat(rx, ry, rz) {
  const cx = Math.cos(rx * 0.5), sx = Math.sin(rx * 0.5);
  const cy = Math.cos(ry * 0.5), sy = Math.sin(ry * 0.5);
  const cz = Math.cos(rz * 0.5), sz = Math.sin(rz * 0.5);
  return [
    sx * cy * cz - cx * sy * sz,
    cx * sy * cz + sx * cy * sz,
    cx * cy * sz - sx * sy * cz,
    cx * cy * cz + sx * sy * sz,
  ];
}

/** Column-major 4x4 from glTF translation / rotation quaternion / scale (T·R·S). */
export function composeTRS(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
  const [x, y, z, w] = q;
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * s[0], (2 * (xy + wz)) * s[0], (2 * (xz - wy)) * s[0], 0,
    (2 * (xy - wz)) * s[1], (1 - 2 * (xx + zz)) * s[1], (2 * (yz + wx)) * s[1], 0,
    (2 * (xz + wy)) * s[2], (2 * (yz - wx)) * s[2], (1 - 2 * (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}

export function normScale(s) {
  if (s == null) return [1, 1, 1];
  if (typeof s === 'number') return [s, s, s];
  return [s[0], s[1], s[2]];
}

export function computeNormals(positions, indices) {
  const n = new Float32Array(positions.length);
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const o of [a, b, c]) { n[o] += nx; n[o + 1] += ny; n[o + 2] += nz; }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
    if (n[i] === 0 && n[i + 1] === 0 && n[i + 2] === 0) n[i + 1] = 1;
  }
  return n;
}

export const round = (v, d = 6) => (typeof v === 'number' ? Math.round(v * 10 ** d) / 10 ** d : v);
export const arr = (v) => (v == null ? [] : Array.from(v, (x) => round(Number(x))));
