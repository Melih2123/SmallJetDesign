import { ControlSurfacesState, FlightInput, FlightState, WaypointRing } from './types';

export const SEA_LEVEL_SOUND_SPEED = 340.29; // m/s
export const GRAVITY = 9.81;

/**
 * Deterministic procedural canyon & mountain heightfield (meters).
 * Guarantees a wide open valley corridor around (0, 0) -> (0, -3500) so the jet
 * always spawns in clear airspace facing open canyon terrain.
 */
export function terrainHeightAt(x: number, z: number): number {
  const valleyDist = Math.abs(x - Math.sin(z * 0.0011) * 420);
  const valleyMask = Math.min(1, Math.max(0, (valleyDist - 220) / 750));

  const ridge1 = Math.sin(x * 0.0018 + 0.4) * Math.cos(z * 0.0016 - 0.2);
  const ridge2 = Math.sin(x * 0.0042 - z * 0.0031) * 0.45;
  const ridge3 = Math.cos(x * 0.0095 + z * 0.0087) * 0.18;

  const rawMountain = Math.max(0, ridge1 + ridge2 + ridge3 + 0.45);
  const massif = Math.pow(rawMountain, 1.55) * 420 * valleyMask;
  const rollingFloor = (Math.sin(x * 0.003) * Math.cos(z * 0.003) + 1) * 18;

  return rollingFloor + massif;
}

/**
 * Generates an 8-ring stealth canyon test course starting ahead of the spawn point.
 */
export function createWaypointCourse(): WaypointRing[] {
  const coords: Array<{ x: number; y: number; z: number; yaw: number }> = [
    { x: 0, y: 540, z: -700, yaw: 0 },
    { x: 180, y: 560, z: -1450, yaw: -0.22 },
    { x: 340, y: 500, z: -2250, yaw: -0.1 },
    { x: 120, y: 460, z: -3050, yaw: 0.26 },
    { x: -240, y: 520, z: -3850, yaw: 0.35 },
    { x: -420, y: 610, z: -4650, yaw: 0.05 },
    { x: -220, y: 540, z: -5450, yaw: -0.28 },
    { x: 40, y: 490, z: -6250, yaw: -0.18 },
  ];

  return coords.map((c, idx) => ({
    id: idx + 1,
    x: c.x,
    y: c.y,
    z: c.z,
    radius: 75,
    yaw: c.yaw,
    cleared: false,
  }));
}

export function createInitialFlightState(): FlightState {
  return {
    x: 0,
    y: 560,
    z: 0,
    qx: 0,
    qy: 0,
    qz: 0,
    qw: 1,
    speed: 225, // ~437 knots cruise
    verticalSpeed: 0,
    throttle: 0.58,
    silentGlide: false,
    glideRatio: 18.4,
    aoaDeg: 2.2,
    rcsDbsm: -38.5,
    mach: 225 / SEA_LEVEL_SOUND_SPEED,
    gLoad: 1.0,
    elapsedTime: 0,
    maxMach: 225 / SEA_LEVEL_SOUND_SPEED,
    bestGlideRatio: 18.4,
    ringsCleared: 0,
    totalRings: 8,
    outcome: 'none',
    pitchInput: 0,
    rollInput: 0,
    yawInput: 0,
    airbrakeAmount: 0,
    carrierFuelPct: 100,
    carrierBoosterActive: false,
    carrierJettisoned: false,
  };
}

/**
 * Computes aerodynamic Lift-to-Drag ratio (L/D) based on B-2 flying-wing morph,
 * airspeed, weapons bay state, and split drag rudder deployment.
 */
export function computeGlideMetrics(params: {
  gliderMorph: number;
  speed: number;
  weaponsBayOpen: boolean;
  airbrakeAmount: number;
  landingGearDown: boolean;
}): { liftToDrag: number; zeroLiftCd: number; maxSpeedMs: number } {
  const morph = clamp(params.gliderMorph, 0, 1);
  // Pure KAAN delta: L/D ~ 11.5; Hybrid KAAN-B2: ~ 17.5; B-2 Flying-Wing Glider: ~ 23.5
  const baseLD = 11.5 + morph * 12.0;

  // Optimal glide speed shifts lower as high-aspect B-2 wing expands
  const optimalSpeed = 235 - morph * 65;
  const speedRatio = params.speed / Math.max(80, optimalSpeed);
  const efficiencyFactor = 1 / (0.55 + 0.45 * (0.5 * speedRatio * speedRatio + 0.5 / Math.max(0.25, speedRatio * speedRatio)));

  const bayPenalty = params.weaponsBayOpen ? 0.84 : 1.0;
  const gearPenalty = params.landingGearDown ? 0.72 : 1.0;
  const brakePenalty = 1 - clamp(params.airbrakeAmount, 0, 1) * 0.48;

  const liftToDrag = clamp(baseLD * efficiencyFactor * bayPenalty * gearPenalty * brakePenalty, 3.2, 26.0);
  const zeroLiftCd =
    0.017 - morph * 0.0055 + (params.weaponsBayOpen ? 0.008 : 0) + (params.landingGearDown ? 0.015 : 0) + params.airbrakeAmount * 0.032;

  // Pure KAAN reaches Mach 1.8 (612 m/s); B-2 glider wing trades top Mach for endurance/L/D (Mach 1.35 = 460 m/s)
  const maxSpeedMs = 612 - morph * 152;

  return { liftToDrag, zeroLiftCd, maxSpeedMs };
}

