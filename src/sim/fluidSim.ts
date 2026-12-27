import { FluidSimMetrics, FluidSimParams } from './types';

/**
 * Real-time 2D Eulerian Navier-Stokes CFD solver (Jos Stam Stable Fluids +
 * Vorticity Confinement + Obstacles for HAN-B2 Airfoil, Deflecting Flaps,
 * Hooks & Pure-Fuel Carrier Pod).
 */
export class FluidSolver2D {
  public readonly nx = 192;
  public readonly ny = 108;
  public readonly size: number;

  public u: Float32Array;
  public v: Float32Array;
  public uPrev: Float32Array;
  public vPrev: Float32Array;
  public p: Float32Array;
  public div: Float32Array;
  public curl: Float32Array;
  public shock: Float32Array;
  public dye: Float32Array;
  public dyePrev: Float32Array;
  public solid: Uint8Array;

  private lastSignature = '';
  private flowInitialized = false;

  constructor() {
    this.size = this.nx * this.ny;
    this.u = new Float32Array(this.size);
    this.v = new Float32Array(this.size);
    this.uPrev = new Float32Array(this.size);
    this.vPrev = new Float32Array(this.size);
    this.p = new Float32Array(this.size);
    this.div = new Float32Array(this.size);
    this.curl = new Float32Array(this.size);
    this.shock = new Float32Array(this.size);
    this.dye = new Float32Array(this.size);
    this.dyePrev = new Float32Array(this.size);
    this.solid = new Uint8Array(this.size);
  }

  private idx(i: number, j: number): number {
    return j * this.nx + i;
  }

  /**
   * Rasterizes the rotated HAN-B2 cross-section airfoil, deflected trailing-edge flap,
   * ventral capture hooks, and optional Pure-Fuel + 1-Engine Carrier capsule onto the 192x108 CFD grid.
   */
  public updateObstacles(params: FluidSimParams) {
    const sig = `${params.aoaDeg.toFixed(1)}|${params.flapDeg.toFixed(1)}|${params.carrierAttached}`;
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    this.solid.fill(0);
    const scale = this.nx / 72; // 2.6667x grid refinement vs baseline
    const cx = 24 * scale;
    const cy = 18 * scale;
    const chord = 22 * scale;
    const aoaRad = (-params.aoaDeg * Math.PI) / 180;
    const flapRad = (params.flapDeg * Math.PI) / 180;
    const cosA = Math.cos(aoaRad);
    const sinA = Math.sin(aoaRad);

    for (let j = 1; j < this.ny - 1; j++) {
      for (let i = 1; i < this.nx - 1; i++) {
        const dx = i - cx;
        const dy = j - cy;
        const bx = dx * cosA - dy * sinA;
        const by = dx * sinA + dy * cosA;

        // 1. Airfoil + chined center fuselage (x from -chord*0.5 to +chord*0.5)
        const xt = (bx + chord * 0.5) / chord;
        let isSolid = false;
        if (xt >= 0 && xt <= 0.82) {
          const halfThick =
            0.14 *
            chord *
            (1.45 * Math.sqrt(Math.max(0, xt)) - 0.65 * xt - 0.75 * xt * xt);
          const camber = 0.045 * chord * Math.sin(xt * Math.PI);
          if (by <= camber + halfThick && by >= camber - halfThick * 0.65) {
            isSolid = true;
          }
        }

        // 2. Articulated trailing-edge flap
        const hingeX = chord * (0.78 - 0.5);
        if (bx >= hingeX - 0.5 * scale && bx <= hingeX + chord * 0.28) {
          const fx = bx - hingeX;
          const flapCenterY = Math.tan(flapRad) * fx;
          if (Math.abs(by - flapCenterY) <= 0.75 * scale) {
            isSolid = true;
          }
        }

        // 3. Ventral Carrier Capsule + Hooks underneath fuselage
        if (params.carrierAttached) {
          const podDx = bx / scale - 1.5;
          const podDy = by / scale + 3.4;
          if ((podDx * podDx) / 34 + (podDy * podDy) / 1.8 <= 1.0) {
            isSolid = true;
          }
        }

        if (isSolid) {
          const k = this.idx(i, j);
          this.solid[k] = 1;
          this.u[k] = 0;
          this.v[k] = 0;
        }
      }
    }
  }

