import { Prisma } from "@/generated/prisma/client";
import { db } from "../db";
import { config, withdrawCooldownSec } from "../config";
import type { FlightStatus } from "../flights/types";
import { verifyQuoteSignature } from "../quote";
import { freshToken } from "../coingecko";
import {
  applyFlightUpdate,
  assetsForShares,
  assetsForSharesSelf,
  checkCreatePolicy,
  FlightState,
  nav,
  PoolState,
  settleDecision,
  sharesForDeposit,
} from "./rules";
import {
  FlightUpdate,
  FlightView,
  Ledger,
  LedgerError,
  LpSummary,
  LpView,
  PolicyStatus,
  PolicyView,
  SettleOutcome,
} from "./types";

// Ledger simulasi: isi akun Pool/LpPosition/Flight/Policy disimpan di Postgres.
// Uang tidak benar-benar berpindah; "tx" adalah id catatan SimTx.

type Tx = Prisma.TransactionClient;
const n = (v: bigint) => Number(v);
const b = (v: number) => BigInt(Math.floor(v));
const serializable = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };

// Baris kolam tunggal. ON CONFLICT DO NOTHING supaya aman kalau dua request pertama datang bersamaan.
async function poolRow(tx: Tx | typeof db) {
  await tx.simPool.createMany({ data: [{ id: 1 }], skipDuplicates: true });
  return tx.simPool.findUniqueOrThrow({ where: { id: 1 } });
}

function poolState(p: { totalAssets: bigint; locked: bigint; totalShares: bigint; unearned: bigint }): PoolState {
  return { totalAssets: n(p.totalAssets), locked: n(p.locked), totalShares: n(p.totalShares), unearned: n(p.unearned) };
}

type SimFlightRow = Awaited<ReturnType<typeof db.simFlight.findUnique>> & {};
function flightState(f: SimFlightRow): FlightState {
  return {
    scheduledDep: f.scheduledDep,
    delayMinutes: f.delayMinutes,
    status: f.status as FlightStatus,
    triggered: f.triggered,
    cancelledAt: f.cancelledAt,
    isFinal: f.isFinal,
    totalLocked: n(f.totalLocked),
    isDemo: f.isDemo,
  };
}
function flightView(f: SimFlightRow): FlightView {
  return {
    flightKey: f.flightKey,
    scheduledDep: f.scheduledDep.toISOString(),
    delayMinutes: f.delayMinutes,
    status: f.status as FlightStatus,
    triggered: f.triggered,
    cancelledAt: f.cancelledAt?.toISOString() ?? null,
    isFinal: f.isFinal,
    totalLocked: n(f.totalLocked),
    isDemo: f.isDemo,
    lastUpdate: f.lastUpdate.toISOString(),
  };
}

type SimPolicyRow = Awaited<ReturnType<typeof db.simPolicy.findUnique>> & {};
function policyView(p: SimPolicyRow): PolicyView {
  return {
    id: p.id,
    owner: p.owner,
    flightKey: p.flightKey,
    premium: n(p.premium),
    payout: n(p.payout),
    payoutMint: p.payoutMint,
    status: p.status as PolicyStatus,
    netPremium: n(p.netPremium),
    createdAt: p.createdAt.toISOString(),
    settledAt: p.settledAt?.toISOString() ?? null,
  };
}

async function record(tx: Tx, kind: string, wallet: string, amount: number, ref?: string) {
  const row = await tx.simTx.create({ data: { kind, wallet, amount: b(amount), ref } });
  return `sim_${row.id}`;
}

