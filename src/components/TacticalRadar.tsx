import React, { useMemo, useState } from "react";
import type { MapGeometry, SniperSightline } from "../types/scouting";
import type { MergedHeatCell, MergedVector } from "../lib/analytics";
import { TIER_META, formatAbilityName } from "../lib/analytics";

interface TacticalRadarProps {
  geometry: MapGeometry;
  heatCells: MergedHeatCell[];
  accentColor: string;
  mode: "utility" | "weapon";
  vectors?: MergedVector[];
  showVectors?: boolean;
  sightlines?: SniperSightline[];
  showSightlines?: boolean;
  roundsDenominator: number;
  subtitle: string;
  hz5Share?: number;
}

const VIEW_SIZE = 560;
const PAD = 34;
const INNER = VIEW_SIZE - PAD * 2;

function toSvg(nx: number, ny: number): [number, number] {
  return [PAD + nx * INNER, PAD + (1 - ny) * INNER];
}

export const TacticalRadar: React.FC<TacticalRadarProps> = ({
  geometry,
  heatCells,
  accentColor,
  mode,
  vectors = [],
  showVectors = true,
  sightlines = [],
  showSightlines = true,
  roundsDenominator,
  subtitle,
  hz5Share,
}) => {
  const [hoveredCell, setHoveredCell] = useState<{
    x: number;
    y: number;
    title: string;
    detail: string;
  } | null>(null);

  const floorStep = INNER / geometry.floorGridSize;
  const heatStep = INNER / geometry.heatGridSize;

  const visibleCells = useMemo(() => heatCells.slice(0, 80), [heatCells]);

  return (
    <div className="relative rounded-xl border border-slate-700/60 bg-[#070B14] p-3 shadow-xl">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-display text-sm font-semibold tracking-wide text-slate-100">
              {geometry.displayName.toUpperCase()} TACTICAL RADAR
            </span>
            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono-data text-[10px] text-slate-300">
              {geometry.siteCount}-SITE BLUEPRINT
            </span>
          </div>
          <p className="text-xs text-slate-400">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          {hz5Share !== undefined && (
            <span
              className="rounded-md border border-slate-700 bg-slate-900/90 px-2 py-0.5 font-mono-data text-[11px] text-slate-200"
              title="Share of casts from 5 Hz (200 ms) spatial feeds vs 1 Hz (1000 ms) VCT Americas 2025 feeds"
            >
              5 Hz precision:{" "}
              <strong className={hz5Share >= 50 ? "text-teal-400" : "text-amber-400"}>
                {hz5Share.toFixed(0)}%
              </strong>
            </span>
          )}
          <span className="rounded-md border border-slate-700 bg-slate-900/90 px-2 py-0.5 font-mono-data text-[11px] text-slate-300">
            N = {roundsDenominator} rds
          </span>
        </div>
      </div>

      <div className="relative mx-auto aspect-square w-full max-w-[540px] overflow-hidden rounded-lg border border-slate-800 bg-[#050811]">
        <svg
          viewBox={`0 0 ${VIEW_SIZE} ${VIEW_SIZE}`}
          className="h-full w-full select-none"
          role="img"
          aria-label={`${geometry.displayName} tactical heatmap`}
          onMouseLeave={() => setHoveredCell(null)}
        >
          <defs>
            <pattern id="radar-grid" width="28" height="28" patternUnits="userSpaceOnUse">
              <path
                d="M 28 0 L 0 0 0 28"
                fill="none"
                stroke="rgba(148,163,184,0.06)"
                strokeWidth="1"
              />
            </pattern>
            <filter id="heat-glow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="5.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <marker
              id="aim-arrow"
              markerWidth="6"
              markerHeight="6"
              refX="5"
              refY="3"
              orient="auto"
            >
              <path d="M0,0.5 L5.5,3 L0,5.5 Z" fill="#E2E8F0" fillOpacity="0.9" />
            </marker>
            <marker
              id="kill-arrow"
              markerWidth="6"
              markerHeight="6"
              refX="5"
              refY="3"
              orient="auto"
            >
              <path d="M0,0.5 L5.5,3 L0,5.5 Z" fill="#F43F5E" />
            </marker>
          </defs>

          {/* Subtle blueprint coordinate grid */}
          <rect width={VIEW_SIZE} height={VIEW_SIZE} fill="url(#radar-grid)" />

          {/* Copyright-clean playable floor geometry derived directly from 1,983 pro matches */}
          <g>
            {geometry.floorCells.map(([gx, gy, dens], idx) => {
              const x = PAD + gx * floorStep;
              const y = PAD + (geometry.floorGridSize - 1 - gy) * floorStep;
              const alpha = 0.08 + Math.min(0.28, dens * 0.36);
              return (
                <rect
                  key={idx}
                  x={x}
                  y={y}
                  width={floorStep + 0.6}
                  height={floorStep + 0.6}
                  fill={`rgba(56, 189, 248, ${alpha.toFixed(3)})`}
                  stroke="rgba(14, 165, 233, 0.07)"
                  strokeWidth="0.35"
                />
              );
            })}
          </g>

          {/* Heatmap layer */}
          <g filter="url(#heat-glow)">
            {visibleCells.map((cell, idx) => {
              const cx = PAD + (cell.gx + 0.5) * heatStep;
              const cy = PAD + (geometry.heatGridSize - 0.5 - cell.gy) * heatStep;
              const radius = 5 + cell.intensity * 13;
              const opacity = 0.22 + cell.intensity * 0.68;
              return (
                <circle
                  key={`hc-${idx}`}
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill={accentColor}
                  fillOpacity={opacity}
                  stroke="#F8FAFC"
                  strokeOpacity={cell.intensity > 0.6 ? 0.45 : 0}
                  strokeWidth={1}
                  className="cursor-pointer transition-opacity"
                  onMouseEnter={() =>
                    setHoveredCell({
                      x: cx,
                      y: cy,
                      title: `${cell.count} events (${cell.uniqueRounds} rds)`,
                      detail:
                        roundsDenominator > 0
                          ? `${Math.min(100, Math.round((1000 * cell.uniqueRounds) / roundsDenominator) / 10)}% of filtered rounds`
                          : "Hotspot bin",
                    })
                  }
                />
              );
            })}
          </g>

          {/* Utility 3D Aim-Ray Vectors (Exact Cast Origin -> Aim-Ray Projected Zone) */}
          {mode === "utility" && showVectors && (
            <g>
              {vectors.map((v, idx) => {
                const [x1, y1] = toSvg(v.cx, v.cy);
                const [x2, y2] = toSvg(v.px, v.py);
                const dist = Math.hypot(x2 - x1, y2 - y1);
                if (dist < 3) return null;
                const tierColor = TIER_META[v.tier]?.color ?? accentColor;
                return (
                  <g
                    key={`vec-${idx}`}
                    className="cursor-pointer"
                    onMouseEnter={() =>
                      setHoveredCell({
                        x: (x1 + x2) / 2,
                        y: (y1 + y2) / 2,
                        title: `${formatAbilityName(v.ability)} → ${v.sector}`,
                        detail: `${v.count} casts across ${v.uniqueRounds} rds`,
                      })
                    }
                  >
                    <circle cx={x1} cy={y1} r={3.2} fill="#F8FAFC" stroke={tierColor} strokeWidth={1.6} />
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="#E2E8F0"
                      strokeOpacity={0.82}
                      strokeWidth={Math.min(3.2, 1.3 + v.count / 18)}
                      markerEnd="url(#aim-arrow)"
                    />
                  </g>
                );
              })}
            </g>
          )}

          {/* Operator / Weapon Exact Sightlines (Shooter -> Target) */}
          {mode === "weapon" && showSightlines && (
            <g>
              {sightlines.map(([sx, sy, tx, ty, killed], idx) => {
                const [x1, y1] = toSvg(sx, sy);
                const [x2, y2] = toSvg(tx, ty);
                const isKill = killed === 1;
                return (
                  <g key={`sl-${idx}`}>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={isKill ? "#F43F5E" : "#C27803"}
                      strokeOpacity={isKill ? 0.85 : 0.45}
                      strokeWidth={isKill ? 1.8 : 1.1}
                      strokeDasharray={isKill ? undefined : "4 3"}
                      markerEnd={isKill ? "url(#kill-arrow)" : undefined}
                    />
                    <circle
                      cx={x1}
                      cy={y1}
                      r={isKill ? 3.4 : 2.2}
                      fill={isKill ? "#F8FAFC" : "#C27803"}
                      stroke={isKill ? "#F43F5E" : "#090E1A"}
                      strokeWidth={1.2}
                    />
                  </g>
                );
              })}
            </g>
          )}

          {/* Spawn Orientation Markers */}
          {geometry.spawns.defender && (() => {
            const [dx, dy] = toSvg(geometry.spawns.defender[0], geometry.spawns.defender[1]);
            return (
              <g transform={`translate(${dx}, ${dy})`}>
                <rect x={-18} y={-9} width={36} height={18} rx={4} fill="#0F172A" stroke="#0D9488" strokeWidth={1.2} />
                <text
                  textAnchor="middle"
                  dy="4"
                  fill="#5EEAD4"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                >
                  DEF
                </text>
              </g>
            );
          })()}

          {geometry.spawns.attacker && (() => {
            const [ax, ay] = toSvg(geometry.spawns.attacker[0], geometry.spawns.attacker[1]);
            return (
              <g transform={`translate(${ax}, ${ay})`}>
                <rect x={-18} y={-9} width={36} height={18} rx={4} fill="#0F172A" stroke="#F43F5E" strokeWidth={1.2} />
                <text
                  textAnchor="middle"
                  dy="4"
                  fill="#FDA4AF"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="700"
                >
                  ATK
                </text>
              </g>
            );
          })()}

          {/* Auto-Clustered Bomb Sites (from real pro plantBomb events) */}
          {geometry.sites.map((site) => {
            const [sx, sy] = toSvg(site.x, site.y);
            const letter = site.label.replace("Site ", "");
            return (
              <g key={site.label} transform={`translate(${sx}, ${sy})`}>
                <circle
                  r={22}
                  fill="rgba(2, 132, 199, 0.09)"
                  stroke="rgba(56, 189, 248, 0.55)"
                  strokeDasharray="3 3"
                  strokeWidth={1.2}
                />
                <circle r={11} fill="#090E1A" stroke="#38BDF8" strokeWidth={1.6} />
                <text
                  textAnchor="middle"
                  dy="4"
                  fill="#F8FAFC"
                  fontSize="11"
                  fontFamily="Space Grotesk, sans-serif"
                  fontWeight="700"
                >
                  {letter}
                </text>
              </g>
            );
          })}

          {/* Interactive hover callout */}
          {hoveredCell && (
            <g
              transform={`translate(${Math.min(VIEW_SIZE - 175, Math.max(12, hoveredCell.x + 10))}, ${Math.max(18, hoveredCell.y - 42)})`}
              pointerEvents="none"
            >
              <rect
                width={165}
                height={38}
                rx={6}
                fill="#0F172A"
                fillOpacity={0.96}
                stroke="#38BDF8"
                strokeWidth={1}
              />
              <text x={8} y={15} fill="#F8FAFC" fontSize="10.5" fontWeight="600">
                {hoveredCell.title}
              </text>
              <text x={8} y={29} fill="#94A3B8" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
                {hoveredCell.detail}
              </text>
            </g>
          )}
        </svg>

        {visibleCells.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/60">
            <p className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300">
              No spatial events match this filter combination.
            </p>
          </div>
        )}
      </div>

      {/* Explicit CVD-safe Legend */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: accentColor }} />
            Density Heatmap
          </span>
          {mode === "utility" ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full border border-sky-400 bg-white" />
              Cast Origin → 3D Aim Ray
            </span>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-4 bg-rose-500" />
                Kill Sightline
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-4 border-t border-dashed border-amber-500" />
                Damage Tag
              </span>
            </>
          )}
        </div>
        <span className="font-mono-data text-[10px] text-slate-500">
          Floor geometry: {geometry.totalPlants} pro plants · zero Riot assets
        </span>
      </div>
    </div>
  );
};
