"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { ErrorText, PlaneIcon } from "@/components/ui";
import { OddsChart } from "@/components/OddsChart";
import { api, shortAddr, usdc } from "@/lib/client";
import { fairPrice, vsFair } from "@/lib/fairPrice";
import {
  DEFAULT_MARKET_QUERY,
  MARKET_FILTERS,
  MARKET_SORTS,
  marketSearchParams,
  parseMarketQuery,
  type MarketFilter,
  type MarketPage,
  type MarketQuery,
  type MarketSort,
} from "@/lib/marketQuery";
import type { MarketGroup as Group, MarketRow as Row } from "@/lib/marketSample";

// Keadaan pencarian disimpan di URL (?q=&sort=&filter=&page=), jadi bisa dibagikan dan bertahan saat dimuat ulang.
const URL_EVENT = "market-query";
const subscribe = (cb: () => void) => {
  window.addEventListener("popstate", cb);
  window.addEventListener(URL_EVENT, cb);
  return () => {
    window.removeEventListener("popstate", cb);
    window.removeEventListener(URL_EVENT, cb);
  };
};
const readSearch = () => window.location.search;
function setQuery(q: MarketQuery) {
  const s = marketSearchParams(q).toString();
  window.history.replaceState(null, "", s ? `?${s}` : window.location.pathname);
  window.dispatchEvent(new Event(URL_EVENT));
}

const SEARCH_DEBOUNCE_MS = 300;