export const simLedger: Ledger & {
  createPolicy(quoteId: string, wallet: string): Promise<{ policyId: string; tx: string }>;
  deposit(owner: string, amount: number): Promise<{ shares: number; tx: string }>;
  requestWithdraw(owner: string, shares: number): Promise<{ unlockAt: string }>;
  withdraw(owner: string, opts?: { byKeeper?: boolean }): Promise<{ amount: number; tx: string }>;
} = {
  mode: "sim",

  async getPool() {
    const p = await poolRow(db);
    const s = poolState(p);
    const activePolicies = await db.simPolicy.count({ where: { status: "active" } });
    const v = nav(s);
    return {
      ...s,
      free: s.totalAssets - s.locked,
      nav: v,
      sharePrice: s.totalShares ? v / s.totalShares : 1,
      feesTotal: n(p.feesTotal),
      premiumsTotal: n(p.premiumsTotal),
      payoutsTotal: n(p.payoutsTotal),
      createdAt: p.createdAt.toISOString(),
      activePolicies,
    };
  },

  async listLps(limit = 10) {
    const [rows, count, p] = await Promise.all([
      db.simLp.findMany({ where: { shares: { gt: 0 } }, orderBy: { shares: "desc" }, take: limit }),
      db.simLp.count({ where: { shares: { gt: 0 } } }),
      poolRow(db),
    ]);
    const pool = poolState(p);
    const lps = rows.map(
      (r): LpSummary => ({
        owner: r.owner,
        shares: n(r.shares),
        value: assetsForShares(pool, n(r.shares)),
        pct: pool.totalShares ? n(r.shares) / pool.totalShares : 0,
        withdrawing: r.pendingShares > BigInt(0),
      }),
    );
    return { lps, count };
  },

  async getLp(owner) {
    const [lp, p] = await Promise.all([db.simLp.findUnique({ where: { owner } }), db.simPool.findUnique({ where: { id: 1 } })]);
    if (!lp) return null;
    const pool = p ? poolState(p) : { totalAssets: 0, locked: 0, totalShares: 0, unearned: 0 };
    return {
      owner,
      shares: n(lp.shares),
      value: assetsForShares(pool, n(lp.shares)),
      pendingShares: n(lp.pendingShares),
      unlockAt: lp.unlockAt?.toISOString() ?? null,
    } satisfies LpView;
  },

  async getFlight(flightKey) {
    const f = await db.simFlight.findUnique({ where: { flightKey } });
    return f ? flightView(f) : null;
  },

  async getPolicy(id) {
    const p = await db.simPolicy.findUnique({ where: { id } });
    return p ? policyView(p) : null;
  },

  async listPolicies(owner) {
    const rows = await db.simPolicy.findMany({ where: { owner }, orderBy: { createdAt: "desc" } });
    return rows.map(policyView);
  },

  async activeFlights() {
    const keys = await db.simPolicy.findMany({ where: { status: "active" }, distinct: ["flightKey"], select: { flightKey: true } });
    const rows = await db.simFlight.findMany({ where: { flightKey: { in: keys.map((k) => k.flightKey) } } });
    return rows.map(flightView);
  },

  async activePolicyIds(flightKey) {
    const rows = await db.simPolicy.findMany({ where: { flightKey, status: "active" }, select: { id: true } });
    return rows.map((r) => r.id);
  },

  async updateFlight(u: FlightUpdate) {
    return db.$transaction(async (tx) => {
      const f = await tx.simFlight.findUnique({ where: { flightKey: u.flightKey } });
      if (!f) throw new LedgerError("Flight account does not exist yet.");
      const now = new Date();
      const next = applyFlightUpdate(flightState(f), u.delayMinutes, u.status, now, u.cancelledAt);
      await tx.simFlight.update({
        where: { flightKey: u.flightKey },
        data: {
          delayMinutes: next.delayMinutes,
          status: next.status,
          triggered: next.triggered,
          cancelledAt: next.cancelledAt,
          isFinal: next.isFinal,
          lastUpdate: now,
        },
      });
      return record(tx, "update_flight", "keeper", 0, u.flightKey);
    }, serializable);
  },

  async settlePolicy(id): Promise<SettleOutcome> {
    // Pencairan dalam token pilihan: harga diambil saat cair (di luar transaksi DB).
    const pre = await db.simPolicy.findUnique({ where: { id } });
    let conv: { symbol: string; tokenAmount: string; priceUsd: number } | null = null;
    // Harga hanya diambil kalau polis ini memang akan dibayar sekarang (hemat kuota CoinGecko).
    const preFlight = pre ? await db.simFlight.findUnique({ where: { flightKey: pre.flightKey } }) : null;
    const willPay = !!pre && !!preFlight && settleDecision(flightState(preFlight), pre.createdAt, new Date()) === "pay";
    if (pre && pre.status === "active" && willPay && pre.payoutMint !== config.usdcMint) {
      const t = await freshToken(pre.payoutMint).catch(() => null);
      if (t?.eligible) {
        conv = { symbol: t.symbol, tokenAmount: (n(pre.payout) / 1e6 / t.priceUsd).toPrecision(8), priceUsd: t.priceUsd };
      }
      // Kalau token tidak lolos saringan lagi saat cair, jatuh ke USDC.
    }
    return db.$transaction(async (tx) => {
      const p = await tx.simPolicy.findUnique({ where: { id } });
      if (!p || p.status !== "active") return { outcome: "noop", amount: 0, tx: null };
      const f = await tx.simFlight.findUnique({ where: { flightKey: p.flightKey } });
      if (!f) throw new LedgerError("Flight account is missing.");
      const now = new Date();
      const decision = settleDecision(flightState(f), p.createdAt, now);
      if (decision === "wait") return { outcome: "noop", amount: 0, tx: null };

      const payout = n(p.payout);
      const pool = await poolRow(tx);
      const paid = decision === "pay" ? payout : 0;
      const refunded = decision === "refund" ? p.netPremium : BigInt(0);
      await tx.simPool.update({
        where: { id: 1 },
        data: {
          locked: pool.locked - b(payout),
          totalAssets: pool.totalAssets - b(paid) - refunded,
          // Risiko selesai: premi bersih polis ini dilepas dari cadangan (atau dikembalikan ke pembeli).
          unearned: pool.unearned > p.netPremium ? pool.unearned - p.netPremium : BigInt(0),
          payoutsTotal: pool.payoutsTotal + b(paid),
          premiumsTotal: pool.premiumsTotal > refunded ? pool.premiumsTotal - refunded : BigInt(0),
        },
      });
      await tx.simFlight.update({ where: { flightKey: f.flightKey }, data: { totalLocked: f.totalLocked - b(payout) } });
      const kind = decision === "pay" ? "paid" : decision === "refund" ? "refunded" : "closed";
      await tx.simPolicy.update({ where: { id }, data: { status: kind, settledAt: now } });
      const amount = decision === "pay" ? paid : n(refunded);
      const txId = await record(tx, `settle_${kind}`, p.owner, amount, id);
      const token = decision === "pay" && conv ? conv : null;
      await tx.payoutLog.create({
        data: {
          policyId: id,
          flightKey: p.flightKey,
          kind,
          amount: b(amount),
          tx: txId,
          payoutSymbol: token?.symbol ?? "USDC",
          tokenAmount: token?.tokenAmount ?? null,
          priceUsd: token?.priceUsd ?? null,
        },
      });
      return { outcome: kind, amount, tx: txId };
    }, serializable);
  },

  // create_policy. Quote dibaca dari DB dan tanda tangan Ed25519-nya dicek ulang seperti di program.
  async createPolicy(quoteId, wallet) {
    return db.$transaction(async (tx) => {
      const q = await tx.quote.findUnique({ where: { id: quoteId } });
      if (!q) throw new LedgerError("Quote not found.");
      if (q.wallet !== wallet) throw new LedgerError("This quote belongs to another wallet.");
      if (q.usedAt) throw new LedgerError("Quote already used.");
      if (!verifyQuoteSignature(Buffer.from(q.message, "base64"), Buffer.from(q.signature, "base64")))
        throw new LedgerError("Invalid quote signature.");
      if (await tx.simPolicy.findUnique({ where: { id: q.ticketHash } }))
        throw new LedgerError("This e-ticket is already covered by another policy.");

      const pool = await poolRow(tx);
      const flight = await tx.simFlight.findUnique({ where: { flightKey: q.flightKey } });
      const now = new Date();
      const premium = n(q.premium);
      const payout = n(q.payout);
      const { fee, netPremium } = checkCreatePolicy(poolState(pool), flight ? flightState(flight) : null, {
        premium,
        payout,
        multiplierBps: q.multiplierBps,
        scheduledDep: q.scheduledDep,
        isDemo: q.isDemo,
        expiresAt: q.expiresAt,
        now,
        demoEnabled: config.demoMode,
      });

      await tx.simPool.update({
        where: { id: 1 },
        data: {
          totalAssets: pool.totalAssets + b(netPremium),
          feesTotal: pool.feesTotal + b(fee),
          locked: pool.locked + b(payout),
          unearned: pool.unearned + b(netPremium),
          premiumsTotal: pool.premiumsTotal + b(netPremium),
        },
      });
      if (flight) {
        await tx.simFlight.update({ where: { flightKey: q.flightKey }, data: { totalLocked: flight.totalLocked + b(payout) } });
      } else {
        await tx.simFlight.create({
          data: { flightKey: q.flightKey, scheduledDep: q.scheduledDep, totalLocked: b(payout), isDemo: q.isDemo },
        });
      }
      await tx.simPolicy.create({
        data: {
          id: q.ticketHash,
          owner: wallet,
          flightKey: q.flightKey,
          premium: q.premium,
          payout: q.payout,
          payoutMint: q.payoutMint,
          netPremium: b(netPremium),
          createdAt: now,
        },
      });
      await tx.quote.update({ where: { id: q.id }, data: { usedAt: now } });
      const txId = await record(tx, "create_policy", wallet, premium, q.ticketHash);
      return { policyId: q.ticketHash, tx: txId };
    }, serializable);
  },

  async deposit(owner, amount) {
    if (!(amount >= 1_000_000)) throw new LedgerError("Minimum deposit is 1 USDC.");
    return db.$transaction(async (tx) => {
      const pool = await poolRow(tx);
      const shares = sharesForDeposit(poolState(pool), amount);
      await tx.simPool.update({
        where: { id: 1 },
        data: { totalAssets: pool.totalAssets + b(amount), totalShares: pool.totalShares + b(shares) },
      });
      await tx.simLp.upsert({
        where: { owner },
        update: { shares: { increment: b(shares) } },
        create: { owner, shares: b(shares) },
      });
      return { shares, tx: await record(tx, "deposit_lp", owner, amount) };
    }, serializable);
  },

  async requestWithdraw(owner, shares) {
    const lp = await db.simLp.findUnique({ where: { owner } });
    if (!lp) throw new LedgerError("No deposit yet.");
    if (!(shares > 0) || shares > n(lp.shares)) throw new LedgerError("Invalid share amount.");
    const unlockAt = new Date(Date.now() + withdrawCooldownSec() * 1000);
    await db.simLp.update({ where: { owner }, data: { pendingShares: b(shares), unlockAt } });
    return { unlockAt: unlockAt.toISOString() };
  },

  // Jalur normal: keeper mengeksekusi (byKeeper). Pemilik sendiri hanya setelah satu masa tunggu tambahan.
  async withdraw(owner, opts) {
    return db.$transaction(async (tx) => {
      const lp = await tx.simLp.findUnique({ where: { owner } });
      if (!lp || lp.pendingShares === BigInt(0)) throw new LedgerError("No withdrawal request yet.");
      if (!lp.unlockAt || lp.unlockAt > new Date()) throw new LedgerError("Cooldown has not ended yet.");
      if (!opts?.byKeeper && lp.unlockAt.getTime() + withdrawCooldownSec() * 1000 > Date.now())
        throw new LedgerError("The keeper pays this out automatically. You can withdraw yourself after one more cooldown.");
      const pool = await poolRow(tx);
      const shares = n(lp.pendingShares);
      // Keeper: nilai share (nav). Pemilik sendiri: kasus terburuk (dana bebas), sama dengan program.
      const amount = opts?.byKeeper ? assetsForShares(poolState(pool), shares) : assetsForSharesSelf(poolState(pool), shares);
      if (amount > n(pool.totalAssets - pool.locked)) throw new LedgerError("Not enough free capital in the pool yet, try again later.");
      await tx.simPool.update({
        where: { id: 1 },
        data: { totalAssets: pool.totalAssets - b(amount), totalShares: pool.totalShares - b(shares) },
      });
      await tx.simLp.update({ where: { owner }, data: { shares: lp.shares - b(shares), pendingShares: 0, unlockAt: null } });
      return { amount, tx: await record(tx, "withdraw_lp", owner, amount) };
    }, serializable);
  },

  async pendingWithdrawals() {
    const rows = await db.simLp.findMany({ where: { pendingShares: { gt: 0 } } });
    return rows.map((r) => ({ owner: r.owner, shares: n(r.pendingShares), unlockAt: (r.unlockAt ?? new Date(0)).toISOString() }));
  },

  async keeperWithdraw(owner) {
    return this.withdraw(owner, { byKeeper: true });
  },
};
