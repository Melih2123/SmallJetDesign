export type AppScreenState = 'title' | 'hangar' | 'playing' | 'paused' | 'gameover';

export type LiveryId = 'obsidian-ram' | 'kaan-slate' | 'arctic-ghost';

export type HangarCameraPreset =
  | 'three-quarter'
  | 'top-planform'
  | 'belly-inspect'
  | 'nose-intake'
  | 'rear-exhaust'
  | 'rebounce-750m';

export type FlightCameraMode = 'chase' | 'wingtip' | 'nose';

export type RadarBand = 'VHF' | 'L' | 'S' | 'X' | 'Ka';

export type FlapDesignMode = 'compliant-sawtooth' | 'conventional-gap';

export type AirframeProfile = 'phantom-vlo' | 'kaan-b2-hybrid';

export type AircraftPartGroupId =
  | 'fuselage'
  | 'wings'
  | 'leading-edges'
  | 'winglets'
  | 'control-surfaces'
  | 'tails'
  | 'intakes'
  | 'engines'
  | 'cockpit'
  | 'weapons-bay'
  | 'landing-gear'
  | 'capture-hooks'
  | 'takeoff-carrier';

export type SimLabTab = 'radar' | 'fluid' | 'thermal' | 'model-maker';

export interface AircraftConfig {
  /** Ultra-stealth tailless cranked-kite Phantom VLO vs KAAN-B2 Hybrid */
  airframeProfile: AirframeProfile;
  /** 0 = Pure KAAN Fighter Delta, 0.5 = Balanced Hybrid, 1 = B-2 Flying-Wing Glider */
  gliderMorph: number;
  weaponsBayOpen: boolean;
  landingGearDown: boolean;
  showAirflow: boolean;
  showRcsEnvelope: boolean;
  turntableSpin: boolean;
  livery: LiveryId;
  testSplitRudder: number;
  testElevon: number;
  afterburnerGlow: number;
  /** Zero-RF geometric flap design vs conventional gapped flap for comparison */
  flapDesign: FlapDesignMode;
  /** Ventral capture hooks deployed on HAN fighter */
  hooksDeployed: boolean;
  /** Secondary miniature pure-fuel + 1-engine takeoff carrier capsule attached to hooks */
  carrierAttached: boolean;
  /** Carrier single booster engine throttle (0..1) */
  carrierEnginePower: number;
  /** Exploded assembly separation (0..1) in model maker */
  explodedView: number;
  /** Toggle 3D FLIR thermal heatmap shading */
  thermalView: boolean;
  /** Toggle 3D radar bounce rays */
  radarRaysVisible: boolean;
  /** Elevate HAN mid-air with floor removed so bottom belly can be inspected & scanned */
  midAirRig: boolean;
}

export interface RadarParams {
  band: RadarBand;
  azimuthDeg: number;
  elevationDeg: number;
  txPowerKw: number;
  aircraftAltitudeM: number;
  sweepEnabled: boolean;
  /** Number of active radar threat sites (1..12) */
  siteCount: number;
  /** Number of simultaneous beams in binary power-of-2 sequence (2..16384, divided equally across sites) */
  beamCount: number;
}

export interface PackedBeamBuffers {
  /** Incident segments from active threat sites -> hit point on airframe (6 floats/seg) */
  inPos: Float32Array;
  inCount: number;
  /** Low-backscatter clean/sawtooth deflected exit segments (6 floats/seg) */
  outLowPos: Float32Array;
  outLowCount: number;
  /** High-backscatter cavity/dihedral/retro trap exit segments (6 floats/seg) */
  outHighPos: Float32Array;
  outHighCount: number;
  /** Multi-hop environment/terrain rebounce legs inside the 750m x 150m volume (6 floats/seg) */
  envBouncePos: Float32Array;
  envBounceCount: number;
}

