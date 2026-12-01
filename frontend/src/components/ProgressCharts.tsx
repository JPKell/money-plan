"use client";
/**
 * Purpose: Render theme-aware SVG bar and line/area progress charts for income, spending, debts, and wealth.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/ProgressCharts.test.tsx
 * Invariants: Pure presentational SVG charts driven solely by props; zero external charting runtime dependencies.
 */

import { formatCurrency } from "../lib/format";
import { CollapsibleCard } from "./CollapsibleCard";

function chartCardId(prefix: string, title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/\(\d{4}-\d{2}\)/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${prefix}-${slug || "chart"}`;
}

export interface BarChartDatum {
  label: string;
  value: number;
  sublabel?: string;
  tone?: "primary" | "secondary" | "positive" | "danger";
}

export interface BarChartCardProps {
  title: string;
  subtitle?: string;
  currency?: string;
  data: BarChartDatum[];
  emptyMessage?: string;
}

function barFill(tone: BarChartDatum["tone"]): string {
  switch (tone) {
    case "positive":
      return "#10b981";
    case "danger":
      return "#ef4444";
    case "secondary":
      return "var(--chart-secondary, #0f766e)";
    default:
      return "var(--chart-primary, #2563eb)";
  }
}

export function BarChartCard({
  title,
  subtitle,
  currency = "CAD",
  data,
  emptyMessage = "Add entries to see your visual progress chart.",
}: BarChartCardProps) {
  const maxVal = Math.max(...data.map((d) => Math.abs(d.value)), 1);

  return (
    <CollapsibleCard
      cardId={chartCardId("bar-chart", title)}
      dataComponent="bar-chart-card"
      headingAs="h3"
      title={title}
      subtitle={subtitle}
    >
      {data.length === 0 ? (
        <p className="text-sm text-slate-500">{emptyMessage}</p>
      ) : (
        <div className="space-y-3" role="img" aria-label={title}>
          {data.map((item) => {
            const pct = Math.min(100, Math.max(2, (Math.abs(item.value) / maxVal) * 100));
            return (
              <div key={item.label} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-slate-800">
                    {item.label}
                    {item.sublabel && (
                      <span className="ml-1.5 font-normal text-slate-500">{item.sublabel}</span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono font-semibold text-slate-900">
                    {formatCurrency(item.value.toFixed(2), currency)}
                  </span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${pct}%`, backgroundColor: barFill(item.tone) }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </CollapsibleCard>
  );
}

export interface LineChartPoint {
  label: string;
  value: number;
  secondaryValue?: number;
}

export interface LineChartCardProps {
  title: string;
  subtitle?: string;
  currency?: string;
  points: LineChartPoint[];
  primaryLabel?: string;
  secondaryLabel?: string;
  emptyMessage?: string;
  valueFormatter?: (value: number) => string;
}

