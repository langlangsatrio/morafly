import type { FlightStatus } from "../flights/types";

// Bentuk data yang sama untuk mode simulasi dan mode on-chain. Jumlah dalam mikro-USDC.

export type PoolView = {
  totalAssets: number;
  locked: number;
  free: number;
  totalShares: number;
  unearned: number; // premi bersih polis aktif, belum milik LP
  nav: number; // totalAssets - unearned
  sharePrice: number; // USDC per share, dari nav
  feesTotal: number;
  premiumsTotal: number; // premi bersih yang pernah masuk
  payoutsTotal: number; // santunan yang pernah dibayar
  createdAt: string | null;
  activePolicies: number;
};

export type LpView = {
  owner: string;
  shares: number;
  value: number;
  pendingShares: number;
  unlockAt: string | null;
};

export type LpSummary = {
  owner: string;
  shares: number;
  value: number; // dari nav, sama seperti saat ditarik
  pct: number; // porsi kolam, 0..1
  withdrawing: boolean;
};

export type FlightView = {
  flightKey: string;
  scheduledDep: string;
  delayMinutes: number;
  status: FlightStatus;
  triggered: boolean; // pernah telat >= 60 menit
  cancelledAt: string | null;
  isFinal: boolean;
  totalLocked: number;
  isDemo: boolean;
  lastUpdate: string;
};

export type PolicyStatus = "active" | "paid" | "closed" | "refunded";

export type PolicyView = {
  id: string;
  owner: string;
  flightKey: string;
  premium: number;
  payout: number;
  payoutMint: string;
  status: PolicyStatus;
  netPremium: number; // premi setelah biaya protokol; ini yang dikembalikan kalau polis di-refund
  createdAt: string;
  settledAt: string | null;
};

// Pasar sekunder (hanya mode on-chain). `live`: bisa dibeli sekarang. Listing yang tidak live (polis selesai,
// sudah pindah tangan, kedaluwarsa, perdagangan tutup) masih menahan sewa akun sampai dibatalkan.
export type ListingView = {
  policyId: string;
  seller: string;
  price: number;
  expiresAt: string;
  createdAt: string;
  live: boolean;
};

export type SettleOutcome = { outcome: "paid" | "closed" | "refunded" | "noop"; amount: number; tx: string | null };

export type PendingWithdrawal = { owner: string; shares: number; unlockAt: string };

export type FlightUpdate = {
  flightKey: string;
  delayMinutes: number;
  status: FlightStatus;
  // Waktu pembatalan diumumkan kalau diketahui (hasil cek manual). Kosong = saat update ditulis.
  cancelledAt?: Date | null;
};

export interface Ledger {
  mode: "sim" | "chain";
  getPool(): Promise<PoolView>;
  getLp(owner: string): Promise<LpView | null>;
  listLps(limit?: number): Promise<{ lps: LpSummary[]; count: number }>;
  getFlight(flightKey: string): Promise<FlightView | null>;
  getPolicy(id: string): Promise<PolicyView | null>;
  listPolicies(owner: string): Promise<PolicyView[]>;
  // untuk keeper
  activeFlights(): Promise<FlightView[]>;
  activePolicyIds(flightKey: string): Promise<string[]>;
  updateFlight(u: FlightUpdate): Promise<string>;
  settlePolicy(id: string): Promise<SettleOutcome>;
  // Penarikan LP dieksekusi keeper (lihat keeper.ts), bukan pada saat yang dipilih LP.
  pendingWithdrawals(): Promise<PendingWithdrawal[]>;
  keeperWithdraw(owner: string): Promise<{ amount: number; tx: string }>;
}

export class LedgerError extends Error {}
