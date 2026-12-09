"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ErrorText, PlaneIcon } from "@/components/ui";
import { OddsChart } from "@/components/OddsChart";
import { api, pct, shortAddr, usdc } from "@/lib/client";
import { sampleMarket, type MarketGroup as Group, type MarketResponse, type MarketRow as Row } from "@/lib/marketSample";

// Pasar sekunder: cover yang dijual pemegangnya. Pembelian pertama tetap butuh e-ticket; di sini hanya
// hak atas santunan yang pindah tangan, jadi risiko kolam tidak berubah.
export default function MarketPage() {
  const [data, setData] = useState<MarketResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = () =>
      api<MarketResponse>("/api/market")
        .then((r) => {
          if (stop) return;
          // Mode simulasi tidak punya pasar: tampilkan contoh supaya halamannya tetap bisa dilihat.
          setData(r.enabled ? r : sampleMarket(r.feeBps));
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
  }, []);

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
        {data?.enabled && (
          <p className="text-xs text-fog">
            {data.listings.length} for sale on {data.flights.length} {data.flights.length === 1 ? "flight" : "flights"} · {data.feeBps / 100}% fee,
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

      {data?.enabled && data.flights.length === 0 && (
        <div className="card flex flex-col items-center gap-4 rounded-3xl p-12 text-center">
          <p className="display text-2xl">Nothing for sale right now.</p>
          <p className="max-w-md text-sm text-fog">Own a cover? Open it from My policies and set a price.</p>
          <Link href="/policies" className="btn-ink rounded-full px-5 py-3 text-sm font-semibold">
            My policies →
          </Link>
        </div>
      )}

      {data?.enabled && data.flights.length > 0 && (
        <div className="space-y-5">
          {data.flights.map((g) => (
            <FlightGroup key={g.flightKey} g={g} />
          ))}
        </div>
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
  const implied = l.price / d.policy.payout;
  const cheap = implied < r.pricedOdds;
  return (
    <li>
      <Link href={`/policy/${d.policy.id}`} className="group flex items-center gap-4 py-4">
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold tabular-nums text-ink">
            {usdc(l.price)} <span className="text-xs font-normal text-fog">USDC</span>
          </p>
          <p className="text-xs text-fog">
            pays <span className="font-medium text-cash">{usdc(d.policy.payout)}</span> if late · seller {shortAddr(l.seller)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-sm font-medium tabular-nums">{pct(implied)}</p>
          <p className={`text-xs ${cheap ? "text-cash" : "text-fog"}`}>{cheap ? "below model" : "above model"}</p>
        </div>
        <span className="rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-white transition-transform duration-300 group-hover:translate-x-0.5">
          Buy →
        </span>
      </Link>
    </li>
  );
}

