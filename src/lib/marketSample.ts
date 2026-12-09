// Contoh isi pasar sekunder untuk mode simulasi (pasar asli hanya jalan on-chain), supaya halaman /market
// bisa dilihat utuh. Semua angka karangan dan ditandai "sample" di UI; baris contoh tidak bisa dibeli.

import type { MarketPoint } from "@/components/OddsChart";
import type { ListingView, PolicyDetail } from "@/lib/client";

export type MarketRow = { listing: ListingView; pricedOdds: number; detail: PolicyDetail };
export type MarketGroup = {
  flightKey: string;
  route: PolicyDetail["route"];
  flight: PolicyDetail["flight"];
  modelOdds: number;
  listings: MarketRow[];
  history: MarketPoint[];
  sold: number;
};
export type MarketResponse = { enabled: boolean; feeBps: number; listings: MarketRow[]; flights: MarketGroup[]; sample?: boolean };

const M = 1e6; // USDC → mikro-USDC
const H = 3_600_000;

// Alamat penjual karangan (bentuk base58, bukan dompet asli).
const SELLERS = [
  "7xKpQm3vRb9LwT2nHc5YdJ8sUf4gAe6ZqWrVt1oPyN3k",
  "9fDs2kLmN4pQr7TvWx1YzBc3EgHj5KoUi8AeSdRf6GtH",
  "4HbN8cVx2ZmQw5ErTy7UiOp1AsDf3GhJk9LzXcVb6NmQ",
  "Bq3Wd6Fg9Hj2Kl5Zx8Cv1Bn4Mq7We0Rt3Yu6Io9Pa2Sd",
  "E5rT8yU1iO4pA7sD0fG3hJ6kL9zX2cV5bN8mQ1wE4rTy",
  "2NmKj7Hg4Fd1Sa8Qw5Er2Ty9Ui6Op3Lk0Jh7Gf4Ds1Az",
  "Fp6Lk3Jh0Gf7Ds4Az1Qw8Er5Ty2Ui9Op6Lk3Jh0Gf7Ds",
];

type Spec = {
  flight: string;
  origin: string;
  destination: string;
  depInH: number; // berangkat berapa jam lagi
  delay: number; // menit telat yang sudah dilaporkan
  payout: number; // USDC
  premium: number; // USDC, harga beli awal
  model: number; // peluang telat menurut model
  asks: number[]; // harga yang sedang dipasang (USDC)
  // Riwayat: [jam yang lalu, harga USDC, terjual?]
  history: [number, number, boolean][];
};

const SPECS: Spec[] = [
  {
    flight: "BA117",
    origin: "LHR",
    destination: "JFK",
    depInH: 5,
    delay: 0,
    payout: 50,
    premium: 11,
    model: 0.31,
    asks: [12, 15, 17],
    history: [
      [26, 11, false],
      [22, 11.5, true],
      [18, 12, false],
      [14, 13, true],
      [9, 12.5, false],
      [6, 14, true],
      [3, 13.5, false],
      [1, 12, false],
    ],
  },
  {
    flight: "EK73",
    origin: "DXB",
    destination: "CDG",
    depInH: 3,
    delay: 25,
    payout: 60,
    premium: 16,
    model: 0.42,
    asks: [21, 27],
    history: [
      [20, 15, false],
      [15, 16, true],
      [8, 18, false],
      [4, 22, true],
      [2, 24, false],
      [0.5, 21, false],
    ],
  },
  {
    flight: "SQ634",
    origin: "SIN",
    destination: "HND",
    depInH: 9,
    delay: 0,
    payout: 40,
    premium: 7,
    model: 0.18,
    asks: [6, 7.5],
    history: [
      [16, 7, false],
      [10, 6.5, true],
      [5, 7.5, false],
      [2, 6, false],
    ],
  },
  {
    flight: "QF44",
    origin: "DPS",
    destination: "SYD",
    depInH: 20,
    delay: 0,
    payout: 30,
    premium: 9,
    model: 0.33,
    asks: [9],
    history: [[4, 9, false]],
  },
];

let cached: MarketResponse | null = null;
let cachedAt = 0;

export function sampleMarket(feeBps: number): MarketResponse {
  const now = Date.now();
  if (cached && now - cachedAt < H) return { ...cached, feeBps };
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
  let seller = 0;

  const flights: MarketGroup[] = SPECS.map((s) => {
    const flightKey = `${s.flight}-sample`;
    const scheduledDep = new Date(Math.ceil((now + s.depInH * H) / 300_000) * 300_000).toISOString();
    const flight: NonNullable<PolicyDetail["flight"]> = {
      flightKey,
      scheduledDep,
      delayMinutes: s.delay,
      status: s.delay > 0 ? "delayed" : "scheduled",
      triggered: false,
      cancelledAt: null,
      isFinal: false,
      totalLocked: 0,
      isDemo: true,
      lastUpdate: iso(10 * 60_000),
    };
    const route = { origin: s.origin, destination: s.destination, flightNumber: s.flight, mirrorOf: null };
    const listings: MarketRow[] = s.asks.map((ask, i) => {
      const id = `sample-${s.flight}-${i}`;
      const createdAt = iso((i + 1) * 40 * 60_000);
      const owner = SELLERS[seller++ % SELLERS.length];
      return {
        listing: { policyId: id, seller: owner, price: ask * M, expiresAt: scheduledDep, createdAt, live: true },
        pricedOdds: s.model,
        detail: {
          policy: {
            id,
            owner,
            flightKey,
            premium: s.premium * M,
            payout: s.payout * M,
            payoutMint: "",
            status: "active",
            createdAt: iso(30 * H),
            settledAt: null,
          },
          flight,
          route,
          history: [],
          market: null,
        },
      };
    });
    const history: MarketPoint[] = s.history.map(([hAgo, price, sold]) => ({
      at: iso(hAgo * H),
      kind: sold ? "sold" : "listed",
      price: price * M,
      payout: s.payout * M,
    }));
    return {
      flightKey,
      route,
      flight,
      modelOdds: s.model,
      listings,
      history,
      sold: history.filter((p) => p.kind === "sold").length,
    };
  }).sort((a, b) => b.sold - a.sold || b.listings.length - a.listings.length);

  cached = { enabled: true, feeBps, listings: flights.flatMap((g) => g.listings), flights, sample: true };
  cachedAt = now;
  return cached;
}

// Halaman polis untuk baris contoh (/policy/sample-…): detail yang sama dengan di /market, plus info pasar
// supaya panel resale tampil seperti listing asli. Pembeliannya disimulasikan di ResalePanel.
export const isSamplePolicy = (id: string) => id.startsWith("sample-");

export function samplePolicy(id: string, feeBps = 100): PolicyDetail | null {
  const row = sampleMarket(feeBps).listings.find((r) => r.listing.policyId === id);
  if (!row) return null;
  return { ...row.detail, market: { tradingOpen: true, listing: row.listing, pricedOdds: row.pricedOdds, feeBps } };
}
