import {
  AircraftConfig,
  EvasionAction,
  PackedBeamBuffers,
  RadarBand,
  RadarParams,
  RadarRayHit,
  RadarSimResult,
  ThreatSiteReport,
} from './types';

const SPEED_OF_LIGHT = 299792458;

export const RADAR_BAND_SPECS: Record<
  RadarBand,
  {
    freqGhz: number;
    label: string;
    antennaGainDb: number;
    noiseFloorDbw: number;
    atmAttenDbPerKm: number;
  }
> = {
  VHF: {
    freqGhz: 0.15,
    label: 'VHF 150 MHz (Early Warning)',
    antennaGainDb: 22,
    noiseFloorDbw: -131,
    atmAttenDbPerKm: 0.002,
  },
  L: {
    freqGhz: 1.3,
    label: 'L-Band 1.3 GHz (AWACS)',
    antennaGainDb: 31,
    noiseFloorDbw: -134,
    atmAttenDbPerKm: 0.006,
  },
  S: {
    freqGhz: 3.0,
    label: 'S-Band 3.0 GHz (AEGIS/Search)',
    antennaGainDb: 35,
    noiseFloorDbw: -135,
    atmAttenDbPerKm: 0.012,
  },
  X: {
    freqGhz: 9.5,
    label: 'X-Band 9.5 GHz (Fire Control)',
    antennaGainDb: 39,
    noiseFloorDbw: -136,
    atmAttenDbPerKm: 0.032,
  },
  Ka: {
    freqGhz: 35.0,
    label: 'Ka-Band 35 GHz (Seeker)',
    antennaGainDb: 43,
    noiseFloorDbw: -133,
    atmAttenDbPerKm: 0.14,
  },
};

interface ThreatStationDef {
  id: string;
  name: string;
  band: RadarBand;
  azimuthDeg: number;
  elevationDeg: number;
  siteRangeKm: number;
  siteAltitudeM: number;
  txPowerKw: number;
}

const THREAT_NETWORK: ThreatStationDef[] = [
  {
    id: 'vhf-ew',
    name: 'VHF Early Warning Array',
    band: 'VHF',
    azimuthDeg: 14,
    elevationDeg: -7,
    siteRangeKm: 44,
    siteAltitudeM: 120,
    txPowerKw: 550,
  },
  {
    id: 's-aegis',
    name: 'S-Band Naval Search (Horizon)',
    band: 'S',
    azimuthDeg: 44,
    elevationDeg: -5,
    siteRangeKm: 65,
    siteAltitudeM: 25,
    txPowerKw: 950,
  },
  {
    id: 'x-belly-sam',
    name: 'X-Band SAM Fire-Control (Belly)',
    band: 'X',
    azimuthDeg: 135,
    elevationDeg: -52,
    siteRangeKm: 32,
    siteAltitudeM: 180,
    txPowerKw: 320,
  },
  {
    id: 'x-nadir',
    name: 'X-Band Steep Look-Up Mobile',
    band: 'X',
    azimuthDeg: 312,
    elevationDeg: -65,
    siteRangeKm: 32,
    siteAltitudeM: 150,
    txPowerKw: 85,
  },
  {
    id: 'l-awacs',
    name: 'L-Band High-Alt AWACS (Top)',
    band: 'L',
    azimuthDeg: 245,
    elevationDeg: 28,
    siteRangeKm: 92,
    siteAltitudeM: 10500,
    txPowerKw: 900,
  },
  {
    id: 'ka-seeker',
    name: 'Ka-Band Interceptor Seeker (Aft)',
    band: 'Ka',
    azimuthDeg: 172,
    elevationDeg: 6,
    siteRangeKm: 26,
    siteAltitudeM: 8200,
    txPowerKw: 90,
  },
  {
    id: 'vhf-oth',
    name: 'VHF Mountain Over-Horizon (Beam)',
    band: 'VHF',
    azimuthDeg: 282,
    elevationDeg: -4,
    siteRangeKm: 54,
    siteAltitudeM: 420,
    txPowerKw: 620,
  },
  {
    id: 'x-belly-drone',
    name: 'X-Band Coastal SAM (Port Belly)',
    band: 'X',
    azimuthDeg: 225,
    elevationDeg: -46,
    siteRangeKm: 34,
    siteAltitudeM: 90,
    txPowerKw: 260,
  },
  {
    id: 's-gap-filler',
    name: 'S-Band Valley Gap-Filler (-14°)',
    band: 'S',
    azimuthDeg: 112,
    elevationDeg: -14,
    siteRangeKm: 48,
    siteAltitudeM: 310,
    txPowerKw: 480,
  },
  {
    id: 'l-awacs-stbd',
    name: 'L-Band Companion AWACS (Top-Stbd)',
    band: 'L',
    azimuthDeg: 78,
    elevationDeg: 34,
    siteRangeKm: 88,
    siteAltitudeM: 11200,
    txPowerKw: 750,
  },
  {
    id: 'x-nose-maritime',
    name: 'X-Band Destroyer Array (Bow)',
    band: 'X',
    azimuthDeg: 22,
    elevationDeg: -18,
    siteRangeKm: 38,
    siteAltitudeM: 35,
    txPowerKw: 210,
  },
  {
    id: 'ka-headon',
    name: 'Ka-Band Nose Aspect Seeker',
    band: 'Ka',
    azimuthDeg: 354,
    elevationDeg: 11,
    siteRangeKm: 24,
    siteAltitudeM: 9800,
    txPowerKw: 85,
  },
];

export const MAX_RADAR_SITES = THREAT_NETWORK.length;
export const BINARY_BEAM_SEQUENCE: number[] = [
  2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384,
];
export const MAX_RADAR_BEAMS = BINARY_BEAM_SEQUENCE[BINARY_BEAM_SEQUENCE.length - 1];
export const REBOUNCE_BOX_WIDTH_M = 750; // 2,460 ft wide engagement volume
export const REBOUNCE_BOX_WIDTH_FT = 2460;
export const REBOUNCE_BOX_HEIGHT_M = 150; // 492 ft tall varied height relief (-125m to +25m)
export const REBOUNCE_BOX_HEIGHT_FT = 492;
export const REBOUNCE_HALF_SPAN_M = REBOUNCE_BOX_WIDTH_M * 0.5;
export const REBOUNCE_MIN_Y = -125;
export const REBOUNCE_MAX_Y = 25;

/** Snaps any requested beam count to the nearest valid binary power-of-2 step (2..16384). */
export function snapToBinaryBeamCount(raw: number): number {
  const target = Math.max(2, Math.min(MAX_RADAR_BEAMS, Number.isFinite(raw) ? raw : 1024));
  let best = BINARY_BEAM_SEQUENCE[0];
  let bestDiff = Math.abs(Math.log2(target) - Math.log2(best));
  for (let i = 1; i < BINARY_BEAM_SEQUENCE.length; i++) {
    const cand = BINARY_BEAM_SEQUENCE[i];
    const diff = Math.abs(Math.log2(target) - Math.log2(cand));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = cand;
    }
  }
  return best;
}

/** Divides totalBeams equally across siteCount stations; sum === totalBeams always. */
export function allocateEqualBeams(totalBeams: number, siteCount: number): number[] {
  const sites = Math.max(1, Math.round(siteCount));
  const total = Math.max(1, Math.round(totalBeams));
  const base = Math.floor(total / sites);
  const rem = total % sites;
  const out = new Array<number>(sites);
  for (let i = 0; i < sites; i++) {
    out[i] = base + (i < rem ? 1 : 0);
  }
  return out;
}

/**
 * Varied-height 750m x 150m (2,460ft x 492ft) terrain relief heightfield around HAN.
 * Ranges from -125m deep valley floor up to +25m flanking ridge crests (150m total relief).
 */
export function sampleRebounceTerrainY(x: number, z: number): number {
  const u = Math.max(-1, Math.min(1, x / REBOUNCE_HALF_SPAN_M));
  const v = Math.max(-1, Math.min(1, z / REBOUNCE_HALF_SPAN_M));
  const distNorm = Math.hypot(u, v);

  // Central valley trough keeps mid-air HAN well above floor at (0, 0), flanked by tall varied ridges
  const canyon = -104 + 48 * Math.min(1, Math.abs(u) * 1.35);
  const ridges =
    34 * Math.sin(u * 3.4 + 0.5) * Math.cos(v * 2.6 - 0.35) +
    26 * Math.cos((u - v) * 2.5) +
    19 * Math.sin(u * 5.8 + v * 4.1);
  const rimClimb = 42 * Math.max(0, distNorm - 0.38);

  return Math.max(REBOUNCE_MIN_Y, Math.min(REBOUNCE_MAX_Y, canyon + ridges + rimClimb));
}

function sampleRebounceTerrainNormal(x: number, z: number): [number, number, number] {
  const eps = 2.0;
  const hx0 = sampleRebounceTerrainY(x - eps, z);
  const hx1 = sampleRebounceTerrainY(x + eps, z);
  const hz0 = sampleRebounceTerrainY(x, z - eps);
  const hz1 = sampleRebounceTerrainY(x, z + eps);
  return normalize3([-(hx1 - hx0) / (2 * eps), 1.0, -(hz1 - hz0) / (2 * eps)]);
}

