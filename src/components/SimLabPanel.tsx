import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Box,
  CheckCircle2,
  Download,
  Eye,
  Flame,
  Layers,
  Maximize2,
  Radar,
  ShieldCheck,
  Wind,
  X,
} from 'lucide-react';
import * as THREE from 'three';
import {
  exportKaanB2Glb,
  exportSinglePartGroupGlb,
  inspectExportSelection,
  inspectPartGroups,
  PART_GROUP_META,
} from '../scene/modelExporter';
import { FluidSolver2D } from '../sim/fluidSim';
import { RADAR_BAND_SPECS } from '../sim/radarSim';
import {
  AircraftConfig,
  AircraftPartGroupId,
  DetectionFixType,
  DetectionSuiteResult,
  EvasionAction,
  FluidSimMetrics,
  FluidSimParams,
  HangarCameraPreset,
  RadarBand,
  RadarParams,
  RadarSimResult,
  SimLabTab,
  ThermalNodeState,
  ThermalSimParams,
} from '../sim/types';

interface SimLabPanelProps {
  activeLab: SimLabTab;
  config: AircraftConfig;
  radarParams: RadarParams;
  radarResult: RadarSimResult;
  detectionSuite: DetectionSuiteResult;
  fluidSolver: FluidSolver2D;
  fluidParams: FluidSimParams;
  fluidMetrics: FluidSimMetrics;
  fluidTick: number;
  thermalParams: ThermalSimParams;
  thermalState: ThermalNodeState;
  modelRoot: THREE.Group | null;
  onSelectLab: (lab: SimLabTab | null) => void;
  onChangeConfig: (patch: Partial<AircraftConfig>) => void;
  onChangePreset: (preset: HangarCameraPreset) => void;
  onChangeRadar: (patch: Partial<RadarParams>) => void;
  onChangeFluid: (patch: Partial<FluidSimParams>) => void;
  onChangeThermal: (patch: Partial<ThermalSimParams>) => void;
}

const BANDS: RadarBand[] = ['VHF', 'L', 'S', 'X', 'Ka'];

