// Civilight worldgen — procedural ambience (WebAudio, no samples). Generator and detail screens; off in settings.
// Layers from filtered noise: surf (slow swell), wind, rain, underwater rumble, cave drips, lava crackle, city hum, birds.

export function createAmbience() {
  let ctx = null, master = null, nodes = [], want = null, on = true, unlocked = false;
  const noiseBuf = () => { const b = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), d = b.getChannelData(0); let br = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; br = (br + 0.02 * w) / 1.02; d[i] = w * 0.5 + br * 3; } return b; };
  const src = () => { const s = ctx.createBufferSource(); s.buffer = noiseBuf(); s.loop = true; s.start(); nodes.push(s); return s; };
  const lfo = (target, rate, depth, base) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = rate; g.gain.value = depth; o.connect(g).connect(target); target.value = base; o.start(); nodes.push(o); };
  const layer = (type, freq, q, gain) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = ctx.createGain(); g.gain.value = gain; src().connect(f).connect(g).connect(master); nodes.push(f, g); return { f, g }; };
  let pokeGain = null;
  function build(world, mode) {
    stop();
    if (!ctx || !on || !world) return;
    master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
    master.gain.linearRampToValueAtTime(mode === 'detail' ? 0.55 : 0.35, ctx.currentTime + 1.2);
    const r = world.recipe, wx = world.weatherPreset || {};
    if (r.underwater) { const l = layer('lowpass', 260, 0.6, 0.5); lfo(l.g.gain, 0.08, 0.15, 0.4); }
    else if (r.enclosed || r.kind === 'cave') { layer('bandpass', 180, 0.8, 0.15); dripLoop(); }
    else {
      if (world.terrain.level && r.liquid === 'water') { const l = layer('lowpass', 520, 0.5, 0.35); lfo(l.g.gain, 0.11, 0.22, 0.3); lfo(l.f.frequency, 0.11, 240, 520); }
      if (r.liquid === 'lava') { layer('highpass', 2500, 0.5, 0.05); crackleLoop(); }
      const wind = layer('bandpass', 700, 0.4, 0.06 + (wx.wave ?? 0.3) * 0.12); lfo(wind.f.frequency, 0.07, 300, 700);
      if (wx.particles === 'rain') layer('highpass', 1800, 0.3, 0.18);
      if (/town|station/.test(r.kind)) layer('lowpass', 120, 0.7, 0.12);
    }
    pokeGain = ctx.createGain(); pokeGain.gain.value = 0; const pf = ctx.createBiquadFilter(); pf.type = 'bandpass'; pf.frequency.value = r.underwater ? 400 : 1400; src().connect(pf).connect(pokeGain).connect(master); nodes.push(pf, pokeGain);
  }
  let timers = [];
  function dripLoop() { const t = setInterval(() => { if (!ctx || !master) return; const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 900 + Math.random() * 900; g.gain.setValueAtTime(0.08, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25); o.connect(g).connect(master); o.start(); o.stop(ctx.currentTime + 0.3); }, 1400 + Math.random() * 1400); timers.push(t); }
  function crackleLoop() { const t = setInterval(() => { if (!pokeGain) return; pokeGain.gain.setValueAtTime(0.2, ctx.currentTime); pokeGain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.05); }, 220); timers.push(t); }
  function stop() { for (const t of timers) clearInterval(t); timers = []; for (const n of nodes) { try { n.stop?.(); n.disconnect(); } catch { } } nodes = []; if (master) { try { master.disconnect(); } catch { } } master = null; pokeGain = null; }
  return {
    unlock() { if (unlocked) return; unlocked = true; try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { ctx = null; } if (want) build(...want); },
    set(world, mode, enabled) { want = [world, mode]; on = enabled; if (!enabled) stop(); else if (ctx) build(world, mode); },
    poke() { if (!ctx || !pokeGain) return; pokeGain.gain.cancelScheduledValues(ctx.currentTime); pokeGain.gain.setValueAtTime(0.35, ctx.currentTime); pokeGain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6); },
  };
}
