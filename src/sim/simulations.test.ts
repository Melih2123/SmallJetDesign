import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialFlightState, createWaypointCourse, stepFlightSimulation } from './flightPhysics';
import { FluidSolver2D } from './fluidSim';
import { runDetectionSuite } from './detectionSim';
import {
  allocateEqualBeams,
  BINARY_BEAM_SEQUENCE,
  MAX_RADAR_BEAMS,
  REBOUNCE_BOX_HEIGHT_FT,
  REBOUNCE_BOX_HEIGHT_M,
  REBOUNCE_BOX_WIDTH_FT,
  REBOUNCE_BOX_WIDTH_M,
  runRadarSimulation,
  sampleRebounceTerrainY,
} from './radarSim';
import { createInitialThermalState, stepThermalSimulation } from './thermalSim';
import { AircraftConfig, RadarParams } from './types';

const baseConfig: AircraftConfig = {
  airframeProfile: 'kaan-b2-hybrid',
  gliderMorph: 0.9,
  weaponsBayOpen: false,
  landingGearDown: false,
  showAirflow: false,
  showRcsEnvelope: false,
  turntableSpin: false,
  livery: 'obsidian-ram',
  testSplitRudder: 0.0,
  testElevon: 0.1,
  afterburnerGlow: 0.0,
  flapDesign: 'compliant-sawtooth',
  hooksDeployed: false,
  carrierAttached: false,
  carrierEnginePower: 0,
  explodedView: 0,
  thermalView: false,
  radarRaysVisible: true,
  midAirRig: true,
};

const baseRadar: RadarParams = {
  band: 'X',
  azimuthDeg: 180,
  elevationDeg: 0,
  txPowerKw: 150,
  aircraftAltitudeM: 9500,
  sweepEnabled: false,
  siteCount: 8,
  beamCount: 1024,
};

test('Zero-RF sawtooth geometric flaps produce dramatically lower RCS return than conventional gapped flaps', () => {
  const stealthFlapRes = runRadarSimulation(baseConfig, baseRadar);
  const gappedFlapRes = runRadarSimulation(
    { ...baseConfig, flapDesign: 'conventional-gap' },
    baseRadar,
  );

  assert.equal(stealthFlapRes.polarDbsm.length, 180);
  assert.ok(stealthFlapRes.rays.length > 0);
  assert.ok(gappedFlapRes.flapReturnDbsm > stealthFlapRes.flapReturnDbsm + 12);
  assert.ok(gappedFlapRes.detectionRangeKm > stealthFlapRes.detectionRangeKm);
});

test('Multi-frequency threat network spots takeoff carrier and open hooks from bottom belly and provides actionable evasion fixes', () => {
  const dirtyMidAir = runRadarSimulation(
    { ...baseConfig, hooksDeployed: true, carrierAttached: true, landingGearDown: true },
    { ...baseRadar, azimuthDeg: 135, elevationDeg: -52 },
  );
  const bellySam = dirtyMidAir.threatSites.find((s) => s.id === 'x-belly-sam');
  assert.ok(bellySam);
  assert.equal(bellySam.hemisphere, 'Bottom / Belly');
  assert.equal(bellySam.status, 'SPOTTED');
  assert.ok(dirtyMidAir.spottedSummary.some((line) => line.includes('Bottom / Belly')));
  assert.ok(dirtyMidAir.evasionGuide.some((e) => e.fixType === 'jettison-carrier'));

  const cleanMidAir = runRadarSimulation(baseConfig, {
    ...baseRadar,
    azimuthDeg: 135,
    elevationDeg: -52,
  });
  const cleanBellySam = cleanMidAir.threatSites.find((s) => s.id === 'x-belly-sam');
  assert.ok(cleanBellySam);
  assert.equal(cleanBellySam.status, 'UNDETECTED');
  assert.ok(cleanBellySam.rcsDbsm < bellySam.rcsDbsm - 20);
});

