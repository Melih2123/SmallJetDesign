import { Camera, Flame, Pause, RotateCcw, SlidersHorizontal, Volume2, VolumeX, Wind } from 'lucide-react';
import * as THREE from 'three';
import { AircraftConfig, FlightCameraMode, FlightState } from '../sim/types';

interface FlightHudProps {
  flight: FlightState;
  config: AircraftConfig;
  flightCameraMode: FlightCameraMode;
  muted: boolean;
  onToggleSilentGlide: () => void;
  onToggleBay: () => void;
  onToggleCarrierBooster: () => void;
  onJettisonCarrier: () => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onPause: () => void;
  onRestart: () => void;
  onReturnHangar: () => void;
}

const _q = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

export function FlightHud({
  flight,
  config,
  flightCameraMode,
  muted,
  onToggleSilentGlide,
  onToggleBay,
  onToggleCarrierBooster,
  onJettisonCarrier,
  onCycleCamera,
  onToggleMute,
  onPause,
  onRestart,
  onReturnHangar,
}: FlightHudProps) {
  const knots = Math.round(flight.speed * 1.94384);
  const altFeet = Math.round(flight.y * 3.28084);
  const machText = flight.mach.toFixed(2);
  const throttlePct = flight.silentGlide ? 0 : Math.round(flight.throttle * 100);
  const boosterOn = config.carrierAttached && config.carrierEnginePower > 0.1 && flight.carrierFuelPct > 0.1;

  _q.set(flight.qx, flight.qy, flight.qz, flight.qw);
  _euler.setFromQuaternion(_q, 'YXZ');
  const pitchDeg = THREE.MathUtils.radToDeg(_euler.x);
  const rollDeg = THREE.MathUtils.radToDeg(_euler.z);

  return (
    <div className="fixed inset-0 z-20 pointer-events-none">
      {/* Exact Center Tactical Pitch Ladder & Flight Reticle */}
      <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
        <svg viewBox="0 0 180 180" className="w-40 h-40 overflow-visible" aria-hidden="true">
          <g
            transform={`translate(90 90) rotate(${rollDeg.toFixed(1)}) translate(0 ${(
              pitchDeg * 1.2
            ).toFixed(1)})`}
            stroke="rgba(56, 189, 248, 0.55)"
            strokeWidth="1.5"
            fill="none"
          >
            <line x1="-58" y1="0" x2="-22" y2="0" />
            <line x1="22" y1="0" x2="58" y2="0" />
            <line x1="-36" y1="-26" x2="-16" y2="-26" />
            <line x1="16" y1="-26" x2="36" y2="-26" />
            <line x1="-36" y1="26" x2="-16" y2="26" strokeDasharray="4 3" />
            <line x1="16" y1="26" x2="36" y2="26" strokeDasharray="4 3" />
          </g>
          {/* Fixed aircraft boresight watermark */}
          <path
            d="M78 90 L86 90 L90 94 L94 90 L102 90"
            stroke="rgba(245, 158, 11, 0.9)"
            strokeWidth="2"
            fill="none"
          />
          <circle cx="90" cy="90" r="2" fill="#f59e0b" />
        </svg>
      </div>

      {/* Top Perimeter Row */}
      <div className="fixed top-3 inset-x-3 sm:top-4 sm:inset-x-4 flex flex-wrap items-start justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-3 sm:gap-4 px-3 py-2 sm:px-3.5 sm:py-2.5 rounded-lg bg-[#090d14]/85 border border-slate-700/50">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Airspeed</div>
            <div className="font-mono-tabular text-base sm:text-xl font-semibold text-slate-50 leading-tight">
              {knots} <span className="text-[11px] sm:text-xs font-normal text-slate-400">KT</span>
            </div>
            <div className="font-mono-tabular text-[10px] sm:text-[11px] text-amber-400">M {machText}</div>
          </div>

          <div className="h-7 w-px bg-slate-700/60" />

          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Altitude</div>
            <div className="font-mono-tabular text-base sm:text-xl font-semibold text-slate-50 leading-tight">
              {altFeet} <span className="text-[11px] sm:text-xs font-normal text-slate-400">FT</span>
            </div>
            <div className="font-mono-tabular text-[10px] sm:text-[11px] text-slate-400">
              V/S {Math.round(flight.verticalSpeed * 196.85)}
            </div>
          </div>

          <div className="h-7 w-px bg-slate-700/60" />

          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Glide L/D</div>
            <div className="font-mono-tabular text-base sm:text-xl font-semibold text-sky-400 leading-tight">
              {flight.glideRatio.toFixed(1)}
              <span className="text-[11px] sm:text-xs font-normal text-slate-400">:1</span>
            </div>
            <div className="font-mono-tabular text-[10px] sm:text-[11px] text-emerald-400">
              {flight.rcsDbsm.toFixed(1)} dBsm
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onReturnHangar();
            }}
            aria-label="Hangar"
            title="Return to Hangar"
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg bg-[#090d14]/85 hover:bg-slate-800 border border-slate-700/60 text-xs font-medium text-slate-200 cursor-pointer whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Hangar</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera();
            }}
            aria-label="Cycle Camera"
            title="Camera [C]"
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#090d14]/85 hover:bg-slate-800 border border-slate-700/60 text-xs font-medium text-slate-200 cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline capitalize">{flightCameraMode}</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
            className="p-2 rounded-lg bg-[#090d14]/85 hover:bg-slate-800 border border-slate-700/60 text-slate-200 cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-slate-400" /> : <Volume2 className="w-4 h-4 text-sky-400" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            aria-label="Restart Flight"
            className="p-2 rounded-lg bg-[#090d14]/85 hover:bg-slate-800 border border-slate-700/60 text-slate-200 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Pause Flight"
            className="p-2 rounded-lg bg-[#090d14]/85 hover:bg-slate-800 border border-slate-700/60 text-slate-200 cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Bottom Perimeter Row */}
      <div className="fixed bottom-3 inset-x-3 sm:bottom-4 sm:inset-x-4 flex flex-wrap items-end justify-between gap-2 pointer-events-none">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 px-3 py-2 sm:px-3.5 sm:py-2.5 rounded-lg bg-[#090d14]/85 border border-slate-700/50 pointer-events-auto">
          <div className="w-20 sm:w-24">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400 mb-1">
              <span>{flight.silentGlide ? 'Gliding' : 'Thrust'}</span>
              <span className="font-mono-tabular text-slate-200">{throttlePct}%</span>
            </div>
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-100 ${
                  flight.silentGlide
                    ? 'bg-emerald-400'
                    : throttlePct > 85
                    ? 'bg-amber-400'
                    : 'bg-sky-400'
                }`}
                style={{ width: `${flight.silentGlide ? 100 : throttlePct}%` }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleSilentGlide();
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
              flight.silentGlide
                ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
            }`}
          >
            <Wind className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Silent Glide [G]</span>
            <span className="sm:hidden">Glide</span>
          </button>

          {config.carrierAttached && !flight.carrierJettisoned && (
            <>
              <button
                type="button"
                data-carrier-booster="true"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleCarrierBooster();
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                  boosterOn
                    ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                <Flame className="w-3.5 h-3.5 text-amber-400" />
                <span className="font-mono-tabular">
                  Takeoff Boost {Math.round(flight.carrierFuelPct)}% [J]
                </span>
              </button>

              <button
                type="button"
                data-jettison-carrier="true"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onJettisonCarrier();
                }}
                className="px-2.5 py-1.5 rounded-md text-xs font-medium border border-slate-700 bg-slate-900 hover:border-amber-400 text-slate-300 cursor-pointer whitespace-nowrap"
              >
                Jettison [K]
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3 px-3 py-2 sm:px-3.5 sm:py-2.5 rounded-lg bg-[#090d14]/85 border border-slate-700/50 pointer-events-auto">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Rings</div>
            <div className="font-mono-tabular text-base sm:text-lg font-semibold text-amber-400 leading-tight">
              {flight.ringsCleared} <span className="text-xs text-slate-400">/ {flight.totalRings}</span>
            </div>
          </div>

          <div className="h-6 w-px bg-slate-700/60" />

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleBay();
            }}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
              config.weaponsBayOpen
                ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
            }`}
          >
            Bay [B]
          </button>
        </div>
      </div>
    </div>
  );
}