function traceEnvironmentRebounce(
  startPt: [number, number, number],
  dir: [number, number, number],
): { hitPos: [number, number, number]; normal: [number, number, number]; label: string } | null {
  const stepM = 12;
  const maxTravelM = 460;
  let prevT = 0;

  for (let t = 6; t <= maxTravelM; t += stepM) {
    const px = startPt[0] + dir[0] * t;
    const py = startPt[1] + dir[1] * t;
    const pz = startPt[2] + dir[2] * t;

    if (Math.abs(px) > REBOUNCE_HALF_SPAN_M || Math.abs(pz) > REBOUNCE_HALF_SPAN_M) {
      return null;
    }

    const groundY = sampleRebounceTerrainY(px, pz);
    if (py <= groundY) {
      let lo = prevT;
      let hi = t;
      for (let b = 0; b < 6; b++) {
        const mid = (lo + hi) * 0.5;
        const mx = startPt[0] + dir[0] * mid;
        const my = startPt[1] + dir[1] * mid;
        const mz = startPt[2] + dir[2] * mid;
        if (my <= sampleRebounceTerrainY(mx, mz)) {
          hi = mid;
        } else {
          lo = mid;
        }
      }
      const hx = startPt[0] + dir[0] * hi;
      const hz = startPt[2] + dir[2] * hi;
      const hy = sampleRebounceTerrainY(hx, hz);
      const normal = sampleRebounceTerrainNormal(hx, hz);
      const altLabel = `${Math.round(hy)}m`;
      const distLabel = `${Math.round(Math.hypot(hx, hz))}m`;
      const kind = hy > -35 ? 'Ridge Crest' : hy > -85 ? 'Canyon Shelf' : 'Valley Floor';
      return {
        hitPos: [hx, hy, hz],
        normal,
        label: `${kind} (${altLabel}, r=${distLabel})`,
      };
    }

    // Top atmospheric multipath inversion cap at +25m when ascending steep outer edges
    if (py >= REBOUNCE_MAX_Y && dir[1] > 0.04 && Math.hypot(px, pz) > 95 && t > 85) {
      return {
        hitPos: [px, REBOUNCE_MAX_Y, pz],
        normal: [0, -1, 0],
        label: `Inversion Duct (+${REBOUNCE_MAX_Y}m, r=${Math.round(Math.hypot(px, pz))}m)`,
      };
    }

    prevT = t;
  }

  return null;
}

interface FacetTarget {
  center: [number, number, number];
  normal: [number, number, number];
  area: number;
  sharpness: number;
  edgeSweepDeg: number;
  component: RadarRayHit['component'];
  label: string;
}

/**
 * Generates physical 3D faceted targets representing the HAN (KAAN-B2) airframe
 * including full top, horizon, and VENTRAL BOTTOM surfaces, landing gear,
 * compliant/gapped flaps (NO magic paint/coat!), hooks, and takeoff carrier.
 */
