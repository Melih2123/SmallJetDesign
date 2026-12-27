import { useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronUp,
  Flame,
  Plane,
  Radar,
  RotateCcw,
  Wind,
} from 'lucide-react';
import { computeGlideMetrics, computeStealthRcs } from '../sim/flightPhysics';
import { AircraftConfig, HangarCameraPreset, LiveryId, SimLabTab } from '../sim/types';

interface HangarDockProps {
  config: AircraftConfig;
  cameraPreset: HangarCameraPreset;
  activeLab: SimLabTab | null;
  radarDbsm: number;
  onChangeConfig: (patch: Partial<AircraftConfig>) => void;
  onChangePreset: (preset: HangarCameraPreset) => void;
  onSelectLab: (lab: SimLabTab | null) => void;
  onStartFlight: () => void;
  onBackToTitle: () => void;
}

type DockTab = 'wing' | 'hooks' | 'signature' | 'camera';

const LIVERIES: Array<{ id: LiveryId; label: string; swatch: string }> = [
  { id: 'obsidian-ram', label: 'Obsidian', swatch: '#222832' },
  { id: 'kaan-slate', label: 'Kaan Slate', swatch: '#525d6d' },
  { id: 'arctic-ghost', label: 'Arctic', swatch: '#8592a2' },
];

const CAMERA_PRESETS: Array<{ id: HangarCameraPreset; label: string }> = [
  { id: 'three-quarter', label: '3/4 Hero' },
  { id: 'top-planform', label: 'B-2 Planform' },
  { id: 'belly-inspect', label: 'Belly / Bottom' },
  { id: 'nose-intake', label: 'Nose & DSI' },
  { id: 'rear-exhaust', label: 'Exhaust Trough' },
  { id: 'rebounce-750m', label: '750m Rebounce' },
];

const LAB_LAUNCHERS: Array<{ id: SimLabTab; label: string; Icon: typeof Radar }> = [
  { id: 'radar', label: 'Radar Sim', Icon: Radar },
  { id: 'fluid', label: 'Fluid Sim', Icon: Wind },
  { id: 'thermal', label: 'Thermal', Icon: Flame },
  { id: 'model-maker', label: 'GLB Maker', Icon: Box },
];