/**
 * Computes stealth Radar Cross-Section in dBsm (lower = stealthier).
 */
export function computeStealthRcs(params: {
  gliderMorph: number;
  weaponsBayOpen: boolean;
  landingGearDown: boolean;
  silentGlide: boolean;
  throttle: number;
  splitRudderDeflection: number;
}): number {
  let rcs = -31 - params.gliderMorph * 13; // -31 dBsm pure fighter -> -44 dBsm flying wing
  if (params.silentGlide) rcs -= 4.5; // Shuttered dorsal/S-duct IR + exhaust suppression
  if (params.throttle > 0.85 && !params.silentGlide) rcs += 5.5; // Afterburner plume signature
  if (params.weaponsBayOpen) rcs += 14.0; // Open bay cavity spike
  if (params.landingGearDown) rcs += 11.0;
  rcs += clamp(params.splitRudderDeflection, 0, 1) * 4.2;
  return Number(rcs.toFixed(1));
}

/**
 * Computes articulated control surface deflections for the KAAN-B2 flying wing.
 */
export function computeControlSurfaces(params: {
  pitch: number;
  roll: number;
  yaw: number;
  airbrake: number;
  weaponsBayOpen: boolean;
  landingGearDown: boolean;
  hooksDeployed?: boolean;
}): ControlSurfacesState {
  const pitch = clamp(params.pitch, -1, 1);
  const roll = clamp(params.roll, -1, 1);
  const yaw = clamp(params.yaw, -1, 1);
  const brake = clamp(params.airbrake, 0, 1);

  // Elevons mix pitch & roll; outboard elevons carry primary roll authority
  const leftElevonOut = clamp(pitch * 0.35 + roll * 0.55, -0.65, 0.65);
  const rightElevonOut = clamp(pitch * 0.35 - roll * 0.55, -0.65, 0.65);
  const leftElevonIn = clamp(pitch * 0.45 + roll * 0.25, -0.55, 0.55);
  const rightElevonIn = clamp(pitch * 0.45 - roll * 0.25, -0.55, 0.55);
  const centerBeavertail = clamp(pitch * 0.42, -0.45, 0.45);

  // B-2 signature split drag rudders:
  // Yaw right (+yaw) opens RIGHT split drag rudder; yaw left (-yaw) opens LEFT split drag rudder.
  // Airbrake opens BOTH symmetrically.
  const leftSplitRudder = clamp(Math.max(0, -yaw) * 0.85 + brake * 0.9, 0, 1);
  const rightSplitRudder = clamp(Math.max(0, yaw) * 0.85 + brake * 0.9, 0, 1);

  return {
    leftElevonOut,
    leftElevonIn,
    rightElevonOut,
    rightElevonIn,
    centerBeavertail,
    leftSplitRudder,
    rightSplitRudder,
    bayDoorAngle: params.weaponsBayOpen ? 1 : 0,
    gearExtension: params.landingGearDown ? 1 : 0,
    hookDeployment: params.hooksDeployed ? 1 : 0,
  };
}

/**
 * Pure quaternion rotation helper: rotates quaternion q by local axis (ax, ay, az) by angle rad.
 */
function rotateQuatLocal(
  qx: number,
  qy: number,
  qz: number,
  qw: number,
  ax: number,
  ay: number,
  az: number,
  angle: number,
): [number, number, number, number] {
  const half = angle * 0.5;
  const s = Math.sin(half);
  const dqX = ax * s;
  const dqY = ay * s;
  const dqZ = az * s;
  const dqW = Math.cos(half);

  // q' = q * dq (local-frame rotation)
  const nx = qw * dqX + qx * dqW + qy * dqZ - qz * dqY;
  const ny = qw * dqY - qx * dqZ + qy * dqW + qz * dqX;
  const nz = qw * dqZ + qx * dqY - qy * dqX + qz * dqW;
  const nw = qw * dqW - qx * dqX - qy * dqY - qz * dqZ;

  const len = Math.hypot(nx, ny, nz, nw) || 1;
  return [nx / len, ny / len, nz / len, nw / len];
}