function buildAirframeFacets(cfg: AircraftConfig): FacetTarget[] {
  const facets: FacetTarget[] = [];
  const isPhantom = cfg.airframeProfile === 'phantom-vlo';
  const m = isPhantom ? Math.max(0.85, Math.min(1, cfg.gliderMorph)) : Math.min(1, Math.max(0, cfg.gliderMorph));
  const spanScale = 0.44 + m * 0.56;
  const edgeSweep = isPhantom ? 35 : 33;

  // 1. Chined forward nose facets (upper & lower diamond chines deflect radar away from horizon)
  facets.push(
    { center: [0.6, 0.35, -7.2], normal: normalize3([0.52, 0.72, -0.45]), area: isPhantom ? 3.2 : 4.2, sharpness: isPhantom ? 78 : 48, edgeSweepDeg: isPhantom ? 35 : 57, component: 'airframe', label: 'Stbd Nose Upper Chine' },
    { center: [-0.6, 0.35, -7.2], normal: normalize3([-0.52, 0.72, -0.45]), area: isPhantom ? 3.2 : 4.2, sharpness: isPhantom ? 78 : 48, edgeSweepDeg: isPhantom ? 35 : 57, component: 'airframe', label: 'Port Nose Upper Chine' },
    { center: [0.6, -0.25, -7.2], normal: normalize3([0.52, -0.74, -0.42]), area: isPhantom ? 2.9 : 3.8, sharpness: isPhantom ? 225 : 140, edgeSweepDeg: isPhantom ? 35 : 57, component: 'belly', label: 'Stbd Lower Fuselage Chine' },
    { center: [-0.6, -0.25, -7.2], normal: normalize3([-0.52, -0.74, -0.42]), area: isPhantom ? 2.9 : 3.8, sharpness: isPhantom ? 225 : 140, edgeSweepDeg: isPhantom ? 35 : 57, component: 'belly', label: 'Port Lower Fuselage Chine' },
  );

  // 2. Ventral Flat Stealth Belly Facets (razor-flat continuous pan on Phantom VLO narrows specular flash)
  facets.push(
    { center: [0, -0.58, -1.8], normal: normalize3([0.1, -0.99, -0.08]), area: isPhantom ? 4.4 : 5.5, sharpness: isPhantom ? 290 : 185, edgeSweepDeg: 0, component: 'belly', label: 'Fwd Lower Fuselage Belly' },
    { center: [0, -0.55, 2.2], normal: normalize3([-0.1, -0.99, 0.08]), area: isPhantom ? 4.6 : 5.8, sharpness: isPhantom ? 290 : 185, edgeSweepDeg: 0, component: 'belly', label: 'Aft Lower Fuselage Belly' },
  );
  if (!isPhantom) {
    facets.push(
      { center: [1.35, -0.28, -2.9], normal: normalize3([0.62, -0.68, -0.39]), area: 2.2, sharpness: 130, edgeSweepDeg: 33, component: 'belly', label: 'Stbd Lower Intake Belly' },
      { center: [-1.35, -0.28, -2.9], normal: normalize3([-0.62, -0.68, -0.39]), area: 2.2, sharpness: 130, edgeSweepDeg: 33, component: 'belly', label: 'Port Lower Intake Belly' },
    );
  }

  // 3. Centerbody dorsal & intakes (Phantom VLO uses dorsal serpentine intakes masked from belly SAMs)
  if (isPhantom) {
    facets.push(
      { center: [1.55, 0.58, -2.2], normal: normalize3([0.28, 0.91, -0.31]), area: 1.4, sharpness: 120, edgeSweepDeg: edgeSweep, component: 'airframe', label: 'Stbd Dorsal Serpentine Intake' },
      { center: [-1.55, 0.58, -2.2], normal: normalize3([-0.28, 0.91, -0.31]), area: 1.4, sharpness: 120, edgeSweepDeg: edgeSweep, component: 'airframe', label: 'Port Dorsal Serpentine Intake' },
      { center: [0, 0.78, -0.8], normal: [0, 1, 0], area: 7.4, sharpness: 170, edgeSweepDeg: edgeSweep, component: 'airframe', label: 'Blended Dorsal Centerbody' },
    );
  } else {
    facets.push(
      { center: [1.35, 0.15, -3.0], normal: normalize3([0.82, 0.45, -0.35]), area: 2.6, sharpness: 44, edgeSweepDeg: 33, component: 'airframe', label: 'Stbd DSI Intake Cowl' },
      { center: [-1.35, 0.15, -3.0], normal: normalize3([-0.82, 0.45, -0.35]), area: 2.6, sharpness: 44, edgeSweepDeg: 33, component: 'airframe', label: 'Port DSI Intake Cowl' },
      { center: [0, 0.92, -1.0], normal: [0, 1, 0], area: 8.5, sharpness: 105, edgeSweepDeg: 33, component: 'airframe', label: 'Dorsal Centerbody Deck' },
    );
  }

  // 4. Swept flying-wing leading edges & upper/lower planform decks
  for (const side of [-1, 1] as const) {
    const xMid = side * (8.5 * spanScale);
    const zMid = 2.6 + (1 - m) * 0.4;
    const tag = side > 0 ? 'Stbd' : 'Port';
    facets.push(
      { center: [xMid, 0.06, zMid], normal: normalize3([side * 0.48, 0.56, -0.67]), area: (3.6 + m * 2.2) * (isPhantom ? 0.72 : 1), sharpness: isPhantom ? 145 : 88, edgeSweepDeg: edgeSweep, component: 'wing', label: `${tag} ${edgeSweep}° Upper Leading Edge` },
      { center: [xMid, -0.04, zMid], normal: normalize3([side * 0.48, -0.58, -0.66]), area: (3.6 + m * 2.2) * (isPhantom ? 0.72 : 1), sharpness: isPhantom ? 145 : 88, edgeSweepDeg: edgeSweep, component: 'wing', label: `${tag} ${edgeSweep}° Lower Leading Edge` },
      { center: [xMid, 0.25, zMid + 2.2], normal: [0, 1, 0], area: (14 + m * 12) * (isPhantom ? 0.8 : 1), sharpness: isPhantom ? 210 : 135, edgeSweepDeg: edgeSweep, component: 'wing', label: `${tag} Upper Wing Planform` },
      { center: [xMid, -0.22, zMid + 2.2], normal: [0, -1, 0], area: (14 + m * 12) * (isPhantom ? 0.8 : 1), sharpness: isPhantom ? 210 : 135, edgeSweepDeg: edgeSweep, component: 'belly', label: `${tag} Lower Wing Belly` },
    );
  }

  // 5. KAAN retracting twin vertical tails (completely eliminated on Phantom VLO tailless kite!)
  if (!isPhantom) {
    const tailExposure = Math.max(0, 1 - Math.max(0, m - 0.15) / 0.7);
    if (tailExposure > 0.05) {
      for (const side of [-1, 1] as const) {
        facets.push({
          center: [side * 1.45, 1.2 * tailExposure, 5.2],
          normal: normalize3([side * 0.92, 0.38, 0.05]),
          area: 2.4 * tailExposure,
          sharpness: 11,
          edgeSweepDeg: 35,
          component: 'airframe',
          label: side > 0 ? 'Stbd Vertical Tail' : 'Port Vertical Tail',
        });
      }
    }
  }

  // 6. Working Flaps — Geometric Design ONLY (Zero Paint/Coat!)
  const elevonRad = cfg.testElevon * 0.55;
  const splitRad = cfg.testSplitRudder * 0.72;
  const isCompliant = cfg.flapDesign === 'compliant-sawtooth';

  for (const side of [-1, 1] as const) {
    const xFlap = side * (9.5 * spanScale);
    const zFlap = 7.4;
    const tag = side > 0 ? 'Stbd' : 'Port';

    if (isCompliant) {
      facets.push(
        {
          center: [xFlap, 0.06, zFlap],
          normal: normalize3([side * 0.12, Math.cos(elevonRad * 0.5), Math.sin(elevonRad * 0.5) * 0.55]),
          area: 1.4,
          sharpness: 52,
          edgeSweepDeg: 33,
          component: 'flaps',
          label: `${tag} Sawtooth Flap Upper`,
        },
        {
          center: [xFlap, -0.05, zFlap],
          normal: normalize3([side * 0.12, -Math.cos(elevonRad * 0.5), Math.sin(elevonRad * 0.5) * 0.55]),
          area: 1.4,
          sharpness: 52,
          edgeSweepDeg: 33,
          component: 'flaps',
          label: `${tag} Sawtooth Flap Lower`,
        },
      );
      if (splitRad > 0.04) {
        facets.push({
          center: [side * (15.0 * spanScale), 0.14, 9.5],
          normal: normalize3([side * 0.38, Math.cos(splitRad), Math.sin(splitRad)]),
          area: 1.1 * (0.3 + splitRad),
          sharpness: 24,
          edgeSweepDeg: 33,
          component: 'flaps',
          label: `${tag} Sawtooth Split Rudder`,
        });
      }
    } else {
      facets.push(
        {
          center: [xFlap, 0.02, zFlap],
          normal: normalize3([0, 0.18, 0.98]),
          area: 2.2,
          sharpness: 2.8,
          edgeSweepDeg: 90,
          component: 'flaps',
          label: `${tag} 90° Flap Hinge Slot`,
        },
        {
          center: [xFlap, -0.08, zFlap - 0.3],
          normal: normalize3([side * 0.35, -0.65, 0.67]),
          area: 1.9,
          sharpness: 2.8,
          edgeSweepDeg: 90,
          component: 'flaps',
          label: `${tag} Underside Flap Pod`,
        },
      );
      if (splitRad > 0.04) {
        facets.push({
          center: [side * (15.0 * spanScale), 0.1, 9.5],
          normal: normalize3([0, 0.15, 0.99]),
          area: 1.8 * (0.4 + splitRad),
          sharpness: 2.4,
          edgeSweepDeg: 90,
          component: 'flaps',
          label: `${tag} Gapped Split Rudder`,
        });
      }
    }
  }

  // 7. Exposed Tricycle Landing Gear
  if (cfg.landingGearDown) {
    facets.push(
      { center: [0, -1.2, -5.8], normal: normalize3([0.35, -0.75, -0.55]), area: 1.1, sharpness: 2.2, edgeSweepDeg: 90, component: 'gear', label: 'Nose Gear Strut' },
      { center: [-2.35, -1.2, 1.4], normal: normalize3([-0.7, -0.65, 0.25]), area: 1.4, sharpness: 2.2, edgeSweepDeg: 90, component: 'gear', label: 'Port Main Gear' },
      { center: [2.35, -1.2, 1.4], normal: normalize3([0.7, -0.65, 0.25]), area: 1.4, sharpness: 2.2, edgeSweepDeg: 90, component: 'gear', label: 'Stbd Main Gear' },
    );
  }

  // 8. Ventral Capture Hooks
  if (cfg.hooksDeployed || cfg.carrierAttached) {
    for (const hz of [-1.25, 1.85]) {
      facets.push(
        { center: [0.32, -0.88, hz], normal: normalize3([0.68, -0.65, -0.34]), area: 0.65, sharpness: 2.5, edgeSweepDeg: 90, component: 'hooks', label: 'Stbd Ventral Hook Jaw' },
        { center: [-0.32, -0.88, hz], normal: normalize3([-0.68, -0.65, -0.34]), area: 0.65, sharpness: 2.5, edgeSweepDeg: 90, component: 'hooks', label: 'Port Ventral Hook Jaw' },
      );
    }
  }

  // 9. Takeoff-Only Carrier Capsule
  if (cfg.carrierAttached) {
    facets.push(
      { center: [0, -1.32, -2.0], normal: normalize3([0, -0.45, -0.89]), area: 1.1, sharpness: 3.5, edgeSweepDeg: 0, component: 'carrier', label: 'Carrier Nose Ogive' },
      { center: [0.44, -1.32, 0.35], normal: normalize3([0.78, -0.62, 0]), area: 2.5, sharpness: 2.6, edgeSweepDeg: 90, component: 'carrier', label: 'Carrier Stbd Rib' },
      { center: [-0.44, -1.32, 0.35], normal: normalize3([-0.78, -0.62, 0]), area: 2.5, sharpness: 2.6, edgeSweepDeg: 90, component: 'carrier', label: 'Carrier Port Rib' },
      { center: [0, -1.52, 0.35], normal: [0, -1, 0], area: 2.8, sharpness: 2.4, edgeSweepDeg: 90, component: 'carrier', label: 'Carrier Ventral Tank' },
      { center: [0, -1.32, 2.9], normal: normalize3([0, -0.25, 0.97]), area: 1.2, sharpness: 2.4, edgeSweepDeg: 90, component: 'carrier', label: 'Carrier Aft Nozzle' },
    );
  }

  // 10. Open Ventral Weapons Bay Cavity Trap
  if (cfg.weaponsBayOpen) {
    facets.push(
      { center: [-0.75, -0.78, 0.8], normal: normalize3([0.55, -0.83, 0]), area: 3.2, sharpness: 2.0, edgeSweepDeg: 90, component: 'bay', label: 'Port Open Bay Wall' },
      { center: [0.75, -0.78, 0.8], normal: normalize3([-0.55, -0.83, 0]), area: 3.2, sharpness: 2.0, edgeSweepDeg: 90, component: 'bay', label: 'Stbd Open Bay Wall' },
    );
  }

  return facets;
}

interface AngleEvalResult {
  totalM2: number;
  airframeM2: number;
  bellyM2: number;
  flapsM2: number;
  hooksM2: number;
  carrierM2: number;
  bayM2: number;
  gearM2: number;
  dominantComponent: string;
}

