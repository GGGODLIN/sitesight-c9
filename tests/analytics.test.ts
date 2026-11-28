import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  aggregateWeaponWindow,
  buildCoachBriefMarkdown,
  computePredictabilityBand,
  computeWeightedHz5Share,
  filterUtilityItems,
  formatAbilityName,
  formatTeamDisplayName,
  mergeAimVectors,
  mergeUtilityHeatCells,
} from "../src/lib/analytics";
import type {
  AbilityTier,
  TeamDossier,
  TeamMapDossier,
  UtilityItem,
  WeaponSideProfile,
} from "../src/types/scouting";

const sampleUtilityItem = (overrides: Partial<UtilityItem> = {}): UtilityItem => ({
  ability: "trapwire",
  tier: "placeable",
  agent: "cypher",
  casts: 20,
  roundsUsed: 15,
  roundsTotal: 30,
  useRate: 50,
  hz5Share: 80,
  gapSnapped: 1,
  entropy: 0.35,
  predictability: 65,
  topSector: { sector: "Site A Zone", rounds: 12, roundsTotal: 30, pct: 40, x: 0.25, y: 0.3 },
  castCells: [
    [10, 12, 12, 10],
    [11, 12, 8, 5],
  ],
  projCells: [
    [10, 13, 14, 11],
    [11, 13, 6, 4],
  ],
  vectors: [[0.2, 0.25, 0.22, 0.29, 10, 8, "Site A Zone"]],
  ...overrides,
});

const sampleWeaponProfile = (): WeaponSideProfile => ({
  roundsTotal: 100,
  roundsHeld: 24,
  buyRate: 24,
  medianTeamLoadout: 29500,
  p25TeamLoadout: 26800,
  holders: [
    {
      player: "JAWGEMO",
      agent: "yoru",
      roundsHeld: 20,
      sharePct: 83.3,
      kills: 16,
      deaths: 10,
      firstKills: 8,
      firstDeaths: 2,
    },
  ],
  handoffCount: 2,
  handoffs: [{ from: "JAWGEMO", to: "leaf", count: 2 }],
  earlyActivePct: 70.8,
  midActivePct: 45.8,
  windows: {
    setup: {
      events: 24,
      roundsActive: 24,
      kills: 0,
      deaths: 0,
      firstKills: 0,
      firstDeaths: 0,
      heatCells: [[12, 12, 15]],
      sightlines: [],
      topSector: { sector: "Site C Zone", count: 15, sharePct: 62.5 },
    },
    "0-20s": {
      events: 22,
      roundsActive: 17,
      kills: 7,
      deaths: 3,
      firstKills: 6,
      firstDeaths: 2,
      heatCells: [[14, 15, 11]],
      sightlines: [[0.25, 0.3, 0.45, 0.5, 1]],
      topSector: { sector: "Site A Zone", count: 12, sharePct: 54.5 },
    },
    "20-40s": {
      events: 16,
      roundsActive: 11,
      kills: 5,
      deaths: 2,
      firstKills: 2,
      firstDeaths: 0,
      heatCells: [[20, 22, 9]],
      sightlines: [[0.4, 0.4, 0.55, 0.6, 0]],
      topSector: { sector: "Site C Zone", count: 9, sharePct: 56.3 },
    },
    "40s+": {
      events: 14,
      roundsActive: 9,
      kills: 4,
      deaths: 5,
      firstKills: 0,
      firstDeaths: 0,
      heatCells: [[20, 22, 6]],
      sightlines: [],
      topSector: { sector: "Site C Zone", count: 6, sharePct: 42.9 },
    },
  },
});

