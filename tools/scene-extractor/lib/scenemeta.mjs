/** scene.json v2 builders (see SCHEMA.md). All fields have one fixed JSON type: no nulls, no dynamic-key maps. */
import { linearRGB, toHex, arr, round } from './util.mjs';

const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

export function buildCamera(b, dims, D = {}) {
  const pitch = b.pitch ?? 0.5, dist = b.dist ?? 7.2, lift = b.lift;
  const base = dims && typeof dims.base === 'number' ? dims.base : 0;
  return {
    fov: 30, yaw: 0.62, near: 0.05, far: 200,
    lift, base, targetY: round(base + lift), pitch, distance: dist,
    minDistance: round(dist * 0.7), maxDistance: round(dist * 2.2), minPitch: round(Math.min(0.08, pitch - 0.1)), maxPitch: 1.35,
    ...D,
  };
}

export function buildEnvironment(E, env) {
  const sun = norm3(env.sunDir || [0.55, 0.85, 0.45]);
  const ambNum = typeof env.ambient === 'number';
  const softDefault = !env.softboxDir;
  const sb = softDefault ? norm3([sun[0] * 0.8, sun[1] + 0.5, sun[2] * 0.8]) : norm3(env.softboxDir);
  const fogDefault = !env.fogColor;
  const fogC = env.fogColor || env.skyHorizon;
  const out = {
    skyTop: toHex(E, env.skyTop), skyTopLinear: arr(linearRGB(E, env.skyTop)),
    skyHorizon: toHex(E, env.skyHorizon), skyHorizonLinear: arr(linearRGB(E, env.skyHorizon)),
    ground: toHex(E, env.ground), groundLinear: arr(linearRGB(E, env.ground)),
    sunDir: arr(env.sunDir || [0.55, 0.85, 0.45]), sunDirNormalized: arr(sun),
    sunColor: toHex(E, env.sunColor), sunColorLinear: arr(linearRGB(E, env.sunColor)), sunIntensity: round(env.sunIntensity ?? 3.2),
    // engine.js frame packing: ambient number -> rgb 0 + intensity = number; ambient colour -> rgb = linear colour, intensity = env.envIntensity ?? 1
    ambientColor: ambNum ? [0, 0, 0] : arr(linearRGB(E, env.ambient)),
    envIntensity: round(ambNum ? env.ambient : (env.envIntensity ?? 1)),
    ambientIsColor: !ambNum,
    softbox: round(env.softbox ?? 1.1), softboxDir: arr(sb), softboxDirIsDefault: softDefault,
    fog: round(env.fog ?? 0), fogColor: toHex(E, fogC), fogColorLinear: arr(linearRGB(E, fogC)), fogColorIsDefault: fogDefault,
  };
  return out;
}

export function buildShadow(sh) {
  const fit = sh.fit && sh.fit.center ? sh.fit : null;
  return {
    enabled: sh.enabled !== false, softness: round(sh.softness ?? 2.2), bias: round(sh.bias ?? 0.0006, 8), transmissiveStrength: round(sh.transmissiveStrength ?? 0.35),
    hasFit: !!fit, fitCenter: fit ? arr(fit.center) : [0, 0, 0], fitRadius: fit ? round(fit.radius) : 0,
  };
}

export function buildLights(E, lights) {
  return lights.map((l, index) => {
    const isLine = l.type === 'line' || !!l.end;
    const radius = l.radius ?? 3;
    return {
      index, type: isLine ? 'line' : 'point', isLine,
      position: arr(l.position || [0, 1, 0]), end: arr(l.end || l.position || [0, 1, 0]),
      color: toHex(E, l.color ?? '#FFFFFF'), colorLinear: arr(linearRGB(E, l.color ?? '#FFFFFF')), intensity: round(l.intensity ?? 1),
      radius: round(radius), size: round(l.size ?? 0.02), haze: round(l.haze ?? 0), hazeRadius: round(l.hazeRadius ?? radius * 0.5),
      hazeRadiusIsDefault: l.hazeRadius == null, visible: l.visible !== false,
    };
  });
}

export function buildParams(OPTS, id) {
  return (OPTS?.[id] || []).map((p) => ({
    key: p.k, label: p.l, isBool: !!p.bool,
    min: p.bool ? 0 : round(p.a), max: p.bool ? 1 : round(p.b), step: p.bool ? 1 : round(p.st), defaultValue: p.bool ? (p.d ? 1 : 0) : round(p.d),
  }));
}

export function buildPalette(E, mod, id, NO_PALETTE) {
  const name = Object.keys(mod).find((k) => /_PALETTE$/.test(k));
  const entries = [];
  const hidden = !!(NO_PALETTE && NO_PALETTE.has(id));
  if (name && !hidden) {
    for (const [key, v] of Object.entries(mod[name])) {
      if (typeof v === 'string' || (Array.isArray(v) && v.length >= 3 && v.every((x) => typeof x === 'number'))) {
        entries.push({ key, color: toHex(E, v), linear: arr(linearRGB(E, v)) });
      }
    }
  }
  return { name: name || '', hidden, hasDerive: typeof mod.derivePalette === 'function', entries };
}
