"use client";

import { useMemo, useState, type ReactNode } from "react";
import { usdc } from "@/lib/client";

// Cara LP mendapat uang, dilihat dari banyak penerbangan sekaligus (bukan satu polis): sebagian besar penerbangan
// tepat waktu dan preminya menjadi milik LP, plus kalkulator ilustrasi bulan biasa.

const PREMIUM = 10;
const FEE = 1; // 10% ke treasury
const EXPECTED_PAYOUT = 7; // harga rute menargetkan santunan ~70% dari premi
const LP_SHARE = PREMIUM - FEE - EXPECTED_PAYOUT; // 2 dari tiap 10
const ON_TIME = 86; // dari 100 penerbangan: santunan 5× premi untuk ~14% yang telat ≈ 70% premi
// Penerbangan telat disebar (bukan dikumpulkan di ujung): 37 koprima dengan 100, jadi tepat 100 − ON_TIME titik.
const isLate = (i: number) => (i * 37) % 100 < 100 - ON_TIME;

export function LpExplainer({ navMicro, unit }: { navMicro: number; unit: string }) {
  return (
    <div className="space-y-5">
      <section className="px-1 py-6 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[13px] text-fog">How LPs earn</p>
            <h2 className="display mt-2 text-4xl sm:text-5xl">Most flights land on time.</h2>
          </div>
          <p className="max-w-sm text-sm text-mist">
            Every cover premium goes into the pool. When the flight lands on time, that premium becomes LP money.
          </p>
        </div>

        {/* 100 penerbangan yang dilindungi, selebar section */}
        <div className="mt-10 grid grid-cols-10 gap-2.5 sm:grid-cols-20 sm:gap-3" aria-hidden>
          {Array.from({ length: 100 }, (_, i) => (
            <span key={i} className={`aspect-square w-full rounded-full ${isLate(i) ? "bg-jet" : "bg-cash/80"}`} />
          ))}
        </div>
        <p className="mt-5 flex flex-wrap gap-x-6 gap-y-1 text-[13px] text-mist">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-cash/80" />
            {ON_TIME} of 100 on time: premium stays in the pool
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-jet" />
            {100 - ON_TIME} late: traveller gets paid
          </span>
        </p>

        <div className="mt-12 grid gap-6 border-t border-line pt-6 sm:grid-cols-3">
          <Point title="Paid in any token">Travellers pay with the token they like. It reaches the pool as {unit}.</Point>
          <Point title="Your share grows">On-time premiums raise the share price. Nothing to claim: you take it when you withdraw.</Point>
          <Point title="Risk is capped">
            Each route is priced from its delay history, and exposure is limited per flight and per airport.
          </Point>
        </div>
      </section>

      <EarningsCalculator navMicro={navMicro} unit={unit} />
    </div>
  );
}

function Point({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-sm font-medium text-ink">{title}</p>
      <p className="mt-1 text-[13px] leading-relaxed text-fog">{children}</p>
    </div>
  );
}

// Ilustrasi, bukan janji: hasil bulan biasa dari asumsi harga (santunan ≈ 70% premi).
function EarningsCalculator({ navMicro, unit }: { navMicro: number; unit: string }) {
  const [deposit, setDeposit] = useState(1000);
  const [perDay, setPerDay] = useState(100);
  const avgPremium = 5;
  const calc = useMemo(() => {
    const nav = navMicro / 1e6;
    const share = deposit / (nav + deposit);
    const monthlyPremium = perDay * 30 * avgPremium;
    const typical = monthlyPremium * (LP_SHARE / PREMIUM) * share;
    return { share, monthlyPremium, typical };
  }, [deposit, perDay, navMicro]);
  const fill = (v: number, min: number, max: number) => `${((v - min) / (max - min)) * 100}%`;

  return (
    <div className="card rounded-[32px] p-6 sm:p-9">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[13px] text-fog">Illustration</p>
          <h3 className="display mt-2 text-3xl sm:text-4xl">What could a month look like?</h3>
        </div>
        <p className="max-w-xs text-xs text-fog">Based on the pricing target and an average premium of {avgPremium} {unit}. Not a forecast.</p>
      </div>
      <div className="mt-8 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-7">
          <label className="block space-y-3">
            <span className="flex items-baseline justify-between">
              <span className="micro">Your deposit</span>
              <span className="display text-2xl tabular-nums">
                {deposit.toLocaleString("en-US")} <span className="font-sans text-sm text-fog">{unit}</span>
              </span>
            </span>
            <input
              type="range"
              min={100}
              max={50_000}
              step={100}
              value={deposit}
              onChange={(e) => setDeposit(Number(e.target.value))}
              className="premium"
              style={{ ["--fill" as string]: fill(deposit, 100, 50_000) }}
              aria-label="Deposit"
            />
          </label>
          <label className="block space-y-3">
            <span className="flex items-baseline justify-between">
              <span className="micro">Policies sold per day</span>
              <span className="display text-2xl tabular-nums">{perDay}</span>
            </span>
            <input
              type="range"
              min={10}
              max={1000}
              step={10}
              value={perDay}
              onChange={(e) => setPerDay(Number(e.target.value))}
              className="premium"
              style={{ ["--fill" as string]: fill(perDay, 10, 1000) }}
              aria-label="Policies per day"
            />
          </label>
          <p className="text-xs text-fog">
            You would own <b className="font-medium text-ink">{(calc.share * 100).toFixed(2)}%</b> of the pool. Premiums sold per month:{" "}
            {usdc(calc.monthlyPremium * 1e6, 0)} {unit}.
          </p>
        </div>
        <div className="flex flex-col justify-between rounded-[26px] bg-mint/20 p-5 sm:p-6">
          <div>
            <p className="micro text-cash">Typical month</p>
            <p className="mt-1 text-xs text-fog">at the pricing target, after payouts and fees</p>
          </div>
          <div className="mt-6">
            <p className="display text-4xl tabular-nums text-cash">
              +{calc.typical.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}
            </p>
            <p className="text-xs text-mist">
              {unit} · +{((calc.typical / deposit) * 100).toFixed(2)}% on your deposit
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
