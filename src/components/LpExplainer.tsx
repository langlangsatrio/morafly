"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { shortAddr, usdc } from "@/lib/client";
import { PlaneIcon } from "./ui";

// Bagan cara LP mendapat uang: satu premi diikuti dari pembeli sampai ke nilai share,
// lalu dibagi ke tiap LP sesuai porsinya, plus kalkulator ilustrasi.

const PREMIUM = 10;
const FEE = 1; // 10% ke treasury
const NET = PREMIUM - FEE; // 9 ditahan sebagai cadangan
const PAYOUT = 50;
const EXPECTED_PAYOUT = 7; // harga rute menargetkan santunan ~70% dari premi
const LP_COLORS = ["#1e1b23", "#f5a83a", "#0d9e6b", "#d9770b", "#b18cf5", "#e1484f", "#74747e"];

type Lp = { owner: string; pct: number };
type Scenario = "ontime" | "late";

export function LpExplainer({ lps, navMicro, unit }: { lps: Lp[]; navMicro: number; unit: string }) {
  const [scenario, setScenario] = useState<Scenario>("ontime");
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => setScenario((s) => (s === "ontime" ? "late" : "ontime")), 4200);
    return () => clearInterval(t);
  }, [paused]);

  const delta = scenario === "ontime" ? NET : NET - PAYOUT; // +9 atau −41 untuk seluruh LP
  const top = lps.slice(0, 6);
  const rest = Math.max(0, 1 - top.reduce((a, l) => a + l.pct, 0));

  return (
    <div className="space-y-5">
      {/* 1. Alur satu premi */}
      <div
        className="card relative overflow-hidden rounded-[32px] p-6 sm:p-9"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <div className="blob -right-24 -top-24 h-72 w-72 bg-[#cfd2ff]/60" />
        <div className="blob -bottom-24 -left-16 h-72 w-72 bg-[#ecc6b5]/60 [animation-delay:-6s]" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[13px] text-fog">How LPs earn</p>
            <h2 className="display mt-2 text-4xl sm:text-5xl">Follow one premium.</h2>
          </div>
          <div className="relative grid grid-cols-2 rounded-full bg-canvas p-1 text-[13px]">
            <span
              className="absolute bottom-1 left-1 top-1 w-[calc(50%-0.25rem)] rounded-full bg-white shadow-[0_2px_10px_rgba(11,11,14,0.08)] transition-transform duration-500 ease-out-soft"
              style={{ transform: scenario === "late" ? "translateX(100%)" : "none" }}
            />
            {(
              [
                ["ontime", "On time"],
                ["late", "Late or cancelled"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setScenario(k);
                  setPaused(true);
                }}
                className={`relative z-10 rounded-full px-4 py-2 transition-colors ${scenario === k ? "text-ink" : "text-fog hover:text-mist"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative mt-9 grid items-stretch gap-3 lg:grid-cols-[1fr_72px_1.1fr_72px_1.25fr] lg:gap-0">
          {/* Pembeli */}
          <Node>
            <p className="micro">Traveller pays</p>
            <div className="mt-3 flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-ink text-white">
                <PlaneIcon className="h-4 w-4 rotate-45" />
              </span>
              <div>
                <p className="display text-3xl tabular-nums">{PREMIUM}.00</p>
                <p className="text-xs text-fog">premium, any token → {unit}</p>
              </div>
            </div>
          </Node>

          <Connector tone="ink" />

          {/* Cadangan + biaya */}
          <Node>
            <p className="micro">Pool reserve</p>
            <p className="display mt-3 text-3xl tabular-nums">{NET}.00</p>
            <p className="text-xs text-fog">held until the flight settles, not LP money yet</p>
            <div className="mt-4 flex items-center justify-between rounded-2xl bg-canvas px-3 py-2 text-xs">
              <span className="text-fog">Protocol fee 10%</span>
              <span className="font-medium tabular-nums">{FEE}.00 → treasury</span>
            </div>
            <div className="mt-2 flex items-center justify-between rounded-2xl bg-canvas px-3 py-2 text-xs">
              <span className="text-fog">Payout locked</span>
              <span className="font-medium tabular-nums">{PAYOUT}.00 from LP capital</span>
            </div>
          </Node>

          <Connector tone={scenario === "ontime" ? "cash" : "flap"} />

          {/* Hasil */}
          <div
            key={scenario}
            className={`animate-swap rounded-[26px] p-5 sm:p-6 ${
              scenario === "ontime" ? "bg-mint/22 ring-1 ring-cash/15" : "bg-flap/[0.09] ring-1 ring-flap/15"
            }`}
          >
            <p className={`micro ${scenario === "ontime" ? "text-cash" : "text-flap"}`}>
              {scenario === "ontime" ? "Flight on time" : "60+ min late or cancelled"}
            </p>
            <p className={`display mt-3 text-4xl tabular-nums ${scenario === "ontime" ? "text-cash" : "text-flap"}`}>
              {delta > 0 ? "+" : "−"}
              {Math.abs(delta)}.00
            </p>
            <p className="text-sm text-mist">for all LPs together</p>
            <div className="mt-4 space-y-1.5 text-xs text-mist">
              {scenario === "ontime" ? (
                <>
                  <Row k="Reserve released" v={`+${NET}.00`} />
                  <Row k="Payout lock released" v="no cost" />
                  <Row k="Share price" v="goes up ↑" strong />
                </>
              ) : (
                <>
                  <Row k="Payout to traveller" v={`−${PAYOUT}.00`} />
                  <Row k="Reserve covers part" v={`+${NET}.00`} />
                  <Row k="Share price" v="goes down ↓" strong />
                </>
              )}
            </div>
          </div>
        </div>

        {/* Pembagian ke LP */}
        <div className="relative mt-8 rounded-[26px] bg-white/80 p-5 ring-1 ring-ink/[0.06] backdrop-blur sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-medium">Split by share, automatically</p>
            <p className="text-xs text-fog">No claiming. It shows up in the share price, and you take it home when you withdraw.</p>
          </div>
          <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-ink/[0.06]">
            {top.map((l, i) => (
              <span
                key={l.owner}
                className="h-full transition-[width] duration-1000 ease-out-soft first:rounded-l-full"
                style={{ width: `${l.pct * 100}%`, background: LP_COLORS[i % LP_COLORS.length], opacity: 0.9 - i * 0.06 }}
              />
            ))}
            {rest > 0.001 && <span className="h-full bg-ink/15" style={{ width: `${rest * 100}%` }} />}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {top.map((l, i) => {
              const share = delta * l.pct;
              return (
                <div key={l.owner} className="rounded-2xl bg-canvas px-3 py-2.5">
                  <p className="flex items-center gap-1.5 text-[11px] text-fog">
                    <span className="h-2 w-2 rounded-full" style={{ background: LP_COLORS[i % LP_COLORS.length] }} />
                    <span className="font-mono">{shortAddr(l.owner)}</span>
                  </p>
                  <p className="mt-1 text-xs text-mist">{(l.pct * 100).toFixed(1)}%</p>
                  <p
                    key={`${scenario}-${l.owner}`}
                    className={`animate-swap font-mono text-sm tabular-nums ${share >= 0 ? "text-cash" : "text-flap"}`}
                  >
                    {share >= 0 ? "+" : "−"}
                    {Math.abs(share).toFixed(2)}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Rata-rata */}
        <div className="relative mt-5 rounded-[26px] bg-ink p-5 text-white sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-medium">On average, per {PREMIUM}.00 premium</p>
            <p className="text-xs text-white/55">Routes are priced so payouts take about 70% of premiums</p>
          </div>
          <div className="mt-4 flex h-9 overflow-hidden rounded-full text-[11px] font-medium">
            <Seg w={(FEE / PREMIUM) * 100} bg="bg-white/15" label={`${FEE} fee`} />
            <Seg w={(EXPECTED_PAYOUT / PREMIUM) * 100} bg="bg-[#f0a64a]" label={`${EXPECTED_PAYOUT} expected payouts`} dark />
            <Seg w={((NET - EXPECTED_PAYOUT) / PREMIUM) * 100} bg="bg-[#7ef0bb]" label={`${NET - EXPECTED_PAYOUT} LPs`} dark />
          </div>
          <p className="mt-3 text-xs text-white/55">
            LPs keep about {NET - EXPECTED_PAYOUT} of every {PREMIUM} on average (20%). Single days swing: one stormy afternoon can cost
            weeks of premiums, so exposure is capped per policy, per flight and per airport.
          </p>
        </div>
      </div>

      {/* 2. Kalkulator */}
      <EarningsCalculator navMicro={navMicro} unit={unit} />
    </div>
  );
}

function Node({ children }: { children: ReactNode }) {
  return <div className="rounded-[26px] bg-white/85 p-5 ring-1 ring-ink/[0.06] backdrop-blur sm:p-6">{children}</div>;
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3 border-t border-ink/[0.06] pt-1.5">
      <span>{k}</span>
      <span className={`tabular-nums ${strong ? "font-medium text-ink" : ""}`}>{v}</span>
    </div>
  );
}

function Seg({ w, bg, label, dark }: { w: number; bg: string; label: string; dark?: boolean }) {
  return (
    <span className={`grid place-items-center overflow-hidden whitespace-nowrap px-2 ${bg} ${dark ? "text-ink" : "text-white/80"}`} style={{ width: `${w}%` }}>
      <span className="truncate">{label}</span>
    </span>
  );
}

// Garis penghubung dengan titik yang mengalir: mendatar di layar lebar, menurun di HP.
function Connector({ tone }: { tone: "ink" | "cash" | "flap" }) {
  const color = tone === "cash" ? "bg-cash" : tone === "flap" ? "bg-flap" : "bg-ink";
  return (
    <div className="relative grid place-items-center py-1 lg:py-0" aria-hidden>
      <span className="hidden h-px w-full border-t border-dashed border-ink/25 lg:block" />
      <span className="h-8 w-px border-l border-dashed border-ink/25 lg:hidden" />
      <span className={`flow-dot absolute h-2.5 w-2.5 rounded-full ${color} shadow-[0_0_0_4px_rgba(255,255,255,0.9)] transition-colors duration-500`} />
    </div>
  );
}

// Ilustrasi, bukan janji: dua skenario dari asumsi harga.
function EarningsCalculator({ navMicro, unit }: { navMicro: number; unit: string }) {
  const [deposit, setDeposit] = useState(1000);
  const [perDay, setPerDay] = useState(100);
  const avgPremium = 5;
  const calc = useMemo(() => {
    const nav = navMicro / 1e6;
    const share = deposit / (nav + deposit);
    const monthlyPremium = perDay * 30 * avgPremium;
    const typical = monthlyPremium * ((NET - EXPECTED_PAYOUT) / PREMIUM) * share; // santunan ~70% premi
    const stormy = monthlyPremium * (NET / PREMIUM - 1.3) * share; // santunan 130% premi
    return { share, monthlyPremium, typical, stormy };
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
      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_1.1fr]">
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
        <div className="grid gap-3 sm:grid-cols-2">
          <Outcome
            title="Typical month"
            sub="payouts ≈ 70% of premiums"
            value={calc.typical}
            pct={(calc.typical / deposit) * 100}
            unit={unit}
            tone="cash"
          />
          <Outcome
            title="Stormy month"
            sub="payouts ≈ 130% of premiums"
            value={calc.stormy}
            pct={(calc.stormy / deposit) * 100}
            unit={unit}
            tone="flap"
          />
        </div>
      </div>
    </div>
  );
}

function Outcome({ title, sub, value, pct, unit, tone }: { title: string; sub: string; value: number; pct: number; unit: string; tone: "cash" | "flap" }) {
  return (
    <div className={`flex flex-col justify-between rounded-[26px] p-5 sm:p-6 ${tone === "cash" ? "bg-mint/20" : "bg-flap/[0.08]"}`}>
      <div>
        <p className={`micro ${tone === "cash" ? "text-cash" : "text-flap"}`}>{title}</p>
        <p className="mt-1 text-xs text-fog">{sub}</p>
      </div>
      <div className="mt-6">
        <p className={`display text-4xl tabular-nums ${tone === "cash" ? "text-cash" : "text-flap"}`}>
          {value >= 0 ? "+" : "−"}
          {Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}
        </p>
        <p className="text-xs text-mist">
          {unit} · {pct >= 0 ? "+" : "−"}
          {Math.abs(pct).toFixed(2)}% on your deposit
        </p>
      </div>
    </div>
  );
}