  /**
   * Advances the Navier-Stokes CFD solver by one time step and returns aerodynamic forces.
   */
  public step(params: FluidSimParams, rawDt: number): FluidSimMetrics {
    this.updateObstacles(params);
    const scale = this.nx / 72;
    const dt = Math.min(Math.max(rawDt, 0.005), 0.032);
    const inflow = (16 + params.mach * 22) * scale * 1.15;

    if (!this.flowInitialized) {
      this.flowInitialized = true;
      for (let j = 1; j < this.ny - 1; j++) {
        const dyCenter = Math.abs(j - 18 * scale) / (this.ny * 0.5);
        for (let i = 1; i < this.nx - 1; i++) {
          const k = this.idx(i, j);
          if (!this.solid[k]) {
            this.u[k] = inflow;
            this.dye[k] = j % 5 === 0 ? 0.85 : j % 5 === 1 ? 0.4 : 0.04;
            this.v[k] = (dyCenter < 0.3 ? 1 : 0) * Math.sin(i * 0.14) * inflow * 0.025;
          }
        }
      }
    }

    // 1. Inflow boundary & dense laminar smoke tracer streaks on left edge
    for (let j = 1; j < this.ny - 1; j++) {
      const id = this.idx(1, j);
      this.u[id] = inflow;
      this.v[id] = 0;
      const stripe = (j % 5 === 0) ? 1.0 : (j % 5 === 1 ? 0.55 : 0.06);
      this.dye[id] = stripe;
    }

    for (let k = 0; k < this.size; k++) {
      if (this.solid[k]) {
        this.u[k] = 0;
        this.v[k] = 0;
        this.dye[k] = 0;
      }
    }

    // 2. Vorticity Confinement (high-res swirling wake vortices off flaps & carrier)
    for (let j = 1; j < this.ny - 1; j++) {
      for (let i = 1; i < this.nx - 1; i++) {
        const k = this.idx(i, j);
        const dvdx = (this.v[k + 1] - this.v[k - 1]) * 0.5;
        const dudy = (this.u[k + this.nx] - this.u[k - this.nx]) * 0.5;
        this.curl[k] = dvdx - dudy;
      }
    }

    const eps = 3.2;
    for (let j = 2; j < this.ny - 2; j++) {
      for (let i = 2; i < this.nx - 2; i++) {
        const k = this.idx(i, j);
        if (this.solid[k]) continue;
        const dwDx = (Math.abs(this.curl[k + 1]) - Math.abs(this.curl[k - 1])) * 0.5;
        const dwDy = (Math.abs(this.curl[k + this.nx]) - Math.abs(this.curl[k - this.nx])) * 0.5;
        const mag = Math.hypot(dwDx, dwDy) + 1e-5;
        const nrmX = dwDx / mag;
        const nrmY = dwDy / mag;
        const w = this.curl[k];
        this.u[k] += nrmY * w * eps * dt;
        this.v[k] += -nrmX * w * eps * dt;
      }
    }

    // 3. Compressible Supersonic Oblique Mach Shock Envelope (Mach >= 0.85)
    const cx = 24 * scale;
    const cy = 18 * scale;
    const noseX = cx - 11 * scale;
    const shockActive = params.mach >= 0.85;
    const machSlope = params.mach > 1.02 ? 1 / Math.sqrt(params.mach * params.mach - 1) : 1.85;
    const shockStrength = shockActive ? Math.min(1, (params.mach - 0.82) / 0.85) : 0;
    for (let j = 1; j < this.ny - 1; j++) {
      const dy = Math.abs(j - cy);
      const expectedNoseX = noseX + dy / machSlope;
      const expectedTailX = noseX + 20 * scale + dy / (machSlope * 1.12);
      for (let i = 1; i < this.nx - 1; i++) {
        const k = this.idx(i, j);
        if (!shockActive || this.solid[k]) {
          this.shock[k] = 0;
        } else {
          const dNose = Math.abs(i - expectedNoseX);
          const dTail = Math.abs(i - expectedTailX);
          const s1 = Math.exp(-(dNose * dNose) / 14);
          const s2 = Math.exp(-(dTail * dTail) / 22) * 0.7;
          this.shock[k] = (s1 + s2) * shockStrength;
        }
      }
    }

    // 4. Projection (Pressure-Poisson solver enforcing div(u) = 0)
    this.project();

    // 5. Semi-Lagrangian Advection
    this.uPrev.set(this.u);
    this.vPrev.set(this.v);
    this.dyePrev.set(this.dye);
    this.advect(this.u, this.uPrev, this.uPrev, this.vPrev, dt);
    this.advect(this.v, this.vPrev, this.uPrev, this.vPrev, dt);
    this.advect(this.dye, this.dyePrev, this.u, this.v, dt);

    // Second projection pass
    this.project();

    // 6. Aerodynamic Force & Turbulence Integration
    let liftForce = 0;
    let dragForce = 0;
    let maxSpeed = 0;
    let wakeVortSum = 0;
    let wakeSamples = 0;
    const wakeStart = Math.round(this.nx * 0.48);

    for (let j = 1; j < this.ny - 1; j++) {
      for (let i = 1; i < this.nx - 1; i++) {
        const k = this.idx(i, j);
        if (!this.solid[k]) {
          const spd = Math.hypot(this.u[k], this.v[k]);
          if (spd > maxSpeed) maxSpeed = spd;
          if (i > wakeStart) {
            wakeVortSum += Math.abs(this.curl[k]);
            wakeSamples++;
          }
          continue;
        }
        if (!this.solid[k + this.nx]) liftForce -= this.p[k + this.nx];
        if (!this.solid[k - this.nx]) liftForce += this.p[k - this.nx];
        if (!this.solid[k - 1]) dragForce += this.p[k - 1];
        if (!this.solid[k + 1]) dragForce -= this.p[k + 1];
      }
    }

    const dynPressure = 0.5 * inflow * inflow;
    const rawCl =
      liftForce / Math.max(1, dynPressure * 0.85 * scale) +
      (params.aoaDeg * 0.068 + params.flapDeg * 0.018);
    const cl = Number(Math.min(1.85, Math.max(-0.6, rawCl)).toFixed(3));
    const induced = (cl * cl) / (Math.PI * 6.8);
    const parasite =
      0.014 +
      Math.abs(params.flapDeg) * 0.0014 +
      (params.carrierAttached ? 0.0095 : 0) +
      Math.abs(dragForce) * 0.00004;
    const cd = Number(Math.max(0.012, parasite + induced).toFixed(4));
    const liftToDrag = Number((cl / cd).toFixed(1));
    const wakeTurbulence = Number((wakeSamples > 0 ? (wakeVortSum / wakeSamples) * 1.4 : 0).toFixed(2));
    const reynoldsMillions = Number(((params.mach * 340 * 5.2) / 0.000015 / 1e6).toFixed(1));

    return {
      cl,
      cd,
      liftToDrag,
      stagnationCp: Number(Math.min(1.45, Math.max(0.85, 1 + params.mach * 0.22)).toFixed(2)),
      maxVelocityRatio: Number((maxSpeed / Math.max(1, inflow)).toFixed(2)),
      wakeTurbulence,
      reynoldsMillions,
    };
  }

