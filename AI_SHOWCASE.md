# AI-Powered Workflow Story — Building SiteSight with JetBrains WebStorm

> **Bonus Prize Entry:** Best AI-Powered Workflow Story (`Cloud9 × JetBrains: Sky's The Limit Hackathon 2026`)

## 1. Our Hybrid JetBrains WebStorm + AI Engineering Loop

Building a pro-tier VALORANT scouting platform from 1.4 GB of compressed GRID event feeds in a single sprint requires tight discipline across **two languages** (Python streaming ETL + strict TypeScript/React visualization) and **zero silent data bugs**.

We anchored the project in **JetBrains WebStorm (`2026.3.0.1`)**, using its strict TypeScript inspection profile (`.idea/inspectionProfiles/Project_Default.xml`), VCS mapping (`.idea/vcs.xml`), and shared npm Run Configurations (`.idea/runConfigurations/`) alongside an AI coding workflow:

1. **Schema-First Exploration Before Writing a Single Line of ETL**: Instead of assuming GRID JSON shapes, we streamed live envelopes from `val/events_2748746_grid.jsonl.zst` (NRG vs Cloud9) and `val-ability-supplements/README.md` to uncover three real telemetry traps upfront:
   - `gap_exceeded` records jump across rounds if linearly interpolated;
   - VCT Americas 2025 feeds run at 1 Hz (1000 ms) while Masters and Game Changers run at 5 Hz (200 ms);
   - `player-damaged-player` carries both `damageDealtSources[].source.name` and exact shooter/target coordinates — unlocking empirical throw-distance calibration (`20.0–22.2 m` across 14 abilities) and **exact Operator sniper sightlines**.
2. **Catching a Real Data Distortion Immediately**: During our first ETL verification pass on Sentinels & G2 Esports Lotus defense data, inspecting the real JSON output exposed that logging freeze-time spawn coordinates inside the `0–20s` bucket artificially inflated early Operator activity to ~100%. Splitting `Setup (0s)` from live-round `0–20s / 20–40s / 40s+` combat windows immediately revealed true tactical patterns — such as **G2 Esports' JAWGEMO (Yoru)** starting 50% at Site C, swinging aggressively into **Site A in 71.0% of 0–20s Op rounds (7 FK / 4 FD)**, and anchoring **Site C in 58.1% of 20–40s rounds (4 FK / 0 FD)**.
3. **WebStorm Strict Type Checking + Property-Based Tests**: WebStorm's `TypeScriptValidateTypes` and `TypeScriptUnresolvedReference` inspections paired with Vitest + `fast-check` property-based tests (`.idea/runConfigurations/SiteSight_Vitest_Suite.xml`) enforced strict invariants across `src/lib/analytics.ts`:
   - Merged heatmap intensities always remain bounded in `[0, 1]` and monotonic descending;
   - `All Live Windows` Operator counts strictly equal `0–20s + 20–40s + 40s+` and never leak freeze-time `setup` counts;
   - Weighted `5 Hz` telemetry share stays bounded in `[0, 100%]`.
4. **Colorblind-Safe (CVD) Tactical Palette Verification**: Rather than eyeballing dark-mode chart colors, we ran an OKLCH/Delta-E CVD validator against our dark radar surface, iterating twice until all 5 tactical categorical slots (`#0284C7`, `#C27803`, `#0D9488`, `#F43F5E`, `#A855F7`) passed lightness band, chroma floor, protan/deutan/tritan ΔE ≥ 10.3, and ≥ 3:1 surface contrast.

## 2. What Accelerated Most & Key Takeaway

- **Fastest win:** Pairing JetBrains WebStorm's instant TypeScript refactoring, inspection profiles, and one-click Run Configurations (`Dev Server`, `Vitest Suite`, `Typecheck & Build`) with AI-generated pure analytics functions let us move from raw `.zst` telemetry to a zero-warning 85 KB gzipped production bundle with 13 passing automated tests in one continuous session.
- **Most important lesson:** AI coding agents generate working code quickly, but **inspecting real data outputs + enforcing strict IDE type inspections + property-based tests** is what turns a demo into a tool pro Cloud9 coaches can actually trust before a match.
