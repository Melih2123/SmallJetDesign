import { ThermalNodeState, ThermalSimParams } from './types';

const STEFAN_BOLTZMANN = 5.670374419e-8;
const GAMMA_AIR = 1.4;
const RECOVERY_FACTOR = 0.89; // Turbulent boundary layer thermal recovery

/**
 * ISA Standard Atmosphere temperature in Kelvin for altitude (meters).
 */
export function isaTemperatureKelvin(altitudeM: number): number {
  const h = Math.max(0, Math.min(25000, altitudeM));
  if (h <= 11000) {
    return 288.15 - 0.0065 * h;
  }
  return 216.65;
}

export function createInitialThermalState(params: ThermalSimParams): ThermalNodeState {
  const tInfC = Number((isaTemperatureKelvin(params.altitudeM) - 273.15).toFixed(1));
  return {
    ambientTempC: tInfC,
    stagnationTempC: tInfC,
    noseRadomeC: tInfC + 8,
    leadingEdgeC: tInfC + 6,
    canopyC: tInfC + 4,
    flapHingesC: tInfC + 3,
    exhaustDeckC: tInfC + 45,
    fuelCapsuleC: 12.0,
    carrierEngineC: tInfC + 25,
    maxSkinTempC: tInfC + 45,
    irSignatureWsr: 120,
  };
}

/**
 * Steps a coupled compressible aerodynamic heating + radiative cooling + engine conduction
 * finite-difference ODE model over `dt` seconds.
 */
export function stepThermalSimulation(
  state: ThermalNodeState,
  params: ThermalSimParams,
  rawDt: number,
): ThermalNodeState {
  const dt = Math.min(Math.max(rawDt, 0.001), 0.1);
  const tInfK = isaTemperatureKelvin(params.altitudeM);
  const tInfC = tInfK - 273.15;

  // Compressible stagnation / adiabatic wall temperature:
  // T_aw = T_inf * (1 + r * ((gamma - 1)/2) * M^2)
  const mach = Math.max(0.05, params.mach);
  const tStagK = tInfK * (1 + 0.5 * (GAMMA_AIR - 1) * mach * mach);
  const tAwK = tInfK * (1 + RECOVERY_FACTOR * 0.5 * (GAMMA_AIR - 1) * mach * mach);

  // Air density factor & convective heat transfer coefficient h_conv (W/m^2 K)
  const rhoRatio = Math.exp(-Math.max(0, params.altitudeM) / 8500);
  const hConvBase = 24 + mach * 88 * Math.sqrt(rhoRatio);

  const stepNode = (
    curC: number,
    recoveryTargetK: number,
    hMult: number,
    internalHeatW: number,
    emissivity: number,
    thermalCap: number,
  ): number => {
    const tK = curC + 273.15;
    const qConv = hConvBase * hMult * (recoveryTargetK - tK);
    const qRad = -emissivity * STEFAN_BOLTZMANN * (Math.pow(tK, 4) - Math.pow(tInfK, 4));
    const dT = ((qConv + qRad + internalHeatW) / thermalCap) * dt;
    return tK + dT - 273.15;
  };

  // Nose & Leading Edges experience near-full stagnation recovery; flaps experience boundary-layer cooling
  const noseRadomeC = stepNode(state.noseRadomeC, tStagK, 1.45, 0, 0.82, 42);
  const leadingEdgeC = stepNode(state.leadingEdgeC, tAwK, 1.35, 0, 0.84, 38);
  const canopyC = stepNode(state.canopyC, tAwK * 0.96, 0.85, 180, 0.45, 55);
  const flapHingesC = stepNode(state.flapHingesC, tAwK * 0.91, 0.72, 0, 0.8, 48);

  // Main twin turbofans heat the recessed titanium exhaust deck
  const engineHeat = Math.pow(Math.max(0, params.throttle), 1.8) * 195000;
  const exhaustDeckC = stepNode(state.exhaustDeckC, tAwK, 0.95, engineHeat, 0.78, 120);

  // Pure-fuel capsule stays cool due to high liquid-fuel thermal capacity + conductive shield
  const carrierAttached = params.carrierAttached;
  const fuelCapsuleC = carrierAttached
    ? stepNode(state.fuelCapsuleC, Math.min(tAwK, 315), 0.35, params.carrierEnginePower * 1200, 0.65, 220)
    : tInfC;

  // Single aft booster engine on the carrier capsule
  const carrierHeat = carrierAttached ? Math.pow(params.carrierEnginePower, 1.65) * 260000 : 0;
  const carrierEngineC = carrierAttached
    ? stepNode(state.carrierEngineC, tAwK, 1.05, carrierHeat, 0.76, 95)
    : tInfC;

  const maxSkinTempC = Math.max(
    noseRadomeC,
    leadingEdgeC,
    canopyC,
    flapHingesC,
    exhaustDeckC,
    carrierAttached ? carrierEngineC : -999,
  );

  // Radiated Infrared Signature (Stefan-Boltzmann integrated over hot exhaust + skin)
  const irExhaust = 0.78 * STEFAN_BOLTZMANN * Math.pow(exhaustDeckC + 273.15, 4) * 1.4;
  const irCarrier = carrierAttached
    ? 0.76 * STEFAN_BOLTZMANN * Math.pow(carrierEngineC + 273.15, 4) * 0.85
    : 0;
  const irSkin = 0.82 * STEFAN_BOLTZMANN * Math.pow(leadingEdgeC + 273.15, 4) * 12.0;
  const irSignatureWsr = Number(((irExhaust + irCarrier + irSkin) / Math.PI).toFixed(0));

  return {
    ambientTempC: Number(tInfC.toFixed(1)),
    stagnationTempC: Number((tStagK - 273.15).toFixed(1)),
    noseRadomeC: Number(noseRadomeC.toFixed(1)),
    leadingEdgeC: Number(leadingEdgeC.toFixed(1)),
    canopyC: Number(canopyC.toFixed(1)),
    flapHingesC: Number(flapHingesC.toFixed(1)),
    exhaustDeckC: Number(exhaustDeckC.toFixed(1)),
    fuelCapsuleC: Number(fuelCapsuleC.toFixed(1)),
    carrierEngineC: Number(carrierEngineC.toFixed(1)),
    maxSkinTempC: Number(maxSkinTempC.toFixed(1)),
    irSignatureWsr,
  };
}