/**
 * Applies quaternion rotation to a 3D vector.
 */
export function rotateVecByQuat(
  vx: number,
  vy: number,
  vz: number,
  qx: number,
  qy: number,
  qz: number,
  qw: number,
): [number, number, number] {
  const ix = qw * vx + qy * vz - qz * vy;
  const iy = qw * vy + qz * vx - qx * vz;
  const iz = qw * vz + qx * vy - qy * vx;
  const iw = -qx * vx - qy * vy - qz * vz;

  return [
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  ];
}

/**
 * Advances flight physics by dt seconds (clamped <= 0.05s).
 */
export function stepFlightSimulation(
  state: FlightState,
  input: FlightInput,
  options: {
    gliderMorph: number;
    weaponsBayOpen: boolean;
    landingGearDown: boolean;
    carrierAttached?: boolean;
    carrierBoosterOn?: boolean;
  },
  waypoints: WaypointRing[],
  rawDt: number,
): FlightState {
  if (state.outcome !== 'none') return state;

  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  if (dt <= 0) return state;

  // 1. Throttle & Silent Glide + Secondary Carrier Pure-Fuel Single Engine Booster
  let throttle = state.throttle;
  if (input.throttleUp) throttle = clamp(throttle + dt * 0.45, 0, 1);
  if (input.throttleDown) throttle = clamp(throttle - dt * 0.45, 0, 1);
  const effectiveThrottle = state.silentGlide ? 0 : throttle;

  const hasTakeoffCarrier = Boolean(options.carrierAttached) && !state.carrierJettisoned;
  const boosterRunning =
    hasTakeoffCarrier &&
    Boolean(options.carrierBoosterOn) &&
    state.carrierFuelPct > 0.1;
  const nextCarrierFuel = boosterRunning
    ? Math.max(0, state.carrierFuelPct - dt * 11.5) // High-thrust takeoff burn (~8.5s) then auto-jettison!
    : state.carrierFuelPct;
  const carrierJettisoned =
    state.carrierJettisoned ||
    !options.carrierAttached ||
    nextCarrierFuel <= 0.1;

  // 2. Smooth pilot inputs
  const targetPitch = (input.pitchUp ? 1 : 0) - (input.pitchDown ? 1 : 0);
  const targetRoll = (input.rollRight ? 1 : 0) - (input.rollLeft ? 1 : 0);
  const targetYaw = (input.yawRight ? 1 : 0) - (input.yawLeft ? 1 : 0);
  const targetBrake = input.airbrake ? 1 : 0;

  const smoothAlpha = 1 - Math.exp(-8 * dt);
  const pitchInput = state.pitchInput + (targetPitch - state.pitchInput) * smoothAlpha;
  const rollInput = state.rollInput + (targetRoll - state.rollInput) * smoothAlpha;
  const yawInput = state.yawInput + (targetYaw - state.yawInput) * smoothAlpha;
  const airbrakeAmount = state.airbrakeAmount + (targetBrake - state.airbrakeAmount) * smoothAlpha;

  // 3. Apply aerodynamic control torques (B-2 glider has higher pitch/glide stability, KAAN has crisp roll)
  const morph = clamp(options.gliderMorph, 0, 1);
  const pitchRate = (1.35 - morph * 0.25) * pitchInput;
  const rollRate = (2.4 - morph * 0.65) * rollInput;
  const yawRate = (0.65 + morph * 0.25) * yawInput;

  let { qx, qy, qz, qw } = state;
  [qx, qy, qz, qw] = rotateQuatLocal(qx, qy, qz, qw, 1, 0, 0, pitchRate * dt);
  [qx, qy, qz, qw] = rotateQuatLocal(qx, qy, qz, qw, 0, 0, -1, rollRate * dt);
  [qx, qy, qz, qw] = rotateQuatLocal(qx, qy, qz, qw, 0, -1, 0, yawRate * dt);

  const [rx, ry] = rotateVecByQuat(1, 0, 0, qx, qy, qz, qw);
  const bankSin = -ry;
  if (Math.abs(bankSin) > 0.02) {
    [qx, qy, qz, qw] = rotateQuatLocal(qx, qy, qz, qw, 0, -1, 0, bankSin * 0.22 * dt);
  }
  if (Math.abs(rollInput) < 0.05 && Math.abs(rx) > 0.2) {
    [qx, qy, qz, qw] = rotateQuatLocal(qx, qy, qz, qw, 0, 0, -1, -bankSin * (0.12 + morph * 0.14) * dt);
  }

  const [fx, fy, fz] = rotateVecByQuat(0, 0, -1, qx, qy, qz, qw);

  // 4. Aerodynamic thrust, drag, and glide gravity exchange
  const { liftToDrag, zeroLiftCd, maxSpeedMs } = computeGlideMetrics({
    gliderMorph: morph,
    speed: state.speed,
    weaponsBayOpen: options.weaponsBayOpen,
    airbrakeAmount,
    landingGearDown: options.landingGearDown,
  });

  const rhoFactor = Math.exp(-Math.max(0, state.y) / 9500);
  const maxThrustAccel = 26.5;
  const boosterAccel = boosterRunning ? 14.5 : 0;
  const thrustAccel = effectiveThrottle * maxThrustAccel * (0.45 + 0.55 * rhoFactor) + boosterAccel;

  const carrierDrag = hasTakeoffCarrier && !carrierJettisoned ? 0.004 : 0;
  const inducedDrag = (GRAVITY * GRAVITY) / Math.max(40, state.speed * 0.45 * liftToDrag);
  const parasiticDrag = (zeroLiftCd + carrierDrag) * 0.0024 * state.speed * state.speed * rhoFactor;
  const dragAccel = parasiticDrag + inducedDrag;

  const gravityClimbAccel = -fy * GRAVITY;

  let nextSpeed = state.speed + (thrustAccel - dragAccel + gravityClimbAccel) * dt;
  nextSpeed = clamp(nextSpeed, 55, maxSpeedMs + (boosterRunning ? 55 : 0));

  const liftSupport = clamp((nextSpeed / 115) * (0.75 + morph * 0.25), 0.2, 1.15);
  const naturalSink = state.silentGlide
    ? nextSpeed / liftToDrag
    : (1 - clamp(effectiveThrottle * 2.2, 0, 1)) * (nextSpeed / liftToDrag) * 0.55;
  const stallSink = nextSpeed < 85 ? (85 - nextSpeed) * 0.35 : 0;

  const vx = fx * nextSpeed;
  const vy = fy * nextSpeed * liftSupport - naturalSink - stallSink;
  const vz = fz * nextSpeed;

  const nextX = state.x + vx * dt;
  const nextY = clamp(state.y + vy * dt, -50, 4800);
  const nextZ = state.z + vz * dt;

  // 5. Waypoint ring collision check
  let ringsCleared = state.ringsCleared;
  for (const ring of waypoints) {
    if (!ring.cleared) {
      const dist = Math.hypot(nextX - ring.x, nextY - ring.y, nextZ - ring.z);
      if (dist <= ring.radius + 14) {
        ring.cleared = true;
        ringsCleared += 1;
      }
    }
  }

  // 6. Terrain impact or Mission Complete check
  const groundY = terrainHeightAt(nextX, nextZ);
  let outcome: FlightState['outcome'] = 'none';
  let clampedY = nextY;
  if (nextY <= groundY + 4) {
    clampedY = groundY + 4;
    outcome = 'terrain-impact';
  } else if (ringsCleared >= waypoints.length) {
    outcome = 'mission-complete';
  }

  const speedOfSound = SEA_LEVEL_SOUND_SPEED * Math.sqrt(Math.max(0.75, 1 - clampedY * 0.000022));
  const mach = nextSpeed / speedOfSound;
  const aoaDeg = Number((2.0 + pitchInput * 7.5 + clamp((160 - nextSpeed) / 35, 0, 6)).toFixed(1));
  const gLoad = Number((1.0 + Math.abs(pitchInput) * (nextSpeed / 120) * 2.8).toFixed(1));
  const rcsDbsm = computeStealthRcs({
    gliderMorph: morph,
    weaponsBayOpen: options.weaponsBayOpen,
    landingGearDown: options.landingGearDown,
    silentGlide: state.silentGlide,
    throttle: effectiveThrottle,
    splitRudderDeflection: Math.max(Math.abs(yawInput), airbrakeAmount),
  });

  return {
    x: nextX,
    y: clampedY,
    z: nextZ,
    qx,
    qy,
    qz,
    qw,
    speed: nextSpeed,
    verticalSpeed: vy,
    throttle,
    silentGlide: state.silentGlide,
    glideRatio: Number(liftToDrag.toFixed(1)),
    aoaDeg,
    rcsDbsm,
    mach,
    gLoad,
    elapsedTime: state.elapsedTime + dt,
    maxMach: Math.max(state.maxMach, mach),
    bestGlideRatio: Math.max(state.bestGlideRatio, Number(liftToDrag.toFixed(1))),
    ringsCleared,
    totalRings: waypoints.length,
    outcome,
    pitchInput,
    rollInput,
    yawInput,
    airbrakeAmount,
    carrierFuelPct: Number(nextCarrierFuel.toFixed(1)),
    carrierBoosterActive: boosterRunning && !carrierJettisoned,
    carrierJettisoned,
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}
