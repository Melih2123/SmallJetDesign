import {
  AircraftConfig,
  DetectionSensorReport,
  DetectionSuiteResult,
  RadarSimResult,
  ThermalNodeState,
} from './types';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function logisticPd(detectRangeKm: number, engagementRangeKm: number, sharpness = 4.2): number {
  if (engagementRangeKm <= 0) return 99;
  const r = Math.max(0.01, detectRangeKm) / engagementRangeKm;
  const p = Math.pow(r, sharpness) / (1 + Math.pow(r, sharpness));
  return Math.round(clamp(p * 100, 1, 99));
}

function statusFromPd(pd: number): DetectionSensorReport['status'] {
  if (pd >= 62) return 'DETECTED';
  if (pd >= 30) return 'TRACKING';
  return 'UNDETECTED';
}

/**
 * Full-Spectrum Multi-Phenomenology Detection Simulator covering ALL 10 real-world
 * aerial detection modalities:
 *   1. Monostatic Active Radar (VHF / L / S / X / Ka)
 *   2. Bistatic / Multistatic Passive Radar (Forward-scatter baseline surge)
 *   3. Infrared Search & Track (MWIR 3-5um / LWIR 8-12um Stefan-Boltzmann + skin heating)
 *   4. Acoustic & Infrasound Array (Jet SPL + Mach > 1 sonic boom overpressure)
 *   5. ESM / RWR / Passive RF Leakage (Actuator EMI, comms, bay/flap seam leakage)
 *   6. Electro-Optical / Visible & UV Contrast (Silhouette + high-alt contrail condensation)
 *   7. LIDAR / LADAR Laser Tracking (Active backscatter + aerosol/contrail return)
 *   8. Magnetic Anomaly Detection (MAD) (Ferromagnetic dipole 1/r^6 falloff)
 *   9. Thermal / Barometric Wake & Vortex Sensor (Wingtip circulation + hot exhaust trail)
 *  10. Space-Based Overhead IR (SBIRS) & Nadir SAR (Top-aspect plume + sunlit planform)
 */
