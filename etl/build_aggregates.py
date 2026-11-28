#!/usr/bin/env python3
"""Offline GRID VALORANT ETL for SiteSight (Cloud9 x JetBrains Hackathon 2026).

Streams zstd-compressed GRID event feeds and 3D ability spatial supplements
directly from STL_DATA_DIR (default: ../stl-hackathon-2026-grid-starter)
without decompressing raw feeds to disk, and emits compact aggregated JSON
dossiers to public/data/ (zero raw events redistributed).
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import os
import subprocess
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import datetime
from pathlib import Path
from typing import Any

# Official Submission Specifics priority taxonomy for VALORANT abilities
ABILITY_TIER_MAP: dict[str, str] = {
    # 1. Placeable Sentinel / Trap / Static utility (Highest coach priority)
    "trapwire": "placeable",
    "spycam": "placeable",
    "cyber-cage": "placeable",
    "alarmbot": "placeable",
    "turret": "placeable",
    "shear": "placeable",
    "arc-rose": "placeable",
    "trademark": "placeable",
    "rendezvous": "placeable",
    "barrier-mesh": "placeable",
    "sonic-sensor": "placeable",
    "gravnet": "placeable",
    "poison-cloud": "placeable",
    "barrier-orb": "placeable",
    "stealth-wall": "placeable",
    # 2. Recon & Info
    "recon-bolt": "recon",
    "owl-drone": "recon",
    "haunt": "recon",
    "prowler": "recon",
    "seize": "recon",
    "zero-point": "recon",
    "stealth-drone": "recon",
    "trailblazer": "recon",
    "boom-bot": "recon",
    "regrowth": "recon",
    "wingman": "recon",
    # 3. Smokes & Vision Block
    "dark-cover": "smoke",
    "sky-smoke": "smoke",
    "nebula-dissipate": "smoke",
    "stars": "smoke",
    "toxic-screen": "smoke",
    "cloudburst": "smoke",
    "ruse": "smoke",
    "high-tide": "smoke",
    "cascade": "smoke",
    "cove": "smoke",
    "fast-lane": "smoke",
    "blaze": "smoke",
    "meddle": "smoke",
    # 4. Reactive Stall & Molly / Post-Plant Damage
    "nanoswarm": "stall",
    "razorvine": "stall",
    "paint-shells": "stall",
    "guided-salvo": "stall",
    "snake-bite": "stall",
    "aftershock": "stall",
    "shock-bolt": "stall",
    "incendiary": "stall",
    "hot-hands": "stall",
    "mosh-pit": "stall",
    "frag-ment": "stall",
    "slow-orb": "stall",
    "gravity-well": "stall",
    "nova-pulse": "stall",
    # 5. Flashes & Execute Initiation
    "flashpoint": "flash",
    "paranoia": "flash",
    "blindside": "flash",
    "guiding-light": "flash",
    "flash-drive": "flash",
    "dizzy": "flash",
    "leer": "flash",
    "curveball": "flash",
    "fault-line": "flash",
    "blast-pack": "flash",
    "tailwind": "flash",
    "gatecrash": "flash",
    "shrouded-step": "flash",
    "updraft": "flash",
}

TIER_ORDER = ("placeable", "recon", "smoke", "stall", "flash")
TRACKED_WEAPONS = ("operator", "outlaw", "odin")
THREE_SITE_MAPS = frozenset({"haven", "lotus"})
TARGET_EVENTS = (
    "VCT Americas",
    "VALORANT Masters",
    "Game Changers NA",
    "Game Changers Championship",
)
CLOUD9_TEAM_IDS = frozenset({"79", "3429"})

GRID_FLOOR_SIZE = 64
GRID_HEAT_SIZE = 48
DEFAULT_PLACEABLE_DEPLOY_CM = 320.0
DEFAULT_THROW_CM = 1250.0


def parse_iso_ms(ts: str) -> float:
    """Parse UTC ISO-8601 timestamp into POSIX seconds."""
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()


def classify_ability(ability: str | None) -> str:
    if not ability:
        return "other"
    return ABILITY_TIER_MAP.get(ability.lower(), "other")


def resolve_supplement_pose(record: dict[str, Any]) -> tuple[dict[str, float] | None, dict[str, float] | None, bool, bool]:
    """Extract (position, view, is_5hz, was_gap_snapped) cleanly honoring gap_exceeded.

    Per val-ability-supplements/README.md:
    - When quality == 'gap_exceeded', NEVER use interpolated (cross-round jump);
      snap to whichever of frame_before / frame_after has smaller |offset_ms|.
    - Sampling rate is 5 Hz when (frame_after.offset_ms - frame_before.offset_ms) <= 450 ms,
      else 1 Hz (VCT Americas 2025).
    """
    quality = record.get("quality", "")
    if quality == "missing_both":
        return None, None, False, False

    fb = record.get("frame_before")
    fa = record.get("frame_after")

    is_5hz = False
    if fb and fa and fb.get("offset_ms") is not None and fa.get("offset_ms") is not None:
        span_ms = abs(float(fa["offset_ms"]) - float(fb["offset_ms"]))
        is_5hz = span_ms <= 450.0
    elif fb and fb.get("offset_ms") is not None:
        is_5hz = abs(float(fb["offset_ms"])) <= 250.0
    elif fa and fa.get("offset_ms") is not None:
        is_5hz = abs(float(fa["offset_ms"])) <= 250.0

    if quality == "gap_exceeded":
        candidates = [f for f in (fb, fa) if f and f.get("position") and f.get("offset_ms") is not None]
        if not candidates:
            return None, None, is_5hz, False
        best = min(candidates, key=lambda f: abs(float(f["offset_ms"])))
        if abs(float(best["offset_ms"])) > 1500.0:
            return None, None, is_5hz, False
        return best.get("position"), best.get("view"), is_5hz, True

    interp = record.get("interpolated")
    if interp and interp.get("position"):
        return interp.get("position"), interp.get("view"), is_5hz, False

    for f in (fb, fa):
        if f and f.get("position"):
            return f.get("position"), f.get("view"), is_5hz, False

    return None, None, is_5hz, False


def project_aim_ray(
    pos: dict[str, float],
    view: dict[str, float] | None,
    distance_cm: float,
    bounds: dict[str, dict[str, float]] | None,
) -> tuple[float, float]:
    """Project (x, y) forward along horizontal unit aim vector, clamped to map bounds."""
    x = float(pos["x"])
    y = float(pos["y"])
    if not view:
        return x, y
    vx = float(view.get("x", 0.0))
    vy = float(view.get("y", 0.0))
    norm = math.hypot(vx, vy)
    if norm < 1e-5:
        return x, y
    px = x + (vx / norm) * distance_cm
    py = y + (vy / norm) * distance_cm
    if bounds:
        px = max(float(bounds["min"]["x"]), min(float(bounds["max"]["x"]), px))
        py = max(float(bounds["min"]["y"]), min(float(bounds["max"]["y"]), py))
    return px, py


def norm_xy(x: float, y: float, bounds: dict[str, dict[str, float]]) -> tuple[float, float]:
    """Normalize world (x, y) into [0.0, 1.0] map space."""
    min_x = float(bounds["min"]["x"])
    max_x = float(bounds["max"]["x"])
    min_y = float(bounds["min"]["y"])
    max_y = float(bounds["max"]["y"])
    dx = max(max_x - min_x, 1.0)
    dy = max(max_y - min_y, 1.0)
    nx = max(0.0, min(1.0, (x - min_x) / dx))
    ny = max(0.0, min(1.0, (y - min_y) / dy))
    return nx, ny


def bin_xy(nx: float, ny: float, grid_size: int) -> tuple[int, int]:
    gx = min(grid_size - 1, max(0, int(nx * grid_size)))
    gy = min(grid_size - 1, max(0, int(ny * grid_size)))
    return gx, gy


def clock_bucket(elapsed_sec: float) -> str:
    if elapsed_sec < 20.0:
        return "0-20s"
    if elapsed_sec < 40.0:
        return "20-40s"
    return "40s+"


def normalized_entropy(counts: list[int]) -> float:
    """Compute normalized Shannon entropy in [0, 1] (0 = single repeated spot, 1 = uniform)."""
    pos = [c for c in counts if c > 0]
    if len(pos) <= 1:
        return 0.0
    total = sum(pos)
    h = -sum((c / total) * math.log2(c / total) for c in pos)
    return round(h / math.log2(len(pos)), 3)


def kmeans_2d(points: list[tuple[float, float]], k: int, iters: int = 25) -> list[tuple[float, float, int]]:
    """Deterministic 2D k-means (furthest-point init) for bomb site clustering."""
    if not points:
        return []
    if len(points) <= k:
        return [(p[0], p[1], 1) for p in points]

    # Deterministic initialization: start at point with min (x+y), then furthest points
    pts_sorted = sorted(points)
    centers = [pts_sorted[0]]
    while len(centers) < k:
        best_p = max(
            pts_sorted,
            key=lambda p: min((p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 for c in centers),
        )
        centers.append(best_p)

    counts = [0] * k
    for _ in range(iters):
        sums_x = [0.0] * k
        sums_y = [0.0] * k
        counts = [0] * k
        for x, y in points:
            ci = min(range(k), key=lambda i: (x - centers[i][0]) ** 2 + (y - centers[i][1]) ** 2)
            sums_x[ci] += x
            sums_y[ci] += y
            counts[ci] += 1
        new_centers = []
        for i in range(k):
            if counts[i] > 0:
                new_centers.append((sums_x[i] / counts[i], sums_y[i] / counts[i]))
            else:
                new_centers.append(centers[i])
        if all(math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-5 for a, b in zip(centers, new_centers)):
            centers = new_centers
            break
        centers = new_centers

    return [(centers[i][0], centers[i][1], counts[i]) for i in range(k)]


def assign_sector(
    nx: float,
    ny: float,
    sites: list[dict[str, Any]],
    def_spawn: tuple[float, float] | None,
    atk_spawn: tuple[float, float] | None,
) -> str:
    """Assign a normalized map point to its closest named tactical sector."""
    best_site = None
    best_dist = 1e9
    for s in sites:
        d = math.hypot(nx - s["x"], ny - s["y"])
        if d < best_dist:
            best_dist = d
            best_site = s["label"]

    if best_site and best_dist <= 0.24:
        return f"{best_site} Zone"

    if def_spawn and math.hypot(nx - def_spawn[0], ny - def_spawn[1]) <= 0.16:
        return "Defender Spawn"
    if atk_spawn and math.hypot(nx - atk_spawn[0], ny - atk_spawn[1]) <= 0.16:
        return "Attacker Spawn"

    if best_site and best_dist <= 0.36:
        return f"{best_site} Approach"
    return "Mid / Connector"


def stream_zst_lines(path: Path):
    """Stream lines from a .zst file via zstdcat without disk decompression."""
    proc = subprocess.Popen(
        ["zstdcat", str(path)],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    )
    assert proc.stdout is not None
    try:
        for raw in proc.stdout:
            yield raw
    finally:
        proc.stdout.close()
        proc.wait()


def process_one_series(task: dict[str, Any]) -> dict[str, Any]:
    """Worker: stream 1 GRID series + its ability supplement and return per-series summary."""
    root = Path(task["root"])
    sid = task["series_id"]
    event_name = task["event"]
    valid_game_ids = set(task["valid_game_ids"])
    feed_path = root / task["file"]
    supp_rel = task.get("ability_supplement") or ""
    supp_path = (root / supp_rel) if supp_rel else None

    # 1. Load supplement indexed by grid_event_id
    supp_by_eid: dict[str, dict[str, Any]] = {}
    if supp_path and supp_path.exists():
        for raw in stream_zst_lines(supp_path):
            if b'"in_grid":true' not in raw and b'"in_grid": true' not in raw:
                continue
            rec = json.loads(raw)
            eid = rec.get("grid_event_id")
            if eid and rec.get("game_id") in valid_game_ids:
                supp_by_eid[eid] = rec

    # 2. Stream GRID event feed
    # Track per-game metadata & rolled-back games
    rolled_back_games: set[str] = set()
    map_bounds: dict[str, dict[str, dict[str, float]]] = {}
    game_map: dict[str, str] = {}
    game_teams: dict[str, dict[str, str]] = {}
    game_winner: dict[str, str] = {}
    game_scores: dict[str, dict[str, int]] = {}

    # Floor occupancy points (map -> Counter[(gx, gy)])
    floor_occ: dict[str, Counter[tuple[int, int]]] = defaultdict(Counter)
    plant_pts: dict[str, list[tuple[float, float]]] = defaultdict(list)
    spawn_pts: dict[str, dict[str, list[tuple[float, float]]]] = defaultdict(lambda: {"defender": [], "attacker": []})

    # Round tracking
    current_game_id: str | None = None
    round_idx_by_game: Counter[str] = Counter()
    round_live_ts: float | None = None
    round_first_kill_seen = False

    # Per-round player state: player_id -> {team_id, side, name, agent, weapons: set, loadout}
    round_players: dict[str, dict[str, Any]] = {}
    round_team_side: dict[str, str] = {}
    round_team_loadout: dict[str, float] = {}
    # Remember who initially held each tracked weapon in this round (for handoff detection)
    round_weapon_init_holder: dict[tuple[str, str], str] = {}  # (team_id, weapon) -> player_name

    # Raw per-series collections (compact tuples, aggregated at parent)
    # Rounds counted: (team_id, map, side) -> count
    team_map_rounds: Counter[tuple[str, str, str]] = Counter()
    # Team games: list of (game_id, map, team1_id, team2_id, winner_id)
    # Utility casts: list of compact tuples for matching valid games
    # (game_id, round_key, team_id, map, side, ability, tier, agent, player, cx, cy, vx, vy, is_5hz, gap_snapped)
    ability_casts: list[tuple[Any, ...]] = []
    # Empirical damage throw distance samples: (ability, dist_cm)
    recent_casts_by_player: dict[str, list[tuple[float, str, float, float, float, float]]] = defaultdict(list)
    throw_dist_samples: list[tuple[str, float]] = []

    # Weapon tracking:
    # weapon_rounds: (team_id, map, side, weapon) -> [loadout_values...]
    weapon_rounds: dict[tuple[str, str, str, str], list[float]] = defaultdict(list)
    # weapon_holder_rounds: (team_id, map, side, weapon, player, agent) -> count
    weapon_holder_rounds: Counter[tuple[str, str, str, str, str, str]] = Counter()
    # weapon_handoffs: (team_id, map, side, weapon, from_player, to_player) -> count
    weapon_handoffs: Counter[tuple[str, str, str, str, str, str]] = Counter()
    # weapon_events: (team_id, map, side, weapon, window, player, agent, round_key, sx, sy, tx, ty, kind, first_flag)
    # kind: 'kill', 'death', 'dmg', 'pos'
    weapon_events: list[tuple[Any, ...]] = []

    # Fast byte prefilter tokens
    INTERESTING = (
        b'"includesFullState":true',
        b'"includesFullState": true',
        b"player-used-ability",
        b"player-killed-player",
        b"player-damaged-player",
        b"round-ended-freezetime",
        b"player-completed-plantBomb",
        b"player-pickedUp-item",
        b"series-!started-game",
        b"grid-started-feed",
    )

    for raw in stream_zst_lines(feed_path):
        if not any(tok in raw for tok in INTERESTING):
            continue
        env = json.loads(raw)
        ts_str = env.get("occurredAt", "")
        ts_sec = parse_iso_ms(ts_str) if ts_str else 0.0

        for ev in env.get("events", ()):
            etype = ev.get("type", "")
            if etype == "grid-started-feed":
                current_game_id = None
                round_live_ts = None
                round_players.clear()
                continue

            if etype == "series-!started-game":
                tgt = ev.get("target") or {}
                if tgt.get("id"):
                    rolled_back_games.add(str(tgt["id"]))
                continue

            ss = ev.get("seriesState") or {}
            games_list = ss.get("games") or []
            if games_list:
                g_cur = games_list[-1]
                gid = str(g_cur.get("id", ""))
                if gid:
                    current_game_id = gid
                    mobj = g_cur.get("map") or {}
                    mname = (mobj.get("name") or "").lower()
                    if mname:
                        game_map[gid] = mname
                        if mobj.get("bounds"):
                            map_bounds[mname] = mobj["bounds"]
                    if ev.get("includesFullState"):
                        tmap = {}
                        smap = {}
                        for tm in g_cur.get("teams") or []:
                            tid = str(tm.get("id", ""))
                            if tid:
                                tmap[tid] = tm.get("name", tid)
                                smap[tid] = int(tm.get("score") or 0)
                                if tm.get("won"):
                                    game_winner[gid] = tid
                        if tmap:
                            game_teams[gid] = tmap
                            game_scores[gid] = smap

            gid = current_game_id
            if not gid or gid not in valid_game_ids or gid in rolled_back_games:
                continue
            mname = game_map.get(gid)
            bounds = map_bounds.get(mname) if mname else None
            if not mname or not bounds:
                continue

            # Round live start (freezetime ended): full snapshot of round inventories & spawns!
            if etype == "round-ended-freezetime" and games_list:
                g_cur = games_list[-1]
                round_idx_by_game[gid] += 1
                rnum = round_idx_by_game[gid]
                rkey = f"{gid}:{rnum}"
                round_live_ts = ts_sec
                round_first_kill_seen = False
                round_players.clear()
                round_team_side.clear()
                round_team_loadout.clear()
                round_weapon_init_holder.clear()
                recent_casts_by_player.clear()

                for tm in g_cur.get("teams") or []:
                    tid = str(tm.get("id", ""))
                    side = (tm.get("side") or "").lower()
                    if not tid or side not in ("defender", "attacker"):
                        continue
                    team_map_rounds[(tid, mname, side)] += 1
                    round_team_side[tid] = side
                    t_loadout = float(tm.get("loadoutValue") or 0.0)
                    round_team_loadout[tid] = t_loadout

                    team_held_weapons: set[str] = set()
                    for pl in tm.get("players") or []:
                        pid = str(pl.get("id", ""))
                        pname = pl.get("name") or pid
                        agent = ((pl.get("character") or {}).get("name") or "unknown").lower()
                        inv_items = {
                            (it.get("id") or "").lower()
                            for it in (pl.get("inventory") or {}).get("items") or []
                            if it.get("id")
                        }
                        pos = pl.get("position")
                        if pos and pos.get("x") is not None and pos.get("y") is not None:
                            nx, ny = norm_xy(float(pos["x"]), float(pos["y"]), bounds)
                            floor_occ[mname][bin_xy(nx, ny, GRID_FLOOR_SIZE)] += 1
                            if len(spawn_pts[mname][side]) < 40:
                                spawn_pts[mname][side].append((nx, ny))

                        round_players[pid] = {
                            "team_id": tid,
                            "side": side,
                            "name": pname,
                            "agent": agent,
                            "weapons": set(inv_items),
                        }
                        for w in TRACKED_WEAPONS:
                            if w in inv_items:
                                team_held_weapons.add(w)
                                weapon_holder_rounds[(tid, mname, side, w, pname, agent)] += 1
                                round_weapon_init_holder.setdefault((tid, w), pname)
                                # Record round-start setup position separately as "setup" (NOT inflating 0-20s live combat)
                                if pos and pos.get("x") is not None and pos.get("y") is not None:
                                    nx, ny = norm_xy(float(pos["x"]), float(pos["y"]), bounds)
                                    weapon_events.append((
                                        tid, mname, side, w, "setup", pname, agent, rkey,
                                        round(nx, 4), round(ny, 4), None, None, "pos", False,
                                    ))
                    for w in team_held_weapons:
                        weapon_rounds[(tid, mname, side, w)].append(t_loadout)
                continue

            # Track mid-round weapon pickups (Operator handoffs / weapon shifts!)
            if etype == "player-pickedUp-item" and round_live_ts is not None:
                actor = ev.get("actor") or {}
                pid = str(actor.get("id", ""))
                pinfo = round_players.get(pid)
                if not pinfo:
                    continue
                delta_items = (actor.get("stateDelta") or {}).get("game", {}).get("inventory", {}).get("items") or []
                for it in delta_items:
                    wid = (it.get("id") or "").lower()
                    if wid in TRACKED_WEAPONS:
                        tid = pinfo["team_id"]
                        side = pinfo["side"]
                        pname = pinfo["name"]
                        if wid not in pinfo["weapons"]:
                            pinfo["weapons"].add(wid)
                            prev_holder = round_weapon_init_holder.get((tid, wid))
                            if prev_holder and prev_holder != pname:
                                weapon_handoffs[(tid, mname, side, wid, prev_holder, pname)] += 1
                            elif not prev_holder:
                                # Picked up enemy Op mid-round
                                weapon_handoffs[(tid, mname, side, wid, "(Recovered)", pname)] += 1
                                round_weapon_init_holder[(tid, wid)] = pname
                continue

            # Bomb plant coordinates for exact A/B/C site clustering
            if etype == "player-completed-plantBomb":
                pos = ((ev.get("actor") or {}).get("state") or {}).get("game", {}).get("position")
                if pos and pos.get("x") is not None and pos.get("y") is not None:
                    nx, ny = norm_xy(float(pos["x"]), float(pos["y"]), bounds)
                    plant_pts[mname].append((nx, ny))
                    floor_occ[mname][bin_xy(nx, ny, GRID_FLOOR_SIZE)] += 1
                continue

            # Ability casts joined with 3D spatial supplement
            if etype == "player-used-ability" and round_live_ts is not None:
                eid = ev.get("id")
                supp = supp_by_eid.get(eid) if eid else None
                actor = ev.get("actor") or {}
                pid = str(actor.get("id", ""))
                astate = actor.get("state") or {}
                pinfo = round_players.get(pid)
                tid = str(astate.get("teamId") or (pinfo["team_id"] if pinfo else ""))
                side = (astate.get("side") or (pinfo["side"] if pinfo else "")).lower()
                if not tid or side not in ("defender", "attacker"):
                    continue
                pname = astate.get("name") or (pinfo["name"] if pinfo else pid)
                agent = pinfo["agent"] if pinfo else "unknown"

                ability = None
                if supp and supp.get("ability"):
                    ability = str(supp["ability"]).lower()
                else:
                    ab_delta = (actor.get("stateDelta") or {}).get("game", {}).get("abilities") or []
                    if ab_delta and ab_delta[0].get("id"):
                        ability = str(ab_delta[0]["id"]).lower()
                tier = classify_ability(ability)
                if tier == "other" or not ability:
                    continue

                pos = None
                view = None
                is_5hz = False
                gap_snapped = False
                if supp:
                    pos, view, is_5hz, gap_snapped = resolve_supplement_pose(supp)
                if not pos:
                    gpos = (astate.get("game") or {}).get("position")
                    if gpos and gpos.get("x") is not None and gpos.get("y") is not None:
                        pos = {"x": float(gpos["x"]), "y": float(gpos["y"])}
                if not pos or pos.get("x") is None or pos.get("y") is None:
                    continue

                cx_w, cy_w = float(pos["x"]), float(pos["y"])
                nx, ny = norm_xy(cx_w, cy_w, bounds)
                floor_occ[mname][bin_xy(nx, ny, GRID_FLOOR_SIZE)] += 1
                vx = float(view["x"]) if (view and view.get("x") is not None) else 0.0
                vy = float(view["y"]) if (view and view.get("y") is not None) else 0.0
                rkey = f"{gid}:{round_idx_by_game[gid]}"

                ability_casts.append((
                    gid, rkey, tid, mname, side, ability, tier, agent, pname,
                    cx_w, cy_w, vx, vy, is_5hz, gap_snapped,
                ))
                # Also log live-round position of any Operator/Outlaw/Odin holder casting utility (true live-round clock!)
                if pinfo and round_live_ts is not None:
                    elapsed_ab = max(0.0, ts_sec - round_live_ts)
                    if elapsed_ab >= 0.5:
                        wb_ab = clock_bucket(elapsed_ab)
                        for w in TRACKED_WEAPONS:
                            if w in pinfo["weapons"]:
                                weapon_events.append((
                                    tid, mname, side, w, wb_ab, pname, agent, rkey,
                                    round(nx, 4), round(ny, 4), None, None, "pos", False,
                                ))
                if tier in ("stall", "recon", "flash") and math.hypot(vx, vy) > 1e-4:
                    recent_casts_by_player[pid].append((ts_sec, ability, cx_w, cy_w, vx, vy))
                continue

            # Player damaged player: empirical throw-distance calibration + Operator/Outlaw/Odin engagements
            if etype == "player-damaged-player" and round_live_ts is not None:
                actor = ev.get("actor") or {}
                target = ev.get("target") or {}
                pid = str(actor.get("id", ""))
                apos = (actor.get("state") or {}).get("game", {}).get("position")
                tpos = (target.get("state") or {}).get("game", {}).get("position")
                if apos and apos.get("x") is not None and apos.get("y") is not None:
                    floor_occ[mname][bin_xy(*norm_xy(float(apos["x"]), float(apos["y"]), bounds), GRID_FLOOR_SIZE)] += 1
                if tpos and tpos.get("x") is not None and tpos.get("y") is not None:
                    floor_occ[mname][bin_xy(*norm_xy(float(tpos["x"]), float(tpos["y"]), bounds), GRID_FLOOR_SIZE)] += 1

                sources = (actor.get("stateDelta") or {}).get("game", {}).get("damageDealtSources") or []
                elapsed = max(0.0, ts_sec - round_live_ts)
                wbucket = clock_bucket(elapsed)
                rkey = f"{gid}:{round_idx_by_game[gid]}"
                pinfo = round_players.get(pid)

                for src in sources:
                    sname = ((src.get("source") or {}).get("name") or "").lower()
                    if sname in TRACKED_WEAPONS and pinfo and apos and tpos:
                        snx, sny = norm_xy(float(apos["x"]), float(apos["y"]), bounds)
                        tnx, tny = norm_xy(float(tpos["x"]), float(tpos["y"]), bounds)
                        weapon_events.append((
                            pinfo["team_id"], mname, pinfo["side"], sname, wbucket,
                            pinfo["name"], pinfo["agent"], rkey,
                            round(snx, 4), round(sny, 4), round(tnx, 4), round(tny, 4),
                            "dmg", False,
                        ))
                    elif tpos and pid in recent_casts_by_player:
                        # Match damaging ability cast within 0.1 - 5.0s for empirical forward throw calibration
                        tx_w, ty_w = float(tpos["x"]), float(tpos["y"])
                        for cts, cab, cx_w, cy_w, vx, vy in reversed(recent_casts_by_player[pid][-6:]):
                            dt = ts_sec - cts
                            if 0.05 <= dt <= 5.0 and (cab == sname or cab.replace("-", "") == sname.replace("-", "")):
                                norm = math.hypot(vx, vy)
                                if norm > 1e-4:
                                    proj_dist = ((tx_w - cx_w) * vx + (ty_w - cy_w) * vy) / norm
                                    if 150.0 <= proj_dist <= 3500.0:
                                        throw_dist_samples.append((cab, proj_dist))
                                break
                continue

            # Player killed player: Operator/Outlaw/Odin kills, deaths, opening duels & sightlines!
            if etype == "player-killed-player" and round_live_ts is not None:
                actor = ev.get("actor") or {}
                target = ev.get("target") or {}
                aid = str(actor.get("id", ""))
                tid_p = str(target.get("id", ""))
                apos = (actor.get("state") or {}).get("game", {}).get("position")
                tpos = (target.get("state") or {}).get("game", {}).get("position")
                if apos and apos.get("x") is not None and apos.get("y") is not None:
                    floor_occ[mname][bin_xy(*norm_xy(float(apos["x"]), float(apos["y"]), bounds), GRID_FLOOR_SIZE)] += 1
                if tpos and tpos.get("x") is not None and tpos.get("y") is not None:
                    floor_occ[mname][bin_xy(*norm_xy(float(tpos["x"]), float(tpos["y"]), bounds), GRID_FLOOR_SIZE)] += 1

                elapsed = max(0.0, ts_sec - round_live_ts)
                wbucket = clock_bucket(elapsed)
                rkey = f"{gid}:{round_idx_by_game[gid]}"
                is_first = not round_first_kill_seen
                round_first_kill_seen = True

                wkills = (actor.get("stateDelta") or {}).get("round", {}).get("weaponKills") or {}
                ainfo = round_players.get(aid)
                tinfo = round_players.get(tid_p)

                for wraw in wkills.keys():
                    w = wraw.lower()
                    if w in TRACKED_WEAPONS and ainfo and apos and tpos:
                        snx, sny = norm_xy(float(apos["x"]), float(apos["y"]), bounds)
                        tnx, tny = norm_xy(float(tpos["x"]), float(tpos["y"]), bounds)
                        weapon_events.append((
                            ainfo["team_id"], mname, ainfo["side"], w, wbucket,
                            ainfo["name"], ainfo["agent"], rkey,
                            round(snx, 4), round(sny, 4), round(tnx, 4), round(tny, 4),
                            "kill", is_first,
                        ))

                # Also record when an Operator/Outlaw/Odin holder dies!
                if tinfo and tpos:
                    for w in TRACKED_WEAPONS:
                        if w in tinfo["weapons"]:
                            vnx, vny = norm_xy(float(tpos["x"]), float(tpos["y"]), bounds)
                            anx, any_ = (
                                norm_xy(float(apos["x"]), float(apos["y"]), bounds)
                                if (apos and apos.get("x") is not None and apos.get("y") is not None)
                                else (None, None)
                            )
                            weapon_events.append((
                                tinfo["team_id"], mname, tinfo["side"], w, wbucket,
                                tinfo["name"], tinfo["agent"], rkey,
                                round(vnx, 4), round(vny, 4),
                                round(anx, 4) if anx is not None else None,
                                round(any_, 4) if any_ is not None else None,
                                "death", is_first,
                            ))

    # Drop any casts belonging to rolled-back games just in case
    if rolled_back_games:
        ability_casts = [c for c in ability_casts if c[0] not in rolled_back_games]

    return {
        "series_id": sid,
        "event": event_name,
        "map_bounds": map_bounds,
        "floor_occ": {m: dict(cnt) for m, cnt in floor_occ.items()},
        "plant_pts": dict(plant_pts),
        "spawn_pts": {m: dict(sp) for m, sp in spawn_pts.items()},
        "team_map_rounds": dict(team_map_rounds),
        "ability_casts": ability_casts,
        "throw_dist_samples": throw_dist_samples,
        "weapon_rounds": {k: v for k, v in weapon_rounds.items()},
        "weapon_holder_rounds": dict(weapon_holder_rounds),
        "weapon_handoffs": dict(weapon_handoffs),
        "weapon_events": weapon_events,
    }


def generate_antistrat_text(
    is_cloud9: bool,
    kind: str,
    team_name: str,
    ability_or_weapon: str,
    sector: str,
    k: int,
    n: int,
    pct: float,
    early_pct: float | None = None,
    mid_pct: float | None = None,
) -> str:
    """Deterministic, evidence-grounded tactical counter or self-scout warning."""
    if kind == "utility":
        if is_cloud9:
            return (
                f"Self-Scout Alert: {team_name} repeats {ability_or_weapon} around {sector} "
                f"in {k}/{n} rounds ({pct:.0f}%). Mix alternate early setups or delay cast timing "
                f"to avoid pre-aimed opponent clear utility."
            )
        if ability_or_weapon in ("trapwire", "alarmbot", "turret", "shear", "trademark", "spycam"):
            return (
                f"Cloud9 Anti-Strat: Pre-clear {sector} with Sova Shock Bolt / Raze Paint Shells / KAY/O Knife "
                f"before executing, or default opposite lane when {team_name} invests Sentinel anchor here ({k}/{n} rounds, {pct:.0f}%)."
            )
        return (
            f"Cloud9 Anti-Strat: Bait {team_name}'s habitual {ability_or_weapon} around {sector} ({k}/{n} rounds, {pct:.0f}%) "
            f"with early default pressure, then re-hit once utility expires."
        )

    # Weapon (Operator / Outlaw / Odin)
    if early_pct is not None and mid_pct is not None and early_pct >= mid_pct + 12.0:
        if is_cloud9:
            return (
                f"Self-Scout Alert: {team_name}'s {ability_or_weapon} concentrates heavily in 0–20s ({early_pct:.0f}% vs {mid_pct:.0f}% in 20–40s) "
                f"near {sector}. Opponents can jump-spot or smoke off this early line — vary passive 20–40s off-angles."
            )
        return (
            f"Cloud9 Counter-Op: Expect aggressive 0–20s peek at {sector} ({early_pct:.0f}% early vs {mid_pct:.0f}% in 20–40s). "
            f"Deny line with early smoke/flash or jump-spot drone, then accelerate after the 20s reposition window."
        )
    if is_cloud9:
        return (
            f"Self-Scout Alert: {team_name}'s {ability_or_weapon} anchors {sector} across {k}/{n} rounds ({pct:.0f}%). "
            f"Rotate secondary holder or switch site priority on full-buy rounds to prevent pre-planned counter-flashes."
        )
    return (
        f"Cloud9 Counter-Op: {team_name} fields {ability_or_weapon} in {k}/{n} rounds ({pct:.0f}%), anchoring {sector}. "
        f"Force mid-round rotation with split pressure and flash-peek primary sightlines rather than dry-swinging."
    )


def build_all(data_dir: Path, out_dir: Path, max_workers: int, max_series: int | None = None) -> dict[str, Any]:
    series_rows = list(csv.DictReader((data_dir / "val" / "series.csv").open(encoding="utf-8")))
    games_rows = [
        g for g in csv.DictReader((data_dir / "meta" / "games.csv").open(encoding="utf-8"))
        if g["title"] == "val" and g["session_valid"].lower() == "true"
    ]
    teams_rows = {
        t["team_id"]: t
        for t in csv.DictReader((data_dir / "meta" / "teams.csv").open(encoding="utf-8"))
        if t["title"] == "val"
    }

    valid_games_by_series: dict[str, list[dict[str, str]]] = defaultdict(list)
    for g in games_rows:
        valid_games_by_series[g["series_id"]].append(g)

    # Filter to Cloud9's competitive ecosystem (VCT Americas + Masters + GC NA + GC Champs)
    target_series = [
        s for s in series_rows
        if any(k in s["event"] for k in TARGET_EVENTS) and s["series_id"] in valid_games_by_series
    ]
    if max_series is not None:
        # Always prioritize Cloud9 series first when testing a subset
        target_series.sort(key=lambda s: (0 if "cloud9" in s["teams"].lower() else 1, s["scheduled_start"]))
        target_series = target_series[:max_series]

    tasks = [
        {
            "root": str(data_dir),
            "series_id": s["series_id"],
            "event": s["event"],
            "file": s["file"],
            "ability_supplement": s["ability_supplement"],
            "valid_game_ids": [g["game_id"] for g in valid_games_by_series[s["series_id"]]],
        }
        for s in target_series
    ]

    print(f"[ETL] Streaming {len(tasks)} valid VALORANT series across {max_workers} workers from {data_dir}...")

    global_bounds: dict[str, dict[str, dict[str, float]]] = {}
    global_floor: dict[str, Counter[tuple[int, int]]] = defaultdict(Counter)
    global_plants: dict[str, list[tuple[float, float]]] = defaultdict(list)
    global_spawns: dict[str, dict[str, list[tuple[float, float]]]] = defaultdict(lambda: {"defender": [], "attacker": []})

    all_team_map_rounds: Counter[tuple[str, str, str]] = Counter()
    all_casts: list[tuple[Any, ...]] = []
    all_throw_samples: dict[str, list[float]] = defaultdict(list)
    all_weapon_rounds: dict[tuple[str, str, str, str], list[float]] = defaultdict(list)
    all_weapon_holders: Counter[tuple[str, str, str, str, str, str]] = Counter()
    all_weapon_handoffs: Counter[tuple[str, str, str, str, str, str]] = Counter()
    all_weapon_events: list[tuple[Any, ...]] = []

    done = 0
    with ProcessPoolExecutor(max_workers=max_workers) as pool:
        futs = [pool.submit(process_one_series, t) for t in tasks]
        for fut in as_completed(futs):
            res = fut.result()
            done += 1
            if done % 50 == 0 or done == len(tasks):
                print(f"[ETL]   processed {done}/{len(tasks)} series...")
            for m, b in res["map_bounds"].items():
                global_bounds.setdefault(m, b)
            for m, cnt in res["floor_occ"].items():
                global_floor[m].update(cnt)
            for m, pts in res["plant_pts"].items():
                global_plants[m].extend(pts)
            for m, sp in res["spawn_pts"].items():
                for side in ("defender", "attacker"):
                    if len(global_spawns[m][side]) < 400:
                        global_spawns[m][side].extend(sp.get(side, []))
            all_team_map_rounds.update(res["team_map_rounds"])
            all_casts.extend(res["ability_casts"])
            for ab, dcm in res["throw_dist_samples"]:
                all_throw_samples[ab].append(dcm)
            for k, vals in res["weapon_rounds"].items():
                all_weapon_rounds[k].extend(vals)
            all_weapon_holders.update(res["weapon_holder_rounds"])
            all_weapon_handoffs.update(res["weapon_handoffs"])
            all_weapon_events.extend(res["weapon_events"])

    # 1. Empirical throw distance calibration per damaging ability
    calibrated_dist_cm: dict[str, dict[str, Any]] = {}
    for ab, dists in sorted(all_throw_samples.items()):
        if len(dists) >= 8:
            sd = sorted(dists)
            med = sd[len(sd) // 2]
            calibrated_dist_cm[ab] = {
                "medianCm": round(med, 1),
                "nSamples": len(sd),
                "source": "empirical_damage_fit",
            }

    # 2. Build copyright-clean map geometry JSON (floor blueprint + clustered A/B/C sites + spawns)
    maps_out: dict[str, Any] = {}
    for mname, bounds in sorted(global_bounds.items()):
        occ = global_floor[mname]
        if not occ:
            continue
        max_v = max(occ.values())
        # Keep cells with >= 2 visits (noise floor clean)
        floor_cells = [
            [gx, gy, round(cnt / max_v, 3)]
            for (gx, gy), cnt in occ.items()
            if cnt >= 2 or max_v < 20
        ]
        k_sites = 3 if mname in THREE_SITE_MAPS else 2
        raw_clusters = kmeans_2d(global_plants.get(mname, []), k_sites)
        # Sort clusters left-to-right (then top-to-bottom) for deterministic A/B/C labels
        raw_clusters.sort(key=lambda c: (round(c[0], 2), round(c[1], 2)))
        labels = ["Site A", "Site B", "Site C"]
        sites = [
            {"label": labels[i], "x": round(c[0], 4), "y": round(c[1], 4), "plants": c[2]}
            for i, c in enumerate(raw_clusters)
        ]

        def median_pt(pts: list[tuple[float, float]]) -> tuple[float, float] | None:
            if not pts:
                return None
            xs = sorted(p[0] for p in pts)
            ys = sorted(p[1] for p in pts)
            return (round(xs[len(xs) // 2], 4), round(ys[len(ys) // 2], 4))

        def_sp = median_pt(global_spawns[mname]["defender"])
        atk_sp = median_pt(global_spawns[mname]["attacker"])
        maps_out[mname] = {
            "name": mname,
            "displayName": mname.capitalize(),
            "siteCount": k_sites,
            "bounds": bounds,
            "floorGridSize": GRID_FLOOR_SIZE,
            "heatGridSize": GRID_HEAT_SIZE,
            "floorCells": floor_cells,
            "sites": sites,
            "spawns": {"defender": def_sp, "attacker": atk_sp},
            "totalPlants": len(global_plants.get(mname, [])),
        }

    # 3. Select top teams across VCT Americas, Masters, and Game Changers NA (always keep Cloud9 & Cloud9 GC)
    target_sids = {t["series_id"] for t in tasks}
    team_map_games: dict[tuple[str, str], dict[str, int]] = defaultdict(lambda: {"games": 0, "wins": 0})
    team_total_games: Counter[str] = Counter()
    team_events: dict[str, set[str]] = defaultdict(set)
    series_event_map = {t["series_id"]: t["event"] for t in tasks}

    for g in games_rows:
        if g["series_id"] not in target_sids:
            continue
        ev = series_event_map[g["series_id"]]
        mname = g["map"].lower()
        w_id = g["winner_team_id"]
        for tid in (g["team1_id"], g["team2_id"]):
            team_total_games[tid] += 1
            team_map_games[(tid, mname)]["games"] += 1
            if w_id == tid:
                team_map_games[(tid, mname)]["wins"] += 1
            team_events[tid].add(ev)

    def infer_circuit(tid: str) -> str:
        evs = team_events.get(tid, set())
        if any("VCT Americas" in e for e in evs):
            return "VCT Americas"
        if any("Game Changers" in e for e in evs):
            return "Game Changers NA"
        return "VALORANT Masters"

    # Keep Cloud9 teams + top 12 VCT Americas + top 10 GC NA + top 4 Masters
    selected_tids: list[str] = list(CLOUD9_TEAM_IDS & set(team_total_games.keys()))
    for circuit, cap in (("VCT Americas", 13), ("Game Changers NA", 10), ("VALORANT Masters", 4)):
        cands = [
            tid for tid, _ in team_total_games.most_common()
            if infer_circuit(tid) == circuit and tid not in selected_tids and team_total_games[tid] >= 4
        ]
        selected_tids.extend(cands[:cap])
    selected_set = set(selected_tids)

    # 4. Aggregate Utility & Weapons per selected team
    # Utility grouping: (tid, map, side, ability, tier, agent) -> accumulators
    util_acc: dict[tuple[str, str, str, str, str, str], dict[str, Any]] = defaultdict(
        lambda: {
            "casts": 0,
            "rounds": set(),
            "hz5": 0,
            "gapSnapped": 0,
            "castBins": Counter(),
            "castBinRounds": defaultdict(set),
            "projBins": Counter(),
            "projBinRounds": defaultdict(set),
            "sectorRounds": defaultdict(set),
            "sectorCoords": defaultdict(list),
            "rays": defaultdict(lambda: [0.0, 0.0, 0.0, 0.0, 0, set()]),  # bin_key -> sum_cx,cy,px,py,cnt,rounds
        }
    )

    for (gid, rkey, tid, mname, side, ability, tier, agent, pname, cx_w, cy_w, vx, vy, is_5hz, gap_snapped) in all_casts:
        if tid not in selected_set or mname not in maps_out:
            continue
        m_info = maps_out[mname]
        bounds = m_info["bounds"]
        nx, ny = norm_xy(cx_w, cy_w, bounds)

        # Projection distance: placeables use short 3.2m deploy ray; damaging abilities use empirically fitted median
        if tier == "placeable":
            dist_cm = DEFAULT_PLACEABLE_DEPLOY_CM
        elif ability in calibrated_dist_cm:
            dist_cm = float(calibrated_dist_cm[ability]["medianCm"])
        else:
            dist_cm = DEFAULT_THROW_CM

        px_w, py_w = project_aim_ray({"x": cx_w, "y": cy_w}, {"x": vx, "y": vy}, dist_cm, bounds)
        pnx, pny = norm_xy(px_w, py_w, bounds)

        cbin = bin_xy(nx, ny, GRID_HEAT_SIZE)
        pbin = bin_xy(pnx, pny, GRID_HEAT_SIZE)
        sector = assign_sector(pnx, pny, m_info["sites"], m_info["spawns"]["defender"], m_info["spawns"]["attacker"])

        rec = util_acc[(tid, mname, side, ability, tier, agent)]
        rec["casts"] += 1
        rec["rounds"].add(rkey)
        if is_5hz:
            rec["hz5"] += 1
        if gap_snapped:
            rec["gapSnapped"] += 1
        rec["castBins"][cbin] += 1
        rec["castBinRounds"][cbin].add(rkey)
        rec["projBins"][pbin] += 1
        rec["projBinRounds"][pbin].add(rkey)
        rec["sectorRounds"][sector].add(rkey)
        rec["sectorCoords"][sector].append((pnx, pny))

        # Cluster directional rays on a coarse 12x12 origin->target grid
        ray_key = (int(nx * 12), int(ny * 12), int(pnx * 12), int(pny * 12), sector)
        rslot = rec["rays"][ray_key]
        rslot[0] += nx
        rslot[1] += ny
        rslot[2] += pnx
        rslot[3] += pny
        rslot[4] += 1
        rslot[5].add(rkey)

    # Weapon event grouping: (tid, map, side, weapon) -> per-window stats & per-holder stats
    weap_win_acc: dict[tuple[str, str, str, str, str], dict[str, Any]] = defaultdict(
        lambda: {
            "events": 0,
            "rounds": set(),
            "kills": 0,
            "deaths": 0,
            "firstKills": 0,
            "firstDeaths": 0,
            "bins": Counter(),
            "sectorCounts": Counter(),
            "sightlines": [],  # (sx, sy, tx, ty, killed)
        }
    )
    weap_holder_combat: dict[tuple[str, str, str, str, str, str], Counter[str]] = defaultdict(Counter)

    for (tid, mname, side, w, wbucket, pname, agent, rkey, sx, sy, tx, ty, kind, is_first) in all_weapon_events:
        if tid not in selected_set or mname not in maps_out:
            continue
        m_info = maps_out[mname]
        wrec = weap_win_acc[(tid, mname, side, w, wbucket)]
        wrec["events"] += 1
        wrec["rounds"].add(rkey)
        wrec["bins"][bin_xy(sx, sy, GRID_HEAT_SIZE)] += 1
        sector = assign_sector(sx, sy, m_info["sites"], m_info["spawns"]["defender"], m_info["spawns"]["attacker"])
        wrec["sectorCounts"][sector] += 1

        hkey = (tid, mname, side, w, pname, agent)
        if kind == "kill":
            wrec["kills"] += 1
            weap_holder_combat[hkey]["kills"] += 1
            if is_first:
                wrec["firstKills"] += 1
                weap_holder_combat[hkey]["firstKills"] += 1
            if tx is not None and ty is not None and len(wrec["sightlines"]) < 40:
                wrec["sightlines"].append([sx, sy, tx, ty, 1])
        elif kind == "death":
            wrec["deaths"] += 1
            weap_holder_combat[hkey]["deaths"] += 1
            if is_first:
                wrec["firstDeaths"] += 1
                weap_holder_combat[hkey]["firstDeaths"] += 1
        elif kind == "dmg":
            if tx is not None and ty is not None and len(wrec["sightlines"]) < 40:
                wrec["sightlines"].append([sx, sy, tx, ty, 0])

    # 5. Write outputs
    teams_dir = out_dir / "teams"
    teams_dir.mkdir(parents=True, exist_ok=True)

    index_teams = []
    total_casts_emitted = 0
    total_op_rounds_emitted = 0

    for tid in selected_tids:
        tmeta = teams_rows.get(tid, {"name": f"Team {tid}"})
        tname = tmeta["name"]
        circuit = infer_circuit(tid)
        is_c9 = tid in CLOUD9_TEAM_IDS

        team_maps_payload: dict[str, Any] = {}
        team_rounds_sum = 0
        team_casts_sum = 0
        team_op_rounds_sum = 0
        team_predictability_scores: list[float] = []

        # Maps this team actually played
        played_maps = sorted(
            [m for (t_i, m), stats in team_map_games.items() if t_i == tid and stats["games"] > 0 and m in maps_out],
            key=lambda m: -team_map_games[(tid, m)]["games"],
        )

        for mname in played_maps:
            gstats = team_map_games[(tid, mname)]
            r_def = all_team_map_rounds.get((tid, mname, "defender"), 0)
            r_atk = all_team_map_rounds.get((tid, mname, "attacker"), 0)
            if r_def + r_atk == 0:
                continue
            team_rounds_sum += r_def + r_atk

            # Utility section by side
            util_by_side: dict[str, Any] = {}
            map_tendencies: list[dict[str, Any]] = []
            map_hz5 = 0
            map_casts = 0
            map_gap_snapped = 0

            for side, r_total in (("defender", r_def), ("attacker", r_atk)):
                if r_total == 0:
                    continue
                items = []
                # Gather all (ability, tier, agent) entries for (tid, mname, side)
                matching_keys = [
                    k for k in util_acc.keys()
                    if k[0] == tid and k[1] == mname and k[2] == side
                ]
                for key in matching_keys:
                    _, _, _, ab, tier, agent = key
                    rec = util_acc[key]
                    k_rounds = len(rec["rounds"])
                    if rec["casts"] < 3:
                        continue
                    map_casts += rec["casts"]
                    map_hz5 += rec["hz5"]
                    map_gap_snapped += rec["gapSnapped"]
                    team_casts_sum += rec["casts"]

                    # Top sector by unique rounds
                    top_sec_name, top_sec_rounds = max(
                        rec["sectorRounds"].items(),
                        key=lambda kv: len(kv[1]),
                    )
                    sec_k = len(top_sec_rounds)
                    sec_pct = round(100.0 * sec_k / max(r_total, 1), 1)
                    sec_coords = rec["sectorCoords"][top_sec_name]
                    avg_x = round(sum(p[0] for p in sec_coords) / len(sec_coords), 4)
                    avg_y = round(sum(p[1] for p in sec_coords) / len(sec_coords), 4)

                    ent = normalized_entropy([len(v) for v in rec["sectorRounds"].values()])
                    predictability = round((1.0 - ent) * 100.0, 1)
                    if tier == "placeable" and k_rounds >= 5:
                        team_predictability_scores.append(predictability)

                    # Top cast & projected heat cells (compact for instant web load)
                    cast_cells = [
                        [gx, gy, cnt, len(rec["castBinRounds"][(gx, gy)])]
                        for (gx, gy), cnt in rec["castBins"].most_common(24)
                    ]
                    proj_cells = [
                        [gx, gy, cnt, len(rec["projBinRounds"][(gx, gy)])]
                        for (gx, gy), cnt in rec["projBins"].most_common(24)
                    ]
                    # Top directional cast -> aim vectors
                    rays_sorted = sorted(rec["rays"].items(), key=lambda kv: -kv[1][4])[:8]
                    vectors = [
                        [
                            round(v[0] / v[4], 4),
                            round(v[1] / v[4], 4),
                            round(v[2] / v[4], 4),
                            round(v[3] / v[4], 4),
                            v[4],
                            len(v[5]),
                            rk[4],
                        ]
                        for rk, v in rays_sorted
                    ]

                    items.append({
                        "ability": ab,
                        "tier": tier,
                        "agent": agent,
                        "casts": rec["casts"],
                        "roundsUsed": k_rounds,
                        "roundsTotal": r_total,
                        "useRate": round(100.0 * k_rounds / max(r_total, 1), 1),
                        "hz5Share": round(100.0 * rec["hz5"] / max(rec["casts"], 1), 1),
                        "gapSnapped": rec["gapSnapped"],
                        "entropy": ent,
                        "predictability": predictability,
                        "topSector": {
                            "sector": top_sec_name,
                            "rounds": sec_k,
                            "roundsTotal": r_total,
                            "pct": sec_pct,
                            "x": avg_x,
                            "y": avg_y,
                        },
                        "castCells": cast_cells,
                        "projCells": proj_cells,
                        "vectors": vectors,
                    })

                    # Candidate tactical tendency card (prioritize placeables & high frequency!)
                    tier_boost = 1.45 if tier == "placeable" else (1.15 if tier == "recon" else 1.0)
                    if sec_k >= 4 and sec_pct >= 22.0:
                        map_tendencies.append({
                            "score": sec_pct * math.log1p(sec_k) * tier_boost,
                            "kind": "utility",
                            "side": side,
                            "tier": tier,
                            "subject": f"{agent.capitalize()} · {ab}",
                            "sector": top_sec_name,
                            "headline": f"{tname} ({side}) uses {ab} ({agent.capitalize()}) at {top_sec_name} in {sec_k}/{r_total} rounds ({sec_pct:.0f}%)",
                            "evidence": f"{sec_k}/{r_total} {side} rounds · {gstats['games']} maps · {round(100.0 * rec['hz5'] / max(rec['casts'], 1))}% 5 Hz",
                            "predictability": predictability,
                            "counter": generate_antistrat_text(is_c9, "utility", tname, ab, top_sec_name, sec_k, r_total, sec_pct),
                        })

                items.sort(key=lambda x: (TIER_ORDER.index(x["tier"]) if x["tier"] in TIER_ORDER else 9, -x["casts"]))
                util_by_side[side] = {
                    "roundsTotal": r_total,
                    "items": items,
                }

            # Weapons section (Operator / Outlaw / Odin)
            weapons_payload: dict[str, Any] = {}
            for w in TRACKED_WEAPONS:
                w_by_side: dict[str, Any] = {}
                for side, r_total in (("defender", r_def), ("attacker", r_atk)):
                    if r_total == 0:
                        continue
                    loadouts = sorted(all_weapon_rounds.get((tid, mname, side, w), []))
                    r_held = len(loadouts)
                    if w == "operator":
                        team_op_rounds_sum += r_held
                    buy_rate = round(100.0 * r_held / max(r_total, 1), 1)
                    med_loadout = round(loadouts[len(loadouts) // 2]) if loadouts else 0
                    p25_loadout = round(loadouts[len(loadouts) // 4]) if loadouts else 0

                    # Holders on this map & side
                    holders = []
                    for (ht, hm, hs, hw, hp, ha), hcnt in all_weapon_holders.items():
                        if ht == tid and hm == mname and hs == side and hw == w:
                            cb = weap_holder_combat[(ht, hm, hs, hw, hp, ha)]
                            holders.append({
                                "player": hp,
                                "agent": ha,
                                "roundsHeld": hcnt,
                                "sharePct": round(100.0 * hcnt / max(r_held, 1), 1),
                                "kills": cb["kills"],
                                "deaths": cb["deaths"],
                                "firstKills": cb["firstKills"],
                                "firstDeaths": cb["firstDeaths"],
                            })
                    holders.sort(key=lambda x: -x["roundsHeld"])

                    # Handoffs
                    handoffs = [
                        {"from": fp, "to": tp, "count": cnt}
                        for (ht, hm, hs, hw, fp, tp), cnt in all_weapon_handoffs.items()
                        if ht == tid and hm == mname and hs == side and hw == w
                    ]
                    handoffs.sort(key=lambda x: -x["count"])

                    # Round-clock windows (setup + live 0-20s / 20-40s / 40s+)
                    windows_out: dict[str, Any] = {}
                    for wb in ("setup", "0-20s", "20-40s", "40s+"):
                        wrec = weap_win_acc.get((tid, mname, side, w, wb))
                        if not wrec or wrec["events"] == 0:
                            windows_out[wb] = {
                                "events": 0, "roundsActive": 0, "kills": 0, "deaths": 0,
                                "firstKills": 0, "firstDeaths": 0, "heatCells": [], "sightlines": [], "topSector": None,
                            }
                            continue
                        top_s, top_c = wrec["sectorCounts"].most_common(1)[0]
                        windows_out[wb] = {
                            "events": wrec["events"],
                            "roundsActive": len(wrec["rounds"]),
                            "kills": wrec["kills"],
                            "deaths": wrec["deaths"],
                            "firstKills": wrec["firstKills"],
                            "firstDeaths": wrec["firstDeaths"],
                            "heatCells": [[gx, gy, cnt] for (gx, gy), cnt in wrec["bins"].most_common(28)],
                            "sightlines": wrec["sightlines"][:20],
                            "topSector": {
                                "sector": top_s,
                                "count": top_c,
                                "sharePct": round(100.0 * top_c / max(wrec["events"], 1), 1),
                            },
                        }

                    # Compare live 0-20s vs 20-40s active round share (direct answer to judge prompt!)
                    early_r = windows_out["0-20s"]["roundsActive"]
                    mid_r = windows_out["20-40s"]["roundsActive"]
                    early_pct = round(100.0 * early_r / max(r_held, 1), 1) if r_held else 0.0
                    mid_pct = round(100.0 * mid_r / max(r_held, 1), 1) if r_held else 0.0
                    top_early_sec = (
                        (windows_out["0-20s"]["topSector"] or {}).get("sector")
                        or (windows_out["setup"]["topSector"] or {}).get("sector")
                        or (windows_out["20-40s"]["topSector"] or {}).get("sector")
                        or "Mid / Connector"
                    )

                    w_by_side[side] = {
                        "roundsTotal": r_total,
                        "roundsHeld": r_held,
                        "buyRate": buy_rate,
                        "medianTeamLoadout": med_loadout,
                        "p25TeamLoadout": p25_loadout,
                        "holders": holders,
                        "handoffCount": sum(h["count"] for h in handoffs),
                        "handoffs": handoffs[:8],
                        "earlyActivePct": early_pct,
                        "midActivePct": mid_pct,
                        "windows": windows_out,
                    }

                    if w == "operator" and r_held >= 3 and holders:
                        primary = holders[0]
                        map_tendencies.append({
                            "score": (buy_rate + 35.0) * math.log1p(r_held),
                            "kind": "weapon",
                            "side": side,
                            "tier": "operator",
                            "subject": f"{primary['player']} ({primary['agent'].capitalize()}) · Operator",
                            "sector": top_early_sec,
                            "headline": (
                                f"{tname}'s primary Operator ({primary['player']}) holds {top_early_sec} "
                                f"in {early_pct:.0f}% of 0–20s Op rounds vs {mid_pct:.0f}% in 20–40s ({r_held}/{r_total} {side} rounds)"
                            ),
                            "evidence": (
                                f"{r_held}/{r_total} {side} rounds ({buy_rate:.0f}% buy) · "
                                f"FK/FD {primary['firstKills']}/{primary['firstDeaths']} · {gstats['games']} maps"
                            ),
                            "predictability": round(min(99.0, max(early_pct, buy_rate * 2.0)), 1),
                            "counter": generate_antistrat_text(
                                is_c9, "weapon", tname, "Operator", top_early_sec,
                                r_held, r_total, buy_rate, early_pct, mid_pct,
                            ),
                        })

                weapons_payload[w] = w_by_side

            map_tendencies.sort(key=lambda x: -x["score"])
            for t_item in map_tendencies:
                t_item.pop("score", None)

            team_maps_payload[mname] = {
                "map": mname,
                "games": gstats["games"],
                "wins": gstats["wins"],
                "losses": gstats["games"] - gstats["wins"],
                "winRate": round(100.0 * gstats["wins"] / max(gstats["games"], 1), 1),
                "roundsDef": r_def,
                "roundsAtk": r_atk,
                "totalCasts": map_casts,
                "hz5Share": round(100.0 * map_hz5 / max(map_casts, 1), 1),
                "gapSnappedCount": map_gap_snapped,
                "utility": util_by_side,
                "weapons": weapons_payload,
                "tendencies": map_tendencies[:6],
            }

        total_casts_emitted += team_casts_sum
        total_op_rounds_emitted += team_op_rounds_sum
        avg_pred = (
            round(sum(team_predictability_scores) / len(team_predictability_scores), 1)
            if team_predictability_scores
            else 50.0
        )

        team_doc = {
            "teamId": tid,
            "name": tname,
            "circuit": circuit,
            "isCloud9": is_c9,
            "gamesPlayed": team_total_games[tid],
            "roundsPlayed": team_rounds_sum,
            "totalCasts": team_casts_sum,
            "operatorRounds": team_op_rounds_sum,
            "avgPlaceablePredictability": avg_pred,
            "events": sorted(team_events[tid]),
            "mapOrder": list(team_maps_payload.keys()),
            "maps": team_maps_payload,
        }
        (teams_dir / f"{tid}.json").write_text(
            json.dumps(team_doc, separators=(",", ":")), encoding="utf-8"
        )

        index_teams.append({
            "teamId": tid,
            "name": tname,
            "circuit": circuit,
            "isCloud9": is_c9,
            "gamesPlayed": team_total_games[tid],
            "roundsPlayed": team_rounds_sum,
            "totalCasts": team_casts_sum,
            "operatorRounds": team_op_rounds_sum,
            "avgPlaceablePredictability": avg_pred,
            "maps": list(team_maps_payload.keys()),
        })

    # Sort index teams: Cloud9 first, then VCT Americas by games, then GC NA, then Masters
    circuit_rank = {"VCT Americas": 0, "Game Changers NA": 1, "VALORANT Masters": 2}
    index_teams.sort(key=lambda t: (0 if t["isCloud9"] else 1, circuit_rank.get(t["circuit"], 9), -t["gamesPlayed"]))

    index_payload = {
        "schemaVersion": "1.0.0",
        "generatedNote": "Aggregated tactical statistics built offline from GRID Esports Telemetry + 3D Ability Spatial Supplements (zero raw event feeds).",
        "summary": {
            "seriesProcessed": len(tasks),
            "validMaps": len(maps_out),
            "teamsIndexed": len(index_teams),
            "totalAbilityCasts": total_casts_emitted,
            "totalOperatorRounds": total_op_rounds_emitted,
        },
        "calibratedThrowDistances": calibrated_dist_cm,
        "teams": index_teams,
        "maps": sorted(maps_out.keys()),
    }

    (out_dir / "maps.json").write_text(json.dumps(maps_out, separators=(",", ":")), encoding="utf-8")
    (out_dir / "index.json").write_text(json.dumps(index_payload, indent=2), encoding="utf-8")
    return index_payload


def main() -> int:
    parser = argparse.ArgumentParser(description="Build SiteSight aggregated VALORANT scouting JSON from local GRID starter repo.")
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=Path(os.environ.get("STL_DATA_DIR", "../stl-hackathon-2026-grid-starter")),
        help="Path to local clone of cloud9esports/stl-hackathon-2026-grid-starter",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path("public/data"),
        help="Output directory for compact aggregated JSON files",
    )
    parser.add_argument("--workers", type=int, default=max(2, min(8, (os.cpu_count() or 4))))
    parser.add_argument("--max-series", type=int, default=None, help="Optional cap for fast smoke tests")
    args = parser.parse_args()

    if not (args.data_dir / "val" / "series.csv").exists():
        print(f"ERROR: val/series.csv not found under {args.data_dir}", file=sys.stderr)
        return 1

    args.out_dir.mkdir(parents=True, exist_ok=True)
    summary = build_all(args.data_dir, args.out_dir, args.workers, args.max_series)
    print("[ETL] COMPLETE:", json.dumps(summary["summary"], indent=2))
    print("[ETL] Calibrated throw distances:", len(summary["calibratedThrowDistances"]), "abilities")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
