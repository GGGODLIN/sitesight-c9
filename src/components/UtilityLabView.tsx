import React, { useMemo, useState } from "react";
import { Compass, Crosshair, Layers, ShieldAlert, Sparkles } from "lucide-react";
import type {
  AbilityTier,
  MapGeometry,
  Side,
  SpatialMode,
  TeamDossier,
  TeamMapDossier,
} from "../types/scouting";
import {
  TIER_META,
  computePredictabilityBand,
  computeWeightedHz5Share,
  filterUtilityItems,
  formatAbilityName,
  formatTeamDisplayName,
  mergeAimVectors,
  mergeUtilityHeatCells,
} from "../lib/analytics";
import { TacticalRadar } from "./TacticalRadar";

interface UtilityLabViewProps {
  team: TeamDossier;
  mapDossier: TeamMapDossier;
  geometry: MapGeometry;
  side: Side;
}

const TIERS: AbilityTier[] = ["placeable", "recon", "smoke", "stall", "flash"];

export const UtilityLabView: React.FC<UtilityLabViewProps> = ({
  team,
  mapDossier,
  geometry,
  side,
}) => {
  const [tier, setTier] = useState<AbilityTier | "all">("all");
  const [ability, setAbility] = useState<string>("all");
  const [agent, setAgent] = useState<string>("all");
  const [spatialMode, setSpatialMode] = useState<SpatialMode>("projected");
  const [showVectors, setShowVectors] = useState<boolean>(true);

  const sideSlice = mapDossier.utility[side];
  const allItems = sideSlice?.items ?? [];
  const roundsTotal = sideSlice?.roundsTotal ?? 0;

  const availableAgents = useMemo(() => {
    const base = tier === "all" ? allItems : allItems.filter((i) => i.tier === tier);
    return Array.from(new Set(base.map((i) => i.agent))).sort();
  }, [allItems, tier]);

  const availableAbilities = useMemo(() => {
    const base = allItems.filter(
      (i) => (tier === "all" || i.tier === tier) && (agent === "all" || i.agent === agent)
    );
    return Array.from(new Set(base.map((i) => i.ability))).sort();
  }, [allItems, tier, agent]);

  const filteredItems = useMemo(
    () => filterUtilityItems(allItems, { tier, ability, agent }),
    [allItems, tier, ability, agent]
  );

  const heatCells = useMemo(
    () => mergeUtilityHeatCells(filteredItems, spatialMode),
    [filteredItems, spatialMode]
  );

  const vectors = useMemo(() => mergeAimVectors(filteredItems, 16), [filteredItems]);
  const weightedHz5 = useMemo(() => computeWeightedHz5Share(filteredItems), [filteredItems]);

  const accentColor = tier === "all" ? "#0284C7" : TIER_META[tier].color;
  const sideTendencies = useMemo(
    () => mapDossier.tendencies.filter((t) => t.side === side && t.kind === "utility"),
    [mapDossier.tendencies, side]
  );

  const totalFilteredCasts = filteredItems.reduce((acc, i) => acc + i.casts, 0);

  return (
    <div className="space-y-4">
      {/* Dynamic Coach Filter Bar */}
      <div className="rounded-xl border border-slate-700/60 bg-[#111827] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setTier("all");
                setAbility("all");
                setAgent("all");
              }}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                tier === "all"
                  ? "bg-sky-600 text-white shadow"
                  : "bg-slate-800/80 text-slate-300 hover:bg-slate-700"
              }`}
            >
              All Tiers ({allItems.length})
            </button>
            {TIERS.map((t) => {
              const count = allItems.filter((i) => i.tier === t).length;
              const active = tier === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTier(t);
                    setAbility("all");
                    setAgent("all");
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    active
                      ? "text-white shadow ring-1 ring-white/25"
                      : "bg-slate-800/80 text-slate-300 hover:bg-slate-700"
                  }`}
                  style={active ? { backgroundColor: TIER_META[t].color } : undefined}
                  title={TIER_META[t].description}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: active ? "#FFFFFF" : TIER_META[t].color }}
                  />
                  {TIER_META[t].short}
                  <span className="font-mono-data text-[10px] opacity-80">{count}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by agent"
              value={agent}
              onChange={(e) => {
                setAgent(e.target.value);
                setAbility("all");
              }}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
            >
              <option value="all">All Agents ({availableAgents.length})</option>
              {availableAgents.map((a) => (
                <option key={a} value={a}>
                  {a[0].toUpperCase() + a.slice(1)}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by ability"
              value={ability}
              onChange={(e) => setAbility(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
            >
              <option value="all">All Abilities ({availableAbilities.length})</option>
              {availableAbilities.map((ab) => (
                <option key={ab} value={ab}>
                  {formatAbilityName(ab)}
                </option>
              ))}
            </select>

            <div className="flex rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setSpatialMode("projected")}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                  spatialMode === "projected"
                    ? "bg-sky-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Compass className="h-3 w-3" />
                Aim-Ray Zone
              </button>
              <button
                type="button"
                onClick={() => setSpatialMode("cast")}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                  spatialMode === "cast"
                    ? "bg-sky-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Crosshair className="h-3 w-3" />
                Cast Origin
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowVectors((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                showVectors
                  ? "border-sky-500/50 bg-sky-500/15 text-sky-300"
                  : "border-slate-700 bg-slate-900 text-slate-400"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              3D Rays {showVectors ? "ON" : "OFF"}
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: Tactical Radar + Coach Insights */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <TacticalRadar
            geometry={geometry}
            heatCells={heatCells}
            accentColor={accentColor}
            mode="utility"
            vectors={vectors}
            showVectors={showVectors}
            roundsDenominator={roundsTotal}
            hz5Share={weightedHz5}
            subtitle={`${formatTeamDisplayName(team.name)} · ${side === "defender" ? "Defense" : "Attack"} · ${totalFilteredCasts.toLocaleString()} casts (${spatialMode === "projected" ? "3D Aim-Ray Projected Zone" : "Exact Caster Origin"})`}
          />
        </div>

        <div className="space-y-4 xl:col-span-5">
          {/* Evidence-Backed Tendencies + Cloud9 Anti-Strat Cards */}
          <div className="rounded-xl border border-slate-700/60 bg-[#111827] p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-slate-100">
                {team.isCloud9 ? (
                  <ShieldAlert className="h-4 w-4 text-amber-400" />
                ) : (
                  <Sparkles className="h-4 w-4 text-sky-400" />
                )}
                {team.isCloud9
                  ? "Cloud9 Self-Scout Alerts"
                  : "Top Utility Habits & Cloud9 Anti-Strats"}
              </h3>
              <span className="font-mono-data text-[11px] text-slate-400">
                {mapDossier.games} maps · {roundsTotal} rds
              </span>
            </div>

            {sideTendencies.length === 0 ? (
              <p className="text-xs text-slate-400">
                No repeated utility habit exceeded the minimum evidence threshold on this side.
              </p>
            ) : (
              <div className="space-y-2.5">
                {sideTendencies.slice(0, 3).map((t, idx) => {
                  const band = computePredictabilityBand(t.predictability);
                  return (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-700/70 bg-slate-900/70 p-3"
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="font-mono-data text-[11px] font-semibold text-sky-300">
                          {t.subject}
                        </span>
                        <span
                          className="rounded px-1.5 py-0.5 font-mono-data text-[10px] font-semibold text-white"
                          style={{ backgroundColor: band.color }}
                        >
                          {band.label} · {t.predictability.toFixed(0)}%
                        </span>
                      </div>
                      <p className="text-xs font-medium text-slate-100">{t.headline}</p>
                      <p className="mt-1 font-mono-data text-[11px] text-slate-400">{t.evidence}</p>
                      <div className="mt-2 rounded border-l-2 border-sky-500 bg-sky-950/35 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-sky-100">
                        {t.counter}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Clickable Ability Telemetry Breakdown Table */}
          <div className="rounded-xl border border-slate-700/60 bg-[#111827] p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Ability Telemetry Breakdown
              </h3>
              <span className="text-[11px] text-slate-400">Click row to isolate on radar</span>
            </div>

            <div className="max-h-[300px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[#111827] text-[10px] uppercase tracking-wider text-slate-400">
                  <tr className="border-b border-slate-700/70">
                    <th className="py-1.5 pr-2">Ability / Agent</th>
                    <th className="px-2 py-1.5">Top Sector</th>
                    <th className="px-2 py-1.5 text-right">Rounds</th>
                    <th className="pl-2 py-1.5 text-right">Habit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {filteredItems.slice(0, 18).map((item) => {
                    const isSelected = ability === item.ability && agent === item.agent;
                    const band = computePredictabilityBand(item.predictability);
                    return (
                      <tr
                        key={`${item.agent}-${item.ability}`}
                        onClick={() => {
                          if (isSelected) {
                            setAbility("all");
                            setAgent("all");
                          } else {
                            setAbility(item.ability);
                            setAgent(item.agent);
                          }
                        }}
                        className={`cursor-pointer transition hover:bg-slate-800/70 ${
                          isSelected ? "bg-sky-950/50" : ""
                        }`}
                      >
                        <td className="py-2 pr-2">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: TIER_META[item.tier].color }}
                            />
                            <span className="font-medium text-slate-100">
                              {formatAbilityName(item.ability)}
                            </span>
                          </div>
                          <div className="pl-3.5 text-[10px] capitalize text-slate-400">
                            {item.agent} · {item.casts} casts · {item.hz5Share.toFixed(0)}% 5Hz
                          </div>
                        </td>
                        <td className="px-2 py-2 text-slate-300">
                          <div>{item.topSector.sector}</div>
                          <div className="font-mono-data text-[10px] text-slate-400">
                            {item.topSector.rounds}/{item.topSector.roundsTotal} rds ({item.topSector.pct}%)
                          </div>
                        </td>
                        <td className="px-2 py-2 text-right font-mono-data text-slate-200">
                          {item.roundsUsed}/{item.roundsTotal}
                          <div className="text-[10px] text-slate-400">{item.useRate}%</div>
                        </td>
                        <td className="pl-2 py-2 text-right">
                          <span
                            className="inline-block rounded px-1.5 py-0.5 font-mono-data text-[10px] font-semibold text-white"
                            style={{ backgroundColor: band.color }}
                          >
                            {item.predictability.toFixed(0)}%
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
