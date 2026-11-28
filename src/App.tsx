import React, { useEffect, useMemo, useState } from "react";
import { BookOpen, Crosshair, Radar, Shield, Swords } from "lucide-react";
import type { MapsCatalog, ScoutingIndex, Side, TeamDossier } from "./types/scouting";
import { formatTeamDisplayName } from "./lib/analytics";
import { UtilityLabView } from "./components/UtilityLabView";
import { OperatorProfilerView } from "./components/OperatorProfilerView";
import { MatchPrepView } from "./components/MatchPrepView";
import { MethodologyModal } from "./components/MethodologyModal";

type ActiveTab = "utility" | "operator" | "prep";

export const App: React.FC = () => {
  const [index, setIndex] = useState<ScoutingIndex | null>(null);
  const [mapsCatalog, setMapsCatalog] = useState<MapsCatalog | null>(null);
  const [teamCache, setTeamCache] = useState<Record<string, TeamDossier>>({});
  const [selectedTeamId, setSelectedTeamId] = useState<string>("96"); // G2 Esports default opponent (rich Op + Utility)
  const [selectedMap, setSelectedMap] = useState<string>("lotus");
  const [side, setSide] = useState<Side>("defender");
  const [activeTab, setActiveTab] = useState<ActiveTab>("utility");
  const [showMethod, setShowMethod] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/data/index.json").then((r) => r.json()),
      fetch("/data/maps.json").then((r) => r.json()),
    ])
      .then(([idx, maps]: [ScoutingIndex, MapsCatalog]) => {
        setIndex(idx);
        setMapsCatalog(maps);
        // Default to G2 Esports if present, else first non-C9 team
        const preferred =
          idx.teams.find((t) => t.teamId === "96") ??
          idx.teams.find((t) => !t.isCloud9) ??
          idx.teams[0];
        if (preferred) {
          setSelectedTeamId(preferred.teamId);
          if (preferred.maps.length > 0) setSelectedMap(preferred.maps[0]);
        }
      })
      .catch((err) => setError(`Failed to load scouting index: ${String(err)}`));
  }, []);

  // Load selected team dossier + matching Cloud9 baseline (79 for VCT, 3429 for GC)
  const matchingC9Id = useMemo(() => {
    const entry = index?.teams.find((t) => t.teamId === selectedTeamId);
    return entry?.circuit === "Game Changers NA" ? "3429" : "79";
  }, [index, selectedTeamId]);

  useEffect(() => {
    const needed = [selectedTeamId, matchingC9Id].filter((id) => id && !teamCache[id]);
    if (needed.length === 0) return;

    Promise.all(
      needed.map((id) =>
        fetch(`/data/teams/${id}.json`)
          .then((r) => {
            if (!r.ok) throw new Error(`HTTP ${r.status} for team ${id}`);
            return r.json();
          })
          .then((doc: TeamDossier) => [id, doc] as const)
      )
    )
      .then((entries) => {
        setTeamCache((prev) => {
          const next = { ...prev };
          for (const [id, doc] of entries) next[id] = doc;
          return next;
        });
      })
      .catch((err) => setError(`Failed to load team dossier: ${String(err)}`));
  }, [selectedTeamId, matchingC9Id, teamCache]);

  const currentTeam = teamCache[selectedTeamId] ?? null;
  const cloud9Team = teamCache[matchingC9Id] ?? null;

  // Ensure selectedMap always exists for currentTeam
  useEffect(() => {
    if (!currentTeam) return;
    if (!currentTeam.maps[selectedMap] && currentTeam.mapOrder.length > 0) {
      setSelectedMap(currentTeam.mapOrder[0]);
    }
  }, [currentTeam, selectedMap]);

  const currentMapDossier = currentTeam?.maps[selectedMap] ?? null;
  const currentGeometry = mapsCatalog?.[selectedMap] ?? null;

  const groupedTeams = useMemo(() => {
    if (!index) return [];
    const groups: { label: string; teams: typeof index.teams }[] = [
      { label: "Cloud9 Self-Scout", teams: index.teams.filter((t) => t.isCloud9) },
      {
        label: "VCT Americas Opponents",
        teams: index.teams.filter((t) => !t.isCloud9 && t.circuit === "VCT Americas"),
      },
      {
        label: "Game Changers NA Opponents",
        teams: index.teams.filter((t) => !t.isCloud9 && t.circuit === "Game Changers NA"),
      },
      {
        label: "VALORANT Masters Opponents",
        teams: index.teams.filter((t) => !t.isCloud9 && t.circuit === "VALORANT Masters"),
      },
    ];
    return groups.filter((g) => g.teams.length > 0);
  }, [index]);

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md rounded-xl border border-rose-500/40 bg-rose-950/30 p-5 text-sm text-rose-200">
          {error}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#090E1A] text-slate-100">
      {/* Top Command Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#090E1A]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15 ring-1 ring-sky-400/40">
              <Radar className="h-5 w-5 text-sky-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-base font-bold tracking-tight text-white">
                  SiteSight
                </h1>
                <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono-data text-[10px] font-semibold text-sky-300">
                  CLOUD9 × JETBRAINS
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                VALORANT &amp; GC Tactical Scouting · 3D Utility Placement &amp; Operator Profiler
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Team Picker */}
            <div className="flex items-center gap-1.5">
              <label htmlFor="team-select" className="text-[11px] font-medium text-slate-400">
                Scout Team
              </label>
              <select
                id="team-select"
                value={selectedTeamId}
                onChange={(e) => setSelectedTeamId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs font-semibold text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                {groupedTeams.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.teams.map((t) => (
                      <option key={t.teamId} value={t.teamId}>
                        {formatTeamDisplayName(t.name)} ({t.gamesPlayed} maps · {t.operatorRounds} Op rds)
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            {/* Side Switcher */}
            <div className="flex rounded-lg border border-slate-700 bg-[#111827] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setSide("defender")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  side === "defender"
                    ? "bg-teal-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                Defense
              </button>
              <button
                type="button"
                onClick={() => setSide("attacker")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  side === "attacker"
                    ? "bg-rose-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Swords className="h-3.5 w-3.5" />
                Attack
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowMethod(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-sky-500/50 hover:text-white"
            >
              <BookOpen className="h-3.5 w-3.5 text-sky-400" />
              Methodology
            </button>
          </div>
        </div>

        {/* Sub-bar: Workspace Tabs + Map Pills */}
        <div className="border-t border-slate-800/80 bg-[#0C1222]">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-2">
            <nav className="flex items-center gap-1.5" aria-label="Scouting workspaces">
              {[
                { id: "utility" as const, label: "Utility & 3D Aim-Ray Lab", icon: Radar },
                { id: "operator" as const, label: "Operator & Weapon Profiler", icon: Crosshair },
                { id: "prep" as const, label: "Cloud9 Match Prep & Self-Scout", icon: Swords },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? "bg-sky-600 text-white shadow"
                        : "text-slate-300 hover:bg-slate-800 hover:text-white"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </nav>

            {/* Map Selector Pills */}
            {currentTeam && (
              <div className="flex flex-wrap items-center gap-1">
                {currentTeam.mapOrder.slice(0, 9).map((m) => {
                  const md = currentTeam.maps[m];
                  const active = selectedMap === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSelectedMap(m)}
                      className={`rounded-md px-2 py-1 font-mono-data text-[11px] capitalize transition ${
                        active
                          ? "bg-slate-100 font-bold text-slate-950"
                          : "bg-slate-800/70 text-slate-300 hover:bg-slate-700"
                      }`}
                    >
                      {m}{" "}
                      <span className={active ? "text-slate-600" : "text-slate-500"}>
                        ({md.games})
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1440px] px-4 py-4">
        {!currentTeam || !currentMapDossier || !currentGeometry ? (
          <div className="flex h-64 items-center justify-center text-sm text-slate-400">
            Loading GRID tactical dossier...
          </div>
        ) : (
          <>
            {/* Compact Team/Map Summary Telemetry Ribbon */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#0D1426] px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-display text-sm font-bold text-white">
                  {formatTeamDisplayName(currentTeam.name)}
                </span>
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono-data text-[11px] text-sky-300">
                  {currentTeam.circuit}
                </span>
                <span className="font-mono-data text-slate-300">
                  {currentGeometry.displayName}:{" "}
                  <strong className="text-white">
                    {currentMapDossier.wins}W–{currentMapDossier.losses}L ({currentMapDossier.winRate}%)
                  </strong>
                </span>
                <span className="font-mono-data text-slate-400">
                  DEF {currentMapDossier.roundsDef} rds · ATK {currentMapDossier.roundsAtk} rds
                </span>
              </div>
              <div className="font-mono-data text-[11px] text-slate-400">
                {currentMapDossier.totalCasts.toLocaleString()} casts ·{" "}
                {currentMapDossier.gapSnappedCount} gap-snapped ·{" "}
                {index?.summary.seriesProcessed} VCT/GC series indexed
              </div>
            </div>

            {activeTab === "utility" && (
              <UtilityLabView
                team={currentTeam}
                mapDossier={currentMapDossier}
                geometry={currentGeometry}
                side={side}
              />
            )}

            {activeTab === "operator" && (
              <OperatorProfilerView
                team={currentTeam}
                mapDossier={currentMapDossier}
                geometry={currentGeometry}
                side={side}
              />
            )}

            {activeTab === "prep" && (
              <MatchPrepView
                opponent={currentTeam}
                opponentMap={currentMapDossier}
                cloud9={cloud9Team}
                side={side}
              />
            )}
          </>
        )}
      </main>

      {/* Footer */}
      <footer className="mt-8 border-t border-slate-800/80 py-4 text-center text-[11px] text-slate-500">
        SiteSight · Built with JetBrains WebStorm for Cloud9 × JetBrains: Sky&apos;s The Limit Hackathon 2026 · Match data provided by GRID (aggregated statistics only; zero raw feeds redistributed) · Not endorsed by Riot Games.
      </footer>

      {showMethod && index && (
        <MethodologyModal index={index} onClose={() => setShowMethod(false)} />
      )}
    </div>
  );
};

export default App;
