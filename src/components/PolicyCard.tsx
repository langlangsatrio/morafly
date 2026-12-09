"use client";

import Link from "next/link";
import { fmtClock, fmtTime, fmtToken, shortAddr, usdc, type PolicyDetail } from "@/lib/client";
import { PlaneIcon, SplitFlap } from "./ui";

const KIND_LABEL: Record<string, string> = {
  paid: "Payout sent",
  closed: "Policy closed, locked capital released",
  refunded: "Premium refunded (minus the 10% fee)",
  expired: "Policy expired, locked capital released",
};

const THRESHOLD = 60;
const SCALE = 120;

function headline(d: PolicyDetail) {
  const { policy: p, flight: f } = d;
  const delay = f?.delayMinutes ?? 0;
  if (p.status === "paid") return { text: "Paid out", tone: "cash" as const };
  if (p.status === "closed") return { text: "Closed · no payout", tone: "fog" as const };
  if (p.status === "refunded") return { text: "Refunded · premium returned", tone: "fog" as const };
  if (f?.status === "void") return { text: "Cancelled · refunding premium", tone: "fog" as const };
  if (f?.status === "cancelled") return { text: "Cancelled · paying out", tone: "flap" as const };
  if (delay >= THRESHOLD) return { text: "Threshold hit · paying out", tone: "flap" as const };
  if (delay > 0) return { text: "Delayed · watching", tone: "flap" as const };
  return { text: "Covered · watching", tone: "jet" as const };
}

const TONE = {
  cash: "bg-mint/25 text-cash",
  flap: "bg-flap/10 text-flap",
  fog: "bg-ink/[0.05] text-fog",
  jet: "bg-jet/10 text-jet-deep",
};

