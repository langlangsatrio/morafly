"use client";

import { useEffect, useRef, useState } from "react";
import { pct, usdc } from "@/lib/client";

export type MarketPoint = { at: string; kind: "listed" | "sold"; price: number; payout: number };

const H = 190;
const PAD = { top: 14, right: 14, bottom: 26, left: 40 };
const LINE = "#9a4f0e"; // jet-deep: emas tua yang terbaca di latar terang

const clock = (d: Date) => d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
const day = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });

// Grafik garis peluang yang tersirat dari harga (harga / santunan) untuk satu penerbangan, dari waktu ke waktu.
// Titik penuh = terjual, titik kosong = dipasang untuk dijual. Garis putus-putus = harga model kita.
export function OddsChart({ points, model }: { points: MarketPoint[]; model: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const data = points.map((p) => ({ ...p, t: new Date(p.at).getTime(), odds: p.payout ? p.price / p.payout : 0 }));
  const t0 = Math.min(...data.map((d) => d.t));
  const t1 = Math.max(...data.map((d) => d.t));
  const span = t1 - t0 || 120_000;
  const yMax = Math.max(0.2, Math.ceil((Math.max(model, ...data.map((d) => d.odds)) * 1.2) / 0.1) * 0.1);
  const iw = Math.max(0, w - PAD.left - PAD.right);
  const ih = H - PAD.top - PAD.bottom;
  const x = (t: number) => PAD.left + (t1 === t0 ? iw / 2 : ((t - t0) / span) * iw);
  const y = (o: number) => PAD.top + ih - (o / yMax) * ih;
  const path = data.map((d, i) => `${i ? "L" : "M"}${x(d.t).toFixed(1)},${y(d.odds).toFixed(1)}`).join("");
  const sameDay = day(new Date(t0)) === day(new Date(t1));
  const tick = (t: number) => (sameDay ? clock(new Date(t)) : day(new Date(t)));
  const last = data[data.length - 1];
  // Angka utama = peluang dari penjualan terakhir. Harga listing hanya permintaan penjual, belum tentu ada pembelinya,
  // jadi tidak dipakai di sini (tetap tampil sebagai titik kosong di grafik).
  const lastSale = [...data].reverse().find((d) => d.kind === "sold");
  const h = hover === null ? null : data[hover];

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    data.forEach((d, i) => {
      if (Math.abs(x(d.t) - px) < Math.abs(x(data[best].t) - px)) best = i;
    });
    setHover(best);
  };

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <p className="text-xs text-fog">{lastSale ? "Odds at last sale" : "No sales yet"}</p>
          <p className="display mt-1 text-3xl tabular-nums">{lastSale ? pct(lastSale.odds) : "–"}</p>
        </div>
        <ul className="flex items-center gap-4 text-xs text-fog">
          <li className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: LINE }} />
            Sold
          </li>
          <li className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full border-2 bg-white" style={{ borderColor: LINE }} />
            Listed
          </li>
          <li className="flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed border-ink/30" />
            Our estimate
          </li>
        </ul>
      </div>

      <div ref={box} className="relative mt-4 w-full min-w-0 overflow-hidden">
        {w > 0 && (
          <svg
            width={w}
            height={H}
            role="img"
            aria-label={`Implied odds moved from ${pct(data[0].odds)} to ${pct(last.odds)} over ${data.length} trades and listings.${lastSale ? ` Last sale: ${pct(lastSale.odds)}.` : ""} Our estimate: ${pct(model)}.`}
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
            className="block touch-none select-none"
          >
            {[0, yMax / 2, yMax].map((v) => (
              <g key={v}>
                <line x1={PAD.left} x2={w - PAD.right} y1={y(v)} y2={y(v)} stroke="rgba(30,27,35,0.06)" />
                <text x={PAD.left - 8} y={y(v)} dy="0.32em" textAnchor="end" className="fill-fog text-[11px] tabular-nums">
                  {pct(v)}
                </text>
              </g>
            ))}
            <line x1={PAD.left} x2={w - PAD.right} y1={y(model)} y2={y(model)} stroke="rgba(30,27,35,0.3)" strokeWidth={1.5} strokeDasharray="4 4" />
            {/* Label model di kiri: titik terbaru (kanan) biasanya paling jauh dari harga awal, jadi kiri lebih lega. */}
            <text x={PAD.left + 6} y={y(model) + (data[0] && y(data[0].odds) < y(model) ? 14 : -6)} className="fill-fog text-[11px]">
              our estimate {pct(model)}
            </text>

            {h && <line x1={x(h.t)} x2={x(h.t)} y1={PAD.top} y2={PAD.top + ih} stroke="rgba(30,27,35,0.15)" />}
            <path d={path} fill="none" stroke={LINE} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {data.map((d, i) => (
              <circle
                key={i}
                cx={x(d.t)}
                cy={y(d.odds)}
                r={hover === i ? 6 : 4.5}
                fill={d.kind === "sold" ? LINE : "#fff"}
                stroke={d.kind === "sold" ? "#fff" : LINE}
                strokeWidth={2}
              />
            ))}

            <text x={PAD.left} y={H - 6} className="fill-fog text-[11px] tabular-nums">
              {tick(t0)}
            </text>
            {t1 !== t0 && (
              <text x={w - PAD.right} y={H - 6} textAnchor="end" className="fill-fog text-[11px] tabular-nums">
                {tick(t1)}
              </text>
            )}
          </svg>
        )}

        {h && (
          <div
            className="pointer-events-none absolute top-0 z-10 w-40 -translate-x-1/2 rounded-2xl bg-ink px-3 py-2 text-xs text-white shadow-lg"
            style={{ left: Math.min(Math.max(x(h.t), 80), w - 80) }}
          >
            <p className="font-medium">
              {h.kind === "sold" ? "Sold" : "Listed"} · {usdc(h.price)} USDC
            </p>
            <p className="mt-0.5 text-white/60">
              {pct(h.odds)} odds · {clock(new Date(h.t))}
            </p>
          </div>
        )}
      </div>

      <table className="sr-only">
        <caption>Price history</caption>
        <thead>
          <tr>
            <th>Time</th>
            <th>Event</th>
            <th>Price (USDC)</th>
            <th>Implied odds</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d, i) => (
            <tr key={i}>
              <td>{new Date(d.t).toLocaleString("en-US")}</td>
              <td>{d.kind}</td>
              <td>{usdc(d.price)}</td>
              <td>{pct(d.odds)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
