"""Unit and invariant tests for SiteSight GRID VALORANT ETL."""

from __future__ import annotations

import math
from etl.build_aggregates import (
    assign_sector,
    bin_xy,
    classify_ability,
    clock_bucket,
    kmeans_2d,
    norm_xy,
    normalized_entropy,
    project_aim_ray,
    resolve_supplement_pose,
)


def test_gap_exceeded_snaps_to_closest_frame_never_interpolated():
    rec = {
        "quality": "gap_exceeded",
        "frame_before": {"offset_ms": -80, "position": {"x": 100.0, "y": 200.0, "z": 0.0}, "view": {"x": 1.0, "y": 0.0, "z": 0.0}},
        "frame_after": {"offset_ms": 14500, "position": {"x": 9999.0, "y": 9999.0, "z": 0.0}, "view": {"x": 0.0, "y": 1.0, "z": 0.0}},
        "interpolated": {"position": {"x": 5000.0, "y": 5000.0, "z": 0.0}, "view": {"x": 0.7, "y": 0.7, "z": 0.0}},
    }
    pos, view, is_5hz, gap_snapped = resolve_supplement_pose(rec)
    assert gap_snapped is True
    assert pos == {"x": 100.0, "y": 200.0, "z": 0.0}
    assert view == {"x": 1.0, "y": 0.0, "z": 0.0}
    assert is_5hz is False


def test_ok_quality_uses_interpolated_and_detects_5hz_vs_1hz():
    rec_5hz = {
        "quality": "ok",
        "frame_before": {"offset_ms": -100, "position": {"x": 0, "y": 0}},
        "frame_after": {"offset_ms": 100, "position": {"x": 10, "y": 0}},
        "interpolated": {"position": {"x": 5.0, "y": 0.0}, "view": {"x": 1.0, "y": 0.0}},
    }
    pos, _, is_5hz, gap_snapped = resolve_supplement_pose(rec_5hz)
    assert pos == {"x": 5.0, "y": 0.0}
    assert is_5hz is True
    assert gap_snapped is False

    rec_1hz = {
        "quality": "ok",
        "frame_before": {"offset_ms": -400, "position": {"x": 0, "y": 0}},
        "frame_after": {"offset_ms": 600, "position": {"x": 10, "y": 0}},
        "interpolated": {"position": {"x": 4.0, "y": 0.0}, "view": {"x": 1.0, "y": 0.0}},
    }
    _, _, is_5hz_1, _ = resolve_supplement_pose(rec_1hz)
    assert is_5hz_1 is False


def test_project_aim_ray_clamps_to_map_bounds():
    bounds = {"min": {"x": 0.0, "y": -1000.0}, "max": {"x": 1000.0, "y": 1000.0}}
    px, py = project_aim_ray({"x": 900.0, "y": 0.0}, {"x": 1.0, "y": 0.0}, 500.0, bounds)
    assert px == 1000.0
    assert math.isclose(py, 0.0)


def test_clock_bucket_boundaries():
    assert clock_bucket(0.0) == "0-20s"
    assert clock_bucket(19.99) == "0-20s"
    assert clock_bucket(20.0) == "20-40s"
    assert clock_bucket(39.99) == "20-40s"
    assert clock_bucket(40.0) == "40s+"
    assert clock_bucket(95.0) == "40s+"


def test_entropy_and_kmeans_and_sectors():
    assert normalized_entropy([10]) == 0.0
    assert normalized_entropy([10, 10, 10, 10]) == 1.0
    assert 0.0 < normalized_entropy([18, 2]) < 0.6

    pts = [(0.2, 0.2)] * 10 + [(0.8, 0.8)] * 10
    clusters = kmeans_2d(pts, 2)
    assert len(clusters) == 2
    assert sum(c[2] for c in clusters) == 20

    sites = [{"label": "Site A", "x": 0.2, "y": 0.2}, {"label": "Site B", "x": 0.8, "y": 0.8}]
    assert assign_sector(0.22, 0.21, sites, (0.5, 0.1), (0.5, 0.9)) == "Site A Zone"
    assert assign_sector(0.5, 0.5, sites, (0.5, 0.05), (0.5, 0.95)) == "Mid / Connector"


def test_classify_ability_and_norm_bins():
    assert classify_ability("trapwire") == "placeable"
    assert classify_ability("recon-bolt") == "recon"
    assert classify_ability("dark-cover") == "smoke"
    assert classify_ability("nanoswarm") == "stall"
    assert classify_ability("flashpoint") == "flash"
    bounds = {"min": {"x": -500.0, "y": -500.0}, "max": {"x": 500.0, "y": 500.0}}
    nx, ny = norm_xy(0.0, 0.0, bounds)
    assert (nx, ny) == (0.5, 0.5)
    assert bin_xy(nx, ny, 48) == (24, 24)