test('Live ray-tracing diagnostics trace multi-bounce lower fuselage and sawtooth flap reflections and support configurable threat site counts', () => {
  const cleanBelly = runRadarSimulation(baseConfig, {
    ...baseRadar,
    azimuthDeg: 135,
    elevationDeg: -48,
    siteCount: 12,
  });
  assert.equal(cleanBelly.threatSites.length, 12);
  assert.ok(cleanBelly.rayDiagnostics.multiBounceRays > 0);
  assert.ok(cleanBelly.rayDiagnostics.bellyRayCount > 0);
  assert.ok(cleanBelly.rayDiagnostics.flapRayCount > 0);
  assert.equal(cleanBelly.rayDiagnostics.retroTrapCount, 0);
  assert.ok(
    cleanBelly.rays.some(
      (r) => r.component === 'flaps' && r.trapType === 'sawtooth-split' && r.bounceCount >= 2,
    ),
  );
  assert.ok(
    cleanBelly.rays.some(
      (r) => r.component === 'belly' && r.trapType === 'clean-deflect' && r.bounceCount >= 2,
    ),
  );

  const trapped = runRadarSimulation(
    { ...baseConfig, flapDesign: 'conventional-gap', carrierAttached: true, hooksDeployed: true },
    { ...baseRadar, azimuthDeg: 135, elevationDeg: -48, siteCount: 3 },
  );
  assert.equal(trapped.threatSites.length, 3);
  assert.ok(trapped.rayDiagnostics.retroTrapCount > 0);
  assert.ok(
    trapped.rays.some((r) => r.component === 'flaps' && r.trapType === 'cavity-trap' && r.bounceCount >= 3),
  );
});

test('Binary power-of-2 radar beams exceed 9K (up to 16,384) and divide equally across active sites', () => {
  assert.ok(MAX_RADAR_BEAMS > 9000);
  assert.equal(MAX_RADAR_BEAMS, 16384);
  assert.deepEqual(BINARY_BEAM_SEQUENCE, [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384]);

  const split8 = allocateEqualBeams(16384, 8);
  assert.equal(split8.length, 8);
  assert.ok(split8.every((n) => n === 2048));
  assert.equal(split8.reduce((a, b) => a + b, 0), 16384);

  const split12 = allocateEqualBeams(16384, 12);
  assert.equal(split12.reduce((a, b) => a + b, 0), 16384);
  assert.ok(Math.max(...split12) - Math.min(...split12) <= 1);

  const maxBeamsRes = runRadarSimulation(baseConfig, {
    ...baseRadar,
    azimuthDeg: 135,
    elevationDeg: -52,
    beamCount: 16384,
    siteCount: 8,
  });
  assert.equal(maxBeamsRes.maxAvailableBeams, 16384);
  assert.equal(maxBeamsRes.rayDiagnostics.totalBeamsDistributed, 16384);
  assert.equal(maxBeamsRes.rayDiagnostics.beamPowerOf2, 14);
  assert.equal(maxBeamsRes.rayDiagnostics.beamsPerSite, 2048);
  assert.equal(maxBeamsRes.packedBeamBuffers.inCount, 16384);
  assert.ok(maxBeamsRes.rays.length <= 120);
  assert.ok(maxBeamsRes.threatSites.every((s) => s.beamsAllocated === 2048));
  assert.ok(maxBeamsRes.rayDiagnostics.multiBounceRays >= 30);
  assert.ok(maxBeamsRes.rayDiagnostics.bellyRayCount >= 16);
  assert.ok(maxBeamsRes.rayDiagnostics.flapRayCount >= 8);
  assert.equal(maxBeamsRes.rayDiagnostics.retroTrapCount, 0);
});

