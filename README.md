# SiteSight — Cloud9 VALORANT Tactical Scouting, 3D Utility Placement & Operator Profiler

> **Category 1 (VAL/GC) Submission** for [Cloud9 × JetBrains: Sky's The Limit Hackathon 2026](https://cloud9.devpost.com/)  
> **Live Demo:** [https://sitesight-c9.vercel.app](https://sitesight-c9.vercel.app) · **Demo Video (50s):** [https://youtu.be/pg6iu7GjaZ8](https://youtu.be/pg6iu7GjaZ8)  
> Also eligible for **Bonus Prize: Best AI-Powered Workflow Story** — see [`AI_SHOWCASE.md`](./AI_SHOWCASE.md).

SiteSight turns **329 official pro VALORANT series** (VCT Americas, VALORANT Masters, Game Changers NA, and Game Changers Championship — 2025 & 2026 seasons; **369,018 ability casts** and **3,899 Operator rounds**) from **GRID Esports Telemetry + 3D Ability Spatial Supplements** into a visual, coach-ready pre-match scouting workstation — built in **JetBrains WebStorm**.

## Why SiteSight?

VALORANT and Game Changers coaches spend hours manually scrubbing VODs to answer two recurring pre-match questions:
1. **Where does the opponent repeatedly anchor Sentinel / recon / smoke utility** — and how predictable are they (`k/N rounds`, spatial entropy, and data-backed anti-strat counters)?
2. **When and where does their primary Operator / Outlaw / Odin hold angles** — specifically distinguishing **0–20s Early Aggressive peeks** from **20–40s Mid-Round holds** and **40s+ Late/Retake lines**, plus mid-round weapon handoffs and economy triggers?

Instead of a chat-bot prompt box, SiteSight presents every tendency visually on copyright-clean pro map blueprints derived directly from pro player floor occupancy and bomb-plant clusters, with hard evidence (`k/N rounds`, `%`, sample maps, and `5 Hz` vs `1 Hz` precision indicators).

## Key Capabilities

- **Utility & 3D Aim-Ray Lab**: Prioritizes Placeable Sentinel utility (`trapwire`, `alarmbot`, `turret`, `shear`, `arc-rose`, `trademark`, `spycam`) alongside Recon, Smokes, Reactive Stall, and Flashes. Toggles cleanly between **Exact Cast Origin** and **3D Aim-Ray Projected Zone**, with empirical throw-distance calibration fitted from GRID damage events across 14 damaging abilities.
- **Operator & Heavy-Weapon Profiler (`Operator` / `Outlaw` / `Odin`)**: Separates freeze-time `Setup (0s)` from live-round `0–20s Early Aggressive`, `20–40s Mid-Round Hold`, and `40s+ Late/Retake` engagements. Overlays real **Sniper Sightlines (`Shooter → Target`)**, Opening Duel `FK/FD` win rate, economy buy floor, primary holders, and mid-round handoff detection.
- **Cloud9 Match Prep & Self-Scouting Audit**: Pairs any VCT Americas, Masters, or Game Changers NA opponent side-by-side against **Cloud9** or **Cloud9 GC**, surfacing both opponent anti-strats and **Cloud9's own spatial predictability risks**, with **1-Click Export Coach Brief (`.md`)**.
- **Strict GRID Data Hygiene**: Filters to `session_valid == True`, discards rolled-back `series-!started-game` IDs, snaps `gap_exceeded` casts to the closest valid frame (`min |offset_ms|`) instead of cross-round interpolation, and exposes `5 Hz` vs `1 Hz` sampling share transparently.

## JetBrains Tools Used

- **JetBrains WebStorm (`2026.3.0.1`)**: Primary IDE for TypeScript/React architecture, strict TypeScript type inspections (`.idea/inspectionProfiles/Project_Default.xml`), shared npm Run Configurations (`.idea/runConfigurations/`), Vitest test execution, and Git VCS integration (`.idea/vcs.xml`). See [`AI_SHOWCASE.md`](./AI_SHOWCASE.md) for the complete WebStorm + AI engineering workflow story.

## Quick Start

### 1. Run the Web App (uses pre-built aggregated summaries in `public/data/`)
```bash
npm install
npm run dev
```
Open `http://localhost:5173`.

### 2. Run Automated Tests & Strict TypeScript Build
```bash
npm test            # Vitest unit + fast-check property-based tests
npm run build       # tsc -b && vite build
```

### 3. Regenerate Aggregated Scouting Dossiers Locally from Official GRID Data
Clone the official GRID data repository **alongside** (never inside) this repository:
```bash
git clone --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git ../stl-hackathon-2026-grid-starter
cd ../stl-hackathon-2026-grid-starter && git sparse-checkout set meta val val-ability-supplements
cd -
STL_DATA_DIR=../stl-hackathon-2026-grid-starter python3 etl/build_aggregates.py --workers 8
```

## License & Data Notice

- Source code is licensed under the [MIT License](./LICENSE).
- Match statistics are aggregated offline from official GRID Esports data provided for the Sky's The Limit 2026 Hackathon. **No raw `.zst`/`.jsonl` feeds, decompressed copies, or Riot Games trademarked map images are committed or redistributed.**
- VALORANT is a trademark of Riot Games, Inc. Match data is provided by GRID. This project is not endorsed by Riot Games.
