import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { FlightHud } from './components/FlightHud';
import { HangarDock } from './components/HangarDock';
import { SimLabPanel } from './components/SimLabPanel';
import { StatusModal } from './components/StatusModal';
import { TitleOverlay } from './components/TitleOverlay';
import { Viewport3D } from './scene/Viewport3D';
import { createInitialFlightState } from './sim/flightPhysics';
import { FluidSolver2D } from './sim/fluidSim';
import { runDetectionSuite } from './sim/detectionSim';
import { runRadarSimulation } from './sim/radarSim';
import { createInitialThermalState, stepThermalSimulation } from './sim/thermalSim';
import {
  AircraftConfig,
  AppScreenState,
  FlightCameraMode,
  FlightState,
  FluidSimMetrics,
  FluidSimParams,
  HangarCameraPreset,
  RadarParams,
  SimLabTab,
  ThermalNodeState,
  ThermalSimParams,
} from './sim/types';

const INITIAL_CONFIG: AircraftConfig = {
  airframeProfile: 'phantom-vlo',
  gliderMorph: 0.96,
  weaponsBayOpen: false,
  landingGearDown: false,
  showAirflow: false,
  showRcsEnvelope: false,
  turntableSpin: false,
  livery: 'obsidian-ram',
  testSplitRudder: 0,
  testElevon: 0,
  afterburnerGlow: 0,
  flapDesign: 'compliant-sawtooth',
  hooksDeployed: false,
  carrierAttached: false,
  carrierEnginePower: 0,
  explodedView: 0,
  thermalView: false,
  radarRaysVisible: true,
  midAirRig: true,
};

const INITIAL_RADAR: RadarParams = {
  band: 'X',
  azimuthDeg: 135,
  elevationDeg: -52,
  txPowerKw: 320,
  aircraftAltitudeM: 5800,
  sweepEnabled: false,
  siteCount: 8,
  beamCount: 1024,
};

const INITIAL_FLUID: FluidSimParams = {
  mach: 0.8,
  aoaDeg: 3.5,
  flapDeg: 0,
  carrierAttached: false,
};

const INITIAL_THERMAL: ThermalSimParams = {
  mach: 0.8,
  altitudeM: 5800,
  throttle: 0.12,
  carrierAttached: false,
  carrierEnginePower: 0,
};

function getInitialScreen(): AppScreenState {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      return 'playing';
    }
  }
  return 'title';
}

