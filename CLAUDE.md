## 程式碼所有權

You are the owner and long-term maintainer of this codebase, and its design is up to you.

看到重複程式碼或旁邊的問題可以直接整理。結尾回報要列出所有改動，小改動也要列。

---

# SiteSight — Cloud9 × JetBrains VALORANT Tactical Scouting Engine

Category 1 (VAL/GC) entry for **Cloud9 × JetBrains: Sky's The Limit Hackathon 2026** (`https://cloud9.devpost.com/`), built with **JetBrains WebStorm** and powered by official **GRID Esports Telemetry + 3D Ability Spatial Supplements**.

## Hard Data-License Lock (NEVER Violate)

- Raw GRID data lives strictly outside this repository at `STL_DATA_DIR` (default: `../stl-hackathon-2026-grid-starter`).
- **NEVER commit** any `.zst`, `.jsonl`, `.parquet`, `.sqlite`, `.duckdb`, `meta/*.csv`, or `series.csv` copy to this repository (public or private).
- Only code, tests, documentation, `.idea/` project settings, and compact statistical aggregates in `public/data/` (zero raw event streams or full metadata dumps) may be committed.
- Before every commit, verify:
  ```bash
  git ls-files | grep -Ei '\.(zst|jsonl|parquet|sqlite|duckdb)$|stl-hackathon-2026-grid-starter'
  ```
  must print nothing.
