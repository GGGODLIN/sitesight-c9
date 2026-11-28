# SiteSight Methodology Write-Up

## 1. Problem Framing
Professional VALORANT and Game Changers coaches prepare for each opponent map by reviewing dozens of rounds to locate recurring Sentinel utility (`Cypher` trapwires, `Killjoy` alarmbots/turrets, `Vyse` shear walls/arc-roses, `Chamber` trademarks) and to understand how the opposing primary sniper plays the **Operator** across early (`0–20s`), mid (`20–40s`), and late (`40s+`) round clocks.

SiteSight automates this scouting workflow offline from **329 official GRID pro series** (VCT Americas, VALORANT Masters, Game Changers NA, and Game Changers Championship) while obeying every spatial caveat in the GRID telemetry schema.

## 2. Offline GRID ETL & Integrity Guards (`etl/build_aggregates.py`)
1. **Zero-Decompression Streaming**: Streams `val/events_{seriesId}_grid.jsonl.zst` and `val-ability-supplements/{seriesId}.jsonl.zst` via `zstdcat` across 8 worker processes (~25s total runtime for 329 series, zero multi-GB decompression to disk).
2. **Validity & Rollback Enforcement**: Keeps only `session_valid == True` games from `meta/games.csv`, resets session state on every `grid-started-feed`, and drops every event belonging to rolled-back `series-!started-game` IDs.
3. **`gap_exceeded` Frame Snapping**: Per `val-ability-supplements/README.md`, when a caster dies right after using an ability, linear interpolation spans into the next round. Whenever `quality == "gap_exceeded"`, SiteSight discards `interpolated` and snaps to `argmin |offset_ms|` among `frame_before`/`frame_after` (dropping records >1.5 s away).
4. **5 Hz vs 1 Hz Telemetry Transparency**: Detects 5 Hz (`frame_after.offset_ms - frame_before.offset_ms <= 450 ms`, Masters & GC) vs 1 Hz (VCT Americas 2025) on every cast and surfaces the exact `5 Hz %` precision indicator on every radar and breakdown row.

## 3. Physics-Honest 3D Aim-Ray Projection
GRID records exact 3D caster position and unit aim vector `view`, not final ability landing points. SiteSight distinguishes **Exact Cast Origin** from **Aim-Ray Projected Zone**:
- **Sentinel Placeables**: Projects a short `3.2 m` deploy ray along the horizontal unit aim vector `(vx, vy)` clamped to `map.bounds`.
- **Damaging Ordnance (14 Empirically Calibrated Abilities)**: Matches `player-used-ability` casts to subsequent `player-damaged-player` target positions (`0.05–5.0 s`) along the caster's 3D aim direction, recovering physically realistic median throw distances (`paint-shells` 22.2 m, `razorvine` 22.1 m, `guided-salvo` 21.2 m, `nanoswarm` 21.1 m, `shock-bolt` 20.1 m, `snake-bite` 20.0 m, `boom-bot` 12.2 m, `blast-pack` 11.9 m).

## 4. Operator Round-Clock Profiling & Anti-Strat Generation
- **Setup vs Live-Round Separation**: Round-start freeze-time positions (`round-ended-freezetime`) are isolated into `Setup (0s)` so `0–20s Early Aggressive` never gets artificially inflated by spawn anchors.
- **Live Engagement Windows (`0–20s` / `20–40s` / `40s+`)**: Captures every kill, death, damage tag, and utility cast by an active `Operator`/`Outlaw`/`Odin` holder relative to `round-ended-freezetime`, rendering exact **Sniper Sightlines (`Shooter → Target`)**, Opening Duel `FK/FD`, economy loadout floor, and mid-round `player-pickedUp-item` handoffs.
- **Spatial Predictability & Self-Scouting**: Computes normalized Shannon entropy `H` across tactical map sectors (`Predictability = (1 − H) × 100%`) so Cloud9 coaches see both **which opponent habits to punish** and **which of Cloud9's own setups are becoming predictable**.

## 5. Copyright-Clean Pro Map Blueprints
Every map outline is generated directly from pro player floor occupancy (`64×64` grid) plus deterministic 2D k-means clustering of real `player-completed-plantBomb` events (`k=3` on `Haven`/`Lotus`, `k=2` on 2-site maps), guaranteeing pixel-exact coordinate alignment across all 13 maps (including Corrode and Abyss) with zero third-party copyrighted art.
