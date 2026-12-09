import { rules } from "../config";
import type { FlightStatus } from "../flights/types";
import { LedgerError } from "./types";

// Aturan yang nanti dijalankan program Anchor. Mode simulasi memakai fungsi yang sama,
// jadi perilakunya bisa diuji sekarang dan dipakai sebagai acuan saat menulis program.

export type PoolState = { totalAssets: number; locked: number; totalShares: number; unearned: number };

// Nilai milik LP: aset dikurangi premi polis aktif (risikonya belum selesai). Sama dengan Pool::nav().
export const nav = (pool: PoolState) => Math.max(0, pool.totalAssets - pool.unearned);
export type FlightState = {
  scheduledDep: Date;
  delayMinutes: number;
  status: FlightStatus;
  triggered: boolean;
  cancelledAt: Date | null;
  isFinal: boolean;
  totalLocked: number;
  isDemo: boolean;
};

export type CreatePolicyInput = {
  premium: number;
  payout: number;
  multiplierBps: number;
  scheduledDep: Date;
  isDemo: boolean;
  expiresAt: Date;
  now: Date;
  demoEnabled: boolean;
};

const fail = (msg: string): never => {
  throw new LedgerError(msg);
};

// create_policy: semua pengecekan sebelum premi ditarik dan santunan dikunci.
export function checkCreatePolicy(pool: PoolState, flight: FlightState | null, q: CreatePolicyInput) {
  if (q.now > q.expiresAt) fail("Quote expired, request a new one.");
  if (q.multiplierBps < rules.minMultiplierBps || q.multiplierBps > rules.maxMultiplierBps) fail("Multiplier out of range.");
  if (q.premium < rules.minPremium) fail("Minimum premium is 1 USDC.");
  if (q.payout !== Math.floor((q.premium * q.multiplierBps) / 10_000)) fail("Payout does not match premium × multiplier.");
  if (q.payout > rules.maxPayoutPerPolicy) fail("Payout exceeds the per-policy cap (100 USDC).");

  if (q.isDemo) {
    if (!q.demoEnabled) fail("Demo mode is off.");
  } else if (q.now.getTime() > q.scheduledDep.getTime() - rules.buyCutoffHours * 3600_000) {
    fail("Cover must be bought at least 24 hours before departure.");
  }

  const free = pool.totalAssets - pool.locked;
  if (free < q.payout) fail("The pool does not have enough free capital for this payout.");
  if (q.payout > Math.floor((free * rules.maxPolicyBpsOfFree) / 10_000))
    fail("Payout exceeds 5% of free pool capital. Try a smaller premium.");

  if (flight) {
    if (flight.scheduledDep.getTime() !== q.scheduledDep.getTime()) fail("Quote schedule does not match the flight record.");
    if (flight.isFinal || flight.triggered || flight.status === "cancelled")
      fail("This flight is already delayed, cancelled, or departed.");
  }
  const flightLocked = (flight?.totalLocked ?? 0) + q.payout;
  if (flightLocked > Math.floor((pool.totalAssets * rules.maxFlightBpsOfPool) / 10_000))
    fail("Cover capacity for this flight is full.");

  const fee = Math.floor((q.premium * rules.feeBps) / 10_000);
  return { fee, netPremium: q.premium - fee };
}

// update_flight: tulis delay dan status. Status final tidak bisa diubah; triggered tidak bisa kembali false.
// announcedAt: waktu pembatalan diumumkan kalau diketahui (tidak boleh di masa depan), sama dengan program.
export function applyFlightUpdate(
  f: FlightState,
  delayMinutes: number,
  status: FlightStatus,
  now: Date,
  announcedAt?: Date | null,
): FlightState {
  if (f.isFinal) fail("Flight is already final.");
  const cancelTime = announcedAt && announcedAt.getTime() > 0 && announcedAt <= now ? announcedAt : now;
  return {
    ...f,
    delayMinutes: Math.max(0, delayMinutes),
    status,
    triggered: f.triggered || delayMinutes >= rules.thresholdMinutes,
    cancelledAt: status === "cancelled" ? (f.cancelledAt ?? cancelTime) : f.cancelledAt,
    isFinal: status === "departed" || status === "cancelled" || status === "void",
  };
}

// Pembatalan dihitung hanya kalau diumumkan setelah polis dibeli dan dalam 7 hari sebelum berangkat.
export function cancellationCounts(f: FlightState, policyCreatedAt: Date) {
  if (f.status !== "cancelled" || !f.cancelledAt) return false;
  const windowStart = f.scheduledDep.getTime() - rules.cancelWindowDays * 24 * 3600_000;
  return f.cancelledAt >= policyCreatedAt && f.cancelledAt.getTime() >= windowStart;
}

// settle_policy: bayar penuh, kembalikan premi bersih, tutup tanpa bayar, atau belum ada yang dilakukan.
// Refund kalau hasilnya tidak bisa ditentukan: batal dengan waktu pengumuman tidak diketahui (void),
// atau tidak pernah ada data final sampai batas kedaluwarsa. Sama dengan program.
export function settleDecision(f: FlightState, policyCreatedAt: Date, now: Date): "pay" | "refund" | "close" | "wait" {
  if (f.triggered || cancellationCounts(f, policyCreatedAt)) return "pay";
  if (f.status === "void") return "refund";
  if (f.isFinal) return "close";
  if (now.getTime() > f.scheduledDep.getTime() + rules.expireAfterHours * 3600_000) return "refund";
  return "wait";
}

// Shares LP.
// Shares LP dihitung dari nav(), bukan total aset: penyetor baru tidak membeli premi polis aktif,
// dan LP yang keluar tidak membawanya.
export function sharesForDeposit(pool: PoolState, amount: number) {
  if (pool.totalShares === 0) return amount;
  const v = nav(pool);
  if (v === 0) fail("Pool value is zero, deposits are paused.");
  return Math.floor((amount * pool.totalShares) / v);
}
export function assetsForShares(pool: PoolState, shares: number) {
  if (pool.totalShares === 0) return 0;
  return Math.floor((shares * nav(pool)) / pool.totalShares);
}
// Jalur cadangan (pemilik menarik sendiri, bukan keeper): harga kasus terburuk, semua polis aktif dianggap cair.
// Sama dengan withdraw_lp di program untuk caller != keeper.
export function assetsForSharesSelf(pool: PoolState, shares: number) {
  if (pool.totalShares === 0) return 0;
  return Math.floor((shares * Math.max(0, pool.totalAssets - pool.locked)) / pool.totalShares);
}

// Pasar sekunder: sama dengan trading_open() di program. Cover boleh diperjualbelikan selama pembeli tidak bisa
// tahu lebih banyak daripada penjual: belum final, belum ada delay apa pun yang tercatat, dan (kecuali demo)
// paling lambat 24 jam sebelum jadwal berangkat, sama dengan batas beli polis baru.
type TradingFlight = Pick<FlightState, "isFinal" | "triggered" | "isDemo" | "scheduledDep" | "delayMinutes" | "status">;
export function tradingOpen(f: TradingFlight, now: Date) {
  if (f.isFinal || f.triggered || f.delayMinutes > 0 || f.status !== "scheduled") return false;
  return f.isDemo || now < tradingClosesAt(f);
}
// Batas waktu jual-beli untuk penerbangan asli; juga batas kedaluwarsa listing.
export function tradingClosesAt(f: Pick<FlightState, "scheduledDep">) {
  return new Date(f.scheduledDep.getTime() - rules.buyCutoffHours * 3600_000);
}

export const RESALE_FEE_BPS = 100; // 1% dari harga, ke treasury (RESALE_FEE_BPS di program)