export function runDetectionSuite(
  cfg: AircraftConfig,
  radar: RadarSimResult,
  thermal: ThermalNodeState,
  mach: number,
  altitudeM: number,
  throttle = 0.35,
): DetectionSuiteResult {
  const m = clamp(cfg.gliderMorph, 0, 1);
  const isPhantom = cfg.airframeProfile === 'phantom-vlo';
  const effectiveThrottle = Math.max(0, Math.min(1, throttle));
  const carrierActive = cfg.carrierAttached && cfg.carrierEnginePower > 0.05;
  const beams = radar.rayDiagnostics.totalBeamsDistributed;
  const sensors: DetectionSensorReport[] = [];

  // 1. Monostatic Active Radar (multi-site worst-case + binary beam density refinement)
  {
    const worstSite = radar.threatSites.reduce(
      (best, s) => (s.effectiveRangeKm / s.siteRangeKm > best.effectiveRangeKm / best.siteRangeKm ? s : best),
      radar.threatSites[0],
    );
    const monoEngage = worstSite ? worstSite.siteRangeKm : 55;
    const monoRange = worstSite ? worstSite.effectiveRangeKm : radar.detectionRangeKm;
    const pd = logisticPd(monoRange, monoEngage, 4.0);
    sensors.push({
      id: 'monostatic-radar',
      name: 'Monostatic Active Radar',
      spectrum: '150 MHz – 35 GHz (VHF/L/S/X/Ka)',
      hemisphere: worstSite ? worstSite.hemisphere : radar.lookHemisphere,
      status: statusFromPd(pd),
      probabilityPct: pd,
      detectRangeKm: Number(monoRange.toFixed(1)),
      engagementRangeKm: monoEngage,
      physicsMetric: `${worstSite ? worstSite.rcsDbsm.toFixed(1) : radar.currentRcsDbsm.toFixed(1)} dBsm · ${beams.toLocaleString()} beams`,
      dominantLeak:
        pd >= 30
          ? worstSite?.primaryLeak ?? 'Airframe Specular Return'
          : 'Clean deflected scatter below noise floor',
      mitigation: cfg.carrierAttached
        ? 'Jettison takeoff carrier pod'
        : cfg.landingGearDown
        ? 'Retract landing gear'
        : cfg.weaponsBayOpen
        ? 'Close weapons bay doors'
        : cfg.flapDesign === 'conventional-gap'
        ? 'Switch to Zero-RF sawtooth flaps'
        : cfg.gliderMorph < 0.85
        ? 'Morph B-2 wing ≥ 85% to hide vertical tails'
        : 'Maintain aspect off 33° leading-edge spikes',
      fixType: cfg.carrierAttached
        ? 'jettison-carrier'
        : cfg.landingGearDown
        ? 'retract-gear'
        : cfg.weaponsBayOpen
        ? 'close-bay'
        : cfg.flapDesign === 'conventional-gap'
        ? 'zero-rf-flaps'
        : cfg.gliderMorph < 0.85
        ? 'morph-wing'
        : undefined,
    });
  }

  // 2. Bistatic / Multistatic Passive Radar (Tx separated from Rx -> forward-scatter RCS surge)
  {
    const spanMeters = 18 + m * 20;
    const lambdaVhf = 1.9; // ~158 MHz FM/DAB/DVB illuminator baseline
    const forwardScatterBaseM2 = Math.min(24, (4 * Math.PI * (spanMeters * 2.1) ** 2) / (lambdaVhf * 42));
    // Stealth shaping helps less in forward scatter, though clean seams & no pods cut diffraction dramatically
    const hardwareMult =
      1 +
      (cfg.carrierAttached ? 2.4 : 0) +
      (cfg.landingGearDown ? 1.1 : 0) +
      (cfg.weaponsBayOpen ? 1.3 : 0) +
      (cfg.hooksDeployed ? 0.55 : 0) +
      (cfg.flapDesign === 'conventional-gap' ? 0.85 : 0);
    const bistaticRcsM2 = Math.max(
      0.04,
      forwardScatterBaseM2 * 0.045 * hardwareMult * (1.2 - m * 0.45) * (isPhantom ? 0.58 : 1.0),
    );
    const bistaticRangeKm = Number((28 * Math.pow(bistaticRcsM2 / 0.35, 0.25) * (1 + (beams >= 4096 ? 0.04 : 0))).toFixed(1));
    const engageKm = 46;
    const pd = logisticPd(bistaticRangeKm, engageKm, 3.6);
    sensors.push({
      id: 'bistatic-radar',
      name: 'Bistatic / Multistatic Passive RF',
      spectrum: '88–650 MHz (FM / TV / DVB-T)',
      hemisphere: 'Forward-Scatter Crossing',
      status: statusFromPd(pd),
      probabilityPct: pd,
      detectRangeKm: bistaticRangeKm,
      engagementRangeKm: engageKm,
      physicsMetric: `σ_bi ${(10 * Math.log10(bistaticRcsM2)).toFixed(1)} dBsm`,
      dominantLeak:
        cfg.carrierAttached
          ? 'Carrier silhouette diffraction spike'
          : cfg.flapDesign === 'conventional-gap'
          ? 'Resonant trailing-edge hinge gap'
          : 'Airframe baseline crossing shadow',
      mitigation: cfg.carrierAttached
        ? 'Jettison carrier pod immediately'
        : 'Avoid crossing directly between broadcast Tx and passive Rx nodes',
      fixType: cfg.carrierAttached ? 'jettison-carrier' : cfg.flapDesign === 'conventional-gap' ? 'zero-rf-flaps' : undefined,
    });
  }

  // 3. Infrared Search & Track (MWIR 3-5um + LWIR 8-12um)
  {
    // Buried rectangular overwing IR troughs on Phantom VLO cut exhaust deck visibility sharply
    const irWsr = Math.max(
      8,
      thermal.irSignatureWsr *
        (0.55 + effectiveThrottle * 0.65) *
        (isPhantom ? 0.42 : 1.0) +
        (carrierActive ? cfg.carrierEnginePower * 620 : 0) +
        Math.max(0, mach - 0.85) * 260,
    );
    const atmTrans = clamp(0.68 + (altitudeM / 16000) * 0.24, 0.62, 0.94);
    const irRangeKm = Number(clamp(Math.sqrt(irWsr * atmTrans) * 1.45, 4, 145).toFixed(1));
    const engageKm = 36;
    const pd = logisticPd(irRangeKm, engageKm, 3.2);
    sensors.push({
      id: 'ir-irst',
      name: 'IRST / FLIR (MWIR + LWIR)',
      spectrum: '3–5 μm & 8–12 μm Thermal IR',
      hemisphere: carrierActive ? 'Bottom + Aft Plume' : 'Aft & Leading Edge',
      status: statusFromPd(pd),
      probabilityPct: pd,
      detectRangeKm: irRangeKm,
      engagementRangeKm: engageKm,
      physicsMetric: `${Math.round(irWsr)} W/sr · Skin ${Math.round(thermal.leadingEdgeC)}°C`,
      dominantLeak: carrierActive
        ? `Carrier booster nozzle (${Math.round(thermal.carrierEngineC)}°C)`
        : mach > 1.05
        ? `Mach ${mach.toFixed(2)} aerodynamic stagnation (${Math.round(thermal.noseRadomeC)}°C)`
        : `Exhaust deck IR (${Math.round(thermal.exhaustDeckC)}°C)`,
      mitigation: carrierActive
        ? 'Jettison takeoff carrier booster'
        : mach > 1.0
        ? 'Drop to subsonic M0.82 to cool leading edges'
        : 'Throttle back into Silent Glide thermal cruise',
      fixType: carrierActive ? 'jettison-carrier' : mach > 1.0 ? 'drop-subsonic' : 'cut-throttle',
    });
  }

  // 4. Acoustic & Infrasound Array
  {
    const sonicBoomDb = mach >= 0.98 ? 114 + (mach - 0.98) * 18 : 0;
    const jetSplDb =
      72 +
      effectiveThrottle * 36 +
      (carrierActive ? 22 * cfg.carrierEnginePower : 0) +
      (cfg.landingGearDown ? 7 : 0) -
      (isPhantom ? 9 : 0);
    const totalSplDb = Math.max(jetSplDb, sonicBoomDb);
    // Atmospheric inverse-square + frequency absorption
    const acousticRangeKm = Number(
      clamp(Math.pow(10, (totalSplDb - 88) / 22) * (mach >= 1.0 ? 2.4 : 0.72), 1.2, 68).toFixed(1),
    );
    const engageKm = 18;
    const pd = logisticPd(acousticRangeKm, engageKm, 3.0);
    sensors.push({
      id: 'acoustic-infrasound',
      name: 'Acoustic & Infrasound Array',
      spectrum: '0.5 Hz – 2 kHz Sound / Boom',
      hemisphere: 'Bottom / Ground Microphones',
      status: statusFromPd(pd),
      probabilityPct: pd,
      detectRangeKm: acousticRangeKm,
      engagementRangeKm: engageKm,
      physicsMetric: `${totalSplDb.toFixed(0)} dB SPL @ 100m`,
      dominantLeak:
        mach >= 1.0
          ? `Sonic boom shock cone (M${mach.toFixed(2)})`
          : carrierActive
          ? 'Unshrouded carrier booster exhaust roar'
          : cfg.landingGearDown
          ? 'Open wheel-well aero cavity howl'
          : 'Turbofan shear-layer jet noise',
      mitigation:
        mach >= 1.0
          ? 'Slow below Mach 0.95 to kill sonic boom'
          : carrierActive
          ? 'Jettison carrier booster after climb'
          : 'Cut throttle for silent gliding pass',
      fixType: mach >= 1.0 ? 'drop-subsonic' : carrierActive ? 'jettison-carrier' : 'cut-throttle',
    });
  }

  // 5. ESM / RWR / Passive RF Leakage
  {
    const rfLeakMw =
      (isPhantom ? 0.4 : 0.8) +
      (cfg.weaponsBayOpen ? 18 : 0) +
      (cfg.flapDesign === 'conventional-gap' ? 14 : 0) +
      (cfg.hooksDeployed ? 6 : 0) +
      (cfg.carrierAttached ? 22 : 0) +
      (Math.abs(cfg.testElevon) > 0.3 ? 4 : 0);
    const esmRangeKm = Number(clamp(Math.sqrt(rfLeakMw) * 9.2, 2.5, 95).toFixed(1));
    const engageKm = 32;
    const pd = logisticPd(esmRangeKm, engageKm, 3.1);
    sensors.push({
      id: 'esm-rf-leakage',
      name: 'ESM / Passive RF Leakage',
      spectrum: '0.5–18 GHz Unintended EMI',
      hemisphere: 'Omnidirectional',
      status: statusFromPd(pd),
      probabilityPct: pd,
      detectRangeKm: esmRangeKm,
      engagementRangeKm: engageKm,
      physicsMetric: `${(10 * Math.log10(rfLeakMw)).toFixed(1)} dBm EMI floor`,
      dominantLeak:
        cfg.carrierAttached
          ? 'Carrier umbilical / ignition telemetry EMI'
          : cfg.flapDesign === 'conventional-gap'
          ? 'Unshielded servo slot leakage (90° hinge)'
          : cfg.weaponsBayOpen
          ? 'Internal avionics bus leaking out open bay'
          : 'EMCON quiet compliant airframe',
      mitigation:
        cfg.carrierAttached
          ? 'Jettison carrier pod & break umbilical'
          : cfg.flapDesign === 'conventional-gap'
          ? 'Enable Zero-RF compliant sawtooth flaps'
          : 'Seal weapons bay doors for full EMCON',
      fixType: cfg.carrierAttached
        ? 'jettison-carrier'
        : cfg.flapDesign === 'conventional-gap'
        ? 'zero-rf-flaps'
        : cfg.weaponsBayOpen
        ? 'close-bay'
        : undefined,
    });
  }

  // 6. Electro-Optical / Visible & UV Contrail
  {
    const contrailActive = altitudeM >= 7500 && (effectiveThrottle > 0.22 || carrierActive);
    const silhouetteArea = (65 * (0.72 + m * 0.38) + (cfg.carrierAttached ? 14 : 0)) * (isPhantom ? 0.62 : 1.0);
    const eoRangeKm = Number(
      clamp(
        Math.sqrt(silhouetteArea) * 1.1 + (contrailActive ? 34 : 0) + (carrierActive ? 10 : 0),
        4,
        62,
      ).toFixed(1),
    );
    const engageKm = 24;
    const pd = logisticPd(eoRangeKm, engageKm, 3.2);
    sensors.push({
      id: 'electro-optical-contrail',
      name: 'Electro-Optical & Contrail (EO/UV)',
      spectrum: '0.28–0.95 μm UV / Visible',
      hemisphere: contrailActive ? 'All-Aspect Sky Contrast' : 'Bottom Silhouette',
      status: statusFromPd(pd),
      probabilityPct: pd,
      detectRangeKm: eoRangeKm,
      engagementRangeKm: engageKm,
      physicsMetric: contrailActive ? `CONTRAIL @ ${altitudeM}m` : 'No contrail · Low contrast',
      dominantLeak: contrailActive
        ? 'Ice-crystal exhaust contrail streaking across sky'
        : carrierActive
        ? 'High-contrast fuel pod + bright orange flame'
        : 'Dark airframe silhouette against sky',
      mitigation: contrailActive
        ? 'Descend below 7,000m contrail ceiling or cut throttle'
        : 'Use low-contrast stealth planform',
      fixType: contrailActive ? 'descend-contrail' : carrierActive ? 'jettison-carrier' : undefined,
    });
  }

  // 7. LIDAR / LADAR Active Laser Tracking
  {
    const retroFactor =
      (cfg.carrierAttached ? 2.1 : 1.0) +
      (cfg.landingGearDown ? 1.4 : 0) +
      (cfg.weaponsBayOpen ? 1.6 : 0) +
      (altitudeM >= 7500 && effectiveThrottle > 0.25 ? 1.2 : 0);
    const aerosolLoss = clamp(0.88 - (altitudeM < 3000 ? 0.25 : 0.06), 0.55, 0.92);
    const lidarRangeKm = Number(
      clamp(9.2 * Math.sqrt(retroFactor) * aerosolLoss * (isPhantom ? 0.62 : 1.0), 3, 28).toFixed(1),
    );
    const engageKm = 19;
    const pd = logisticPd(lidarRangeKm, engageKm, 3.4);
    sensors.push({
      id: 'lidar-ladar',
      name: 'LIDAR / LADAR Laser Tracker',
      spectrum: '1.064 / 1.55 μm Near-IR Laser',
      hemisphere: 'Line-of-Sight Surface',
      status: statusFromPd(pd),
      probabilityPct: pd,
      detectRangeKm: lidarRangeKm,
      engagementRangeKm: engageKm,
      physicsMetric: `β ${(retroFactor * 0.42).toFixed(2)} sr⁻¹·km⁻¹`,
      dominantLeak: cfg.landingGearDown
        ? 'Specular retro-glint off landing gear hubs'
        : cfg.weaponsBayOpen
        ? 'Flat internal bay corner laser bounce'
        : 'Diffuse micro-scatter off RAM skin',
      mitigation: 'Retract hardware & keep flight outside < 15km EO/laser cues',
      fixType: cfg.landingGearDown ? 'retract-gear' : cfg.weaponsBayOpen ? 'close-bay' : undefined,
    });
  }

  // 8. Magnetic Anomaly Detection (MAD) — 1/r^6 dipole falloff
  {
    const ferrousMassTons =
      6.2 +
      (cfg.carrierAttached ? 4.8 : 0) +
      (cfg.hooksDeployed ? 0.7 : 0) +
      (cfg.landingGearDown ? 1.1 : 0) +
      (cfg.weaponsBayOpen ? 0.9 : 0);
    const madRangeKm = Number(clamp(0.45 * Math.pow(ferrousMassTons / 4.0, 1 / 3), 0.35, 1.4).toFixed(2));
    const engageKm = 1.6;
    const pd = logisticPd(madRangeKm, engageKm, 4.5);
    sensors.push({
      id: 'magnetic-mad',
      name: 'Magnetic Anomaly (MAD)',
      spectrum: 'DC – 10 Hz Geomagnetic Dipole',
      hemisphere: 'Close-Range / Ground Gate',
      status: statusFromPd(pd),
      probabilityPct: pd,
      detectRangeKm: madRangeKm,
      engagementRangeKm: engageKm,
      physicsMetric: `${(ferrousMassTons * 18).toFixed(0)} nT @ 100m`,
      dominantLeak: cfg.carrierAttached
        ? 'Steel booster casing + dual turbofan shafts'
        : 'Twin titanium-steel engine cores',
      mitigation: 'Stay > 1.2 km above ground fluxgate sensors (1/r⁶ decay)',
      fixType: cfg.carrierAttached ? 'jettison-carrier' : undefined,
    });
  }

  // 9. Thermal / Barometric Wake & Vortex Sensor
  {
    const vortexGamma =
      (16 + (1 - m) * 14 + (cfg.landingGearDown ? 9 : 0) + (cfg.carrierAttached ? 11 : 0)) *
      (0.6 + mach * 0.45) *
      (isPhantom ? 0.72 : 1.0);
    const wakeRangeKm = Number(clamp(vortexGamma * 0.16, 1.8, 12.5).toFixed(1));
    const engageKm = 10;
    const pd = logisticPd(wakeRangeKm, engageKm, 2.9);
    sensors.push({
      id: 'wake-vortex',
      name: 'Wake Vortex & Barometric Trail',
      spectrum: '0.1–30 Hz Pressure / Doppler Wind',
      hemisphere: 'Trailing Aft Corridor',
      status: statusFromPd(pd),
      probabilityPct: pd,
      detectRangeKm: wakeRangeKm,
      engagementRangeKm: engageKm,
      physicsMetric: `Γ ${Math.round(vortexGamma)} m²/s circulation`,
      dominantLeak:
        m < 0.7
          ? 'High-induced-drag wingtip vortices (fighter span)'
          : cfg.carrierAttached
          ? 'Blunt carrier bluff-body wake shedding'
          : 'Smooth B-2 blended-wing wake decay',
      mitigation: 'Morph wing to ≥ 90% B-2 span & jettison carrier to halve wake Γ',
      fixType: cfg.carrierAttached ? 'jettison-carrier' : m < 0.85 ? 'morph-wing' : undefined,
    });
  }

  // 10. Space-Based Overhead IR (SBIRS) & Nadir SAR
  {
    const dorsalPlume =
      (carrierActive ? 680 * cfg.carrierEnginePower : 0) +
      effectiveThrottle * 240 * (isPhantom ? 0.52 : 1.0) +
      Math.max(0, mach - 1.1) * 320;
    const overheadExposure =
      dorsalPlume +
      (m > 0.75 ? 110 : 75) * (isPhantom ? 0.52 : 1.0) +
      (cfg.weaponsBayOpen ? 90 : 0);
    // Normalized satellite detection index mapped to realistic slant range vs LEO 420km threshold
    const sbirsRangeKm = Number(clamp(Math.sqrt(overheadExposure) * 19.5, 95, 820).toFixed(0));
    const engageKm = 420;
    const pd = logisticPd(sbirsRangeKm, engageKm, 3.3);
    sensors.push({
      id: 'space-sbirs-sar',
      name: 'Space Overhead IR / Nadir SAR',
      spectrum: 'LEO SWIR/MWIR + X-Band SAR',
      hemisphere: 'Top / Dorsal (Space)',
      status: statusFromPd(pd),
      probabilityPct: pd,
      detectRangeKm: sbirsRangeKm,
      engagementRangeKm: engageKm,
      physicsMetric: `${Math.round(overheadExposure)} W/sr dorsal · LEO track`,
      dominantLeak: carrierActive
        ? 'Unshielded booster plume visible from orbit'
        : mach > 1.15
        ? `Supersonic dorsal skin heating (M${mach.toFixed(2)})`
        : 'Shrouded dorsal deck reduces LEO contrast',
      mitigation: carrierActive
        ? 'Jettison takeoff carrier booster before cruise'
        : 'Cruise subsonic at low throttle (Silent Glide)',
      fixType: carrierActive ? 'jettison-carrier' : mach > 1.1 ? 'drop-subsonic' : 'cut-throttle',
    });
  }

  // Composite multi-sensor fusion probability: P_total = 1 - Π(1 - P_i)
  let pMissAll = 1;
  let detectedCount = 0;
  let trackingCount = 0;
  let undetectedCount = 0;
  let worst = sensors[0];
  for (const s of sensors) {
    pMissAll *= 1 - s.probabilityPct / 100;
    if (s.status === 'DETECTED') detectedCount++;
    else if (s.status === 'TRACKING') trackingCount++;
    else undetectedCount++;
    if (s.probabilityPct > worst.probabilityPct) worst = s;
  }
  const compositePdPct = Math.round(clamp((1 - pMissAll) * 100, 1, 99));
  const survivabilityPct = 100 - compositePdPct;

  return {
    compositePdPct,
    survivabilityPct,
    detectedCount,
    trackingCount,
    undetectedCount,
    highestThreatName: worst.name,
    sensors,
  };
}