export function PolicyCard({ d, compact }: { d: PolicyDetail; compact?: boolean }) {
  const { policy: p, flight: f, route } = d;
  const delay = f?.delayMinutes ?? 0;
  const h = headline(d);
  const paid = d.history.find((x) => x.kind === "paid");
  const boardStatus =
    f?.status === "cancelled" || f?.status === "void" ? "CANCELLED" : f?.status === "departed" ? "DEPARTED" : delay > 0 ? "DELAYED" : "ON TIME";
  const boardTone = f?.status === "cancelled" || f?.status === "void" ? "text-alert" : delay > 0 ? "text-flap" : "text-cash";
  const flown = f?.status === "departed" || p.status === "paid";
  // Demo yang meniru penerbangan asli: tampilkan nomor aslinya, dengan label bahwa hasilnya disimulasikan.
  const flightLabel = route?.mirrorOf ?? route?.flightNumber;

  return (
    <div className="card relative overflow-hidden rounded-[32px] transition-shadow duration-500 hover:shadow-[0_1px_2px_rgba(11,11,14,0.04),0_30px_60px_-28px_rgba(11,11,14,0.22)]">
      {p.status === "paid" && !compact && <Confetti />}
      <div className="grid md:grid-cols-[1fr_270px]">
        {/* Badan boarding pass */}
        <div className="p-6 sm:p-8">
          <div className="flex items-center justify-between gap-3">
            <p className="micro">
              <span className="hidden sm:inline">mora.fly · </span>Boarding pass
            </p>
            <span className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${TONE[h.tone]}`}>{h.text}</span>
          </div>

          <div className="mt-7 flex items-center gap-4">
            <div>
              <p className="display text-5xl sm:text-6xl">{route?.origin ?? "···"}</p>
              <p className="mt-1 text-xs text-fog">{f ? fmtClock(f.scheduledDep) : ""}</p>
            </div>
            <div className="relative flex-1">
              <div className="border-t border-dashed border-ink/20" />
              <span
                className={`absolute top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-ink text-white shadow-md transition-all duration-1000 ease-out-soft ${
                  flown ? "left-[calc(100%-2.25rem)]" : "left-0"
                }`}
              >
                <PlaneIcon className="h-4 w-4 rotate-90" />
              </span>
            </div>
            <div className="text-right">
              <p className="display text-5xl sm:text-6xl">{route?.destination ?? "···"}</p>
              <p className="mt-1 text-xs text-fog">{flightLabel ?? p.flightKey}</p>
            </div>
          </div>

          <div className="mt-7 grid grid-cols-3 gap-4 text-sm">
            <Field label="Flight" value={flightLabel ?? "–"} mono />
            <Field label="Departs" value={f ? fmtTime(f.scheduledDep) : "–"} />
            <Field label="Premium" value={`${usdc(p.premium)} USDC`} />
          </div>
          {route?.mirrorOf && (
            <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-jet/[0.07] px-3 py-1 text-[11px] text-jet-deep">
              Demo of real flight {route.mirrorOf}: real route &amp; schedule, simulated outcome
            </p>
          )}

          {!compact && f && (
            <>
              <div className="perforation -mx-8 my-7" />
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <SplitFlap text={boardStatus} length={9} className={`text-sm ${boardTone}`} />
                  <SplitFlap text={delay > 0 ? `+${delay} MIN` : "+0 MIN"} length={8} className="text-sm text-flap" />
                </div>
                {p.status === "active" && f.status !== "cancelled" && <DelayMeter delay={delay} />}
                <p className="text-xs text-fog">Last update {fmtTime(f.lastUpdate)} · keeper checks every few minutes</p>
              </div>
            </>
          )}
        </div>

        {/* Stub */}
        <div
          className={`relative border-t border-dashed border-ink/10 p-6 transition-colors duration-700 sm:p-7 md:border-l md:border-t-0 ${
            p.status === "paid" ? "bg-mint/16" : "bg-canvas/70"
          }`}
        >
          <p className="micro">{p.status === "paid" ? "Paid out" : "Payout if late"}</p>
          <p className={`display mt-3 text-5xl tabular-nums leading-none ${p.status === "closed" || p.status === "refunded" ? "text-fog line-through" : "text-cash"}`}>
            {usdc(p.payout)}
          </p>
          <p className="mt-1.5 text-sm text-fog">USDC</p>
          {paid?.tokenAmount && (
            <p className="mt-4 rounded-2xl bg-white px-3 py-2.5 text-xs text-mist">
              Delivered as <b className="font-medium text-ink">{fmtToken(paid.tokenAmount)} {paid.payoutSymbol}</b> at $
              {paid.priceUsd?.toPrecision(4)} · price data by CoinGecko
            </p>
          )}
          <dl className="mt-6 space-y-2.5 text-xs">
            <div className="flex justify-between">
              <dt className="text-fog">Wallet</dt>
              <dd className="font-mono text-mist">{shortAddr(p.owner)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-fog">Policy</dt>
              <dd className="font-mono text-mist">{shortAddr(p.id)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-fog">Bought</dt>
              <dd className="text-mist">{fmtTime(p.createdAt)}</dd>
            </div>
          </dl>
          {compact && (
            <Link
              href={`/policy/${p.id}`}
              className="btn-ink mt-6 inline-flex h-9 items-center rounded-full px-4 text-sm font-medium transition-all duration-300"
            >
              Open pass →
            </Link>
          )}
        </div>
      </div>

      {!compact && d.history.length > 0 && (
        <div className="border-t border-ink/[0.06] px-6 py-5 sm:px-8">
          <p className="micro mb-3">Activity</p>
          <ol className="space-y-3">
            {d.history.map((x) => (
              <li key={x.tx} className="animate-rise flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2.5">
                  <span className={`h-2 w-2 rounded-full ${x.kind === "paid" || x.kind === "refunded" ? "bg-cash" : "bg-fog"}`} />
                  <span className="text-ink">{KIND_LABEL[x.kind] ?? x.kind}</span>
                  {x.amount > 0 && <b className="font-medium tabular-nums text-cash">+{usdc(x.amount)} USDC</b>}
                </span>
                <span className="text-xs text-fog">
                  {fmtTime(x.at)} ·{" "}
                  {x.explorer ? (
                    <a href={x.explorer} target="_blank" rel="noreferrer" className="text-jet-deep hover:underline">
                      view tx ↗
                    </a>
                  ) : (
                    <span className="font-mono">{x.tx.slice(0, 14)}</span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <p className="micro">{label}</p>
      <p className={`mt-1.5 text-ink ${mono ? "font-mono" : ""}`}>{value}</p>
    </div>
  );
}

function DelayMeter({ delay }: { delay: number }) {
  const pct = Math.min(100, (delay / SCALE) * 100);
  const hit = delay >= THRESHOLD;
  return (
    <div>
      <div className="relative h-2 rounded-full bg-ink/[0.07]">
        <div
          className={`h-full rounded-full transition-all duration-1000 ease-out-soft ${hit ? "bg-cash" : "bg-ink"}`}
          style={{ width: `${Math.max(pct, 1.5)}%` }}
        />
        <div className="absolute -top-1.5 left-1/2 h-5 w-px bg-ink/40" />
      </div>
      <div className="mt-2 flex justify-between font-mono text-[11px] text-fog">
        <span>0</span>
        <span className="text-ink">60 min · payout</span>
        <span>120</span>
      </div>
      <p className="mt-3 text-sm text-mist">
        {hit ? "Threshold reached. The payout is on its way." : `${THRESHOLD - delay} more minutes of delay triggers your payout.`}
      </p>
    </div>
  );
}

const CONFETTI_COLORS = ["#0d9e6b", "#f5a83a", "#14f195", "#f5b544", "#1e1b23"];

function Confetti() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {Array.from({ length: 28 }, (_, i) => (
        <span
          key={i}
          className="absolute top-0 block h-2.5 w-1.5 rounded-sm"
          style={{
            left: `${(i * 37) % 100}%`,
            background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
            animation: `confetti ${1.6 + (i % 5) * 0.25}s ease-in ${(i % 7) * 0.08}s both`,
          }}
        />
      ))}
    </div>
  );
}