function evaluateMonostaticAngle(
  facets: FacetTarget[],
  cfg: AircraftConfig,
  azDeg: number,
  elDeg: number,
  wavelengthM: number,
): AngleEvalResult {
  const az = (azDeg * Math.PI) / 180;
  const el = (elDeg * Math.PI) / 180;
  const radarDirX = Math.sin(az) * Math.cos(el);
  const radarDirY = Math.sin(el);
  const radarDirZ = -Math.cos(az) * Math.cos(el);

  const isPhantom = cfg.airframeProfile === 'phantom-vlo';
  const vhfResonance = wavelengthM > 0.5 ? Math.min(8.5, 1 + (wavelengthM / 0.35) * 1.4) : 1.0;

  let airframeM2 = (isPhantom ? 0.0000028 : 0.000016) * vhfResonance;
  let bellyM2 = (isPhantom ? 0.0000014 : 0.000008) * vhfResonance;
  let flapsM2 = 0;
  let hooksM2 = 0;
  let carrierM2 = 0;
  let bayM2 = 0;
  let gearM2 = 0;

  const kWave = (2 * Math.PI) / Math.max(0.005, wavelengthM);

  for (const f of facets) {
    const cosTheta = radarDirX * f.normal[0] + radarDirY * f.normal[1] + radarDirZ * f.normal[2];
    if (cosTheta <= 0) continue;

    const poPeak = (4 * Math.PI * f.area * f.area) / Math.max(0.0004, wavelengthM * wavelengthM);
    const sharpBoost = isPhantom && (f.component === 'belly' || f.component === 'airframe' || f.component === 'wing') ? 1.4 : 1.0;
    const lobe = Math.pow(cosTheta, f.sharpness * sharpBoost * (wavelengthM > 0.4 ? 0.45 : 1.0));

    let edgeSpike = 0;
    if (f.edgeSweepDeg > 0 && f.edgeSweepDeg < 89 && Math.abs(elDeg) < 35) {
      const spikeAngles = [
        90 - f.edgeSweepDeg,
        90 + f.edgeSweepDeg,
        270 - f.edgeSweepDeg,
        270 + f.edgeSweepDeg,
      ];
      for (const sa of spikeAngles) {
        const dAng = angleDiffDeg(azDeg, sa);
        const beamWidth = isPhantom
          ? 1.4
          : cfg.flapDesign === 'compliant-sawtooth'
          ? 2.6
          : 11.0;
        const sawtoothScale = isPhantom
          ? 0.08
          : cfg.flapDesign === 'compliant-sawtooth'
          ? 0.25
          : 1.0;
        if (dAng < beamWidth * 2.5) {
          edgeSpike +=
            Math.exp(-(dAng * dAng) / (2 * beamWidth * beamWidth)) * f.area * 0.012 * sawtoothScale;
        }
      }
    }

    const poScaled = Math.min(24, poPeak * 0.0005 * lobe) * (1 / Math.max(1, kWave * 0.01));
    const contribution = poScaled + edgeSpike * vhfResonance;

    if (f.component === 'flaps') {
      const factor = cfg.flapDesign === 'compliant-sawtooth' ? (isPhantom ? 0.008 : 0.02) : 2.1;
      flapsM2 += contribution * factor;
    } else if (f.component === 'hooks') {
      hooksM2 += contribution * 1.65;
    } else if (f.component === 'carrier') {
      carrierM2 += contribution * 1.5;
    } else if (f.component === 'bay') {
      bayM2 += contribution * 2.8;
    } else if (f.component === 'gear') {
      gearM2 += contribution * 2.2;
    } else if (f.component === 'belly' || f.component === 'wing') {
      bellyM2 += contribution * (isPhantom ? 0.004 : 0.025);
    } else {
      airframeM2 += contribution * (isPhantom ? 0.012 : 0.08);
    }
  }

  // Note vertical tail VHF broadside resonance when gliderMorph < 0.85
  const totalM2 = Math.max(
    1e-6,
    airframeM2 + bellyM2 + flapsM2 + hooksM2 + carrierM2 + bayM2 + gearM2,
  );

  // Identify dominant physical leak component at this look angle
  const buckets: Array<[string, number]> = [
    ['Takeoff Carrier Pod (not jettisoned)', carrierM2],
    ['Open Weapons Bay Cavity', bayM2],
    ['Extended Landing Gear', gearM2],
    ['Deployed Capture Hooks', hooksM2],
    ['Gapped Flap 90° Hinge Slots', cfg.flapDesign === 'conventional-gap' ? flapsM2 : 0],
    ['Belly Planform / Nadir Reflection', bellyM2],
    [
      cfg.gliderMorph < 0.85 ? 'Airframe + Unfolded Tails' : '33° Edge Specular / Wing Skin',
      airframeM2 + (cfg.flapDesign === 'compliant-sawtooth' ? flapsM2 : 0),
    ],
  ];
  buckets.sort((a, b) => b[1] - a[1]);

  return {
    totalM2,
    airframeM2,
    bellyM2,
    flapsM2,
    hooksM2,
    carrierM2,
    bayM2,
    gearM2,
    dominantComponent: buckets[0][0],
  };
}

/**
 * Computes Radar Range Equation max range (km) + Earth-curvature radio horizon (km)
 * and two-way atmospheric gaseous loss.
 */
function computeSiteDetection(
  band: RadarBand,
  rcsM2: number,
  txPowerKw: number,
  siteAltM: number,
  targetAltM: number,
): { detectRangeKm: number; horizonMaxKm: number; effectiveRangeKm: number } {
  const spec = RADAR_BAND_SPECS[band];
  const wavelengthM = SPEED_OF_LIGHT / (spec.freqGhz * 1e9);
  const ptWatts = Math.max(1, txPowerKw) * 1000;
  const gainLin = Math.pow(10, spec.antennaGainDb / 10);
  const sMinWatts = Math.pow(10, spec.noiseFloorDbw / 10);

  let rKm =
    Math.pow(
      (ptWatts * gainLin * gainLin * wavelengthM * wavelengthM * rcsM2) /
        (Math.pow(4 * Math.PI, 3) * sMinWatts),
      0.25,
    ) / 1000;

  // Iterative atmospheric two-way attenuation correction
  for (let i = 0; i < 2; i++) {
    const lossDb = 2 * spec.atmAttenDbPerKm * rKm;
    rKm = rKm * Math.pow(10, -lossDb / 40);
  }

  // Smooth-earth 4/3 effective radius Radar Horizon (km)
  const horizonMaxKm =
    4.12 * (Math.sqrt(Math.max(1, siteAltM)) + Math.sqrt(Math.max(1, targetAltM)));
  const effectiveRangeKm = Math.min(rKm, horizonMaxKm);

  return {
    detectRangeKm: Number(rKm.toFixed(1)),
    horizonMaxKm: Number(horizonMaxKm.toFixed(1)),
    effectiveRangeKm: Number(effectiveRangeKm.toFixed(1)),
  };
}

function classifyHemisphere(elDeg: number): 'Bottom / Belly' | 'Horizon / Beam' | 'Top / Dorsal' {
  if (elDeg <= -15) return 'Bottom / Belly';
  if (elDeg >= 15) return 'Top / Dorsal';
  return 'Horizon / Beam';
}

