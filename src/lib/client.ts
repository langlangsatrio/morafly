"use client";

// Helper untuk komponen client. Tidak boleh mengimpor apa pun dari modul server.

export const APP_NAME = "mora.fly";

export class ApiError extends Error {}

export async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(path, {
    ...rest,
    headers: { ...(json !== undefined ? { "content-type": "application/json" } : {}), ...(rest.headers ?? {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

export const usdc = (micro: number, digits = 2) =>
  (micro / 1e6).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const mult = (bps: number) => `${(bps / 10_000).toLocaleString("en-US", { maximumFractionDigits: 1 })}×`;

// Waktu ditampilkan dalam zona waktu browser, dengan label zonanya supaya tidak tertukar dengan UTC.
export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });

export const fmtClock = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZoneName: "short" });

export const fmtToken = (v: string | number) => Number(v).toLocaleString("en-US", { maximumSignificantDigits: 7 });

export const fmtUsdPrice = (p: number) =>
  p < 0.01 ? `$${p.toPrecision(3)}` : `$${p.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

export const shortAddr = (a: string) => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);

export const pct = (x: number) => `${(x * 100).toLocaleString("en-US", { maximumFractionDigits: x < 0.1 ? 1 : 0 })}%`;

// Pasar sekunder (mode on-chain). Harga dalam mikro-USDC.
export type ListingView = { policyId: string; seller: string; price: number; expiresAt: string; createdAt: string; live: boolean };
export type MarketInfo = { tradingOpen: boolean; listing: ListingView | null; pricedOdds: number; feeBps: number };

export type PublicConfig = {
  ledgerMode: "sim" | "chain";
  cluster: string;
  demoMode: boolean;
  usdcMint: string;
  swapMode: "none" | "jupiter" | "desk";
  programId: string;
  coingeckoOnline: boolean;
  flightApiConfigured: boolean;
  thresholdMinutes: number;
  feeBps: number;
};

export type FlightStatus = "scheduled" | "delayed" | "departed" | "cancelled" | "void";

export type FlightView = {
  flightKey: string;
  scheduledDep: string;
  delayMinutes: number;
  status: FlightStatus;
  triggered: boolean;
  cancelledAt: string | null;
  isFinal: boolean;
  totalLocked: number;
  isDemo: boolean;
  lastUpdate: string;
};

export type PolicyDetail = {
  policy: {
    id: string;
    owner: string;
    flightKey: string;
    premium: number;
    payout: number;
    payoutMint: string;
    status: "active" | "paid" | "closed" | "refunded";
    createdAt: string;
    settledAt: string | null;
  };
  flight: FlightView | null;
  // mirrorOf: penerbangan demo yang meniru penerbangan asli (rute dan jadwal asli, hasil disimulasikan).
  route: { origin: string; destination: string; flightNumber: string; mirrorOf?: string | null } | null;
  history: {
    kind: string;
    amount: number;
    payoutSymbol: string;
    tokenAmount: string | null;
    priceUsd: number | null;
    tx: string;
    explorer: string | null;
    at: string;
  }[];
  market?: MarketInfo | null;
};

export type TokenInfo = {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  priceUsd: number;
  volume24hUsd: number;
  liquidityUsd: number;
  imageUrl: string | null;
  eligible: boolean;
  reason?: string;
};

export const STATUS_LABEL: Record<FlightStatus, string> = {
  scheduled: "On time",
  delayed: "Delayed",
  departed: "Departed",
  cancelled: "Cancelled",
  void: "Cancelled (refunded)",
};
