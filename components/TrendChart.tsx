"use client";

import { useState } from "react";
import { formatCents } from "@/lib/money";
import { monthLabel } from "@/lib/dates";

type Point = { month: string; incomeCents: number; spendingCents: number; netCents: number };

const H = 220;
const PAD = { top: 12, right: 8, bottom: 28, left: 56 };

function niceMax(v: number) {
  if (v <= 0) return 100_00;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
}

/** Grouped bars: income (series 1) vs spending (series 2) per month, with hover tooltip. */
export function TrendChart({ data }: { data: Point[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = Math.max(320, data.length * 72 + PAD.left + PAD.right);
  const max = niceMax(Math.max(...data.map((d) => Math.max(d.incomeCents, d.spendingCents)), 0));
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const slot = innerW / Math.max(data.length, 1);
  const barW = Math.min(22, (slot - 18) / 2);
  const y = (c: number) => PAD.top + innerH - (Math.max(c, 0) / max) * innerH;
  const ticks = [0, max / 2, max];

  const bar = (x: number, v: number, color: string) => {
    const top = y(v);
    const h = PAD.top + innerH - top;
    if (h <= 0) return null;
    const r = Math.min(4, h);
    // rounded data-end, square at the baseline
    return (
      <path
        d={`M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${top + h} Z`}
        fill={color}
      />
    );
  };

  return (
    <div className="relative">
      <div className="flex items-center gap-4 text-xs text-muted mb-2">
        <span className="inline-flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-sm" style={{ background: "var(--series-1)" }} />Income</span>
        <span className="inline-flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-sm" style={{ background: "var(--series-2)" }} />Spending</span>
      </div>
      <div className="overflow-x-auto">
        <svg width={W} height={H} role="img" aria-label="Income and spending by month" className="block">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth={1} />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--p-muted)" className="num">
                {formatCents(t, { whole: true })}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = PAD.left + slot * i + slot / 2;
            const x1 = cx - barW - 1; // 2px gap between the pair
            const x2 = cx + 1;
            return (
              <g key={d.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}>
                <rect x={cx - slot / 2} y={PAD.top} width={slot} height={innerH} fill={hover === i ? "var(--p-surface-2)" : "transparent"} />
                {bar(x1, d.incomeCents, "var(--series-1)")}
                {bar(x2, d.spendingCents, "var(--series-2)")}
                <text x={cx} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--p-muted)">{monthLabel(d.month, "short")}</text>
              </g>
            );
          })}
        </svg>
      </div>
      {hover !== null && data[hover] && (
        <div
          className="pointer-events-none absolute top-8 card shadow-sm px-3 py-2 text-xs space-y-0.5 min-w-40"
          style={{ left: Math.min(PAD.left + slot * hover + slot / 2 + 12, W - 170) }}
        >
          <p className="font-semibold text-ink">{monthLabel(data[hover].month)}</p>
          <p className="flex justify-between gap-4"><span className="text-muted">Income</span><span className="num">{formatCents(data[hover].incomeCents)}</span></p>
          <p className="flex justify-between gap-4"><span className="text-muted">Spending</span><span className="num">{formatCents(data[hover].spendingCents)}</span></p>
          <p className="flex justify-between gap-4 border-t border-line pt-0.5"><span className="text-muted">Net</span><span className="num">{formatCents(data[hover].netCents, { sign: true })}</span></p>
        </div>
      )}
    </div>
  );
}