function traceRadarRays(
  facets: FacetTarget[],
  cfg: AircraftConfig,
  azDeg: number,
  elDeg: number,
  beamCount = 60,
): RadarRayHit[] {
  // Keep representative JS diagnostic ray objects capped <= 120 for fast UI cards & path logs
  const targetBeams = Math.max(12, Math.min(120, Math.round(beamCount || 60)));
  const az = (azDeg * Math.PI) / 180;
  const el = (elDeg * Math.PI) / 180;
  const radarDir: [number, number, number] = [
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    -Math.cos(az) * Math.cos(el),
  ];
  const inc: [number, number, number] = [-radarDir[0], -radarDir[1], -radarDir[2]];
  const rayLen = 14.5;

  const findNextBounce = (
    p: [number, number, number],
    dir: [number, number, number],
    ignoreIdx: number,
  ): { facet: FacetTarget; idx: number; hitPos: [number, number, number] } | null => {
    let bestDist = 7.2;
    let best: { facet: FacetTarget; idx: number; hitPos: [number, number, number] } | null = null;
    for (let j = 0; j < facets.length; j++) {
      if (j === ignoreIdx) continue;
      const cand = facets[j];
      const denom =
        dir[0] * cand.normal[0] + dir[1] * cand.normal[1] + dir[2] * cand.normal[2];
      if (denom >= -0.06) continue; // Ray must strike front face
      const dx = cand.center[0] - p[0];
      const dy = cand.center[1] - p[1];
      const dz = cand.center[2] - p[2];
      const t = (dx * cand.normal[0] + dy * cand.normal[1] + dz * cand.normal[2]) / denom;
      if (t <= 0.12 || t >= bestDist) continue;
      const hx = p[0] + dir[0] * t;
      const hy = p[1] + dir[1] * t;
      const hz = p[2] + dir[2] * t;
      const distSq =
        (hx - cand.center[0]) ** 2 + (hy - cand.center[1]) ** 2 + (hz - cand.center[2]) ** 2;
      const boundR = Math.max(0.9, Math.sqrt(cand.area) * 1.15);
      if (distSq <= boundR * boundR) {
        bestDist = t;
        best = { facet: cand, idx: j, hitPos: [hx, hy, hz] };
      }
    }
    return best;
  };

  // Select illuminated and priority lower fuselage / sawtooth flap facets
  const candidates: Array<{ facet: FacetTarget; idx: number; dotRN: number }> = [];
  for (let i = 0; i < facets.length; i++) {
    const f = facets[i];
    const dotRN = radarDir[0] * f.normal[0] + radarDir[1] * f.normal[1] + radarDir[2] * f.normal[2];
    const isPriorityRegion = f.component === 'belly' || f.component === 'flaps';
    if (dotRN > (isPriorityRegion ? -0.15 : 0.04)) {
      candidates.push({ facet: f, idx: i, dotRN });
    }
  }
  if (candidates.length === 0) {
    for (let i = 0; i < Math.min(8, facets.length); i++) {
      const f = facets[i];
      const dotRN = radarDir[0] * f.normal[0] + radarDir[1] * f.normal[1] + radarDir[2] * f.normal[2];
      candidates.push({ facet: f, idx: i, dotRN });
    }
  }

  // Allocate exact targetBeams stratified across candidates (giving priority to belly, flaps & exposed gear/hooks/carrier)
  const allocations = new Array<number>(candidates.length).fill(0);
  let remaining = targetBeams;
  for (let i = 0; i < candidates.length && remaining > 0; i++) {
    allocations[i] = 1;
    remaining--;
  }
  if (remaining > 0) {
    const weights = candidates.map(({ facet: f }) => {
      const prio =
        f.component === 'belly' || f.component === 'flaps'
          ? 1.55
          : f.component === 'carrier' || f.component === 'hooks' || f.component === 'bay'
          ? 1.35
          : 1.0;
      return Math.max(0.7, Math.sqrt(f.area) * prio);
    });
    const weightSum = weights.reduce((a, b) => a + b, 0) || 1;
    const remainders: Array<{ idx: number; frac: number }> = [];
    let added = 0;
    for (let i = 0; i < candidates.length; i++) {
      const exact = (remaining * weights[i]) / weightSum;
      const whole = Math.floor(exact);
      allocations[i] += whole;
      added += whole;
      remainders.push({ idx: i, frac: exact - whole });
    }
    remainders.sort((a, b) => b.frac - a.frac);
    let left = remaining - added;
    for (let k = 0; k < remainders.length && left > 0; k++) {
      allocations[remainders[k].idx]++;
      left--;
    }
  }

  const hits: RadarRayHit[] = [];
  for (let c = 0; c < candidates.length; c++) {
    const count = allocations[c];
    if (count <= 0) continue;

    const { facet: f, idx: facetIdx, dotRN } = candidates[c];
    const effNormal: [number, number, number] =
      dotRN > 0
        ? f.normal
        : normalize3([
            f.normal[0] + radarDir[0] * 0.25,
            f.normal[1] + radarDir[1] * 0.25,
            f.normal[2] + radarDir[2] * 0.25,
          ]);
    const effDotIN = -(inc[0] * effNormal[0] + inc[1] * effNormal[1] + inc[2] * effNormal[2]);

    // Build orthonormal tangent plane for sub-beam phyllotaxis spread across the facet surface
    const upRef: [number, number, number] = Math.abs(f.normal[1]) < 0.88 ? [0, 1, 0] : [1, 0, 0];
    const tU = normalize3(cross3(upRef, f.normal));
    const tV = normalize3(cross3(f.normal, tU));
    const spreadRad = Math.min(2.35, Math.max(0.45, Math.sqrt(f.area) * 0.44));

    for (let s = 0; s < count; s++) {
      let samplePt: [number, number, number] = f.center;
      if (s > 0) {
        const theta = s * 2.39996323; // Golden angle distribution
        const frac = Math.sqrt(s / Math.max(1, count));
        const du = Math.cos(theta) * spreadRad * frac;
        const dv = Math.sin(theta) * spreadRad * frac;
        samplePt = [
          f.center[0] + tU[0] * du + tV[0] * dv,
          f.center[1] + tU[1] * du + tV[1] * dv,
          f.center[2] + tU[2] * du + tV[2] * dv,
        ];
      }

      const origin: [number, number, number] = [
        samplePt[0] + radarDir[0] * rayLen,
        samplePt[1] + radarDir[1] * rayLen,
        samplePt[2] + radarDir[2] * rayLen,
      ];
      const path: [number, number, number][] = [origin, samplePt];
      const hops: string[] = [f.label];

      let curDir: [number, number, number] = normalize3([
        inc[0] - 2 * effDotIN * effNormal[0],
        inc[1] - 2 * effDotIN * effNormal[1],
        inc[2] - 2 * effDotIN * effNormal[2],
      ]);
      let curPt: [number, number, number] = samplePt;
      let curIdx = facetIdx;
      let bounceCount = 1;
      let trapType: RadarRayHit['trapType'] = 'clean-deflect';

      // Real geometric multi-bounce ray cast across adjacent airframe surfaces
      for (let step = 0; step < 2; step++) {
        const next = findNextBounce(curPt, curDir, curIdx);
        if (!next) break;
        path.push(next.hitPos);
        hops.push(next.facet.label);
        bounceCount++;
        const d2 =
          curDir[0] * next.facet.normal[0] +
          curDir[1] * next.facet.normal[1] +
          curDir[2] * next.facet.normal[2];
        curDir = normalize3([
          curDir[0] - 2 * d2 * next.facet.normal[0],
          curDir[1] - 2 * d2 * next.facet.normal[1],
          curDir[2] - 2 * d2 * next.facet.normal[2],
        ]);
        curPt = next.hitPos;
        curIdx = next.idx;
        if (
          next.facet.component === 'carrier' ||
          next.facet.component === 'hooks' ||
          next.facet.component === 'bay' ||
          next.facet.component === 'gear'
        ) {
          trapType = 'dihedral-trap';
        }
      }

      // Physical sub-facet secondary micro-bounces for Sawtooth Flaps vs Conventional Hinge Gaps vs Belly Traps
      if (bounceCount === 1 && f.component === 'flaps') {
        const sideSign = f.center[0] >= 0 ? 1 : -1;
        if (cfg.flapDesign === 'compliant-sawtooth') {
          const toothMid: [number, number, number] = [
            curPt[0] + sideSign * 0.65,
            curPt[1] - 0.14,
            curPt[2] + 0.55,
          ];
          path.push(toothMid);
          hops.push('33° Sawtooth Chevron');
          bounceCount = 2;
          trapType = 'sawtooth-split';
          curPt = toothMid;
          curDir = normalize3([sideSign * 0.84, curDir[1] * 0.45 - 0.25, 0.42]);
        } else {
          const gapPocket: [number, number, number] = [curPt[0], curPt[1] - 0.18, curPt[2] - 0.32];
          const fairingWall: [number, number, number] = [
            curPt[0] + sideSign * 0.25,
            curPt[1] + 0.08,
            curPt[2] - 0.12,
          ];
          path.push(gapPocket, fairingWall);
          hops.push('Hinge Backing Plate', '90° Actuator Fairing');
          bounceCount = 3;
          trapType = 'cavity-trap';
          curPt = fairingWall;
          curDir = normalize3([
            radarDir[0] * 0.92 + sideSign * 0.1,
            radarDir[1] * 0.92,
            radarDir[2] * 0.92,
          ]);
        }
      } else if (bounceCount === 1 && f.component === 'belly') {
        if (cfg.carrierAttached || cfg.hooksDeployed || cfg.weaponsBayOpen) {
          const hardwarePt: [number, number, number] = [
            curPt[0] * 0.35,
            cfg.carrierAttached ? -1.32 : -0.88,
            Math.max(-2.0, Math.min(2.4, curPt[2])),
          ];
          path.push(hardwarePt);
          hops.push(
            cfg.carrierAttached
              ? 'Takeoff Carrier Dihedral'
              : cfg.hooksDeployed
              ? 'Capture Hook Corner'
              : 'Open Bay Edge',
          );
          bounceCount = 2;
          trapType = 'dihedral-trap';
          curPt = hardwarePt;
          curDir = normalize3([radarDir[0] * 0.88, -0.42 + radarDir[1] * 0.45, radarDir[2] * 0.88]);
        } else {
          const sideSign = f.center[0] >= 0 ? 1 : -1;
          const chineSkim: [number, number, number] = [
            curPt[0] + sideSign * 1.1,
            curPt[1] - 0.12,
            curPt[2] + (radarDir[2] > 0 ? -0.95 : 0.95),
          ];
          path.push(chineSkim);
          hops.push('Ventral Chine Deflect');
          bounceCount = 2;
          trapType = 'clean-deflect';
          curPt = chineSkim;
          curDir = normalize3([
            sideSign * 0.72 - radarDir[0] * 0.55,
            -0.28,
            -radarDir[2] * 0.72,
          ]);
        }
      } else if (
        f.component === 'carrier' ||
        f.component === 'hooks' ||
        f.component === 'bay' ||
        f.component === 'gear'
      ) {
        trapType = 'dihedral-trap';
      }

      // Propagate exiting radar ray across the 750m x 150m varied-height rebounce hitbox (up to 2 terrain/duct hops)
      for (let envStep = 0; envStep < 2; envStep++) {
        const envHit = traceEnvironmentRebounce(curPt, curDir);
        if (!envHit) break;
        path.push(envHit.hitPos);
        hops.push(envHit.label);
        bounceCount++;
        const dEnv =
          curDir[0] * envHit.normal[0] +
          curDir[1] * envHit.normal[1] +
          curDir[2] * envHit.normal[2];
        curDir = normalize3([
          curDir[0] - 2 * dEnv * envHit.normal[0],
          curDir[1] - 2 * dEnv * envHit.normal[1],
          curDir[2] - 2 * dEnv * envHit.normal[2],
        ]);
        curPt = [
          envHit.hitPos[0] + envHit.normal[0] * 0.6,
          envHit.hitPos[1] + envHit.normal[1] * 0.6,
          envHit.hitPos[2] + envHit.normal[2] * 0.6,
        ];
      }

      // Project exit leg clearly inside the 750m x 150m engagement volume
      const exitLen = 95;
      const exit: [number, number, number] = [
        Math.max(-REBOUNCE_HALF_SPAN_M, Math.min(REBOUNCE_HALF_SPAN_M, curPt[0] + curDir[0] * exitLen)),
        Math.max(REBOUNCE_MIN_Y, Math.min(110, curPt[1] + curDir[1] * exitLen)),
        Math.max(-REBOUNCE_HALF_SPAN_M, Math.min(REBOUNCE_HALF_SPAN_M, curPt[2] + curDir[2] * exitLen)),
      ];
      path.push(exit);

      const retDot = Math.max(-1, Math.min(1, curDir[0] * radarDir[0] + curDir[1] * radarDir[1] + curDir[2] * radarDir[2]));
      const deflectionDeg = Number(((Math.acos(retDot) * 180) / Math.PI).toFixed(0));

      let backscatter = Math.pow(
        Math.max(0, retDot),
        f.component === 'flaps' && cfg.flapDesign === 'conventional-gap' ? 1.4 : 3.2,
      );
      if (trapType === 'sawtooth-split' || (trapType === 'clean-deflect' && f.component === 'belly')) {
        backscatter = Math.min(0.05, Math.max(0.002, backscatter * 0.08));
      } else if (trapType === 'cavity-trap' || trapType === 'dihedral-trap') {
        backscatter = Math.max(backscatter, Math.max(0.55, Math.abs(dotRN) * 0.85));
      }
      backscatter = Number(Math.min(1, backscatter).toFixed(3));
      const attenuationDb = Number((-10 * Math.log10(Math.max(0.00012, backscatter * 0.45))).toFixed(1));

      hits.push({
        origin,
        hit: samplePt,
        reflected: exit,
        path,
        bounceCount,
        bounceSequence: `${hops.join(' → ')} → ${deflectionDeg}° Exit`,
        deflectionDeg,
        attenuationDb,
        trapType,
        normal: f.normal,
        backscatter,
        component: f.component,
      });
    }
  }
  return hits;
}