export function SimLabPanel({
  activeLab,
  config,
  radarParams,
  radarResult,
  detectionSuite,
  fluidSolver,
  fluidParams,
  fluidMetrics,
  fluidTick,
  thermalParams,
  thermalState,
  modelRoot,
  onSelectLab,
  onChangeConfig,
  onChangePreset,
  onChangeRadar,
  onChangeFluid,
  onChangeThermal,
}: SimLabPanelProps) {
  const polarCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cfdCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cfdModalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cfdOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  const cfdImageDataRef = useRef<ImageData | null>(null);

  const [cfdExpanded, setCfdExpanded] = useState(false);
  const [selectedGroups, setSelectedGroups] = useState<Record<AircraftPartGroupId, boolean>>(() => {
    const init = {} as Record<AircraftPartGroupId, boolean>;
    for (const meta of PART_GROUP_META) init[meta.id] = meta.defaultIncluded;
    return init;
  });
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const activeGroupIds = useMemo(
    () => PART_GROUP_META.filter((m) => selectedGroups[m.id]).map((m) => m.id),
    [selectedGroups],
  );

  const partGroups = useMemo(() => {
    if (!modelRoot) return [];
    return inspectPartGroups(modelRoot, config.airframeProfile);
  }, [
    modelRoot,
    config.airframeProfile,
    config.gliderMorph,
    config.carrierAttached,
    config.hooksDeployed,
    config.landingGearDown,
    config.weaponsBayOpen,
    config.flapDesign,
  ]);

  const exportStats = useMemo(() => {
    if (!modelRoot) return { meshCount: 0, triangleCount: 0, groupCount: 0 };
    return inspectExportSelection(modelRoot, {
      includeGroups: activeGroupIds,
      airframeProfile: config.airframeProfile,
    });
  }, [
    modelRoot,
    activeGroupIds,
    config.airframeProfile,
    config.gliderMorph,
    config.carrierAttached,
    config.hooksDeployed,
    config.flapDesign,
  ]);

  // Draw 360-degree Polar Azimuth RCS Plot
  useEffect(() => {
    if (activeLab !== 'radar') return;
    const canvas = polarCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = Math.min(cx, cy) - 22;

    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#070b12';
    ctx.beginPath();
    ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
    ctx.fill();

    const minDb = -55;
    const maxDb = 15;
    const dbToR = (db: number) => {
      const t = Math.min(1, Math.max(0.05, (db - minDb) / (maxDb - minDb)));
      return t * maxR;
    };

    const ringLevels = [-40, -30, -20, -10, 0, 10];
    ctx.lineWidth = 1;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';

    for (const lvl of ringLevels) {
      const r = dbToR(lvl);
      ctx.strokeStyle = lvl === -30 ? 'rgba(16, 185, 129, 0.4)' : 'rgba(100, 116, 139, 0.25)';
      ctx.setLineDash(lvl === -30 ? [4, 4] : []);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = lvl === -30 ? '#34d399' : '#64748b';
      ctx.fillText(`${lvl}`, cx + 3, cy - r + 10);
    }
    ctx.setLineDash([]);

    ctx.strokeStyle = 'rgba(100, 116, 139, 0.22)';
    for (let deg = 0; deg < 360; deg += 45) {
      const rad = ((deg - 90) * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(rad) * maxR, cy + Math.sin(rad) * maxR);
      ctx.stroke();
    }

    // Threat emitter bearings plotted onto polar diagram
    for (const site of radarResult.threatSites) {
      const sRad = ((site.azimuthDeg - 90) * Math.PI) / 180;
      const sr = dbToR(site.rcsDbsm);
      ctx.fillStyle =
        site.status === 'SPOTTED'
          ? '#ef4444'
          : site.status === 'TRACKING'
          ? '#f59e0b'
          : '#10b981';
      ctx.beginPath();
      ctx.arc(cx + Math.cos(sRad) * sr, cy + Math.sin(sRad) * sr, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    const bins = radarResult.polarDbsm;
    if (bins.length > 0) {
      ctx.beginPath();
      for (let i = 0; i < bins.length; i++) {
        const azRad = ((i * 2 - 90) * Math.PI) / 180;
        const r = dbToR(bins[i]);
        const px = cx + Math.cos(azRad) * r;
        const py = cy + Math.sin(azRad) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle =
        radarResult.threatSites.some((s) => s.status === 'SPOTTED')
          ? 'rgba(239, 68, 68, 0.16)'
          : 'rgba(16, 185, 129, 0.16)';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle =
        radarResult.threatSites.some((s) => s.status === 'SPOTTED') ? '#f87171' : '#34d399';
      ctx.stroke();
    }

    // Probe look angle
    const lookRad = ((radarParams.azimuthDeg - 90) * Math.PI) / 180;
    const lookR = dbToR(radarResult.currentRcsDbsm);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(lookRad) * maxR, cy + Math.sin(lookRad) * maxR);
    ctx.stroke();

    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(lookRad) * lookR, cy + Math.sin(lookRad) * lookR, 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.fillText('0° NOSE', cx, 13);
    ctx.fillText('180° TAIL', cx, h - 6);
    ctx.textAlign = 'right';
    ctx.fillText('90°', w - 4, cy + 3);
    ctx.textAlign = 'left';
    ctx.fillText('270°', 3, cy + 3);
  }, [activeLab, radarResult, radarParams.azimuthDeg]);

  // Draw Detailed 720p (1280x720) 2D Navier-Stokes CFD Field + Vector Streamlines + Shocks
  useEffect(() => {
    if (activeLab !== 'fluid') return;
    const targets: HTMLCanvasElement[] = [];
    if (cfdCanvasRef.current) targets.push(cfdCanvasRef.current);
    if (cfdExpanded && cfdModalCanvasRef.current) targets.push(cfdModalCanvasRef.current);
    if (targets.length === 0) return;

    const { nx, ny, u, v, p, curl, shock, dye, solid } = fluidSolver;
    if (!cfdOffscreenRef.current) {
      cfdOffscreenRef.current = document.createElement('canvas');
    }
    const off = cfdOffscreenRef.current;
    if (off.width !== nx || off.height !== ny) {
      off.width = nx;
      off.height = ny;
      cfdImageDataRef.current = null;
    }
    const offCtx = off.getContext('2d');
    if (!offCtx) return;

    if (!cfdImageDataRef.current) {
      cfdImageDataRef.current = offCtx.createImageData(nx, ny);
    }
    const imgData = cfdImageDataRef.current;
    const data = imgData.data;

    for (let j = 0; j < ny; j++) {
      const srcY = ny - 1 - j;
      for (let i = 0; i < nx; i++) {
        const k = srcY * nx + i;
        const outIdx = (j * nx + i) * 4;

        if (solid[k]) {
          // Crisp brushed amber/titanium airfoil & carrier cross-section shading
          const edge =
            i > 0 && i < nx - 1 && srcY > 0 && srcY < ny - 1 &&
            (!solid[k - 1] || !solid[k + 1] || !solid[k - nx] || !solid[k + nx]);
          data[outIdx] = edge ? 252 : 217;
          data[outIdx + 1] = edge ? 211 : 138;
          data[outIdx + 2] = edge ? 77 : 26;
          data[outIdx + 3] = 255;
        } else {
          const spd = Math.hypot(u[k], v[k]);
          const normSpd = Math.min(1, spd / 135);
          const d = Math.min(1, dye[k]);
          const press = Math.max(-1, Math.min(1, p[k] * 0.0085));
          const shk = Math.min(1, shock[k]);
          const vort = Math.min(1, Math.abs(curl[k]) * 0.045);

          const r = 10 + normSpd * 32 + Math.max(0, press) * 195 + d * 28 + shk * 170 + vort * 115;
          const g = 18 + normSpd * 135 + d * 128 + shk * 145 + vort * 52;
          const b = 36 + normSpd * 185 + Math.max(0, -press) * 105 + d * 155 + shk * 90 + vort * 45;

          data[outIdx] = Math.min(255, Math.max(6, Math.round(r)));
          data[outIdx + 1] = Math.min(255, Math.max(12, Math.round(g)));
          data[outIdx + 2] = Math.min(255, Math.max(24, Math.round(b)));
          data[outIdx + 3] = 255;
        }
      }
    }
    offCtx.putImageData(imgData, 0, 0);

    const sampleU = (gx: number, gy: number) => {
      const ix = Math.max(0, Math.min(nx - 2, Math.floor(gx)));
      const iy = Math.max(0, Math.min(ny - 2, Math.floor(gy)));
      const k = iy * nx + ix;
      return { ux: u[k], vy: v[k] };
    };

    for (const canvas of targets) {
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      const W = canvas.width;
      const H = canvas.height;
      const sx = W / nx;
      const sy = H / ny;

      ctx.clearRect(0, 0, W, H);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(off, 0, 0, W, H);

      // High-definition 720p vector streamlines integrated via RK2 through (u, v)
      ctx.lineWidth = 1.65;
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.42)';
      for (let seed = 6; seed <= ny - 6; seed += 5) {
        ctx.beginPath();
        let gx = 2.0;
        let gy = seed;
        ctx.moveTo(gx * sx, (ny - 1 - gy) * sy);
        for (let step = 0; step < 120; step++) {
          const { ux, vy } = sampleU(gx, gy);
          const mag = Math.hypot(ux, vy) || 1;
          const stepLen = 2.0;
          const dx = (ux / mag) * stepLen;
          const dy = (vy / mag) * stepLen;
          gx += dx;
          gy += dy;
          if (gx >= nx - 1 || gy <= 1 || gy >= ny - 1) break;
          const k = Math.round(gy) * nx + Math.round(gx);
          if (solid[k]) break;
          ctx.lineTo(gx * sx, (ny - 1 - gy) * sy);
        }
        ctx.stroke();
      }

      // Crisp 720p velocity vector needles on aerodynamic lattice
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.52)';
      ctx.beginPath();
      for (let j = 8; j < ny - 6; j += 10) {
        for (let i = 10; i < nx - 6; i += 14) {
          const k = j * nx + i;
          if (solid[k]) continue;
          const mag = Math.hypot(u[k], v[k]);
          if (mag < 1) continue;
          const px = i * sx;
          const py = (ny - 1 - j) * sy;
          const len = Math.min(22, Math.max(8, mag * 0.2));
          const nxVec = (u[k] / mag) * len;
          const nyVec = -(v[k] / mag) * len;
          ctx.moveTo(px, py);
          ctx.lineTo(px + nxVec, py + nyVec);
        }
      }
      ctx.stroke();

      // Subtle 720p CFD calibration HUD overlay
      ctx.fillStyle = 'rgba(7, 11, 18, 0.68)';
      ctx.fillRect(14, H - 40, 620, 26);
      ctx.font = '600 13px "JetBrains Mono", monospace';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(
        `720p CFD (${W}×${H} · ${nx}×${ny}) | M ${fluidParams.mach.toFixed(2)} | AoA ${fluidParams.aoaDeg.toFixed(1)}° | Flap ${fluidParams.flapDeg.toFixed(0)}°`,
        22,
        H - 22,
      );
    }
  }, [activeLab, fluidSolver, fluidTick, cfdExpanded, fluidParams]);

  const handleDownloadFluid720p = () => {
    const src = cfdCanvasRef.current;
    if (!src) return;
    const url = src.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `han-navier-stokes-720p-M${fluidParams.mach.toFixed(2)}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const applyEvasionFix = (fixType: EvasionAction['fixType']) => {
    if (fixType === 'jettison-carrier') {
      onChangeConfig({ carrierAttached: false, carrierEnginePower: 0 });
    } else if (fixType === 'retract-hooks') {
      onChangeConfig({ hooksDeployed: false });
    } else if (fixType === 'retract-gear') {
      onChangeConfig({ landingGearDown: false });
    } else if (fixType === 'close-bay') {
      onChangeConfig({ weaponsBayOpen: false });
    } else if (fixType === 'zero-rf-flaps') {
      onChangeConfig({ flapDesign: 'compliant-sawtooth' });
    } else if (fixType === 'morph-wing') {
      onChangeConfig({ gliderMorph: 0.92 });
    } else if (fixType === 'tactical-aspect') {
      onChangeRadar({ azimuthDeg: 18, elevationDeg: -22 });
    }
  };

  const applyDetectionFix = (fixType: DetectionFixType) => {
    if (fixType === 'jettison-carrier') {
      onChangeConfig({ carrierAttached: false, carrierEnginePower: 0 });
    } else if (fixType === 'retract-hooks') {
      onChangeConfig({ hooksDeployed: false });
    } else if (fixType === 'retract-gear') {
      onChangeConfig({ landingGearDown: false });
    } else if (fixType === 'close-bay') {
      onChangeConfig({ weaponsBayOpen: false });
    } else if (fixType === 'zero-rf-flaps') {
      onChangeConfig({ flapDesign: 'compliant-sawtooth' });
    } else if (fixType === 'morph-wing') {
      onChangeConfig({ gliderMorph: 0.92 });
    } else if (fixType === 'cut-throttle') {
      onChangeThermal({ throttle: 0.1 });
    } else if (fixType === 'drop-subsonic') {
      onChangeThermal({ mach: 0.82 });
      onChangeFluid({ mach: 0.82 });
    } else if (fixType === 'descend-contrail') {
      onChangeRadar({ aircraftAltitudeM: 5800 });
      onChangeThermal({ altitudeM: 5800 });
    } else if (fixType === 'full-stealth') {
      applyFullMidAirStealth();
    }
  };

  const applyFullMidAirStealth = () => {
    onChangeConfig({
      airframeProfile: 'phantom-vlo',
      carrierAttached: false,
      carrierEnginePower: 0,
      hooksDeployed: false,
      landingGearDown: false,
      weaponsBayOpen: false,
      flapDesign: 'compliant-sawtooth',
      gliderMorph: 0.96,
      midAirRig: true,
    });
    onChangeThermal({ mach: 0.8, throttle: 0.1, altitudeM: 5800, carrierAttached: false, carrierEnginePower: 0 });
    onChangeRadar({ aircraftAltitudeM: 5800 });
    onChangeFluid({ mach: 0.8, carrierAttached: false });
  };

  const handleExportGlb = async () => {
    if (!modelRoot || exporting) return;
    setExporting(true);
    setExportStatus(null);
    try {
      const summary = await exportKaanB2Glb(modelRoot, {
        includeGroups: activeGroupIds,
        airframeProfile: config.airframeProfile,
        filename:
          config.airframeProfile === 'phantom-vlo'
            ? 'phantom-vlo-split-editable.glb'
            : 'han-kaan-b2-split-editable.glb',
      });
      const kb = (summary.byteSize / 1024).toFixed(1);
      setExportStatus(
        `Exported ${summary.groupCount} groups / ${summary.meshCount} meshes (${summary.triangleCount.toLocaleString()} tris, ${kb} KB)`,
      );
    } catch (err) {
      setExportStatus(err instanceof Error ? err.message : 'GLB export failed');
    } finally {
      setExporting(false);
    }
  };

  const handleExportSingleGroup = async (groupId: AircraftPartGroupId) => {
    if (!modelRoot || exporting) return;
    setExporting(true);
    setExportStatus(null);
    try {
      const summary = await exportSinglePartGroupGlb(modelRoot, groupId, config.airframeProfile);
      const kb = (summary.byteSize / 1024).toFixed(1);
      setExportStatus(
        `Exported ${groupId} (${summary.meshCount} meshes, ${summary.triangleCount.toLocaleString()} tris, ${kb} KB)`,
      );
    } catch (err) {
      setExportStatus(err instanceof Error ? err.message : 'Part export failed');
    } finally {
      setExporting(false);
    }
  };

  const spottedCount = radarResult.threatSites.filter((s) => s.status !== 'UNDETECTED').length;

  return (
    <aside
      data-testid="sim-lab-panel"
      className="fixed right-3 top-16 bottom-20 sm:right-5 sm:top-20 sm:bottom-[230px] w-[calc(100vw-24px)] sm:w-[432px] z-30 pointer-events-auto flex flex-col rounded-xl bg-[#0c121d]/95 border border-slate-700/70 shadow-2xl overflow-hidden"
    >
      {/* Header & Lab Switcher */}
      <div className="flex items-center justify-between gap-1.5 px-2.5 py-2 bg-[#090d15] border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'radar', label: 'Radar', Icon: Radar },
              { id: 'fluid', label: 'Fluid CFD', Icon: Wind },
              { id: 'thermal', label: 'Thermal', Icon: Flame },
              { id: 'model-maker', label: 'GLB', Icon: Box },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              data-lab-tab={id}
              onClick={() => onSelectLab(id)}
              className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeLab === id
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => onSelectLab(null)}
          aria-label="Close Engineering Lab"
          className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
        {activeLab === 'radar' && (
          <>
            {/* Status Banner + One-Click Mid-Air Belly & Stealth Prep */}
            <div
              data-testid="radar-threat-banner"
              className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                spottedCount > 0
                  ? 'bg-rose-950/50 border-rose-500/50'
                  : 'bg-emerald-950/50 border-emerald-500/50'
              }`}
            >
              <div className="flex items-center gap-2">
                {spottedCount > 0 ? (
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                <div>
                  <div className={`font-semibold text-xs ${spottedCount > 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
                    {spottedCount > 0
                      ? `SPOTTED BY ${spottedCount} OF ${radarResult.threatSites.length} RADAR SITES`
                      : `UNDETECTED ACROSS ALL ${radarResult.threatSites.length} SITES`}
                  </div>
                  <div className="text-[10px] text-slate-300">
                    Mid-Air Full-Sphere Scan (Top + Horizon + Bottom Belly)
                  </div>
                </div>
              </div>

              {spottedCount > 0 && (
                <button
                  type="button"
                  data-apply-stealth="true"
                  onClick={applyFullMidAirStealth}
                  className="px-2 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-[11px] whitespace-nowrap cursor-pointer shrink-0"
                >
                  Fix All Leaks
                </button>
              )}
            </div>

            {/* Probe Metrics */}
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2 rounded-lg bg-[#090d15] border border-slate-800">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Probe RCS</div>
                <div
                  data-testid="radar-rcs-value"
                  className={`font-mono-tabular text-base font-bold ${
                    radarResult.currentRcsDbsm <= -25 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {radarResult.currentRcsDbsm.toFixed(1)} dBsm
                </div>
                <div className="font-mono-tabular text-[10px] text-slate-500">
                  {radarResult.lookHemisphere}
                </div>
              </div>

              <div className="p-2 rounded-lg bg-[#090d15] border border-slate-800">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Detect / Hor</div>
                <div className="font-mono-tabular text-sm font-bold text-amber-400">
                  {radarResult.detectionRangeKm.toFixed(0)} / {radarResult.horizonLimitKm.toFixed(0)} km
                </div>
                <div className="font-mono-tabular text-[10px] text-slate-500 whitespace-nowrap">
                  {radarResult.frequencyGhz} GHz · {(radarResult.wavelengthM * 100).toFixed(1)}cm
                </div>
              </div>

              <div className="p-2 rounded-lg bg-[#090d15] border border-slate-800">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Belly Baseline</div>
                <div className="font-mono-tabular text-sm font-bold text-sky-400">
                  {radarResult.bellyDbsm.toFixed(1)} dBsm
                </div>
                <div className="font-mono-tabular text-[10px] text-slate-500">
                  Gear +{radarResult.gearPenaltyDb} · Bay +{radarResult.bayPenaltyDb}
                </div>
              </div>
            </div>

            {/* 1. CONFIGURABLE SITE COUNT + WHERE YOU ARE SPOTTED FROM */}
            <div className="p-2.5 rounded-lg bg-[#090d15] border border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-200 text-[11px] uppercase tracking-wider">
                  Radar Threat Sites ({radarResult.threatSites.length} of {radarResult.maxAvailableSites})
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-view-750m="true"
                    onClick={() => {
                      onChangeConfig({ midAirRig: true });
                      onChangePreset('rebounce-750m');
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-violet-500/20 border border-violet-500/50 text-[10px] font-medium text-violet-200 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    750m Box
                  </button>
                  <button
                    type="button"
                    data-check-belly="true"
                    onClick={() => {
                      onChangeConfig({ midAirRig: true });
                      onChangePreset('belly-inspect');
                      onChangeRadar({ band: 'X', azimuthDeg: 135, elevationDeg: -52 });
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-500/20 border border-sky-500/50 text-[10px] font-medium text-sky-300 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Eye className="w-3 h-3 shrink-0" />
                    Check Bottom
                  </button>
                </div>
              </div>

              {/* Selectable Site Count: binary-friendly presets + 1..12 fine slider */}
              <div className="p-2 rounded bg-slate-900/75 border border-slate-800 space-y-1.5" data-testid="site-count-controls">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-slate-300 font-medium">Active Radar Stations</span>
                  <div className="flex items-center gap-1">
                    {[1, 2, 4, 8, 12].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        data-site-preset={cnt}
                        onClick={() => onChangeRadar({ siteCount: cnt })}
                        className={`px-1.5 py-0.5 rounded font-mono-tabular text-[10px] font-semibold border cursor-pointer transition-colors ${
                          radarParams.siteCount === cnt
                            ? 'bg-amber-500/25 border-amber-400 text-amber-300'
                            : 'bg-[#090d15] border-slate-700 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {cnt}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="range"
                  aria-label="Number of radar threat sites"
                  data-site-count-slider="true"
                  min={1}
                  max={radarResult.maxAvailableSites}
                  step={1}
                  value={radarParams.siteCount}
                  onChange={(e) => onChangeRadar({ siteCount: parseInt(e.target.value, 10) })}
                  className="studio-slider w-full"
                />
              </div>

              <div className="space-y-1.5" data-testid="radar-sites-list">
                {radarResult.threatSites.map((site) => (
                  <div
                    key={site.id}
                    onClick={() =>
                      onChangeRadar({
                        band: site.band,
                        azimuthDeg: site.azimuthDeg,
                        elevationDeg: site.elevationDeg,
                        txPowerKw: site.txPowerKw,
                      })
                    }
                    className={`p-2 rounded border text-[11px] cursor-pointer transition-colors ${
                      site.status === 'SPOTTED'
                        ? 'bg-rose-950/35 border-rose-500/45 hover:border-rose-400'
                        : site.status === 'TRACKING'
                        ? 'bg-amber-950/30 border-amber-500/45 hover:border-amber-400'
                        : 'bg-slate-900/70 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-100">{site.name}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono-tabular font-bold ${
                          site.status === 'SPOTTED'
                            ? 'bg-rose-500/25 text-rose-300'
                            : site.status === 'TRACKING'
                            ? 'bg-amber-500/25 text-amber-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        {site.status} · {site.rcsDbsm.toFixed(1)} dBsm
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400 mt-0.5 font-mono-tabular">
                      <span className="min-w-0 truncate">
                        {site.hemisphere} ({site.azimuthDeg}°/{site.elevationDeg}° · {site.siteRangeKm}km)
                      </span>
                      <span className="text-sky-300 whitespace-nowrap shrink-0">
                        {site.beamsAllocated.toLocaleString()} b · {site.effectiveRangeKm}km
                      </span>
                    </div>
                    {site.status !== 'UNDETECTED' && (
                      <div className="text-[10px] text-rose-300 mt-0.5">
                        Leak Source: <span className="font-semibold">{site.primaryLeak}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* 2. LIVE MULTI-BOUNCE RAY-TRACING DIAGNOSTICS (Lower Fuselage & Sawtooth Flaps) */}
            <div className="p-2.5 rounded-lg bg-[#090d15] border border-slate-800 space-y-2" data-testid="ray-diagnostics">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-violet-300 text-[11px] uppercase tracking-wider">
                  <Radar className="w-3.5 h-3.5" />
                  Live Ray-Trace Bounce Diagnostics
                </div>
                <span className="font-mono-tabular text-[10px] text-slate-400">
                  {radarResult.rayDiagnostics.multiBounceRays}/{radarResult.rayDiagnostics.totalRays} multi-hop
                </span>
              </div>

              <div className="p-2 rounded bg-slate-900/75 border border-slate-800 space-y-1.5" data-testid="beam-count-controls">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-slate-200 font-semibold font-mono-tabular">
                    {radarResult.rayDiagnostics.totalBeamsDistributed.toLocaleString()} Beams (2^{radarResult.rayDiagnostics.beamPowerOf2})
                  </span>
                  <span
                    data-testid="beam-split-label"
                    className="text-[10px] font-mono-tabular text-sky-300 whitespace-nowrap"
                  >
                    {radarResult.rayDiagnostics.equalSplitLabel}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {[2, 4, 8, 64, 512, 2048, 8192, 16384].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      data-beam-preset={cnt}
                      onClick={() => onChangeRadar({ beamCount: cnt })}
                      className={`px-1.5 py-0.5 rounded font-mono-tabular text-[10px] font-semibold border cursor-pointer transition-colors ${
                        radarResult.rayDiagnostics.totalBeamsDistributed === cnt
                          ? 'bg-violet-500/30 border-violet-400 text-violet-100'
                          : 'bg-[#090d15] border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {cnt === 16384 ? '16K MAX' : cnt >= 1024 ? `${cnt / 1024}K` : cnt}
                    </button>
                  ))}
                </div>
                <input
                  type="range"
                  aria-label="Binary power-of-2 radar beam count"
                  data-beam-count-slider="true"
                  min={1}
                  max={14}
                  step={1}
                  value={Math.max(1, Math.min(14, radarResult.rayDiagnostics.beamPowerOf2))}
                  onChange={(e) => {
                    const exp = parseInt(e.target.value, 10);
                    onChangeRadar({ beamCount: Math.pow(2, exp) });
                  }}
                  className="studio-slider w-full"
                />
                <div className="flex justify-between text-[9px] font-mono-tabular text-slate-500">
                  <span>2¹ = 2</span>
                  <span>2⁷ = 128</span>
                  <span>2¹⁰ = 1,024</span>
                  <span>2¹⁴ = 16,384</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                <div className="p-1.5 rounded bg-slate-900/80 border border-slate-800">
                  <div className="text-slate-400">Lower Belly</div>
                  <div className="font-mono-tabular font-semibold text-sky-300">
                    {radarResult.rayDiagnostics.bellyCleanCount}/{radarResult.rayDiagnostics.bellyRayCount} clean
                  </div>
                </div>
                <div className="p-1.5 rounded bg-slate-900/80 border border-slate-800">
                  <div className="text-slate-400">Flap Deflect</div>
                  <div
                    className={`font-mono-tabular font-semibold ${
                      config.flapDesign === 'compliant-sawtooth' ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {radarResult.rayDiagnostics.flapSawtoothDeflectDeg}° avg
                  </div>
                </div>
                <div className="p-1.5 rounded bg-slate-900/80 border border-slate-800">
                  <div className="text-slate-400">Retro Traps</div>
                  <div
                    className={`font-mono-tabular font-semibold ${
                      radarResult.rayDiagnostics.retroTrapCount === 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {radarResult.rayDiagnostics.retroTrapCount} locked
                  </div>
                </div>
              </div>

              <div
                className="p-1.5 rounded bg-slate-900/75 border border-sky-500/30 flex items-center justify-between gap-2 text-[10px]"
                data-testid="hitbox-stats"
              >
                <span className="text-sky-300 font-medium">
                  Rebounce Hitbox: {radarResult.rayDiagnostics.hitboxWidthM}m ({radarResult.rayDiagnostics.hitboxWidthFt.toLocaleString()}ft) × {radarResult.rayDiagnostics.hitboxHeightM}m ({radarResult.rayDiagnostics.hitboxHeightFt}ft)
                </span>
                <span className="font-mono-tabular text-violet-300 shrink-0">
                  {radarResult.rayDiagnostics.envRebounceCount} ridge hops · {radarResult.rayDiagnostics.maxHopSpanM}m span
                </span>
              </div>

              <div className="text-[10px] text-slate-300 font-medium">
                {radarResult.rayDiagnostics.dominantTrapLabel}
              </div>

              <div className="space-y-1">
                {radarResult.rayDiagnostics.topPaths.map((p) => {
                  const isTrap = p.trapType === 'cavity-trap' || p.trapType === 'dihedral-trap';
                  return (
                    <div
                      key={p.id}
                      className={`p-1.5 rounded border text-[10px] ${
                        isTrap
                          ? 'bg-rose-950/30 border-rose-500/40'
                          : 'bg-slate-900/75 border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-100">{p.region}</span>
                        <span className="flex items-center gap-1 font-mono-tabular">
                          <span className="px-1 rounded bg-violet-500/20 text-violet-300">
                            {p.bounceCount}-HOP
                          </span>
                          <span className={isTrap ? 'text-rose-300' : 'text-emerald-300'}>
                            -{p.attenuationDb} dB
                          </span>
                        </span>
                      </div>
                      <div className="text-slate-400 font-mono-tabular truncate mt-0.5" title={p.sequence}>
                        {p.sequence}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 2B. FULL-SPECTRUM MULTI-PHENOMENOLOGY DETECTION SIMULATOR (All 10 Modalities) */}
            <div className="p-2.5 rounded-lg bg-[#090d15] border border-slate-800 space-y-2" data-testid="full-detection-matrix">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-amber-300 text-[11px] uppercase tracking-wider whitespace-nowrap">
                  <Activity className="w-3.5 h-3.5 shrink-0" />
                  10-Modality Detection Sim
                </div>
                <span
                  data-testid="composite-pd"
                  className={`font-mono-tabular text-[10px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap shrink-0 ${
                    detectionSuite.compositePdPct >= 60
                      ? 'bg-rose-500/25 text-rose-300'
                      : detectionSuite.compositePdPct >= 30
                      ? 'bg-amber-500/25 text-amber-300'
                      : 'bg-emerald-500/25 text-emerald-300'
                  }`}
                >
                  Pd {detectionSuite.compositePdPct}% · Surv {detectionSuite.survivabilityPct}%
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono-tabular">
                <div className="p-1.5 rounded bg-rose-950/35 border border-rose-500/30 text-center text-rose-300">
                  {detectionSuite.detectedCount} Detected
                </div>
                <div className="p-1.5 rounded bg-amber-950/35 border border-amber-500/30 text-center text-amber-300">
                  {detectionSuite.trackingCount} Tracking
                </div>
                <div className="p-1.5 rounded bg-emerald-950/35 border border-emerald-500/30 text-center text-emerald-300">
                  {detectionSuite.undetectedCount} Clear
                </div>
              </div>

              <div className="space-y-1.5">
                {detectionSuite.sensors.map((sensor) => {
                  const isDet = sensor.status === 'DETECTED';
                  const isTrk = sensor.status === 'TRACKING';
                  return (
                    <div
                      key={sensor.id}
                      data-sensor-id={sensor.id}
                      className={`p-2 rounded border text-[10px] ${
                        isDet
                          ? 'bg-rose-950/30 border-rose-500/40'
                          : isTrk
                          ? 'bg-amber-950/25 border-amber-500/40'
                          : 'bg-slate-900/75 border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-100">{sensor.name}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono-tabular font-bold whitespace-nowrap ${
                            isDet
                              ? 'bg-rose-500/25 text-rose-300'
                              : isTrk
                              ? 'bg-amber-500/25 text-amber-300'
                              : 'bg-emerald-500/20 text-emerald-300'
                          }`}
                        >
                          {sensor.status} · {sensor.probabilityPct}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-400 font-mono-tabular mt-0.5">
                        <span className="truncate">{sensor.spectrum}</span>
                        <span className="text-slate-300 whitespace-nowrap ml-2">
                          {sensor.detectRangeKm}/{sensor.engagementRangeKm} km
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-1">
                        <span className="text-sky-300 font-mono-tabular truncate">{sensor.physicsMetric}</span>
                        {sensor.status !== 'UNDETECTED' && sensor.fixType && (
                          <button
                            type="button"
                            onClick={() => applyDetectionFix(sensor.fixType!)}
                            className="px-1.5 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold whitespace-nowrap cursor-pointer shrink-0"
                          >
                            Mitigate
                          </button>
                        )}
                      </div>
                      <div className="text-slate-400 mt-0.5 leading-snug">{sensor.dominantLeak}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. HOW TO NOT LET IT BE SPOTTED */}
            <div className="p-2.5 rounded-lg bg-[#090d15] border border-slate-800 space-y-2" data-testid="evasion-guide">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-300 text-[11px] uppercase tracking-wider">
                <ShieldCheck className="w-3.5 h-3.5" />
                How To NOT Be Spotted
              </div>

              <div className="space-y-1.5">
                {radarResult.evasionGuide.map((item) => (
                  <div
                    key={item.id}
                    className="p-2 rounded bg-slate-900/80 border border-slate-800 flex items-start justify-between gap-2"
                  >
                    <div>
                      <div className="font-medium text-slate-100 text-[11px]">{item.title}</div>
                      <div className="text-[10px] font-mono-tabular text-emerald-400">{item.impactDb}</div>
                      <p className="text-[10px] text-slate-400 leading-snug mt-0.5">{item.detail}</p>
                    </div>
                    {item.fixType !== 'tactical-aspect' && (
                      <button
                        type="button"
                        onClick={() => applyEvasionFix(item.fixType)}
                        className="px-2 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-[10px] whitespace-nowrap cursor-pointer shrink-0"
                      >
                        Fix
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* 360° Polar Azimuth Plot */}
            <div className="rounded-lg bg-[#090d15] border border-slate-800 p-2.5 flex flex-col items-center">
              <div className="w-full flex items-center justify-between text-[11px] text-slate-400 mb-1">
                <span>360° Polar RCS @ {radarParams.elevationDeg}° El</span>
                <span className="font-mono-tabular text-amber-400">
                  {radarParams.band} · {radarParams.azimuthDeg}° Az
                </span>
              </div>
              <canvas ref={polarCanvasRef} width={240} height={240} className="w-[210px] h-[210px]" />
            </div>

            {/* Interactive Probe Band & Look Sliders (including -85° Bottom Belly!) */}
            <div className="space-y-2">
              <div className="grid grid-cols-5 gap-1.5">
                {BANDS.map((b) => (
                  <button
                    key={b}
                    type="button"
                    data-radar-band={b}
                    onClick={() => onChangeRadar({ band: b })}
                    className={`py-1.5 rounded-md font-mono-tabular font-semibold border transition-colors cursor-pointer ${
                      radarParams.band === b
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                        : 'bg-[#090d15] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {b}
                  </button>
                ))}
              </div>

              <label className="block">
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-300">Probe Elevation (−85° Bottom Belly ↔ +60° Top)</span>
                  <span className="font-mono-tabular text-sky-400">{radarParams.elevationDeg}°</span>
                </div>
                <input
                  type="range"
                  min={-85}
                  max={60}
                  step={1}
                  value={radarParams.elevationDeg}
                  onChange={(e) => onChangeRadar({ elevationDeg: parseInt(e.target.value, 10) })}
                  className="studio-slider w-full"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-300">Probe Azimuth Look Angle</span>
                  <span className="font-mono-tabular text-amber-400">{radarParams.azimuthDeg}°</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={358}
                  step={2}
                  value={radarParams.azimuthDeg}
                  onChange={(e) => onChangeRadar({ azimuthDeg: parseInt(e.target.value, 10) })}
                  className="studio-slider w-full"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-300">HAN Altitude (Radar Horizon)</span>
                  <span className="font-mono-tabular text-slate-200">
                    {radarParams.aircraftAltitudeM.toLocaleString()} m
                  </span>
                </div>
                <input
                  type="range"
                  min={150}
                  max={16000}
                  step={250}
                  value={radarParams.aircraftAltitudeM}
                  onChange={(e) => onChangeRadar({ aircraftAltitudeM: parseInt(e.target.value, 10) })}
                  className="studio-slider w-full"
                />
              </label>
            </div>

            {/* Geometric Flap RF Design & Bottom Checks */}
            <div className="p-2.5 rounded-lg bg-[#090d15] border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-200">Flap RF Design (Geometry Only)</span>
                <span className="font-mono-tabular text-[11px] text-emerald-400">
                  Flaps {radarResult.flapReturnDbsm.toFixed(1)} dBsm
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-flap-mode="compliant-sawtooth"
                  onClick={() => onChangeConfig({ flapDesign: 'compliant-sawtooth' })}
                  className={`px-2 py-1.5 rounded-md text-[11px] font-medium border cursor-pointer ${
                    config.flapDesign === 'compliant-sawtooth'
                      ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
                  }`}
                >
                  Zero-RF Sawtooth
                </button>
                <button
                  type="button"
                  data-flap-mode="conventional-gap"
                  onClick={() => onChangeConfig({ flapDesign: 'conventional-gap' })}
                  className={`px-2 py-1.5 rounded-md text-[11px] font-medium border cursor-pointer ${
                    config.flapDesign === 'conventional-gap'
                      ? 'bg-rose-500/20 border-rose-500/60 text-rose-300'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
                  }`}
                >
                  Gapped Hinge
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onChangeRadar({ sweepEnabled: !radarParams.sweepEnabled })}
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium border cursor-pointer ${
                  radarParams.sweepEnabled
                    ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                {radarParams.sweepEnabled ? 'Auto-Sweep On' : 'Auto-Sweep'}
              </button>

              <button
                type="button"
                onClick={() => onChangeConfig({ radarRaysVisible: !config.radarRaysVisible })}
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium border cursor-pointer ${
                  config.radarRaysVisible
                    ? 'bg-sky-500/20 border-sky-500/60 text-sky-300'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                3D Rays & Threats
              </button>

              <button
                type="button"
                onClick={() => onChangeConfig({ landingGearDown: !config.landingGearDown })}
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium border cursor-pointer ${
                  config.landingGearDown
                    ? 'bg-rose-500/20 border-rose-500/60 text-rose-300'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                {config.landingGearDown ? 'Gear Down' : 'Gear Retracted'}
              </button>

              <button
                type="button"
                onClick={() =>
                  onChangeConfig({
                    carrierAttached: !config.carrierAttached,
                    hooksDeployed: !config.carrierAttached,
                  })
                }
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium border cursor-pointer ${
                  config.carrierAttached
                    ? 'bg-rose-500/20 border-rose-500/60 text-rose-300'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                {config.carrierAttached ? 'Takeoff Carrier On' : 'Carrier Jettisoned'}
              </button>
            </div>
          </>
        )}

        {activeLab === 'fluid' && (
          <>
            <div className="rounded-lg bg-[#090d15] border border-slate-800 p-2.5">
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 mb-1.5">
                <span className="font-medium text-slate-200">
                  720p Navier-Stokes CFD ({fluidSolver.nx}×{fluidSolver.ny})
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono-tabular text-sky-400">
                    M{fluidParams.mach.toFixed(2)} · Re {fluidMetrics.reynoldsMillions}M
                  </span>
                  <button
                    type="button"
                    data-expand-cfd="true"
                    onClick={() => setCfdExpanded(true)}
                    title="View Full 1280×720 HD CFD"
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 cursor-pointer"
                  >
                    <Maximize2 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    data-save-cfd="true"
                    onClick={handleDownloadFluid720p}
                    title="Export 1280×720 PNG"
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <canvas
                ref={cfdCanvasRef}
                data-testid="cfd-720p-canvas"
                width={1280}
                height={720}
                className="w-full aspect-video rounded border border-slate-800 bg-[#070b12]"
              />
              <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-500">
                <span>1280×720 Native · Streamlines + Shocks</span>
                <span>Amber: Airfoil + Flap + Carrier</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="p-2 rounded-lg bg-[#090d15] border border-slate-800">
                <div className="text-[10px] uppercase text-slate-400">Lift Coeff</div>
                <div className="font-mono-tabular text-sm font-bold text-emerald-400">
                  CL {fluidMetrics.cl.toFixed(3)}
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[#090d15] border border-slate-800">
                <div className="text-[10px] uppercase text-slate-400">Drag Coeff</div>
                <div className="font-mono-tabular text-sm font-bold text-amber-400">
                  CD {fluidMetrics.cd.toFixed(4)}
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[#090d15] border border-slate-800">
                <div className="text-[10px] uppercase text-slate-400">Aero L/D</div>
                <div className="font-mono-tabular text-sm font-bold text-sky-400">
                  {fluidMetrics.liftToDrag.toFixed(1)}:1
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono-tabular">
              <div className="px-2.5 py-1.5 rounded bg-[#090d15] border border-slate-800 flex justify-between">
                <span className="text-slate-400">Stag Cp</span>
                <span className="text-slate-200">{fluidMetrics.stagnationCp.toFixed(2)}</span>
              </div>
              <div className="px-2.5 py-1.5 rounded bg-[#090d15] border border-slate-800 flex justify-between">
                <span className="text-slate-400">Wake Curl</span>
                <span className="text-slate-200">{fluidMetrics.wakeTurbulence.toFixed(2)}</span>
              </div>
            </div>

            <div className="space-y-2.5">
              <label className="block">
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-300">Tunnel Mach Number</span>
                  <span className="font-mono-tabular text-amber-400">M {fluidParams.mach.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={2.0}
                  step={0.05}
                  value={fluidParams.mach}
                  onChange={(e) => onChangeFluid({ mach: parseFloat(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-300">Angle of Attack (AoA)</span>
                  <span className="font-mono-tabular text-sky-400">{fluidParams.aoaDeg.toFixed(1)}°</span>
                </div>
                <input
                  type="range"
                  min={-6}
                  max={16}
                  step={0.5}
                  value={fluidParams.aoaDeg}
                  onChange={(e) => onChangeFluid({ aoaDeg: parseFloat(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-300">Working Flap Deflection</span>
                  <span className="font-mono-tabular text-emerald-400">{fluidParams.flapDeg.toFixed(0)}°</span>
                </div>
                <input
                  type="range"
                  min={-20}
                  max={25}
                  step={1}
                  value={fluidParams.flapDeg}
                  onChange={(e) => {
                    const deg = parseFloat(e.target.value);
                    onChangeFluid({ flapDeg: deg });
                    onChangeConfig({ testElevon: deg / 25 });
                  }}
                  className="studio-slider w-full"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = !config.carrierAttached;
                  onChangeConfig({ carrierAttached: next, hooksDeployed: next });
                  onChangeFluid({ carrierAttached: next });
                }}
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium border cursor-pointer ${
                  config.carrierAttached
                    ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                {config.carrierAttached ? 'Takeoff Carrier Coupled' : 'Clean Mid-Air Wing'}
              </button>

              <button
                type="button"
                onClick={() => onChangeConfig({ showAirflow: !config.showAirflow })}
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-medium border cursor-pointer ${
                  config.showAirflow
                    ? 'bg-sky-500/20 border-sky-500/60 text-sky-300'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                3D Streamlines
              </button>
            </div>
          </>
        )}

        {activeLab === 'thermal' && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <div className="p-2.5 rounded-lg bg-[#090d15] border border-slate-800">
                <div className="text-[10px] uppercase text-slate-400">Stagnation Air (T0)</div>
                <div className="font-mono-tabular text-base font-bold text-amber-400">
                  {thermalState.stagnationTempC.toFixed(1)} °C
                </div>
                <div className="font-mono-tabular text-[10px] text-slate-500">
                  ISA {thermalState.ambientTempC.toFixed(1)} °C
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-[#090d15] border border-slate-800">
                <div className="text-[10px] uppercase text-slate-400">IR Signature</div>
                <div className="font-mono-tabular text-base font-bold text-rose-400">
                  {thermalState.irSignatureWsr} W/sr
                </div>
                <div className="font-mono-tabular text-[10px] text-slate-500">
                  Peak {thermalState.maxSkinTempC.toFixed(0)} °C
                </div>
              </div>
            </div>

            <div className="space-y-1.5 p-2.5 rounded-lg bg-[#090d15] border border-slate-800">
              {(
                [
                  { label: 'Nose Radome', temp: thermalState.noseRadomeC, limit: 350 },
                  { label: '33° Leading Edges', temp: thermalState.leadingEdgeC, limit: 350 },
                  { label: 'Flap Hinges', temp: thermalState.flapHingesC, limit: 350 },
                  { label: 'Twin Exhaust Deck', temp: thermalState.exhaustDeckC, limit: 680 },
                  ...(config.carrierAttached
                    ? [
                        { label: 'Takeoff Pure-Fuel Tank', temp: thermalState.fuelCapsuleC, limit: 180 },
                        { label: 'Carrier Takeoff Engine', temp: thermalState.carrierEngineC, limit: 680 },
                      ]
                    : []),
                ]
              ).map((node) => {
                const pct = Math.min(100, Math.max(4, ((node.temp + 40) / node.limit) * 100));
                const hot = node.temp > 220;
                return (
                  <div key={node.label} className="space-y-0.5">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-300">{node.label}</span>
                      <span className={`font-mono-tabular ${hot ? 'text-rose-400' : 'text-sky-300'}`}>
                        {node.temp.toFixed(1)} °C
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-150 ${
                          node.temp > 340
                            ? 'bg-rose-500'
                            : node.temp > 120
                            ? 'bg-amber-400'
                            : 'bg-sky-400'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="space-y-2.5">
              <label className="block">
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-300">Thermal Test Mach</span>
                  <span className="font-mono-tabular text-amber-400">M {thermalParams.mach.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={2.2}
                  step={0.05}
                  value={thermalParams.mach}
                  onChange={(e) => onChangeThermal({ mach: parseFloat(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-300">Altitude</span>
                  <span className="font-mono-tabular text-sky-400">
                    {Math.round(thermalParams.altitudeM).toLocaleString()} m
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={18000}
                  step={500}
                  value={thermalParams.altitudeM}
                  onChange={(e) => onChangeThermal({ altitudeM: parseInt(e.target.value, 10) })}
                  className="studio-slider w-full"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-300">Main Twin Turbofans</span>
                  <span className="font-mono-tabular text-slate-200">
                    {Math.round(thermalParams.throttle * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={thermalParams.throttle}
                  onChange={(e) => {
                    const p = parseFloat(e.target.value);
                    onChangeThermal({ throttle: p });
                    onChangeConfig({ afterburnerGlow: p });
                  }}
                  className="studio-slider w-full"
                />
              </label>

              {config.carrierAttached && (
                <label className="block">
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-300">Takeoff Carrier Engine</span>
                    <span className="font-mono-tabular text-amber-400">
                      {Math.round(config.carrierEnginePower * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={config.carrierEnginePower}
                    onChange={(e) => {
                      const p = parseFloat(e.target.value);
                      onChangeConfig({ carrierEnginePower: p });
                      onChangeThermal({ carrierEnginePower: p });
                    }}
                    className="studio-slider w-full"
                  />
                </label>
              )}
            </div>

            <button
              type="button"
              data-flir-toggle="true"
              onClick={() => onChangeConfig({ thermalView: !config.thermalView })}
              className={`w-full py-2 rounded-lg text-xs font-semibold border cursor-pointer flex items-center justify-center gap-2 ${
                config.thermalView
                  ? 'bg-rose-500/20 border-rose-500 text-rose-300'
                  : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-slate-500'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              {config.thermalView ? '3D FLIR Heatmap Active' : 'Enable 3D FLIR Thermal Shading'}
            </button>
          </>
        )}

        {activeLab === 'model-maker' && (
          <>
            <div className="p-2.5 rounded-lg bg-[#090d15] border border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-200 text-xs">Airframe Model</span>
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onChangeConfig({ airframeProfile: 'phantom-vlo', gliderMorph: Math.max(0.88, config.gliderMorph) })}
                    className={`px-2 py-1 rounded text-[11px] font-medium border cursor-pointer whitespace-nowrap ${
                      config.airframeProfile === 'phantom-vlo'
                        ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Phantom VLO
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeConfig({ airframeProfile: 'kaan-b2-hybrid' })}
                    className={`px-2 py-1 rounded text-[11px] font-medium border cursor-pointer whitespace-nowrap ${
                      config.airframeProfile === 'kaan-b2-hybrid'
                        ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    KAAN-B2
                  </button>
                </div>
              </div>
              <p className="text-[10px] text-slate-400 leading-snug">
                {config.airframeProfile === 'phantom-vlo'
                  ? 'Tailless cranked-kite flying wing with dorsal serpentine intakes & buried rectangular IR exhaust slots.'
                  : 'Twin-tail morphing KAAN-B2 hybrid airframe for RCS comparison.'}
              </p>
            </div>

            <div className="p-2.5 rounded-lg bg-[#090d15] border border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-200 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-amber-400" />
                  Split Editable Parts ({partGroups.filter((g) => g.meshCount > 0).length})
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const next = {} as Record<AircraftPartGroupId, boolean>;
                      for (const m of PART_GROUP_META) next[m.id] = true;
                      setSelectedGroups(next);
                    }}
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 cursor-pointer"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = {} as Record<AircraftPartGroupId, boolean>;
                      for (const m of PART_GROUP_META) {
                        next[m.id] = m.id !== 'capture-hooks' && m.id !== 'takeoff-carrier' && m.id !== 'landing-gear';
                      }
                      setSelectedGroups(next);
                    }}
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 cursor-pointer"
                  >
                    Airframe
                  </button>
                </div>
              </div>

              <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5" data-testid="split-part-list">
                {partGroups.map((grp) => {
                  const empty = grp.meshCount === 0;
                  return (
                    <div
                      key={grp.id}
                      data-part-group={grp.id}
                      className={`flex items-center justify-between gap-2 px-2 py-1 rounded bg-slate-900/75 border border-slate-800/80 text-[11px] ${
                        empty ? 'opacity-40' : ''
                      }`}
                    >
                      <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={empty}
                          checked={!empty && selectedGroups[grp.id]}
                          onChange={(e) =>
                            setSelectedGroups((prev) => ({ ...prev, [grp.id]: e.target.checked }))
                          }
                          className="accent-amber-400 shrink-0"
                        />
                        <span className="truncate text-slate-200">{grp.label}</span>
                      </label>
                      <span className="font-mono-tabular text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                        {grp.meshCount}m · {grp.triangleCount.toLocaleString()}t
                      </span>
                      <button
                        type="button"
                        disabled={empty || exporting || !modelRoot}
                        onClick={() => handleExportSingleGroup(grp.id)}
                        title={`Download ${grp.groupName}.glb`}
                        className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-amber-500 hover:text-slate-950 disabled:opacity-40 text-[10px] font-medium text-slate-300 cursor-pointer shrink-0 transition-colors"
                      >
                        DL
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between text-[11px] font-mono-tabular pt-1 border-t border-slate-800 text-slate-400">
                <span>
                  {exportStats.groupCount} groups · {exportStats.meshCount} meshes
                </span>
                <span>{exportStats.triangleCount.toLocaleString()} tris</span>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-300">Exploded Separation</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-explode-btn="100"
                    onClick={() => onChangeConfig({ explodedView: 1 })}
                    className="px-2 py-0.5 rounded bg-sky-500/20 border border-sky-500/50 text-[10px] text-sky-300 cursor-pointer"
                  >
                    Explode 100%
                  </button>
                  <button
                    type="button"
                    data-explode-btn="0"
                    onClick={() => onChangeConfig({ explodedView: 0 })}
                    className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] text-slate-300 cursor-pointer"
                  >
                    Assemble
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={config.explodedView}
                onChange={(e) => onChangeConfig({ explodedView: parseFloat(e.target.value) })}
                className="studio-slider w-full"
              />

              <label className="block">
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-slate-300">B-2 Wing Planform Morph</span>
                  <span className="font-mono-tabular text-amber-400">
                    {Math.round(config.gliderMorph * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={config.gliderMorph}
                  onChange={(e) => onChangeConfig({ gliderMorph: parseFloat(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChangeConfig({ hooksDeployed: !config.hooksDeployed })}
                className={`py-1.5 rounded-md text-[11px] font-medium border cursor-pointer ${
                  config.hooksDeployed
                    ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                {config.hooksDeployed ? 'Hooks Deployed' : 'Retract Hooks'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !config.carrierAttached;
                  onChangeConfig({
                    carrierAttached: next,
                    hooksDeployed: next,
                  });
                }}
                className={`py-1.5 rounded-md text-[11px] font-medium border cursor-pointer ${
                  config.carrierAttached
                    ? 'bg-sky-500/20 border-sky-500/60 text-sky-300'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                {config.carrierAttached ? 'Carrier Coupled' : 'Attach Carrier'}
              </button>
            </div>

            <button
              type="button"
              data-export-glb="true"
              disabled={exporting || !modelRoot || exportStats.meshCount === 0}
              onClick={handleExportGlb}
              className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Download className="w-4 h-4" />
              {exporting ? 'Building Binary GLB...' : 'Export Full Split .GLB'}
            </button>

            {exportStatus && (
              <div
                data-testid="glb-export-status"
                className="p-2 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-[11px] text-emerald-300 font-mono-tabular"
              >
                {exportStatus}
              </div>
            )}
          </>
        )}
      </div>

      {cfdExpanded && activeLab === 'fluid' && (
        <div
          data-testid="cfd-720p-modal"
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-[1320px] rounded-xl bg-[#0c121d] border border-slate-700 p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Wind className="w-4 h-4 text-sky-400" />
                <span>720p Eulerian Navier-Stokes CFD Tunnel (1280 × 720 · {fluidSolver.nx}×{fluidSolver.ny} Grid)</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadFluid720p}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Save 720p PNG
                </button>
                <button
                  type="button"
                  onClick={() => setCfdExpanded(false)}
                  aria-label="Close 720p CFD Modal"
                  className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <canvas
              ref={cfdModalCanvasRef}
              width={1280}
              height={720}
              className="w-full aspect-video rounded-lg border border-slate-800 bg-[#070b12]"
            />
          </div>
        </div>
      )}
    </aside>
  );
}
