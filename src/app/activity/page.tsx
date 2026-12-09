"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { ErrorText, WalletButton } from "@/components/ui";
import { api, fmtTime, fmtUsdPrice, shortAddr, usdc } from "@/lib/client";

type Kind =
  | "cover_bought"
  | "cover_bought_resale"
  | "cover_sold"
  | "listed"
  | "unlisted"
  | "payout"
  | "refund"
  | "lp_deposit"
  | "lp_withdraw"
  | "test_tokens";

type Item = {
  id: string;
  kind: Kind;
  policyId: string | null;
  flight: { flightNumber: string; origin: string; destination: string } | null;
  usd: number | null;
  price: number | null;
  tokens: { symbol: string; mint: string; amount: string }[];
  tx: string;
  explorer: string;
  at: string;
};

type Activity = {
  supported: boolean;
  summary: { spent: number; received: number; net: number; count: number } | null;
  items: Item[];
};

const LABEL: Record<Kind, string> = {
  cover_bought: "Bought cover",
  cover_bought_resale: "Bought cover on the market",
  cover_sold: "Sold cover",
  listed: "Listed for sale",
  unlisted: "Listing cancelled",
  payout: "Payout received",
  refund: "Premium refunded",
  lp_deposit: "Added to the pool",
  lp_withdraw: "Withdrew from the pool",
  test_tokens: "Test tokens from the faucet",
};

// Jumlah token apa adanya (tanpa dibulatkan ke 7 digit), supaya bisa dicocokkan dengan saldo di wallet.
function amount(v: string) {
  const n = Math.abs(Number(v));
  const s =
    n >= 1
      ? n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 2 : 4 })
      : n.toLocaleString("en-US", { maximumSignificantDigits: 6 });
  return `${v.startsWith("-") ? "−" : "+"}${s}`;
}

const dollars = (micro: number) => `$${usdc(Math.abs(micro))}`;

// Baris kedua di kanan: nilai dalam USD yang dipakai program (premi, harga, santunan).
function valueLine(it: Item) {
  const token = it.tokens.find((t) => t.symbol !== "USDC");
  switch (it.kind) {
    case "cover_bought":
      return it.usd !== null ? `Premium ${dollars(it.usd)}` : null;
    case "cover_bought_resale":
      return it.usd !== null ? `Price ${dollars(it.usd)}` : null;
    case "cover_sold":
      return it.usd !== null ? `${dollars(it.usd)} after the 1% fee` : null;
    case "payout": {
      if (it.usd === null) return null;
      const n = token ? Math.abs(Number(token.amount)) : 0;
      return `Payout ${dollars(it.usd)}${n ? ` · at ${fmtUsdPrice(it.usd / 1e6 / n)}` : ""}`;
    }
    case "refund":
      return it.usd !== null ? `Refund ${dollars(it.usd)}` : null;
    case "listed":
      return it.price !== null ? `Asking ${dollars(it.price)}` : null;
    case "test_tokens":
      return "Free, devnet only";
    default:
      return it.usd !== null ? dollars(it.usd) : null;
  }
}

// ?wallet=<alamat>: lihat riwayat alamat lain tanpa menyambungkan wallet (data yang sama sudah publik di chain).
const noopSubscribe = () => () => {};
const walletParam = () => new URLSearchParams(window.location.search).get("wallet");

function Stat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-[0.14em] text-fog">{label}</p>
      <p className={`text-2xl font-semibold ${tone}`}>{value}</p>
    </div>
  );
}

export default function ActivityPage() {
  const { publicKey } = useWallet();
  const viewing = useSyncExternalStore(noopSubscribe, walletParam, () => null);
  const wallet = viewing ?? publicKey?.toBase58() ?? null;
  const [data, setData] = useState<Activity | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!wallet) return;
    api<Activity>(`/api/activity?wallet=${encodeURIComponent(wallet)}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [wallet]);

  const s = data?.summary;
  const items = data?.supported ? data.items : [];

  return (
    <div className="mx-auto max-w-4xl space-y-8 pt-4 sm:pt-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[13px] text-fog">{viewing ? `Wallet ${shortAddr(viewing)}` : "Wallet"}</p>
          <h1 className="display mt-3 text-5xl">Activity</h1>
        </div>
        {s && s.count > 0 && (
          <div className="grid w-full grid-cols-3 gap-4 sm:flex sm:w-auto sm:gap-8 sm:text-right">
            <Stat label="Spent" value={dollars(s.spent)} tone="text-ink" />
            <Stat label="Received" value={dollars(s.received)} tone="text-cash" />
            <Stat label="Net" value={`${s.net < 0 ? "−" : "+"}${dollars(s.net)}`} tone={s.net < 0 ? "text-flap" : "text-cash"} />
          </div>
        )}
      </div>

      {!wallet ? (
        <div className="card flex flex-col items-center gap-4 rounded-3xl p-12 text-center">
          <p className="display text-2xl">Connect your wallet to see money in and out.</p>
          <WalletButton />
        </div>
      ) : (
        <>
          <ErrorText error={error} />
          {!data && !error && <p className="text-[13px] text-fog">Loading…</p>}
          {data && !data.supported && (
            <div className="card rounded-3xl p-8 text-center text-mist">Activity is recorded when the app runs on-chain.</div>
          )}
          {data?.supported && items.length === 0 && (
            <div className="card flex flex-col items-center gap-4 rounded-3xl p-12 text-center">
              <p className="display text-2xl">No activity yet.</p>
              <Link href="/buy" className="btn-ink rounded-full px-5 py-3 font-semibold">
                Cover a flight →
              </Link>
            </div>
          )}
          {items.length > 0 && (
            <>
              <div className="card rounded-3xl px-6 sm:px-8">
                <ul className="divide-y divide-line">
                  {items.map((it) => {
                    const value = valueLine(it);
                    const muted = it.kind === "listed" || it.kind === "unlisted";
                    return (
                      <li key={it.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-5 sm:flex-nowrap">
                        <div className="min-w-0">
                          <p className={`font-semibold ${muted ? "text-mist" : "text-ink"}`}>{LABEL[it.kind] ?? it.kind}</p>
                          <p className="mt-1 text-[13px] text-fog">
                            {it.flight && it.policyId && (
                              <>
                                <Link
                                  href={`/policy/${it.policyId}`}
                                  className="underline decoration-line underline-offset-4 hover:text-ink"
                                >
                                  {it.flight.flightNumber} · {it.flight.origin} → {it.flight.destination}
                                </Link>
                                {" · "}
                              </>
                            )}
                            {fmtTime(it.at)}
                          </p>
                        </div>
                        <div className="w-full sm:w-auto sm:shrink-0 sm:text-right">
                          {it.tokens.map((t) => (
                            <p
                              key={t.mint}
                              className={`font-mono text-[15px] tabular-nums ${t.amount.startsWith("-") ? "text-ink" : "text-cash"}`}
                            >
                              {amount(t.amount)} {t.symbol}
                            </p>
                          ))}
                          <p className="mt-1 text-[12px] text-fog">
                            {value}
                            {value ? " · " : ""}
                            <a href={it.explorer} target="_blank" rel="noreferrer" className="hover:text-ink">
                              View tx ↗
                            </a>
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
              <p className="text-[12px] leading-relaxed text-fog">
                Token amounts are what left or reached this wallet in each transaction. Dollar values are the ones the program
                used: the premium, the sale price, the payout. Spent and received count covers only, not test tokens or the pool.
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