export interface RadarRayHit {
  origin: [number, number, number];
  hit: [number, number, number];
  reflected: [number, number, number];
  /** Full multi-bounce polyline vertices: [origin, hit1, hit2?, hit3?, exit] */
  path: [number, number, number][];
  bounceCount: number;
  bounceSequence: string;
  deflectionDeg: number;
  attenuationDb: number;
  trapType: 'clean-deflect' | 'sawtooth-split' | 'dihedral-trap' | 'cavity-trap';
  normal: [number, number, number];
  backscatter: number; // 0..1 strength returned toward emitter
  component: 'airframe' | 'wing' | 'belly' | 'flaps' | 'hooks' | 'carrier' | 'bay' | 'gear' | 'terrain';
}

export interface RayTraceDiagnostics {
  totalRays: number;
  /** Total beams fired across ALL active threat sites in binary power-of-2 mode (up to 16,384) */
  totalBeamsDistributed: number;
  /** Exponent k where totalBeamsDistributed = 2^k */
  beamPowerOf2: number;
  /** Equal base beams assigned to each threat site */
  beamsPerSite: number;
  /** Exact per-site beam counts (sum === totalBeamsDistributed) */
  siteBeamCounts: number[];
  /** Human-readable equal division summary, e.g. "2,048 / site × 8 sites" */
  equalSplitLabel: string;
  multiBounceRays: number;
  maxBounces: number;
  bellyRayCount: number;
  bellyCleanCount: number;
  flapRayCount: number;
  flapSawtoothDeflectDeg: number;
  retroTrapCount: number;
  envRebounceCount: number;
  maxHopSpanM: number;
  hitboxWidthM: number;
  hitboxWidthFt: number;
  hitboxHeightM: number;
  hitboxHeightFt: number;
  dominantTrapLabel: string;
  topPaths: Array<{
    id: string;
    region: string;
    bounceCount: number;
    sequence: string;
    deflectionDeg: number;
    attenuationDb: number;
    backscatter: number;
    trapType: RadarRayHit['trapType'];
  }>;
}

export interface ThreatSiteReport {
  id: string;
  name: string;
  band: RadarBand;
  frequencyGhz: number;
  azimuthDeg: number;
  elevationDeg: number;
  siteRangeKm: number;
  txPowerKw: number;
  beamsAllocated: number;
  hemisphere: 'Bottom / Belly' | 'Horizon / Beam' | 'Top / Dorsal';
  rcsDbsm: number;
  detectRangeKm: number;
  horizonMaxKm: number;
  effectiveRangeKm: number;
  status: 'SPOTTED' | 'TRACKING' | 'UNDETECTED';
  primaryLeak: string;
  emitterPos3D: [number, number, number];
}

export interface EvasionAction {
  id: string;
  title: string;
  impactDb: string;
  detail: string;
  fixType:
    | 'jettison-carrier'
    | 'retract-hooks'
    | 'retract-gear'
    | 'close-bay'
    | 'zero-rf-flaps'
    | 'morph-wing'
    | 'tactical-aspect';
}

export type DetectionModalityId =
  | 'monostatic-radar'
  | 'bistatic-radar'
  | 'ir-irst'
  | 'acoustic-infrasound'
  | 'esm-rf-leakage'
  | 'electro-optical-contrail'
  | 'lidar-ladar'
  | 'magnetic-mad'
  | 'wake-vortex'
  | 'space-sbirs-sar';

export type DetectionFixType =
  | 'jettison-carrier'
  | 'retract-hooks'
  | 'retract-gear'
  | 'close-bay'
  | 'zero-rf-flaps'
  | 'morph-wing'
  | 'cut-throttle'
  | 'drop-subsonic'
  | 'descend-contrail'
  | 'full-stealth';

export interface DetectionSensorReport {
  id: DetectionModalityId;
  name: string;
  spectrum: string;
  hemisphere: string;
  status: 'DETECTED' | 'TRACKING' | 'UNDETECTED';
  probabilityPct: number;
  detectRangeKm: number;
  engagementRangeKm: number;
  physicsMetric: string;
  dominantLeak: string;
  mitigation: string;
  fixType?: DetectionFixType;
}

export interface DetectionSuiteResult {
  compositePdPct: number;
  survivabilityPct: number;
  detectedCount: number;
  trackingCount: number;
  undetectedCount: number;
  highestThreatName: string;
  sensors: DetectionSensorReport[];
}