test('Full-spectrum 10-modality detection simulator evaluates every detection type and rewards stealth mitigation', () => {
  const dirtyCfg: AircraftConfig = {
    ...baseConfig,
    gliderMorph: 0.42,
    carrierAttached: true,
    carrierEnginePower: 1.0,
    hooksDeployed: true,
    landingGearDown: true,
    weaponsBayOpen: true,
    flapDesign: 'conventional-gap',
  };
  const hotThermal = createInitialThermalState({
    mach: 1.85,
    altitudeM: 9500,
    throttle: 0.95,
    carrierAttached: true,
    carrierEnginePower: 1.0,
  });
  let steppedHot = hotThermal;
  for (let i = 0; i < 30; i++) {
    steppedHot = stepThermalSimulation(
      steppedHot,
      { mach: 1.85, altitudeM: 9500, throttle: 0.95, carrierAttached: true, carrierEnginePower: 1.0 },
      0.1,
    );
  }
  const dirtyRadar = runRadarSimulation(dirtyCfg, { ...baseRadar, beamCount: 4096, siteCount: 8 });
  const dirtyDet = runDetectionSuite(dirtyCfg, dirtyRadar, steppedHot, 1.85, 9500, 0.95);
  assert.equal(dirtyDet.sensors.length, 10);
  assert.ok(dirtyDet.detectedCount >= 5);
  assert.ok(dirtyDet.compositePdPct >= 95);

  const cleanThermal = createInitialThermalState({
    mach: 0.78,
    altitudeM: 5500,
    throttle: 0.08,
    carrierAttached: false,
    carrierEnginePower: 0,
  });
  const cleanRadar = runRadarSimulation(baseConfig, { ...baseRadar, beamCount: 4096, siteCount: 8 });
  const cleanDet = runDetectionSuite(baseConfig, cleanRadar, cleanThermal, 0.78, 5500, 0.08);
  assert.equal(cleanDet.sensors.length, 10);
  assert.ok(cleanDet.detectedCount < dirtyDet.detectedCount);
  assert.ok(cleanDet.survivabilityPct > dirtyDet.survivabilityPct);
});

test('Takeoff-only carrier booster accelerates climb and auto-jettisons cleanly once fuel is spent', () => {
  let state = createInitialFlightState();
  const course = createWaypointCourse();

  for (let i = 0; i < 600; i++) {
    state = stepFlightSimulation(
      state,
      {
        pitchUp: false,
        pitchDown: false,
        rollLeft: false,
        rollRight: false,
        yawLeft: false,
        yawRight: false,
        throttleUp: false,
        throttleDown: false,
        airbrake: false,
      },
      {
        gliderMorph: 0.85,
        weaponsBayOpen: false,
        landingGearDown: false,
        carrierAttached: true,
        carrierBoosterOn: true,
      },
      course,
      0.03,
    );
  }

  assert.equal(state.carrierJettisoned, true);
  assert.equal(state.carrierBoosterActive, false);
  assert.ok(state.carrierFuelPct <= 0.1);
});