export default function App() {
  const [screenState, setScreenState] = useState<AppScreenState>(getInitialScreen);
  const [config, setConfig] = useState<AircraftConfig>(INITIAL_CONFIG);
  const [cameraPreset, setCameraPreset] = useState<HangarCameraPreset>('three-quarter');
  const [flightCameraMode, setFlightCameraMode] = useState<FlightCameraMode>('chase');
  const [flightTelemetry, setFlightTelemetry] = useState<FlightState>(createInitialFlightState);
  const [outcomeSnapshot, setOutcomeSnapshot] = useState<FlightState>(createInitialFlightState);
  const [silentGlideSignal, setSilentGlideSignal] = useState(0);
  const [resetFlightSignal, setResetFlightSignal] = useState(0);
  const [muted, setMuted] = useState(false);

  const [activeLab, setActiveLab] = useState<SimLabTab | null>(null);
  const [radarParams, setRadarParams] = useState<RadarParams>(INITIAL_RADAR);
  const [fluidParams, setFluidParams] = useState<FluidSimParams>(INITIAL_FLUID);
  const [thermalParams, setThermalParams] = useState<ThermalSimParams>(INITIAL_THERMAL);
  const [thermalState, setThermalState] = useState<ThermalNodeState>(() =>
    createInitialThermalState(INITIAL_THERMAL),
  );
  const [fluidMetrics, setFluidMetrics] = useState<FluidSimMetrics>({
    cl: 0.38,
    cd: 0.024,
    liftToDrag: 15.8,
    stagnationCp: 1.18,
    maxVelocityRatio: 1.42,
    wakeTurbulence: 0.14,
    reynoldsMillions: 18.5,
  });
  const [fluidTick, setFluidTick] = useState(0);

  const fluidSolverRef = useRef<FluidSolver2D | null>(null);
  if (!fluidSolverRef.current) {
    fluidSolverRef.current = new FluidSolver2D();
    for (let i = 0; i < 24; i++) {
      fluidSolverRef.current.step(INITIAL_FLUID, 0.02);
    }
  }

  const [modelRoot, setModelRoot] = useState<THREE.Group | null>(null);

  useEffect(() => {
    document.body.dataset.state = screenState;
  }, [screenState]);

  const radarResult = useMemo(
    () => runRadarSimulation(config, radarParams),
    [config, radarParams],
  );

  const detectionSuite = useMemo(
    () =>
      runDetectionSuite(
        config,
        radarResult,
        thermalState,
        thermalParams.mach,
        radarParams.aircraftAltitudeM,
        thermalParams.throttle,
      ),
    [config, radarResult, thermalState, thermalParams.mach, radarParams.aircraftAltitudeM, thermalParams.throttle],
  );

  useEffect(() => {
    if (screenState !== 'hangar' || activeLab !== 'radar' || !radarParams.sweepEnabled) return;
    const id = window.setInterval(() => {
      setRadarParams((prev) => ({
        ...prev,
        azimuthDeg: (prev.azimuthDeg + 4) % 360,
      }));
    }, 90);
    return () => window.clearInterval(id);
  }, [screenState, activeLab, radarParams.sweepEnabled]);

  useEffect(() => {
    if (screenState !== 'hangar' || activeLab !== 'fluid') return;
    const solver = fluidSolverRef.current!;
    const id = window.setInterval(() => {
      const m = solver.step(fluidParams, 0.025);
      setFluidMetrics(m);
      setFluidTick((t) => (t + 1) % 10000);
    }, 65);
    return () => window.clearInterval(id);
  }, [screenState, activeLab, fluidParams]);

  useEffect(() => {
    if (screenState !== 'hangar') return;
    const effParams: ThermalSimParams = {
      ...thermalParams,
      carrierAttached: config.carrierAttached,
      carrierEnginePower: config.carrierEnginePower,
    };
    const id = window.setInterval(() => {
      setThermalState((prev) => stepThermalSimulation(prev, effParams, 0.1));
    }, 100);
    return () => window.clearInterval(id);
  }, [screenState, thermalParams, config.carrierAttached, config.carrierEnginePower]);

  const handleStartFlight = useCallback(() => {
    setResetFlightSignal((s) => s + 1);
    setConfig((prev) => ({
      ...prev,
      carrierAttached: true,
      hooksDeployed: true,
      carrierEnginePower: 0,
    }));
    setFlightTelemetry(createInitialFlightState());
    setScreenState('playing');
  }, []);

  useEffect(() => {
    if (screenState !== 'title') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        handleStartFlight();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screenState, handleStartFlight]);

  const handleChangeConfig = useCallback((patch: Partial<AircraftConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
    if (patch.carrierAttached !== undefined) {
      setFluidParams((fp) => ({ ...fp, carrierAttached: patch.carrierAttached! }));
      setThermalParams((tp) => ({ ...tp, carrierAttached: patch.carrierAttached! }));
    }
  }, []);

  const handleSelectLab = useCallback((lab: SimLabTab | null) => {
    setActiveLab(lab);
    if (lab === 'radar') {
      // Mid-air full-sphere inspection so bottom belly is completely exposed
      setConfig((prev) => ({ ...prev, midAirRig: true }));
    } else {
      setCameraPreset((prev) => (prev === 'rebounce-750m' ? 'three-quarter' : prev));
    }
  }, []);

  const handleChangeRadar = useCallback((patch: Partial<RadarParams>) => {
    setRadarParams((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleChangeFluid = useCallback((patch: Partial<FluidSimParams>) => {
    setFluidParams((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleChangeThermal = useCallback((patch: Partial<ThermalSimParams>) => {
    setThermalParams((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleTogglePause = useCallback(() => {
    setScreenState((prev) => {
      if (prev === 'playing') {
        setOutcomeSnapshot(flightTelemetry);
        return 'paused';
      }
      if (prev === 'paused') return 'playing';
      return prev;
    });
  }, [flightTelemetry]);

  const handleFlightOutcome = useCallback((finalState: FlightState) => {
    setOutcomeSnapshot(finalState);
    setFlightTelemetry(finalState);
    setScreenState('gameover');
  }, []);

  const handleToggleBay = useCallback(() => {
    setConfig((prev) => ({ ...prev, weaponsBayOpen: !prev.weaponsBayOpen }));
  }, []);

  const handleToggleSilentGlide = useCallback(() => {
    setSilentGlideSignal((s) => s + 1);
  }, []);

  const handleToggleCarrierBooster = useCallback(() => {
    setConfig((prev) => {
      if (!prev.carrierAttached) return prev;
      return {
        ...prev,
        carrierEnginePower: prev.carrierEnginePower > 0.1 ? 0 : 1.0,
      };
    });
  }, []);

  const handleJettisonCarrier = useCallback(() => {
    setConfig((prev) => ({
      ...prev,
      carrierAttached: false,
      hooksDeployed: false,
      carrierEnginePower: 0,
    }));
  }, []);

  const handleCycleCamera = useCallback(() => {
    setFlightCameraMode((prev) =>
      prev === 'chase' ? 'wingtip' : prev === 'wingtip' ? 'nose' : 'chase',
    );
  }, []);

  const handleReturnHangar = useCallback(() => {
    setScreenState('hangar');
  }, []);

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#090d14]">
      <Viewport3D
        screenState={screenState}
        config={config}
        cameraPreset={cameraPreset}
        flightCameraMode={flightCameraMode}
        activeLab={activeLab}
        radarRays={radarResult.rays}
        packedBeamBuffers={radarResult.packedBeamBuffers}
        threatSites={radarResult.threatSites}
        radarAzimuthDeg={radarParams.azimuthDeg}
        radarElevationDeg={radarParams.elevationDeg}
        thermalState={thermalState}
        fluidMach={fluidParams.mach}
        silentGlideToggleSignal={silentGlideSignal}
        resetFlightSignal={resetFlightSignal}
        muted={muted}
        onModelReady={setModelRoot}
        onTelemetryUpdate={setFlightTelemetry}
        onFlightOutcome={handleFlightOutcome}
        onTogglePause={handleTogglePause}
        onToggleBay={handleToggleBay}
        onToggleSilentGlide={handleToggleSilentGlide}
        onCycleCamera={handleCycleCamera}
        onToggleCarrierBooster={handleToggleCarrierBooster}
        onJettisonCarrier={handleJettisonCarrier}
      />

      {screenState === 'title' && (
        <TitleOverlay
          onStartFlight={handleStartFlight}
          onEnterHangar={() => setScreenState('hangar')}
        />
      )}

      {screenState === 'hangar' && (
        <>
          <HangarDock
            config={config}
            cameraPreset={cameraPreset}
            activeLab={activeLab}
            radarDbsm={radarResult.currentRcsDbsm}
            onChangeConfig={handleChangeConfig}
            onChangePreset={setCameraPreset}
            onSelectLab={handleSelectLab}
            onStartFlight={handleStartFlight}
            onBackToTitle={() => setScreenState('title')}
          />

          {activeLab && (
            <SimLabPanel
              activeLab={activeLab}
              config={config}
              radarParams={radarParams}
              radarResult={radarResult}
              detectionSuite={detectionSuite}
              fluidSolver={fluidSolverRef.current}
              fluidParams={fluidParams}
              fluidMetrics={fluidMetrics}
              fluidTick={fluidTick}
              thermalParams={thermalParams}
              thermalState={thermalState}
              modelRoot={modelRoot}
              onSelectLab={handleSelectLab}
              onChangeConfig={handleChangeConfig}
              onChangePreset={setCameraPreset}
              onChangeRadar={handleChangeRadar}
              onChangeFluid={handleChangeFluid}
              onChangeThermal={handleChangeThermal}
            />
          )}
        </>
      )}

      {(screenState === 'playing' || screenState === 'paused') && (
        <FlightHud
          flight={flightTelemetry}
          config={config}
          flightCameraMode={flightCameraMode}
          muted={muted}
          onToggleSilentGlide={handleToggleSilentGlide}
          onToggleBay={handleToggleBay}
          onToggleCarrierBooster={handleToggleCarrierBooster}
          onJettisonCarrier={handleJettisonCarrier}
          onCycleCamera={handleCycleCamera}
          onToggleMute={() => setMuted((m) => !m)}
          onPause={handleTogglePause}
          onRestart={handleStartFlight}
          onReturnHangar={handleReturnHangar}
        />
      )}

      <StatusModal
        screenState={screenState}
        flightSnapshot={outcomeSnapshot}
        onResume={() => setScreenState('playing')}
        onRestart={handleStartFlight}
        onReturnHangar={handleReturnHangar}
      />
    </main>
  );
}