export interface RadarSimResult {
  band: RadarBand;
  frequencyGhz: number;
  wavelengthM: number;
  azimuthDeg: number;
  elevationDeg: number;
  currentRcsDbsm: number;
  currentRcsM2: number;
  detectionRangeKm: number;
  horizonLimitKm: number;
  detectionProb: number;
  lookHemisphere: 'Bottom / Belly' | 'Horizon / Beam' | 'Top / Dorsal';
  probeStatus: 'SPOTTED' | 'TRACKING' | 'UNDETECTED';
  /** Breakdown contributions in dBsm / delta dB */
  airframeDbsm: number;
  bellyDbsm: number;
  flapReturnDbsm: number;
  hooksPenaltyDb: number;
  carrierPenaltyDb: number;
  bayPenaltyDb: number;
  gearPenaltyDb: number;
  /** 180 bins (every 2 degrees from 0 to 358) */
  polarDbsm: number[];
  /** Representative sampled multi-bounce rays (<= 120) for diagnostic path cards */
  rays: RadarRayHit[];
  /** Full binary-sequence packed line buffers (up to 16,384 beams) for zero-GC WebGL rendering */
  packedBeamBuffers: PackedBeamBuffers;
  rayDiagnostics: RayTraceDiagnostics;
  /** Multi-frequency, multi-location threat emitters including below-belly sites */
  threatSites: ThreatSiteReport[];
  maxAvailableSites: number;
  maxAvailableBeams: number;
  binaryBeamSequence: number[];
  /** Exact summary lines telling where HAN is spotted from */
  spottedSummary: string[];
  /** Actionable engineering & flight evasion steps to eliminate detection */
  evasionGuide: EvasionAction[];
}

export interface FluidSimParams {
  mach: number;
  aoaDeg: number;
  flapDeg: number;
  carrierAttached: boolean;
}

export interface FluidSimMetrics {
  cl: number;
  cd: number;
  liftToDrag: number;
  stagnationCp: number;
  maxVelocityRatio: number;
  wakeTurbulence: number;
  reynoldsMillions: number;
}

export interface ThermalSimParams {
  mach: number;
  altitudeM: number;
  throttle: number;
  carrierAttached: boolean;
  carrierEnginePower: number;
}

export interface ThermalNodeState {
  ambientTempC: number;
  stagnationTempC: number;
  noseRadomeC: number;
  leadingEdgeC: number;
  canopyC: number;
  flapHingesC: number;
  exhaustDeckC: number;
  fuelCapsuleC: number;
  carrierEngineC: number;
  maxSkinTempC: number;
  irSignatureWsr: number;
}

export interface ControlSurfacesState {
  leftElevonOut: number;
  leftElevonIn: number;
  rightElevonOut: number;
  rightElevonIn: number;
  centerBeavertail: number;
  leftSplitRudder: number;
  rightSplitRudder: number;
  bayDoorAngle: number;
  gearExtension: number;
  hookDeployment: number;
}

export interface FlightInput {
  pitchUp: boolean;
  pitchDown: boolean;
  rollLeft: boolean;
  rollRight: boolean;
  yawLeft: boolean;
  yawRight: boolean;
  throttleUp: boolean;
  throttleDown: boolean;
  airbrake: boolean;
}

export interface WaypointRing {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  yaw: number;
  cleared: boolean;
}

export interface FlightState {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  speed: number;
  verticalSpeed: number;
  throttle: number;
  silentGlide: boolean;
  glideRatio: number;
  aoaDeg: number;
  rcsDbsm: number;
  mach: number;
  gLoad: number;
  elapsedTime: number;
  maxMach: number;
  bestGlideRatio: number;
  ringsCleared: number;
  totalRings: number;
  outcome: 'none' | 'mission-complete' | 'terrain-impact';
  pitchInput: number;
  rollInput: number;
  yawInput: number;
  airbrakeAmount: number;
  carrierFuelPct: number;
  carrierBoosterActive: boolean;
  carrierJettisoned: boolean;
}