export function LineChartCard({
  title,
  subtitle,
  currency = "CAD",
  points,
  primaryLabel = "Projected",
  secondaryLabel,
  emptyMessage = "Add data to generate a trajectory chart.",
  valueFormatter,
}: LineChartCardProps) {
  const formatVal = valueFormatter ?? ((v: number) => formatCurrency(v.toFixed(2), currency));
  const width = 560;
  const height = 190;
  const padX = 16;
  const padTop = 18;
  const padBottom = 28;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const allValues = points.flatMap((p) =>
    p.secondaryValue !== undefined ? [p.value, p.secondaryValue] : [p.value],
  );
  const maxVal = Math.max(...allValues, 1);
  const minVal = Math.min(...allValues, 0);
  const range = Math.max(maxVal - minVal, 1);

  const toX = (idx: number) =>
    points.length <= 1 ? padX + plotW / 2 : padX + (idx / (points.length - 1)) * plotW;
  const toY = (val: number) => padTop + plotH - ((val - minVal) / range) * plotH;

  const primaryCoords = points.map((p, i) => `${toX(i).toFixed(1)},${toY(p.value).toFixed(1)}`);
  const areaCoords =
    points.length > 0
      ? [
          `${toX(0).toFixed(1)},${(padTop + plotH).toFixed(1)}`,
          ...primaryCoords,
          `${toX(points.length - 1).toFixed(1)},${(padTop + plotH).toFixed(1)}`,
        ].join(" ")
      : "";

  const hasSecondary = points.some((p) => p.secondaryValue !== undefined);
  const secondaryCoords = hasSecondary
    ? points.map((p, i) => `${toX(i).toFixed(1)},${toY(p.secondaryValue ?? 0).toFixed(1)}`)
    : [];

  const firstPt = points[0];
  const midPt = points[Math.floor(points.length / 2)];
  const lastPt = points[points.length - 1];

  return (
    <CollapsibleCard
      cardId={chartCardId("line-chart", title)}
      dataComponent="line-chart-card"
      headingAs="h3"
      title={title}
      subtitle={subtitle}
      headerActions={
        points.length > 0 ? (
          <div className="flex items-center gap-3 text-xs text-slate-600">
            <span className="flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: "var(--chart-primary, #2563eb)" }}
              />
              {primaryLabel}
            </span>
            {hasSecondary && secondaryLabel && (
              <span className="flex items-center gap-1.5">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: "var(--chart-secondary, #0f766e)" }}
                />
                {secondaryLabel}
              </span>
            )}
          </div>
        ) : undefined
      }
    >

      {points.length === 0 ? (
        <p className="text-sm text-slate-500">{emptyMessage}</p>
      ) : (
        <div>
          <div className="mb-1 flex justify-between font-mono text-[11px] text-slate-500">
            <span>Max: {formatVal(maxVal)}</span>
            <span>End: {formatVal(lastPt?.value ?? 0)}</span>
          </div>
          <svg
            role="img"
            aria-label={title}
            viewBox={`0 0 ${width} ${height}`}
            className="h-48 w-full overflow-visible"
          >
            {[0, 0.5, 1].map((frac) => {
              const y = padTop + frac * plotH;
              return (
                <line
                  key={frac}
                  x1={padX}
                  x2={width - padX}
                  y1={y}
                  y2={y}
                  stroke="var(--border-color, #e2e8f0)"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
              );
            })}
            <polygon points={areaCoords} fill="var(--chart-primary, #2563eb)" fillOpacity="0.14" />
            <polyline
              fill="none"
              stroke="var(--chart-primary, #2563eb)"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={primaryCoords.join(" ")}
            />
            {hasSecondary && (
              <polyline
                fill="none"
                stroke="var(--chart-secondary, #0f766e)"
                strokeWidth="2"
                strokeDasharray="5 4"
                strokeLinejoin="round"
                points={secondaryCoords.join(" ")}
              />
            )}
            {firstPt && (
              <text
                x={padX}
                y={height - 6}
                fontSize="11"
                fill="var(--text-muted, #64748b)"
              >
                {firstPt.label}
              </text>
            )}
            {midPt && points.length > 2 && (
              <text
                x={width / 2}
                y={height - 6}
                textAnchor="middle"
                fontSize="11"
                fill="var(--text-muted, #64748b)"
              >
                {midPt.label}
              </text>
            )}
            {lastPt && points.length > 1 && (
              <text
                x={width - padX}
                y={height - 6}
                textAnchor="end"
                fontSize="11"
                fill="var(--text-muted, #64748b)"
              >
                {lastPt.label}
              </text>
            )}
          </svg>
        </div>
      )}
    </CollapsibleCard>
  );
}

export interface MultiSeriesItem {
  id: string;
  label: string;
  color: string;
  values: number[];
}

export interface MultiSeriesChartCardProps {
  title: string;
  subtitle?: string;
  currency?: string;
  xLabels: string[];
  series: MultiSeriesItem[];
  activeSeriesIds: string[];
  onToggleSeries: (seriesId: string) => void;
  mode: "line" | "bar";
  onModeChange: (mode: "line" | "bar") => void;
}