// Pasar sekunder: cover yang dijual pemegangnya. Pembelian pertama tetap butuh e-ticket; di sini hanya
// hak atas santunan yang pindah tangan, jadi risiko kolam tidak berubah.
// Pencarian, saringan, urutan, dan halaman dihitung server (/api/market); halaman ini hanya mengirim parameternya.
export default function MarketPage() {
  const search = useSyncExternalStore(subscribe, readSearch, () => "");
  const query = useMemo(() => parseMarketQuery(new URLSearchParams(search)), [search]);
  const key = marketSearchParams(query).toString();
  const [text, setText] = useState<string | null>(null); // null = ikuti URL
  const [res, setRes] = useState<{ key: string; data: MarketPage } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);

  // Ketikan baru dikirim setelah berhenti mengetik sebentar, bukan tiap huruf.
  useEffect(() => {
    if (text === null) return;
    const q = text.trim();
    if (q === query.q) return;
    const t = setTimeout(() => setQuery({ ...query, q, page: 1 }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [text, query]);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = () =>
      api<MarketPage>(`/api/market${key ? `?${key}` : ""}`)
        .then((r) => {
          if (stop) return; // jawaban untuk parameter lama datang terlambat: abaikan
          setRes({ key, data: r });
          setError(null);
        })
        .catch((e) => !stop && setError(e.message))
        .finally(() => {
          if (!stop) timer = setTimeout(load, 15_000);
        });
    load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [key]);

  const data = res?.data ?? null;
  const loading = !!res && res.key !== key;
  const live = !!data && (data.enabled || !!data.sample);
  const update = (patch: Partial<MarketQuery>) => setQuery({ ...query, page: 1, ...patch });
  const clear = () => {
    setText(null);
    setQuery(DEFAULT_MARKET_QUERY);
  };
  const go = (page: number) => {
    setQuery({ ...query, page });
    top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8 pt-4 sm:pt-10">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-xl">
          <p className="text-[13px] text-fog">Resale</p>
          <h1 className="display mt-3 text-5xl">Cover market</h1>
          <p className="mt-4 text-[15px] text-mist">
            Travelers who changed plans sell their cover here. Every cover started with a verified e-ticket. Buy one and the payout
            is yours if that flight runs 60+ minutes late or gets cancelled.
          </p>
        </div>
        {live && (
          <p className="text-xs text-fog">
            {data.all.listings} for sale on {data.all.flights} {data.all.flights === 1 ? "flight" : "flights"} · {data.feeBps / 100}% fee,
            taken from the sale
          </p>
        )}
      </div>

      <ErrorText error={error} />

      {!data && !error && (
        <div className="space-y-5">
          {[0, 1].map((i) => (
            <div key={i} className="card h-56 animate-pulse rounded-[28px]" />
          ))}
        </div>
      )}

      {data?.sample && (
        <p className="rounded-2xl bg-flap/10 px-4 py-3 text-sm text-ink">
          <span className="font-medium">Sample listings.</span>{" "}
          <span className="text-mist">This server runs in simulation mode, so the market shows example data. Buying is simulated.</span>
        </p>
      )}

      {live && data.all.flights === 0 && (
        <div className="card flex flex-col items-center gap-4 rounded-3xl p-12 text-center">
          <p className="display text-2xl">Nothing for sale right now.</p>
          <p className="max-w-md text-sm text-fog">Own a cover? Open it from My covers and set a price.</p>
          <Link href="/policies" className="btn-ink rounded-full px-5 py-3 text-sm font-semibold">
            My covers →
          </Link>
        </div>
      )}

      {live && data.all.flights > 0 && (
        <>
          <div ref={top} className="flex scroll-mt-28 flex-col gap-3 md:flex-row md:items-center">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Search flights</span>
              <SearchIcon />
              <input
                type="search"
                value={text ?? query.q}
                onChange={(e) => setText(e.target.value)}
                maxLength={40}
                placeholder="Search a flight or airport, e.g. CGK"
                className="field h-11 w-full pl-11 pr-4 text-sm"
              />
            </label>
            {/* Filter dan urutan selalu satu baris; di layar sempit chip filter bisa digeser ke samping, urutan tetap di kanan. */}
            <div className="flex items-center gap-2">
              <div role="group" aria-label="Filter" className="flex min-w-0 gap-1 overflow-x-auto [scrollbar-width:none] sm:gap-1.5">
                {(Object.keys(MARKET_FILTERS) as MarketFilter[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={query.filter === k}
                    onClick={() => update({ filter: k })}
                    className={`h-10 shrink-0 whitespace-nowrap rounded-full px-2.5 text-[13px] font-medium transition-colors sm:h-11 sm:px-4 ${query.filter === k ? "bg-ink text-white" : "btn-soft"}`}
                  >
                    {MARKET_FILTERS[k]}
                  </button>
                ))}
              </div>
              <select
                aria-label="Sort by"
                value={query.sort}
                onChange={(e) => update({ sort: e.target.value as MarketSort })}
                className="field ml-auto h-10 w-[116px] shrink-0 px-2.5 text-[13px] sm:h-11 sm:w-auto"
              >
                {(Object.keys(MARKET_SORTS) as MarketSort[]).map((k) => (
                  <option key={k} value={k}>
                    {MARKET_SORTS[k]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className={`space-y-5 transition-opacity duration-200 ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
            {data.flights.length === 0 ? (
              <div className="card flex flex-col items-center gap-3 rounded-3xl p-10 text-center">
                <p className="display text-2xl">No flights match.</p>
                <p className="max-w-md text-sm text-fog">
                  {query.q ? `Nothing for "${query.q}"` : "Nothing"}
                  {query.filter !== "all" ? ` under "${MARKET_FILTERS[query.filter]}"` : ""}. Try another airport or flight number.
                </p>
                <button type="button" onClick={clear} className="btn-soft mt-1 rounded-full px-5 py-2.5 text-sm font-medium">
                  Clear search and filters
                </button>
              </div>
            ) : (
              data.flights.map((g) => <FlightGroup key={g.flightKey} g={g} />)
            )}
          </div>

          {data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} size={data.size} onGo={go} />}
        </>
      )}
    </div>
  );
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden
      className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-fog"
    >
      <circle cx="8.5" cy="8.5" r="5.5" />
      <path d="m13 13 4 4" />
    </svg>
  );
}

// 1 … 4 5 6 … 12: halaman pertama, terakhir, dan tetangga halaman sekarang.
function pageList(page: number, pages: number): (number | null)[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const keep = [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  const out: (number | null)[] = [];
  keep.forEach((n, i) => {
    if (i && n - keep[i - 1] > 1) out.push(null);
    out.push(n);
  });
  return out;
}

function PageButton({ children, current, disabled, onClick }: { children: ReactNode; current?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-current={current ? "page" : undefined}
      className={`h-9 min-w-9 rounded-full px-3 text-[13px] font-medium tabular-nums transition-colors disabled:opacity-35 ${current ? "bg-ink text-white" : "btn-soft"}`}
    >
      {children}
    </button>
  );
}

function Pager({ page, pages, total, size, onGo }: { page: number; pages: number; total: number; size: number; onGo: (n: number) => void }) {
  const from = (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <p className="text-xs text-fog">
        Showing {from}–{to} of {total} {total === 1 ? "flight" : "flights"}
      </p>
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-1.5">
          <PageButton disabled={page <= 1} onClick={() => onGo(page - 1)}>
            ← Prev
          </PageButton>
          {pageList(page, pages).map((n, i) =>
            n === null ? (
              <span key={`gap-${i}`} className="px-1 text-fog">
                …
              </span>
            ) : (
              <PageButton key={n} current={n === page} onClick={() => onGo(n)}>
                {n}
              </PageButton>
            ),
          )}
          <PageButton disabled={page >= pages} onClick={() => onGo(page + 1)}>
            Next →
          </PageButton>
        </nav>
      )}
    </div>
  );
}

const departs = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

// Satu penerbangan: semua cover yang dijual untuk penerbangan itu, plus grafik harga kalau sudah ada riwayat.
function FlightGroup({ g }: { g: Group }) {
  const f = g.flight;
  const delay = f?.delayMinutes ?? 0;
  const showChart = g.history.length >= 2;
  const popular = g.sold >= 2;
  return (
    <section className="card rounded-[28px] p-6 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <p className="micro">{g.route?.mirrorOf ? `${g.route.mirrorOf} · demo` : (g.route?.flightNumber ?? g.flightKey)}</p>
          <div className="mt-2 flex items-center gap-3">
            <span className="display text-3xl sm:text-4xl">{g.route?.origin ?? "···"}</span>
            <PlaneIcon className="h-4 w-4 rotate-90 text-ink/40" />
            <span className="display text-3xl sm:text-4xl">{g.route?.destination ?? "···"}</span>
          </div>
          <p className="mt-1.5 text-sm text-fog">
            Departs {f ? departs(f.scheduledDep) : "–"}
            {delay > 0 && <span className="text-flap"> · running {delay} min late</span>}
          </p>
        </div>
        <div className="flex items-center gap-6">
          {popular && <span className="rounded-full bg-jet/15 px-3 py-1 text-xs font-medium text-jet-deep">Popular</span>}
          <div className="text-right">
            <p className="display text-2xl tabular-nums">{g.listings.length}</p>
            <p className="text-xs text-fog">for sale</p>
          </div>
          <div className="text-right">
            <p className="display text-2xl tabular-nums">{g.sold}</p>
            <p className="text-xs text-fog">sold</p>
          </div>
        </div>
      </div>

      <div className={`mt-7 grid gap-8 ${showChart ? "lg:grid-cols-[1.35fr_1fr]" : ""}`}>
        {showChart && <OddsChart points={g.history} model={g.modelOdds} />}
        <ul className="min-w-0 divide-y divide-ink/[0.06] self-start border-y border-ink/[0.06]">
          {g.listings.map((r) => (
            <ListingRow key={r.listing.policyId} r={r} />
          ))}
        </ul>
      </div>
    </section>
  );
}

function ListingRow({ r }: { r: Row }) {
  const { listing: l, detail: d } = r;
  const deal = vsFair(l.price, fairPrice(d.policy.payout, r.pricedOdds));
  return (
    <li>
      <Link href={`/policy/${d.policy.id}`} className="group flex items-center gap-4 py-4">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="text-lg font-semibold tabular-nums text-ink">
              {usdc(l.price)} <span className="text-xs font-normal text-fog">USDC</span>
            </span>
            {deal.cheap ? (
              <span className="rounded-full bg-mint/20 px-2.5 py-0.5 text-xs font-medium text-cash">{deal.text}</span>
            ) : (
              <span className="text-xs text-fog">{deal.text}</span>
            )}
          </p>
          <p className="text-xs text-fog">
            pays <span className="font-medium text-cash">{usdc(d.policy.payout)}</span> if late · seller {shortAddr(l.seller)}
          </p>
        </div>
        <span className="rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-white transition-transform duration-300 group-hover:translate-x-0.5">
          Buy →
        </span>
      </Link>
    </li>
  );
}

