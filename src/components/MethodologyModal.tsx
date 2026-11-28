import React from "react";
import { X } from "lucide-react";
import type { ScoutingIndex } from "../types/scouting";
import { formatAbilityName } from "../lib/analytics";

interface MethodologyModalProps {
  index: ScoutingIndex;
  onClose: () => void;
}

export const MethodologyModal: React.FC<MethodologyModalProps> = ({ index, onClose }) => {
  const calibrated = Object.entries(index.calibratedThrowDistances).sort(
    (a, b) => b[1].nSamples - a[1].nSamples
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-700 bg-[#0F172A] p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-100">
              Methodology, Physics Calibration &amp; Data Integrity
            </h2>
            <p className="text-xs text-slate-400">
              Built with JetBrains WebStorm · Official GRID Telemetry + 3D Ability Spatial Supplements
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close methodology dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 text-xs leading-relaxed text-slate-300">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-lg bg-slate-900 p-2.5">
              <div className="text-[10px] text-slate-400">Pro Series Streamed</div>
              <div className="font-mono-data text-base font-bold text-sky-400">
                {index.summary.seriesProcessed}
              </div>
            </div>
            <div className="rounded-lg bg-slate-900 p-2.5">
              <div className="text-[10px] text-slate-400">Ability Casts Joined</div>
              <div className="font-mono-data text-base font-bold text-teal-400">
                {index.summary.totalAbilityCasts.toLocaleString()}
              </div>
            </div>
            <div className="rounded-lg bg-slate-900 p-2.5">
              <div className="text-[10px] text-slate-400">Operator Rounds</div>
              <div className="font-mono-data text-base font-bold text-amber-400">
                {index.summary.totalOperatorRounds.toLocaleString()}
              </div>
            </div>
            <div className="rounded-lg bg-slate-900 p-2.5">
              <div className="text-[10px] text-slate-400">Valid Pro Maps</div>
              <div className="font-mono-data text-base font-bold text-slate-100">
                {index.summary.validMaps}
              </div>
            </div>
          </div>

          <section className="space-y-1.5">
            <h3 className="font-display text-sm font-semibold text-slate-100">
              1. Handling GRID Spatial Caveats Honestly
            </h3>
            <ul className="list-disc space-y-1 pl-5 text-slate-300">
              <li>
                <strong>Feed Hygiene:</strong> Strictly filters to <code>session_valid == True</code>, resets state on every{" "}
                <code>grid-started-feed</code>, and discards rolled-back <code>series-!started-game</code> IDs.
              </li>
              <li>
                <strong><code>gap_exceeded</code> Frame Snapping:</strong> When a caster dies immediately after using an ability, linear interpolation jumps across rounds. SiteSight never uses <code>interpolated</code> on <code>gap_exceeded</code> records — it snaps to the nearest valid frame (<code>min |offset_ms|</code>).
              </li>
              <li>
                <strong>5 Hz vs 1 Hz Transparency:</strong> VCT Americas 2025 feeds sample movement at 1 Hz (1000 ms), whereas Masters &amp; Game Changers sample at 5 Hz (200 ms). Every map &amp; ability shows its exact <code>5 Hz %</code> precision share.
              </li>
              <li>
                <strong>Zero Riot Copyright Assets &amp; Zero Raw Data Redistribution:</strong> Map blueprints are synthesized directly from pro floor occupancy and real <code>plantBomb</code> site clustering; the repository contains zero raw <code>.zst</code>/<code>.jsonl</code> feeds.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h3 className="font-display text-sm font-semibold text-slate-100">
              2. Empirical Aim-Ray Throw Calibration ({calibrated.length} Damaging Abilities)
            </h3>
            <p className="text-slate-400">
              GRID records exact 3D cast origin and unit aim vector <code>view</code>, not final landing coordinates. For Sentinel placeables (<code>trapwire</code>, <code>alarmbot</code>, <code>turret</code>, <code>shear</code>, <code>trademark</code>), SiteSight projects a short 3.2 m deploy ray. For damaging ordnance, median forward distance along the 3D aim ray is fitted directly from matched <code>player-damaged-player</code> impacts within 0.05–5.0 s:
            </p>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {calibrated.map(([ab, info]) => (
                <div
                  key={ab}
                  className="flex items-center justify-between rounded bg-slate-900 px-2.5 py-1.5 font-mono-data text-[11px]"
                >
                  <span className="text-slate-200">{formatAbilityName(ab)}</span>
                  <span className="text-sky-400">
                    {(info.medianCm / 100).toFixed(1)}m <span className="text-slate-500">(n={info.nSamples})</span>
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