  private project() {
    for (let j = 1; j < this.ny - 1; j++) {
      for (let i = 1; i < this.nx - 1; i++) {
        const k = this.idx(i, j);
        if (this.solid[k]) {
          this.div[k] = 0;
          this.p[k] = 0;
          continue;
        }
        this.div[k] =
          -0.5 *
          (this.u[this.idx(i + 1, j)] -
            this.u[this.idx(i - 1, j)] +
            this.v[this.idx(i, j + 1)] -
            this.v[this.idx(i, j - 1)]);
        this.p[k] = 0;
      }
    }

    for (let iter = 0; iter < 14; iter++) {
      for (let j = 1; j < this.ny - 1; j++) {
        for (let i = 1; i < this.nx - 1; i++) {
          const k = this.idx(i, j);
          if (this.solid[k]) continue;
          this.p[k] =
            (this.div[k] +
              this.p[this.idx(i - 1, j)] +
              this.p[this.idx(i + 1, j)] +
              this.p[this.idx(i, j - 1)] +
              this.p[this.idx(i, j + 1)]) *
            0.25;
        }
      }
    }

    for (let j = 1; j < this.ny - 1; j++) {
      for (let i = 1; i < this.nx - 1; i++) {
        const k = this.idx(i, j);
        if (this.solid[k]) continue;
        this.u[k] -= 0.5 * (this.p[this.idx(i + 1, j)] - this.p[this.idx(i - 1, j)]);
        this.v[k] -= 0.5 * (this.p[this.idx(i, j + 1)] - this.p[this.idx(i, j - 1)]);
      }
    }

    // Open outflow on right boundary
    for (let j = 1; j < this.ny - 1; j++) {
      this.u[this.idx(this.nx - 1, j)] = this.u[this.idx(this.nx - 2, j)];
      this.v[this.idx(this.nx - 1, j)] = this.v[this.idx(this.nx - 2, j)];
    }
  }

  private advect(
    field: Float32Array,
    field0: Float32Array,
    u: Float32Array,
    v: Float32Array,
    dt: number,
  ) {
    for (let j = 1; j < this.ny - 1; j++) {
      for (let i = 1; i < this.nx - 1; i++) {
        const k = this.idx(i, j);
        if (this.solid[k]) {
          field[k] = 0;
          continue;
        }
        let x = i - dt * u[k];
        let y = j - dt * v[k];
        x = Math.min(this.nx - 1.5, Math.max(0.5, x));
        y = Math.min(this.ny - 1.5, Math.max(0.5, y));

        const i0 = Math.floor(x);
        const i1 = i0 + 1;
        const j0 = Math.floor(y);
        const j1 = j0 + 1;
        const s1 = x - i0;
        const s0 = 1 - s1;
        const t1 = y - j0;
        const t0 = 1 - t1;

        field[k] =
          s0 * (t0 * field0[this.idx(i0, j0)] + t1 * field0[this.idx(i0, j1)]) +
          s1 * (t0 * field0[this.idx(i1, j0)] + t1 * field0[this.idx(i1, j1)]);
      }
    }
  }
}
