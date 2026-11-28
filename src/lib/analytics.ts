import type {
  AbilityTier,
  AimVector,
  ClockWindow,
  Side,
  SniperSightline,
  SpatialMode,
  TeamDossier,
  TeamMapDossier,
  TrackedWeapon,
  UtilityItem,
  WeaponSideProfile,
  WindowSelection,
} from "../types/scouting";

export const TIER_META: Record<
  AbilityTier,
  { label: string; short: string; color: string; description: string }
> = {
  placeable: {
    label: "Placeable Utility",
    short: "Placeable",
    color: "#0284C7",
    description: "Sentinel traps, turrets, walls & static anchors (Priority 1)",
  },
  recon: {
    label: "Recon & Info",
    short: "Recon",
    color: "#C27803",
    description: "Darts, haunts, knives & info drones",
  },
  smoke: {
    label: "Smokes & Vision",
    short: "Smokes",
    color: "#0D9488",
    description: "Controller orbs, walls & vision denial",
  },
  stall: {
    label: "Reactive Stall",
    short: "Stall",
    color: "#F43F5E",
    description: "Mollies, swarms & choke-delay ordnance",
  },
  flash: {
    label: "Flashes & Exec",
    short: "Flash/Exec",
    color: "#A855F7",
    description: "Blinds, stuns & entry-mobility bursts",
  },
};

export const WINDOW_META: Record<
  WindowSelection,
  { label: string; short: string; color: string; hint: string }
> = {
  all: {
    label: "All Live Windows",
    short: "All Live",
    color: "#0284C7",
    hint: "Combined 0–20s, 20–40s & 40s+ live-round engagements",
  },
  setup: {
    label: "Freezetime Setup",
    short: "Setup (0s)",
    color: "#64748B",
    hint: "Round-start site anchor at freeze-time end",
  },
  "0-20s": {
    label: "0–20s Early Aggressive",
    short: "0–20s",
    color: "#C27803",
    hint: "Opening picks, forward peeks & early barriers",
  },
  "20-40s": {
    label: "20–40s Mid-Round Hold",
    short: "20–40s",
    color: "#0D9488",
    hint: "Mid-round anchors, rotations & secondary holds",
  },
  "40s+": {
    label: "40s+ Late / Retake",
    short: "40s+",
    color: "#A855F7",
    hint: "Post-plant retakes, clutches & late-round lines",
  },
};

export interface UtilityFilter {
  tier: AbilityTier | "all";
  ability: string;
  agent: string;
}

export interface MergedHeatCell {
  gx: number;
  gy: number;
  count: number;
  uniqueRounds: number;
  intensity: number;
}

export interface MergedVector {
  cx: number;
  cy: number;
  px: number;
  py: number;
  count: number;
  uniqueRounds: number;
  sector: string;
  ability: string;
  tier: AbilityTier;
}

export function formatAbilityName(raw: string): string {
  return raw
    .split("-")
    .map((part) => (part.length > 0 ? part[0].toUpperCase() + part.slice(1) : ""))
    .join(" ");
}

export function formatTeamDisplayName(raw: string): string {
  return raw.replace(/\s*\(\d+\)$/, "").trim();
}

export function filterUtilityItems(items: UtilityItem[], filter: UtilityFilter): UtilityItem[] {
  return items.filter((item) => {
    if (filter.tier !== "all" && item.tier !== filter.tier) return false;
    if (filter.ability !== "all" && item.ability !== filter.ability) return false;
    if (filter.agent !== "all" && item.agent !== filter.agent) return false;
    return true;
  });
}

export function mergeUtilityHeatCells(items: UtilityItem[], mode: SpatialMode): MergedHeatCell[] {
  const map = new Map<string, { gx: number; gy: number; count: number; uniqueRounds: number }>();
  for (const item of items) {
    const cells = mode === "projected" ? item.projCells : item.castCells;
    for (const [gx, gy, count, uniqueRounds] of cells) {
      const key = `${gx}:${gy}`;
      const existing = map.get(key);
      if (existing) {
        existing.count += count;
        existing.uniqueRounds = Math.max(existing.uniqueRounds, uniqueRounds);
      } else {
        map.set(key, { gx, gy, count, uniqueRounds });
      }
    }
  }
  const values = Array.from(map.values());
  if (values.length === 0) return [];
  const maxCount = Math.max(...values.map((v) => v.count), 1);
  return values
    .map((v) => ({
      ...v,
      intensity: Math.min(1, Math.max(0, v.count / maxCount)),
    }))
    .sort((a, b) => b.count - a.count);
}

