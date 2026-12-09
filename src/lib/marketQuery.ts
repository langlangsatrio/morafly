// Cari, saring, urutkan, dan bagi per halaman isi pasar sekunder. Dipakai /api/market (di atas isi pasar yang
// sudah di-cache) dan oleh halaman Market untuk membaca/menulis parameter di URL. Fungsi murni, tanpa I/O.

import { fairPrice, vsFair } from "./fairPrice";
import type { MarketGroup, MarketResponse, MarketRow } from "./marketSample";

export const MARKET_SORTS = {
  popular: "Most traded",
  departs: "Departs soonest",
  price: "Lowest price",
  payout: "Biggest payout",
  newest: "Newest listing",
} as const;
export const MARKET_FILTERS = { all: "All", deals: "Good deals", traded: "Has sales" } as const;
export type MarketSort = keyof typeof MARKET_SORTS;
export type MarketFilter = keyof typeof MARKET_FILTERS;

export const MARKET_PAGE_SIZE = 5; // penerbangan per halaman (tiap penerbangan satu kartu besar)
const MAX_PAGE_SIZE = 20;
const MAX_QUERY = 40;

export type MarketQuery = { q: string; sort: MarketSort; filter: MarketFilter; page: number; size: number };
export const DEFAULT_MARKET_QUERY: MarketQuery = { q: "", sort: "popular", filter: "all", page: 1, size: MARKET_PAGE_SIZE };

export type MarketPage = MarketResponse & {
  total: number; // penerbangan yang cocok dengan pencarian dan saringan
  page: number;
  pages: number;
  size: number;
  all: { flights: number; listings: number }; // isi pasar tanpa saringan
};

const int = (s: string | null, min: number, max: number, fallback: number) => {
  const n = Number.parseInt(s ?? "", 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function parseMarketQuery(sp: URLSearchParams): MarketQuery {
  const sort = sp.get("sort") ?? "";
  const filter = sp.get("filter") ?? "";
  return {
    q: (sp.get("q") ?? "").trim().slice(0, MAX_QUERY),
    sort: sort in MARKET_SORTS ? (sort as MarketSort) : DEFAULT_MARKET_QUERY.sort,
    filter: filter in MARKET_FILTERS ? (filter as MarketFilter) : DEFAULT_MARKET_QUERY.filter,
    page: int(sp.get("page"), 1, 1000, 1),
    size: int(sp.get("size"), 1, MAX_PAGE_SIZE, MARKET_PAGE_SIZE),
  };
}

// Hanya nilai yang bukan bawaan, supaya URL tetap pendek dan sama untuk keadaan yang sama.
export function marketSearchParams(q: MarketQuery) {
  const sp = new URLSearchParams();
  if (q.q) sp.set("q", q.q);
  if (q.sort !== DEFAULT_MARKET_QUERY.sort) sp.set("sort", q.sort);
  if (q.filter !== DEFAULT_MARKET_QUERY.filter) sp.set("filter", q.filter);
  if (q.page > 1) sp.set("page", String(q.page));
  if (q.size !== MARKET_PAGE_SIZE) sp.set("size", String(q.size));
  return sp;
}

const time = (v: string | Date | null | undefined) => (v ? new Date(v).getTime() : Number.POSITIVE_INFINITY);
const goodDeal = (r: MarketRow) => vsFair(r.listing.price, fairPrice(r.detail.policy.payout, r.pricedOdds)).cheap;
const words = (s: string) => s.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);

// Tiap kata harus cocok (awal kata) dengan nomor penerbangan, penerbangan asli yang ditiru, atau kode bandara.
// "cgk" → semua dari/ke CGK, "cgk dps" → CGK–DPS, "ga4" → GA402, dst.
function matches(g: MarketGroup, terms: string[]) {
  if (!terms.length) return true;
  const fields = [g.route?.flightNumber, g.route?.mirrorOf, g.route?.origin, g.route?.destination]
    .filter((f): f is string => !!f)
    .map((f) => f.toUpperCase());
  return terms.every((t) => fields.some((f) => f.startsWith(t)));
}

const minPrice = (g: MarketGroup) => Math.min(...g.listings.map((r) => r.listing.price));
const maxPayout = (g: MarketGroup) => Math.max(...g.listings.map((r) => r.detail.policy.payout));
const newest = (g: MarketGroup) => Math.max(...g.listings.map((r) => time(r.listing.createdAt)));
const departs = (g: MarketGroup) => time(g.flight?.scheduledDep);

const SORTERS: Record<MarketSort, (a: MarketGroup, b: MarketGroup) => number> = {
  popular: (a, b) => b.sold - a.sold || b.listings.length - a.listings.length || departs(a) - departs(b),
  departs: (a, b) => departs(a) - departs(b),
  price: (a, b) => minPrice(a) - minPrice(b),
  payout: (a, b) => maxPayout(b) - maxPayout(a),
  newest: (a, b) => newest(b) - newest(a),
};

export function queryMarket(feed: MarketResponse, q: MarketQuery): MarketPage {
  const terms = words(q.q);
  const groups = feed.flights
    .filter((g) => matches(g, terms))
    .map((g) => {
      // Saringan "Good deals" juga menyaring baris di dalam penerbangan: yang tampil hanya yang di bawah harga wajar.
      const listings = (q.filter === "deals" ? g.listings.filter(goodDeal) : [...g.listings]).sort(
        (a, b) => a.listing.price - b.listing.price,
      );
      return { ...g, listings };
    })
    .filter((g) => g.listings.length > 0 && (q.filter !== "traded" || g.sold > 0))
    .sort((a, b) => SORTERS[q.sort](a, b) || a.flightKey.localeCompare(b.flightKey));

  const total = groups.length;
  const pages = Math.max(1, Math.ceil(total / q.size));
  const page = Math.min(q.page, pages);
  const flights = groups.slice((page - 1) * q.size, page * q.size);
  return {
    enabled: feed.enabled,
    feeBps: feed.feeBps,
    ...(feed.sample ? { sample: true } : {}),
    flights,
    listings: flights.flatMap((g) => g.listings),
    total,
    page,
    pages,
    size: q.size,
    all: { flights: feed.flights.length, listings: feed.listings.length },
  };
}