export function HangarDock({
  config,
  cameraPreset,
  activeLab,
  radarDbsm,
  onChangeConfig,
  onChangePreset,
  onSelectLab,
  onStartFlight,
  onBackToTitle,
}: HangarDockProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<DockTab>('wing');

  const { liftToDrag, maxSpeedMs } = computeGlideMetrics({
    gliderMorph: config.gliderMorph,
    speed: 195,
    weaponsBayOpen: config.weaponsBayOpen,
    airbrakeAmount: config.testSplitRudder,
    landingGearDown: config.landingGearDown,
  });

  const baseRcs = computeStealthRcs({
    gliderMorph: config.gliderMorph,
    weaponsBayOpen: config.weaponsBayOpen,
    landingGearDown: config.landingGearDown,
    silentGlide: config.afterburnerGlow < 0.05,
    throttle: config.afterburnerGlow,
    splitRudderDeflection: config.testSplitRudder,
  });

  const spanMeters = (16.4 + config.gliderMorph * 21.2).toFixed(1);
  const maxMach = (maxSpeedMs / 340.29).toFixed(2);
  const displayRcs = activeLab === 'radar' ? radarDbsm : baseRcs;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none">
      {/* Top minimal spec header + Sim Lab launchers + Launch button */}
      <div className="flex flex-wrap items-start justify-between gap-3 p-3.5 sm:p-5">
        <div className="pointer-events-auto">
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={onBackToTitle}
              className="font-display text-lg font-bold tracking-tight text-slate-100 hover:text-amber-400 transition-colors cursor-pointer whitespace-nowrap"
            >
              {config.airframeProfile === 'phantom-vlo' ? 'PHANTOM VLO' : 'HAN · KAAN-B2'}
            </button>
            <div className="inline-flex items-center p-0.5 rounded-md bg-[#0e141f]/95 border border-slate-700/70">
              <button
                type="button"
                data-airframe-profile="phantom-vlo"
                onClick={() => onChangeConfig({ airframeProfile: 'phantom-vlo', gliderMorph: Math.max(0.88, config.gliderMorph) })}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  config.airframeProfile === 'phantom-vlo'
                    ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/50'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Phantom VLO
              </button>
              <button
                type="button"
                data-airframe-profile="kaan-b2-hybrid"
                onClick={() => onChangeConfig({ airframeProfile: 'kaan-b2-hybrid' })}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  config.airframeProfile === 'kaan-b2-hybrid'
                    ? 'bg-amber-500/25 text-amber-300 border border-amber-500/50'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                KAAN-B2
              </button>
            </div>
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono-tabular text-slate-300">
            <span>Span {spanMeters} m</span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="text-amber-400">Glide {liftToDrag.toFixed(1)}:1 L/D</span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span>Max M{maxMach}</span>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className={displayRcs <= -25 ? 'text-emerald-400' : 'text-rose-400'}>
              RCS {displayRcs.toFixed(1)} dBsm
            </span>
          </div>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0e141f]/95 border border-slate-700/70">
            {LAB_LAUNCHERS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                data-open-lab={id}
                onClick={() => onSelectLab(activeLab === id ? null : id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeLab === id
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden md:inline">{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStartFlight();
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs sm:text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plane className="w-4 h-4" />
            Launch Flight
          </button>
        </div>
      </div>

      {/* Collapsible Unified Bottom Control Dock */}
      <div
        className={`fixed left-1/2 -translate-x-1/2 bottom-3 sm:bottom-4 w-[min(940px,95vw)] pointer-events-auto transition-transform duration-200 ${
          collapsed ? 'translate-y-[calc(100%-36px)]' : 'translate-y-0'
        }`}
      >
        <div className="flex justify-center mb-1.5">
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#0e141f]/95 border border-slate-700/70 text-xs font-medium text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
          >
            {collapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                Show Controls
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                Hide Controls
              </>
            )}
          </button>
        </div>

        <div className="rounded-xl bg-[#0e141f]/95 border border-slate-700/60 p-3 sm:p-4 shadow-2xl">
          {/* Segmented Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-3 border-b border-slate-800">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#090d14]">
              {(
                [
                  { id: 'wing', label: 'Wing & Flaps' },
                  { id: 'hooks', label: 'Takeoff Carrier & Hooks' },
                  { id: 'signature', label: 'Thermal & Signature' },
                  { id: 'camera', label: 'Camera & Mid-Air' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-dock-tab={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeTab === tab.id
                      ? 'bg-slate-800 text-amber-400'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                onChangeConfig({
                  airframeProfile: 'phantom-vlo',
                  gliderMorph: 0.96,
                  weaponsBayOpen: false,
                  landingGearDown: false,
                  testSplitRudder: 0,
                  testElevon: 0,
                  afterburnerGlow: 0,
                  showAirflow: false,
                  showRcsEnvelope: false,
                  flapDesign: 'compliant-sawtooth',
                  hooksDeployed: false,
                  carrierAttached: false,
                  carrierEnginePower: 0,
                  explodedView: 0,
                  thermalView: false,
                  midAirRig: true,
                })
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>

          {activeTab === 'wing' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
              <label className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 font-medium">B-2 Glider Wing Morph</span>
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
                <div className="flex justify-between text-[11px] text-slate-500">
                  <span>KAAN Delta</span>
                  <span>B-2 Flying Wing</span>
                </div>
              </label>

              <label className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 font-medium">Working Elevon Flaps</span>
                  <span className="font-mono-tabular text-emerald-400">
                    {Math.round(config.testElevon * 25)}°
                  </span>
                </div>
                <input
                  type="range"
                  min={-0.8}
                  max={1}
                  step={0.02}
                  value={config.testElevon}
                  onChange={(e) => onChangeConfig({ testElevon: parseFloat(e.target.value) })}
                  className="studio-slider w-full"
                />
                <div className="flex justify-between text-[11px] text-slate-500">
                  <span>Up −20°</span>
                  <span>Down +25°</span>
                </div>
              </label>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeConfig({
                        flapDesign:
                          config.flapDesign === 'compliant-sawtooth'
                            ? 'conventional-gap'
                            : 'compliant-sawtooth',
                      })
                    }
                    className={`flex-1 px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                      config.flapDesign === 'compliant-sawtooth'
                        ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                        : 'bg-rose-500/20 border-rose-500/60 text-rose-300'
                    }`}
                  >
                    {config.flapDesign === 'compliant-sawtooth'
                      ? 'Flaps: Zero-RF Sawtooth'
                      : 'Flaps: Gapped Hinge'}
                  </button>
                </div>

                <label className="flex items-center gap-2 text-xs">
                  <span className="text-slate-400 whitespace-nowrap">Split Rudder</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={config.testSplitRudder}
                    onChange={(e) => onChangeConfig({ testSplitRudder: parseFloat(e.target.value) })}
                    className="studio-slider flex-1"
                  />
                  <span className="font-mono-tabular text-sky-400 w-9 text-right">
                    {Math.round(config.testSplitRudder * 100)}%
                  </span>
                </label>
              </div>
            </div>
          )}

          {activeTab === 'hooks' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-toggle-hooks="true"
                  onClick={() => onChangeConfig({ hooksDeployed: !config.hooksDeployed })}
                  className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    config.hooksDeployed
                      ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  {config.hooksDeployed ? 'Hooks Deployed' : 'Hooks Retracted'}
                </button>
                <button
                  type="button"
                  data-toggle-carrier="true"
                  onClick={() => {
                    const next = !config.carrierAttached;
                    onChangeConfig({
                      carrierAttached: next,
                      hooksDeployed: next,
                      carrierEnginePower: next ? config.carrierEnginePower : 0,
                    });
                  }}
                  className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    config.carrierAttached
                      ? 'bg-sky-500/20 border-sky-500/60 text-sky-300'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  {config.carrierAttached ? 'Jettison Takeoff Carrier' : 'Couple Takeoff Carrier'}
                </button>
              </div>

              <label className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 font-medium">Takeoff Carrier 1-Engine</span>
                  <span className="font-mono-tabular text-amber-400">
                    {Math.round(config.carrierEnginePower * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  disabled={!config.carrierAttached}
                  value={config.carrierEnginePower}
                  onChange={(e) => onChangeConfig({ carrierEnginePower: parseFloat(e.target.value) })}
                  className="studio-slider w-full"
                />
                <div className="flex justify-between text-[11px] text-slate-500">
                  <span>Takeoff-Only Capsule</span>
                  <span>Single Booster</span>
                </div>
              </label>

              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                <button
                  type="button"
                  onClick={() => onChangeConfig({ weaponsBayOpen: !config.weaponsBayOpen })}
                  className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    config.weaponsBayOpen
                      ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  {config.weaponsBayOpen ? 'Bay Open' : 'Bay Closed'}
                </button>
                <button
                  type="button"
                  onClick={() => onChangeConfig({ landingGearDown: !config.landingGearDown })}
                  className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    config.landingGearDown
                      ? 'bg-sky-500/20 border-sky-500/60 text-sky-300'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  {config.landingGearDown ? 'Gear Down' : 'Gear Up'}
                </button>
              </div>
            </div>
          )}

          {activeTab === 'signature' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
              <div>
                <span className="block text-xs text-slate-400 mb-1.5">Airframe Surface Finish</span>
                <div className="flex items-center gap-1.5">
                  {LIVERIES.map((liv) => (
                    <button
                      key={liv.id}
                      type="button"
                      onClick={() => onChangeConfig({ livery: liv.id })}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer whitespace-nowrap ${
                        config.livery === liv.id
                          ? 'border-amber-400 bg-slate-800 text-white'
                          : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-sm border border-white/20 shrink-0"
                        style={{ backgroundColor: liv.swatch }}
                      />
                      {liv.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 font-medium">Twin Turbofan Plume</span>
                  <span className="font-mono-tabular text-amber-400">
                    {Math.round(config.afterburnerGlow * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={config.afterburnerGlow}
                  onChange={(e) => onChangeConfig({ afterburnerGlow: parseFloat(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>

              <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                <button
                  type="button"
                  onClick={() => onChangeConfig({ thermalView: !config.thermalView })}
                  className={`px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    config.thermalView
                      ? 'bg-rose-500/20 border-rose-500/60 text-rose-300'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  FLIR Thermal
                </button>
                <button
                  type="button"
                  onClick={() => onChangeConfig({ showAirflow: !config.showAirflow })}
                  className={`px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    config.showAirflow
                      ? 'bg-sky-500/20 border-sky-500/60 text-sky-300'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  Airflow
                </button>
                <button
                  type="button"
                  onClick={() => onChangeConfig({ showRcsEnvelope: !config.showRcsEnvelope })}
                  className={`px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    config.showRcsEnvelope
                      ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  RCS Lattice
                </button>
              </div>
            </div>
          )}

          {activeTab === 'camera' && (
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {CAMERA_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      if (p.id === 'belly-inspect') {
                        onChangeConfig({ midAirRig: true });
                      }
                      onChangePreset(p.id);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                      cameraPreset === p.id
                        ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onChangeConfig({ midAirRig: !config.midAirRig })}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    config.midAirRig
                      ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  {config.midAirRig ? 'Mid-Air Flight Rig' : 'Grounded Hangar'}
                </button>
                <button
                  type="button"
                  onClick={() => onChangeConfig({ turntableSpin: !config.turntableSpin })}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    config.turntableSpin
                      ? 'bg-sky-500/20 border-sky-500/60 text-sky-300'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  {config.turntableSpin ? 'Spinning' : 'Turntable'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