export function mergeAimVectors(items: UtilityItem[], limit = 16): MergedVector[] {
  const vectors: MergedVector[] = [];
  for (const item of items) {
    for (const v of item.vectors as AimVector[]) {
      vectors.push({
        cx: v[0],
        cy: v[1],
        px: v[2],
        py: v[3],
        count: v[4],
        uniqueRounds: v[5],
        sector: v[6],
        ability: item.ability,
        tier: item.tier,
      });
    }
  }
  return vectors.sort((a, b) => b.count - a.count).slice(0, limit);
}

export interface AggregatedWeaponView {
  events: number;
  roundsActive: number;
  kills: number;
  deaths: number;
  firstKills: number;
  firstDeaths: number;
  openingDuelWinRate: number | null;
  heatCells: MergedHeatCell[];
  sightlines: SniperSightline[];
  topSector: { sector: string; count: number; sharePct: number } | null;
}

const LIVE_WINDOWS: ClockWindow[] = ["0-20s", "20-40s", "40s+"];

export function aggregateWeaponWindow(
  profile: WeaponSideProfile | undefined,
  selection: WindowSelection
): AggregatedWeaponView {
  if (!profile) {
    return {
      events: 0,
      roundsActive: 0,
      kills: 0,
      deaths: 0,
      firstKills: 0,
      firstDeaths: 0,
      openingDuelWinRate: null,
      heatCells: [],
      sightlines: [],
      topSector: null,
    };
  }

  const keys: ClockWindow[] = selection === "all" ? LIVE_WINDOWS : [selection];
  let events = 0;
  let roundsActive = 0;
  let kills = 0;
  let deaths = 0;
  let firstKills = 0;
  let firstDeaths = 0;
  const binMap = new Map<string, { gx: number; gy: number; count: number }>();
  const sightlines: SniperSightline[] = [];
  const sectorMap = new Map<string, number>();

  for (const k of keys) {
    const w = profile.windows[k];
    if (!w) continue;
    events += w.events;
    roundsActive = selection === "all" ? Math.min(profile.roundsHeld, Math.max(roundsActive, w.roundsActive)) : w.roundsActive;
    kills += w.kills;
    deaths += w.deaths;
    firstKills += w.firstKills;
    firstDeaths += w.firstDeaths;
    for (const [gx, gy, cnt] of w.heatCells) {
      const key = `${gx}:${gy}`;
      const prev = binMap.get(key);
      if (prev) prev.count += cnt;
      else binMap.set(key, { gx, gy, count: cnt });
    }
    for (const sl of w.sightlines) {
      if (sightlines.length < 36) sightlines.push(sl);
    }
    if (w.topSector) {
      sectorMap.set(w.topSector.sector, (sectorMap.get(w.topSector.sector) ?? 0) + w.topSector.count);
    }
  }

  const bins = Array.from(binMap.values());
  const maxBin = Math.max(...bins.map((b) => b.count), 1);
  const heatCells: MergedHeatCell[] = bins
    .map((b) => ({
      gx: b.gx,
      gy: b.gy,
      count: b.count,
      uniqueRounds: b.count,
      intensity: Math.min(1, b.count / maxBin),
    }))
    .sort((a, b) => b.count - a.count);

  const fkTotal = firstKills + firstDeaths;
  const openingDuelWinRate = fkTotal > 0 ? Math.round((1000 * firstKills) / fkTotal) / 10 : null;

  let topSector: { sector: string; count: number; sharePct: number } | null = null;
  if (selection !== "all") {
    topSector = profile.windows[selection]?.topSector ?? null;
  } else if (sectorMap.size > 0) {
    const [bestSec, bestCnt] = Array.from(sectorMap.entries()).sort((a, b) => b[1] - a[1])[0];
    topSector = {
      sector: bestSec,
      count: bestCnt,
      sharePct: events > 0 ? Math.round((1000 * bestCnt) / events) / 10 : 0,
    };
  }

  return {
    events,
    roundsActive,
    kills,
    deaths,
    firstKills,
    firstDeaths,
    openingDuelWinRate,
    heatCells,
    sightlines,
    topSector,
  };
}