/**
 * Fast zero-GC typed-array beam kernel distributing ALL binary-sequence beams (up to 16,384)
 * equally across every active threat site, tracing real facet deflection + terrain rebounce
 * inside the 750m x 150m volume.
 */
function buildPackedBeamBuffers(
  facets: FacetTarget[],
  cfg: AircraftConfig,
  activeSites: ThreatStationDef[],
  siteBeamCounts: number[],
  totalBeams: number,
): PackedBeamBuffers {
  const inPos = new Float32Array(totalBeams * 6);
  const outLowPos = new Float32Array(totalBeams * 6);
  const outHighPos = new Float32Array(totalBeams * 6);
  // Up to ~16,384 terrain rebounce legs (only sampled/hit beams populate this)
  const envCap = Math.min(totalBeams, 8192);
  const envBouncePos = new Float32Array(envCap * 6);

  let inCount = 0;
  let outLowCount = 0;
  let outHighCount = 0;
  let envBounceCount = 0;

  const isCleanFlaps = cfg.flapDesign === 'compliant-sawtooth';
  const facetCount = facets.length;

  for (let s = 0; s < activeSites.length; s++) {
    const site = activeSites[s];
    const count = siteBeamCounts[s];
    if (count <= 0) continue;

    const az = (site.azimuthDeg * Math.PI) / 180;
    const el = (site.elevationDeg * Math.PI) / 180;
    const rx = Math.sin(az) * Math.cos(el);
    const ry = Math.sin(el);
    const rz = -Math.cos(az) * Math.cos(el);

    const incX = -rx;
    const incY = -ry;
    const incZ = -rz;
    const emitDist = 14.5;
    const emitX = rx * emitDist;
    const emitY = ry * emitDist;
    const emitZ = rz * emitDist;

    // Pre-build site-facing facet indices for fast equal-angle illumination
    const litIdx: number[] = [];
    for (let f = 0; f < facetCount; f++) {
      const ft = facets[f];
      const d = rx * ft.normal[0] + ry * ft.normal[1] + rz * ft.normal[2];
      if (d > (ft.component === 'belly' || ft.component === 'flaps' ? -0.18 : 0.02)) {
        litIdx.push(f);
      }
    }
    const useCount = litIdx.length > 0 ? litIdx.length : facetCount;

    // Only run full terrain raymarch on a bounded stride so 16,384 beams compute in < 4ms
    const envStride = Math.max(1, Math.floor(totalBeams / 640));

    for (let b = 0; b < count; b++) {
      const fIdx = litIdx.length > 0 ? litIdx[b % useCount] : b % facetCount;
      const ft = facets[fIdx];

      // Golden-angle phyllotaxis scatter over each facet surface
      const theta = (b * 2.39996323) + s * 0.71;
      const frac = Math.sqrt(((b / Math.max(1, count)) * 0.96) + 0.04);
      const spread = Math.min(2.6, Math.max(0.45, Math.sqrt(ft.area) * 0.52));

      const nx = ft.normal[0];
      const ny = ft.normal[1];
      const nz = ft.normal[2];

      // Orthonormal tangent basis
      const useUpY = Math.abs(ny) < 0.88;
      let tx = useUpY ? -nz : 0;
      let ty = useUpY ? 0 : nz;
      let tz = useUpY ? nx : -ny;
      const tLen = Math.hypot(tx, ty, tz) || 1;
      tx /= tLen;
      ty /= tLen;
      tz /= tLen;

      const bx = ny * tz - nz * ty;
      const by = nz * tx - nx * tz;
      const bz = nx * ty - ny * tx;

      const du = Math.cos(theta) * spread * frac;
      const dv = Math.sin(theta) * spread * frac;
      const hx = ft.center[0] + tx * du + bx * dv;
      const hy = ft.center[1] + ty * du + by * dv;
      const hz = ft.center[2] + tz * du + bz * dv;

      // Incident segment: site emitter -> exact facet sample point
      const io = inCount * 6;
      inPos[io] = emitX + (tx * du + bx * dv) * 0.12;
      inPos[io + 1] = emitY + (ty * du + by * dv) * 0.12;
      inPos[io + 2] = emitZ + (tz * du + bz * dv) * 0.12;
      inPos[io + 3] = hx;
      inPos[io + 4] = hy;
      inPos[io + 5] = hz;
      inCount++;

      // Specular reflection vector (with geometric sawtooth chevron side-deflect for zero-RF flaps)
      const dotIN = incX * nx + incY * ny + incZ * nz;
      let dx = incX - 2 * dotIN * nx;
      let dy = incY - 2 * dotIN * ny;
      let dz = incZ - 2 * dotIN * nz;

      let isHighReturn = false;
      if (ft.component === 'flaps') {
        if (isCleanFlaps) {
          const sSign = ft.center[0] >= 0 ? 1 : -1;
          dx = sSign * 0.84;
          dy = dy * 0.4 - 0.25;
          dz = 0.46;
        } else {
          dx = rx * 0.92;
          dy = ry * 0.92;
          dz = rz * 0.92;
          isHighReturn = true;
        }
      } else if (
        ft.component === 'carrier' ||
        ft.component === 'hooks' ||
        ft.component === 'bay' ||
        ft.component === 'gear'
      ) {
        dx = dx * 0.35 + rx * 0.65;
        dy = dy * 0.35 + ry * 0.65;
        dz = dz * 0.35 + rz * 0.65;
        isHighReturn = true;
      }

      const dLen = Math.hypot(dx, dy, dz) || 1;
      dx /= dLen;
      dy /= dLen;
      dz /= dLen;

      const retDot = dx * rx + dy * ry + dz * rz;
      if (!isHighReturn && retDot > 0.72) isHighReturn = true;

      let ex = hx + dx * 24;
      let ey = hy + dy * 24;
      let ez = hz + dz * 24;

      if (b % envStride === 0 && envBounceCount < envCap) {
        const hit = traceEnvironmentRebounce([hx, hy, hz], [dx, dy, dz]);
        if (hit) {
          ex = hit.hitPos[0];
          ey = hit.hitPos[1];
          ez = hit.hitPos[2];
          const dEnv = dx * hit.normal[0] + dy * hit.normal[1] + dz * hit.normal[2];
          const rdx = dx - 2 * dEnv * hit.normal[0];
          const rdy = dy - 2 * dEnv * hit.normal[1];
          const rdz = dz - 2 * dEnv * hit.normal[2];
          const eo = envBounceCount * 6;
          envBouncePos[eo] = ex;
          envBouncePos[eo + 1] = ey;
          envBouncePos[eo + 2] = ez;
          envBouncePos[eo + 3] = Math.max(-REBOUNCE_HALF_SPAN_M, Math.min(REBOUNCE_HALF_SPAN_M, ex + rdx * 85));
          envBouncePos[eo + 4] = Math.max(REBOUNCE_MIN_Y, Math.min(110, ey + rdy * 85));
          envBouncePos[eo + 5] = Math.max(-REBOUNCE_HALF_SPAN_M, Math.min(REBOUNCE_HALF_SPAN_M, ez + rdz * 85));
          envBounceCount++;
        }
      }

      if (isHighReturn) {
        const ho = outHighCount * 6;
        outHighPos[ho] = hx;
        outHighPos[ho + 1] = hy;
        outHighPos[ho + 2] = hz;
        outHighPos[ho + 3] = ex;
        outHighPos[ho + 4] = ey;
        outHighPos[ho + 5] = ez;
        outHighCount++;
      } else {
        const lo = outLowCount * 6;
        outLowPos[lo] = hx;
        outLowPos[lo + 1] = hy;
        outLowPos[lo + 2] = hz;
        outLowPos[lo + 3] = ex;
        outLowPos[lo + 4] = ey;
        outLowPos[lo + 5] = ez;
        outLowCount++;
      }
    }
  }

  return {
    inPos,
    inCount,
    outLowPos,
    outLowCount,
    outHighPos,
    outHighCount,
    envBouncePos,
    envBounceCount,
  };
}

