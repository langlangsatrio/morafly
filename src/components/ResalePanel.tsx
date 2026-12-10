"use client";

import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { api, fmtTime, fmtToken, fmtUsdPrice, pct, shortAddr, usdc, type PolicyDetail } from "@/lib/client";
import { fairPrice, vsFair } from "@/lib/fairPrice";
import { payableTestTokenFor, testSymbol } from "@/lib/testTokens";
import { FaucetButton } from "./FaucetButton";
import { useTokens } from "./landing";
import { useAppConfig } from "./Providers";
import { Button, ErrorText, TokenBadge, WalletButton } from "./ui";
import { useWalletAction, type ActionPayload } from "./useWalletAction";

// Mint USDC asli (daftar token memakai mint mainnet; di devnet server menukarnya ke USDC uji).
const USDC_MAINNET = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

// Pasar sekunder di halaman polis: pemilik memasang harga, orang lain membeli. Semua aturan ada di program;
// panel ini hanya menampilkan pilihan yang masuk akal untuk status cover saat ini.
// `sample`: listing contoh dari /market (mode simulasi). Tombol beli bisa ditekan tanpa wallet, tapi tidak ada transaksi.
export function ResalePanel({ d, onChanged, sample }: { d: PolicyDetail; onChanged: () => void; sample?: boolean }) {
  const { publicKey } = useWallet();
  const action = useWalletAction();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [price, setPrice] = useState("");
  // Bayar listing dengan token lain: di devnet lewat meja tukar demo (token tiruan), di listing contoh hanya tampilan.
  const cfg = useAppConfig();
  const desk = cfg?.ledgerMode === "chain" && cfg.swapMode === "desk";
  const { tokens } = useTokens();
  const [payMint, setPayMint] = useState(USDC_MAINNET);
  const payable = desk || sample ? tokens.filter((t) => t.mint === USDC_MAINNET || payableTestTokenFor(t.mint)) : [];
  const payTok = payable.find((t) => t.mint === payMint && t.mint !== USDC_MAINNET && t.priceUsd > 0) ?? null;
  const tokLabel = (symbol: string) => (desk && symbol !== "USDC" ? testSymbol(symbol) : symbol);

  const m = d.market;
  const { policy: p, flight: f } = d;
  if (sample && done) return <Done text={done} />;
  if (!m || p.status !== "active") return done ? <Done text={done} /> : null;

  const me = publicKey?.toBase58();
  const isOwner = me === p.owner;
  const listing = m.listing;
  const fee = (x: number) => Math.floor((x * m.feeBps) / 10_000);
  const fair = Math.floor(fairPrice(p.payout, m.pricedOdds));

  async function run(kind: string, body: Record<string, unknown>, success: string) {
    setBusy(kind);
    setError(null);
    try {
      const payload = await api<ActionPayload>("/api/market/tx", { method: "POST", json: { ...body, wallet: me } });
      await action(payload);
      setDone(success);
      setPrice("");
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // Sudah terpasang.
  if (listing) {
    if (isOwner || me === listing.seller) {
      return (
        <Panel eyebrow="Resale" title={listing.live ? "Your cover is for sale" : "Your listing is no longer active"}>
          {listing.live ? (
            <Row>
              <Figure label="Asking price" value={`${usdc(listing.price)} USDC`} />
              <Figure label="You receive" value={`${usdc(listing.price - fee(listing.price))} USDC`} hint={`after ${m.feeBps / 100}% fee`} />
              <Figure label="Listed until" value={fmtTime(listing.expiresAt)} />
            </Row>
          ) : (
            <p className="mt-4 text-sm text-fog">It expired or trading closed. Cancel it to get back the small account deposit (SOL).</p>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button variant="secondary" onClick={() => run("cancel", { action: "cancel", policyId: p.id }, "Listing cancelled.")} disabled={!!busy}>
              {busy === "cancel" ? "Cancelling…" : "Cancel listing"}
            </Button>
          </div>
          <ErrorText error={error} />
        </Panel>
      );
    }
    if (!listing.live) return done ? <Done text={done} /> : null;
    const deal = vsFair(listing.price, fair);
    // Perkiraan jumlah token dari harga yang sedang tampil; jumlah pastinya dihitung server saat transaksi dirakit.
    const payLabel = payTok ? `≈ ${fmtToken(listing.price / 1e6 / payTok.priceUsd)} ${tokLabel(payTok.symbol)}` : `${usdc(listing.price)} USDC`;
    return (
      <Panel eyebrow="Resale" title="This cover is for sale" badge={deal.cheap ? "Good deal" : undefined}>
        <p className="mt-2 text-sm text-fog">
          Sold by {shortAddr(listing.seller)}. Buy it and the payout goes to your wallet if this flight is delayed 60+ minutes or cancelled.
        </p>
        <Row>
          <Figure label="Price" value={`${usdc(listing.price)} USDC`} hint={deal.text} hintTone={deal.cheap ? "cash" : undefined} />
          <Figure label="Pays if late" value={`${usdc(p.payout)} USDC`} tone="cash" />
          <Figure label="Fair price" value={`${usdc(fair)} USDC`} hint={`${pct(m.pricedOdds)} chance of delay × ${usdc(p.payout)}`} />
        </Row>
        {payable.length > 1 && (
          <div className="mt-6">
            <p className="micro">Pay with</p>
            <div className="-mx-0.5 mt-2 flex gap-1.5 overflow-x-auto p-0.5 [scrollbar-width:none]">
              {payable.map((t) => {
                const active = t.mint === payMint;
                return (
                  <button
                    key={t.mint}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPayMint(t.mint)}
                    className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full pl-1.5 pr-3 text-[13px] font-medium transition-colors duration-200 ${
                      active ? "bg-ink text-white" : "bg-ink/[0.05] text-mist hover:bg-ink/[0.08] hover:text-ink"
                    }`}
                  >
                    <TokenBadge symbol={t.symbol} imageUrl={t.imageUrl} size={22} />
                    {tokLabel(t.symbol)}
                  </button>
                );
              })}
            </div>
            {payTok && (
              <p className="mt-2 text-xs text-fog">
                {tokLabel(payTok.symbol)} at {fmtUsdPrice(payTok.priceUsd)} (CoinGecko), swapped to USDC in the same transaction. The seller still gets USDC.
              </p>
            )}
          </div>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {sample ? (
            <Button
              variant="cash"
              onClick={() => {
                setBusy("buy");
                setTimeout(() => {
                  setBusy(null);
                  setDone("Sample purchase done. Nothing was charged. On a live listing your wallet signs once and the cover moves to you.");
                }, 900);
              }}
              disabled={!!busy}
            >
              {busy === "buy" ? "Buying…" : `Buy for ${payLabel}`}
            </Button>
          ) : me ? (
            <Button
              variant="cash"
              onClick={() =>
                run(
                  "buy",
                  { action: "buy", policyId: p.id, expectedPrice: listing.price, ...(payTok ? { payToken: payTok.mint } : {}) },
                  "You own this cover now.",
                )
              }
              disabled={!!busy}
            >
              {busy === "buy" ? "Buying…" : `Buy for ${payLabel}`}
            </Button>
          ) : (
            <WalletButton />
          )}
          <p className="text-xs text-fog">On-time departure pays nothing.</p>
        </div>
        {desk && payTok && me && (
          <div className="mt-4">
            <FaucetButton />
          </div>
        )}
        <ErrorText error={error} />
      </Panel>
    );
  }

  // Belum terpasang: hanya pemilik yang bisa menjual, selama hasilnya belum diketahui.
  if (!isOwner) return done ? <Done text={done} /> : null;
  if (!m.tradingOpen) return null;
  const micro = Math.round(Number(price) * 1e6);
  const valid = Number.isFinite(micro) && micro > 0 && micro < p.payout;
  // Penerbangan asli: sampai jual-beli tutup, 24 jam sebelum jadwal berangkat. Demo: 24 jam, dihitung saat
  // tombol ditekan (bukan saat render).
  const closesAt = f && !f.isDemo ? new Date(f.scheduledDep).getTime() - 24 * 3600_000 : null;
  const listExpiry = () => Math.floor((closesAt ?? Date.now() + 24 * 3600_000) / 1000);
  const suggestions = [
    { label: "Fair price", value: fair },
    { label: "What you paid", value: p.premium },
  ].filter((s) => s.value > 0 && s.value < p.payout);

  return (
    <Panel eyebrow="Resale" title="Sell this cover">
      {done && <Done text={done} inline />}
      <p className="mt-2 text-sm text-fog">
        Plans changed, or want cash now? Set a price. Whoever buys it gets the {usdc(p.payout)} USDC payout if the flight runs late.
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {suggestions.map((s) => (
          <button
            key={s.label}
            type="button"
            onClick={() => setPrice((s.value / 1e6).toFixed(2))}
            className="rounded-full bg-ink/[0.05] px-3 py-1.5 text-xs text-mist transition-colors hover:bg-ink/[0.08] hover:text-ink"
          >
            {s.label} · {usdc(s.value)}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <div className="relative w-48">
          <input
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            inputMode="decimal"
            placeholder="0.00"
            aria-label="Asking price in USDC"
            className="field h-12 w-full pl-4 pr-16 font-mono text-lg"
          />
          <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs text-fog">USDC</span>
        </div>
        <Button
          onClick={() => run("list", { action: "list", policyId: p.id, price: micro, expiresAt: listExpiry() }, "Listed. Anyone can buy it now.")}
          disabled={!!busy || !valid}
          size="lg"
        >
          {busy === "list" ? "Listing…" : "List for sale"}
        </Button>
      </div>
      <p className="mt-3 text-xs text-fog">
        {valid
          ? `You receive ${usdc(micro - fee(micro))} USDC (${m.feeBps / 100}% fee) · ${vsFair(micro, fair).text} · `
          : `Price must be below the ${usdc(p.payout)} USDC payout · `}
        {closesAt ? `stays up until 24 hours before departure (${fmtTime(new Date(closesAt).toISOString())})` : "stays up for 24 hours"}
      </p>
      <ErrorText error={error} />
    </Panel>
  );
}

function Panel({ eyebrow, title, badge, children }: { eyebrow: string; title: string; badge?: string; children: React.ReactNode }) {
  return (
    <div className="card animate-rise rounded-[28px] p-6 sm:p-7">
      <p className="micro">{eyebrow}</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h2 className="display text-2xl">{title}</h2>
        {badge && <span className="rounded-full bg-mint/20 px-2.5 py-1 text-xs font-medium text-cash">{badge}</span>}
      </div>
      {children}
    </div>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3">{children}</div>;
}

function Figure({ label, value, hint, tone, hintTone }: { label: string; value: string; hint?: string; tone?: "cash"; hintTone?: "cash" }) {
  return (
    <div>
      <p className="micro">{label}</p>
      <p className={`mt-1.5 text-lg font-medium tabular-nums ${tone === "cash" ? "text-cash" : "text-ink"}`}>{value}</p>
      {hint && <p className={`text-xs ${hintTone === "cash" ? "font-medium text-cash" : "text-fog"}`}>{hint}</p>}
    </div>
  );
}

function Done({ text, inline }: { text: string; inline?: boolean }) {
  return (
    <p className={`animate-rise rounded-2xl bg-mint/20 px-4 py-3 text-sm text-ink ${inline ? "mt-4" : ""}`}>
      <span className="mr-2 text-cash">✓</span>
      {text}
    </p>
  );
}
