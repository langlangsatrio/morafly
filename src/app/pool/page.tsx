"use client";

import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { FaucetButton } from "@/components/FaucetButton";
import { LpExplainer } from "@/components/LpExplainer";
import { useAppConfig } from "@/components/Providers";
import { Button, ErrorText, Reveal, SimNotice, Stat, usePoolUnit, WalletButton } from "@/components/ui";
import { useWalletAction, type ActionPayload } from "@/components/useWalletAction";
import { api, fmtTime, shortAddr, usdc } from "@/lib/client";

// Warna avatar dari alamat wallet (dua warna, gradien).
function avatar(addr: string) {
  const h = [...addr].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
  return `linear-gradient(135deg, hsl(${h} 70% 62%), hsl(${(h + 60) % 360} 70% 52%))`;
}
const explorerAddress = (addr: string, cluster: string) =>
  `https://explorer.solana.com/address/${addr}${cluster === "mainnet-beta" ? "" : `?cluster=${cluster}`}`;

type PoolResp = {
  pool: {
    totalAssets: number;
    locked: number;
    free: number;
    totalShares: number;
    unearned: number;
    nav: number;
    sharePrice: number;
    feesTotal: number;
    premiumsTotal: number;
    payoutsTotal: number;
    createdAt: string | null;
    activePolicies: number;
  };
  returnSinceStart: number;
  lp: { shares: number; value: number; pendingShares: number; unlockAt: string | null } | null;
  lps: { owner: string; shares: number; value: number; pct: number; withdrawing: boolean }[];
  lpCount: number;
  withdrawCooldownSec: number;
  ownerWithdrawAfterSec: number;
  loadedAt?: number;
};

const DONE = { deposit: "Deposit confirmed.", request_withdraw: "Withdrawal requested.", withdraw: "Capital withdrawn." };

