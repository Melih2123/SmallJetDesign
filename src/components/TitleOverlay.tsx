import { Plane, SlidersHorizontal } from 'lucide-react';

interface TitleOverlayProps {
  onStartFlight: () => void;
  onEnterHangar: () => void;
}

export function TitleOverlay({ onStartFlight, onEnterHangar }: TitleOverlayProps) {
  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-6 sm:p-10">
      {/* Top-left bespoke inline SVG emblem & title lockup over negative space */}
      <div className="max-w-lg pointer-events-auto">
        <div className="flex items-center gap-3 mb-3">
          <svg
            viewBox="0 0 64 28"
            className="w-12 h-6 text-amber-400 shrink-0"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M32 2L42 12L62 20L52 24L43 18L36 24L32 20L28 24L21 18L12 24L2 20L22 12L32 2Z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
              fill="rgba(245, 158, 11, 0.14)"
            />
          </svg>
          <span className="text-xs font-medium tracking-[0.2em] uppercase text-slate-400">
            Flying-Wing Stealth Interceptor
          </span>
        </div>

        <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-50 leading-none text-balance">
          KAAN-B2
        </h1>
        <p className="mt-3 text-sm sm:text-base text-slate-300 max-w-md leading-relaxed">
          Twin-engine supersonic chined airframe fused with a high-aspect sawtooth flying-wing glider.
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStartFlight();
            }}
            className="inline-flex items-center gap-2.5 px-6 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
          >
            <Plane className="w-4 h-4" />
            Launch Flight Test
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onEnterHangar();
            }}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#111824]/90 hover:bg-[#1a2436] text-slate-100 border border-slate-700/70 font-medium text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
          >
            <SlidersHorizontal className="w-4 h-4 text-sky-400" />
            Inspect in Hangar
          </button>
        </div>
      </div>

      {/* Bottom flat borderless control hint */}
      <div className="flex items-center justify-between text-xs text-slate-200">
        <p className="tracking-wide bg-[#090d14]/75 px-3 py-1.5 rounded-md">
          WASD Pitch &amp; Roll · Q/E Split Drag Rudders · Shift/Ctrl Throttle · G Silent Glide · Enter Launch
        </p>
      </div>
    </div>
  );
}
