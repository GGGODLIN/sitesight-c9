export type AbilityTier = "placeable" | "recon" | "smoke" | "stall" | "flash";
export type Side = "defender" | "attacker";
export type TrackedWeapon = "operator" | "outlaw" | "odin";
export type ClockWindow = "setup" | "0-20s" | "20-40s" | "40s+";
export type WindowSelection = "all" | ClockWindow;
export type SpatialMode = "projected" | "cast";

export interface TeamIndexEntry {
  teamId: string;
  name: string;
  circuit: string;
  isCloud9: boolean;
  gamesPlayed: number;
  roundsPlayed: number;
  totalCasts: number;
  operatorRounds: number;
  avgPlaceablePredictability: number;
  maps: string[];
}

export interface CalibratedThrowEntry {
  medianCm: number;
  nSamples: number;
  source: string;
}

export interface ScoutingIndex {
  schemaVersion: string;
  generatedNote: string;
  summary: {
    seriesProcessed: number;
    validMaps: number;
    teamsIndexed: number;
    totalAbilityCasts: number;
    totalOperatorRounds: number;
  };
  calibratedThrowDistances: Record<string, CalibratedThrowEntry>;
  teams: TeamIndexEntry[];
  maps: string[];
}

export interface MapSite {
  label: string;
  x: number;
  y: number;
  plants: number;
}

export interface MapGeometry {
  name: string;
  displayName: string;
  siteCount: number;
  bounds: {
    min: { x: number; y: number };
    max: { x: number; y: number };
  };
  floorGridSize: number;
  heatGridSize: number;
  /** [gx, gy, normalizedDensity] */
  floorCells: [number, number, number][];
  sites: MapSite[];
  spawns: {
    defender: [number, number] | null;
    attacker: [number, number] | null;
  };
  totalPlants: number;
}

export type MapsCatalog = Record<string, MapGeometry>;

/** [gx, gy, count, uniqueRounds] */
export type HeatBin = [number, number, number, number];

/** [cx, cy, px, py, count, uniqueRounds, sector] */
export type AimVector = [number, number, number, number, number, number, string];

export interface UtilityItem {
  ability: string;
  tier: AbilityTier;
  agent: string;
  casts: number;
  roundsUsed: number;
  roundsTotal: number;
  useRate: number;
  hz5Share: number;
  gapSnapped: number;
  entropy: number;
  predictability: number;
  topSector: {
    sector: string;
    rounds: number;
    roundsTotal: number;
    pct: number;
    x: number;
    y: number;
  };
  castCells: HeatBin[];
  projCells: HeatBin[];
  vectors: AimVector[];
}

export interface UtilitySideSlice {
  roundsTotal: number;
  items: UtilityItem[];
}

export interface WeaponHolder {
  player: string;
  agent: string;
  roundsHeld: number;
  sharePct: number;
  kills: number;
  deaths: number;
  firstKills: number;
  firstDeaths: number;
}

export interface WeaponHandoff {
  from: string;
  to: string;
  count: number;
}

/** [sx, sy, tx, ty, killed(0|1)] */
export type SniperSightline = [number, number, number, number, number];

export interface WeaponWindowStats {
  events: number;
  roundsActive: number;
  kills: number;
  deaths: number;
  firstKills: number;
  firstDeaths: number;
  /** [gx, gy, count] */
  heatCells: [number, number, number][];
  sightlines: SniperSightline[];
  topSector: {
    sector: string;
    count: number;
    sharePct: number;
  } | null;
}

export interface WeaponSideProfile {
  roundsTotal: number;
  roundsHeld: number;
  buyRate: number;
  medianTeamLoadout: number;
  p25TeamLoadout: number;
  holders: WeaponHolder[];
  handoffCount: number;
  handoffs: WeaponHandoff[];
  earlyActivePct: number;
  midActivePct: number;
  windows: Record<ClockWindow, WeaponWindowStats>;
}

export interface TacticalTendency {
  kind: "utility" | "weapon";
  side: Side;
  tier: string;
  subject: string;
  sector: string;
  headline: string;
  evidence: string;
  predictability: number;
  counter: string;
}

export interface TeamMapDossier {
  map: string;
  games: number;
  wins: number;
  losses: number;
  winRate: number;
  roundsDef: number;
  roundsAtk: number;
  totalCasts: number;
  hz5Share: number;
  gapSnappedCount: number;
  utility: Partial<Record<Side, UtilitySideSlice>>;
  weapons: Record<TrackedWeapon, Partial<Record<Side, WeaponSideProfile>>>;
  tendencies: TacticalTendency[];
}

export interface TeamDossier {
  teamId: string;
  name: string;
  circuit: string;
  isCloud9: boolean;
  gamesPlayed: number;
  roundsPlayed: number;
  totalCasts: number;
  operatorRounds: number;
  avgPlaceablePredictability: number;
  events: string[];
  mapOrder: string[];
  maps: Record<string, TeamMapDossier>;
}
