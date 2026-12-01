// Civilight worldgen — shallow-water sim (copied from scenes/coast.js CoastSim, unchanged maths) so the generator does not depend on the old block scene.

export class WaterSim {
  constructor({ nx, nz, dx, dz, bed, wet, g = 2.5, damping = 0.55, shallowDamping = 5.0, dt = 1 / 120 }) {
    this.nx = nx; this.nz = nz; this.dx = dx; this.dz = dz; this.g = g; this.dtFixed = dt;
    const N = nx * nz;
    this.bed = bed; this.wet = wet;
    this.h = new Float32Array(N); this.foam = new Float32Array(N);
    this.qx = new Float32Array((nx + 1) * nz); this.qz = new Float32Array(nx * (nz + 1));
    this.Hx = new Float32Array(this.qx.length); this.Hz = new Float32Array(this.qz.length);
    this.Dx = new Float32Array(this.qx.length); this.Dz = new Float32Array(this.qz.length);
    const Hcap = 0.3;   // deep water: cap the depth that sets wave speed (keeps CFL ~0.55 and waves readable)
    const damp = (H) => Math.exp(-(damping + shallowDamping * (1 - Math.min(1, H / 0.04))) * dt);
    let hmax = 0;
    for (let j = 0; j < nz; j++) for (let i = 1; i < nx; i++) {
      const a = j * nx + i - 1, b = a + 1, f = j * (nx + 1) + i;
      if (wet[a] && wet[b]) { const H = Math.min(bed[a], bed[b], Hcap); this.Hx[f] = H; this.Dx[f] = damp(H); hmax = Math.max(hmax, H); }
    }
    for (let j = 1; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = (j - 1) * nx + i, b = j * nx + i, f = j * nx + i;
      if (wet[a] && wet[b]) { const H = Math.min(bed[a], bed[b], Hcap); this.Hz[f] = H; this.Dz[f] = damp(H); hmax = Math.max(hmax, H); }
    }
    this.cfl = Math.sqrt(g * hmax) * dt * Math.hypot(1 / dx, 1 / dz);   // must stay < 1 (we keep it ~0.5)
    this.acc = 0; this.energy = 0;
  }
  step() {
    const { nx, nz, dx, dz, h, qx, qz, Hx, Hz, Dx, Dz, wet, bed, foam } = this, dt = this.dtFixed;
    const kx = this.g * dt / dx, kz = this.g * dt / dz;
    for (let j = 0; j < nz; j++) {
      const r = j * (nx + 1), c = j * nx;
      for (let i = 1; i < nx; i++) {
        const H = Hx[r + i]; if (H === 0) continue;
        qx[r + i] = qx[r + i] * Dx[r + i] - kx * H * (h[c + i] - h[c + i - 1]);
      }
    }
    for (let j = 1; j < nz; j++) {
      const c = j * nx;
      for (let i = 0; i < nx; i++) {
        const H = Hz[c + i]; if (H === 0) continue;
        qz[c + i] = qz[c + i] * Dz[c + i] - kz * H * (h[c + i] - h[c - nx + i]);
      }
    }
    const fd = Math.exp(-1.1 * dt);
    let e = 0;
    for (let j = 0; j < nz; j++) {
      const r = j * (nx + 1);
      for (let i = 0; i < nx; i++) {
        const c = j * nx + i;
        if (!wet[c]) continue;
        let v = h[c] - dt * ((qx[r + i + 1] - qx[r + i]) / dx + (qz[c + nx] - qz[c]) / dz);
        if (v > 0.1) v = 0.1; else if (v < -0.1) v = -0.1;
        h[c] = v;
        const a = Math.abs(v);
        const brk = a / Math.max(bed[c], 0.008);                       // wave height vs. depth: breaking in shallows
        let f = foam[c] * fd + dt * (25 * Math.max(0, brk - 0.25) + 220 * Math.max(0, a - 0.006));
        foam[c] = f > 1 ? 1 : f;
        e += v * v;
      }
    }
    this.energy = e;
  }
  /** Advance by real time dt (s) with fixed substeps. */
  advance(dt) {
    this.acc = Math.min(this.acc + Math.max(0, dt), this.dtFixed * 6);
    let n = 0;
    while (this.acc >= this.dtFixed && n < 6) { this.step(); this.acc -= this.dtFixed; n++; }
    return n;
  }
  cellAt(x, z) {   // x, z relative to the footprint centre
    const i = Math.floor((x + this.nx * this.dx / 2) / this.dx), j = Math.floor((z + this.nz * this.dz / 2) / this.dz);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
    return j * this.nx + i;
  }
  /** Zero-net-volume poke: a dip with a compensating wide rim. amp < 0 pushes the water down. */
  poke(x, z, amp, sigma, splash = 0) {
    const { nx, nz, dx, dz, h, wet } = this;
    const R = sigma * 3.2, i0 = Math.max(0, Math.floor((x - R + nx * dx / 2) / dx)), i1 = Math.min(nx - 1, Math.ceil((x + R + nx * dx / 2) / dx));
    const j0 = Math.max(0, Math.floor((z - R + nz * dz / 2) / dz)), j1 = Math.min(nz - 1, Math.ceil((z + R + nz * dz / 2) / dz));
    const s2 = sigma * sigma, cells = [];
    let sum = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = j * nx + i; if (!wet[c]) continue;
      const px = -nx * dx / 2 + (i + 0.5) * dx - x, pz = -nz * dz / 2 + (j + 0.5) * dz - z, r2 = px * px + pz * pz;
      if (r2 > R * R) continue;
      const d = amp * (Math.exp(-r2 / s2) - 0.25 * Math.exp(-r2 / (4 * s2)));
      cells.push(c, d); sum += d;
    }
    const n = cells.length / 2; if (!n) return false;
    const corr = sum / n;
    for (let k = 0; k < cells.length; k += 2) {
      h[cells[k]] += cells[k + 1] - corr;
      if (splash) { const f = this.foam[cells[k]] + splash * Math.max(0, cells[k + 1] / amp); this.foam[cells[k]] = f > 1 ? 1 : f; }
    }
    return true;
  }
  volume() { let s = 0; for (let c = 0; c < this.h.length; c++) if (this.wet[c]) s += this.h[c]; return s * this.dx * this.dz; }
}
