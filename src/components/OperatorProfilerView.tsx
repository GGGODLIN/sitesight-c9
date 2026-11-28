import React, { useMemo, useState } from "react";
import { ArrowRightLeft, Clock, Crosshair, DollarSign, Eye, ShieldAlert } from "lucide-react";
import type {
  MapGeometry,
  Side,
  TeamDossier,
  TeamMapDossier,
  TrackedWeapon,
  WindowSelection,
} from "../types/scouting";
import {
  WINDOW_META,
  aggregateWeaponWindow,
  formatTeamDisplayName,
} from "../lib/analytics";
import { TacticalRadar } from "./TacticalRadar";

interface OperatorProfilerViewProps {
  team: TeamDossier;
  mapDossier: TeamMapDossier;
  geometry: MapGeometry;
  side: Side;
}

const WEAPONS: { id: TrackedWeapon; label: string; cost: string }[] = [
  { id: "operator", label: "Operator", cost: "4,700 cr" },
  { id: "outlaw", label: "Outlaw", cost: "2,400 cr" },
  { id: "odin", label: "Odin", cost: "3,200 cr" },
];

const WINDOWS: WindowSelection[] = ["all", "setup", "0-20s", "20-40s", "40s+"];

export const OperatorProfilerView: React.FC<OperatorProfilerViewProps> = ({
  team,
  mapDossier,
  geometry,
  side,
}) => {
  const [weapon, setWeapon] = useState<TrackedWeapon>("operator");
  const [windowSel, setWindowSel] = useState<WindowSelection>("0-20s");
  const [showSightlines, setShowSightlines] = useState<boolean>(true);

  const profile = mapDossier.weapons[weapon]?.[side];
  const agg = useMemo(() => aggregateWeaponWindow(profile, windowSel), [profile, windowSel]);

  const accentColor = WINDOW_META[windowSel].color;
  const displayTeam = formatTeamDisplayName(team.name);

  const weaponTendency = useMemo(
    () => mapDossier.tendencies.find((t) => t.kind === "weapon" && t.side === side),
    [mapDossier.tendencies, side]
  );

  const liveCounterPlaybook = useMemo(() => {
    if (weaponTendency && weapon === "operator") return weaponTendency.counter;
    if (!profile || profile.roundsHeld < 2) return null;
    const primary = profile.holders[0];
    const earlySec = profile.windows["0-20s"].topSector?.sector ?? profile.windows.setup.topSector?.sector ?? "primary choke";
    const midSec = profile.windows["20-40s"].topSector?.sector ?? "site anchor";
    const holderLabel = primary ? `${primary.player} (${primary.agent})` : `${displayTeam}'s sniper`;
    if (team.isCloud9) {
      return `Self-Scout Alert: ${holderLabel} shows ${profile.earlyActivePct}% live activity in 0–20s around ${earlySec} vs ${profile.midActivePct}% in 20–40s around ${midSec} (${profile.roundsHeld}/${profile.roundsTotal} rounds). Vary early jump-peek timing to prevent pre-planned opponent smokes.`;
    }
    if (profile.earlyActivePct >= profile.midActivePct + 10) {
      return `Cloud9 Counter-${weapon[0].toUpperCase() + weapon.slice(1)}: ${holderLabel} peaks aggressively in 0–20s (${profile.earlyActivePct}% around ${earlySec} vs ${profile.midActivePct}% in 20–40s around ${midSec}). Deny opening line with early smoke or recon drone, then hit after the 20s reposition window.`;
    }
    return `Cloud9 Counter-${weapon[0].toUpperCase() + weapon.slice(1)}: ${holderLabel} anchors ${midSec} across ${profile.roundsHeld}/${profile.roundsTotal} rounds (${profile.buyRate}% buy, median team loadout $${profile.medianTeamLoadout.toLocaleString()}). Force mid-round rotation with split pressure and flash-peek primary lines.`;
  }, [weaponTendency, weapon, profile, displayTeam, team.isCloud9]);

  return (
    <div className="space-y-4">
      {/* Weapon & Round-Clock Control Strip */}
      <div className="rounded-xl border border-slate-700/60 bg-[#111827] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            {WEAPONS.map((w) => {
              const rHeld = mapDossier.weapons[w.id]?.[side]?.roundsHeld ?? 0;
              const active = weapon === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setWeapon(w.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-sky-600 text-white shadow"
                      : "bg-slate-800/80 text-slate-300 hover:bg-slate-700"
                  }`}
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  {w.label}
                  <span className="font-mono-data text-[10px] opacity-80">({rHeld} rds)</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {WINDOWS.map((w) => {
              const active = windowSel === w;
              return (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWindowSel(w)}
                  title={WINDOW_META[w].hint}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    active
                      ? "text-white shadow ring-1 ring-white/25"
                      : "bg-slate-800/80 text-slate-300 hover:bg-slate-700"
                  }`}
                  style={active ? { backgroundColor: WINDOW_META[w].color } : undefined}
                >
                  <Clock className="h-3 w-3" />
                  {WINDOW_META[w].short}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setShowSightlines((s) => !s)}
              className={`ml-1 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                showSightlines
                  ? "border-rose-500/50 bg-rose-500/15 text-rose-200"
                  : "border-slate-700 bg-slate-900 text-slate-400"
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              Sightlines {showSightlines ? "ON" : "OFF"}
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: Sniper Radar + Economy / Timing / Holders */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <TacticalRadar
            geometry={geometry}
            heatCells={agg.heatCells}
            accentColor={accentColor}
            mode="weapon"
            sightlines={agg.sightlines}
            showSightlines={showSightlines}
            roundsDenominator={profile?.roundsHeld ?? 0}
            subtitle={`${displayTeam} · ${weapon.toUpperCase()} (${side === "defender" ? "Defense" : "Attack"}) · ${WINDOW_META[windowSel].label} · ${agg.kills}K / ${agg.deaths}D`}
          />
        </div>

        <div className="space-y-4 xl:col-span-5">
          {/* KPI Strip */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-slate-700/60 bg-[#111827] p-3">
              <div className="text-[11px] text-slate-400">Buy Rate</div>
              <div className="mt-0.5 font-mono-data text-xl font-bold text-sky-400">
                {profile ? `${profile.buyRate}%` : "0%"}
              </div>
              <div className="font-mono-data text-[10px] text-slate-400">
                {profile ? `${profile.roundsHeld}/${profile.roundsTotal} rds` : "0 rounds"}
              </div>
            </div>

            <div className="rounded-xl border border-slate-700/60 bg-[#111827] p-3">
              <div className="flex items-center gap-1 text-[11px] text-slate-400">
                <DollarSign className="h-3 w-3 text-teal-400" />
                Team Loadout
              </div>
              <div className="mt-0.5 font-mono-data text-xl font-bold text-slate-100">
                {profile && profile.medianTeamLoadout > 0
                  ? `$${(profile.medianTeamLoadout / 1000).toFixed(1)}k`
                  : "—"}
              </div>
              <div className="font-mono-data text-[10px] text-slate-400">
                P25 floor: {profile && profile.p25TeamLoadout > 0 ? `$${(profile.p25TeamLoadout / 1000).toFixed(1)}k` : "—"}
              </div>
            </div>

            <div className="rounded-xl border border-slate-700/60 bg-[#111827] p-3">
              <div className="text-[11px] text-slate-400">Opening Duels</div>
              <div className="mt-0.5 font-mono-data text-xl font-bold text-amber-400">
                {agg.openingDuelWinRate !== null ? `${agg.openingDuelWinRate}%` : "—"}
              </div>
              <div className="font-mono-data text-[10px] text-slate-400">
                FK {agg.firstKills} / FD {agg.firstDeaths}
              </div>
            </div>
          </div>

          {/* 0-20s vs 20-40s Aggressive Shift Card (Direct Judge Blueprint) */}
          <div className="rounded-xl border border-slate-700/60 bg-[#111827] p-4">
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Round-Clock Aggression Split (0–20s vs 20–40s)
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Share of {weapon} rounds with live-round contacts or repositions by clock phase (excludes freeze-time spawn).
            </p>

            {profile && profile.roundsHeld > 0 ? (
              <div className="mt-3 space-y-2.5">
                {[
                  {
                    key: "0-20s" as const,
                    label: "0–20s Early Aggressive",
                    pct: profile.earlyActivePct,
                    w: profile.windows["0-20s"],
                    color: "#C27803",
                  },
                  {
                    key: "20-40s" as const,
                    label: "20–40s Mid-Round Hold",
                    pct: profile.midActivePct,
                    w: profile.windows["20-40s"],
                    color: "#0D9488",
                  },
                  {
                    key: "40s+" as const,
                    label: "40s+ Late / Retake",
                    pct: Math.min(
                      100,
                      Math.round((1000 * profile.windows["40s+"].roundsActive) / Math.max(profile.roundsHeld, 1)) / 10
                    ),
                    w: profile.windows["40s+"],
                    color: "#A855F7",
                  },
                ].map((row) => (
                  <div
                    key={row.key}
                    onClick={() => setWindowSel(row.key)}
                    className="cursor-pointer rounded-lg border border-slate-800 bg-slate-900/60 p-2.5 transition hover:border-slate-600"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-200">{row.label}</span>
                      <span className="font-mono-data text-slate-200">
                        <strong>{row.pct}%</strong> · {row.w.topSector?.sector ?? "No contacts"} · FK{" "}
                        {row.w.firstKills}/{row.w.firstDeaths}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${Math.min(100, row.pct)}%`, backgroundColor: row.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xs text-slate-400">
                No {weapon} rounds recorded for {displayTeam} on {geometry.displayName} ({side}).
              </p>
            )}

            {liveCounterPlaybook && (
              <div className="mt-3 rounded-lg border-l-2 border-amber-500 bg-amber-950/30 p-2.5 text-xs text-amber-100">
                <div className="mb-1 flex items-center gap-1.5 font-semibold text-amber-300">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {team.isCloud9 ? "Self-Scout Counter-Op Risk" : "Cloud9 Counter-Op Playbook"}
                </div>
                {liveCounterPlaybook}
              </div>
            )}
          </div>

          {/* Primary Holders & Mid-Round Handoff Matrix */}
          <div className="rounded-xl border border-slate-700/60 bg-[#111827] p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Holders &amp; Mid-Round Weapon Shifts
              </h3>
              <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 font-mono-data text-[10px] text-slate-300">
                <ArrowRightLeft className="h-3 w-3 text-sky-400" />
                {profile?.handoffCount ?? 0} handoffs
              </span>
            </div>

            {profile && profile.holders.length > 0 ? (
              <div className="space-y-2">
                {profile.holders.slice(0, 5).map((h, idx) => (
                  <div
                    key={`${h.player}-${h.agent}-${idx}`}
                    className="flex items-center justify-between rounded-lg bg-slate-900/70 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-100">{h.player}</span>
                      <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] capitalize text-sky-300">
                        {h.agent}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 font-mono-data text-[11px]">
                      <span className="text-slate-300">
                        {h.roundsHeld} rds ({h.sharePct}%)
                      </span>
                      <span className="text-teal-400">{h.kills}K</span>
                      <span className="text-rose-400">{h.deaths}D</span>
                      <span className="text-amber-300">
                        FK {h.firstKills}/{h.firstDeaths}
                      </span>
                    </div>
                  </div>
                ))}

                {profile.handoffs.length > 0 && (
                  <div className="mt-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-[11px] text-slate-300">
                    <span className="font-semibold text-slate-200">Detected Handoffs / Pickups: </span>
                    {profile.handoffs
                      .slice(0, 4)
                      .map((x) => `${x.from} → ${x.to} (×${x.count})`)
                      .join(" · ")}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-400">No weapon holders recorded on this map &amp; side.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