export function computePredictabilityBand(score: number): {
  label: "High Habit" | "Moderate" | "Adaptive";
  color: string;
} {
  if (score >= 55) return { label: "High Habit", color: "#F43F5E" };
  if (score >= 30) return { label: "Moderate", color: "#C27803" };
  return { label: "Adaptive", color: "#0D9488" };
}

export function computeWeightedHz5Share(items: UtilityItem[]): number {
  const total = items.reduce((acc, it) => acc + it.casts, 0);
  if (total === 0) return 0;
  const hz5Weighted = items.reduce((acc, it) => acc + it.casts * it.hz5Share, 0);
  return Math.round((hz5Weighted / total) * 10) / 10;
}

export function buildCoachBriefMarkdown(
  team: TeamDossier,
  mapDossier: TeamMapDossier,
  side: Side,
  weapon: TrackedWeapon = "operator"
): string {
  const lines: string[] = [];
  const displayName = formatTeamDisplayName(team.name);
  const mapTitle = mapDossier.map[0].toUpperCase() + mapDossier.map.slice(1);
  const sideTitle = side === "defender" ? "Defense" : "Attack";
  const sideRounds = side === "defender" ? mapDossier.roundsDef : mapDossier.roundsAtk;

  lines.push(`# Cloud9 Pre-Match Scouting Brief — ${displayName} on ${mapTitle} (${sideTitle})`);
  lines.push("");
  lines.push(
    `- **Circuit:** ${team.circuit} | **Sample:** ${mapDossier.games} maps (${mapDossier.wins}W–${mapDossier.losses}L, ${mapDossier.winRate}% WR) · ${sideRounds} ${sideTitle.toLowerCase()} rounds`
  );
  lines.push(
    `- **Telemetry Quality:** ${mapDossier.totalCasts.toLocaleString()} ability casts · ${mapDossier.hz5Share}% 5 Hz spatial precision (${mapDossier.gapSnappedCount} gap-snapped casts)`
  );
  lines.push("");

  lines.push("## 1. Top Recurring Utility & Anti-Strat Counters");
  const sideTendencies = mapDossier.tendencies.filter((t) => t.side === side);
  if (sideTendencies.length === 0) {
    lines.push("- No high-frequency tendencies cleared the minimum sample threshold on this side.");
  } else {
    for (const t of sideTendencies) {
      lines.push(`- **${t.headline}** (${t.evidence})`);
      lines.push(`  - *Action:* ${t.counter}`);
    }
  }
  lines.push("");

  const opProfile = mapDossier.weapons[weapon]?.[side];
  lines.push(`## 2. ${weapon[0].toUpperCase() + weapon.slice(1)} Tendency Profile`);
  if (!opProfile || opProfile.roundsHeld === 0) {
    lines.push(`- ${displayName} did not field ${weapon} on ${mapTitle} ${sideTitle} in this sample.`);
  } else {
    lines.push(
      `- **Buy Rate:** ${opProfile.roundsHeld}/${opProfile.roundsTotal} rounds (${opProfile.buyRate}%) · Median Team Loadout: $${opProfile.medianTeamLoadout.toLocaleString()}`
    );
    lines.push(
      `- **Round-Clock Shift:** ${opProfile.earlyActivePct}% active in **0–20s (Early)** vs ${opProfile.midActivePct}% in **20–40s (Mid-Round)**`
    );
    if (opProfile.holders.length > 0) {
      const h = opProfile.holders[0];
      lines.push(
        `- **Primary Holder:** ${h.player} (${h.agent}) — ${h.roundsHeld} rounds (${h.sharePct}% share), ${h.kills}K/${h.deaths}D, First Kills/Deaths ${h.firstKills}/${h.firstDeaths}`
      );
    }
    if (opProfile.handoffCount > 0) {
      lines.push(
        `- **Mid-Round Handoffs:** ${opProfile.handoffCount} detected transfers (${opProfile.handoffs
          .slice(0, 3)
          .map((x) => `${x.from} → ${x.to} ×${x.count}`)
          .join(", ")})`
      );
    }
  }

  lines.push("");
  lines.push("*Generated offline by SiteSight (GRID Esports Telemetry + 3D Ability Spatial Supplements).*");
  return lines.join("\n");
}