export function MultiSeriesChartCard({
  title,
  subtitle,
  currency = "CAD",
  xLabels,
  series,
  activeSeriesIds,
  onToggleSeries,
  mode,
  onModeChange,
}: MultiSeriesChartCardProps) {
  const visibleSeries = series.filter((s) => activeSeriesIds.includes(s.id));
  const allVals = visibleSeries.flatMap((s) => s.values);
  const maxVal = Math.max(...allVals, 1);
  const minVal = Math.min(...allVals, 0);
  const range = Math.max(maxVal - minVal, 1);

  const width = 620;
  const height = 220;
  const padX = 24;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const toX = (idx: number) =>
    xLabels.length <= 1 ? padX + plotW / 2 : padX + (idx / (xLabels.length - 1)) * plotW;
  const toY = (val: number) => padTop + plotH - ((val - minVal) / range) * plotH;

  return (
    <CollapsibleCard
      cardId={chartCardId("multi-series-chart", title)}
      dataComponent="multi-series-chart-card"
      headingAs="h3"
      title={title}
      subtitle={subtitle}
      headerActions={
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs">
          <button
            type="button"
            onClick={() => onModeChange("bar")}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              mode === "bar" ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Grouped Bars
          </button>
          <button
            type="button"
            onClick={() => onModeChange("line")}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              mode === "line" ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Multi-Line
          </button>
        </div>
      }
    >

      {/* Series toggles */}
      <div className="mt-3 flex flex-wrap gap-2">
        {series.map((s) => {
          const active = activeSeriesIds.includes(s.id);
          return (
            <label
              key={s.id}
              className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                active
                  ? "border-slate-300 bg-slate-50 text-slate-900"
                  : "border-slate-200 text-slate-500 opacity-65"
              }`}
            >
              <input
                type="checkbox"
                checked={active}
                onChange={() => onToggleSeries(s.id)}
                className="sr-only"
              />
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: s.color }}
              />
              {s.label}
            </label>
          );
        })}
      </div>

      {visibleSeries.length === 0 || xLabels.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">
          Select at least one metric above to overlay on the graph.
        </p>
      ) : (
        <div className="mt-4">
          <div className="mb-1 flex justify-between font-mono text-[11px] text-slate-500">
            <span>Peak: {formatCurrency(maxVal.toFixed(2), currency)}</span>
            <span>Min: {formatCurrency(minVal.toFixed(2), currency)}</span>
          </div>
          <svg
            role="img"
            aria-label={title}
            viewBox={`0 0 ${width} ${height}`}
            className="h-56 w-full overflow-visible"
          >
            {[0, 0.5, 1].map((frac) => {
              const y = padTop + frac * plotH;
              return (
                <line
                  key={frac}
                  x1={padX}
                  x2={width - padX}
                  y1={y}
                  y2={y}
                  stroke="var(--border-color, #e2e8f0)"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
              );
            })}

            {mode === "line"
              ? visibleSeries.map((s) => {
                  const pts = s.values
                    .map((v, i) => `${toX(i).toFixed(1)},${toY(v).toFixed(1)}`)
                    .join(" ");
                  return (
                    <g key={s.id}>
                      <polyline
                        fill="none"
                        stroke={s.color}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={pts}
                      />
                      {s.values.map((v, i) => (
                        <circle
                          key={`${s.id}-${i}`}
                          cx={toX(i)}
                          cy={toY(v)}
                          r="3.2"
                          fill={s.color}
                        />
                      ))}
                    </g>
                  );
                })
              : xLabels.map((lbl, xIdx) => {
                  const groupW = plotW / Math.max(xLabels.length, 1);
                  const usableW = Math.min(groupW * 0.78, 120);
                  const barW = Math.max(6, usableW / Math.max(visibleSeries.length, 1) - 3);
                  const groupStart = padX + xIdx * groupW + (groupW - usableW) / 2;
                  const zeroY = toY(Math.max(0, minVal));
                  return (
                    <g key={lbl}>
                      {visibleSeries.map((s, sIdx) => {
                        const val = s.values[xIdx] ?? 0;
                        const yVal = toY(val);
                        const topY = Math.min(yVal, zeroY);
                        const barH = Math.max(2, Math.abs(zeroY - yVal));
                        return (
                          <rect
                            key={`${lbl}-${s.id}`}
                            x={groupStart + sIdx * (barW + 3)}
                            y={topY}
                            width={barW}
                            height={barH}
                            rx="3"
                            fill={s.color}
                          />
                        );
                      })}
                    </g>
                  );
                })}

            {xLabels.map((lbl, idx) => {
              const x =
                mode === "bar"
                  ? padX + (idx + 0.5) * (plotW / Math.max(xLabels.length, 1))
                  : toX(idx);
              return (
                <text
                  key={`${lbl}-${idx}`}
                  x={x}
                  y={height - 6}
                  textAnchor="middle"
                  fontSize="11"
                  fill="var(--text-muted, #64748b)"
                >
                  {lbl}
                </text>
              );
            })}
          </svg>
        </div>
      )}
    </CollapsibleCard>
  );
}