describe("SiteSight pure scouting analytics", () => {
  it("formats ability and team names cleanly", () => {
    expect(formatAbilityName("toxic-screen")).toBe("Toxic Screen");
    expect(formatTeamDisplayName("MIBR (1)")).toBe("MIBR");
    expect(formatTeamDisplayName("Cloud9 GC")).toBe("Cloud9 GC");
  });

  it("filters utility items deterministically across tier, ability, and agent", () => {
    const items = [
      sampleUtilityItem({ ability: "trapwire", tier: "placeable", agent: "cypher" }),
      sampleUtilityItem({ ability: "recon-bolt", tier: "recon", agent: "sova" }),
      sampleUtilityItem({ ability: "alarmbot", tier: "placeable", agent: "killjoy" }),
    ];
    expect(filterUtilityItems(items, { tier: "placeable", ability: "all", agent: "all" })).toHaveLength(2);
    expect(filterUtilityItems(items, { tier: "all", ability: "recon-bolt", agent: "all" })).toHaveLength(1);
    expect(filterUtilityItems(items, { tier: "placeable", ability: "all", agent: "killjoy" })[0].ability).toBe("alarmbot");
  });

  it("merges cast vs projected heat cells and keeps intensity in [0, 1]", () => {
    const items = [sampleUtilityItem(), sampleUtilityItem({ ability: "spycam", projCells: [[10, 13, 6, 4]] })];
    const proj = mergeUtilityHeatCells(items, "projected");
    expect(proj[0].gx).toBe(10);
    expect(proj[0].gy).toBe(13);
    expect(proj[0].count).toBe(20);
    expect(proj[0].intensity).toBe(1);
    expect(proj.every((c) => c.intensity >= 0 && c.intensity <= 1)).toBe(true);

    const vecs = mergeAimVectors(items, 5);
    expect(vecs).toHaveLength(2);
    expect(vecs[0].ability).toBe("trapwire");
  });

  it("aggregates Operator live windows strictly excluding freeze-time setup from 'all'", () => {
    const profile = sampleWeaponProfile();
    const allLive = aggregateWeaponWindow(profile, "all");
    const early = aggregateWeaponWindow(profile, "0-20s");
    const mid = aggregateWeaponWindow(profile, "20-40s");
    const late = aggregateWeaponWindow(profile, "40s+");

    // Live total events MUST equal sum of 0-20s + 20-40s + 40s+ (NEVER inflated by setup!)
    expect(allLive.events).toBe(early.events + mid.events + late.events);
    expect(allLive.kills).toBe(early.kills + mid.kills + late.kills);
    expect(allLive.deaths).toBe(early.deaths + mid.deaths + late.deaths);
    expect(allLive.firstKills).toBe(8);
    expect(allLive.firstDeaths).toBe(2);
    expect(allLive.openingDuelWinRate).toBe(80);
  });

  it("computes predictability bands and weighted 5Hz share accurately", () => {
    expect(computePredictabilityBand(72).label).toBe("High Habit");
    expect(computePredictabilityBand(42).label).toBe("Moderate");
    expect(computePredictabilityBand(20).label).toBe("Adaptive");
    expect(
      computeWeightedHz5Share([
        sampleUtilityItem({ casts: 10, hz5Share: 100 }),
        sampleUtilityItem({ casts: 30, hz5Share: 20 }),
      ])
    ).toBe(40);
  });

  it("exports markdown brief with real evidence and anti-strat citations", () => {
    const mapDossier: TeamMapDossier = {
      map: "lotus",
      games: 12,
      wins: 8,
      losses: 4,
      winRate: 66.7,
      roundsDef: 100,
      roundsAtk: 90,
      totalCasts: 1200,
      hz5Share: 52.3,
      gapSnappedCount: 14,
      utility: { defender: { roundsTotal: 100, items: [sampleUtilityItem()] } },
      weapons: {
        operator: { defender: sampleWeaponProfile() },
        outlaw: {},
        odin: {},
      },
      tendencies: [
        {
          kind: "utility",
          side: "defender",
          tier: "placeable",
          subject: "Cypher · trapwire",
          sector: "Site A Zone",
          headline: "G2 Esports (defender) uses trapwire at Site A Zone in 40/100 rounds (40%)",
          evidence: "40/100 defender rounds · 12 maps · 52% 5 Hz",
          predictability: 65,
          counter: "Cloud9 Anti-Strat: Pre-clear Site A Zone before executing.",
        },
      ],
    };
    const team: TeamDossier = {
      teamId: "96",
      name: "G2 Esports",
      circuit: "VCT Americas",
      isCloud9: false,
      gamesPlayed: 72,
      roundsPlayed: 1500,
      totalCasts: 26000,
      operatorRounds: 284,
      avgPlaceablePredictability: 22.7,
      events: ["VCT Americas - Stage 1 2025"],
      mapOrder: ["lotus"],
      maps: { lotus: mapDossier },
    };
    const md = buildCoachBriefMarkdown(team, mapDossier, "defender", "operator");
    expect(md).toContain("G2 Esports on Lotus (Defense)");
    expect(md).toContain("24/100 rounds (24%)");
    expect(md).toContain("70.8% active in **0–20s (Early)** vs 45.8% in **20–40s (Mid-Round)**");
    expect(md).toContain("Cloud9 Anti-Strat");
  });

  // Property-based invariant checks (fast-check)
  it("PBT: merged heat intensities are always bounded in [0, 1] and monotonic descending", () => {
    const tierArb = fc.constantFrom<AbilityTier>("placeable", "recon", "smoke", "stall", "flash");
    const cellArb = fc.tuple(
      fc.integer({ min: 0, max: 47 }),
      fc.integer({ min: 0, max: 47 }),
      fc.integer({ min: 1, max: 500 }),
      fc.integer({ min: 1, max: 100 })
    );
    const itemArb = fc.record({
      ability: fc.string({ minLength: 2, maxLength: 14 }),
      tier: tierArb,
      agent: fc.string({ minLength: 2, maxLength: 10 }),
      casts: fc.integer({ min: 1, max: 200 }),
      hz5Share: fc.double({ min: 0, max: 100, noNaN: true }),
      cells: fc.array(cellArb, { minLength: 0, maxLength: 12 }),
    });

    fc.assert(
      fc.property(fc.array(itemArb, { minLength: 0, maxLength: 10 }), (rawItems) => {
        const items: UtilityItem[] = rawItems.map((r) =>
          sampleUtilityItem({
            ability: r.ability,
            tier: r.tier,
            agent: r.agent,
            casts: r.casts,
            hz5Share: r.hz5Share,
            castCells: r.cells,
            projCells: r.cells,
          })
        );
        const merged = mergeUtilityHeatCells(items, "projected");
        for (let i = 0; i < merged.length; i++) {
          expect(merged[i].intensity).toBeGreaterThanOrEqual(0);
          expect(merged[i].intensity).toBeLessThanOrEqual(1);
          if (i > 0) {
            expect(merged[i - 1].count).toBeGreaterThanOrEqual(merged[i].count);
          }
        }
        const hz5 = computeWeightedHz5Share(items);
        expect(hz5).toBeGreaterThanOrEqual(0);
        expect(hz5).toBeLessThanOrEqual(100);
      })
    );
  });
});
