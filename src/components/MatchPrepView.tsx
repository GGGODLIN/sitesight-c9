import React, { useMemo, useState } from "react";
import { Check, ClipboardCopy, Download, ShieldAlert, Swords } from "lucide-react";
import type { Side, TeamDossier, TeamMapDossier } from "../types/scouting";
import {
  buildCoachBriefMarkdown,
  computePredictabilityBand,
  formatTeamDisplayName,
} from "../lib/analytics";

interface MatchPrepViewProps {
  opponent: TeamDossier;
  opponentMap: TeamMapDossier;
  cloud9: TeamDossier | null;
  side: Side;
}

export const MatchPrepView: React.FC<MatchPrepViewProps> = ({
  opponent,
  opponentMap,
  cloud9,
  side,
}) => {
  const [copied, setCopied] = useState(false);

  const c9Map = cloud9?.maps[opponentMap.map] ?? null;
  const briefMd = useMemo(
    () => buildCoachBriefMarkdown(opponent, opponentMap, side, "operator"),
    [opponent, opponentMap, side]
  );

  const oppDisplay = formatTeamDisplayName(opponent.name);
  const c9Display = cloud9 ? formatTeamDisplayName(cloud9.name) : "Cloud9";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(briefMd);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([briefMd], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sitesight-${opponent.teamId}-${opponentMap.map}-${side}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Head-to-Head Matchup Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-sky-500/30 bg-gradient-to-r from-[#0B172A] via-[#111827] to-[#0B172A] p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
            <Swords className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-slate-100">
              {c9Display} Match Prep vs {oppDisplay} — {opponentMap.map.toUpperCase()} (
              {side === "defender" ? "Opponent Defense" : "Opponent Attack"})
            </h2>
            <p className="text-xs text-slate-400">
              Side-by-side anti-strat playbook paired with {c9Display}&apos;s own spatial predictability self-scout audit.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:bg-slate-700"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-teal-400" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
            {copied ? "Copied Brief" : "Copy Brief (.md)"}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-500"
          >
            <Download className="h-3.5 w-3.5" />
            Export Brief
          </button>
        </div>
      </div>

      {/* Dual Column: Opponent Anti-Strat vs Cloud9 Self-Scout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Opponent Exploitable Habits */}
        <div className="rounded-xl border border-slate-700/60 bg-[#111827] p-4">
          <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-2.5">
            <div>
              <h3 className="font-display text-sm font-semibold text-sky-300">
                1. Exploitable {oppDisplay} Habits
              </h3>
              <p className="text-[11px] text-slate-400">
                {opponentMap.games} maps ({opponentMap.wins}W–{opponentMap.losses}L) · Placeable predictability{" "}
                <strong className="text-slate-200">{opponent.avgPlaceablePredictability}%</strong>
              </p>
            </div>
            <span className="rounded bg-sky-500/15 px-2 py-1 font-mono-data text-[11px] text-sky-300">
              OPPONENT
            </span>
          </div>

          <div className="space-y-3">
            {opponentMap.tendencies.length === 0 ? (
              <p className="text-xs text-slate-400">No high-frequency tendencies detected on this map.</p>
            ) : (
              opponentMap.tendencies.map((t, idx) => {
                const band = computePredictabilityBand(t.predictability);
                return (
                  <div key={idx} className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="font-mono-data text-[11px] uppercase text-slate-400">
                        {t.side} · {t.subject}
                      </span>
                      <span
                        className="rounded px-1.5 py-0.5 font-mono-data text-[10px] font-semibold text-white"
                        style={{ backgroundColor: band.color }}
                      >
                        {t.predictability.toFixed(0)}%
                      </span>
                    </div>
                    <p className="text-xs font-medium text-slate-100">{t.headline}</p>
                    <p className="mt-1 font-mono-data text-[10.5px] text-slate-400">{t.evidence}</p>
                    <p className="mt-2 rounded border-l-2 border-sky-500 bg-sky-950/35 px-2.5 py-1.5 text-[11.5px] text-sky-100">
                      {t.counter}
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Cloud9 Self-Scouting Predictability Audit */}
        <div className="rounded-xl border border-amber-500/30 bg-[#111827] p-4">
          <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-2.5">
            <div>
              <h3 className="flex items-center gap-1.5 font-display text-sm font-semibold text-amber-300">
                <ShieldAlert className="h-4 w-4" />
                2. {c9Display} Self-Scouting Audit ({opponentMap.map.toUpperCase()})
              </h3>
              <p className="text-[11px] text-slate-400">
                {c9Map
                  ? `${c9Map.games} maps (${c9Map.wins}W–${c9Map.losses}L) · Placeable predictability ${cloud9?.avgPlaceablePredictability}%`
                  : `${c9Display} has no valid games on ${opponentMap.map} in this dataset`}
              </p>
            </div>
            <span className="rounded bg-amber-500/15 px-2 py-1 font-mono-data text-[11px] text-amber-300">
              SELF-SCOUT
            </span>
          </div>

          {c9Map && c9Map.tendencies.length > 0 ? (
            <div className="space-y-3">
              {c9Map.tendencies.map((t, idx) => {
                const band = computePredictabilityBand(t.predictability);
                return (
                  <div key={idx} className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="font-mono-data text-[11px] uppercase text-slate-400">
                        {t.side} · {t.subject}
                      </span>
                      <span
                        className="rounded px-1.5 py-0.5 font-mono-data text-[10px] font-semibold text-white"
                        style={{ backgroundColor: band.color }}
                      >
                        {band.label} · {t.predictability.toFixed(0)}%
                      </span>
                    </div>
                    <p className="text-xs font-medium text-slate-100">{t.headline}</p>
                    <p className="mt-1 font-mono-data text-[10.5px] text-slate-400">{t.evidence}</p>
                    <p className="mt-2 rounded border-l-2 border-amber-500 bg-amber-950/30 px-2.5 py-1.5 text-[11.5px] text-amber-100">
                      {t.counter}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Select a map in {c9Display}&apos;s active map pool (e.g., Lotus, Haven, Pearl, Ascent) to inspect self-scouting habits.
            </p>
          )}
        </div>
      </div>

      {/* Exportable Brief Preview */}
      <div className="rounded-xl border border-slate-700/60 bg-[#0B1120] p-4">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-mono-data text-xs font-semibold uppercase tracking-wider text-slate-400">
            Generated Coach Brief Markdown Preview
          </h3>
          <span className="font-mono-data text-[10px] text-slate-500">
            Ready for Discord / Notion / Pre-Match Deck
          </span>
        </div>
        <pre className="max-h-56 overflow-auto rounded-lg bg-slate-950 p-3 font-mono-data text-[11px] leading-relaxed text-slate-300">
          {briefMd}
        </pre>
      </div>
    </div>
  );
};
