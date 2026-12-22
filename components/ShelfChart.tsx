"use client";
import { useState } from "react";
import type { ShelfSeries } from "@/lib/forecast";
import { dayOf, niceDay } from "@/lib/time";

const W = 360, H = 150, L = 30, R = 8, T = 10, B = 24;

/** One product per chart, so the line never needs a legend. */
export function ShelfChart({ series, now, from, to, colour, name }: { series: ShelfSeries; now: number; from: number; to: number; colour: string; name: string }) {
  const [at, setAt] = useState<number | null>(null);
  const all = [...series.past, ...series.future];
  const max = Math.max(10, ...all.map((p) => p.level));
  const top = Math.ceil(max / 10) * 10;
  const x = (t: number) => L + ((t - from) / (to - from)) * (W - L - R);
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const path = (ps: { t: number; level: number }[]) => ps.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.level).toFixed(1)}`).join("");

  function levelAt(t: number): number | null {
    for (let i = all.length - 1; i > 0; i--) {
      const a = all[i - 1]!, b = all[i]!;
      if (a.t <= t && t <= b.t && b.t > a.t) return a.level + ((b.level - a.level) * (t - a.t)) / (b.t - a.t);
    }
    return null;
  }
  const level = at === null ? null : levelAt(at);
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setAt(Math.min(to, Math.max(from, from + ((px - L) / (W - L - R)) * (to - from))));
  };
  const key = (e: React.KeyboardEvent) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    setAt((a) => Math.min(to, Math.max(from, (a ?? now) + d * 86_400_000)));
  };

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0} aria-label={`${name} on the shelf over time. Use left and right arrow keys to read values.`}
        onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
        {[0, top / 2, top].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#d3dcd5" />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="12" fill="#52615a">{v}</text>
          </g>
        ))}
        <line x1={x(now)} x2={x(now)} y1={T} y2={H - B} stroke="#52615a" />
        <text x={x(now)} y={H - 7} textAnchor="middle" fontSize="12" fontWeight="600" fill="#14201a">Today</text>
        <text x={L} y={H - 7} fontSize="12" fill="#52615a">{niceDay(dayOf(new Date(from))).replace(/^\w+,? /, "")}</text>
        <text x={W - R} y={H - 7} textAnchor="end" fontSize="12" fill="#52615a">{niceDay(dayOf(new Date(to))).replace(/^\w+,? /, "")}</text>
        <path d={path(series.past)} fill="none" stroke={colour} strokeWidth="2" strokeLinejoin="round" />
        <path d={path(series.future)} fill="none" stroke={colour} strokeWidth="2" strokeDasharray="4 4" />
        {series.counts.map((c) => <circle key={c.t} cx={x(c.t)} cy={y(c.level)} r="4" fill={colour} stroke="#fff" strokeWidth="2" />)}
        {at !== null && level !== null && (
          <><line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="#14201a" /><circle cx={x(at)} cy={y(level)} r="5" fill={colour} stroke="#fff" strokeWidth="2" /></>
        )}
      </svg>
      {at !== null && level !== null && (
        <div className="tip" role="status" style={{ left: `${Math.min(84, Math.max(16, (x(at) / W) * 100))}%` }}>
          <strong className="num">{at > now ? "about " : ""}{Math.round(level)} packets</strong> {niceDay(dayOf(new Date(at)))}
        </div>
      )}
    </figure>
  );
}
