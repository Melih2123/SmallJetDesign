import { AppScreenState, FlightState } from '../sim/types';

interface StatusModalProps {
  screenState: AppScreenState;
  flightSnapshot: FlightState;
  onResume: () => void;
  onRestart: () => void;
  onReturnHangar: () => void;
}

export function StatusModal({
  screenState,
  flightSnapshot,
  onResume,
  onRestart,
  onReturnHangar,
}: StatusModalProps) {
  if (screenState !== 'paused' && screenState !== 'gameover') return null;

  const isPaused = screenState === 'paused';
  const isVictory = flightSnapshot.outcome === 'mission-complete';
  const title = isPaused
    ? 'Flight Paused'
    : isVictory
    ? 'Recon Corridor Cleared'
    : 'Terrain Impact';

  const subtitle = isPaused
    ? 'Flight simulation suspended. Resume or adjust the KAAN-B2 airframe in the Hangar.'
    : isVictory
    ? 'All stealth canyon waypoints cleared with full flying-wing aerodynamic telemetry logged.'
    : 'Airframe contacted canyon terrain. Relaunch to test a new glide approach.';

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="status-modal-title"
        className="w-full max-w-md rounded-xl bg-[#0e141f] border border-slate-700/70 p-6 shadow-2xl"
      >
        <h2 id="status-modal-title" className="font-display text-2xl font-bold text-slate-50">
          {title}
        </h2>
        <p className="mt-1.5 text-sm text-slate-400">{subtitle}</p>

        <div className="mt-5 grid grid-cols-3 gap-3">
          <div className="rounded-lg bg-[#090d14] border border-slate-800 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">Peak Mach</div>
            <div className="mt-1 font-mono-tabular text-lg font-semibold text-amber-400">
              {flightSnapshot.maxMach.toFixed(2)}
            </div>
          </div>

          <div className="rounded-lg bg-[#090d14] border border-slate-800 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">Best L/D</div>
            <div className="mt-1 font-mono-tabular text-lg font-semibold text-sky-400">
              {flightSnapshot.bestGlideRatio.toFixed(1)}:1
            </div>
          </div>

          <div className="rounded-lg bg-[#090d14] border border-slate-800 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">Rings</div>
            <div className="mt-1 font-mono-tabular text-lg font-semibold text-emerald-400">
              {flightSnapshot.ringsCleared}/{flightSnapshot.totalRings}
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          {isPaused ? (
            <button
              type="button"
              onClick={onResume}
              className="flex-1 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              Resume Flight
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onRestart}
              className="flex-1 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              Fly Again
            </button>
          )}

          {isPaused && (
            <button
              type="button"
              onClick={onRestart}
              className="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              Restart
            </button>
          )}

          <button
            type="button"
            onClick={onReturnHangar}
            className="px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-medium text-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            Hangar
          </button>
        </div>
      </div>
    </div>
  );
}