function buildRayDiagnostics(
  rays: RadarRayHit[],
  cfg: AircraftConfig,
  totalBeamsDistributed: number,
  siteBeamCounts: number[],
): RadarSimResult['rayDiagnostics'] {
  const bellyRays = rays.filter(
    (r) =>
      r.component === 'belly' ||
      r.component === 'carrier' ||
      r.component === 'hooks' ||
      r.component === 'bay' ||
      r.component === 'gear',
  );
  const flapRays = rays.filter((r) => r.component === 'flaps');
  const multiBounceRays = rays.filter((r) => r.bounceCount >= 2).length;
  const maxBounces = rays.reduce((acc, r) => Math.max(acc, r.bounceCount), 1);
  const retroTrapCount = rays.filter(
    (r) => r.trapType === 'cavity-trap' || r.trapType === 'dihedral-trap' || r.backscatter > 0.35,
  ).length;
  const bellyCleanCount = bellyRays.filter((r) => r.backscatter <= 0.25).length;

  const avgFlapDeflect =
    flapRays.length > 0
      ? Math.round(flapRays.reduce((acc, r) => acc + r.deflectionDeg, 0) / flapRays.length)
      : cfg.flapDesign === 'compliant-sawtooth'
      ? 68
      : 14;

  // Showcase distinct lower stealth fuselage/hardware AND compliant/gapped flaps in diagnostic logs
  const dedupeUnique = (list: RadarRayHit[]) => {
    const seen = new Set<string>();
    const out: RadarRayHit[] = [];
    for (const item of list) {
      const key = `${item.component}|${item.bounceSequence}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    return out;
  };
  const prioritizedFlaps = dedupeUnique(
    flapRays.slice().sort((a, b) => b.bounceCount - a.bounceCount || b.backscatter - a.backscatter),
  ).slice(0, 2);
  const prioritizedBelly = dedupeUnique(
    bellyRays.slice().sort((a, b) => b.backscatter - a.backscatter || b.bounceCount - a.bounceCount),
  ).slice(0, 3);
  const selectedKeys = new Set<string>(
    [...prioritizedBelly, ...prioritizedFlaps].map((r) => `${r.component}|${r.bounceSequence}`),
  );
  const sortedExtras = dedupeUnique(
    rays
      .slice()
      .sort((a, b) => b.bounceCount * 5 + b.backscatter * 10 - (a.bounceCount * 5 + a.backscatter * 10)),
  ).filter((r) => !selectedKeys.has(`${r.component}|${r.bounceSequence}`));
  const featured = [...prioritizedBelly, ...prioritizedFlaps, ...sortedExtras].slice(0, 6);

  const dominantTrapLabel =
    retroTrapCount === 0
      ? 'Clean Oblique Multi-Bounce Scatter (Zero Traps)'
      : cfg.flapDesign === 'conventional-gap'
      ? '90° Flap Hinge Cavity + Belly Hardware Trap'
      : 'Ventral Carrier / Hook Dihedral Corner Trap';

  const envRebounceCount = rays.filter(
    (r) =>
      r.bounceSequence.includes('Ridge Crest') ||
      r.bounceSequence.includes('Canyon Shelf') ||
      r.bounceSequence.includes('Valley Floor') ||
      r.bounceSequence.includes('Inversion Duct'),
  ).length;

  let maxHopSpanM = 0;
  for (const r of rays) {
    let span = 0;
    for (let i = 1; i < r.path.length; i++) {
      const a = r.path[i - 1];
      const b = r.path[i];
      span += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    if (span > maxHopSpanM) maxHopSpanM = span;
  }

  const beamsPerSite = Math.floor(totalBeamsDistributed / Math.max(1, siteBeamCounts.length));
  const beamPowerOf2 = Math.round(Math.log2(Math.max(2, totalBeamsDistributed)));
  const minPerSite = Math.min(...siteBeamCounts);
  const maxPerSite = Math.max(...siteBeamCounts);
  const equalSplitLabel =
    minPerSite === maxPerSite
      ? `${minPerSite.toLocaleString()} / site × ${siteBeamCounts.length} sites`
      : `${minPerSite.toLocaleString()}–${maxPerSite.toLocaleString()} / site × ${siteBeamCounts.length} sites`;

  return {
    totalRays: rays.length,
    totalBeamsDistributed,
    beamPowerOf2,
    beamsPerSite,
    siteBeamCounts,
    equalSplitLabel,
    multiBounceRays,
    maxBounces,
    bellyRayCount: bellyRays.length,
    bellyCleanCount,
    flapRayCount: flapRays.length,
    flapSawtoothDeflectDeg: avgFlapDeflect,
    retroTrapCount,
    envRebounceCount,
    maxHopSpanM: Math.round(maxHopSpanM),
    hitboxWidthM: REBOUNCE_BOX_WIDTH_M,
    hitboxWidthFt: REBOUNCE_BOX_WIDTH_FT,
    hitboxHeightM: REBOUNCE_BOX_HEIGHT_M,
    hitboxHeightFt: REBOUNCE_BOX_HEIGHT_FT,
    dominantTrapLabel,
    topPaths: featured.map((r, idx) => ({
      id: `ray-${idx}-${r.component}`,
      region:
        r.component === 'flaps'
          ? cfg.flapDesign === 'compliant-sawtooth'
            ? 'Sawtooth Flaps'
            : 'Gapped Flaps'
          : r.component === 'belly'
          ? 'Lower Fuselage'
          : r.component === 'carrier'
          ? 'Carrier Dihedral'
          : r.component === 'hooks'
          ? 'Ventral Hooks'
          : r.component === 'bay'
          ? 'Open Bay'
          : r.component === 'gear'
          ? 'Landing Gear'
          : 'Upper Chine',
      bounceCount: r.bounceCount,
      sequence: r.bounceSequence,
      deflectionDeg: r.deflectionDeg,
      attenuationDb: r.attenuationDb,
      backscatter: r.backscatter,
      trapType: r.trapType,
    })),
  };
}

/**
 * Runs the Full-Sphere Multi-Frequency, Multi-Site Physical-Optics + GTD Radar Simulation.
 */
export function runRadarSimulation(cfg: AircraftConfig, params: RadarParams): RadarSimResult {
  const spec = RADAR_BAND_SPECS[params.band];
  const frequencyGhz = spec.freqGhz;
  const wavelengthM = SPEED_OF_LIGHT / (frequencyGhz * 1e9);
  const altM = Math.max(100, params.aircraftAltitudeM ?? 9500);
  const activeSiteCount = Math.max(
    1,
    Math.min(THREAT_NETWORK.length, Math.round(params.siteCount ?? 6)),
  );

  const facets = buildAirframeFacets(cfg);

  // 1. 360-degree polar sweep at current elevation (including negative belly look-up angles!)
  const polarDbsm: number[] = new Array(180);
  for (let i = 0; i < 180; i++) {
    const res = evaluateMonostaticAngle(facets, cfg, i * 2, params.elevationDeg, wavelengthM);
    polarDbsm[i] = Number((10 * Math.log10(res.totalM2)).toFixed(2));
  }

  // 2. Interactive Probe Emitter Evaluation
  const cur = evaluateMonostaticAngle(facets, cfg, params.azimuthDeg, params.elevationDeg, wavelengthM);
  const currentRcsDbsm = Number((10 * Math.log10(cur.totalM2)).toFixed(1));
  const probeDet = computeSiteDetection(params.band, cur.totalM2, params.txPowerKw, 120, altM);

  const testEngageKm = 55;
  const snrRatio = Math.pow(probeDet.effectiveRangeKm / testEngageKm, 4);
  const detectionProb = Number(
    (Math.min(0.99, Math.max(0.01, snrRatio / (1 + snrRatio))) * 100).toFixed(0),
  );
  const probeStatus: RadarSimResult['probeStatus'] =
    probeDet.effectiveRangeKm >= testEngageKm * 1.05
      ? 'SPOTTED'
      : probeDet.effectiveRangeKm >= testEngageKm * 0.72
      ? 'TRACKING'
      : 'UNDETECTED';

  // 3. Evaluate Simultaneous Multi-Frequency, Multi-Location Threat Network (user-selected count!)
  const activeNetwork = THREAT_NETWORK.slice(0, activeSiteCount);
  const totalBinaryBeams = snapToBinaryBeamCount(params.beamCount ?? 1024);
  const siteBeamCounts = allocateEqualBeams(totalBinaryBeams, activeNetwork.length);

  const threatSites: ThreatSiteReport[] = activeNetwork.map((site, siteIdx) => {
    const sSpec = RADAR_BAND_SPECS[site.band];
    const sWl = SPEED_OF_LIGHT / (sSpec.freqGhz * 1e9);
    const sEval = evaluateMonostaticAngle(facets, cfg, site.azimuthDeg, site.elevationDeg, sWl);
    const sDet = computeSiteDetection(
      site.band,
      sEval.totalM2,
      site.txPowerKw,
      site.siteAltitudeM,
      altM,
    );

    const status: ThreatSiteReport['status'] =
      sDet.effectiveRangeKm >= site.siteRangeKm * 1.05
        ? 'SPOTTED'
        : sDet.effectiveRangeKm >= site.siteRangeKm * 0.75
        ? 'TRACKING'
        : 'UNDETECTED';

    const az = (site.azimuthDeg * Math.PI) / 180;
    const el = (site.elevationDeg * Math.PI) / 180;
    return {
      id: site.id,
      name: site.name,
      band: site.band,
      frequencyGhz: sSpec.freqGhz,
      azimuthDeg: site.azimuthDeg,
      elevationDeg: site.elevationDeg,
      siteRangeKm: site.siteRangeKm,
      txPowerKw: site.txPowerKw,
      beamsAllocated: siteBeamCounts[siteIdx],
      hemisphere: classifyHemisphere(site.elevationDeg),
      rcsDbsm: Number((10 * Math.log10(sEval.totalM2)).toFixed(1)),
      detectRangeKm: sDet.detectRangeKm,
      horizonMaxKm: sDet.horizonMaxKm,
      effectiveRangeKm: sDet.effectiveRangeKm,
      status,
      primaryLeak: sEval.dominantComponent,
      emitterPos3D: [
        Math.sin(az) * Math.cos(el) * 16.5,
        Math.sin(el) * 16.5,
        -Math.cos(az) * Math.cos(el) * 16.5,
      ],
    };
  });

  // 4. Explicit "WHERE IT IS SPOTTED FROM" report
  const exposedSites = threatSites.filter((s) => s.status !== 'UNDETECTED');
  const spottedSummary =
    exposedSites.length > 0
      ? exposedSites.map(
          (s) =>
            `${s.name} [${s.hemisphere}, ${s.azimuthDeg}° Az / ${s.elevationDeg}° El, ${s.siteRangeKm} km]: ${s.status} (${s.rcsDbsm.toFixed(1)} dBsm, det ${s.effectiveRangeKm.toFixed(0)} km) via ${s.primaryLeak}`,
        )
      : [
          `CLEAR ACROSS ALL ${threatSites.length} SITES & BOTTOM SENSORS — Zero radar locks within engagement envelope.`,
        ];

  // 5. Actionable "HOW TO NOT LET IT BE SPOTTED" engineering + flight countermeasures
  const evasionGuide: EvasionAction[] = [];

  if (cfg.carrierAttached) {
    evasionGuide.push({
      id: 'fix-carrier',
      title: 'Jettison Takeoff Carrier Pod Immediately',
      impactDb: '-22 to -31 dB belly & beam',
      detail:
        'The pure-fuel single-engine carrier is strictly for takeoff acceleration. Leaving it under the belly exposes a massive cylindrical corner reflector to upward X-Band SAMs and horizon search radars.',
      fixType: 'jettison-carrier',
    });
  }

  if (cfg.hooksDeployed) {
    evasionGuide.push({
      id: 'fix-hooks',
      title: 'Retract Ventral Capture Hooks Flush',
      impactDb: '-10 to -16 dB bottom belly',
      detail:
        'Open ventral capture jaws create perpendicular scattering edges straight down into ground X-Band nadir and belly fire-control radars.',
      fixType: 'retract-hooks',
    });
  }

  if (cfg.landingGearDown) {
    evasionGuide.push({
      id: 'fix-gear',
      title: 'Retract Landing Gear for Mid-Air Flight',
      impactDb: '-14 to -20 dB lower hemisphere',
      detail:
        'Extended struts and dual rubber/hub wheels shatter stealth integrity from below; gear doors must remain sealed mid-air.',
      fixType: 'retract-gear',
    });
  }

  if (cfg.weaponsBayOpen) {
    evasionGuide.push({
      id: 'fix-bay',
      title: 'Close Sawtooth Weapons Bay Doors',
      impactDb: '-18 to -24 dB belly cavity',
      detail:
        'An open bay traps X/Ka waves inside internal racks and missile bodies, beaming returns downward.',
      fixType: 'close-bay',
    });
  }

  if (cfg.flapDesign === 'conventional-gap') {
    evasionGuide.push({
      id: 'fix-flaps',
      title: 'Use Continuous 33° Sawtooth Zero-RF Flaps',
      impactDb: '-16 to -21 dB aft/belly slots',
      detail:
        'Conventional 90° vertical hinge gaps and underwing actuator fairings act as resonant cavities without adding coating. Continuous sawtooth geometry deflects energy away from emitters.',
      fixType: 'zero-rf-flaps',
    });
  }

  if (cfg.gliderMorph < 0.85) {
    evasionGuide.push({
      id: 'fix-morph',
      title: 'Morph B-2 Wing >= 85% (Fold Vertical Tails)',
      impactDb: '-8 to -13 dB VHF/L/S beam',
      detail:
        'Canted KAAN vertical fins act as huge side-aspect reflectors in L/S-band and trigger VHF chord resonance. Expand the B-2 wing to fold tails flush.',
      fixType: 'morph-wing',
    });
  }

  // Always include tactical flight aspect & terrain masking doctrine
  evasionGuide.push({
    id: 'tactical-flight',
    title: 'Mask 33° Edge Spikes & Nadir Belly Plate',
    impactDb: 'Tactical Aspect Avoidance',
    detail:
      'Keep threat azimuths out of 57°/123°/237°/303° (±6° 33° leading-edge specular flashes), avoid flying directly overhead a radar (-75° to -90° nadir belly flash), and drop altitude to hide behind Earth radar horizon.',
    fixType: 'tactical-aspect',
  });

  // Component breakdowns
  const baselineAir = Math.max(1e-5, cur.airframeM2 + cur.bellyM2);
  const airframeDbsm = Number((10 * Math.log10(Math.max(1e-5, cur.airframeM2))).toFixed(1));
  const bellyDbsm = Number((10 * Math.log10(Math.max(1e-5, cur.bellyM2))).toFixed(1));
  const flapReturnDbsm = Number((10 * Math.log10(Math.max(1e-6, cur.flapsM2))).toFixed(1));
  const hooksPenaltyDb = Number((10 * Math.log10((baselineAir + cur.hooksM2) / baselineAir)).toFixed(1));
  const carrierPenaltyDb = Number((10 * Math.log10((baselineAir + cur.carrierM2) / baselineAir)).toFixed(1));
  const bayPenaltyDb = Number((10 * Math.log10((baselineAir + cur.bayM2) / baselineAir)).toFixed(1));
  const gearPenaltyDb = Number((10 * Math.log10((baselineAir + cur.gearM2) / baselineAir)).toFixed(1));

  const rays = traceRadarRays(
    facets,
    cfg,
    params.azimuthDeg,
    params.elevationDeg,
    Math.min(120, Math.max(12, totalBinaryBeams)),
  );
  const packedBeamBuffers = buildPackedBeamBuffers(
    facets,
    cfg,
    activeNetwork,
    siteBeamCounts,
    totalBinaryBeams,
  );
  const rayDiagnostics = buildRayDiagnostics(rays, cfg, totalBinaryBeams, siteBeamCounts);

  return {
    band: params.band,
    frequencyGhz,
    wavelengthM: Number(wavelengthM.toFixed(4)),
    azimuthDeg: params.azimuthDeg,
    elevationDeg: params.elevationDeg,
    currentRcsDbsm,
    currentRcsM2: Number(cur.totalM2.toFixed(5)),
    detectionRangeKm: probeDet.detectRangeKm,
    horizonLimitKm: probeDet.horizonMaxKm,
    detectionProb,
    lookHemisphere: classifyHemisphere(params.elevationDeg),
    probeStatus,
    airframeDbsm,
    bellyDbsm,
    flapReturnDbsm,
    hooksPenaltyDb,
    carrierPenaltyDb,
    bayPenaltyDb,
    gearPenaltyDb,
    polarDbsm,
    rays,
    packedBeamBuffers,
    rayDiagnostics,
    threatSites,
    maxAvailableSites: THREAT_NETWORK.length,
    maxAvailableBeams: MAX_RADAR_BEAMS,
    binaryBeamSequence: BINARY_BEAM_SEQUENCE,
    spottedSummary,
    evasionGuide,
  };
}

function cross3(a: [number, number, number], b: [number, number, number]): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize3(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function angleDiffDeg(a: number, b: number): number {
  return Math.abs((((a - b + 180) % 360) + 360) % 360 - 180);
}