test('750m (2460ft) wide x 150m (492ft) tall varied-height terrain rebounce hitbox traces multi-hop scatter across the volume', () => {
  const cleanBelly = runRadarSimulation(baseConfig, {
    ...baseRadar,
    azimuthDeg: 135,
    elevationDeg: -52,
    beamCount: 120,
  });
  assert.equal(cleanBelly.rayDiagnostics.hitboxWidthM, REBOUNCE_BOX_WIDTH_M);
  assert.equal(cleanBelly.rayDiagnostics.hitboxWidthFt, REBOUNCE_BOX_WIDTH_FT);
  assert.equal(cleanBelly.rayDiagnostics.hitboxHeightM, REBOUNCE_BOX_HEIGHT_M);
  assert.equal(cleanBelly.rayDiagnostics.hitboxHeightFt, REBOUNCE_BOX_HEIGHT_FT);
  assert.ok(cleanBelly.rayDiagnostics.envRebounceCount > 0);
  assert.ok(cleanBelly.rayDiagnostics.maxHopSpanM > 60);

  let minH = Infinity;
  let maxH = -Infinity;
  for (let x = -375; x <= 375; x += 25) {
    for (let z = -375; z <= 375; z += 25) {
      const h = sampleRebounceTerrainY(x, z);
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
  }
  assert.ok(maxH - minH >= 135);
});

test('2D Navier-Stokes 192x108 CFD solver produces realistic lift with AoA, supersonic shocks, and carrier wake drag', () => {
  const solver = new FluidSolver2D();
  assert.equal(solver.nx, 192);
  assert.equal(solver.ny, 108);

  let cleanMetrics = solver.step(
    { mach: 0.85, aoaDeg: 6, flapDeg: 8, carrierAttached: false },
    0.02,
  );
  for (let i = 0; i < 12; i++) {
    cleanMetrics = solver.step(
      { mach: 0.85, aoaDeg: 6, flapDeg: 8, carrierAttached: false },
      0.02,
    );
  }
  assert.ok(cleanMetrics.cl > 0.35);
  assert.ok(cleanMetrics.liftToDrag > 5);

  const carrierMetrics = solver.step(
    { mach: 1.65, aoaDeg: 6, flapDeg: 8, carrierAttached: true },
    0.02,
  );
  assert.ok(carrierMetrics.cd > cleanMetrics.cd);
  let maxShock = 0;
  for (let i = 0; i < solver.shock.length; i++) {
    if (solver.shock[i] > maxShock) maxShock = solver.shock[i];
  }
  assert.ok(maxShock > 0.35);
});

test('Thermal simulation heats leading edge with Mach stagnation and heats carrier engine when firing', () => {
  const params = {
    mach: 2.0,
    altitudeM: 11000,
    throttle: 0.9,
    carrierAttached: true,
    carrierEnginePower: 1.0,
  };
  let thermal = createInitialThermalState(params);
  for (let i = 0; i < 40; i++) {
    thermal = stepThermalSimulation(thermal, params, 0.1);
  }

  assert.ok(thermal.stagnationTempC > 100);
  assert.ok(thermal.noseRadomeC > thermal.ambientTempC + 40);
  assert.ok(thermal.carrierEngineC > thermal.fuelCapsuleC + 80);
  assert.ok(thermal.irSignatureWsr > 500);
});

test('Phantom VLO tailless flying-wing achieves dramatically lower RCS and composite detection Pd% than KAAN-B2 Hybrid', () => {
  const hybridCfg: AircraftConfig = { ...baseConfig, airframeProfile: 'kaan-b2-hybrid', gliderMorph: 0.92 };
  const phantomCfg: AircraftConfig = { ...baseConfig, airframeProfile: 'phantom-vlo', gliderMorph: 0.92 };
  const testThermal = createInitialThermalState({
    mach: 0.8,
    altitudeM: 5800,
    throttle: 0.12,
    carrierAttached: false,
    carrierEnginePower: 0,
  });

  for (const band of ['VHF', 'L', 'S', 'X', 'Ka'] as const) {
    const h = runRadarSimulation(hybridCfg, { ...baseRadar, band, azimuthDeg: 135, elevationDeg: -22 });
    const p = runRadarSimulation(phantomCfg, { ...baseRadar, band, azimuthDeg: 135, elevationDeg: -22 });
    assert.ok(
      p.currentRcsDbsm < h.currentRcsDbsm - 4,
      `Expected Phantom VLO ${band}-band RCS (${p.currentRcsDbsm}) to be >4 dB below KAAN-B2 (${h.currentRcsDbsm})`,
    );
  }

  const hRadar = runRadarSimulation(hybridCfg, { ...baseRadar, beamCount: 4096, siteCount: 12, aircraftAltitudeM: 5800 });
  const pRadar = runRadarSimulation(phantomCfg, { ...baseRadar, beamCount: 4096, siteCount: 12, aircraftAltitudeM: 5800 });
  assert.ok(pRadar.threatSites.every((s) => s.status === 'UNDETECTED'));

  const hDet = runDetectionSuite(hybridCfg, hRadar, testThermal, 0.8, 5800, 0.12);
  const pDet = runDetectionSuite(phantomCfg, pRadar, testThermal, 0.8, 5800, 0.12);
  assert.ok(pDet.compositePdPct < hDet.compositePdPct);
  assert.ok(pDet.survivabilityPct > hDet.survivabilityPct);
});