export default function PoolPage() {
  const unit = usePoolUnit();
  const cfg = useAppConfig();
  const { publicKey } = useWallet();
  const runAction = useWalletAction();
  const [data, setData] = useState<PoolResp | null>(null);
  const [amount, setAmount] = useState("100");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // Jam untuk tombol Withdraw. Tidak memakai Date.now() saat render (halaman ini di-prerender);
  // waktu muat data dan detak timer di bawah yang dipakai.
  const [tick, setTick] = useState(0);

  // Selama ada permintaan tarik, perbarui jam tiap 5 detik supaya tombol Withdraw aktif sendiri
  // saat masa tunggu selesai (dan nonaktif lagi saat jendelanya habis).

  const load = useCallback(() => {
    const q = publicKey ? `?wallet=${publicKey.toBase58()}` : "";
    api<PoolResp>(`/api/pool${q}`)
      .then((d) => setData({ ...d, loadedAt: Date.now() })).catch((e) => setError(e.message));
  }, [publicKey]);
  useEffect(load, [load]);

  // Selama ada permintaan tarik: jam berdetak tiap 5 detik, dan data dimuat ulang tiap 15 detik supaya
  // pembayaran dari keeper terlihat tanpa reload.
  const pendingUnlock = data?.lp?.pendingShares ? data.lp.unlockAt : null;
  useEffect(() => {
    if (!pendingUnlock) return;
    const t = setInterval(() => setTick(Date.now()), 5000);
    const r = setInterval(load, 15_000);
    return () => {
      clearInterval(t);
      clearInterval(r);
    };
  }, [pendingUnlock, load]);

  async function act(action: "deposit" | "request_withdraw" | "withdraw", amt: number) {
    if (!publicKey) return;
    setError(null);
    setMsg(null);
    setBusy(true);
    try {
      const wallet = publicKey.toBase58();
      const payload = await api<ActionPayload>("/api/pool/tx", { method: "POST", json: { action, wallet, amount: amt } });
      const signature = await runAction(payload);
      if (payload.mode === "sim")
        await api("/api/sim/lp", {
          method: "POST",
          json: { action, wallet, amount: amt, signature, nonce: payload.nonce, issuedAt: payload.issuedAt },
        });
      setMsg(DONE[action]);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const p = data?.pool;
  const lp = data?.lp;
  // Setelah masa tunggu, keeper membayar penarikan pada putarannya sendiri (LP tidak memilih saat keluar).
  // Kalau keeper tidak bergerak, pemilik boleh menarik sendiri setelah satu masa tunggu lagi.
  const nowMs = Math.max(tick, data?.loadedAt ?? 0);
  const unlockMs = lp?.pendingShares && lp.unlockAt ? new Date(lp.unlockAt).getTime() : null;
  const ownerAtMs = unlockMs !== null && data ? unlockMs + data.ownerWithdrawAfterSec * 1000 : null;
  const unlocked = unlockMs !== null && nowMs >= unlockMs;
  const ownerCanWithdraw = ownerAtMs !== null && nowMs >= ownerAtMs;
  // Tarik sendiri (tanpa keeper) dihargai kasus terburuk: semua polis aktif dianggap cair (sama dengan program).
  const selfValue = p && lp?.pendingShares && p.totalShares ? Math.floor((lp.pendingShares * p.free) / p.totalShares) : 0;
  const cooldown = data ? (data.withdrawCooldownSec >= 86400 ? `${data.withdrawCooldownSec / 86400} days` : `${data.withdrawCooldownSec / 60} minutes`) : "";
  const util = p && p.totalAssets ? (p.locked / p.totalAssets) * 100 : 0;
  const ret = data ? data.returnSinceStart * 100 : 0;
  // Premi yang sudah diperoleh LP = premi masuk dikurangi yang masih ditahan untuk polis aktif.
  const earned = p ? p.premiumsTotal - p.unearned : 0;
  const net = p ? earned - p.payoutsTotal : 0;
  const lossRatio = p && earned > 0 ? (p.payoutsTotal / earned) * 100 : null;
  const ageDays = p?.createdAt && data?.loadedAt ? (data.loadedAt - new Date(p.createdAt).getTime()) / 86400_000 : 0;
  const annualized = data && ageDays >= 30 ? (Math.pow(1 + data.returnSinceStart, 365 / ageDays) - 1) * 100 : null;
  const amt = (v: number, d = 0) => `${usdc(v, d)}`;

  return (
    <div className="space-y-8 pt-4 sm:pt-10">
      <div className="max-w-2xl">
        <p className="text-[13px] text-fog">Liquidity pool</p>
        <h1 className="display mt-3 text-5xl leading-[1.02] sm:text-6xl">
          Underwrite delays, <span className="text-jet-deep">earn premiums.</span>
        </h1>
        <p className="mt-4 text-fog">
          Deposit USDC and receive pool shares. Premiums grow the pool once a policy&apos;s risk is over, payouts shrink it. The pool
          only ever holds USDC, never the memecoins people pay with.
        </p>
      </div>

      <div className="card grid gap-6 rounded-[28px] p-6 sm:grid-cols-2 sm:p-7 lg:grid-cols-4">
        <div className="flex items-center justify-between sm:col-span-2 lg:col-span-4">
          <p className="micro">Pool</p>
          <span className="rounded-full bg-ink/[0.05] px-2.5 py-1 font-mono text-[11px] text-mist">amounts in {unit}</span>
        </div>
        <Stat label="Pool size" value={p ? amt(p.totalAssets) : "–"} hint={unit} />
        <Stat label="Free capital" value={p ? amt(p.free) : "–"} hint="backs new policies, withdrawable" tone="cash" />
        <Stat label="Locked" value={p ? amt(p.locked) : "–"} hint={p ? `${p.activePolicies} active policies` : ""} />
        <Stat
          label="Return since start"
          value={data ? `${ret >= 0 ? "+" : ""}${ret.toFixed(2)}%` : "–"}
          hint={p ? `1 share = ${p.sharePrice.toFixed(4)} ${unit}` : ""}
        />
        <div className="sm:col-span-2 lg:col-span-4">
          <div className="mb-1.5 flex justify-between text-xs text-fog">
            <span>Utilization · capital locked for live policies</span>
            <span className="tabular-nums">{util.toFixed(1)}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-ink/[0.07]">
            <div className="h-full rounded-full bg-ink transition-all duration-1000" style={{ width: `${Math.max(util, 1)}%` }} />
          </div>
        </div>
      </div>

      {/* Bagan: satu premi diikuti sampai ke tiap LP, plus kalkulator ilustrasi. */}
      <Reveal>
        <LpExplainer lps={data?.lps ?? []} navMicro={p?.nav ?? 0} unit={unit} />
      </Reveal>

      {/* Kinerja LP: dihitung dari angka pool yang tercatat, bukan proyeksi. */}
      <Reveal>
        <div className="card rounded-[28px] p-6 sm:p-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="display text-2xl">LP performance</h2>
            <p className="text-xs text-fog">From recorded pool totals{p?.createdAt ? ` since ${fmtTime(p.createdAt)}` : ""}</p>
          </div>
          <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
            <Stat label="Premiums earned" value={p ? amt(earned, 2) : "–"} hint="risk over, now LP money" tone="cash" />
            <Stat label="Payouts paid" value={p ? amt(p.payoutsTotal, 2) : "–"} hint="to travellers" />
            <Stat
              label="Net to LPs"
              value={p ? `${net >= 0 ? "+" : "−"}${amt(Math.abs(net), 2)}` : "–"}
              hint="earned − paid"
              tone={net >= 0 ? "cash" : undefined}
            />
            <Stat label="Held in reserve" value={p ? amt(p.unearned, 2) : "–"} hint="premiums of live policies" />
            <Stat
              label="Loss ratio"
              value={lossRatio === null ? "–" : `${lossRatio.toFixed(0)}%`}
              hint={annualized === null ? "pricing targets ~70%" : `annualized ${annualized.toFixed(1)}%`}
            />
          </div>
          <p className="mt-6 rounded-2xl bg-canvas px-4 py-3 text-xs leading-relaxed text-mist">
            Each route is priced so that, on average, payouts take about 70% of each premium paid. After the 10% protocol fee, the rest is the LP margin.
            Single days can swing hard: one stormy afternoon at a busy airport can cost weeks of premiums, which is why exposure is capped
            per flight and per airport.
            {cfg?.demoMode && (
              <>
                {" "}
                <b className="font-medium text-ink">Demo note:</b> these totals include demo-flight simulations, where delays are
                triggered on purpose, so the loss ratio here is far above what real routes are priced for.
              </>
            )}
          </p>
        </div>
      </Reveal>

      {/* Daftar LP: siapa saja yang memodali kolam dan berapa porsinya. */}
      {data && data.lps.length > 0 && (
        <Reveal>
          <div className="card rounded-[28px] p-6 sm:p-7">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="display text-2xl">Liquidity providers</h2>
              <p className="text-xs text-fog">
                {data.lpCount} wallet{data.lpCount === 1 ? "" : "s"} · value at today&apos;s share price
              </p>
            </div>
            <ol className="mt-5 divide-y divide-ink/[0.06]">
              {data.lps.map((l, i) => {
                const mine = publicKey?.toBase58() === l.owner;
                const href = cfg?.ledgerMode === "chain" ? explorerAddress(l.owner, cfg.cluster) : null;
                return (
                  <li key={l.owner} className="grid grid-cols-[1.5rem_1fr_auto] items-center gap-3 py-3 sm:grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1.2fr)_auto]">
                    <span className="font-mono text-xs text-fog">{i + 1}</span>
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="h-6 w-6 shrink-0 rounded-full" style={{ background: avatar(l.owner) }} />
                      {href ? (
                        <a href={href} target="_blank" rel="noreferrer" className="truncate font-mono text-sm text-ink hover:text-jet-deep">
                          {shortAddr(l.owner)}
                        </a>
                      ) : (
                        <span className="truncate font-mono text-sm text-ink">{shortAddr(l.owner)}</span>
                      )}
                      {mine && <span className="rounded-full bg-jet/10 px-2 py-0.5 text-[11px] text-jet-deep">you</span>}
                      {l.withdrawing && <span className="rounded-full bg-flap/10 px-2 py-0.5 text-[11px] text-flap">withdrawing</span>}
                    </span>
                    <span className="col-span-3 row-start-2 h-1.5 overflow-hidden rounded-full bg-ink/[0.06] sm:col-span-1 sm:row-start-auto">
                      <span
                        className="block h-full rounded-full bg-ink transition-all duration-1000"
                        style={{ width: `${Math.max(l.pct * 100, 1)}%` }}
                      />
                    </span>
                    <span className="text-right">
                      <span className="block text-sm tabular-nums text-ink">
                        {usdc(l.value, 0)} <span className="text-fog">{unit}</span>
                      </span>
                      <span className="block font-mono text-[11px] text-fog">{(l.pct * 100).toFixed(1)}%</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </Reveal>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="card space-y-6 rounded-[28px] p-6 sm:p-7">
          <h2 className="display text-2xl">Your position</h2>
          {!publicKey ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm text-fog">Connect a wallet to deposit.</p>
              <WalletButton />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Stat label="Shares" value={lp ? usdc(lp.shares) : "0"} />
                <Stat label="Value" value={lp ? usdc(lp.value) : "0"} hint={unit} tone="cash" />
                <Stat
                  label="Withdrawing"
                  value={lp?.pendingShares ? usdc(lp.pendingShares) : "–"}
                  hint={
                    !lp?.pendingShares || !lp.unlockAt
                      ? `${cooldown} cooldown`
                      : ownerCanWithdraw
                        ? `withdraw yourself now: ${amt(selfValue, 2)}${p && p.locked > 0 ? " (active cover deducted)" : ""}`
                        : unlocked
                          ? "the keeper pays this out shortly"
                          : `unlocks ${fmtTime(lp.unlockAt)}`
                  }
                />
              </div>
              <div className="space-y-3">
                <label className="block space-y-1.5">
                  <span className="micro">Amount ({unit})</span>
                  <div className="flex gap-2">
                    <input
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      inputMode="decimal"
                      className="field h-12 w-full px-4 font-mono text-lg"
                    />
                    <Button size="lg" onClick={() => act("deposit", Math.round(Number(amount) * 1e6))} disabled={busy || !(Number(amount) >= 1)}>
                      Deposit
                    </Button>
                  </div>
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => act("request_withdraw", lp?.shares ?? 0)} disabled={busy || !lp?.shares || !!lp?.pendingShares}>
                    Request full withdrawal
                  </Button>
                  <Button variant="secondary" onClick={() => act("withdraw", 0)} disabled={busy || !lp?.pendingShares || !ownerCanWithdraw}>
                    Withdraw myself
                  </Button>
                </div>
              </div>
              <FaucetButton onDone={load} />
              {msg && <p className="text-sm text-cash">✓ {msg}</p>}
            </>
          )}
          <ErrorText error={error} />
        </div>

        <div className="card space-y-4 rounded-[28px] p-6 text-sm sm:p-7">
          <h2 className="display text-2xl">How the pool works</h2>
          {[
            ["Premiums in", "90% of every premium goes to the pool; 10% is the protocol fee."],
            [
              "Premium reserve",
              "A premium only counts toward share value once its flight settles. New LPs don't buy live risk cheaply, and leaving LPs can't take premiums whose payouts are still pending.",
            ],
            ["Capital locked", "Each policy locks its full payout until the flight settles, so the pool can always pay."],
            ["Risk caps", "Max 100 per policy, 5% of free capital per policy, 15% of the pool per flight, 30% per departure airport per day."],
            [
              "Withdrawals",
              `From free capital only, after a ${cooldown || "cooldown"} period. The keeper pays them out once no covered flight is still being confirmed. If it doesn't, you can withdraw yourself one cooldown later, priced as if every active policy pays out.`,
            ],
          ].map(([k, v]) => (
            <div key={k} className="flex gap-3">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-jet" />
              <p className="text-fog">
                <b className="text-ink">{k}.</b> {v}
              </p>
            </div>
          ))}
        </div>
      </div>
      <SimNotice />
    </div>
  );
}
